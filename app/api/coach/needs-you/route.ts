import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { AuthError, authErrorResponse, requireCoach } from '@/lib/supabase/serverAuth'
import { todayIST } from '@/lib/utils/istDate'
import { loadNeeds } from '@/lib/coach/loadNeeds'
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
    const needs = await loadNeeds(admin, today, await fetchBreaks(admin))
    return NextResponse.json({ today, needs })
  } catch (err) {
    if (err instanceof AuthError) return authErrorResponse(err)
    console.error('Needs-you failed', err)
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
