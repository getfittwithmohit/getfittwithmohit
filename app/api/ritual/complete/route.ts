import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { AuthError, requireOwnClientOrCoach, authErrorResponse } from '@/lib/supabase/serverAuth'
import { addDaysIST, todayIST } from '@/lib/utils/istDate'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } }
)

export async function POST(req: NextRequest) {
  try {
    const { clientId, steps, full } = await req.json()
    if (!clientId) {
      return NextResponse.json({ error: 'Missing clientId' }, { status: 400 })
    }
    await requireOwnClientOrCoach(clientId)

    // India calendar day — a ritual done at 1 AM belongs to that day, not the previous UTC day
    const today = todayIST()

    // Save today's ritual. full_ritual (whole talk + all 20 goals) earns
    // bonus XP; before supabase/phase4_full_ritual.sql adds the column, the
    // ritual is saved without it.
    const row = {
      client_id: clientId,
      date: today,
      strangest_secret_done: steps.includes(1),
      goal_card_done: steps.includes(2),
      affirmations_done: steps.includes(3),
      goals_done: steps.includes(4),
      codex_done: steps.includes(5),
      full_ritual: full === true,
      completed_at: new Date().toISOString(),
    }
    let { error: saveError } = await supabaseAdmin.from('daily_rituals').upsert(row, { onConflict: 'client_id,date' })
    if (saveError && /full_ritual/.test(saveError.message)) {
      const { full_ritual: _full, ...rest } = row
      void _full
      ;({ error: saveError } = await supabaseAdmin.from('daily_rituals').upsert(rest, { onConflict: 'client_id,date' }))
    }
    if (saveError) throw saveError

    // Calculate streak
    const yesterdayStr = addDaysIST(today, -1)

    const { data: yesterdayRitual } = await supabaseAdmin
      .from('daily_rituals')
      .select('completed_at')
      .eq('client_id', clientId)
      .eq('date', yesterdayStr)
      .maybeSingle()

    const { data: streak } = await supabaseAdmin
      .from('ritual_streaks')
      .select('*')
      .eq('client_id', clientId)
      .maybeSingle()

    const currentStreak = yesterdayRitual ? (streak?.current_streak || 0) + 1 : 1
    const longestStreak = Math.max(currentStreak, streak?.longest_streak || 0)
    const totalCompletions = (streak?.total_completions || 0) + 1

    await supabaseAdmin.from('ritual_streaks').upsert({
      client_id: clientId,
      current_streak: currentStreak,
      longest_streak: longestStreak,
      last_completed_date: today,
      total_completions: totalCompletions,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'client_id' })

    return NextResponse.json({ success: true, streak: currentStreak, longest: longestStreak })
  } catch (err: any) {
    if (err instanceof AuthError) return authErrorResponse(err)
    console.error('Ritual complete error:', err)
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}