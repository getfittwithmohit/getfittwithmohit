import { NextRequest, NextResponse } from 'next/server'
import { AuthError, authErrorResponse, requireCoach } from '@/lib/supabase/serverAuth'
import { admin } from '@/lib/nutrition/ai'
import { addDaysIST, todayIST } from '@/lib/utils/istDate'

// Coach only: a client's meal ticks and saved PEAK Plate meals for the last
// 7 days (today included).
export async function GET(req: NextRequest) {
  try {
    await requireCoach()
    const clientId = req.nextUrl.searchParams.get('clientId') || ''
    if (!/^[0-9a-f-]{36}$/i.test(clientId)) return NextResponse.json({ error: 'Bad client' }, { status: 400 })
    const today = todayIST()
    const from = addDaysIST(today, -6)
    const { data, error } = await admin
      .from('meal_ticks')
      .select('tick_date, meal_id, meal_name, status, option_id, option_title, protein_g, kcal, plate_log_id')
      .eq('client_id', clientId)
      .gte('tick_date', from)
      .lte('tick_date', today)
    if (error) throw new Error(error.message)
    // PEAK Plate meals saved straight from Snap (not via an Eat tick)
    const { data: plates, error: plateError } = await admin
      .from('meal_logs')
      .select('id, meal_date, meal_type, title, protein_g, calories')
      .eq('client_id', clientId)
      .eq('logged', true)
      .gte('meal_date', from)
      .lte('meal_date', today)
      .order('logged_at', { ascending: true })
    if (plateError) throw new Error(plateError.message)
    const days = Array.from({ length: 7 }, (_, i) => addDaysIST(from, i))
      .map((date) => ({
        date,
        ticks: (data || []).filter((t) => t.tick_date === date),
        plates: (plates || []).filter((p) => p.meal_date === date),
      }))
    return NextResponse.json({ days })
  } catch (err) {
    if (err instanceof AuthError) return authErrorResponse(err)
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
