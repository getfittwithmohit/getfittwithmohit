-- ============================================================================
-- GetFittWithMohit — Sunday weekly reports: who has been sent what
--
-- Run this ENTIRE file in the Supabase SQL Editor, in one go. Safe to re-run.
-- Requires supabase/courses_and_audios.sql (gfm_is_coach()).
--
-- Additive only: one new table, weekly_report_sends. The reports themselves
-- are NOT stored — they're computed on demand from daily_checkins,
-- weekly_checkins and the leaderboard. This table only remembers which
-- clients the coach has already sent a week's report to (WhatsApp copy or
-- email), so nobody is missed or emailed twice. Nothing existing changes.
--
-- To undo: supabase/weekly_reports_rollback.sql
-- ============================================================================

create table if not exists public.weekly_report_sends (
  id          uuid primary key default gen_random_uuid(),
  client_id   uuid not null references public.clients(id) on delete cascade,
  week_start  date not null,                 -- Monday of the reported week (India time)
  channel     text not null check (channel in ('whatsapp', 'email')),
  tier        text check (tier in ('green', 'amber', 'red')),
  sent_at     timestamptz not null default now(),
  unique (client_id, week_start, channel)
);
create index if not exists weekly_report_sends_week_idx on public.weekly_report_sends(week_start);

alter table public.weekly_report_sends enable row level security;

drop policy if exists "coach full access" on public.weekly_report_sends;
create policy "coach full access" on public.weekly_report_sends
  for all using (public.gfm_is_coach()) with check (public.gfm_is_coach());
