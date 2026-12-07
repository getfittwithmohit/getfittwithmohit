-- ============================================================================
-- GetFittWithMohit — 10 starter HIIT sessions for the Session Library
--
-- Run once in the Supabase SQL Editor, AFTER supabase/workout_hiit.sql (and
-- workouts_seed_exercises.sql + workouts_templates.sql, which hold the
-- exercises used here). Safe to re-run: a session is skipped if a library
-- session with the same name exists. Edit any of them afterwards in
-- Coach → Workouts → Session library.
--
--  #  Session                              Format     Where            Level         ~min
--  1  Fat Burn Starter – Home              Intervals  home/hotel/gym   Beginner      16
--  2  Classic Tabata – Bodyweight          Tabata     home/hotel/gym   Intermediate  18
--  3  Full Body EMOM 20                    EMOM       home/gym (DB)    Intermediate  20
--  4  Bodyweight AMRAP 15                  AMRAP      home/hotel/gym   All levels    15
--  5  Hotel Room HIIT – No Equipment       Circuit    hotel/home       Intermediate  18
--  6  Gym Conditioning Circuit             Circuit    gym              Advanced      21
--  7  Sprint Intervals – Bike or Run       Intervals  gym (bike) / out Advanced       9
--  8  Fight Night – Boxing HIIT            Intervals  home/hotel/gym   Intermediate  16
--  9  Lower Body Burner EMOM 16            EMOM       home/gym (DB)    Intermediate  16
-- 10  Core Crusher Tabata                  Tabata     home/hotel/gym   All levels    17
-- ============================================================================

create or replace function pg_temp.gfm_seed_session(
  p_name text, p_format text, p_rounds int, p_work int, p_rest int, p_round_rest int, p_cap int,
  p_note text, p_items jsonb  -- [{"ex": name, "reps": n, "secs": n, "note": text}]
) returns void
language plpgsql
as $$
declare
  v_plan uuid;
  v_session uuid;
  v_item jsonb;
  v_ex uuid;
  v_i int := 0;
begin
  if exists (select 1 from public.workout_plans where kind = 'session' and client_id is null and name = p_name) then
    raise notice 'Skipped "%": already in the library', p_name;
    return;
  end if;

  insert into public.workout_plans (client_id, name, kind, sessions_per_week)
  values (null, p_name, 'session', 1) returning id into v_plan;

  insert into public.plan_sessions (plan_id, label, name, sort_order, coach_note, format, rounds, work_seconds, rest_seconds, round_rest_seconds, time_cap_seconds)
  values (v_plan, 'A', p_name, 0, p_note, p_format, p_rounds, p_work, p_rest, p_round_rest, p_cap)
  returning id into v_session;

  for v_item in select * from jsonb_array_elements(p_items) loop
    select id into v_ex from public.exercises where name = v_item->>'ex';
    if v_ex is null then
      raise notice '"%": exercise "%" not in the library, left out', p_name, v_item->>'ex';
      continue;
    end if;
    insert into public.plan_exercises (session_id, exercise_id, sort_order, sets, target_reps, target_seconds, rest_seconds, note)
    values (v_session, v_ex, v_i, 1, (v_item->>'reps')::int, (v_item->>'secs')::int, 0, v_item->>'note');
    v_i := v_i + 1;
  end loop;
end;
$$;

-- 1. Beginner intervals: 30 s on / 30 s off, 5 moves, 3 rounds
select pg_temp.gfm_seed_session(
  'Fat Burn Starter – Home', 'intervals', 3, 30, 30, 60, null,
  'Warm up 3 min first: march on the spot, arm circles, slow squats. Work at a pace you can keep for all 30 seconds. It should feel hard, not frantic.',
  '[{"ex":"Jumping Jacks"},{"ex":"Bodyweight Squat","note":"Sit back, chest up"},{"ex":"Knee Push-up","note":"Full push-ups if you can keep form"},{"ex":"Mountain Climber"},{"ex":"Glute Bridge","note":"Squeeze at the top"}]');

-- 2. Classic Tabata: 4 blocks of 8 × 20/10, 1 min between
select pg_temp.gfm_seed_session(
  'Classic Tabata – Bodyweight', 'tabata', 8, 20, 10, 60, null,
  'Warm up 4 min: jog on the spot, leg swings, 10 squats, 5 push-ups. Each 20 seconds is all-out. Rest the 10 seconds completely.',
  '[{"ex":"Burpee","note":"Step back instead of jumping to make it easier"},{"ex":"Jump Squat","note":"Land soft, knees out"},{"ex":"Mountain Climber"},{"ex":"High Knees"}]');

-- 3. EMOM 20: 4 moves, 5 times through
select pg_temp.gfm_seed_session(
  'Full Body EMOM 20', 'emom', 5, 60, null, null, null,
  'One dumbbell or kettlebell. Warm up 3 min. Do the reps at the start of each minute and rest for whatever is left. If you need more than 40 s for the reps, cut them.',
  '[{"ex":"Burpee","reps":8},{"ex":"Goblet Squat","reps":12},{"ex":"Push-up","reps":10,"note":"Knees down if needed"},{"ex":"Russian Twist","reps":20,"note":"10 each side"}]');

-- 4. AMRAP 15: bodyweight
select pg_temp.gfm_seed_session(
  'Bodyweight AMRAP 15', 'amrap', null, null, null, null, 900,
  'Warm up 3 min. Steady pace. Aim to never stop for more than a few breaths. Count your rounds and tell Coach Mohit on WhatsApp so we can beat it next time.',
  '[{"ex":"Push-up","reps":10},{"ex":"Bodyweight Squat","reps":15},{"ex":"Reverse Lunge","reps":10,"note":"5 each leg, bodyweight"},{"ex":"Plank","secs":30}]');

-- 5. Hotel room circuit: no kit, quiet enough for a hotel floor
select pg_temp.gfm_seed_session(
  'Hotel Room HIIT – No Equipment', 'circuit', 4, null, 15, 60, null,
  'No kit, 2 m × 2 m of floor. Warm up 3 min. Low-impact option: step instead of jump on squats.',
  '[{"ex":"Jumping Jacks","secs":40},{"ex":"Push-up","reps":12},{"ex":"Jump Squat","reps":12},{"ex":"Mountain Climber","secs":30},{"ex":"Plank","secs":30}]');

-- 6. Gym conditioning circuit
select pg_temp.gfm_seed_session(
  'Gym Conditioning Circuit', 'circuit', 4, null, 20, 90, null,
  'Warm up 5 min on the rower or bike. Moderate kettlebell (women ~12 kg, men ~16–20 kg) and a 6–9 kg wall ball. Move fast but keep every rep clean.',
  '[{"ex":"Kettlebell Swing","reps":15},{"ex":"Wall Ball","reps":12},{"ex":"Battle Ropes","secs":30},{"ex":"Box Jump","reps":8,"note":"Step down"},{"ex":"Medicine Ball Slam","reps":10}]');

-- 7. Sprint intervals: 10 × 20 s all-out / 40 s easy
select pg_temp.gfm_seed_session(
  'Sprint Intervals – Bike or Run', 'intervals', 10, 20, 40, 0, null,
  'Air bike in the gym, or sprint outside. Warm up 5 min easy, building speed. 20 s truly all-out, 40 s very easy. Only after a good night''s sleep, not on a heavy leg day.',
  '[{"ex":"Air Bike Sprint","note":"No air bike: sprint outdoors or on the treadmill"}]');

-- 8. Boxing HIIT: 3 rounds, 45/15
select pg_temp.gfm_seed_session(
  'Fight Night – Boxing HIIT', 'intervals', 3, 45, 15, 60, null,
  'Warm up 3 min: light shadow boxing and shoulder rolls. Hands up, stay on your toes, breathe out with every punch.',
  '[{"ex":"Shadow Boxing","note":"Jab-cross combos, fast hands"},{"ex":"Mountain Climber"},{"ex":"Shadow Boxing","note":"Hooks and uppercuts, turn the hips"},{"ex":"Skater Jump"},{"ex":"Plank"}]');

-- 9. Lower body EMOM 16
select pg_temp.gfm_seed_session(
  'Lower Body Burner EMOM 16', 'emom', 4, 60, null, null, null,
  'One dumbbell. Warm up 3 min: leg swings, hip circles, 10 slow squats. Great after an upper-body day.',
  '[{"ex":"Goblet Squat","reps":15},{"ex":"Reverse Lunge","reps":12,"note":"6 each leg"},{"ex":"Jump Squat","reps":10},{"ex":"Glute Bridge","reps":20}]');

-- 10. Core Tabata: 4 blocks, 30 s between
select pg_temp.gfm_seed_session(
  'Core Crusher Tabata', 'tabata', 8, 20, 10, 30, null,
  'Use as a finisher after any session, or on its own. Lower back stays pressed down on the floor moves.',
  '[{"ex":"Mountain Climber"},{"ex":"Bicycle Crunch"},{"ex":"Plank"},{"ex":"Russian Twist"}]');
