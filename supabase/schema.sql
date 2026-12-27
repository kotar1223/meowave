-- Meowave: full database schema, one file.
--
-- This is a psql manifest of migrations/*.sql in order, kept as a single entry
-- point so a fresh database can be brought up with one command:
--
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/FULL_SCHEMA.sql
-- Use FULL_SCHEMA.sql for Supabase SQL Editor and to publish the version RPC.
--
-- Everything is idempotent (create if not exists / create or replace / drop
-- policy if exists), so running it against an existing database is safe and is
-- the normal way to apply changes.
--
-- After this, seed the badge catalog and promo codes:
--
--   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node supabase/seed_badges.mjs
--
-- The badge catalog is not seeded by SQL: seed_badges.mjs is the single source
-- and reads src/assets/badges/badges.json directly, so the catalog cannot drift
-- from the art the app ships. It also mints promo codes without ever committing
-- the plaintext.

\set ON_ERROR_STOP on
\echo '== 01_core: profiles, playlists, favorites =='
\ir migrations/01_core.sql

\echo '== 02_profile_extended: banner, stats, leaderboards =='
\ir migrations/02_profile_extended.sql

\echo '== 03_badges: catalog, ownership, promo codes =='
\ir migrations/03_badges.sql

\echo '== 04_social: friends, rooms, messages, presence =='
\ir migrations/04_social.sql

\echo '== 05_favorites: account-synced favorites =='
\ir migrations/05_favorites.sql

\echo '== 06_badges_v2: 36-badge catalog, new metrics, pinned badges =='
\ir migrations/06_badges_v2.sql

\echo '== 07_playlists_v2: user playlists with metadata =='
\ir migrations/07_playlists_v2.sql

\echo '== 08_artists_and_prefs: followed artists, EQ presets, prefs =='
\ir migrations/08_artists_and_prefs.sql

\echo '== 09_hardening: server-owned stats, guarded profile writes, indexes =='
\ir migrations/09_hardening.sql

\echo '== 10_social2: group chats, room queue, privacy, leaderboard =='
\ir migrations/10_social2.sql

\echo '== 11_social_fix: social repair functions and policies =='
\ir migrations/11_social_fix.sql

\echo '== 12_social_fix: standalone social recovery =='
\ir migrations/12_social_fix.sql

\echo '== 13_security_fix: audit fixes (badge privacy, requests, chats, promo throttle) =='
\ir migrations/13_security_fix.sql

\echo '== 14_privacy_and_equipped_badge: enforce privacy.hours, add profiles.equipped_badge =='
\ir migrations/14_privacy_and_equipped_badge.sql

\echo '== 15_presence_listening: listening time survives a failing achievements check, honest presence =='
\ir migrations/15_presence_listening.sql

\echo '== 16_messenger_e2e: edits, read receipts, replies, end-to-end encryption, three badges =='
\ir migrations/16_messenger_e2e.sql

\echo '== 17_chat_media: full-size pictures and GIFs in chats, encrypted on the device =='
\ir migrations/17_chat_media.sql

\echo '== 18_room_presence: heartbeat, room cleanup, owner handoff and Storage diagnostics =='
\ir migrations/18_room_presence.sql

\echo '== 19_playlist_import: atomic save and stable source identities =='
\ir migrations/19_playlist_import.sql

\echo '== 20_supporter_stars: Telegram receipts and protected beta downloads =='
\ir migrations/20_supporter_stars.sql

\echo '== 21_room_lease_hardening: stale authority, rejoin and request serialization =='
\ir migrations/21_room_lease_hardening.sql

\echo '== 22_support_without_profile: optional unlinked donations (disabled by default) =='
\ir migrations/22_support_without_profile.sql

\echo ''
\echo 'Included files finished. Use FULL_SCHEMA.sql to verify and publish the version marker.'
\echo '  SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node supabase/seed_badges.mjs'
