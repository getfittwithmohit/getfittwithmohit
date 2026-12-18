-- ============================================================================
-- GetFittWithMohit — Coach morning brief (Dec 2026)
--
-- Run this ENTIRE file in the Supabase SQL Editor before merging the PR.
-- Safe to re-run. Requires supabase/courses_and_audios.sql (gfm_is_coach()).
--
-- Additive only:
--   coach_push_subscriptions  Mohit's own phones/browsers for the 7 am push
--                             (client phones stay in push_subscriptions)
--   coach_brief_log           one row per day the brief went out, so it is
--                             sent once even if two scheduled runs overlap
--
-- Sending rides on the existing every-15-minutes reminders job
-- (supabase/phase3_reminders.sql): no new schedule to set up.
--
-- To undo: drop table if exists public.coach_brief_log, public.coach_push_subscriptions;
-- ============================================================================

create table if not exists public.coach_push_subscriptions (
  endpoint      text primary key,
  p256dh        text not null,
  auth          text not null,
  user_agent    text,
  created_at    timestamptz not null default now(),
  last_sent_at  timestamptz
);

create table if not exists public.coach_brief_log (
  day       date primary key,            -- IST day
  sent_at   timestamptz not null default now(),
  pushed    integer not null default 0,
  emailed   boolean not null default false,
  error     text
);

alter table public.coach_push_subscriptions enable row level security;
alter table public.coach_brief_log enable row level security;

drop policy if exists "coach full access" on public.coach_push_subscriptions;
create policy "coach full access" on public.coach_push_subscriptions
  for all using (public.gfm_is_coach()) with check (public.gfm_is_coach());

drop policy if exists "coach full access" on public.coach_brief_log;
create policy "coach full access" on public.coach_brief_log
  for all using (public.gfm_is_coach()) with check (public.gfm_is_coach());
