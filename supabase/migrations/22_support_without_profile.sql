-- Optional voluntary support without attaching an app profile. Default OFF.
-- There is still a private Telegram payer/receipt record for checkout/refunds.
-- Single ledger: receipt and checkout IDs remain globally unique across modes.
alter table mw_support.config add column if not exists allow_unlinked boolean not null default false;
alter table mw_support.invoices add column if not exists support_kind text not null default 'linked';
alter table mw_support.invoices alter column user_id drop not null;
alter table mw_support.invoices drop constraint if exists support_invoice_kind_account;
alter table mw_support.invoices add constraint support_invoice_kind_account check(
 (support_kind='linked' and user_id is not null) or (support_kind='unlinked' and user_id is null)
);
create index if not exists support_unlinked_tg_idx on mw_support.invoices(telegram_id,created_at)
 where support_kind='unlinked';

-- Enablement is an owner-only database setting, not a public/service RPC.
-- The bot has an independent off-by-default runtime feature switch as well.
-- A later account link never changes the invoice kind or associates it to a
-- profile. There is deliberately no "claim anonymous Stars" endpoint.
create or replace function public.support_open_anonymous_invoice(tg bigint,amount integer) returns uuid
language plpgsql security definer set search_path = '' as $$
declare invoice uuid;
begin
 if tg is null or tg<=0 or amount is null or amount<=0 then raise exception 'expected payer and positive whole Stars'; end if;
 if not exists(select 1 from mw_support.config where singleton and allow_unlinked) or public.meowave_schema_version()<22 then
  raise exception 'unlinked support disabled' using errcode='MW006';
 end if;
 -- Unlike linked payments, an unlinked payer need not have a link row to lock.
 perform pg_advisory_xact_lock(hashtextextended('mw-unlinked-payer:'||tg::text,0));
 delete from mw_support.invoices where support_kind='unlinked' and telegram_id=tg
   and checkout_id is null and charge_id is null and created_at<now()-interval '7 days';
 select id into invoice from mw_support.invoices where support_kind='unlinked' and telegram_id=tg
   and stars=amount and checkout_id is null and charge_id is null and created_at>now()-interval '1 minute'
   order by created_at desc limit 1;
 if found then return invoice; end if;
 if (select count(*) from mw_support.invoices where support_kind='unlinked' and telegram_id=tg
   and created_at>now()-interval '1 minute')>=20 then
  raise exception 'too many invoices, try again in one minute' using errcode='MW004';
 end if;
 insert into mw_support.invoices(user_id,telegram_id,stars,support_kind)
 values(null,tg,amount,'unlinked') returning id into invoice;
 return invoice;
end $$;
revoke all on function public.support_open_anonymous_invoice(bigint,integer) from public,anon,authenticated,service_role;
grant execute on function public.support_open_anonymous_invoice(bigint,integer) to service_role;

-- The trusted bot may show the signed-in Telegram payer's own linked total,
-- but never private profile IDs, other payers or unlinked donation history.
create or replace function public.support_bot_status(tg bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
 select jsonb_build_object('linked',exists(select 1 from mw_support.links where telegram_id=$1),
   'stars',coalesce((select mw_support.net(user_id) from mw_support.links where telegram_id=$1),0))
$$;
revoke all on function public.support_bot_status(bigint) from public,anon,authenticated,service_role;
grant execute on function public.support_bot_status(bigint) to service_role;

-- Preserve v20 behavior for linked invoices and in-flight receipts. A switch
-- off blocks authorization of outstanding unlinked invoices, not settlement
-- of charges already authorized by Telegram.
create or replace function public.support_check_invoice(invoice uuid,tg bigint,amount integer,checkout text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
 if checkout is null or length(checkout) not between 1 and 512 then return false; end if;
 update mw_support.invoices i set checkout_id=checkout where i.id=invoice and i.telegram_id=tg
   and i.stars=amount and i.charge_id is null and i.created_at>now()-interval '1 day'
   and (i.checkout_id is null or i.checkout_id=checkout)
   and (i.support_kind='linked' or (public.meowave_schema_version()>=22 and
    exists(select 1 from mw_support.config where singleton and allow_unlinked)));
 return found;
exception when unique_violation then return false;
end $$;
revoke all on function public.support_check_invoice(uuid,bigint,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.support_check_invoice(uuid,bigint,integer,text) to service_role;

-- Nonnegative bigint is a linked profile's current net total. A JSON null
-- means a definitively stored unlinked receipt, never points, badges or beta.
create or replace function public.support_record_payment(invoice uuid,tg bigint,amount integer,charge text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare inv mw_support.invoices; was_refunded boolean;
begin
 if charge is null or length(charge) not between 1 and 512 then raise exception 'invalid receipt'; end if;
 perform pg_advisory_xact_lock(hashtextextended('mw-charge:'||charge,0));
 select * into inv from mw_support.invoices where id=invoice and telegram_id=tg and stars=amount for update;
 if not found or inv.checkout_id is null then raise exception 'invoice mismatch' using errcode='MW001'; end if;
 if inv.charge_id is not null and inv.charge_id<>charge then
   raise exception 'different receipt for paid invoice' using errcode='MW002';
 end if;
 if exists(select 1 from mw_support.invoices where charge_id=charge and id<>invoice) then
   raise exception 'receipt already credited to another invoice' using errcode='MW003';
 end if;
 if inv.support_kind='linked' then
   perform pg_advisory_xact_lock(hashtextextended('mw-account:'||inv.user_id::text,0));
 end if;
 delete from mw_support.pending_refunds where charge_hash=sha256(convert_to(charge,'UTF8'));
 was_refunded:=found;
 update mw_support.invoices set charge_id=charge, refunded=refunded or was_refunded where id=invoice;
 if inv.support_kind='unlinked' then return null; end if;
 return mw_support.reconcile(inv.user_id);
end $$;
revoke all on function public.support_record_payment(uuid,bigint,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.support_record_payment(uuid,bigint,integer,text) to service_role;

create or replace function public.support_record_refund(charge text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare uid uuid; kind text;
begin
 if charge is null or length(charge) not between 1 and 512 then raise exception 'invalid receipt'; end if;
 perform pg_advisory_xact_lock(hashtextextended('mw-charge:'||charge,0));
 select user_id,support_kind into uid,kind from mw_support.invoices where charge_id=charge for update;
 if not found then
  insert into mw_support.pending_refunds values(sha256(convert_to(charge,'UTF8'))) on conflict do nothing;
  return null;
 end if;
 if kind='linked' then perform pg_advisory_xact_lock(hashtextextended('mw-account:'||uid::text,0)); end if;
 update mw_support.invoices set refunded=true where charge_id=charge;
 if kind='unlinked' then return null; end if;
 return mw_support.reconcile(uid);
end $$;
revoke all on function public.support_record_refund(text) from public,anon,authenticated,service_role;
grant execute on function public.support_record_refund(text) to service_role;
