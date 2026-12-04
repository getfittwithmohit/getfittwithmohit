-- ============================================================================
-- GetFittWithMohit — Review call bookings (from cal.com)
--
-- Run this ENTIRE file in the Supabase SQL Editor, in one go. Safe to re-run.
-- Requires supabase/courses_and_audios.sql (gfm_is_coach()).
--
-- Additive only: one new table, call_bookings. cal.com sends every booking,
-- reschedule and cancellation to /api/calcom/webhook, which writes a row here
-- matched to the client by the email they booked with. Nothing existing
-- changes.
--
-- To undo: supabase/call_bookings_rollback.sql
-- ============================================================================

create table if not exists public.call_bookings (
  id              uuid primary key default gen_random_uuid(),
  cal_uid         text not null unique,                  -- cal.com booking uid
  client_id       uuid references public.clients(id) on delete cascade,  -- null = email didn't match a client
  attendee_name   text,
  attendee_email  text,
  start_time      timestamptz not null,
  end_time        timestamptz,
  status          text not null default 'booked' check (status in ('booked', 'cancelled', 'rescheduled')),
  meeting_url     text,
  replaced_by     text,                                  -- new cal_uid when rescheduled
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists call_bookings_client_idx on public.call_bookings(client_id, start_time desc);

alter table public.call_bookings enable row level security;

drop policy if exists "coach full access" on public.call_bookings;
create policy "coach full access" on public.call_bookings
  for all using (public.gfm_is_coach()) with check (public.gfm_is_coach());

-- Clients only read their own bookings. Writes come from the webhook
-- (service role), never from the app.
drop policy if exists "client reads own bookings" on public.call_bookings;
create policy "client reads own bookings" on public.call_bookings
  for select using (client_id in (select id from public.clients where auth_user_id = auth.uid()));
