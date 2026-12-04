-- Undo supabase/workout_flex.sql.
-- Custom exercises clients typed in are deleted only if no set uses them.
delete from public.exercises e
where e.is_custom
  and not exists (select 1 from public.workout_sets s where s.exercise_id = e.id)
  and not exists (select 1 from public.plan_exercises p where p.exercise_id = e.id);

alter table public.workout_logs drop constraint if exists workout_logs_entry_type_check;
alter table public.workout_logs drop column if exists entry_type;
alter table public.exercises drop column if exists created_by_client;
alter table public.exercises drop column if exists is_custom;
