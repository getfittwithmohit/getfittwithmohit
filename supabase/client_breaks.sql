-- ============================================================================
-- GetFittWithMohit — Client breaks: Pause / Resume after a gap (Dec 2026)
--
-- Run this ENTIRE file in the Supabase SQL Editor BEFORE merging the
-- "client breaks" pull request. Safe to re-run.
-- Requires supabase/phase4_full_ritual.sql and supabase/leaderboard_last_week.sql.
--
-- 1. client_breaks — one row per break (start_date, end_date; end_date is
--    empty while the client is still on the break). Break days don't count
--    as programme weeks, so a client who stopped at Week 12 comes back at
--    Week 13.
-- 2. Keeps breaks and clients.status in step: setting a client to Paused
--    (from anywhere, e.g. the dashboard menu) opens a break today; setting
--    them back to Active closes it yesterday.
-- 3. gfm_pause_client() / gfm_resume_client() — what the Pause and Resume
--    buttons on the client profile call (coach only, all in one step).
-- 4. gfm_xp_events(): everything from phase 4, but daily streaks and the
--    comeback bonus skip break days, so a streak is frozen during a break.
-- 5. gfm_leaderboard(): paused clients stay on the All-time board (hidden
--    from This week / Last week).
--
-- Nothing changes for clients who never take a break.
-- Undo: supabase/client_breaks_rollback.sql
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Table
-- ----------------------------------------------------------------------------

create table if not exists public.client_breaks (
  id          uuid primary key default gen_random_uuid(),
  client_id   uuid not null references public.clients(id) on delete cascade,
  start_date  date not null,            -- first day of the break
  end_date    date,                     -- last day of the break; null = still on it
  note        text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint client_breaks_dates_ok check (end_date is null or end_date >= start_date)
);
create index if not exists client_breaks_client_idx on public.client_breaks(client_id, start_date);
-- At most one open break per client
create unique index if not exists client_breaks_one_open on public.client_breaks(client_id) where end_date is null;

-- Breaks for the same client can't overlap
create or replace function public.client_breaks_no_overlap()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if exists (
    select 1 from client_breaks b
    where b.client_id = new.client_id
      and b.id <> new.id
      and b.start_date <= coalesce(new.end_date, date '9999-12-31')
      and coalesce(b.end_date, date '9999-12-31') >= new.start_date
  ) then
    raise exception 'This break overlaps another break for the same client';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists client_breaks_no_overlap_trigger on public.client_breaks;
create trigger client_breaks_no_overlap_trigger
before insert or update on public.client_breaks
for each row execute function public.client_breaks_no_overlap();

alter table public.client_breaks enable row level security;

drop policy if exists "coach full access" on public.client_breaks;
create policy "coach full access" on public.client_breaks
  for all using (public.gfm_is_coach()) with check (public.gfm_is_coach());

-- Clients read their own breaks (their week number is worked out in the app).
drop policy if exists "client reads own breaks" on public.client_breaks;
create policy "client reads own breaks" on public.client_breaks
  for select using (client_id in (select id from public.clients where auth_user_id = auth.uid()));

-- ----------------------------------------------------------------------------
-- 2. Keep breaks in step with clients.status
-- ----------------------------------------------------------------------------

create or replace function public.clients_sync_breaks()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := gfm_today_ist();
begin
  if new.status is not distinct from old.status then
    return new;
  end if;

  -- Paused: open a break today, unless a break already covers today
  if new.status = 'paused' then
    if not exists (
      select 1 from client_breaks
      where client_id = new.id and start_date <= v_today and coalesce(end_date, v_today) >= v_today
    ) and not exists (select 1 from client_breaks where client_id = new.id and end_date is null) then
      insert into client_breaks (client_id, start_date) values (new.id, v_today);
    end if;

  -- No longer paused: close the open break yesterday (a same-day pause
  -- leaves nothing to keep)
  elsif old.status = 'paused' then
    delete from client_breaks where client_id = new.id and end_date is null and start_date >= v_today;
    update client_breaks set end_date = v_today - 1 where client_id = new.id and end_date is null;
  end if;

  return new;
end;
$$;

drop trigger if exists clients_sync_breaks_trigger on public.clients;
create trigger clients_sync_breaks_trigger
after update of status on public.clients
for each row execute function public.clients_sync_breaks();

-- ----------------------------------------------------------------------------
-- 3. Pause / Resume (coach only)
-- ----------------------------------------------------------------------------

-- Pause from a chosen date (today or earlier).
create or replace function public.gfm_pause_client(p_client_id uuid, p_from date)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not gfm_is_coach() then raise exception 'Only the coach can pause a client'; end if;
  if p_from is null or p_from > gfm_today_ist() then raise exception 'The break must start today or earlier'; end if;

  if exists (select 1 from client_breaks where client_id = p_client_id and end_date is null) then
    update client_breaks set start_date = p_from where client_id = p_client_id and end_date is null;
  else
    insert into client_breaks (client_id, start_date) values (p_client_id, p_from);
  end if;

  update clients set status = 'paused' where id = p_client_id;
end;
$$;

-- Resume on a chosen date (today or earlier). p_break_start is used when no
-- break is open (e.g. an older pause from before this feature): it records
-- the break now. The new end date and programme length are optional.
create or replace function public.gfm_resume_client(
  p_client_id uuid,
  p_on date,
  p_break_start date default null,
  p_end_date date default null,
  p_weeks integer default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_start date;
begin
  if not gfm_is_coach() then raise exception 'Only the coach can resume a client'; end if;
  if p_on is null or p_on > gfm_today_ist() then raise exception 'The resume date must be today or earlier'; end if;

  select start_date into v_start from client_breaks where client_id = p_client_id and end_date is null;
  if v_start is null and p_break_start is not null then
    v_start := p_break_start;
    insert into client_breaks (client_id, start_date) values (p_client_id, v_start);
  elsif p_break_start is not null and p_break_start <> v_start then
    v_start := p_break_start;
    update client_breaks set start_date = v_start where client_id = p_client_id and end_date is null;
  end if;

  if v_start is not null then
    if p_on <= v_start then raise exception 'The resume date must be after the break started'; end if;
    update client_breaks set end_date = p_on - 1 where client_id = p_client_id and end_date is null;
  end if;

  update clients
  set status = 'active',
      subscription_end_date = coalesce(p_end_date, subscription_end_date),
      program_duration_weeks = coalesce(p_weeks, program_duration_weeks)
  where id = p_client_id;
end;
$$;

revoke all on function public.gfm_pause_client(uuid, date) from public, anon;
grant execute on function public.gfm_pause_client(uuid, date) to authenticated;
revoke all on function public.gfm_resume_client(uuid, date, date, date, integer) from public, anon;
grant execute on function public.gfm_resume_client(uuid, date, date, date, integer) to authenticated;

-- ----------------------------------------------------------------------------
-- 4. XP — streaks skip break days
-- ----------------------------------------------------------------------------

-- Break days strictly before p_day for one client. A day's "active number"
-- is p_day - this, so the day after a break follows the day before it.
create or replace function public.gfm_break_days_before(p_client_id uuid, p_day date)
returns integer
language sql
stable
set search_path = public
as $$
  select coalesce(sum(least(coalesce(b.end_date, p_day - 1), p_day - 1) - b.start_date + 1), 0)::int
  from client_breaks b
  where b.client_id = p_client_id and b.start_date < p_day
$$;

create or replace function public.gfm_xp_events(p_client_id uuid default null)
returns table (client_id uuid, event_date date, source text, points integer)
language sql
stable
security definer
set search_path = public
as $$
  with on_time as (
    select d.*,
           -- Day number with break days left out, so streaks run across a break
           (d.checkin_date - date '2000-01-01') - gfm_break_days_before(d.client_id, d.checkin_date) as active_n
    from daily_checkins d
    where (p_client_id is null or d.client_id = p_client_id)
      and gfm_ist_date(d.submitted_at) = d.checkin_date
  ),
  runs as (
    select o.client_id, o.checkin_date,
           o.active_n - (row_number() over (partition by o.client_id order by o.checkin_date))::int as grp
    from on_time o
  ),
  -- On-time check-in the day after a missed day, with an earlier check-in
  -- before the gap: the "never miss twice" comeback (break days aren't missed days)
  comebacks as (
    select o.client_id, o.checkin_date
    from on_time o
    where not exists (select 1 from on_time y where y.client_id = o.client_id and y.active_n = o.active_n - 1)
      and exists (select 1 from on_time e where e.client_id = o.client_id and e.active_n < o.active_n - 1)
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

-- ----------------------------------------------------------------------------
-- 5. Leaderboard — paused clients stay on the All-time board
-- ----------------------------------------------------------------------------

drop function if exists public.gfm_leaderboard(text);

create function public.gfm_leaderboard(p_period text default 'week')
returns table (
  rank          integer,
  client_id     uuid,
  display_name  text,
  xp            integer,
  checkin_days  integer,
  is_me         boolean,
  is_hidden     boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_coach boolean := gfm_is_coach();
  v_me uuid;
  v_this_monday date := date_trunc('week', gfm_today_ist())::date;
  v_from date;
  v_to date;
begin
  select c.id into v_me from clients c where c.auth_user_id = auth.uid() limit 1;

  if not v_coach and (v_me is null or not gfm_is_active_client()) then
    raise exception 'Leaderboard is only available to active clients';
  end if;

  if p_period = 'all' then
    v_from := date '1900-01-01';
    v_to   := date '9999-12-31';
  elsif p_period = 'last_week' then
    v_from := v_this_monday - 7;
    v_to   := v_this_monday - 1;
  elsif p_period = 'week' then
    v_from := v_this_monday;
    v_to   := v_this_monday + 6;
  else
    raise exception 'Unknown leaderboard period: %', p_period;
  end if;

  return query
  with totals as (
    select e.client_id, sum(e.points)::int as xp
    from gfm_xp_events() e
    where e.event_date between v_from and v_to
    group by e.client_id
  ),
  days as (
    select d.client_id, count(*)::int as n
    from daily_checkins d
    where d.checkin_date between v_from and v_to
      and gfm_ist_date(d.submitted_at) = d.checkin_date
    group by d.client_id
  ),
  visible as (
    select c.id, c.full_name, c.leaderboard_hidden
    from clients c
    where (coalesce(c.status, 'active') = 'active' or (p_period = 'all' and c.status = 'paused'))
      and (v_coach or not c.leaderboard_hidden or c.id = v_me)
  ),
  scored as (
    select v.id, v.full_name, v.leaderboard_hidden,
           coalesce(t.xp, 0) as xp, coalesce(dd.n, 0) as checkin_days
    from visible v
    left join totals t on t.client_id = v.id
    left join days dd on dd.client_id = v.id
  )
  select
    (rank() over (order by s.xp desc))::int,
    s.id,
    case
      when v_coach then s.full_name
      -- "Priya Sharma" -> "Priya S."; a single-word name is shown as is
      when position(' ' in trim(s.full_name)) > 0 then
        split_part(trim(s.full_name), ' ', 1) || ' ' ||
        upper(left(regexp_replace(trim(s.full_name), '^.*\s', ''), 1)) || '.'
      else coalesce(nullif(trim(s.full_name), ''), 'Client')
    end,
    s.xp,
    s.checkin_days,
    s.id = v_me,
    s.leaderboard_hidden
  from scored s
  order by s.xp desc, s.full_name;
end;
$$;

revoke all on function public.gfm_leaderboard(text) from public, anon;
grant execute on function public.gfm_leaderboard(text) to authenticated;


-- Check: the table exists, and any client currently Paused without a break
-- (paused before this feature). Use Resume on their profile to record it.
select count(*) as breaks from public.client_breaks;

select c.full_name as paused_without_a_break
from public.clients c
where c.status = 'paused'
  and not exists (select 1 from public.client_breaks b where b.client_id = c.id and b.end_date is null);
