import { NextRequest, NextResponse } from 'next/server'
import { admin } from '@/lib/push/server'
import { AuthError, authErrorResponse, requireCoach } from '@/lib/supabase/serverAuth'

// Saves (POST) or removes (DELETE) one of Mohit's phones/browsers for the
// 7 am morning brief push.
const NOT_SET_UP = 'Run supabase/coach_morning_brief.sql in Supabase first.'

export async function POST(req: NextRequest) {
  try {
    await requireCoach()
    const body = await req.json().catch(() => null)
    const sub = body?.subscription as { endpoint?: string; keys?: { p256dh?: string; auth?: string } } | undefined
    if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth || !/^https:\/\//.test(sub.endpoint)) {
      return NextResponse.json({ error: 'Invalid subscription' }, { status: 400 })
    }
    const { error } = await admin.from('coach_push_subscriptions').upsert(
      { endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, user_agent: (req.headers.get('user-agent') || '').slice(0, 300) },
      { onConflict: 'endpoint' }
    )
    if (error) return NextResponse.json({ error: /coach_push|schema cache|does not exist/i.test(error.message) ? NOT_SET_UP : error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    if (err instanceof AuthError) return authErrorResponse(err)
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  try {
    await requireCoach()
    const body = await req.json().catch(() => null)
    if (!body?.endpoint) return NextResponse.json({ error: 'Missing endpoint' }, { status: 400 })
    await admin.from('coach_push_subscriptions').delete().eq('endpoint', body.endpoint)
    return NextResponse.json({ ok: true })
  } catch (err) {
    if (err instanceof AuthError) return authErrorResponse(err)
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
