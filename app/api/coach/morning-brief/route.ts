import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { AuthError, authErrorResponse, requireCoach } from '@/lib/supabase/serverAuth'
import { todayIST } from '@/lib/utils/istDate'
import { buildMorningBrief } from '@/lib/coach/morningBrief'
import { sendMorningBrief } from '@/lib/coach/sendBrief'

// GET: the morning brief for the dashboard's "Yesterday" tab.
// POST: send it now (push + email), to test the 7 am brief.
const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } }
)

function fail(err: unknown) {
  if (err instanceof AuthError) return authErrorResponse(err)
  console.error('Morning brief failed', err)
  return NextResponse.json({ error: (err as Error).message }, { status: 500 })
}

export async function GET() {
  try {
    await requireCoach()
    return NextResponse.json(await buildMorningBrief(admin, todayIST()))
  } catch (err) {
    return fail(err)
  }
}

export async function POST() {
  try {
    await requireCoach()
    return NextResponse.json(await sendMorningBrief(admin, todayIST()))
  } catch (err) {
    return fail(err)
  }
}
