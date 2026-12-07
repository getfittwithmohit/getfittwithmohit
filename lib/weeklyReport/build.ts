// Sunday weekly report: turns one client's week of data into a WhatsApp
// message and an email. Pure functions — no database, safe on server and
// in the browser. The data is loaded in lib/weeklyReport/load.ts.

import { DAILY_TARGETS } from '@/lib/constants/dailyCheckin'
import { BOOKING_URL } from '@/lib/calcom/links'

export type ReportTier = 'green' | 'amber' | 'red'
export type ReportPeriod = 'week' | 'last_week'

export interface WeeklyReport {
  clientId: string
  fullName: string
  firstName: string
  email: string | null
  phone: string | null
  weekStart: string // Monday, YYYY-MM-DD (India time)
  weekEnd: string // Sunday
  daysCounted: number // days the client could have checked in so far
  checkins: number
  missedDates: string[]
  workoutsDone: number // done + modified
  workoutsSkipped: number
  avgNutrition: number | null
  avgSteps: number | null
  avgSleep: number | null
  avgEnergy: number | null
  avgWater: number | null
  ritualTicks: number
  ritualMax: number
  supportRequests: number
  wins: string[] // "One win today" lines from the daily check-ins, oldest first
  weeklyCheckinDone: boolean
  weightKg: number | null
  weightChangeKg: number | null
  xp: number | null
  tier: ReportTier | null // null = no days to judge yet
}

// Share of days checked in. 6/7 or better is green, 4/7 or better amber.
export function tierFor(checkins: number, days: number): ReportTier | null {
  if (days <= 0) return null
  const ratio = checkins / days
  if (ratio >= 6 / 7 - 0.001) return 'green'
  if (ratio >= 4 / 7 - 0.001) return 'amber'
  return 'red'
}

export const TIER_LABEL: Record<ReportTier, string> = {
  green: 'On fire',
  amber: 'Slipping',
  red: 'Needs a call',
}

function dayName(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' })
}

export function rangeLabel(start: string, end: string) {
  const fmt = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number)
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  }
  return `${fmt(start)} – ${fmt(end)}`
}

const one = (n: number | null) => (n === null ? '–' : (Math.round(n * 10) / 10).toString())

function signedKg(n: number) {
  const r = Math.round(n * 10) / 10
  if (r === 0) return '±0 kg'
  return `${r > 0 ? '+' : '−'}${Math.abs(r)} kg`
}

// Stat lines shared by WhatsApp and email: [emoji, label, value]
export function statLines(r: WeeklyReport): [string, string, string][] {
  const missed = r.missedDates.length ? ` (missed ${r.missedDates.map(dayName).join(', ')})` : ''
  const lines: [string, string, string][] = [
    ['✅', 'Daily check-ins', `${r.checkins}/${r.daysCounted}${missed}`],
    ['🏋️', 'Workouts done', `${r.workoutsDone}${r.workoutsSkipped ? ` · ${r.workoutsSkipped} skipped` : ''}`],
    ['🥗', 'Nutrition avg', r.avgNutrition === null ? '–' : `${one(r.avgNutrition)}/10`],
    ['👣', 'Steps avg', r.avgSteps === null ? '–' : Math.round(r.avgSteps).toLocaleString('en-IN')],
    ['😴', 'Sleep avg', r.avgSleep === null ? '–' : `${one(r.avgSleep)} hrs`],
    ['💧', 'Water avg', r.avgWater === null ? '–' : `${one(r.avgWater)} L`],
    ['⚡', 'Energy avg', r.avgEnergy === null ? '–' : `${one(r.avgEnergy)}/10`],
    ['🧘', 'Rituals', `${r.ritualTicks}/${r.ritualMax}`],
    ['📝', 'Weekly check-in', r.weeklyCheckinDone ? 'Submitted' : 'Not submitted'],
  ]
  if (r.weightKg !== null) {
    lines.push(['⚖️', 'Weight', `${one(r.weightKg)} kg${r.weightChangeKg !== null ? ` (${signedKg(r.weightChangeKg)})` : ''}`])
  }
  if (r.xp !== null) {
    lines.push(['🏆', 'XP this week', `${r.xp}`])
  }
  return lines
}

// The one thing to push on next week, picked from the weakest habit.
function focusTip(r: WeeklyReport): string | null {
  if (r.avgSteps !== null && r.avgSteps < DAILY_TARGETS.steps) return `get your steps to ${DAILY_TARGETS.steps.toLocaleString('en-IN')}+ every day 👣`
  if (r.avgSleep !== null && r.avgSleep < DAILY_TARGETS.sleepHours) return `protect your sleep, ${DAILY_TARGETS.sleepHours}+ hours a night 😴`
  if (r.avgNutrition !== null && r.avgNutrition < DAILY_TARGETS.nutrition) return `push your nutrition score to ${DAILY_TARGETS.nutrition}+ every day 🥗`
  if (r.avgWater !== null && r.avgWater < DAILY_TARGETS.waterLitres) return `hit ${DAILY_TARGETS.waterLitres}L of water daily 💧`
  if (!r.weeklyCheckinDone) return 'submit your weekly check-in so I can review your progress 📝'
  return null
}

// Body paragraphs for each tier. Kept as plain text; the email wraps them.
export function messageParagraphs(r: WeeklyReport): string[] {
  const tip = focusTip(r)
  const name = r.firstName
  if (r.tier === 'green') {
    return [
      `${name}, this is what commitment looks like 🔥 You showed up ${r.checkins} out of ${r.daysCounted} days. Proud of you!`,
      tip ? `One thing to level up next week: ${tip}` : `Everything is on point. Keep stacking these weeks 💪`,
      `Keep going. This is who you're becoming 🙌`,
    ]
  }
  if (r.tier === 'amber') {
    return [
      `${name}, good effort this week 👍 But ${r.missedDates.length} missed ${r.missedDates.length === 1 ? 'day' : 'days'} is where progress leaks.`,
      `What got in the way on those days? Reply and tell me, so we can plan around it 🙏`,
      tip ? `For next week: show up all 7 days and ${tip}` : `For next week: show up all 7 days. No zero days 💪`,
    ]
  }
  if (r.tier === 'red') {
    return [
      `${name}, I'll be honest with you 🙏 This isn't what we started for. You came in genuinely committed to putting in the work, and I know that person is still there.`,
      `Something got in the way this week. Reply here and tell me what it was. Work, family, energy, motivation, anything. Or book a quick call and we'll fix it together 💪`,
      `Book here: ${BOOKING_URL}`,
      `Showing up every day is the whole game. Let's get back on track this week 🔥`,
    ]
  }
  return [`${name}, your week has just started. Let's make every day count 💪`]
}

export function whatsappText(r: WeeklyReport): string {
  const stats = statLines(r).map(([e, label, value]) => `${e} ${label}: ${value}`).join('\n')
  return [
    `Hey ${r.firstName} 👋 Here's your weekly report (${rangeLabel(r.weekStart, r.weekEnd)}):`,
    stats,
    ...(r.wins.length ? [`🏅 Your wins this week:\n${r.wins.slice(-3).map((w) => `• ${w}`).join('\n')}`] : []),
    ...messageParagraphs(r),
    `— Coach Mohit`,
  ].join('\n\n')
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const linkify = (s: string) => esc(s).replace(/(https:\/\/\S+)/g, '<a href="$1" style="color:#007A8A;">$1</a>')

const TIER_COLOR: Record<ReportTier, string> = { green: '#16A34A', amber: '#D97706', red: '#DC2626' }

export function emailSubject(r: WeeklyReport): string {
  const prefix = r.tier === 'red' ? 'Let’s talk' : r.tier === 'amber' ? 'Almost there' : r.tier === 'green' ? 'What a week' : 'Your week'
  return `${prefix}, ${r.firstName} — your weekly report (${rangeLabel(r.weekStart, r.weekEnd)})`
}

export function emailHtml(r: WeeklyReport): string {
  const accent = r.tier ? TIER_COLOR[r.tier] : '#00D4E8'
  const rows = statLines(r)
    .map(
      ([e, label, value], i) => `
      <tr${i ? ' style="border-top:1px solid #e2e8f0;"' : ''}>
        <td style="padding:9px 0;color:#64748b;font-size:14px;width:48%;">${e}&nbsp; ${esc(label)}</td>
        <td style="padding:9px 0;color:#0f172a;font-size:14px;font-weight:600;">${esc(value)}</td>
      </tr>`
    )
    .join('')
  const wins = r.wins.length
    ? `<p style="color:#0f172a;font-size:15px;line-height:1.6;margin:0 0 14px;"><b>🏅 Your wins this week</b><br>${r.wins.slice(-3).map((w) => `• ${esc(w)}`).join('<br>')}</p>`
    : ''
  const paras = wins + messageParagraphs(r)
    .map((p) => `<p style="color:#0f172a;font-size:15px;line-height:1.6;margin:0 0 14px;">${linkify(p)}</p>`)
    .join('')
  const cta =
    r.tier === 'red' || r.tier === 'amber'
      ? `<div style="text-align:center;margin:8px 0 24px;">
          <a href="${BOOKING_URL}" style="display:inline-block;background:${accent};color:#fff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:999px;">Book a call with Mohit</a>
        </div>`
      : ''
  return `
  <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:600px;margin:0 auto;padding:24px;">
    <div style="background:#1a1f3a;border-radius:12px;padding:24px;text-align:center;margin-bottom:24px;">
      <h1 style="color:#00D4E8;font-size:16px;font-weight:500;letter-spacing:2px;margin:0 0 4px;">GETFITTWITHMOHIT</h1>
      <p style="color:rgba(255,255,255,0.5);font-size:12px;margin:0;">Weekly report · ${esc(rangeLabel(r.weekStart, r.weekEnd))}</p>
    </div>
    <h2 style="color:#0f172a;font-size:20px;font-weight:600;margin:0 0 16px;">Hey ${esc(r.firstName)} 👋</h2>
    <div style="background:#f8fafc;border:1px solid #e2e8f0;border-left:4px solid ${accent};border-radius:12px;padding:16px 20px;margin-bottom:24px;">
      <table style="width:100%;border-collapse:collapse;">${rows}</table>
    </div>
    ${paras}
    ${cta}
    <p style="color:#0f172a;font-size:15px;margin:0 0 24px;">— Coach Mohit</p>
    <div style="background:#1a1f3a;border-radius:10px;padding:14px;text-align:center;">
      <p style="color:#00D4E8;font-size:12px;font-weight:500;letter-spacing:1px;margin:0;">TRANSFORM TO INSPIRE</p>
    </div>
  </div>`
}

// ---------------------------------------------------------------------------
// Community leaderboard — one message for the group with all 1:1 clients.
// ---------------------------------------------------------------------------

export interface LeaderboardEntry {
  rank: number
  name: string // "Priya S."
  xp: number
  checkinDays: number | null
}

// "Priya Sharma" -> "Priya S." (same rule as the in-app leaderboard)
export function shortName(full: string): string {
  const parts = (full || '').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'Client'
  if (parts.length === 1) return parts[0]
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`
}

const MEDAL = ['🥇', '🥈', '🥉']

export function leaderboardText(entries: LeaderboardEntry[], weekStart: string, weekEnd: string): string {
  const onBoard = entries.filter((e) => e.xp > 0)
  const rest = entries.length - onBoard.length
  const lines = onBoard.map((e) => {
    const badge = e.rank <= 3 ? MEDAL[e.rank - 1] : `${e.rank}.`
    const days = e.checkinDays !== null ? ` · ${e.checkinDays}/7 days` : ''
    return `${badge} ${e.name} · ${e.xp} XP${days}`
  })
  const perfect = onBoard.filter((e) => e.checkinDays === 7).map((e) => e.name)
  const parts = [
    `🏆 *GFM 1:1 Leaderboard* 🏆\n${rangeLabel(weekStart, weekEnd)}`,
    lines.length ? lines.join('\n') : 'No XP on the board yet this week.',
  ]
  if (onBoard.length) {
    parts.push(`👑 Huge shout-out to ${onBoard.filter((e) => e.rank === 1).map((e) => e.name).join(' & ')} for leading the week! 🔥`)
  }
  if (perfect.length) {
    parts.push(`💯 Showed up all 7 days: ${perfect.join(', ')} 🙌 This is what commitment looks like!`)
  }
  if (rest > 0) {
    parts.push(`${rest} more ${rest === 1 ? 'champion is' : 'champions are'} yet to get on the board. New week, fresh start. Let's see you up there 💪`)
  }
  parts.push(`Every check-in, workout and ritual earns XP. The leaderboard resets Monday. Show up every single day 🚀\n\n— Coach Mohit`)
  return parts.join('\n\n')
}
