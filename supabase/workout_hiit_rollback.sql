-- ============================================================================
-- GetFittWithMohit — undo supabase/workout_hiit.sql
--
-- Removes the Session Library entries, the HIIT session fields and
-- gfm_copy_session, and puts gfm_copy_plan back as it was. Client plans keep
-- every session; HIIT sessions in them go back to normal sets-based sessions.
-- Workout logs are not touched.
-- ============================================================================

drop function if exists public.gfm_copy_session(uuid, uuid, text);

delete from public.workout_plans where kind = 'session';

alter table public.workout_plans drop constraint if exists workout_plans_kind_check;
alter table public.workout_plans drop column if exists kind;

alter table public.plan_sessions drop constraint if exists plan_sessions_format_check;
alter table public.plan_sessions drop constraint if exists plan_sessions_hiit_ranges_check;
alter table public.plan_sessions drop column if exists format;
alter table public.plan_sessions drop column if exists rounds;
alter table public.plan_sessions drop column if exists work_seconds;
alter table public.plan_sessions drop column if exists rest_seconds;
alter table public.plan_sessions drop column if exists round_rest_seconds;
alter table public.plan_sessions drop column if exists time_cap_seconds;

-- gfm_copy_plan as in supabase/workouts.sql
create or replace function public.gfm_copy_plan(p_plan_id uuid, p_client_id uuid, p_start_date date default null, p_name text default null)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_new uuid;
  v_session record;
  v_new_session uuid;
begin
  if not coalesce(gfm_is_coach(), false) then
    raise exception 'Only the coach can copy plans';
  end if;

  if p_client_id is not null then
    update workout_plans set status = 'archived', updated_at = now()
    where client_id = p_client_id and status = 'active';
  end if;

  insert into workout_plans (client_id, name, schedule_type, sessions_per_week, start_date, weeks, progression_enabled, status)
  select p_client_id, coalesce(p_name, name), schedule_type, sessions_per_week,
         case when p_client_id is null then null else coalesce(p_start_date, start_date) end,
         weeks, progression_enabled, 'active'
  from workout_plans where id = p_plan_id
  returning id into v_new;

  if v_new is null then
    raise exception 'Plan not found';
  end if;

  for v_session in select * from plan_sessions where plan_id = p_plan_id order by sort_order loop
    insert into plan_sessions (plan_id, label, name, sort_order, weekday, coach_note)
    values (v_new, v_session.label, v_session.name, v_session.sort_order, v_session.weekday, v_session.coach_note)
    returning id into v_new_session;

    insert into plan_exercises (session_id, exercise_id, sort_order, sets, target_reps, target_seconds, target_distance_km, rest_seconds, note)
    select v_new_session, exercise_id, sort_order, sets, target_reps, target_seconds, target_distance_km, rest_seconds, note
    from plan_exercises where session_id = v_session.id;
  end loop;

  return v_new;
end;
$$;

revoke all on function public.gfm_copy_plan(uuid, uuid, date, text) from public, anon;
grant execute on function public.gfm_copy_plan(uuid, uuid, date, text) to authenticated;
