-- Stable identities survive restarts, retries and imports from other devices.
alter table public.playlists add column if not exists client_key text;
alter table public.playlists add column if not exists import_key text;
create unique index if not exists playlists_owner_client_key_idx
  on public.playlists(owner_id, client_key) where client_key is not null;
create unique index if not exists playlists_owner_import_key_idx
  on public.playlists(owner_id, import_key) where import_key is not null;

create or replace function public.save_local_playlist(
  client_key text, name text, cover text default null,
  tracks jsonb default '[]'::jsonb, import_key text default null
) returns uuid language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  uid uuid := auth.uid();
  key_local text := nullif(btrim(client_key), '');
  key_import text := nullif(btrim(import_key), '');
  label text := left(btrim(name), 60);
  payload jsonb := coalesce(tracks, '[]'::jsonb);
  pid uuid;
  existing_positions jsonb;
  after_position bigint;
  prior_count integer;
  incoming_new integer;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if key_local is null or length(key_local) > 160 then raise exception 'invalid playlist client key'; end if;
  if key_import is not null and length(key_import) > 400 then raise exception 'invalid playlist import key'; end if;
  if label is null or label = '' then raise exception 'invalid playlist name'; end if;
  if length(cover) > 2097152 then raise exception 'playlist cover too large'; end if;
  if jsonb_typeof(payload) <> 'array' then raise exception 'playlist tracks must be an array'; end if;
  if jsonb_array_length(payload) > 2000 then raise exception 'playlist too large (maximum 2000 tracks)'; end if;
  if exists (
    select 1 from jsonb_array_elements(payload) t(value)
    where jsonb_typeof(value) <> 'object'
       or coalesce(length(btrim(value ->> 'source')), 0) not between 1 and 32
       or coalesce(length(btrim(value ->> 'source_track_id')), 0) not between 1 and 512
  ) then raise exception 'invalid playlist track identity'; end if;
  -- Deduplicate inputs before playlist_sync's ON CONFLICT cannot consume the
  -- same row twice; keep ordering of the first occurrence.
  select coalesce(jsonb_agg(value order by ord), '[]'::jsonb) into payload from (
    select distinct on (value ->> 'source', value ->> 'source_track_id') value, ord
    from jsonb_array_elements(payload) with ordinality t(value,ord)
    order by value ->> 'source', value ->> 'source_track_id', ord
  ) first_tracks;

  perform pg_advisory_xact_lock(hashtextextended('meowave-playlist-import:' || uid::text, 0));
  select p.id into pid from public.playlists p
   where p.owner_id = uid and p.client_key = key_local for update;
  if found then return pid; end if;
  if key_import is not null then
    select p.id into pid from public.playlists p
     where p.owner_id = uid and p.import_key = key_import for update;
  end if;
  if pid is null then
    pid := public.create_playlist(label, false);
    update public.playlists p set client_key = key_local, import_key = key_import, cover_url = cover where p.id = pid;
    perform public.playlist_sync(pid, payload, true);
    return pid;
  end if;

  -- Re-import adds missing tracks and updates metadata without removing
  -- manually curated tracks or changing their positions.
  select count(*), coalesce(max(t.position), -10)::bigint, coalesce(
    jsonb_object_agg(jsonb_build_array(t.source, t.source_track_id)::text, t.position), '{}'::jsonb)
    into prior_count, after_position, existing_positions
    from public.playlist_tracks t where t.playlist_id = pid;
  select count(*) into incoming_new
    from jsonb_array_elements(payload) e
   where not (existing_positions ? (jsonb_build_array(e ->> 'source', e ->> 'source_track_id')::text));
  if prior_count + incoming_new > 2000 then raise exception 'playlist too large (maximum 2000 tracks)'; end if;
  perform public.playlist_sync(pid, payload, false);
  update public.playlist_tracks t set position = coalesce(
       (existing_positions ->> (jsonb_build_array(t.source, t.source_track_id)::text))::int,
       least(2147483647, after_position + 10 * fresh.ord)::int)
    from jsonb_array_elements(payload) with ordinality fresh(value, ord)
   where t.playlist_id = pid and t.source = (fresh.value ->> 'source')
     and t.source_track_id = (fresh.value ->> 'source_track_id');
  update public.playlists p set cover_url = coalesce(p.cover_url, cover) where p.id = pid;
  return pid;
end $$;
revoke all on function public.save_local_playlist(text, text, text, jsonb, text) from public, anon;
grant execute on function public.save_local_playlist(text, text, text, jsonb, text) to authenticated;
notify pgrst, 'reload schema';
