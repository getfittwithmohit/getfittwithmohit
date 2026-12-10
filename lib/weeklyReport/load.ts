// Server-only. Builds every active client's weekly report from the source
// rows (computed on demand — nothing is stored). Callers must have run
// requireCoach() first: data is read with the service role, and XP comes
// from gfm_leaderboard() called as the signed-in coach.

import { createClient } from '@supabase/supabase-js'
import { fetchBreaks } from '@/lib/breaks/fetch'
import { isOnBreak } from '@/lib/utils/programmeWeek'
import { createClient as createSessionClient } from '@/lib/supabase/server'
import { addDaysIST, istDate, todayIST } from '@/lib/utils/istDate'
import { shortName, tierFor, type LeaderboardEntry, type ReportPeriod, type WeeklyReport } from './build'

export const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } }
)

// Monday–Sunday (India time) for this week or last week
export function weekBounds(period: ReportPeriod) {
  const today = todayIST()
  const [y, m, d] = today.split('-').map(Number)
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay() // 0 = Sunday
  const thisMonday = addDaysIST(today, -((dow + 6) % 7))
  const weekStart = period === 'week' ? thisMonday : addDaysIST(thisMonday, -7)
  return { today, weekStart, weekEnd: addDaysIST(weekStart, 6) }
}

// weekly_checkins.submitted_at is 'timestamp without time zone' holding UTC
function utcToIstDate(ts: string) {
  const hasZone = /[zZ]|[+-]\d\d:?\d\d$/.test(ts)
  return istDate(new Date(hasZone ? ts : `${ts.replace(' ', 'T')}Z`))
}

const avg = (xs: (number | null | undefined)[]) => {
  const vals = xs.filter((x): x is number => x !== null && x !== undefined && !Number.isNaN(Number(x))).map(Number)
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null
}

function fail(what: string, error: { message: string } | null): never {
  throw new Error(`${what}: ${error?.message || 'unknown error'}`)
}

export async function loadWeeklyReports(period: ReportPeriod) {
  const { today, weekStart, weekEnd } = weekBounds(period)
  const lastDay = period === 'week' ? today : weekEnd

  const [clientRes, dailyRes, weeklyRes, breaks] = await Promise.all([
    db.from('clients').select('id, full_name, email, phone, status, start_date').order('full_name'),
    db.from('daily_checkins').select('*').gte('checkin_date', weekStart).lte('checkin_date', weekEnd),
    db.from('weekly_checkins').select('client_id, submitted_at, weight_kg').order('submitted_at', { ascending: true }),
    fetchBreaks(db),
  ])
  if (clientRes.error) fail('Could not load clients', clientRes.error)
  if (dailyRes.error) fail('Could not load daily check-ins', dailyRes.error)
  if (weeklyRes.error) fail('Could not load weekly check-ins', weeklyRes.error)

  // XP from the leaderboard, as the coach (keeps XP rules in one place).
  // Individual reports get XP only; the ranking goes to the community group.
  const xpByClient = new Map<string, number>()
  let leaderboard: LeaderboardEntry[] = []
  let leaderboardError: string | null = null
  try {
    const session = await createSessionClient()
    const { data, error } = await session.rpc('gfm_leaderboard', { p_period: period })
    if (error) throw error
    const rows = (data || []) as { client_id: string; display_name: string; xp: number; checkin_days?: number; is_hidden: boolean }[]
    rows.forEach((r) => xpByClient.set(r.client_id, r.xp))
    // Community version: hidden clients (and demo profiles) left out, re-ranked
    leaderboard = rows
      .filter((r) => !r.is_hidden)
      .sort((a, b) => b.xp - a.xp)
      .map((r) => ({ name: shortName(r.display_name), xp: r.xp, checkinDays: r.checkin_days ?? null, rank: 0 }))
    leaderboard.forEach((e, i) => {
      e.rank = i > 0 && e.xp === leaderboard[i - 1].xp ? leaderboard[i - 1].rank : i + 1
    })
  } catch (err) {
    console.error('Weekly report: leaderboard unavailable', err)
    leaderboardError = (err as { message?: string })?.message || 'Leaderboard unavailable'
  }

  const active = (clientRes.data || []).filter((c) => (c.status || 'active') === 'active')
  const daily = dailyRes.data || []
  const weekly = weeklyRes.data || []

  const reports: WeeklyReport[] = active.map((c) => {
    const rows = daily.filter((d) => d.client_id === c.id)
    const byDate = new Map(rows.map((r) => [r.checkin_date as string, r]))

    // Days the client could have checked in: from the later of Monday and
    // their start date, up to yesterday — plus today if already done. Days
    // on a break (Pause / Resume) don't count.
    const startDate = c.start_date ? String(c.start_date).slice(0, 10) : null
    const from = startDate && startDate > weekStart ? startDate : weekStart
    const days: string[] = []
    for (let day = from; day <= lastDay; day = addDaysIST(day, 1)) {
      if (day === today && !byDate.has(day)) continue
      if (isOnBreak(breaks.get(c.id), day)) continue
      days.push(day)
    }
    const counted = rows.filter((r) => days.includes(r.checkin_date))

    const mine = weekly.filter((w) => w.client_id === c.id && w.submitted_at)
    const inWeek = mine.filter((w) => {
      const d = utcToIstDate(w.submitted_at)
      return d >= weekStart && d <= weekEnd
    })
    const latest = inWeek.filter((w) => w.weight_kg !== null).at(-1) || null
    let weightChange: number | null = null
    if (latest) {
      const before = mine.filter((w) => w.weight_kg !== null && w.submitted_at < latest.submitted_at).at(-1)
      if (before) weightChange = Number(latest.weight_kg) - Number(before.weight_kg)
    }

    const xp = xpByClient.get(c.id)
    const firstName = (c.full_name || 'there').trim().split(/\s+/)[0]

    return {
      clientId: c.id,
      fullName: c.full_name || 'Client',
      firstName,
      email: c.email || null,
      phone: c.phone || null,
      weekStart,
      weekEnd,
      daysCounted: days.length,
      checkins: counted.length,
      missedDates: days.filter((d) => !byDate.has(d)),
      workoutsDone: counted.filter((r) => r.workout_status === 'done' || r.workout_status === 'modified').length,
      workoutsSkipped: counted.filter((r) => r.workout_status === 'skipped').length,
      avgNutrition: avg(counted.map((r) => r.nutrition_score)),
      avgSteps: avg(counted.map((r) => r.steps)),
      avgSleep: avg(counted.map((r) => r.sleep_hours)),
      avgEnergy: avg(counted.map((r) => r.energy)),
      avgWater: avg(counted.map((r) => r.water_litres)),
      ritualTicks: counted.reduce(
        (n, r) => n + [r.goal_writing_done, r.affirmations_done, r.gratitude_done].filter(Boolean).length,
        0
      ),
      ritualMax: days.length * 3,
      supportRequests: counted.filter((r) => r.support_needed).length,
      wins: [...counted]
        .sort((x, y) => x.checkin_date.localeCompare(y.checkin_date))
        .map((r) => (typeof r.daily_win === 'string' ? r.daily_win.trim() : ''))
        .filter(Boolean),
      weeklyCheckinDone: inWeek.length > 0,
      weightKg: latest ? Number(latest.weight_kg) : null,
      weightChangeKg: weightChange,
      xp: xp ?? null,
      tier: tierFor(counted.length, days.length),
    }
  })

  return { weekStart, weekEnd, reports, leaderboard, leaderboardError }
}
