import { NextRequest, NextResponse } from 'next/server'
import { admin, ownClientId } from '@/lib/push/server'

// Saves (POST) or removes (DELETE) this phone's push subscription for the
// signed-in client.
export async function POST(req: NextRequest) {
  const clientId = await ownClientId()
  if (!clientId) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
  const body = await req.json().catch(() => null)
  const sub = body?.subscription as { endpoint?: string; keys?: { p256dh?: string; auth?: string } } | undefined
  if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth || !/^https:\/\//.test(sub.endpoint)) {
    return NextResponse.json({ error: 'Invalid subscription' }, { status: 400 })
  }
  const { error } = await admin.from('push_subscriptions').upsert(
    {
      client_id: clientId,
      endpoint: sub.endpoint,
      p256dh: sub.keys.p256dh,
      auth: sub.keys.auth,
      user_agent: (req.headers.get('user-agent') || '').slice(0, 300),
    },
    { onConflict: 'endpoint' }
  )
  if (error) return NextResponse.json({ error: 'Could not turn on reminders. Please try again.' }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export async function DELETE(req: NextRequest) {
  const clientId = await ownClientId()
  if (!clientId) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
  const body = await req.json().catch(() => null)
  if (!body?.endpoint) return NextResponse.json({ error: 'Missing endpoint' }, { status: 400 })
  await admin.from('push_subscriptions').delete().eq('client_id', clientId).eq('endpoint', body.endpoint)
  return NextResponse.json({ ok: true })
}
