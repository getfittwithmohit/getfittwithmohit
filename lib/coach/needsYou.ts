import { addDaysIST, istDate } from '@/lib/utils/istDate'
import { backupStreak, isoWeekday } from '@/lib/utils/workouts'
import { restartDate, type ClientBreak } from '@/lib/utils/programmeWeek'

// "Who needs me today": an automatic risk score per client from the last 7
// days, worked out live (no cron), with the reasons and a WhatsApp message
// ready to send. Pure — the API route loads the rows, this scores them.
//
// Points (higher = needs you more):
//   Open support request ................................ 40
//   No daily check-in for 3+ days (or none yet) ......... 35   (2 days: 15)
//   Missed 3+ of the last 7 daily check-ins ............. 15
//   Workouts well under plan (done < planned − 1) ....... 15
//   3+ backup (no gym) workouts in a row ................ 20
//   No weekly check-in in the last 8 days (Mon–Thu) ...... 15
//   Weight up 0.5 kg+ week on week ...................... 10
//   Low energy (avg ≤ 4) or sleep (avg < 6 h) ........... 10
//   You flagged them red / amber ................... 30 / 15
// 40+ = red (at risk), 20+ = amber (attention), else green.
// New clients get 3 days' grace on check-in rules, and so do clients just
// back from a break (counted from the day they came back).

export type Tier = 'red' | 'amber' | 'green'
export type ReasonKind = 'support' | 'silent' | 'missed' | 'workouts' | 'backup' | 'weekly' | 'weight' | 'wellbeing' | 'flag'

export interface Reason {
  kind: ReasonKind
  points: number
  text: string
}

export interface ClientNeed {
  clientId: string
  name: string
  firstName: string
  phone: string | null // digits with country code, for wa.me
  score: number
  tier: Tier
  reasons: Reason[]
  message: string // WhatsApp draft for the top reason ('' when green)
}

export interface NeedsInput {
  today: string // India date
  clients: { id: string; full_name: string | null; phone: string | null; status: string | null; start_date: string | null; risk_status: string | null }[]
  daily: { client_id: string; checkin_date: string; submitted_at: string; workout_status: string | null; sleep_hours: number | string | null; energy: number | null }[]
  support: { client_id: string; checkin_date: string; support_message: string | null }[] // open requests
  workoutDays: { client_id: string; completed_at: string }[] // completed app workouts, last 7 days
  plans: { client_id: string; sessions_per_week: number | null }[] // active plans
  recentLogs?: { client_id: string; entry_type: string | null; started_at: string }[] // finished workouts, newest first
  weekly: { client_id: string; week_number: number | null; weight_kg: number | string | null; submitted_at: string | null }[]
  breaks?: Map<string, ClientBreak[]>
}

export const RED = 40
export const AMBER = 20

export function waPhone(raw: string | null): string | null {
  if (!raw) return null
  const d = raw.replace(/\D/g, '')
  if (d.length === 10) return `91${d}`
  if (d.length === 11 && d.startsWith('0')) return `91${d.slice(1)}`
  return d.length >= 11 ? d : null
}

const round1 = (n: number) => Math.round(n * 10) / 10

export function computeNeeds(input: NeedsInput): ClientNeed[] {
  const { today } = input
  const yesterday = addDaysIST(today, -1)
  const weekAgo = addDaysIST(today, -7)
  const by = <T extends { client_id: string }>(rows: T[]) => {
    const m = new Map<string, T[]>()
    for (const r of rows) m.set(r.client_id, [...(m.get(r.client_id) || []), r])
    return m
  }
  const daily = by(input.daily)
  const support = by(input.support)
  const workouts = by(input.workoutDays)
  const recentLogs = by(input.recentLogs || [])
  const weekly = by(input.weekly)
  const plans = new Map(input.plans.map((p) => [p.client_id, p.sessions_per_week || 0]))

  const out: ClientNeed[] = []
  for (const c of input.clients) {
    if ((c.status || 'active') !== 'active') continue
    const name = c.full_name || 'Client'
    const firstName = name.trim().split(/\s+/)[0]
    const start = restartDate(c.start_date, input.breaks?.get(c.id), today)
    const back = start && c.start_date && start > c.start_date.slice(0, 10) // just back from a break
    const graceOver = !start || start <= addDaysIST(today, -3)
    const reasons: Reason[] = []
    const add = (kind: ReasonKind, points: number, text: string) => reasons.push({ kind, points, text })

    // Support
    const open = (support.get(c.id) || []).sort((a, b) => b.checkin_date.localeCompare(a.checkin_date))
    if (open.length) {
      const msg = (open[0].support_message || '').trim()
      add('support', 40, msg ? `Asked for support: “${msg.length > 80 ? msg.slice(0, 77) + '…' : msg}”` : 'Asked for support')
    }

    // Daily check-ins
    const rows = daily.get(c.id) || []
    // Check-ins from before a break don't count as recent
    const dates = new Set(rows.map((r) => r.checkin_date).filter((d) => !back || d >= start!))
    if (graceOver) {
      const last = [...dates].sort().at(-1) || null
      if (!last) {
        add('silent', 35, back ? 'No daily check-in since coming back from the break' : 'No daily check-in yet')
      } else if (!dates.has(today)) {
        const gap = Math.round((Date.parse(today) - Date.parse(last)) / 86400000) - 1 // full days missed
        if (gap >= 3) add('silent', 35, `No check-in for ${gap} days`)
        else if (gap === 2) add('silent', 15, 'No check-in for 2 days')
      }
      const from = start && start > weekAgo ? start : weekAgo
      let window = 0
      let missed = 0
      for (let d = from; d <= yesterday; d = addDaysIST(d, 1)) {
        window++
        if (!dates.has(d)) missed++
      }
      if (missed >= 3 && !reasons.some((r) => r.kind === 'silent' && r.points === 35)) add('missed', 15, `Missed ${missed} of the last ${window} check-ins`)
    }

    // Workouts vs plan (last 7 days): app logs + days they said "done"/"modified"
    const planned = Math.min(7, plans.get(c.id) || 0)
    if (planned && graceOver && (!start || start <= weekAgo)) {
      const days = new Set((workouts.get(c.id) || []).map((w) => istDate(new Date(w.completed_at))))
      for (const r of rows) if (r.checkin_date >= weekAgo && (r.workout_status === 'done' || r.workout_status === 'modified')) days.add(r.checkin_date)
      if (days.size < planned - 1) add('workouts', 15, `${days.size} of ${planned} workouts in the last 7 days`)
    }

    // Backup (no gym) workouts in a row: they may need a proper home plan
    const trained = (recentLogs.get(c.id) || []).filter((l) => !back || istDate(new Date(l.started_at)) >= start!)
    const inARow = backupStreak(trained.map((l) => l.entry_type))
    const lastBackup = trained.find((l) => l.entry_type === 'backup')
    if (inARow >= 3 && lastBackup && istDate(new Date(lastBackup.started_at)) >= weekAgo) {
      add('backup', 20, `${inARow} no-gym workouts in a row`)
    }

    // Weekly check-in: due Fri–Sun, so chase Mon–Thu if nothing came in over
    // the last 8 days. (Week numbers count submissions, not calendar weeks,
    // so dates are the reliable test.)
    const mine = (weekly.get(c.id) || []).filter((w) => w.submitted_at)
    if ((!start || start <= addDaysIST(today, -10)) && isoWeekday(today) <= 4) {
      const cutoff = addDaysIST(today, -8)
      if (!mine.some((w) => istDate(new Date(String(w.submitted_at))) >= cutoff)) add('weekly', 15, 'Weekly check-in not in')
    }

    // Weight trend
    const weights = mine
      .filter((w) => w.weight_kg !== null && w.weight_kg !== '')
      .sort((a, b) => String(a.submitted_at).localeCompare(String(b.submitted_at)))
    if (weights.length >= 2) {
      const delta = Number(weights.at(-1)!.weight_kg) - Number(weights.at(-2)!.weight_kg)
      if (delta >= 0.5) add('weight', 10, `Weight up ${round1(delta)} kg on last week`)
    }

    // Energy / sleep
    const recent = rows.filter((r) => r.checkin_date >= weekAgo)
    if (recent.length >= 3) {
      const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length
      const energy = avg(recent.map((r) => Number(r.energy) || 0))
      const sleep = avg(recent.map((r) => Number(r.sleep_hours) || 0))
      if (energy <= 4) add('wellbeing', 10, `Energy averaging ${round1(energy)}/10`)
      else if (sleep < 6) add('wellbeing', 10, `Sleep averaging ${round1(sleep)} h`)
    }

    // Coach's own flag
    if (c.risk_status === 'red') add('flag', 30, 'Flagged by you')
    else if (c.risk_status === 'amber') add('flag', 15, 'Flagged by you')

    reasons.sort((a, b) => b.points - a.points)
    const score = reasons.reduce((s, r) => s + r.points, 0)
    const tier: Tier = score >= RED ? 'red' : score >= AMBER ? 'amber' : 'green'
    out.push({
      clientId: c.id,
      name,
      firstName,
      phone: waPhone(c.phone),
      score,
      tier,
      reasons,
      message: tier === 'green' ? '' : draftMessage(firstName, reasons),
    })
  }
  return out.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
}

// Warm, WhatsApp-style draft built from the top reason. Mohit can edit it in
// WhatsApp before sending.
export function draftMessage(name: string, reasons: Reason[]): string {
  const top = reasons.find((r) => r.kind !== 'flag') || reasons[0]
  if (!top) return `Hey ${name} 👋 How’s the week going? Anything I can help with? 💪`
  const extra = reasons.find((r) => r !== top && r.kind !== 'flag' && r.kind !== top.kind)
  // Only one extra line ever goes to the client: a weekly check-in reminder
  const also = extra?.kind === 'weekly' ? '\n\nP.S. Your weekly check-in is still pending 📝' : ''
  switch (top.kind) {
    case 'support':
      return `Hey ${name} 🙏 Saw your message in the check-in. I’m here. Want to jump on a quick call today so we can sort it out together?${also}`
    case 'silent':
      return `Hey ${name} 👋 Haven’t seen your check-ins for a few days. All okay? What’s getting in the way this week? Reply here and let’s fix it together 💪`
    case 'missed':
      return `Hey ${name} 👋 ${top.text.toLowerCase()}. Progress leaks on the missed days. What got in the way? Tell me and we’ll plan around it 🙏${also}`
    case 'workouts':
      return `Hey ${name} 💪 ${top.text}. What’s making it hard — time, energy, or something else? Let’s adjust the plan so it fits your week.${also}`
    case 'backup':
      return `Hey ${name} 💪 Love that you’re still training without the gym! Is getting to the gym a problem right now? If yes, tell me and I’ll build you a proper home plan.${also}`
    case 'weekly':
      return `Hey ${name} 📝 Your weekly check-in is still pending. It takes about 10 minutes. Can you do it today so I can review your progress?${also}`
    case 'weight':
      return `Hey ${name} 👋 Your weight went up a little this week. No stress, it happens. Let’s look at what changed: meals out, sleep, water? Quick call this week?${also}`
    case 'wellbeing':
      return `Hey ${name} 😴 ${top.text} this week. That affects everything else. What’s going on? Let’s fix recovery first 🙏${also}`
    default:
      return `Hey ${name} 👋 Checking in on you. How are things going this week? 💪`
  }
}
