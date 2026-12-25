import type { SupabaseClient } from '@supabase/supabase-js'
import { addDaysIST } from '@/lib/utils/istDate'
import { computeNeeds, type ClientNeed } from '@/lib/coach/needsYou'
import type { ClientBreak } from '@/lib/utils/programmeWeek'

// Loads the rows "Who needs you today" scores and runs computeNeeds. Shared by
// /api/coach/needs-you and /api/coach/referrals (a client who needs you is
// never asked for a referral). Pass the breaks if the caller already has them.
export async function loadNeeds(admin: SupabaseClient, today: string, breaks: Map<string, ClientBreak[]>): Promise<ClientNeed[]> {
  const since = addDaysIST(today, -14)

  const [clients, daily, support, workouts, plans, weekly] = await Promise.all([
    admin.from('clients').select('id, full_name, phone, status, start_date, risk_status'),
    admin.from('daily_checkins').select('client_id, checkin_date, submitted_at, workout_status, sleep_hours, energy').gte('checkin_date', since),
    admin.from('daily_checkins').select('client_id, checkin_date, support_message').eq('support_needed', true).eq('support_resolved', false),
    admin.from('workout_logs').select('client_id, completed_at').eq('status', 'completed').gte('completed_at', new Date(Date.now() - 8 * 86400000).toISOString()),
    admin.from('workout_plans').select('client_id, sessions_per_week').eq('status', 'active').not('client_id', 'is', null),
    admin.from('weekly_checkins').select('client_id, week_number, weight_kg, submitted_at').order('submitted_at', { ascending: true }),
  ])
  for (const r of [clients, daily, support, workouts, plans, weekly]) {
    if (r.error) throw new Error(r.error.message)
  }

  // For the "no-gym workouts in a row" flag. entry_type comes from a later
  // migration, so a failure here only drops that one flag.
  const recentLogs = await admin
    .from('workout_logs')
    .select('client_id, entry_type, started_at')
    .eq('status', 'completed')
    .gte('started_at', new Date(Date.now() - 21 * 86400000).toISOString())
    .order('started_at', { ascending: false })
  if (recentLogs.error) console.warn('Needs you: could not load recent workouts:', recentLogs.error.message)

  // Before a client has ever checked in, "last check-in" means the whole
  // history — fetch the latest date for anyone with nothing in the window
  const inWindow = new Set((daily.data || []).map((d) => d.client_id))
  const quiet = (clients.data || []).filter((c) => !inWindow.has(c.id)).map((c) => c.id)
  const older = quiet.length
    ? await admin.from('daily_checkins').select('client_id, checkin_date, submitted_at, workout_status, sleep_hours, energy').in('client_id', quiet).order('checkin_date', { ascending: false }).limit(1000)
    : { data: [] }
  const latestOlder = new Map<string, NonNullable<typeof older.data>[number]>()
  for (const r of older.data || []) if (!latestOlder.has(r.client_id)) latestOlder.set(r.client_id, r)

  return computeNeeds({
    today,
    clients: clients.data || [],
    daily: [...(daily.data || []), ...latestOlder.values()],
    support: support.data || [],
    workoutDays: workouts.data || [],
    plans: plans.data || [],
    recentLogs: recentLogs.data || [],
    weekly: weekly.data || [],
    breaks,
  })
}
