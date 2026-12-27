-- Meowave Supporter. Local playback and stable releases never use this gate.
-- Every Telegram receipt is tied to the account that requested the invoice;
-- its charge ID is credited at most once. Totals and peer IDs are private.
create schema if not exists mw_support;
revoke all on schema mw_support from public, anon, authenticated, service_role;
create table if not exists mw_support.config (
 singleton boolean primary key default true check(singleton),
 bot_username text not null check(bot_username ~ '^[A-Za-z][A-Za-z0-9_]{4,31}$'),
 bot_id bigint not null check(bot_id>0), is_test boolean not null
);
-- Unreleased early v20 installs must never silently claim a previously bound ledger.
-- If config contains an old username-only row, the owner must verify the original
-- bot identity/mode, then fill these columns explicitly before starting a bot.
alter table mw_support.config add column if not exists bot_id bigint check(bot_id>0);
alter table mw_support.config add column if not exists is_test boolean;
create table if not exists mw_support.links (
 user_id uuid primary key references auth.users(id) on delete cascade,
 telegram_id bigint unique check(telegram_id>0),
 token_hash text unique, token_expires timestamptz
);
create table if not exists mw_support.invoices (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 telegram_id bigint not null check(telegram_id>0),
 -- Any positive whole amount; Telegram applies its own one-off invoice limits.
 stars integer not null check(stars>0),
 created_at timestamptz not null default now(),
 checkout_id text unique, charge_id text unique, refunded boolean not null default false
);
-- A refund arriving before its paid update must still win. Keep only a digest
-- here, and remove it once the corresponding receipt carries the refunded bit.
create table if not exists mw_support.pending_refunds (charge_hash bytea primary key);
alter table mw_support.config enable row level security;
alter table mw_support.links enable row level security;
alter table mw_support.invoices enable row level security;
alter table mw_support.pending_refunds enable row level security;
revoke all on all tables in schema mw_support from public, anon, authenticated, service_role;
create index if not exists support_invoice_uid_idx on mw_support.invoices(user_id,created_at);
insert into public.badges(id,source,rarity,metric,threshold,compare,active)
values ('supporter','status','rare',null,null,'gte',true),
 ('verified_supporter','status','epic',null,null,'gte',true),
 ('supporter_plus','status','epic',null,null,'gte',true),
 ('patron','status','legendary',null,null,'gte',true)
on conflict(id) do nothing;

-- The bot passes its own getMe identity and API environment on startup.
-- First deployment pins the ledger to exactly one bot and environment. A token
-- rotation or username rename on the same ID is fine; a different bot is not.
-- Clients never supply a payment destination, bot secret or grant command.
drop function if exists public.support_configure_bot(text);
create or replace function public.support_configure_bot(username text,bot_id bigint,is_test boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
 if bot_id is null or bot_id<=0 or is_test is null then raise exception 'invalid bot identity or mode'; end if;
 -- A partially applied FULL_SCHEMA must not start collecting Stars for perks
 -- it cannot safely deliver (notably a private beta bucket without RLS).
 if to_regprocedure('public.meowave_schema_version()') is null then raise exception 'support schema incomplete'; end if;
 if public.meowave_schema_version()<20
    or not exists(select 1 from storage.buckets where id='closed-beta' and not public)
    or not exists(select 1 from pg_catalog.pg_class where oid='storage.objects'::regclass and relrowsecurity)
    or (select count(*) from pg_catalog.pg_policy where polrelid='storage.objects'::regclass
      and polname in ('supporters can read closed beta','closed beta anonymous exclusion',
        'closed beta entitlement','closed beta no client inserts','closed beta no client updates',
        'closed beta no client deletes'))<>6
 then raise exception 'support schema or private beta policies incomplete'; end if;
 insert into mw_support.config (bot_username,bot_id,is_test) values (username,bot_id,is_test)
 on conflict (singleton) do update set bot_username=excluded.bot_username
 where config.bot_id=excluded.bot_id and config.is_test=excluded.is_test;
 if not found then raise exception 'support ledger bot identity or mode does not match' using errcode='MW005'; end if;
end $$;
revoke all on function public.support_configure_bot(text,bigint,boolean) from public,anon,authenticated,service_role;
grant execute on function public.support_configure_bot(text,bigint,boolean) to service_role;

-- Read-only guard for operator tools, which must not register an unbound ledger.
create or replace function public.support_is_merchant(bot_id bigint,is_test boolean) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from mw_support.config c where c.bot_id=$1 and c.is_test=$2)
$$;
revoke all on function public.support_is_merchant(bigint,boolean) from public,anon,authenticated,service_role;
grant execute on function public.support_is_merchant(bigint,boolean) to service_role;

-- 48 hex chars fit Telegram's start payload; built-in Postgres UUID and hash
-- functions avoid depending on pgcrypto's installation schema. Only the digest
-- is stored. Minting a second link invalidates the first, even before expiry.
create or replace function public.support_link_token() returns text
language plpgsql security definer set search_path = '' as $$
declare uid uuid:=auth.uid();
 token text:=left(replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''),48);
begin
 if uid is null then raise exception 'sign in first'; end if;
 insert into mw_support.links(user_id,token_hash,token_expires)
 values(uid,encode(sha256(convert_to(token,'UTF8')),'hex'),now()+interval '10 minutes')
 on conflict(user_id) do update set token_hash=excluded.token_hash, token_expires=excluded.token_expires;
 return token;
end $$;
revoke all on function public.support_link_token() from public,anon,authenticated,service_role;
grant execute on function public.support_link_token() to authenticated;

create or replace function public.support_link_telegram(token text, tg bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
 if tg is null or tg<=0 or token is null or token !~ '^[a-f0-9]{48}$' then return false; end if;
 update mw_support.links set telegram_id=tg, token_hash=null, token_expires=null
 where token_hash=encode(sha256(convert_to(token,'UTF8')),'hex')
   and token_expires>now() and (telegram_id is null or telegram_id=tg);
 return found;
exception when unique_violation then return false;
end $$;
revoke all on function public.support_link_telegram(text,bigint) from public,anon,authenticated,service_role;
grant execute on function public.support_link_telegram(text,bigint) to service_role;

create or replace function public.support_open_invoice(tg bigint, amount integer) returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid; invoice uuid;
begin
 if amount is null or amount<=0 then raise exception 'expected positive whole Stars'; end if;
 select user_id into uid from mw_support.links where telegram_id=tg for update;
 if not found then return null; end if;
 -- Never discard an authorized checkout that can still receive a late payment.
 delete from mw_support.invoices where user_id=uid and checkout_id is null
   and charge_id is null and created_at<now()-interval '7 days';
 select id into invoice from mw_support.invoices where user_id=uid and telegram_id=tg
   and stars=amount and checkout_id is null and charge_id is null and created_at>now()-interval '1 minute'
   order by created_at desc limit 1;
 if found then return invoice; end if;
 if (select count(*) from mw_support.invoices where user_id=uid and created_at>now()-interval '1 minute')>=20 then
  raise exception 'too many invoices, try again in one minute' using errcode='MW004';
 end if;
 insert into mw_support.invoices(user_id,telegram_id,stars) values(uid,tg,amount) returning id into invoice;
 return invoice;
end $$;
revoke all on function public.support_open_invoice(bigint,integer) from public,anon,authenticated,service_role;
grant execute on function public.support_open_invoice(bigint,integer) to service_role;

create or replace function public.support_check_invoice(invoice uuid,tg bigint,amount integer,checkout text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
 if checkout is null or length(checkout) not between 1 and 512 then return false; end if;
 -- A single atomic reservation. Re-delivery of the very same Telegram query
 -- is harmless; a different query (even from the same user) cannot pay again.
 update mw_support.invoices i set checkout_id=checkout where i.id=invoice and i.telegram_id=tg
   and i.stars=amount and i.charge_id is null and i.created_at>now()-interval '1 day'
   and (i.checkout_id is null or i.checkout_id=checkout);
 return found;
exception when unique_violation then return false;
end $$;
revoke all on function public.support_check_invoice(uuid,bigint,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.support_check_invoice(uuid,bigint,integer,text) to service_role;

create or replace function mw_support.net(uid uuid) returns bigint
language sql stable set search_path = '' as $$
 select coalesce(sum(stars),0) from mw_support.invoices
 where user_id=uid and charge_id is not null and not refunded
$$;
revoke all on function mw_support.net(uuid) from public,anon,authenticated,service_role;

create or replace function mw_support.reconcile(uid uuid) returns bigint
language plpgsql set search_path = '' as $$
declare total bigint:=mw_support.net(uid); ineligible text[]; saved_flag text;
begin
 insert into public.user_badges(user_id,badge_id)
 select uid,id from (values('supporter',100),('verified_supporter',250),
 ('supporter_plus',500),('patron',1000)) t(id,minimum) where minimum<=total
 on conflict do nothing;
 select coalesce(array_agg(id),array[]::text[]) into ineligible from
 (values('supporter',100),('verified_supporter',250),('supporter_plus',500),('patron',1000)) t(id,minimum)
 where minimum>total;
 delete from public.user_badges where user_id=uid and badge_id=any(ineligible);
 -- Refunds revoke these perks, never other achievements or core functionality.
 saved_flag:=current_setting('meowave.trusted_write',true);
 perform set_config('meowave.trusted_write','1',true);
 update public.profiles p set
  equipped_badges=array(select x from unnest(p.equipped_badges) x where not (x=any(ineligible))),
  equipped_badge=case when p.equipped_badge=any(ineligible) then
    (select x from unnest(p.equipped_badges) x where not (x=any(ineligible)) limit 1) else p.equipped_badge end,
  pinned_badges=array(select x from unnest(p.pinned_badges) x where not (x=any(ineligible))),
  pinned_badge=case when p.pinned_badge=any(ineligible) then null else p.pinned_badge end
 where p.id=uid and (p.equipped_badges && ineligible or p.pinned_badges && ineligible
  or p.equipped_badge=any(ineligible) or p.pinned_badge=any(ineligible));
 perform set_config('meowave.trusted_write',coalesce(saved_flag,''),true);
 return total;
end $$;
revoke all on function mw_support.reconcile(uuid) from public,anon,authenticated,service_role;

create or replace function public.support_record_payment(invoice uuid,tg bigint,amount integer,charge text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare inv mw_support.invoices; was_refunded boolean;
begin
 if charge is null or length(charge) not between 1 and 512 then raise exception 'invalid receipt'; end if;
 -- Lock order across both handlers: receipt, invoice, account. The total and
 -- badge refresh share a transaction; concurrent micropayments cannot lose a tier.
 perform pg_advisory_xact_lock(hashtextextended('mw-charge:'||charge,0));
 select * into inv from mw_support.invoices where id=invoice and telegram_id=tg and stars=amount for update;
 if not found or inv.checkout_id is null then raise exception 'invoice mismatch' using errcode='MW001'; end if;
 if inv.charge_id is not null and inv.charge_id<>charge then
   raise exception 'different receipt for paid invoice' using errcode='MW002';
 end if;
 if exists(select 1 from mw_support.invoices where charge_id=charge and id<>invoice) then
   raise exception 'receipt already credited to another invoice' using errcode='MW003';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('mw-account:'||inv.user_id::text,0));
 delete from mw_support.pending_refunds where charge_hash=sha256(convert_to(charge,'UTF8'));
 was_refunded:=found;
 update mw_support.invoices set charge_id=charge, refunded=refunded or was_refunded where id=invoice;
 return mw_support.reconcile(inv.user_id);
end $$;
revoke all on function public.support_record_payment(uuid,bigint,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.support_record_payment(uuid,bigint,integer,text) to service_role;

create or replace function public.support_record_refund(charge text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare uid uuid;
begin
 if charge is null or length(charge) not between 1 and 512 then raise exception 'invalid receipt'; end if;
 perform pg_advisory_xact_lock(hashtextextended('mw-charge:'||charge,0));
 select user_id into uid from mw_support.invoices where charge_id=charge for update;
 if not found then
  insert into mw_support.pending_refunds values(sha256(convert_to(charge,'UTF8'))) on conflict do nothing;
  return null;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('mw-account:'||uid::text,0));
 update mw_support.invoices set refunded=true where charge_id=charge;
 return mw_support.reconcile(uid);
end $$;
revoke all on function public.support_record_refund(text) from public,anon,authenticated,service_role;
grant execute on function public.support_record_refund(text) to service_role;

create or replace function public.support_my_status() returns jsonb
language sql stable security definer set search_path = '' as $$
 select jsonb_build_object('stars',mw_support.net(auth.uid()),
 'linked',exists(select 1 from mw_support.links where user_id=auth.uid() and telegram_id is not null),
 'bot_username',(select bot_username from mw_support.config where singleton)) where auth.uid() is not null
$$;
revoke all on function public.support_my_status() from public,anon,authenticated,service_role;
grant execute on function public.support_my_status() to authenticated;

create or replace function public.support_has_beta() returns boolean
language sql stable security definer set search_path = '' as $$
 select auth.uid() is not null and mw_support.net(auth.uid())>=1000
$$;
revoke all on function public.support_has_beta() from public,anon,authenticated,service_role;
grant execute on function public.support_has_beta() to authenticated;

-- The legacy internal helper bypasses badge/profile RLS by design for grants
-- and equip validation. All its callers are owner-executed functions/triggers;
-- it must not double as a client-visible oracle for private supporter status.
revoke execute on function public.owns_badge(uuid,text) from public, anon, authenticated;

-- A supporter chooses which paid tiers are visible, even to someone who can
-- read their usual badge list. The self view remains the complete inventory.
drop policy if exists "support tiers follow display choice" on public.user_badges;
create policy "support tiers follow display choice" on public.user_badges as restrictive for select to anon,authenticated
 using (badge_id not in ('supporter','verified_supporter','supporter_plus','patron') or user_id=auth.uid()
 or (public.privacy_allows(user_id,'profile') and exists(
  select 1 from public.profiles p where p.id=user_id
   and (badge_id=any(p.pinned_badges) or badge_id=any(p.equipped_badges)))));

-- Opt-in public recognition, not a highest-spend ranking. Query under the
-- caller's normal profile/badge RLS; there is no exposure of amounts or TG IDs.
create or replace function public.support_patron_wall() returns table(user_id uuid,username text)
language sql stable security invoker set search_path = '' as $$
 select p.id,p.username from public.profiles p join public.user_badges b
 on b.user_id=p.id and b.badge_id='patron' where p.is_public and auth.uid() is not null
 and p.username is not null and coalesce(p.privacy->>'profile','all')='all'
 and coalesce(p.privacy->>'username','all')='all'
 and ('patron'=any(p.pinned_badges) or 'patron'=any(p.equipped_badges))
 order by lower(p.username),p.id limit 100
$$;
revoke all on function public.support_patron_wall() from public,anon,authenticated,service_role;
grant execute on function public.support_patron_wall() to authenticated;

-- Only the maintainer uploads binaries. Restrictive guards also apply when
-- another app policy broadly permits access; no file is made public.
do $beta_policies$
begin
 -- Atomic even inside the full-schema installer's per-statement savepoints.
 -- Do not repurpose an unrelated pre-existing public bucket.
 insert into storage.buckets(id,name,public) values('closed-beta','closed-beta',false)
 on conflict(id) do nothing;
 if not exists(select 1 from storage.buckets where id='closed-beta' and not public) then
  raise exception 'closed-beta exists but is not private; resolve the bucket conflict before enabling support';
 end if;
 drop policy if exists "supporters can read closed beta" on storage.objects;
 drop policy if exists "closed beta anonymous exclusion" on storage.objects;
 drop policy if exists "closed beta entitlement" on storage.objects;
 drop policy if exists "closed beta no client inserts" on storage.objects;
 drop policy if exists "closed beta no client updates" on storage.objects;
 drop policy if exists "closed beta no client deletes" on storage.objects;
 create policy "supporters can read closed beta" on storage.objects for select to authenticated
  using (bucket_id='closed-beta' and (select public.support_has_beta()));
 create policy "closed beta anonymous exclusion" on storage.objects as restrictive for all to anon
  using (bucket_id<>'closed-beta') with check (bucket_id<>'closed-beta');
 create policy "closed beta entitlement" on storage.objects as restrictive for select to authenticated
  using (bucket_id<>'closed-beta' or (select public.support_has_beta()));
 create policy "closed beta no client inserts" on storage.objects as restrictive for insert to authenticated
  with check (bucket_id<>'closed-beta');
 create policy "closed beta no client updates" on storage.objects as restrictive for update to authenticated
  using (bucket_id<>'closed-beta') with check (bucket_id<>'closed-beta');
 create policy "closed beta no client deletes" on storage.objects as restrictive for delete to authenticated
  using (bucket_id<>'closed-beta');
end $beta_policies$;
