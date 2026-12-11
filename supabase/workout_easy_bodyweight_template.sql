-- ============================================================================
-- GetFittWithMohit — Template: Easy Bodyweight Starter · 4-day (Home)
--
-- Very easy, joint-friendly, zero-equipment plan for heavier / deconditioned
-- beginners (built for an 87 kg, 5 ft client). No jumping, no floor push-ups;
-- everything uses a wall or a chair. Every day opens with a modified
-- Surya Namaskar warm-up.
--
-- Run once in the Supabase SQL Editor, after workouts.sql and
-- workouts_seed_exercises.sql. Safe to re-run: exercises that already exist
-- are skipped, and the template is skipped if one with the same name exists.
-- Assign it from Coach → Workouts.
-- Undo: delete the template from Coach → Workouts (the new exercises are
-- harmless to keep in the library).
-- ============================================================================

-- 1. New beginner exercises (added to the library)
insert into public.exercises (name, muscle_group, equipment, locations, log_type, weight_step, cues) values
('Modified Surya Namaskar','Mobility','Bodyweight','{gym,home,hotel}','reps',2.5,array['Knees down in plank, skip the low push-up — lower knees, chest, chin','Low cobra with elbows bent, hips on the floor; down-dog with knees bent','Breathe in on the backward moves, out on the forward ones; rise slowly']),
('Chair Sit-to-Stand','Legs','Chair','{gym,home,hotel}','reps',2.5,array['Feet flat, hip-width, arms crossed or forward','Lean slightly forward and stand up through your heels','Sit back down slowly — touch the chair, don''t drop']),
('Wall Push-up','Chest','Bodyweight','{gym,home,hotel}','reps',2.5,array['Hands on the wall at chest height, slightly wider than shoulders','Body in a straight line, lower your chest to the wall','Push back to straight arms, breathe out']),
('Wall Plank','Core','Bodyweight','{gym,home,hotel}','time',2.5,array['Forearms or hands on the wall, step feet back','Straight line from head to heels','Squeeze glutes and stomach, breathe normally']),
('Chair-Supported Calf Raise','Legs','Chair','{gym,home,hotel}','reps',2.5,array['Hold a chair or wall lightly for balance','Rise up onto your toes as high as you can','Lower slowly, heels to the floor']),
('Standing Side Leg Raise','Glutes','Chair','{gym,home,hotel}','reps',2.5,array['Hold a chair, stand tall','Lift one leg out to the side, toes pointing forward','Small, slow lifts — don''t lean your body']),
('Standing March','Cardio','Bodyweight','{gym,home,hotel}','time',2.5,array['Lift knees to a comfortable height','Swing your arms naturally','Steady pace, keep breathing']),
('Seated Arm Raise','Shoulders','Chair','{gym,home,hotel}','reps',2.5,array['Sit tall at the front of a chair','Raise arms to the front, lower, then raise out to the side','Slow and controlled, shoulders away from ears']),
('Standing Knee-to-Elbow','Core','Bodyweight','{gym,home,hotel}','reps',2.5,array['Hands behind your head, stand tall','Bring one knee up towards the opposite elbow','Slow twist, breathe out as you crunch']),
('Seated Torso Twist','Core','Chair','{gym,home,hotel}','reps',2.5,array['Sit tall, feet flat, arms crossed on chest','Turn your upper body to one side, then the other','Move from the waist, hips stay still']),
('Chair-Supported Reverse Lunge','Legs','Chair','{gym,home,hotel}','reps',2.5,array['Hold a chair with one hand','Take a short step back and bend both knees a little','Push through the front heel to stand up']),
('Standing Hamstring Curl','Legs','Chair','{gym,home,hotel}','reps',2.5,array['Hold a chair, stand tall','Bend one knee and bring your heel towards your butt','Lower slowly, knees stay side by side']),
('Single-Leg Balance','Mobility','Chair','{gym,home,hotel}','time',2.5,array['Hold a chair lightly, lift one foot off the floor','Stand tall, eyes on a fixed point','Use less hand support as you get steadier'])
on conflict (name) do nothing;


-- 2. Template
do $$
declare p uuid; s uuid;
begin
  if exists (select 1 from public.workout_plans where client_id is null and name = 'Easy Bodyweight Starter · 4-day (Home)') then return; end if;
  insert into public.workout_plans (client_id, name, schedule_type, sessions_per_week, progression_enabled)
    values (null, 'Easy Bodyweight Starter · 4-day (Home)', 'rolling', 4, true) returning id into p;

  -- Day 1 — Legs
  insert into public.plan_sessions (plan_id, label, name, sort_order, coach_note) values (p, 'A', 'Day 1 · Legs', 0,
    'Train Mon, Tue, Thu, Fri — walk 6–8k steps on rest days. Weeks 1–2 as written; week 3 add a 3rd set; week 4 add 2 reps or 5–10 sec and rest 45 sec. Cool down: hamstring, quad and chest stretch, 20–30 sec each. Sharp pain in knees, back or chest = stop.') returning id into s;
  insert into public.plan_exercises (session_id, exercise_id, sort_order, sets, target_reps, target_seconds, rest_seconds, note) select s, id, 0, 1, 3, null, 0, 'Warm-up: 3 slow rounds (5 in week 3, 6–8 in week 4)' from public.exercises where name = 'Modified Surya Namaskar';
  insert into public.plan_exercises (session_id, exercise_id, sort_order, sets, target_reps, target_seconds, rest_seconds, note) select s, id, 1, 2, 8, null, 60, null from public.exercises where name = 'Chair Sit-to-Stand';
  insert into public.plan_exercises (session_id, exercise_id, sort_order, sets, target_reps, target_seconds, rest_seconds, note) select s, id, 2, 2, 10, null, 60, null from public.exercises where name = 'Glute Bridge';
  insert into public.plan_exercises (session_id, exercise_id, sort_order, sets, target_reps, target_seconds, rest_seconds, note) select s, id, 3, 2, 12, null, 60, null from public.exercises where name = 'Chair-Supported Calf Raise';
  insert into public.plan_exercises (session_id, exercise_id, sort_order, sets, target_reps, target_seconds, rest_seconds, note) select s, id, 4, 2, 8, null, 60, 'Each side' from public.exercises where name = 'Standing Side Leg Raise';
  insert into public.plan_exercises (session_id, exercise_id, sort_order, sets, target_reps, target_seconds, rest_seconds, note) select s, id, 5, 2, null, 30, 60, null from public.exercises where name = 'Standing March';

  -- Day 2 — Upper Body + Core
  insert into public.plan_sessions (plan_id, label, name, sort_order, coach_note) values (p, 'B', 'Day 2 · Upper Body + Core', 1,
    'Slow and controlled. Breathe out on the effort. Finish with 3–5 min of stretching.') returning id into s;
  insert into public.plan_exercises (session_id, exercise_id, sort_order, sets, target_reps, target_seconds, rest_seconds, note) select s, id, 0, 1, 3, null, 0, 'Warm-up: 3 slow rounds (5 in week 3, 6–8 in week 4)' from public.exercises where name = 'Modified Surya Namaskar';
  insert into public.plan_exercises (session_id, exercise_id, sort_order, sets, target_reps, target_seconds, rest_seconds, note) select s, id, 1, 2, 8, null, 60, null from public.exercises where name = 'Wall Push-up';
  insert into public.plan_exercises (session_id, exercise_id, sort_order, sets, target_reps, target_seconds, rest_seconds, note) select s, id, 2, 2, null, 20, 60, null from public.exercises where name = 'Wall Plank';
  insert into public.plan_exercises (session_id, exercise_id, sort_order, sets, target_reps, target_seconds, rest_seconds, note) select s, id, 3, 2, 10, null, 60, 'Front + side = 1 rep' from public.exercises where name = 'Seated Arm Raise';
  insert into public.plan_exercises (session_id, exercise_id, sort_order, sets, target_reps, target_seconds, rest_seconds, note) select s, id, 4, 2, 8, null, 60, 'Each side, slow' from public.exercises where name = 'Standing Knee-to-Elbow';
  insert into public.plan_exercises (session_id, exercise_id, sort_order, sets, target_reps, target_seconds, rest_seconds, note) select s, id, 5, 2, 10, null, 60, 'Each side' from public.exercises where name = 'Seated Torso Twist';

  -- Day 3 — Lower Body + Balance
  insert into public.plan_sessions (plan_id, label, name, sort_order, coach_note) values (p, 'C', 'Day 3 · Lower Body + Balance', 2,
    'Keep the wall sit high — knees should feel comfortable. Short steps on the lunges. Finish with 3–5 min of stretching.') returning id into s;
  insert into public.plan_exercises (session_id, exercise_id, sort_order, sets, target_reps, target_seconds, rest_seconds, note) select s, id, 0, 1, 3, null, 0, 'Warm-up: 3 slow rounds (5 in week 3, 6–8 in week 4)' from public.exercises where name = 'Modified Surya Namaskar';
  insert into public.plan_exercises (session_id, exercise_id, sort_order, sets, target_reps, target_seconds, rest_seconds, note) select s, id, 1, 2, null, 15, 60, 'High position — not thighs parallel' from public.exercises where name = 'Wall Sit';
  insert into public.plan_exercises (session_id, exercise_id, sort_order, sets, target_reps, target_seconds, rest_seconds, note) select s, id, 2, 2, 6, null, 60, 'Each side' from public.exercises where name = 'Chair-Supported Reverse Lunge';
  insert into public.plan_exercises (session_id, exercise_id, sort_order, sets, target_reps, target_seconds, rest_seconds, note) select s, id, 3, 2, 10, null, 60, 'Each side' from public.exercises where name = 'Standing Hamstring Curl';
  insert into public.plan_exercises (session_id, exercise_id, sort_order, sets, target_reps, target_seconds, rest_seconds, note) select s, id, 4, 2, null, 20, 45, 'Each side' from public.exercises where name = 'Single-Leg Balance';
  insert into public.plan_exercises (session_id, exercise_id, sort_order, sets, target_reps, target_seconds, rest_seconds, note) select s, id, 5, 2, 6, null, 60, 'Each side' from public.exercises where name = 'Bird Dog';

  -- Day 4 — Full Body
  insert into public.plan_sessions (plan_id, label, name, sort_order, coach_note) values (p, 'D', 'Day 4 · Full Body', 3,
    'A little more than Day 1 and 2 — you''ve earned it. Finish with 3–5 min of stretching.') returning id into s;
  insert into public.plan_exercises (session_id, exercise_id, sort_order, sets, target_reps, target_seconds, rest_seconds, note) select s, id, 0, 1, 3, null, 0, 'Warm-up: 3 slow rounds (5 in week 3, 6–8 in week 4)' from public.exercises where name = 'Modified Surya Namaskar';
  insert into public.plan_exercises (session_id, exercise_id, sort_order, sets, target_reps, target_seconds, rest_seconds, note) select s, id, 1, 2, 10, null, 60, null from public.exercises where name = 'Chair Sit-to-Stand';
  insert into public.plan_exercises (session_id, exercise_id, sort_order, sets, target_reps, target_seconds, rest_seconds, note) select s, id, 2, 2, 10, null, 60, null from public.exercises where name = 'Wall Push-up';
  insert into public.plan_exercises (session_id, exercise_id, sort_order, sets, target_reps, target_seconds, rest_seconds, note) select s, id, 3, 2, 12, null, 60, null from public.exercises where name = 'Glute Bridge';
  insert into public.plan_exercises (session_id, exercise_id, sort_order, sets, target_reps, target_seconds, rest_seconds, note) select s, id, 4, 2, null, 25, 60, null from public.exercises where name = 'Wall Plank';
  insert into public.plan_exercises (session_id, exercise_id, sort_order, sets, target_reps, target_seconds, rest_seconds, note) select s, id, 5, 2, null, 45, 60, null from public.exercises where name = 'Standing March';
end $$;
