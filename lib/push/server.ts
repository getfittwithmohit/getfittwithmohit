import webpush from 'web-push'
import { createClient } from '@supabase/supabase-js'
import { createClient as createServerClient } from '@/lib/supabase/server'

// Server side of phone reminders: sending a push, and finding the signed-in
// client. Needs NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and
// VAPID_SUBJECT (mailto:…) in Vercel; without them nothing is sent.

export const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } }
)

let configured: boolean | null = null
export function pushReady(): boolean {
  if (configured !== null) return configured
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  const priv = process.env.VAPID_PRIVATE_KEY
  if (!pub || !priv) return (configured = false)
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:getfittwithmohit@gmail.com', pub, priv)
  return (configured = true)
}

export type PushPayload = { title: string; body: string; url?: string; tag?: string }

type Sub = { id: string; endpoint: string; p256dh: string; auth: string }

// Sends to every phone the client turned reminders on for. Phones that have
// unsubscribed (410/404) are removed. Returns how many got it.
export async function sendToClient(clientId: string, payload: PushPayload): Promise<number> {
  if (!pushReady()) return 0
  const { data: subs } = await admin.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('client_id', clientId)
  let delivered = 0
  for (const s of (subs || []) as Sub[]) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(payload),
        { TTL: 60 * 60 * 3, urgency: 'normal' }
      )
      delivered++
      await admin.from('push_subscriptions').update({ last_sent_at: new Date().toISOString() }).eq('id', s.id)
    } catch (err) {
      const code = (err as { statusCode?: number }).statusCode
      if (code === 404 || code === 410) await admin.from('push_subscriptions').delete().eq('id', s.id)
      else console.warn('Push failed', code, (err as Error).message)
    }
  }
  return delivered
}

// The signed-in client's id, or null.
export async function ownClientId(): Promise<string | null> {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data } = await admin.from('clients').select('id').eq('auth_user_id', user.id).maybeSingle()
  return data?.id ?? null
}

export const DEFAULT_SETTINGS = {
  morning_on: true,
  morning_time: '06:30',
  evening_on: true,
  evening_time: '21:00',
  last_call_on: true,
  weekly_on: true,
}
export type ReminderSettings = typeof DEFAULT_SETTINGS
