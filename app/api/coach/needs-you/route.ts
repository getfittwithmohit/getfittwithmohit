import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { AuthError, authErrorResponse, requireCoach } from '@/lib/supabase/serverAuth'
import { todayIST } from '@/lib/utils/istDate'
import { loadNeeds } from '@/lib/coach/loadNeeds'
import { fetchBreaks } from '@/lib/breaks/fetch'

// Coach dashboard: risk score, reasons and a WhatsApp draft for every active
// client, worked out live from the last week (lib/coach/needsYou.ts), plus
// who he has already messaged today (coach_messaged, synced across devices).
const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } }
)

// Before supabase/coach_messaged.sql is run the dashboard falls back to
// remembering "messaged" on the device, as it did before
const notSetUp = (msg: string) => /coach_messaged|schema cache|does not exist/i.test(msg)

export async function GET() {
  try {
    await requireCoach()
    const today = todayIST()
    const [needs, sent] = await Promise.all([
      loadNeeds(admin, today, await fetchBreaks(admin)),
      admin.from('coach_messaged').select('client_id').eq('day', today),
    ])
    if (sent.error && !notSetUp(sent.error.message)) throw new Error(sent.error.message)
    return NextResponse.json({
      today,
      needs,
      synced: !sent.error,
      messaged: (sent.data || []).map((r) => r.client_id),
    })
  } catch (err) {
    if (err instanceof AuthError) return authErrorResponse(err)
    console.error('Needs-you failed', err)
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}

// Mark (or unmark) a client as messaged today
export async function POST(req: Request) {
  try {
    await requireCoach()
    const { clientId, undo } = (await req.json()) as { clientId?: string; undo?: boolean }
    if (!clientId) return NextResponse.json({ error: 'Missing client' }, { status: 400 })
    const day = todayIST()
    const { error } = undo
      ? await admin.from('coach_messaged').delete().eq('client_id', clientId).eq('day', day)
      : await admin.from('coach_messaged').upsert({ client_id: clientId, day, messaged_at: new Date().toISOString() }, { onConflict: 'client_id,day' })
    if (error) throw new Error(error.message)
    return NextResponse.json({ ok: true })
  } catch (err) {
    if (err instanceof AuthError) return authErrorResponse(err)
    console.error('Mark messaged failed', err)
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
