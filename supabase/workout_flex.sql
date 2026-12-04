-- ============================================================================
-- GetFittWithMohit — Flexible workouts
--
-- Run this ENTIRE file in the Supabase SQL Editor, in one go. Safe to re-run.
-- Requires supabase/workouts.sql.
--
-- Additive only — two new columns, nothing existing changes:
--   1. workout_logs.entry_type
--        'plan'   — a plan session logged set by set (every existing row)
--        'marked' — "Already did this one": the client trained but didn't
--                   log it. Moves the plan on to the next session. Saved
--                   with completed_at empty, so it earns no workout XP
--                   (the client still gets the daily check-in XP for it).
--        'own'    — the client's own workout, not from the plan. Earns
--                   workout XP like a plan session; doesn't move the plan on.
--   2. exercises.is_custom / created_by_client — exercises a client typed in
--      for their own workout. Kept out of the coach's library list; created
--      only through the app's API.
--
-- To undo: supabase/workout_flex_rollback.sql
-- ============================================================================

alter table public.workout_logs
  add column if not exists entry_type text not null default 'plan';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'workout_logs_entry_type_check') then
    alter table public.workout_logs
      add constraint workout_logs_entry_type_check check (entry_type in ('plan', 'marked', 'own'));
  end if;
end $$;

alter table public.exercises
  add column if not exists is_custom boolean not null default false;
alter table public.exercises
  add column if not exists created_by_client uuid references public.clients(id) on delete set null;
