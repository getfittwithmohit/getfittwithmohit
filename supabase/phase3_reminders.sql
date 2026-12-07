-- ============================================================================
-- GetFittWithMohit — Phase 3: phone reminders (web push), Dec 2026
--
-- Run this ENTIRE file in the Supabase SQL Editor. Safe to re-run.
--
-- BEFORE running: replace PASTE_CRON_SECRET_HERE (near the bottom) with the
-- CRON_SECRET value from Vercel → Project → Settings → Environment Variables.
--
-- 1. push_subscriptions — one row per phone a client turned reminders on
-- 2. reminder_settings  — each client's on/off switches and times (no row =
--                          defaults: ritual 6:30 AM, check-in 9:00 PM,
--                          streak last call 10:30 PM, Sunday weekly check-in)
-- 3. reminder_log       — what was sent, so nothing is ever sent twice a day
-- 4. A Supabase scheduled job that calls the app every 15 minutes
--    (/api/cron/reminders). Vercel's own scheduler only runs once a day.
--
-- All three tables are written only by the app's server (service role):
-- RLS is on with no policies, so the browser can't read or write them.
--
-- Undo:
--   select cron.unschedule('gfm-reminders');
--   drop table if exists public.reminder_log, public.reminder_settings, public.push_subscriptions;
-- ============================================================================

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_sent_at timestamptz
);
create index if not exists push_subscriptions_client_idx on public.push_subscriptions (client_id);
alter table public.push_subscriptions enable row level security;

create table if not exists public.reminder_settings (
  client_id uuid primary key references public.clients(id) on delete cascade,
  morning_on boolean not null default true,
  morning_time time not null default '06:30',
  evening_on boolean not null default true,
  evening_time time not null default '21:00',
  last_call_on boolean not null default true,
  weekly_on boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.reminder_settings enable row level security;

create table if not exists public.reminder_log (
  client_id uuid not null references public.clients(id) on delete cascade,
  kind text not null,          -- morning | evening | last_call | weekly
  sent_on date not null,       -- India date
  sent_at timestamptz not null default now(),
  delivered integer not null default 0,
  primary key (client_id, kind, sent_on)
);
alter table public.reminder_log enable row level security;


-- ----------------------------------------------------------------------------
-- Every 15 minutes: ask the app to send whatever reminders are due.
-- ----------------------------------------------------------------------------
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule(jobid) from cron.job where jobname = 'gfm-reminders';

select cron.schedule(
  'gfm-reminders',
  '*/15 * * * *',
  $job$
    select net.http_get(
      url := 'https://getfittwithmohit.vercel.app/api/cron/reminders',
      headers := jsonb_build_object('Authorization', 'Bearer PASTE_CRON_SECRET_HERE'),
      timeout_milliseconds := 60000
    );
  $job$
);


-- Check: the job is scheduled, and the tables exist
select jobname, schedule, active from cron.job where jobname = 'gfm-reminders';
select table_name from information_schema.tables
where table_schema = 'public' and table_name in ('push_subscriptions', 'reminder_settings', 'reminder_log');
