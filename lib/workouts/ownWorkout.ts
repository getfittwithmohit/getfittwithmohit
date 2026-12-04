import type { Exercise, PlanExercise, PlanSession } from '@/lib/types/workouts'
import { defaultTargets } from '@/lib/supabase/queries/workouts'

// "My own workout": the exercises a client picked, kept on the phone until
// the workout is finished, so leaving and coming back resumes it.

export interface OwnPick {
  exercise: Exercise
  sets: number
}

export const OWN_SESSION_ID = 'own'
const key = (clientId: string) => `gfm-own-workout:${clientId}`

export function loadOwnPicks(clientId: string): OwnPick[] {
  try {
    const raw = localStorage.getItem(key(clientId))
    const picks = raw ? (JSON.parse(raw) as OwnPick[]) : []
    return Array.isArray(picks) ? picks.filter((p) => p?.exercise?.id) : []
  } catch {
    return []
  }
}

export function storeOwnPicks(clientId: string, picks: OwnPick[] | null) {
  try {
    if (picks && picks.length) localStorage.setItem(key(clientId), JSON.stringify(picks))
    else localStorage.removeItem(key(clientId))
  } catch {
    // private mode etc. — the workout still runs, it just won't resume
  }
}

/** Sets to start with for a newly picked exercise. */
export const defaultSetsFor = (e: Exercise) => defaultTargets(e.log_type).sets

/** Shape the picks like a plan session so the normal workout screen can run them. */
export function ownSession(picks: OwnPick[]): PlanSession {
  return {
    id: OWN_SESSION_ID,
    plan_id: '',
    label: '',
    name: 'My own workout',
    sort_order: 0,
    weekday: null,
    coach_note: null,
    plan_exercises: picks.map((p, i): PlanExercise => {
      const t = defaultTargets(p.exercise.log_type)
      return {
        id: `own-${p.exercise.id}`,
        session_id: OWN_SESSION_ID,
        exercise_id: p.exercise.id,
        sort_order: i,
        sets: Math.max(1, Math.min(10, p.sets)),
        target_reps: t.target_reps,
        target_seconds: t.target_seconds,
        target_distance_km: t.target_distance_km,
        rest_seconds: t.rest_seconds,
        note: null,
        exercise: p.exercise,
      }
    }),
  }
}
