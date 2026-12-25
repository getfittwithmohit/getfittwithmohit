-- ============================================================================
-- GetFittWithMohit — Backup plan ("No gym today?")
--
-- Run this ENTIRE file in the Supabase SQL Editor, in one go. Safe to re-run.
-- Requires supabase/workouts.sql, workout_flex.sql and workout_hiit.sql.
--
-- A client can have one backup (home) plan next to their active gym plan.
-- Nothing existing changes:
--   1. workout_plans.status gets a third value, 'backup'. The active plan
--      stays 'active', so everything that reads it works as before.
--   2. At most one backup plan per client.
--   3. workout_logs.entry_type gets 'backup' — a workout done from the backup
--      plan. Earns the same XP and counts for the week, but doesn't move the
--      gym plan on.
--   4. gfm_set_backup_plan — copies a template to a client as their backup
--      and archives the previous backup. The gym plan is not touched.
--      Coach only.
--
-- To undo: supabase/workout_backup_plan_rollback.sql
-- ============================================================================

alter table public.workout_plans drop constraint if exists workout_plans_status_check;
alter table public.workout_plans add constraint workout_plans_status_check
  check (status in ('active', 'archived', 'backup'));

create unique index if not exists workout_plans_one_backup
  on public.workout_plans(client_id) where client_id is not null and status = 'backup';

alter table public.workout_logs drop constraint if exists workout_logs_entry_type_check;
alter table public.workout_logs add constraint workout_logs_entry_type_check
  check (entry_type in ('plan', 'marked', 'own', 'backup'));

create or replace function public.gfm_set_backup_plan(p_plan_id uuid, p_client_id uuid)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_new uuid;
begin
  if not coalesce(gfm_is_coach(), false) then
    raise exception 'Only the coach can set a backup plan';
  end if;
  if p_client_id is null then
    raise exception 'Choose a client';
  end if;

  -- Copy as a template first: copying straight to the client would archive
  -- their active gym plan
  v_new := gfm_copy_plan(p_plan_id, null, null, null);

  update workout_plans set status = 'archived', updated_at = now()
  where client_id = p_client_id and status = 'backup';

  -- Always rolling: a backup is done on whichever day the gym isn't possible
  update workout_plans
  set client_id = p_client_id, status = 'backup', kind = 'plan', schedule_type = 'rolling', updated_at = now()
  where id = v_new;

  return v_new;
end;
$$;

revoke all on function public.gfm_set_backup_plan(uuid, uuid) from public, anon;
grant execute on function public.gfm_set_backup_plan(uuid, uuid) to authenticated;
