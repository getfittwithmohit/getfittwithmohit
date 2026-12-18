import { NextRequest, NextResponse } from 'next/server'
import { admin, DEFAULT_SETTINGS, pushReady, sendToClient, type PushPayload } from '@/lib/push/server'
import { addDaysIST, todayIST } from '@/lib/utils/istDate'
import { isoWeekday } from '@/lib/utils/workouts'
import { checkinStreak } from '@/lib/checkin/streak'
import { calcCurrentWeek } from '@/lib/supabase/queries/clients'
import { fetchBreaks } from '@/lib/breaks/fetch'
import { maybeSendMorningBrief } from '@/lib/coach/sendBrief'

// Phone reminders. Called every 15 minutes by a Supabase scheduled job
// (supabase/phase3_reminders.sql) with "Authorization: Bearer <CRON_SECRET>".
//
// Each reminder fires once per India day, in the hour after its time, and
// only when the thing isn't done yet:
//   morning    ritual time (default 6:30)   ritual not finished
//   evening    check-in time (default 9 PM) no daily check-in today
//   last_call  10:30 PM                     still no check-in, streak > 0
//   weekly     Sunday 10 AM                 this week's check-in not in
// Also sends Mohit's 7 am morning brief (lib/coach/sendBrief.ts).
// reminder_log stops repeats, even if two runs overlap.
export const maxDuration = 60

const LAST_CALL = '22:30'
const WEEKLY = '10:00'
const WINDOW_MIN = 60

type Kind = 'morning' | 'evening' | 'last_call' | 'weekly'

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.slice(0, 5).split(':').map(Number)
  return h * 60 + m
}

function istNowMinutes() {
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000)
  return ist.getUTCHours() * 60 + ist.getUTCMinutes()
}

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const today = todayIST()
  const now = istNowMinutes()

  // Coach's 7 am morning brief (push + email), once a day
  const brief = await maybeSendMorningBrief(admin, today, now)

  if (!pushReady()) return NextResponse.json({ skipped: 'VAPID keys not set', brief })
  const sunday = isoWeekday(today) === 7
  const due = (hhmm: string) => now >= toMin(hhmm) && now < toMin(hhmm) + WINDOW_MIN

  // Only clients with at least one phone signed up
  const { data: subRows, error: subErr } = await admin.from('push_subscriptions').select('client_id')
  if (subErr) return NextResponse.json({ error: subErr.message }, { status: 500 })
  const ids = [...new Set((subRows || []).map((r) => r.client_id as string))]
  if (!ids.length) return NextResponse.json({ sent: 0, clients: 0, brief })

  const [clients, settings, rituals, checkins, weeklies] = await Promise.all([
    admin.from('clients').select('id, full_name, status, start_date').in('id', ids),
    admin.from('reminder_settings').select('*').in('client_id', ids),
    admin.from('daily_rituals').select('client_id, completed_at').in('client_id', ids).eq('date', today),
    admin.from('daily_checkins').select('client_id, checkin_date, submitted_at').in('client_id', ids).gte('checkin_date', addDaysIST(today, -60)),
    sunday
      ? admin.from('weekly_checkins').select('client_id, week_number').in('client_id', ids)
      : Promise.resolve({ data: [] as { client_id: string; week_number: number }[], error: null }),
  ])
  for (const r of [clients, settings, rituals, checkins, weeklies]) {
    if (r.error) return NextResponse.json({ error: r.error.message }, { status: 500 })
  }

  const breaks = await fetchBreaks(admin, ids)

  const settingsBy = new Map((settings.data || []).map((s) => [s.client_id as string, s]))
  const ritualDone = new Set((rituals.data || []).filter((r) => r.completed_at).map((r) => r.client_id as string))
  const checkinsBy = new Map<string, { checkin_date: string; submitted_at: string }[]>()
  for (const c of checkins.data || []) {
    const list = checkinsBy.get(c.client_id) || []
    list.push(c)
    checkinsBy.set(c.client_id, list)
  }

  let sent = 0
  const results: { client: string; kind: Kind; delivered: number }[] = []

  for (const c of clients.data || []) {
    if (c.status && c.status !== 'active') continue
    const s = settingsBy.get(c.id) || DEFAULT_SETTINGS
    const first = (c.full_name || 'there').trim().split(/\s+/)[0]
    const rows = checkinsBy.get(c.id) || []
    const checkedIn = rows.some((r) => r.checkin_date === today)
    const streak = checkinStreak(rows, today, breaks.get(c.id))

    const todo: [Kind, PushPayload][] = []
    if (s.morning_on && due(String(s.morning_time)) && !ritualDone.has(c.id)) {
      todo.push(['morning', {
        title: `Good morning, ${first} ☀️`,
        body: 'Your morning ritual is waiting. Start the day as the person you’re becoming.',
        url: '/ritual',
        tag: 'morning',
      }])
    }
    if (s.evening_on && due(String(s.evening_time)) && !checkedIn) {
      todo.push(['evening', {
        title: 'Daily check-in 🌙',
        body: streak > 0 ? `About a minute — keep your ${streak}-day streak going.` : 'About a minute. Tell Coach Mohit how today went.',
        url: '/daily-checkin',
        tag: 'checkin',
      }])
    }
    if (s.last_call_on && due(LAST_CALL) && !checkedIn && streak > 0) {
      todo.push(['last_call', {
        title: `🔥 Your ${streak}-day streak ends at midnight`,
        body: 'Check in now — even a rough day counts.',
        url: '/daily-checkin',
        tag: 'checkin',
      }])
    }
    if (sunday && s.weekly_on && due(WEEKLY) && c.start_date) {
      const week = calcCurrentWeek(String(c.start_date), breaks.get(c.id))
      const done = (weeklies.data || []).some((w) => w.client_id === c.id && w.week_number === week)
      if (!done) {
        todo.push(['weekly', {
          title: 'Weekly check-in due 📝',
          body: `Week ${week}: weight, measurements and how it went. About 10 minutes.`,
          url: '/checkin',
          tag: 'weekly',
        }])
      }
    }

    for (const [kind, payload] of todo) {
      // Claim it first: a second overlapping run finds the row and skips
      const { data: claimed, error } = await admin
        .from('reminder_log')
        .upsert({ client_id: c.id, kind, sent_on: today }, { onConflict: 'client_id,kind,sent_on', ignoreDuplicates: true })
        .select('client_id')
      if (error || !claimed?.length) continue
      const delivered = await sendToClient(c.id, payload)
      await admin.from('reminder_log').update({ delivered }).eq('client_id', c.id).eq('kind', kind).eq('sent_on', today)
      sent += delivered
      results.push({ client: c.id, kind, delivered })
    }
  }

  return NextResponse.json({ sent, clients: ids.length, results, brief })
}
