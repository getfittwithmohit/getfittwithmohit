-- ============================================================================
-- GetFittWithMohit — Referral Moments (Dec 2026)
--
-- Run this ENTIRE file in the Supabase SQL Editor, in one go, BEFORE merging
-- the Referral Moments pull request. Safe to re-run.
-- Requires supabase/courses_and_audios.sql (gfm_is_coach()).
--
-- Additive only: two new coach-only tables. Nothing existing changes.
--
--   referral_asks   one row per client per stage once Mohit has asked
--                   (asked → referred / not now). The stage itself is worked
--                   out live in lib/coach/referrals.ts — no cron.
--   referral_leads  the people a client referred, their status
--                   (new → contacted → call booked → joined / not interested)
--                   and the referrer's reward (1 month extra or 20% off).
--
-- To undo: supabase/referrals_rollback.sql
-- ============================================================================

create table if not exists public.referral_asks (
  id            uuid primary key default gen_random_uuid(),
  client_id     uuid not null references public.clients(id) on delete cascade,
  stage         text not null check (stage in ('early', 'first_win', 'momentum', 'transformation', 'renewal')),
  status        text not null default 'asked' check (status in ('asked', 'referred', 'not_now')),
  trigger_text  text,                                   -- the win shown when he asked, e.g. "4.2 kg + 3 in down"
  asked_at      timestamptz not null default now(),
  outcome_at    timestamptz,
  unique (client_id, stage)
);
create index if not exists referral_asks_client_idx on public.referral_asks(client_id, asked_at desc);

create table if not exists public.referral_leads (
  id                uuid primary key default gen_random_uuid(),
  referrer_id       uuid references public.clients(id) on delete set null,
  ask_id            uuid references public.referral_asks(id) on delete set null,
  name              text not null,
  phone             text,
  note              text,
  status            text not null default 'new' check (status in ('new', 'contacted', 'call_booked', 'joined', 'not_interested')),
  reward            text check (reward in ('extra_month', 'discount_20')),
  reward_given_at   timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists referral_leads_referrer_idx on public.referral_leads(referrer_id);

alter table public.referral_asks enable row level security;
alter table public.referral_leads enable row level security;

-- Coach only. Clients never see these tables.
drop policy if exists "coach full access" on public.referral_asks;
create policy "coach full access" on public.referral_asks
  for all using (public.gfm_is_coach()) with check (public.gfm_is_coach());

drop policy if exists "coach full access" on public.referral_leads;
create policy "coach full access" on public.referral_leads
  for all using (public.gfm_is_coach()) with check (public.gfm_is_coach());
