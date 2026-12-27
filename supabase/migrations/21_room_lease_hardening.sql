-- v21: a room lease expires even before the scheduled cleanup runs. Keep
-- membership/authority transitions under the same room lock and do not let
-- a stale owner delete the room, promote DJs or rejoin with their old role.

do $room_policies$
begin
  drop policy if exists "public rooms and joined rooms are visible" on public.rooms;
  create policy "public rooms and joined rooms are visible" on public.rooms for select
    using (not is_private or public.in_room(id));
  drop policy if exists "owner deletes room" on public.rooms;
  create policy "owner deletes room" on public.rooms for delete to authenticated
    using (owner_id=auth.uid() and public.in_room(id));
  drop policy if exists "users leave rooms themselves" on public.room_members;
  create policy "users leave rooms themselves" on public.room_members for delete to authenticated using (
    auth.uid()=user_id or (public.in_room(room_id) and exists(
      select 1 from public.rooms r where r.id=room_id and r.owner_id=auth.uid())));
  -- Only the approval RPC may approve; a listener cannot create an already
  -- accepted request or impersonate another submitter.
  drop policy if exists "members request tracks" on public.room_requests;
  create policy "members request tracks" on public.room_requests for insert to authenticated
    with check (auth.uid()=user_id and public.in_room(room_id) and status='pending');
  -- Existing queue commands are direct insert/delete and position updates.
  drop policy if exists "djs manage the queue" on public.room_queue;
  drop policy if exists "djs add their own queue tracks" on public.room_queue;
  drop policy if exists "djs reorder the queue" on public.room_queue;
  drop policy if exists "djs remove queue tracks" on public.room_queue;
  create policy "djs add their own queue tracks" on public.room_queue for insert to authenticated
    with check (public.can_dj(room_id) and added_by=auth.uid());
  create policy "djs reorder the queue" on public.room_queue for update to authenticated
    using (public.can_dj(room_id)) with check (public.can_dj(room_id));
  create policy "djs remove queue tracks" on public.room_queue for delete to authenticated
    using (public.can_dj(room_id));
end $room_policies$;

create or replace function public.rooms_guard()
returns trigger language plpgsql security invoker set search_path = pg_catalog, public as $$
begin
  if current_user <> (select pg_get_userbyid(relowner) from pg_class where oid = 'public.rooms'::regclass)
     and not public.is_service_role() then
    new.id := old.id;
    new.created_at := old.created_at;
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

-- Naming, topic, lock and ownership changes should not rewind a playing track.
-- A client-provided timestamp is never authoritative, and a no-op cannot
-- reset the elapsed position of the last actually published playback state.
create or replace function public.touch_rooms_updated_at()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if new.track is not distinct from old.track
     and new.position is not distinct from old.position
     and new.playing is not distinct from old.playing then
    new.updated_at := old.updated_at;
  else
    new.updated_at := clock_timestamp();
  end if;
  return new;
end $$;

-- Rejoins must settle prior leases BEFORE inserting/refreshing a membership.
-- If no member survived the lease timeout, delete the room and return SQL
-- NULL (the existing client already handles a missing room). A new entrant
-- does not resurrect an expired room or inherit a stale role.
create or replace function public.join_room(code text)
returns public.rooms language plpgsql security definer set search_path = pg_catalog, public as $$
declare uid uuid := auth.uid(); room public.rooms; rid uuid;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  select a.id into rid from public.rooms a where a.join_code=upper(btrim(code)) for update;
  if not found then raise exception 'no such room'; end if;
  perform public.room_remove_expired(rid);
  select * into room from public.rooms where id=rid;
  if not found then return null; end if;
  insert into public.room_members(room_id,user_id,last_seen_at) values(rid,uid,clock_timestamp())
    on conflict(room_id,user_id) do update set last_seen_at=excluded.last_seen_at;
  return room;
end $$;
revoke all on function public.join_room(text) from public,anon;
grant execute on function public.join_room(text) to authenticated;

create or replace function public.join_room_by_id(r uuid)
returns public.rooms language plpgsql security definer set search_path = pg_catalog, public as $$
declare uid uuid := auth.uid(); room public.rooms;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  select * into room from public.rooms where id=r for update;
  if not found then raise exception 'no such room'; end if;
  if room.is_private and not exists(select 1 from public.room_members m where m.room_id=r
      and m.user_id=uid and m.last_seen_at>=clock_timestamp()-interval '120 seconds') then
    raise exception 'this room is private, please join with code';
  end if;
  perform public.room_remove_expired(r);
  select * into room from public.rooms where id=r;
  if not found then return null; end if;
  insert into public.room_members(room_id,user_id,last_seen_at) values(r,uid,clock_timestamp())
    on conflict(room_id,user_id) do update set last_seen_at=excluded.last_seen_at;
  return room;
end $$;
revoke all on function public.join_room_by_id(uuid) from public,anon;
grant execute on function public.join_room_by_id(uuid) to authenticated;

create or replace function public.room_heartbeat(r uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare uid uuid := auth.uid(); answer jsonb;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  perform 1 from public.rooms where id=r for update;
  if not found then return jsonb_build_object('active',false,'ttl_seconds',120); end if;
  -- A non-member cannot trigger room maintenance. For a known member, an
  -- expired heartbeat must settle their old lease, not merely return false.
  if not exists(select 1 from public.room_members m where m.room_id=r and m.user_id=uid) then
    return jsonb_build_object('active',false,'ttl_seconds',120);
  end if;
  update public.room_members set last_seen_at=clock_timestamp()
   where room_id=r and user_id=uid and last_seen_at>=clock_timestamp()-interval '120 seconds';
  if not found then
    perform public.room_remove_expired(r);
    return jsonb_build_object('active',false,'ttl_seconds',120);
  end if;
  perform public.room_remove_expired(r);
  select jsonb_build_object('active',true,'owner_id',a.owner_id,'role',m.role,'ttl_seconds',120)
    into answer from public.rooms a join public.room_members m on m.room_id=a.id
   where a.id=r and m.user_id=uid;
  return coalesce(answer,jsonb_build_object('active',false,'ttl_seconds',120));
end $$;
revoke all on function public.room_heartbeat(uuid) from public,anon;
grant execute on function public.room_heartbeat(uuid) to authenticated;

create or replace function public.set_room_role(room uuid,member uuid,new_role text)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if new_role is null or new_role not in ('dj','listener') then raise exception 'role must be dj or listener'; end if;
  perform 1 from public.rooms r where r.id=room and r.owner_id=uid for update;
  if not found then raise exception 'not your room'; end if;
  if not exists(select 1 from public.room_members m where m.room_id=room and m.user_id=uid
     and m.role='owner' and m.last_seen_at>=clock_timestamp()-interval '120 seconds') then
    raise exception 'your room membership has expired';
  end if;
  if member=uid then return; end if;
  update public.room_members m set role=new_role where m.room_id=room and m.user_id=member
     and m.role<>'owner' and m.last_seen_at>=clock_timestamp()-interval '120 seconds';
  if not found then raise exception 'recipient is not active in this room'; end if;
end $$;
revoke all on function public.set_room_role(uuid,uuid,text) from public,anon;
grant execute on function public.set_room_role(uuid,uuid,text) to authenticated;

-- Queue reorders cannot replace the original track, creator or room identity.
-- The definer approval handler can still insert a listener's request.
create or replace function public.room_queue_guard()
returns trigger language plpgsql security invoker set search_path = pg_catalog, public as $$
begin
  if current_user <> (select pg_get_userbyid(relowner) from pg_class where oid='public.room_queue'::regclass)
     and not public.is_service_role() then
    new.id := old.id;
    new.room_id := old.room_id;
    new.added_by := old.added_by;
    new.track := old.track;
    new.created_at := old.created_at;
  end if;
  return new;
end $$;
drop trigger if exists room_queue_guard_trg on public.room_queue;
create trigger room_queue_guard_trg before update on public.room_queue
  for each row execute function public.room_queue_guard();

-- Serialize request approval/decline with ownership changes and one another.
-- Lock room before request to match room delete/cascade's lock order. Re-read
-- the request under that lock; two DJs approving one request queue it once.
create or replace function public.approve_request(req bigint)
returns boolean language plpgsql security definer set search_path = pg_catalog, public as $$
declare item public.room_requests; rid uuid; next_pos double precision;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select room_id into rid from public.room_requests where id=req;
  if not found then raise exception 'no such request or not a dj here'; end if;
  perform 1 from public.rooms where id=rid for update;
  if not found or not exists(select 1 from public.room_members m where m.room_id=rid
      and m.user_id=auth.uid() and m.role in ('owner','dj') and m.last_seen_at>=clock_timestamp()-interval '120 seconds') then
    raise exception 'no such request or not a dj here';
  end if;
  select * into item from public.room_requests where id=req and room_id=rid for update;
  if not found then return false; end if;
  if item.status<>'pending' then return false; end if;
  select coalesce(max(position),0)+1 into next_pos from public.room_queue where room_id=rid;
  update public.room_requests set status='approved' where id=req;
  insert into public.room_queue(room_id,position,track,added_by) values(rid,next_pos,item.track,item.user_id);
  return true;
end $$;
revoke all on function public.approve_request(bigint) from public,anon;
grant execute on function public.approve_request(bigint) to authenticated;

create or replace function public.decline_request(req bigint)
returns boolean language plpgsql security definer set search_path = pg_catalog, public as $$
declare rid uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select room_id into rid from public.room_requests where id=req;
  if not found then raise exception 'no such request or not a dj here'; end if;
  perform 1 from public.rooms where id=rid for update;
  if not found or not exists(select 1 from public.room_members m where m.room_id=rid
      and m.user_id=auth.uid() and m.role in ('owner','dj') and m.last_seen_at>=clock_timestamp()-interval '120 seconds') then
    raise exception 'no such request or not a dj here';
  end if;
  update public.room_requests set status='declined' where id=req and room_id=rid and status='pending';
  return found;
end $$;
revoke all on function public.decline_request(bigint) from public,anon;
grant execute on function public.decline_request(bigint) to authenticated;
notify pgrst,'reload schema';
