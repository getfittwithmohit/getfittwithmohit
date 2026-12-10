import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { AuthError, authErrorResponse, requireCoach } from '@/lib/supabase/serverAuth'
import { addDaysIST, todayIST } from '@/lib/utils/istDate'
import { computeNeeds } from '@/lib/coach/needsYou'
import { fetchBreaks } from '@/lib/breaks/fetch'

// Coach dashboard: risk score, reasons and a WhatsApp draft for every active
// client, worked out live from the last week (lib/coach/needsYou.ts).
const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } }
)

export async function GET() {
  try {
    await requireCoach()
    const today = todayIST()
    const since = addDaysIST(today, -14)

    const [clients, daily, support, workouts, plans, weekly, breaks] = await Promise.all([
      admin.from('clients').select('id, full_name, phone, status, start_date, risk_status'),
      admin.from('daily_checkins').select('client_id, checkin_date, submitted_at, workout_status, sleep_hours, energy').gte('checkin_date', since),
      admin.from('daily_checkins').select('client_id, checkin_date, support_message').eq('support_needed', true).eq('support_resolved', false),
      admin.from('workout_logs').select('client_id, completed_at').eq('status', 'completed').gte('completed_at', new Date(Date.now() - 8 * 86400000).toISOString()),
      admin.from('workout_plans').select('client_id, sessions_per_week').eq('status', 'active').not('client_id', 'is', null),
      admin.from('weekly_checkins').select('client_id, week_number, weight_kg, submitted_at').order('submitted_at', { ascending: true }),
      fetchBreaks(admin),
    ])
    for (const r of [clients, daily, support, workouts, plans, weekly]) {
      if (r.error) throw new Error(r.error.message)
    }

    // Before a client has ever checked in, "last check-in" means the whole
    // history — fetch the latest date for anyone with nothing in the window
    const inWindow = new Set((daily.data || []).map((d) => d.client_id))
    const quiet = (clients.data || []).filter((c) => !inWindow.has(c.id)).map((c) => c.id)
    const older = quiet.length
      ? await admin.from('daily_checkins').select('client_id, checkin_date, submitted_at, workout_status, sleep_hours, energy').in('client_id', quiet).order('checkin_date', { ascending: false }).limit(1000)
      : { data: [] }
    const latestOlder = new Map<string, NonNullable<typeof older.data>[number]>()
    for (const r of older.data || []) if (!latestOlder.has(r.client_id)) latestOlder.set(r.client_id, r)

    const needs = computeNeeds({
      today,
      clients: clients.data || [],
      daily: [...(daily.data || []), ...latestOlder.values()],
      support: support.data || [],
      workoutDays: workouts.data || [],
      plans: plans.data || [],
      weekly: weekly.data || [],
      breaks,
    })
    return NextResponse.json({ today, needs })
  } catch (err) {
    if (err instanceof AuthError) return authErrorResponse(err)
    console.error('Needs-you failed', err)
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
