import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { admin, ownClientId, DEFAULT_SETTINGS } from '@/lib/push/server'

// The signed-in client's reminder switches and times.
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM')
const schema = z.object({
  morning_on: z.boolean(),
  morning_time: time,
  evening_on: z.boolean(),
  evening_time: time,
  last_call_on: z.boolean(),
  weekly_on: z.boolean(),
})

export async function GET() {
  const clientId = await ownClientId()
  if (!clientId) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
  const [{ data }, { count }] = await Promise.all([
    admin.from('reminder_settings').select('*').eq('client_id', clientId).maybeSingle(),
    admin.from('push_subscriptions').select('id', { count: 'exact', head: true }).eq('client_id', clientId),
  ])
  const s = data
    ? { ...data, morning_time: String(data.morning_time).slice(0, 5), evening_time: String(data.evening_time).slice(0, 5) }
    : DEFAULT_SETTINGS
  return NextResponse.json({ settings: schema.parse({ ...DEFAULT_SETTINGS, ...s }), phones: count ?? 0 })
}

export async function PUT(req: NextRequest) {
  const clientId = await ownClientId()
  if (!clientId) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid settings' }, { status: 400 })
  const { error } = await admin
    .from('reminder_settings')
    .upsert({ client_id: clientId, ...parsed.data, updated_at: new Date().toISOString() }, { onConflict: 'client_id' })
  if (error) return NextResponse.json({ error: 'Could not save. Please try again.' }, { status: 500 })
  return NextResponse.json({ ok: true })
}
