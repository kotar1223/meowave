-- Room presence uses database time. Clients send a heartbeat every 20–30 s;
-- the 120 s lease covers jitter and most background timer throttling.
alter table public.room_members add column if not exists last_seen_at timestamptz;
update public.room_members set last_seen_at = clock_timestamp() where last_seen_at is null;
alter table public.room_members alter column last_seen_at set default clock_timestamp();
alter table public.room_members alter column last_seen_at set not null;
create index if not exists room_members_seen_idx on public.room_members (last_seen_at, room_id);

-- Access checks expire with the lease, even if a cleanup job hasn't run yet.
create or replace function public.in_room(r uuid)
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select exists (select 1 from public.room_members m where m.room_id = r
                 and m.user_id = auth.uid() and m.last_seen_at >= statement_timestamp() - interval '120 seconds')
$$;
create or replace function public.can_dj(r uuid)
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select exists (select 1 from public.room_members m where m.room_id = r
                 and m.user_id = auth.uid() and m.last_seen_at >= statement_timestamp() - interval '120 seconds'
                 and m.role in ('owner', 'dj'))
$$;
drop policy if exists "djs update playback state" on public.rooms;
create policy "djs update playback state" on public.rooms for update
  using (public.can_dj(id)) with check (public.can_dj(id));
drop policy if exists "members of a visible room are listed" on public.room_members;
create policy "members of a visible room are listed" on public.room_members for select
  using (last_seen_at >= statement_timestamp() - interval '120 seconds' and
    (public.in_room(room_id) or exists(select 1 from public.rooms r where r.id = room_id and not r.is_private)));

-- Only an owner-authorized RPC acting as the owning role may change owner_id.
-- SECURITY INVOKER is deliberate: PostgREST table updates run as the API role.
create or replace function public.rooms_guard()
returns trigger language plpgsql security invoker set search_path = pg_catalog, public as $$
begin
  if current_user <> (select pg_get_userbyid(relowner) from pg_class where oid = 'public.rooms'::regclass)
     and not public.is_service_role() then
    new.owner_id := old.owner_id;
    if auth.uid() is distinct from old.owner_id then
      new.join_code := old.join_code;
      new.is_private := old.is_private;
      new.name := old.name;
      new.topic := old.topic;
    end if;
  end if;
  return new;
end $$;

-- Keep the playback clock stable on an administrative owner-only update.
create or replace function public.touch_rooms_updated_at()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if new.owner_id is distinct from old.owner_id
     and new.track is not distinct from old.track
     and new.position is not distinct from old.position
     and new.playing is not distinct from old.playing then
    new.updated_at := old.updated_at;
  else
    new.updated_at := clock_timestamp();
  end if;
  return new;
end $$;

-- Caller-independent helpers are private to the definer, and run under one
-- room-row lock; public RPCs always acquire the same lock before editing members.
create or replace function public.room_settle_presence(r uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  host uuid;
  successor uuid;
  cutoff timestamptz := clock_timestamp() - interval '120 seconds';
begin
  select owner_id into host from public.rooms where id = r for update;
  if not found then return; end if;
  if exists (select 1 from public.room_members
      where room_id = r and user_id = host and last_seen_at >= cutoff) then return; end if;
  select m.user_id into successor from public.room_members m
   where m.room_id = r and m.last_seen_at >= cutoff
   order by (m.role = 'dj') desc, m.joined_at, m.user_id
   limit 1;
  if successor is null then
    delete from public.rooms where id = r;
    return;
  end if;
  update public.room_members set role = 'listener' where room_id = r and role = 'owner' and user_id <> successor;
  update public.room_members set role = 'owner' where room_id = r and user_id = successor;
  update public.rooms set owner_id = successor where id = r;
end $$;
revoke all on function public.room_settle_presence(uuid) from public, anon, authenticated;

create or replace function public.room_remove_expired(r uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  perform 1 from public.rooms where id = r for update;
  if not found then return; end if;
  delete from public.room_members where room_id = r and last_seen_at < clock_timestamp() - interval '120 seconds';
  perform public.room_settle_presence(r);
end $$;
revoke all on function public.room_remove_expired(uuid) from public, anon, authenticated;

-- Preserve cleanup on old-client direct deletes and foreign-key cascades. If
-- an RPC already holds the room while acquiring membership locks, skipping
-- an unrelated transaction's room lock avoids reversing the lock order here.
create or replace function public.room_cleanup()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  perform 1 from public.rooms where id = old.room_id for update skip locked;
  if found then perform public.room_settle_presence(old.room_id); end if;
  return old;
end $$;

create or replace function public.join_room(code text)
returns public.rooms language plpgsql security definer set search_path = pg_catalog, public as $$
declare uid uuid := auth.uid(); room public.rooms;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  select * into room from public.rooms where join_code = upper(btrim(code)) for update;
  if not found then raise exception 'no such room'; end if;
  insert into public.room_members(room_id, user_id, last_seen_at)
    values(room.id, uid, clock_timestamp())
    on conflict(room_id, user_id) do update set last_seen_at = excluded.last_seen_at;
  perform public.room_remove_expired(room.id);
  select * into room from public.rooms where id = room.id;
  return room;
end $$;
revoke all on function public.join_room(text) from public, anon;
grant execute on function public.join_room(text) to authenticated;

create or replace function public.join_room_by_id(r uuid)
returns public.rooms language plpgsql security definer set search_path = pg_catalog, public as $$
declare uid uuid := auth.uid(); room public.rooms;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  select * into room from public.rooms where id = r for update;
  if not found then raise exception 'no such room'; end if;
  if room.is_private and not exists (select 1 from public.room_members
       where room_id = r and user_id = uid and last_seen_at >= clock_timestamp() - interval '120 seconds') then
    raise exception 'this room is private, please join with code';
  end if;
  insert into public.room_members(room_id, user_id, last_seen_at)
    values(r, uid, clock_timestamp())
    on conflict(room_id, user_id) do update set last_seen_at = excluded.last_seen_at;
  perform public.room_remove_expired(r);
  select * into room from public.rooms where id = r;
  return room;
end $$;
revoke all on function public.join_room_by_id(uuid) from public, anon;
grant execute on function public.join_room_by_id(uuid) to authenticated;

create or replace function public.room_heartbeat(r uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare uid uuid := auth.uid(); answer jsonb;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  perform 1 from public.rooms where id = r for update;
  if not found then return jsonb_build_object('active', false, 'ttl_seconds', 120); end if;
  update public.room_members set last_seen_at = clock_timestamp()
   where room_id = r and user_id = uid and last_seen_at >= clock_timestamp() - interval '120 seconds';
  if not found then return jsonb_build_object('active', false, 'ttl_seconds', 120); end if;
  perform public.room_remove_expired(r);
  select jsonb_build_object('active', true, 'owner_id', a.owner_id, 'role', m.role, 'ttl_seconds', 120)
    into answer from public.rooms a join public.room_members m on m.room_id = a.id
   where a.id = r and m.user_id = uid;
  return coalesce(answer, jsonb_build_object('active', false, 'ttl_seconds', 120));
end $$;
revoke all on function public.room_heartbeat(uuid) from public, anon;
grant execute on function public.room_heartbeat(uuid) to authenticated;

create or replace function public.leave_room(r uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not authenticated'; end if;
  perform 1 from public.rooms where id = r for update;
  if not found then return; end if;
  delete from public.room_members where room_id = r and user_id = uid;
  if found then perform public.room_remove_expired(r); end if;
end $$;
revoke all on function public.leave_room(uuid) from public, anon;
grant execute on function public.leave_room(uuid) to authenticated;

create or replace function public.room_transfer(r uuid, recipient uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not authenticated'; end if;
  perform 1 from public.rooms where id = r and owner_id = uid for update;
  if not found then raise exception 'not your room'; end if;
  if not exists (select 1 from public.room_members where room_id = r and user_id = uid
                  and last_seen_at >= clock_timestamp() - interval '120 seconds') then
    raise exception 'your room membership has expired';
  end if;
  if recipient = uid then return; end if;
  if not exists (select 1 from public.room_members where room_id = r and user_id = recipient
                  and last_seen_at >= clock_timestamp() - interval '120 seconds') then
    raise exception 'recipient is not active in this room';
  end if;
  update public.room_members set role = 'dj' where room_id = r and user_id = uid;
  update public.room_members set role = 'owner' where room_id = r and user_id = recipient;
  update public.rooms set owner_id = recipient where id = r;
end $$;
revoke all on function public.room_transfer(uuid, uuid) from public, anon;
grant execute on function public.room_transfer(uuid, uuid) to authenticated;

create or replace function public.room_kick(r uuid, recipient uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not authenticated'; end if;
  perform 1 from public.rooms where id = r and owner_id = uid for update;
  if not found then raise exception 'not your room'; end if;
  if not exists (select 1 from public.room_members where room_id = r and user_id = uid
                  and last_seen_at >= clock_timestamp() - interval '120 seconds') then
    raise exception 'your room membership has expired';
  end if;
  if recipient = uid then raise exception 'use leave_room'; end if;
  delete from public.room_members where room_id = r and user_id = recipient;
  perform public.room_remove_expired(r);
end $$;
revoke all on function public.room_kick(uuid, uuid) from public, anon;
grant execute on function public.room_kick(uuid, uuid) to authenticated;

-- Cron handles cases where the final connected browser crashed. Bounded and
-- locked in the same order as the join/leave path. No access for API users.
create or replace function public.room_prune_expired()
returns integer language plpgsql security definer set search_path = pg_catalog, public as $$
declare row record; swept integer := 0;
begin
  for row in
    select a.id from public.rooms a
    where exists (select 1 from public.room_members m where m.room_id = a.id
                   and m.last_seen_at < clock_timestamp() - interval '120 seconds')
       or not exists (select 1 from public.room_members m where m.room_id = a.id and m.user_id = a.owner_id)
    order by a.created_at limit 100 for update of a skip locked
  loop
    perform public.room_remove_expired(row.id);
    swept := swept + 1;
  end loop;
  return swept;
end $$;
revoke all on function public.room_prune_expired() from public, anon, authenticated;
grant execute on function public.room_prune_expired() to service_role;

do $room_schedule$
begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    begin
      execute 'select cron.schedule($1,$2,$3)'
        using 'meowave-room-sweep', '* * * * *', 'select public.room_prune_expired()';
    exception when insufficient_privilege then
      raise notice 'Meowave: schedule meowave-room-sweep through Supabase Cron';
    end;
  else
    raise notice 'Meowave: pg_cron not enabled; set up meowave-room-sweep through Supabase Cron';
  end if;
end
$room_schedule$;

-- Return only operational flags, never object names/content or account records.
create or replace function public.meowave_storage_health()
returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare auto_cleanup boolean := false;
begin
  if to_regclass('cron.job') is not null then
    begin
      execute 'select exists (select 1 from cron.job where jobname = $1 and active)'
        into auto_cleanup using 'meowave-room-sweep';
    exception when insufficient_privilege then auto_cleanup := false;
    end;
  end if;
  return jsonb_build_object(
    'avatars_ready', exists(select 1 from storage.buckets where id = 'avatars' and public)
      and (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects'
       and policyname in ('avatar images are publicly readable','users upload own avatar','users update own avatar','users delete own avatar')) = 4,
    'banners_ready', exists(select 1 from storage.buckets where id = 'banners' and public)
      and (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects'
       and policyname in ('banners are publicly readable','users upload own banner','users update own banner','users delete own banner')) = 4,
    'chat_media_ready', exists(select 1 from storage.buckets where id = 'chat-media' and not public)
      and (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects'
       and policyname in ('chat media: upload into own folder','chat media: friends and co-members read','chat media: delete own files')) = 3,
    'room_auto_cleanup', auto_cleanup);
exception when invalid_schema_name or undefined_table or insufficient_privilege then
  return jsonb_build_object('avatars_ready',false,'banners_ready',false,'chat_media_ready',false,'room_auto_cleanup',auto_cleanup);
end $$;
revoke all on function public.meowave_storage_health() from public, anon;
grant execute on function public.meowave_storage_health() to authenticated;
notify pgrst, 'reload schema';
