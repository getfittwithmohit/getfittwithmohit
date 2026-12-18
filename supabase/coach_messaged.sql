-- ============================================================================
-- GetFittWithMohit — "Messaged" synced across devices (Dec 2026)
--
-- Run this ENTIRE file in the Supabase SQL Editor before merging the PR.
-- Safe to re-run. Requires supabase/courses_and_audios.sql (gfm_is_coach()).
--
-- One row per client per day Mohit messaged them from "Who needs you today",
-- so the tick shows on his phone and laptop alike. Additive only.
-- To undo: drop table if exists public.coach_messaged;
-- ============================================================================

create table if not exists public.coach_messaged (
  client_id     uuid not null references public.clients(id) on delete cascade,
  day           date not null,                       -- IST day
  messaged_at   timestamptz not null default now(),
  primary key (client_id, day)
);

alter table public.coach_messaged enable row level security;

drop policy if exists "coach full access" on public.coach_messaged;
create policy "coach full access" on public.coach_messaged
  for all using (public.gfm_is_coach()) with check (public.gfm_is_coach());
