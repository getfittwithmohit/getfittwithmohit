import type { SupabaseClient } from '@supabase/supabase-js'
import { addDaysIST, formatDayLabel } from '@/lib/utils/istDate'
import { fetchBreaks } from '@/lib/breaks/fetch'
import { loadNeeds } from '@/lib/coach/loadNeeds'
import { waPhone } from '@/lib/coach/needsYou'
import { checkinStreak } from '@/lib/checkin/streak'
import { isOnBreak } from '@/lib/utils/programmeWeek'
import { daysLeft } from '@/lib/utils/subscription'

// Mohit's morning brief: yesterday's daily check-ins across all active
// clients, and what today holds. Shown in the dashboard's "Yesterday" tab,
// pushed to his phone and emailed at 7 am (/api/cron/reminders).

export type Avg = { value: number | null; prev: number | null } // yesterday vs the 7 days before

export interface MorningBrief {
  today: string
  yesterday: string
  yesterdayLabel: string
  expected: number // active clients who should have checked in
  checkedIn: number
  missed: { clientId: string; name: string; phone: string | null; streakLost: number }[]
  support: { clientId: string; name: string; phone: string | null; message: string }[]
  averages: { energy: Avg; sleep: Avg; nutrition: Avg; water: Avg }
  workouts: { done: number; modified: number; skipped: number }
  wins: { clientId: string; name: string; text: string }[]
  streaks: { clientId: string; name: string; days: number }[]
  todayPlan: {
    needYou: number
    calls: { clientId: string | null; name: string; time: string }[]
    renewals: { clientId: string; name: string; daysLeft: number }[]
  }
}

type Row = {
  client_id: string
  checkin_date: string
  submitted_at: string
  workout_status: string | null
  nutrition_score: number | null
  sleep_hours: number | string | null
  energy: number | null
  water_litres: number | string | null
  support_needed: boolean | null
  support_message: string | null
  support_resolved: boolean | null
}

const n = (v: number | string | null | undefined) => {
  if (v === null || v === undefined || v === '') return null
  const x = Number(v)
  return Number.isFinite(x) ? x : null
}
const mean = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null)
  return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null
}

export async function buildMorningBrief(admin: SupabaseClient, today: string): Promise<MorningBrief> {
  const yesterday = addDaysIST(today, -1)
  const breaks = await fetchBreaks(admin)

  const [clients, daily, wins, calls, needs] = await Promise.all([
    admin.from('clients').select('id, full_name, phone, status, start_date, program_duration_weeks, subscription_end_date'),
    admin
      .from('daily_checkins')
      .select('client_id, checkin_date, submitted_at, workout_status, nutrition_score, sleep_hours, energy, water_litres, support_needed, support_message, support_resolved')
      .gte('checkin_date', addDaysIST(today, -60))
      .lte('checkin_date', yesterday),
    // daily_win arrived later (phase2_win_comeback.sql): optional
    admin.from('daily_checkins').select('client_id, daily_win').eq('checkin_date', yesterday).not('daily_win', 'is', null),
    admin
      .from('call_bookings')
      .select('client_id, attendee_name, start_time, status')
      .eq('status', 'booked')
      .gte('start_time', `${today}T00:00:00+05:30`)
      .lt('start_time', `${addDaysIST(today, 1)}T00:00:00+05:30`)
      .order('start_time', { ascending: true }),
    loadNeeds(admin, today, breaks),
  ])
  if (clients.error) throw new Error(clients.error.message)
  if (daily.error) throw new Error(daily.error.message)

  const name = new Map((clients.data || []).map((c) => [c.id as string, (c.full_name as string) || 'Client']))
  const phone = new Map((clients.data || []).map((c) => [c.id as string, waPhone(c.phone as string | null)]))
  const rows = (daily.data || []) as Row[]
  const byClient = new Map<string, Row[]>()
  for (const r of rows) byClient.set(r.client_id, [...(byClient.get(r.client_id) || []), r])

  // Who should have checked in yesterday: active, started, not on a break
  const active = (clients.data || []).filter(
    (c) => (c.status || 'active') === 'active' && c.start_date && String(c.start_date) <= yesterday && !isOnBreak(breaks.get(c.id), yesterday)
  )
  const yRows = rows.filter((r) => r.checkin_date === yesterday)
  const yBy = new Map(yRows.map((r) => [r.client_id, r]))
  const activeIds = new Set(active.map((c) => c.id as string))
  const yActive = yRows.filter((r) => activeIds.has(r.client_id))

  const missed = active
    .filter((c) => !yBy.has(c.id))
    .map((c) => ({
      clientId: c.id as string,
      name: name.get(c.id)!,
      phone: phone.get(c.id) ?? null,
      // the streak they had going into yesterday
      streakLost: checkinStreak(byClient.get(c.id) || [], addDaysIST(yesterday, -1), breaks.get(c.id)),
    }))
    .sort((a, b) => b.streakLost - a.streakLost || a.name.localeCompare(b.name))

  const support = rows
    .filter((r) => r.support_needed && !r.support_resolved && activeIds.has(r.client_id))
    .sort((a, b) => b.checkin_date.localeCompare(a.checkin_date))
    .filter((r, i, all) => all.findIndex((x) => x.client_id === r.client_id) === i)
    .map((r) => ({ clientId: r.client_id, name: name.get(r.client_id) || 'Client', phone: phone.get(r.client_id) ?? null, message: (r.support_message || '').trim() || 'Asked for support' }))

  const prevRows = rows.filter((r) => r.checkin_date >= addDaysIST(yesterday, -7) && r.checkin_date < yesterday && activeIds.has(r.client_id))
  const avg = (pick: (r: Row) => number | null): Avg => ({ value: mean(yActive.map(pick)), prev: mean(prevRows.map(pick)) })

  const streaks = active
    .map((c) => ({ clientId: c.id as string, name: name.get(c.id)!, days: checkinStreak(byClient.get(c.id) || [], today, breaks.get(c.id)) }))
    .filter((s) => s.days >= 7)
    .sort((a, b) => b.days - a.days)
    .slice(0, 3)

  const winRows = wins.error ? [] : (wins.data || [])
  const winList = winRows
    .filter((w) => activeIds.has(w.client_id) && String(w.daily_win || '').trim())
    .slice(0, 4)
    .map((w) => ({ clientId: w.client_id as string, name: name.get(w.client_id) || 'Client', text: String(w.daily_win).trim() }))

  const renewals = (clients.data || [])
    .filter((c) => (c.status || 'active') === 'active')
    .map((c) => ({ clientId: c.id as string, name: name.get(c.id)!, daysLeft: daysLeft(c, today, breaks.get(c.id)) }))
    .filter((r): r is { clientId: string; name: string; daysLeft: number } => r.daysLeft !== null && r.daysLeft <= 14)
    .sort((a, b) => a.daysLeft - b.daysLeft)

  const callList = calls.error
    ? []
    : (calls.data || []).map((b) => ({
        clientId: (b.client_id as string) || null,
        name: (b.client_id && name.get(b.client_id)) || (b.attendee_name as string) || 'Unknown',
        time: new Date(b.start_time as string).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' }),
      }))

  return {
    today,
    yesterday,
    yesterdayLabel: formatDayLabel(yesterday),
    expected: active.length,
    checkedIn: yActive.length,
    missed,
    support,
    averages: {
      energy: avg((r) => n(r.energy)),
      sleep: avg((r) => n(r.sleep_hours)),
      nutrition: avg((r) => n(r.nutrition_score)),
      water: avg((r) => n(r.water_litres)),
    },
    workouts: {
      done: yActive.filter((r) => r.workout_status === 'done').length,
      modified: yActive.filter((r) => r.workout_status === 'modified').length,
      skipped: yActive.filter((r) => r.workout_status === 'skipped').length,
    },
    wins: winList,
    streaks,
    todayPlan: {
      needYou: needs.filter((x) => x.tier !== 'green').length,
      calls: callList,
      renewals,
    },
  }
}

const first = (s: string) => s.trim().split(/\s+/)[0]

// The 7 am notification: two short lines
export function briefPush(b: MorningBrief) {
  const y = [`${b.checkedIn}/${b.expected} checked in`, b.support.length ? `${b.support.length} asked for support` : null].filter(Boolean).join(' · ')
  const t = [
    `${b.todayPlan.needYou} need you`,
    `${b.todayPlan.calls.length} call${b.todayPlan.calls.length === 1 ? '' : 's'}`,
    b.todayPlan.renewals.length ? `${b.todayPlan.renewals.length} renewal${b.todayPlan.renewals.length === 1 ? '' : 's'}` : null,
  ].filter(Boolean).join(' · ')
  return {
    title: `🌅 Yesterday: ${y}`,
    body: `Today: ${t}`,
    url: '/coach/dashboard?tab=yesterday',
    tag: 'coach-brief',
  }
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

function arrow(a: Avg, higherIsBetter = true) {
  if (a.value === null || a.prev === null || a.value === a.prev) return ''
  const up = a.value > a.prev
  const good = up === higherIsBetter
  return `<span style="color:${good ? '#16A34A' : '#DC2626'}">${up ? '▲' : '▼'} ${Math.abs(Math.round((a.value - a.prev) * 10) / 10)}</span>`
}

// The 7 am email
export function briefEmail(b: MorningBrief, appUrl: string) {
  const link = `${appUrl}/coach/dashboard?tab=yesterday`
  const wa = (p: string | null, label: string) => (p ? `<a href="https://wa.me/${p}" style="color:#16A34A;font-weight:600;text-decoration:none">${esc(label)}</a>` : esc(label))
  const section = (title: string, inner: string) =>
    `<div style="background:#fff;border-radius:14px;padding:16px 18px;margin:0 0 12px;border:1px solid #E5E7EB"><p style="margin:0 0 8px;font-size:13px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#64748b">${title}</p>${inner}</div>`
  const li = (items: string[]) => `<ul style="margin:0;padding-left:18px;font-size:15px;line-height:1.6;color:#0f172a">${items.map((i) => `<li>${i}</li>`).join('')}</ul>`
  const fmt = (a: Avg, unit = '') => (a.value === null ? '–' : `${a.value}${unit}`)

  const parts: string[] = []
  parts.push(
    section(
      `Check-ins · ${esc(b.yesterdayLabel)}`,
      `<p style="margin:0 0 6px;font-size:28px;font-weight:800;color:#0f172a">${b.checkedIn}<span style="font-size:18px;color:#64748b">/${b.expected}</span></p>` +
        (b.missed.length
          ? `<p style="margin:0;font-size:15px;color:#334155">Missed: ${b.missed.map((m) => wa(m.phone, first(m.name)) + (m.streakLost >= 3 ? ` <span style="color:#DC2626">(${m.streakLost}-day streak)</span>` : '')).join(', ')}</p>`
          : `<p style="margin:0;font-size:15px;color:#16A34A;font-weight:600">Everyone checked in 🎉</p>`)
    )
  )
  if (b.support.length) parts.push(section('🆘 Asked for support', li(b.support.map((s) => `${wa(s.phone, s.name)}: “${esc(s.message)}”`))))
  parts.push(
    section(
      'Team averages',
      `<table style="width:100%;font-size:15px;color:#0f172a;border-collapse:collapse"><tr>
        <td style="padding:4px 0">⚡ Energy <b>${fmt(b.averages.energy)}</b> ${arrow(b.averages.energy)}</td>
        <td style="padding:4px 0">😴 Sleep <b>${fmt(b.averages.sleep, ' h')}</b> ${arrow(b.averages.sleep)}</td></tr><tr>
        <td style="padding:4px 0">🥗 Nutrition <b>${fmt(b.averages.nutrition)}</b> ${arrow(b.averages.nutrition)}</td>
        <td style="padding:4px 0">💧 Water <b>${fmt(b.averages.water, ' L')}</b> ${arrow(b.averages.water)}</td></tr></table>
       <p style="margin:8px 0 0;font-size:15px;color:#334155">🏋️ Workouts: <b>${b.workouts.done}</b> done${b.workouts.modified ? `, ${b.workouts.modified} modified` : ''}${b.workouts.skipped ? `, ${b.workouts.skipped} skipped` : ''}</p>`
    )
  )
  const winItems = [
    ...b.streaks.map((s) => `🔥 ${esc(first(s.name))}: ${s.days}-day streak`),
    ...b.wins.map((w) => `🏆 ${esc(first(w.name))}: ${esc(w.text)}`),
  ]
  if (winItems.length) parts.push(section('Wins', li(winItems)))
  const todayItems = [
    `<b>${b.todayPlan.needYou}</b> client${b.todayPlan.needYou === 1 ? '' : 's'} need you`,
    ...b.todayPlan.calls.map((c) => `📞 ${esc(c.time)}: ${esc(c.name)}`),
    ...b.todayPlan.renewals.map((r) => `🔁 ${esc(r.name)}: ${r.daysLeft > 0 ? `renews in ${r.daysLeft} day${r.daysLeft === 1 ? '' : 's'}` : r.daysLeft === 0 ? 'renews today' : 'renewal overdue'}`),
  ]
  parts.push(section('Today', li(todayItems)))

  const subject = `🌅 Morning brief: ${b.checkedIn}/${b.expected} checked in · ${b.todayPlan.needYou} need you today`
  const html = `<div style="background:#F2F4F7;padding:20px 12px;font-family:-apple-system,Segoe UI,Roboto,sans-serif">
  <div style="max-width:560px;margin:0 auto">
    <div style="background:#1a1f3a;border-radius:14px;padding:18px 20px;margin:0 0 12px">
      <p style="margin:0;color:#00D4E8;font-size:12px;font-weight:700;letter-spacing:.12em">GETFITTWITHMOHIT · MORNING BRIEF</p>
      <p style="margin:4px 0 0;color:#fff;font-size:22px;font-weight:700">Good morning, Mohit ☀️</p>
    </div>
    ${parts.join('\n')}
    <p style="text-align:center;margin:16px 0 4px"><a href="${link}" style="display:inline-block;background:#007A8A;color:#fff;font-weight:600;font-size:15px;padding:12px 22px;border-radius:12px;text-decoration:none">Open dashboard</a></p>
    <p style="text-align:center;margin:8px 0 0;font-size:12px;color:#94a3b8">Transform to Inspire</p>
  </div>
</div>`
  return { subject, html }
}
