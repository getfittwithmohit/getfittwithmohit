// Referral Moments: works out, live (no cron), which stage each client is at
// and whether right now is a good moment for Mohit to ask for a referral,
// with a WhatsApp message written for that stage and that client's win.
// Pure — /api/coach/referrals loads the rows, this decides.
//
// Stages, earliest to latest (one ask per client per stage):
//   early          Weeks 2–3 and checking in consistently (4+ day streak)
//   first_win      2+ kg down, or 1.5+ inches down in total, or a 14-day streak
//   momentum       a 7-parameter score 10%+ above baseline, or weeks 6–11 on track
//   transformation Week 12 or later
//   renewal        subscription ends within 14 days (or ended up to 7 days ago)
//
// The latest stage a client qualifies for is the one offered. Once a stage has
// been asked, earlier stages are never offered again.
//
// Never ask when: not active, on a break, "Who needs you today" has them amber
// or red (missed check-ins, support request, low energy, workouts off plan,
// your own flag), they were asked in the last 14 days, or it's before
// QUIET_UNTIL (the 18 Dec broadcast).

export type Stage = 'early' | 'first_win' | 'momentum' | 'transformation' | 'renewal'
export type AskStatus = 'asked' | 'referred' | 'not_now'

export const STAGES: Stage[] = ['early', 'first_win', 'momentum', 'transformation', 'renewal']

export const STAGE_META: Record<Stage, { label: string; emoji: string; color: string; bg: string }> = {
  early: { label: 'Early energy', emoji: '🌱', color: '#16A34A', bg: '#F0FDF4' },
  first_win: { label: 'First visible win', emoji: '🔥', color: '#EA580C', bg: '#FFF7ED' },
  momentum: { label: 'Momentum', emoji: '💪', color: '#2563EB', bg: '#EFF6FF' },
  transformation: { label: 'Transformation', emoji: '🏆', color: '#CA8A04', bg: '#FEFCE8' },
  renewal: { label: 'Renewal', emoji: '🔁', color: '#7C3AED', bg: '#F5F3FF' },
}

export const ASK_COOLDOWN_DAYS = 14

// The referral offer went to every client as a broadcast on 18 Dec 2026.
// No personal asks until this date, so nobody gets one right on top of it.
export const QUIET_UNTIL = '2027-01-01T00:00:00+05:30'

export interface ClientFacts {
  clientId: string
  name: string
  phone: string | null // digits with country code, for wa.me
  active: boolean
  onBreak: boolean
  week: number // programme week (breaks left out)
  streak: number // on-time daily check-in streak
  kgLost: number | null // start weight − latest weekly weight (only if down)
  inchesLost: number | null // total across measurement sites (only reductions)
  bestAssessment: { parameter: string; score: number } | null // best score vs baseline (100)
  daysLeft: number | null // days until subscription ends
  needsTier: 'red' | 'amber' | 'green' | null // from "Who needs you today"
}

export interface PastAsk {
  id: string
  client_id: string
  stage: Stage
  status: AskStatus
  trigger_text: string | null
  asked_at: string
}

export interface ReferralMoment {
  clientId: string
  name: string
  firstName: string
  phone: string | null
  stage: Stage
  win: string // why now, e.g. "4.2 kg + 3 in down · Week 6"
  message: string
}

export interface WaitingAsk extends PastAsk {
  name: string
  firstName: string
  phone: string | null
}

const round1 = (n: number) => Math.round(n * 10) / 10

// Every stage the client qualifies for right now, with the win behind it
export function qualifyingStages(f: ClientFacts): { stage: Stage; win: string }[] {
  const out: { stage: Stage; win: string }[] = []
  const weekTxt = `Week ${f.week}`
  const body = [
    f.kgLost && f.kgLost >= 0.5 ? `${round1(f.kgLost)} kg down` : null,
    f.inchesLost && f.inchesLost >= 0.5 ? `${round1(f.inchesLost)} in down` : null,
  ].filter(Boolean).join(' + ')

  if (f.week >= 2 && f.week <= 3 && f.streak >= 4) {
    out.push({ stage: 'early', win: `${weekTxt} · ${f.streak}-day check-in streak` })
  }
  if ((f.kgLost ?? 0) >= 2 || (f.inchesLost ?? 0) >= 1.5 || f.streak >= 14) {
    out.push({ stage: 'first_win', win: [body || null, f.streak >= 14 ? `${f.streak}-day streak` : null, weekTxt].filter(Boolean).join(' · ') })
  }
  const improved = f.bestAssessment && f.bestAssessment.score >= 110 ? f.bestAssessment : null
  if (improved || (f.week >= 6 && f.week <= 11)) {
    out.push({
      stage: 'momentum',
      win: [improved ? `${improved.parameter} +${improved.score - 100}% vs baseline` : null, body || null, weekTxt].filter(Boolean).join(' · '),
    })
  }
  if (f.week >= 12) {
    out.push({ stage: 'transformation', win: [body || null, weekTxt].filter(Boolean).join(' · ') })
  }
  if (f.daysLeft !== null && f.daysLeft <= 14 && f.daysLeft >= -7) {
    const ends = f.daysLeft > 0 ? `renews in ${f.daysLeft} day${f.daysLeft === 1 ? '' : 's'}` : f.daysLeft === 0 ? 'renews today' : 'renewal due'
    out.push({ stage: 'renewal', win: [ends, body || null].filter(Boolean).join(' · ') })
  }
  return out
}

export function computeMoments(facts: ClientFacts[], asks: PastAsk[], now: Date = new Date()): ReferralMoment[] {
  const byClient = new Map<string, PastAsk[]>()
  for (const a of asks) byClient.set(a.client_id, [...(byClient.get(a.client_id) || []), a])

  const out: ReferralMoment[] = []
  if (now.getTime() < Date.parse(QUIET_UNTIL)) return out
  for (const f of facts) {
    if (!f.active || f.onBreak) continue
    if (f.needsTier === 'red' || f.needsTier === 'amber') continue
    const mine = byClient.get(f.clientId) || []
    const lastAsk = Math.max(0, ...mine.map((a) => Date.parse(a.asked_at) || 0))
    if (lastAsk && now.getTime() - lastAsk < ASK_COOLDOWN_DAYS * 86400000) continue

    // Latest stage asked so far: nothing at or before it is offered again
    const askedIdx = Math.max(-1, ...mine.map((a) => STAGES.indexOf(a.stage)))
    const open = qualifyingStages(f).filter((q) => STAGES.indexOf(q.stage) > askedIdx)
    const pick = open.at(-1)
    if (!pick) continue

    const firstName = f.name.trim().split(/\s+/)[0] || 'there'
    out.push({
      clientId: f.clientId,
      name: f.name,
      firstName,
      phone: f.phone,
      stage: pick.stage,
      win: pick.win,
      message: referralMessage(pick.stage, firstName, f),
    })
  }
  // Latest stages first (strongest asks), then by name
  return out.sort((a, b) => STAGES.indexOf(b.stage) - STAGES.indexOf(a.stage) || a.name.localeCompare(b.name))
}

// The client's own win, in words they'd say themselves
function winLine(f: ClientFacts): string | null {
  const kg = f.kgLost && f.kgLost >= 1 ? `${round1(f.kgLost)} kg` : null
  const inch = f.inchesLost && f.inchesLost >= 1 ? `${round1(f.inchesLost)} inches` : null
  if (kg && inch) return `${kg} and ${inch} down`
  if (kg) return `${kg} down`
  if (inch) return `${inch} off your measurements`
  return null
}

// Warm WhatsApp draft for the stage. Mohit can edit it before sending.
// Every client got the referral offer as a broadcast on 18 Dec 2026, so these
// are personal follow-ups to it, in his words, not a fresh pitch.
const OFFER = `Just a reminder of my referral offer: for every person who enrols, you choose *30 days of FREE 1:1 coaching* or *20% OFF your next renewal* 🎁`

export function referralMessage(stage: Stage, name: string, f: ClientFacts): string {
  const win = winLine(f)
  switch (stage) {
    case 'early':
      return `Hey ${name} 👋 ${f.streak} days of check-ins in a row. Love this consistency! 🔥\n\nYou’re already feeling the difference, right? Who in your circle would love to feel like this too?\n\n${OFFER}\n\nJust send me their name and I’ll take it from there 🙏`
    case 'first_win':
      return `Hey ${name} 🔥 ${win ? `${win}. That’s real, and you earned it.` : `${f.streak} days without missing a check-in. That’s real discipline.`}\n\nThink of one person who keeps saying “I need to start”. Your result is the proof they need.\n\n${OFFER}\n\nShare their name and number and I’ll reach out personally 💪`
    case 'momentum': {
      const a = f.bestAssessment && f.bestAssessment.score >= 110 ? `your ${f.bestAssessment.parameter.toLowerCase()} is up ${f.bestAssessment.score - 100}% since your first assessment` : null
      const line = [win, a].filter(Boolean).join(', and ')
      return `Hey ${name} 💪 Week ${f.week} and you’re in a different gear now${line ? `: ${line}` : ''}. People around you are noticing, right?\n\nIs there someone specific, your spouse, a colleague or a close friend, who you’d genuinely love to see fitter and stronger in 2027?\n\n${OFFER}\n\nSend me their name and number, I’ll take care of the rest 🙏`
    }
    case 'transformation':
      return `Hey ${name} 🏆 ${f.week} weeks${win ? ` and ${win}` : ''}. Look at how far you’ve come. This is a genuine transformation and I’m proud of you.\n\nYour story can be the reason someone else finally starts. Who are 2 people you’d love to bring on this journey?\n\n${OFFER}\n\nShare their names and numbers whenever you’re ready. Transform to Inspire 💪`
    case 'renewal':
      return `Hey ${name} 🔁 As we plan your next phase${win ? ` (after ${win}!)` : ''}, here’s an idea: bring someone in with you. Training alongside a partner, friend or colleague makes it so much easier to stay on track.\n\n${OFFER}\n\nRefer someone before you renew and the 20% can come straight off this renewal.\n\nWho would you want on this journey with you? 🙏`
  }
}

// ---------- Measurements ----------

export const SITES = ['waist_inches', 'lower_belly_inches', 'hip_inches', 'chest_inches', 'thigh_inches'] as const

type Num = number | string | null | undefined
const num = (v: Num): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : parseFloat(String(v))
  return Number.isFinite(n) && n > 0 ? n : null
}

// Start (onboarding, else the first weekly check-in that has it) vs the
// latest weekly check-in that has it. Only reductions count, like the
// coach transformation card.
export function lossFrom(start: Record<string, Num> | null, weekly: Record<string, Num>[], field: string): number | null {
  const vals = weekly.map((w) => num(w[field])).filter((v): v is number => v !== null)
  const base = num(start?.[field]) ?? vals[0] ?? null
  const latest = vals.at(-1) ?? null
  if (base === null || latest === null) return null
  const d = round1(base - latest)
  return d > 0 ? d : null
}

export function inchesLost(start: Record<string, Num> | null, weekly: Record<string, Num>[]): number | null {
  const total = round1(SITES.reduce((s, f) => s + (lossFrom(start, weekly, f) ?? 0), 0))
  return total > 0 ? total : null
}
