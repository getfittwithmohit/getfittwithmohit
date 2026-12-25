-- ============================================================================
-- GetFittWithMohit — undo supabase/workout_backup_plan.sql
--
-- Backup plans become archived plans and workouts done from them become normal
-- plan workouts. No workout, set or XP is lost.
-- ============================================================================

drop function if exists public.gfm_set_backup_plan(uuid, uuid);

update public.workout_plans set status = 'archived' where status = 'backup';
drop index if exists public.workout_plans_one_backup;
alter table public.workout_plans drop constraint if exists workout_plans_status_check;
alter table public.workout_plans add constraint workout_plans_status_check
  check (status in ('active', 'archived'));

update public.workout_logs set entry_type = 'plan' where entry_type = 'backup';
alter table public.workout_logs drop constraint if exists workout_logs_entry_type_check;
alter table public.workout_logs add constraint workout_logs_entry_type_check
  check (entry_type in ('plan', 'marked', 'own'));
