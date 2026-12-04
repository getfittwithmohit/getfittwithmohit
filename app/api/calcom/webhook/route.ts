import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { meetingUrl, verifyCalSignature, type CalWebhook } from '@/lib/calcom/bookings'

// cal.com webhook — BOOKING_CREATED / BOOKING_RESCHEDULED / BOOKING_CANCELLED.
// Matches the booking to a client by the email they booked with and keeps
// call_bookings up to date. The client sees it on Today; the coach on the
// dashboard and the client's profile.

const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } }
)

// Opening the URL in a browser: a quick setup check (never shows the value).
export async function GET() {
  const ok = !!process.env.CALCOM_WEBHOOK_SECRET
  return NextResponse.json({
    ok,
    message: ok
      ? 'cal.com webhook is ready. Bookings arrive here automatically.'
      : 'cal.com webhook is live but CALCOM_WEBHOOK_SECRET is missing in Vercel. Add it, then redeploy.',
    CALCOM_WEBHOOK_SECRET: ok ? 'set' : 'missing',
  })
}

async function clientIdFor(emails: string[]): Promise<string | null> {
  const wanted = emails.map((e) => e.toLowerCase().trim()).filter(Boolean)
  if (!wanted.length) return null
  const { data } = await db.from('clients').select('id, email').not('email', 'is', null)
  const hits = (data || []).filter((c) => wanted.includes(String(c.email).toLowerCase().trim()))
  return hits.length === 1 ? hits[0].id : null
}

export async function POST(req: NextRequest) {
  const secret = process.env.CALCOM_WEBHOOK_SECRET
  if (!secret) {
    console.error('cal.com webhook: CALCOM_WEBHOOK_SECRET is not set')
    return NextResponse.json({ error: 'Not configured' }, { status: 503 })
  }

  const raw = await req.text()
  if (!verifyCalSignature(raw, req.headers.get('x-cal-signature-256'), secret)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }

  let body: CalWebhook
  try {
    body = JSON.parse(raw)
  } catch {
    return NextResponse.json({ error: 'Bad JSON' }, { status: 400 })
  }

  const p = body.payload
  // cal.com's "Ping test" and any event we don't use
  if (!p?.uid || !['BOOKING_CREATED', 'BOOKING_RESCHEDULED', 'BOOKING_CANCELLED'].includes(body.triggerEvent)) {
    return NextResponse.json({ received: true, ignored: true })
  }

  try {
    const now = new Date().toISOString()

    if (body.triggerEvent === 'BOOKING_CANCELLED') {
      const { error } = await db.from('call_bookings').update({ status: 'cancelled', updated_at: now }).eq('cal_uid', p.uid)
      if (error) throw error
      return NextResponse.json({ received: true })
    }

    if (!p.startTime) return NextResponse.json({ error: 'Missing startTime' }, { status: 400 })

    const attendee = p.attendees?.[0]
    const emails = [...(p.attendees || []).map((a) => a.email || ''), p.responses?.email?.value || '']
    let clientId = await clientIdFor(emails)

    if (body.triggerEvent === 'BOOKING_RESCHEDULED' && p.rescheduleUid) {
      const { data: old } = await db
        .from('call_bookings')
        .update({ status: 'rescheduled', replaced_by: p.uid, updated_at: now })
        .eq('cal_uid', p.rescheduleUid)
        .select('client_id')
        .maybeSingle()
      // Keep a match the coach (or an earlier booking) already made
      clientId = clientId || old?.client_id || null
    }

    const { error } = await db.from('call_bookings').upsert(
      {
        cal_uid: p.uid,
        client_id: clientId,
        attendee_name: attendee?.name || null,
        attendee_email: attendee?.email?.toLowerCase() || null,
        start_time: p.startTime,
        end_time: p.endTime || null,
        status: 'booked',
        meeting_url: meetingUrl(p),
        updated_at: now,
      },
      { onConflict: 'cal_uid' }
    )
    if (error) throw error
    if (!clientId) console.warn('cal.com booking did not match a client', attendee?.email)

    return NextResponse.json({ received: true, matched: !!clientId })
  } catch (e) {
    console.error('cal.com webhook failed', p.uid, e)
    return NextResponse.json({ error: 'Could not save the booking' }, { status: 500 })
  }
}
