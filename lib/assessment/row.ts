import type { TestResult } from '@/lib/types/forms'

// Turns the client's test answers into an `assessments` row.
//
// Values are stored in one unit per test so they compare cleanly over time:
// the gym mile is stored as total SECONDS (endurance_unit = 'seconds').
// Rows saved before Dec 2026 stored only the minutes, with endurance_unit set
// to the field label 'Time — minutes' — lib/assessment/progress.ts reads both.

export function parseNum(v: string | undefined | null): number | null {
  if (v === undefined || v === null) return null
  const t = String(v).trim().replace(/^\+/, '')
  if (t === '') return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

const first = (r: TestResult | undefined) => (r ? parseNum(Object.values(r.fields)[0]) : null)
const text = (v: string | undefined) => (v && v.trim() ? v.trim() : null)

export function buildAssessmentRow(environment: string, results: TestResult[]) {
  const by = (p: string) => results.find((r) => r.parameter === p)
  const endurance = by('Endurance')
  const strength = by('Strength')
  const flexibility = by('Flexibility')
  const mobility = by('Mobility')
  const stamina = by('Stamina')
  const speed = by('Speed')
  const agility = by('Agility')

  let enduranceResult = first(endurance)
  let enduranceUnit: string | null = endurance ? Object.keys(endurance.fields)[0] ?? null : null
  if (endurance?.testId === 'gym_endurance') {
    const [mins, secs] = Object.values(endurance.fields).map(parseNum)
    enduranceResult = mins === null && secs === null ? null : (mins ?? 0) * 60 + (secs ?? 0)
    enduranceUnit = 'seconds'
  }

  const strengthReps = first(strength)

  return {
    endurance_result: enduranceResult,
    endurance_unit: enduranceUnit,
    strength_reps: strengthReps === null ? null : Math.round(strengthReps),
    flexibility_result: first(flexibility),
    mobility_result: first(mobility),
    stamina_result: first(stamina),
    speed_result: first(speed),
    agility_result: first(agility),
    endurance_effort: text(endurance?.effort),
    strength_effort: text(strength?.effort),
    flexibility_effort: text(flexibility?.effort),
    mobility_effort: text(mobility?.effort),
    stamina_effort: text(stamina?.effort),
    speed_effort: text(speed?.effort),
    agility_effort: text(agility?.effort),
    endurance_pain: text(endurance?.pain),
    strength_pain: text(strength?.pain),
    flexibility_pain: text(flexibility?.pain),
    mobility_pain: text(mobility?.pain),
    stamina_pain: text(stamina?.pain),
    speed_pain: text(speed?.pain),
    agility_pain: text(agility?.pain),
  }
}
