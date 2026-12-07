-- ============================================================================
-- GetFittWithMohit — Phase 4: full ritual bonus (Dec 2026)
--
-- Run this ENTIRE file in the Supabase SQL Editor. Safe to re-run.
-- Requires supabase/phase2_win_comeback.sql.
--
-- The morning ritual now has a 10-minute "Daily core" and the "Full ritual"
-- (whole Strangest Secret + all 20 goals, default on Sundays).
--
-- 1. daily_rituals.full_ritual — set when the full ritual is completed.
-- 2. gfm_xp_events(): everything from phase 2, plus
--      Full ritual bonus (whole talk + 20 goals)   +10
--    "Full daily ritual" (+10) still counts for the daily core, which
--    covers the same four steps.
--
-- Undo:
--   alter table public.daily_rituals drop column if exists full_ritual;
--   then re-run supabase/phase2_win_comeback.sql
-- ============================================================================

alter table public.daily_rituals add column if not exists full_ritual boolean not null default false;

create or replace function public.gfm_xp_events(p_client_id uuid default null)
returns table (client_id uuid, event_date date, source text, points integer)
language sql
stable
security definer
set search_path = public
as $$
  with on_time as (
    select *
    from daily_checkins d
    where (p_client_id is null or d.client_id = p_client_id)
      and gfm_ist_date(d.submitted_at) = d.checkin_date
  ),
  runs as (
    select o.client_id, o.checkin_date,
           o.checkin_date - (row_number() over (partition by o.client_id order by o.checkin_date))::int as grp
    from on_time o
  ),
  -- On-time check-in the day after a missed day, with an earlier check-in
  -- before the gap: the "never miss twice" comeback
  comebacks as (
    select o.client_id, o.checkin_date
    from on_time o
    where not exists (select 1 from on_time y where y.client_id = o.client_id and y.checkin_date = o.checkin_date - 1)
      and exists (select 1 from on_time e where e.client_id = o.client_id and e.checkin_date < o.checkin_date - 1)
  ),
  streaks as (
    select r.client_id, r.checkin_date,
           row_number() over (partition by r.client_id, r.grp order by r.checkin_date) as day_in_streak
    from runs r
  ),
  workouts as (
    select distinct on (w.client_id, gfm_ist_date(w.completed_at))
           w.id, w.client_id, gfm_ist_date(w.completed_at) as d
    from workout_logs w
    where (p_client_id is null or w.client_id = p_client_id)
      and w.status = 'completed' and w.completed_at is not null
    order by w.client_id, gfm_ist_date(w.completed_at), w.completed_at
  ),
  prs as (
    select s.client_id, gfm_ist_date(l.completed_at) as d,
           row_number() over (partition by s.log_id order by s.completed_at) as n
    from workout_sets s
    join workout_logs l on l.id = s.log_id
    where (p_client_id is null or s.client_id = p_client_id)
      and s.is_pr and l.status = 'completed'
  ),
  promises as (
    select distinct p.client_id, gfm_ist_date(p.outcome_at) as d
    from peak_client_ideas p
    where (p_client_id is null or p.client_id = p_client_id)
      and p.outcome = 'done' and p.committed_at is not null and p.outcome_at is not null
  ),
  recalls as (
    select distinct r.client_id, gfm_ist_date(r.answered_at) as d
    from peak_recalls r
    where (p_client_id is null or r.client_id = p_client_id)
      and r.correct
  ),
  -- Each client's live nutrition plan: protein target and number of meals
  plans as (
    select np.client_id,
           nullif(np.published -> 'targets' ->> 'protein_g', '')::numeric as protein_target,
           coalesce(jsonb_array_length(np.published -> 'meals'), 0) as meal_count
    from nutrition_plans np
    where np.client_id is not null and np.status = 'active' and np.published is not null
      and (p_client_id is null or np.client_id = p_client_id)
  ),
  meal_days as (
    select t.client_id, t.tick_date as d,
           count(distinct t.meal_id) as ticked,
           coalesce(sum(t.protein_g) filter (where t.status <> 'skipped'), 0) as protein
    from meal_ticks t
    where (p_client_id is null or t.client_id = p_client_id)
    group by t.client_id, t.tick_date
  ),
  photo_weeks as (
    select pp.client_id, gfm_ist_date(min(pp.uploaded_at)::timestamptz) as d
    from progress_photos pp
    where (p_client_id is null or pp.client_id = p_client_id)
      and pp.uploaded_at is not null
    group by pp.client_id, pp.week_number
  )
  select client_id, checkin_date, 'Daily check-in', 10 from on_time
  union all
  select o.client_id, o.checkin_date, 'Workout done', 10
  from on_time o
  where o.workout_status = 'done'
    and not exists (select 1 from workouts w where w.client_id = o.client_id and w.d = o.checkin_date)
  union all
  select client_id, checkin_date, 'Nutrition 8+', 5 from on_time where nutrition_score >= 8
  union all
  select client_id, checkin_date, 'Steps 8,000+', 5 from on_time where steps >= 8000
  union all
  select client_id, checkin_date, 'Sleep 7h+', 5 from on_time where sleep_hours >= 7
  union all
  select client_id, checkin_date, 'Water 3L+', 5 from on_time where water_litres >= 3
  union all
  select client_id, checkin_date, 'Comeback check-in (never miss twice)', 10 from comebacks
  union all
  select client_id, checkin_date, '7-day streak bonus', 25 from streaks where day_in_streak % 7 = 0
  union all
  select client_id, checkin_date, '30-day streak bonus', 100 from streaks where day_in_streak % 30 = 0
  union all
  select r.client_id, r.date::date, 'Full ritual bonus (whole talk + 20 goals)', 10
  from daily_rituals r
  where (p_client_id is null or r.client_id = p_client_id)
    and coalesce(r.full_ritual, false) and r.completed_at is not null
  union all
  select r.client_id, r.date::date, 'Full daily ritual', 10
  from daily_rituals r
  where (p_client_id is null or r.client_id = p_client_id)
    and coalesce(r.strangest_secret_done, false) and coalesce(r.goal_card_done, false)
    and coalesce(r.affirmations_done, false) and coalesce(r.goals_done, false)
  union all
  select w.client_id, gfm_ist_date(w.submitted_at at time zone 'UTC'), 'Weekly check-in', 25
  from weekly_checkins w
  where (p_client_id is null or w.client_id = p_client_id)
    and w.submitted_at is not null
  union all
  select l.client_id, gfm_ist_date(l.completed_at), 'Course lesson completed', 5
  from lesson_progress l
  where (p_client_id is null or l.client_id = p_client_id)
  union all
  select a.client_id, gfm_ist_date(a.updated_at), 'Audio finished', 5
  from audio_progress a
  where (p_client_id is null or a.client_id = p_client_id)
    and a.completed
  union all
  select client_id, d, 'Workout completed in app', 20 from workouts
  union all
  select client_id, d, 'Personal best', 15 from prs where n <= 2
  union all
  select client_id, d, 'Promise kept (PEAK Idea)', 10 from promises
  union all
  select client_id, d, 'Idea recalled', 5 from recalls
  union all
  select m.client_id, m.d, 'Protein target hit', 10
  from meal_days m join plans p on p.client_id = m.client_id
  where p.protein_target > 0 and m.protein >= p.protein_target
  union all
  select m.client_id, m.d, 'Every meal logged', 5
  from meal_days m join plans p on p.client_id = m.client_id
  where p.meal_count > 0 and m.ticked >= p.meal_count
  union all
  select client_id, d, 'Progress photos', 15 from photo_weeks
$$;

revoke all on function public.gfm_xp_events(uuid) from public, anon, authenticated;




-- Check: the column exists, and XP by source over the last 30 days
select column_name from information_schema.columns
where table_schema = 'public' and table_name = 'daily_rituals' and column_name = 'full_ritual';

select source, count(*) as awards, sum(points) as xp
from public.gfm_xp_events(null)
where event_date >= current_date - 30
group by source
order by xp desc;
