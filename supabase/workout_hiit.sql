-- ============================================================================
-- GetFittWithMohit — HIIT sessions + Session Library
--
-- Run this ENTIRE file in the Supabase SQL Editor, in one go. Safe to re-run.
-- Requires supabase/workouts.sql.
--
-- Additive only — nothing existing changes:
--   1. plan_sessions gets a format and its timing:
--        format             'sets' (every existing session) | 'intervals' |
--                           'tabata' | 'emom' | 'amrap' | 'circuit'
--        rounds             how many times through the exercise list
--        work_seconds       work per interval (intervals, tabata) or the
--                           length of each "minute" (emom, usually 60)
--        rest_seconds       rest after each exercise
--        round_rest_seconds rest between rounds
--        time_cap_seconds   total time for an AMRAP
--   2. workout_plans.kind — 'plan' (every existing row) or 'session': a
--      single reusable session in the coach's Session Library. Library
--      sessions have no client and exactly one session.
--   3. gfm_copy_plan copies the new session fields too.
--   4. gfm_copy_session — "Add from library" (copy a session into a plan)
--      and "Save to library" (p_plan_id null: copy a session into a new
--      library entry). Coach only.
--
-- Logging needs nothing new: a HIIT session finishes like any workout
-- (workout_logs.completed_at + feel) and earns the same workout XP.
--
-- Then run supabase/workout_hiit_seed.sql for the 10 starter HIIT sessions.
-- To undo: supabase/workout_hiit_rollback.sql
-- ============================================================================

alter table public.plan_sessions add column if not exists format text not null default 'sets';
alter table public.plan_sessions add column if not exists rounds integer;
alter table public.plan_sessions add column if not exists work_seconds integer;
alter table public.plan_sessions add column if not exists rest_seconds integer;
alter table public.plan_sessions add column if not exists round_rest_seconds integer;
alter table public.plan_sessions add column if not exists time_cap_seconds integer;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'plan_sessions_format_check') then
    alter table public.plan_sessions add constraint plan_sessions_format_check
      check (format in ('sets', 'intervals', 'tabata', 'emom', 'amrap', 'circuit'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'plan_sessions_hiit_ranges_check') then
    alter table public.plan_sessions add constraint plan_sessions_hiit_ranges_check check (
      (rounds is null or rounds between 1 and 50) and
      (work_seconds is null or work_seconds between 5 and 600) and
      (rest_seconds is null or rest_seconds between 0 and 600) and
      (round_rest_seconds is null or round_rest_seconds between 0 and 600) and
      (time_cap_seconds is null or time_cap_seconds between 60 and 7200));
  end if;
end $$;

alter table public.workout_plans add column if not exists kind text not null default 'plan';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'workout_plans_kind_check') then
    alter table public.workout_plans add constraint workout_plans_kind_check
      check (kind in ('plan', 'session') and (kind = 'plan' or client_id is null));
  end if;
end $$;


-- Copy a plan: same as before, now carrying kind and the session format fields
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

  insert into workout_plans (client_id, name, schedule_type, sessions_per_week, start_date, weeks, progression_enabled, status, kind)
  select p_client_id, coalesce(p_name, name), schedule_type, sessions_per_week,
         case when p_client_id is null then null else coalesce(p_start_date, start_date) end,
         weeks, progression_enabled, 'active',
         case when p_client_id is null then kind else 'plan' end
  from workout_plans where id = p_plan_id
  returning id into v_new;

  if v_new is null then
    raise exception 'Plan not found';
  end if;

  for v_session in select * from plan_sessions where plan_id = p_plan_id order by sort_order loop
    insert into plan_sessions (plan_id, label, name, sort_order, weekday, coach_note,
                               format, rounds, work_seconds, rest_seconds, round_rest_seconds, time_cap_seconds)
    values (v_new, v_session.label, v_session.name, v_session.sort_order, v_session.weekday, v_session.coach_note,
            v_session.format, v_session.rounds, v_session.work_seconds, v_session.rest_seconds,
            v_session.round_rest_seconds, v_session.time_cap_seconds)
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


-- Copy one session.
--   p_plan_id set   → added to the end of that plan with the next free label
--   p_plan_id null  → saved as a new Session Library entry (named p_name)
-- Returns the new session id.
create or replace function public.gfm_copy_session(p_session_id uuid, p_plan_id uuid default null, p_name text default null)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_src plan_sessions%rowtype;
  v_plan uuid := p_plan_id;
  v_count integer;
  v_new uuid;
begin
  if not coalesce(gfm_is_coach(), false) then
    raise exception 'Only the coach can copy sessions';
  end if;

  select * into v_src from plan_sessions where id = p_session_id;
  if v_src.id is null then
    raise exception 'Session not found';
  end if;

  if v_plan is null then
    insert into workout_plans (client_id, name, kind, sessions_per_week)
    values (null, coalesce(nullif(trim(p_name), ''), v_src.name), 'session', 1)
    returning id into v_plan;
  end if;

  select count(*) into v_count from plan_sessions where plan_id = v_plan;
  if v_count >= 14 then
    raise exception 'A plan can have up to 14 sessions';
  end if;

  insert into plan_sessions (plan_id, label, name, sort_order, weekday, coach_note,
                             format, rounds, work_seconds, rest_seconds, round_rest_seconds, time_cap_seconds)
  values (v_plan, chr(65 + v_count),
          case when p_plan_id is null then coalesce(nullif(trim(p_name), ''), v_src.name) else v_src.name end,
          v_count, null, v_src.coach_note,
          v_src.format, v_src.rounds, v_src.work_seconds, v_src.rest_seconds, v_src.round_rest_seconds, v_src.time_cap_seconds)
  returning id into v_new;

  insert into plan_exercises (session_id, exercise_id, sort_order, sets, target_reps, target_seconds, target_distance_km, rest_seconds, note)
  select v_new, exercise_id, sort_order, sets, target_reps, target_seconds, target_distance_km, rest_seconds, note
  from plan_exercises where session_id = p_session_id;

  update workout_plans set updated_at = now() where id = v_plan;
  return v_new;
end;
$$;

revoke all on function public.gfm_copy_session(uuid, uuid, text) from public, anon;
grant execute on function public.gfm_copy_session(uuid, uuid, text) to authenticated;
