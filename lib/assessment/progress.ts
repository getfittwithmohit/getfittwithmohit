import { ASSESSMENT_PROTOCOLS, PARAMETERS, type AssessmentTest, type Environment, type Parameter } from '@/lib/constants/assessment'

// 7-parameter progress: each client's first result on a test = 100, later
// results are shown against that ("Strength 135" = 35% better than baseline).
// No age/gender norms — every score is the client's own progress.
//
// Only results from the SAME test are compared: push-ups compare with push-ups
// wherever they were done, but a gym mile time is never compared with a hotel
// jumping-jack count.

export type AssessmentRow = {
  id: string
  assessment_number: number | null
  assessed_at: string | null
  environment: string | null
  endurance_result: number | string | null
  endurance_unit: string | null
  strength_reps: number | string | null
  flexibility_result: number | string | null
  mobility_result: number | string | null
  stamina_result?: number | string | null
  speed_result?: number | string | null
  agility_result?: number | string | null
  coach_notes?: string | null
}

export const LEGACY_SELECT =
  'id, assessment_number, assessed_at, environment, endurance_result, endurance_unit, strength_reps, flexibility_result, mobility_result, coach_notes'
export const ASSESSMENT_SELECT = `${LEGACY_SELECT}, stamina_result, speed_result, agility_result`

// Tests where a smaller number is better
const LOWER_IS_BETTER = new Set(['gym_endurance', 'home_endurance', 'hotel_flexibility'])

// Some tests can sit at or below zero (sit-and-reach: −2 in = 2 in short of
// the toes), so a % of baseline means nothing. For those, change is measured
// against a fixed reference instead: 1 inch = 10 points.
const MIN_REF: Record<string, number> = {
  gym_flexibility: 10,
  home_flexibility: 10,
  outdoor_flexibility: 10,
  hotel_flexibility: 10,
}

const COLUMN: Record<Parameter, keyof AssessmentRow> = {
  Endurance: 'endurance_result',
  Strength: 'strength_reps',
  Stamina: 'stamina_result',
  Mobility: 'mobility_result',
  Flexibility: 'flexibility_result',
  Speed: 'speed_result',
  Agility: 'agility_result',
}

const SHARED: Partial<Record<Parameter, string>> = { Stamina: 'all_stamina', Speed: 'all_speed', Agility: 'all_agility' }

const ALL_TESTS: Record<string, AssessmentTest> = Object.fromEntries(
  Object.values(ASSESSMENT_PROTOCOLS).flatMap((p) => p.tests.map((t) => [t.id, t]))
)

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : parseFloat(String(v))
  return Number.isFinite(n) ? n : null
}

// assessed_at is `timestamp without time zone`, saved as UTC
export function assessedDate(row: Pick<AssessmentRow, 'assessed_at'>): Date | null {
  if (!row.assessed_at) return null
  const s = row.assessed_at
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`)
  return Number.isNaN(d.getTime()) ? null : d
}

function testIdFor(row: AssessmentRow, p: Parameter): string | null {
  if (SHARED[p]) return SHARED[p]!
  const env = row.environment as Environment | null
  if (!env || !ASSESSMENT_PROTOCOLS[env]) return null
  return `${env}_${p.toLowerCase()}`
}

function valueFor(row: AssessmentRow, p: Parameter, testId: string): number | null {
  const v = num(row[COLUMN[p]])
  if (v === null) return null
  // Gym mile: new rows store seconds; rows before Dec 2026 stored minutes only
  if (testId === 'gym_endurance' && row.endurance_unit !== 'seconds') return v * 60
  return v
}

export function scoreFor(testId: string, baseline: number, current: number): number {
  const delta = LOWER_IS_BETTER.has(testId) ? baseline - current : current - baseline
  // A baseline of 0 (e.g. 0 push-ups) falls back to a reference of 1
  const ref = Math.max(Math.abs(baseline), MIN_REF[testId] ?? 1)
  return Math.round(Math.min(300, Math.max(0, 100 + (100 * delta) / ref)))
}

export function formatResult(testId: string, v: number | null): string {
  if (v === null) return '–'
  if (testId === 'gym_endurance') {
    const s = Math.round(v)
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min`
  }
  const unit = ALL_TESTS[testId]?.fields[0]?.unit ?? ''
  const n = Number.isInteger(v) ? String(v) : v.toFixed(1)
  return `${testId.endsWith('_flexibility') && !testId.startsWith('hotel') && v > 0 ? '+' : ''}${n} ${unit}`.trim()
}

export type ParameterProgress = {
  parameter: Parameter
  testId: string
  testName: string
  baseline: number
  latest: number
  baselineDate: Date | null
  latestDate: Date | null
  score: number // baseline = 100
  tests: number // how many results on this test
}

// Oldest first: by assessed_at, then assessment_number
function chronological(rows: AssessmentRow[]) {
  return [...rows].sort((a, b) => {
    const da = assessedDate(a)?.getTime() ?? 0
    const db = assessedDate(b)?.getTime() ?? 0
    if (da !== db) return da - db
    return (a.assessment_number ?? 0) - (b.assessment_number ?? 0)
  })
}

export function computeProgress(rows: AssessmentRow[]): ParameterProgress[] {
  const ordered = chronological(rows)
  const out: ParameterProgress[] = []
  for (const p of PARAMETERS) {
    const points = ordered
      .map((row) => {
        const testId = testIdFor(row, p)
        if (!testId) return null
        const value = valueFor(row, p, testId)
        return value === null ? null : { testId, value, date: assessedDate(row) }
      })
      .filter((x): x is { testId: string; value: number; date: Date | null } => x !== null)
    if (!points.length) continue
    const latest = points[points.length - 1]
    // Same test = same name: push-ups at the gym and push-ups in a hotel compare
    const key = (id: string) => ALL_TESTS[id]?.name ?? id
    const same = points.filter((x) => key(x.testId) === key(latest.testId))
    const base = same[0]
    out.push({
      parameter: p,
      testId: latest.testId,
      testName: ALL_TESTS[latest.testId]?.name ?? p,
      baseline: base.value,
      latest: latest.value,
      baselineDate: base.date,
      latestDate: latest.date,
      score: scoreFor(latest.testId, base.value, latest.value),
      tests: same.length,
    })
  }
  return out
}

// Due when there's no assessment yet, or the last one was 14+ days ago
export const ASSESSMENT_EVERY_DAYS = 14

export function daysSinceLast(rows: Pick<AssessmentRow, 'assessed_at'>[], now = new Date()): number | null {
  const dates = rows.map(assessedDate).filter((d): d is Date => d !== null)
  if (!dates.length) return rows.length ? ASSESSMENT_EVERY_DAYS : null
  const last = Math.max(...dates.map((d) => d.getTime()))
  return Math.floor((now.getTime() - last) / 86_400_000)
}

export function isAssessmentDue(rows: Pick<AssessmentRow, 'assessed_at'>[], now = new Date()): boolean {
  const d = daysSinceLast(rows, now)
  return d === null || d >= ASSESSMENT_EVERY_DAYS
}

export async function getAssessments(clientId: string): Promise<AssessmentRow[]> {
  // Loaded here, not at the top, so server routes can use the pure scoring
  // functions above without pulling in the browser Supabase client
  const { supabase } = await import('@/lib/supabase/client')
  const query = (cols: string) =>
    supabase
      .from('assessments')
      .select(cols)
      .eq('client_id', clientId)
      .order('assessed_at', { ascending: false, nullsFirst: false })
  let { data, error } = await query(ASSESSMENT_SELECT)
  // Before supabase/assessments_seven_parameters.sql is run the three new
  // columns don't exist (Postgres 42703) — fall back so nothing breaks
  if (error && error.code === '42703') ({ data, error } = await query(LEGACY_SELECT))
  if (error) throw error
  return (data || []) as unknown as AssessmentRow[]
}
