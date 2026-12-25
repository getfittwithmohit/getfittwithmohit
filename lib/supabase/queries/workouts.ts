import { supabase } from '@/lib/supabase/client'
import type {
  Exercise,
  Feel,
  LogType,
  PainFlag,
  PlanExercise,
  PlanSession,
  PlanStatus,
  WorkoutLog,
  WorkoutPlan,
  WorkoutSet,
} from '@/lib/types/workouts'
import { bestScore, isPersonalBest, totalVolume } from '@/lib/utils/workouts'
import { insertWithOptional } from '@/lib/supabase/insertWithOptional'

// Workout queries. All run with the signed-in user's session; Row Level
// Security (supabase/workouts.sql) decides what each caller can read and
// write. Every function throws on failure so the screen can show it.

function fail(action: string, error: { message: string } | null): never {
  throw new Error(`${action}: ${error?.message || 'unknown error'}`)
}

// PostgREST returns numeric columns as strings
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))

function normaliseExercise(e: Record<string, unknown>): Exercise {
  return { ...(e as unknown as Exercise), weight_step: Number(e.weight_step) || 2.5, cues: (e.cues as string[]) || [] }
}

function normalisePlan(raw: Record<string, unknown>): WorkoutPlan {
  const plan = raw as unknown as WorkoutPlan
  const sessions = [...(plan.plan_sessions || [])]
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((s) => ({
      ...s,
      plan_exercises: [...(s.plan_exercises || [])]
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((pe) => ({
          ...pe,
          target_distance_km: num(pe.target_distance_km),
          exercise: pe.exercise ? normaliseExercise(pe.exercise as unknown as Record<string, unknown>) : undefined,
        })),
    }))
  return { ...plan, plan_sessions: sessions }
}

function normaliseSet(s: Record<string, unknown>): WorkoutSet {
  return {
    ...(s as unknown as WorkoutSet),
    weight_kg: num(s.weight_kg),
    distance_km: num(s.distance_km),
  }
}

const PLAN_SELECT = '*, plan_sessions(*, plan_exercises(*, exercise:exercises(*)))'

// ── Library ──────────────────────────────────────────────────────────────────

export async function getExercises(): Promise<Exercise[]> {
  const { data, error } = await supabase.from('exercises').select('*').order('name')
  if (error) fail('Could not load exercises', error)
  return (data || []).map(normaliseExercise)
}

/** The coach's library only — leaves out exercises clients typed in themselves. */
export async function getLibraryExercises(): Promise<Exercise[]> {
  return (await getExercises()).filter((e) => !e.is_custom)
}

/** What a client can pick from for their own workout: the active library plus their own typed-in ones. */
export async function getPickableExercises(clientId: string): Promise<Exercise[]> {
  return (await getExercises()).filter((e) => e.is_active && (!e.is_custom || e.created_by_client === clientId))
}

/** A client adds an exercise that isn't in the library (goes through the API, which reuses a match by name). */
export async function addCustomExercise(input: {
  clientId: string
  name: string
  muscle_group: string
  log_type: LogType
}): Promise<Exercise> {
  const res = await fetch('/api/workouts/custom-exercise', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error || 'Could not add that exercise')
  return normaliseExercise(json.exercise)
}

export type ExerciseInput = Pick<
  Exercise,
  'name' | 'muscle_group' | 'equipment' | 'locations' | 'log_type' | 'video_url' | 'cues' | 'weight_step' | 'home_alt_id' | 'hotel_alt_id' | 'is_active'
>

export async function saveExercise(input: ExerciseInput, id?: string): Promise<Exercise> {
  const row = {
    ...input,
    name: input.name.trim(),
    equipment: input.equipment.trim() || 'Bodyweight',
    video_url: input.video_url?.trim() || null,
    cues: input.cues.map((c) => c.trim()).filter(Boolean),
  }
  const query = id
    ? supabase.from('exercises').update(row).eq('id', id).select().single()
    : supabase.from('exercises').insert(row).select().single()
  const { data, error } = await query
  if (error || !data) {
    if (error?.code === '23505') throw new Error(`An exercise called "${row.name}" already exists.`)
    fail('Could not save exercise', error)
  }
  return normaliseExercise(data)
}

// ── Plans (coach) ────────────────────────────────────────────────────────────

export interface PlanListItem {
  id: string
  name: string
  client_id: string | null
  client_name: string | null
  status: PlanStatus
  schedule_type: 'rolling' | 'weekdays'
  start_date: string | null
  updated_at: string
  session_count: number
  /** 'session' = a Session Library entry */
  kind: 'plan' | 'session'
  /** Session Library entries: the session's format, e.g. 'tabata' */
  format: string | null
}

export async function getPlanList(): Promise<PlanListItem[]> {
  const { data, error } = await supabase
    .from('workout_plans')
    .select('*, client:clients(full_name), plan_sessions(*)')
    .order('updated_at', { ascending: false })
  if (error) fail('Could not load plans', error)
  return (data || []).map((p) => {
    const client = (Array.isArray(p.client) ? p.client[0] : p.client) as { full_name: string } | null
    return {
      id: p.id,
      name: p.name,
      client_id: p.client_id,
      client_name: client?.full_name || null,
      status: p.status,
      schedule_type: p.schedule_type,
      start_date: p.start_date,
      updated_at: p.updated_at,
      session_count: (p.plan_sessions || []).length,
      kind: p.kind === 'session' ? 'session' : 'plan',
      format: (p.plan_sessions || [])[0]?.format ?? null,
    }
  })
}

export async function getPlan(id: string): Promise<WorkoutPlan | null> {
  const { data, error } = await supabase.from('workout_plans').select(PLAN_SELECT).eq('id', id).maybeSingle()
  if (error) fail('Could not load plan', error)
  return data ? normalisePlan(data) : null
}

export async function createTemplate(name: string): Promise<string> {
  const { data, error } = await supabase
    .from('workout_plans')
    .insert({ name: name.trim(), client_id: null })
    .select('id')
    .single()
  if (error || !data) fail('Could not create plan', error)
  await addSession(data.id, 'A', 'Session A', 0)
  return data.id
}

export async function updatePlan(
  id: string,
  changes: Partial<Pick<WorkoutPlan, 'name' | 'schedule_type' | 'sessions_per_week' | 'start_date' | 'weeks' | 'progression_enabled'>>
) {
  const { error } = await supabase
    .from('workout_plans')
    .update({ ...changes, updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) fail('Could not save plan', error)
}

export async function deletePlan(id: string) {
  const { error } = await supabase.from('workout_plans').delete().eq('id', id)
  if (error) fail('Could not delete plan', error)
}

/** Assign (clientId set) or save as template (clientId null). Returns the new plan id. */
export async function copyPlan(planId: string, clientId: string | null, startDate: string | null, name?: string): Promise<string> {
  const { data, error } = await supabase.rpc('gfm_copy_plan', {
    p_plan_id: planId,
    p_client_id: clientId,
    p_start_date: startDate,
    p_name: name || null,
  })
  if (error || !data) fail(clientId ? 'Could not assign the plan' : 'Could not save the template', error)
  return data as string
}

const needsBackupSql = (error: { message?: string } | null) =>
  /gfm_set_backup_plan|schema cache|status_check/i.test(error?.message || '')
    ? 'Run supabase/workout_backup_plan.sql in Supabase first.'
    : null

/** Copy a template to a client as their backup (no gym) plan. Their active plan is not touched. */
export async function setBackupPlan(templateId: string, clientId: string): Promise<string> {
  const { data, error } = await supabase.rpc('gfm_set_backup_plan', { p_plan_id: templateId, p_client_id: clientId })
  if (error || !data) fail(needsBackupSql(error) || 'Could not add the backup plan', error)
  return data as string
}

/** Take a backup plan away from the client. Archived, so their history stays. */
export async function removeBackupPlan(planId: string) {
  const { error } = await supabase
    .from('workout_plans')
    .update({ status: 'archived', updated_at: new Date().toISOString() })
    .eq('id', planId)
    .eq('status', 'backup')
  if (error) fail('Could not remove the backup plan', error)
}

export async function addSession(planId: string, label: string, name: string, sortOrder: number): Promise<PlanSession> {
  const { data, error } = await supabase
    .from('plan_sessions')
    .insert({ plan_id: planId, label, name, sort_order: sortOrder })
    .select()
    .single()
  if (error || !data) fail('Could not add session', error)
  return { ...data, plan_exercises: [] }
}

export type SessionChanges = Partial<Pick<PlanSession,
  'label' | 'name' | 'weekday' | 'coach_note' | 'sort_order' |
  'format' | 'rounds' | 'work_seconds' | 'rest_seconds' | 'round_rest_seconds' | 'time_cap_seconds'>>

export async function updateSession(id: string, changes: SessionChanges) {
  const { error } = await supabase.from('plan_sessions').update(changes).eq('id', id)
  if (error) fail('Could not save session', error)
}

export async function deleteSession(id: string) {
  const { error } = await supabase.from('plan_sessions').delete().eq('id', id)
  if (error) fail('Could not delete session', error)
}

// ── Session Library (supabase/workout_hiit.sql) ─────────────────────────────

const needsHiitSql = (error: { message?: string } | null) =>
  /gfm_copy_session|kind|format|schema cache/i.test(error?.message || '')
    ? 'Run supabase/workout_hiit.sql in Supabase first.'
    : null

/** A new, empty Session Library entry with one session. Returns the plan id. */
export async function createLibrarySession(name: string, changes: SessionChanges): Promise<string> {
  const { data, error } = await supabase
    .from('workout_plans')
    .insert({ name: name.trim(), client_id: null, kind: 'session', sessions_per_week: 1 })
    .select('id')
    .single()
  if (error || !data) fail(needsHiitSql(error) || 'Could not create the session', error)
  const s = await addSession(data.id, 'A', name.trim(), 0)
  if (Object.keys(changes).length) await updateSession(s.id, changes)
  return data.id
}

/** Add a copy of a session (usually from the library) to the end of a plan. */
export async function addSessionFromLibrary(sessionId: string, planId: string): Promise<string> {
  const { data, error } = await supabase.rpc('gfm_copy_session', { p_session_id: sessionId, p_plan_id: planId, p_name: null })
  if (error || !data) fail(needsHiitSql(error) || 'Could not add the session', error)
  return data as string
}

/** Save a copy of any session into the Session Library. Returns the new library plan id. */
export async function saveSessionToLibrary(sessionId: string, name: string): Promise<string> {
  const { data, error } = await supabase.rpc('gfm_copy_session', { p_session_id: sessionId, p_plan_id: null, p_name: name })
  if (error || !data) fail(needsHiitSql(error) || 'Could not save to the library', error)
  const { data: row, error: e2 } = await supabase.from('plan_sessions').select('plan_id').eq('id', data).single()
  if (e2 || !row) fail('Saved, but could not open it', e2)
  return row.plan_id as string
}

/** Every Session Library entry, with its one session and exercises. */
export async function getLibrarySessions(): Promise<WorkoutPlan[]> {
  const { data, error } = await supabase
    .from('workout_plans')
    .select(PLAN_SELECT)
    .eq('kind', 'session')
    .is('client_id', null)
    .order('name')
  if (error) {
    if (needsHiitSql(error)) return []
    fail('Could not load the session library', error)
  }
  return (data || []).map(normalisePlan)
}

export function defaultTargets(logType: LogType) {
  switch (logType) {
    case 'weight_reps':
      return { sets: 3, target_reps: 10, target_seconds: null, target_distance_km: null, rest_seconds: 90 }
    case 'reps':
      return { sets: 3, target_reps: 12, target_seconds: null, target_distance_km: null, rest_seconds: 60 }
    case 'time':
      return { sets: 3, target_reps: null, target_seconds: 45, target_distance_km: null, rest_seconds: 45 }
    case 'time_distance':
      return { sets: 1, target_reps: null, target_seconds: 600, target_distance_km: null, rest_seconds: 0 }
  }
}

export async function addPlanExercise(sessionId: string, exercise: Exercise, sortOrder: number) {
  const { error } = await supabase.from('plan_exercises').insert({
    session_id: sessionId,
    exercise_id: exercise.id,
    sort_order: sortOrder,
    ...defaultTargets(exercise.log_type),
  })
  if (error) fail('Could not add exercise', error)
}

export async function updatePlanExercise(
  id: string,
  changes: Partial<Pick<PlanExercise, 'sets' | 'target_reps' | 'target_seconds' | 'target_distance_km' | 'rest_seconds' | 'note' | 'sort_order'>>
) {
  const { error } = await supabase.from('plan_exercises').update(changes).eq('id', id)
  if (error) fail('Could not save exercise', error)
}

export async function deletePlanExercise(id: string) {
  const { error } = await supabase.from('plan_exercises').delete().eq('id', id)
  if (error) fail('Could not remove exercise', error)
}

export async function reorderPlanExercises(orderedIds: string[]) {
  const results = await Promise.all(
    orderedIds.map((id, i) => supabase.from('plan_exercises').update({ sort_order: i }).eq('id', id))
  )
  const bad = results.find((r) => r.error)
  if (bad?.error) fail('Could not reorder', bad.error)
}

// ── Client: plan, logs, history ──────────────────────────────────────────────

export async function getActivePlan(clientId: string): Promise<WorkoutPlan | null> {
  const { data, error } = await supabase
    .from('workout_plans')
    .select(PLAN_SELECT)
    .eq('client_id', clientId)
    .eq('status', 'active')
    .maybeSingle()
  if (error) fail('Could not load your plan', error)
  return data ? normalisePlan(data) : null
}

/** The client's backup plan for days without a gym, if the coach gave them one. */
export async function getBackupPlan(clientId: string): Promise<WorkoutPlan | null> {
  const { data, error } = await supabase
    .from('workout_plans')
    .select(PLAN_SELECT)
    .eq('client_id', clientId)
    .eq('status', 'backup')
    .maybeSingle()
  if (error) fail('Could not load your backup plan', error)
  return data ? normalisePlan(data) : null
}

export async function getLogs(clientId: string, limit = 30): Promise<WorkoutLog[]> {
  const { data, error } = await supabase
    .from('workout_logs')
    .select('*')
    .eq('client_id', clientId)
    .order('started_at', { ascending: false })
    .limit(limit)
  if (error) fail('Could not load your workouts', error)
  return (data || []).map((l) => ({ ...l, total_volume_kg: num(l.total_volume_kg) })) as WorkoutLog[]
}

export async function getSetsForLog(logId: string): Promise<WorkoutSet[]> {
  const { data, error } = await supabase.from('workout_sets').select('*').eq('log_id', logId).order('completed_at')
  if (error) fail('Could not load sets', error)
  return (data || []).map(normaliseSet)
}

export interface ExerciseHistory {
  /** best score per exercise, from completed workouts only */
  best: Record<string, number>
  /** most recent completed workout's sets per exercise, and its feel */
  last: Record<string, { sets: WorkoutSet[]; feel: Feel | null }>
}

export async function getExerciseHistory(clientId: string, exercises: Exercise[]): Promise<ExerciseHistory> {
  const ids = exercises.map((e) => e.id)
  if (!ids.length) return { best: {}, last: {} }
  const { data, error } = await supabase
    .from('workout_sets')
    .select('*, log:workout_logs!inner(status, completed_at, feel)')
    .eq('client_id', clientId)
    .in('exercise_id', ids)
    .eq('log.status', 'completed')
    .order('completed_at', { ascending: false })
    .limit(2000)
  if (error) fail('Could not load your history', error)

  const byExercise = new Map<string, (WorkoutSet & { log: { completed_at: string; feel: Feel | null } })[]>()
  for (const raw of data || []) {
    const set = { ...normaliseSet(raw), log: raw.log as { completed_at: string; feel: Feel | null } }
    byExercise.set(set.exercise_id, [...(byExercise.get(set.exercise_id) || []), set])
  }

  const best: ExerciseHistory['best'] = {}
  const last: ExerciseHistory['last'] = {}
  for (const ex of exercises) {
    const sets = byExercise.get(ex.id) || []
    if (!sets.length) continue
    best[ex.id] = bestScore(ex.log_type, sets) ?? 0
    const lastLogId = sets[0].log_id
    last[ex.id] = {
      sets: sets.filter((s) => s.log_id === lastLogId).sort((a, b) => a.set_number - b.set_number),
      feel: sets[0].log.feel,
    }
  }
  return { best, last }
}

export async function getIdentityStatement(clientId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('identity_cards')
    .select('identity_statement')
    .eq('client_id', clientId)
    .order('created_at', { ascending: true })
    .limit(1)
  if (error) return null // the identity moment is a nice-to-have; never block a workout on it
  return data?.[0]?.identity_statement?.trim() || null
}

/** Continue today's unfinished workout of this session, or start a new one. */
export async function startOrResumeLog(clientId: string, planId: string, session: PlanSession, backup = false): Promise<{ log: WorkoutLog; sets: WorkoutSet[] }> {
  const since = new Date(Date.now() - 12 * 3600 * 1000).toISOString()
  const { data: open, error: openError } = await supabase
    .from('workout_logs')
    .select('*')
    .eq('client_id', clientId)
    .eq('session_id', session.id)
    .eq('status', 'in_progress')
    .gte('started_at', since)
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (openError) fail('Could not start your workout', openError)
  if (open) return { log: open as WorkoutLog, sets: await getSetsForLog(open.id) }

  const { data, error } = await supabase
    .from('workout_logs')
    .insert({ client_id: clientId, plan_id: planId, session_id: session.id, session_name: `${session.name}`, ...(backup ? { entry_type: 'backup' } : {}) })
    .select()
    .single()
  if (error || !data) fail('Could not start your workout', error)
  return { log: data as WorkoutLog, sets: [] }
}

/**
 * "Already did this one": the client trained but didn't log it. Records the
 * session as done (no sets) so the plan moves on to the next session.
 * completed_at stays empty — that's what keeps it out of workout XP.
 */
export async function markSessionDone(clientId: string, planId: string, session: PlanSession): Promise<WorkoutLog> {
  const { data, error } = await insertWithOptional<WorkoutLog>(
    supabase,
    'workout_logs',
    { client_id: clientId, plan_id: planId, session_id: session.id, session_name: session.name, status: 'completed' },
    { entry_type: 'marked' },
    '*'
  )
  if (error || !data) fail('Could not mark the session done', error as { message: string } | null)
  return data as WorkoutLog
}

/** Undo "Already did this one" (only marked entries — never a logged workout). */
export async function undoMarkedDone(logId: string) {
  const { error } = await supabase.from('workout_logs').delete().eq('id', logId).is('completed_at', null).eq('status', 'completed')
  if (error) fail('Could not undo', error)
}

/** Continue today's unfinished own workout, or start a new one. */
export async function startOrResumeOwnLog(clientId: string): Promise<{ log: WorkoutLog; sets: WorkoutSet[] }> {
  const since = new Date(Date.now() - 12 * 3600 * 1000).toISOString()
  const { data: open, error: openError } = await supabase
    .from('workout_logs')
    .select('*')
    .eq('client_id', clientId)
    .is('plan_id', null)
    .is('session_id', null)
    .eq('status', 'in_progress')
    .gte('started_at', since)
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (openError) fail('Could not start your workout', openError)
  if (open) return { log: open as WorkoutLog, sets: await getSetsForLog(open.id) }

  const { data, error } = await insertWithOptional<WorkoutLog>(
    supabase,
    'workout_logs',
    { client_id: clientId, plan_id: null, session_id: null, session_name: 'My own workout' },
    { entry_type: 'own' },
    '*'
  )
  if (error || !data) fail('Could not start your workout', error as { message: string } | null)
  return { log: data as WorkoutLog, sets: [] }
}

/**
 * Change a set on a workout that's already finished. Re-checks the personal
 * best against everything logged before that workout, and updates the
 * workout's total volume.
 */
export async function editFinishedSet(
  log: WorkoutLog,
  set: WorkoutSet,
  logType: LogType,
  values: Pick<WorkoutSet, 'weight_kg' | 'reps' | 'seconds' | 'distance_km'>
): Promise<{ set: WorkoutSet; totalVolumeKg: number }> {
  let earlier = supabase
    .from('workout_sets')
    .select('weight_kg, reps, seconds, distance_km, log:workout_logs!inner(status, completed_at)')
    .eq('client_id', set.client_id)
    .eq('exercise_id', set.exercise_id)
    .neq('log_id', log.id)
    .eq('log.status', 'completed')
    .limit(2000)
  if (log.completed_at) earlier = earlier.lt('log.completed_at', log.completed_at)
  const { data: prior, error: priorError } = await earlier
  if (priorError) fail('Could not check your personal bests', priorError)
  const previousBest = bestScore(logType, (prior || []).map((p) => normaliseSet(p as Record<string, unknown>)))

  const { data, error } = await supabase
    .from('workout_sets')
    .update({ ...values, is_pr: isPersonalBest(logType, previousBest, values) })
    .eq('id', set.id)
    .select()
    .single()
  if (error || !data) fail('Could not save that set', error)
  const updated = normaliseSet(data)

  const sets = (await getSetsForLog(log.id)).map((s) => (s.id === updated.id ? updated : s))
  const volume = Math.round(totalVolume(sets) * 10) / 10
  const { error: volError } = await supabase.from('workout_logs').update({ total_volume_kg: volume }).eq('id', log.id)
  if (volError) fail('Could not update the workout total', volError)
  return { set: updated, totalVolumeKg: volume }
}

export async function saveSet(set: Omit<WorkoutSet, 'id' | 'completed_at'>): Promise<WorkoutSet> {
  const { data, error } = await supabase
    .from('workout_sets')
    .upsert({ ...set, completed_at: new Date().toISOString() }, { onConflict: 'log_id,exercise_id,set_number' })
    .select()
    .single()
  if (error || !data) fail('Could not save that set', error)
  return normaliseSet(data)
}

export async function finishLog(logId: string, durationSeconds: number, totalVolumeKg: number) {
  const { error } = await supabase
    .from('workout_logs')
    .update({
      status: 'completed',
      completed_at: new Date().toISOString(),
      duration_seconds: Math.round(durationSeconds),
      total_volume_kg: Math.round(totalVolumeKg * 10) / 10,
    })
    .eq('id', logId)
  if (error) fail('Could not finish your workout', error)
}

export async function setFeel(logId: string, feel: Feel) {
  const { error } = await supabase.from('workout_logs').update({ feel }).eq('id', logId)
  if (error) fail('Could not save how it felt', error)
}

export async function reportPain(clientId: string, logId: string | null, exerciseId: string, note: string) {
  const res = await fetch('/api/workouts/pain', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId, logId, exerciseId, note }),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error || 'Could not send that to your coach')
  return json as { coachNotified: boolean }
}

// ── Coach: per-client view ───────────────────────────────────────────────────

export async function getPainFlags(clientId?: string): Promise<PainFlag[]> {
  let query = supabase.from('workout_pain_flags').select('*').order('created_at', { ascending: false })
  if (clientId) query = query.eq('client_id', clientId)
  const { data, error } = await query
  if (error) fail('Could not load pain reports', error)
  return (data || []) as PainFlag[]
}

export async function resolvePainFlag(id: string) {
  const { error } = await supabase.from('workout_pain_flags').update({ resolved: true }).eq('id', id)
  if (error) fail('Could not mark resolved', error)
}

export async function sendHighFive(logId: string) {
  const { error } = await supabase.from('workout_logs').update({ coach_high_five: true }).eq('id', logId)
  if (error) fail('Could not send the high-five', error)
}
