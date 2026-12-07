// HIIT sessions: the five timed formats, their defaults, and the timeline
// the client's guided timer plays. Pure helpers shared by the coach editor,
// the client timer, the plan screens and the PDF export.

import type { PlanExercise, PlanSession, SessionFormat } from '@/lib/types/workouts'

export type HiitFormat = Exclude<SessionFormat, 'sets'>

export interface FormatInfo {
  label: string
  short: string // one line for the coach and the client
  defaults: { rounds: number | null; work_seconds: number | null; rest_seconds: number | null; round_rest_seconds: number | null; time_cap_seconds: number | null }
}

export const FORMATS: Record<HiitFormat, FormatInfo> = {
  intervals: {
    label: 'Intervals',
    short: 'Work, rest, next exercise. Repeat the list for each round.',
    defaults: { rounds: 3, work_seconds: 40, rest_seconds: 20, round_rest_seconds: 60, time_cap_seconds: null },
  },
  tabata: {
    label: 'Tabata',
    short: '20 s all-out, 10 s rest, 8 rounds per exercise. Rest between exercises.',
    defaults: { rounds: 8, work_seconds: 20, rest_seconds: 10, round_rest_seconds: 60, time_cap_seconds: null },
  },
  emom: {
    label: 'EMOM',
    short: 'Every minute on the minute: do the reps, rest for the rest of the minute.',
    defaults: { rounds: 4, work_seconds: 60, rest_seconds: null, round_rest_seconds: null, time_cap_seconds: null },
  },
  amrap: {
    label: 'AMRAP',
    short: 'As many rounds as possible of the list before the clock runs out.',
    defaults: { rounds: null, work_seconds: null, rest_seconds: null, round_rest_seconds: null, time_cap_seconds: 900 },
  },
  circuit: {
    label: 'Circuit',
    short: 'Each exercise for its reps or time, short rest, then the next. Rest between rounds.',
    defaults: { rounds: 3, work_seconds: null, rest_seconds: 15, round_rest_seconds: 90, time_cap_seconds: null },
  },
}

export const HIIT_FORMATS = Object.keys(FORMATS) as HiitFormat[]

export function isHiit(s: Pick<PlanSession, 'format'> | null | undefined): s is PlanSession & { format: HiitFormat } {
  return !!s?.format && s.format !== 'sets'
}

// Which fields the coach sets for each format
export const FIELDS: Record<HiitFormat, ('rounds' | 'work_seconds' | 'rest_seconds' | 'round_rest_seconds' | 'time_cap_seconds')[]> = {
  intervals: ['rounds', 'work_seconds', 'rest_seconds', 'round_rest_seconds'],
  tabata: ['rounds', 'work_seconds', 'rest_seconds', 'round_rest_seconds'],
  emom: ['rounds', 'work_seconds'],
  amrap: ['time_cap_seconds'],
  circuit: ['rounds', 'rest_seconds', 'round_rest_seconds'],
}

// Does each exercise need its own reps / time target in this format?
export const usesExerciseTargets = (f: HiitFormat) => f === 'emom' || f === 'amrap' || f === 'circuit'

export const GET_READY_SECONDS = 10

export type StepKind = 'ready' | 'work' | 'rest' | 'roundRest' | 'amrap'

export interface Step {
  kind: StepKind
  /** null = no clock: the client taps Done (a reps-based circuit exercise) */
  seconds: number | null
  pe?: PlanExercise
  /** what to do in this step, e.g. "12 reps", "40 s", "Max effort" */
  target?: string
  /** "Round 2 of 3", "Minute 5 of 12", "Exercise 1 of 3 · round 4 of 8" */
  where?: string
  /** the exercise coming up after this step */
  next?: PlanExercise
  /** AMRAP: the whole list */
  list?: PlanExercise[]
}

const n = (v: number | null | undefined, d: number) => (v == null || Number.isNaN(Number(v)) ? d : Number(v))

export function exerciseTarget(pe: PlanExercise): string {
  if (pe.target_reps) return `${pe.target_reps} reps`
  if (pe.target_seconds) return pe.target_seconds >= 60 && pe.target_seconds % 60 === 0 ? `${pe.target_seconds / 60} min` : `${pe.target_seconds} s`
  return 'Max effort'
}

/** The full timeline the timer plays, from "Get ready" to the last work step. */
export function buildTimeline(session: PlanSession): Step[] {
  if (!isHiit(session)) return []
  const f = session.format
  const d = FORMATS[f].defaults
  const list = session.plan_exercises
  if (!list.length) return []
  const rounds = Math.max(1, n(session.rounds, d.rounds ?? 1))
  const work = n(session.work_seconds, d.work_seconds ?? 40)
  const rest = n(session.rest_seconds, d.rest_seconds ?? 0)
  const roundRest = n(session.round_rest_seconds, d.round_rest_seconds ?? 0)

  const steps: Step[] = [{ kind: 'ready', seconds: GET_READY_SECONDS, next: list[0] }]

  if (f === 'amrap') {
    steps.push({ kind: 'amrap', seconds: n(session.time_cap_seconds, 900), list })
    return steps
  }

  // The order of work, as [exercise, where-label]
  const order: { pe: PlanExercise; where: string; endOfBlock: boolean }[] = []
  if (f === 'tabata') {
    // Each exercise is its own block of rounds
    list.forEach((pe, i) => {
      for (let r = 1; r <= rounds; r++) {
        order.push({ pe, where: `${list.length > 1 ? `Exercise ${i + 1} of ${list.length} · ` : ''}Round ${r} of ${rounds}`, endOfBlock: r === rounds })
      }
    })
  } else {
    const total = rounds * list.length
    let minute = 0
    for (let r = 1; r <= rounds; r++) {
      list.forEach((pe, i) => {
        minute++
        order.push({
          pe,
          where: f === 'emom' ? `Minute ${minute} of ${total}` : `Round ${r} of ${rounds}`,
          endOfBlock: i === list.length - 1,
        })
      })
    }
  }

  order.forEach((o, i) => {
    const next = order[i + 1]?.pe
    if (f === 'emom') {
      steps.push({ kind: 'work', seconds: work, pe: o.pe, target: exerciseTarget(o.pe), where: o.where, next })
      return
    }
    if (f === 'circuit') {
      steps.push({ kind: 'work', seconds: o.pe.target_reps ? null : n(o.pe.target_seconds, 40), pe: o.pe, target: exerciseTarget(o.pe), where: o.where, next })
    } else {
      steps.push({ kind: 'work', seconds: work, pe: o.pe, target: 'Max effort', where: o.where, next })
    }
    if (!next) return
    if (o.endOfBlock && roundRest > 0) steps.push({ kind: 'roundRest', seconds: roundRest, next, where: o.where })
    else if (rest > 0) steps.push({ kind: 'rest', seconds: rest, next, where: o.where })
  })
  return steps
}

// About 3 seconds a rep for a reps-based circuit exercise
const repSeconds = (pe?: PlanExercise) => Math.max(20, (pe?.target_reps || 10) * 3)

/** Rough length in seconds, Get ready not counted. */
export function timelineSeconds(steps: Step[]): number {
  return steps.filter((s) => s.kind !== 'ready').reduce((t, s) => t + (s.seconds ?? repSeconds(s.pe)), 0)
}

/** "Tabata · 8 rounds · 20 s on / 10 s off · 3 exercises" */
export function describeFormat(session: PlanSession): string {
  if (!isHiit(session)) return ''
  const f = session.format
  const d = FORMATS[f].defaults
  const rounds = n(session.rounds, d.rounds ?? 1)
  const work = n(session.work_seconds, d.work_seconds ?? 40)
  const rest = n(session.rest_seconds, d.rest_seconds ?? 0)
  const roundRest = n(session.round_rest_seconds, d.round_rest_seconds ?? 0)
  const count = session.plan_exercises.length
  const ex = `${count} exercise${count === 1 ? '' : 's'}`
  const label = FORMATS[f].label
  switch (f) {
    case 'intervals':
      return `${label} · ${rounds} round${rounds === 1 ? '' : 's'} · ${work} s on / ${rest} s off · ${ex}`
    case 'tabata':
      return `${label} · ${rounds} rounds of ${work} s on / ${rest} s off · ${ex}${count > 1 && roundRest ? ` · ${roundRest} s between` : ''}`
    case 'emom':
      return `${label} · ${rounds * count} min · ${ex}`
    case 'amrap':
      return `${label} · ${Math.round(n(session.time_cap_seconds, 900) / 60)} min · ${ex}`
    case 'circuit':
      return `${label} · ${rounds} round${rounds === 1 ? '' : 's'} · ${ex}${roundRest ? ` · ${roundRest} s between rounds` : ''}`
  }
}

/** Minutes for the plan screens: HIIT from its timeline, normal sessions as before. */
export function sessionMinutes(s: PlanSession): number {
  if (isHiit(s)) return Math.max(1, Math.round(timelineSeconds(buildTimeline(s)) / 60))
  return Math.max(10, Math.round(s.plan_exercises.reduce((m, pe) => m + pe.sets * ((pe.target_seconds || 45) + pe.rest_seconds), 0) / 60))
}
