import webpush from 'web-push'
import type { SupabaseClient } from '@supabase/supabase-js'
import { pushReady } from '@/lib/push/server'
import { notifyCoachWithResult } from '@/lib/email/send'
import { buildMorningBrief, briefEmail, briefPush } from '@/lib/coach/morningBrief'

const APP_URL = 'https://getfittwithmohit.vercel.app'

type Sub = { endpoint: string; p256dh: string; auth: string }

// Pushes to every phone/browser Mohit turned the brief on for. Dead ones
// (404/410) are removed.
async function pushToCoach(admin: SupabaseClient, payload: ReturnType<typeof briefPush>): Promise<number> {
  if (!pushReady()) return 0
  const { data: subs, error } = await admin.from('coach_push_subscriptions').select('endpoint, p256dh, auth')
  if (error) throw new Error(error.message)
  let delivered = 0
  for (const s of (subs || []) as Sub[]) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 60 * 60 * 6, urgency: 'normal' })
      delivered++
      await admin.from('coach_push_subscriptions').update({ last_sent_at: new Date().toISOString() }).eq('endpoint', s.endpoint)
    } catch (err) {
      const code = (err as { statusCode?: number }).statusCode
      if (code === 404 || code === 410) await admin.from('coach_push_subscriptions').delete().eq('endpoint', s.endpoint)
      else console.warn('Coach push failed', code, (err as Error).message)
    }
  }
  return delivered
}

// Builds the brief and sends it: push to Mohit's phones + email.
export async function sendMorningBrief(admin: SupabaseClient, today: string) {
  const brief = await buildMorningBrief(admin, today)
  const errors: string[] = []
  let pushed = 0
  try {
    pushed = await pushToCoach(admin, briefPush(brief))
  } catch (e) {
    errors.push(`Push: ${(e as Error).message}`)
  }
  const { subject, html } = briefEmail(brief, APP_URL)
  const mail = await notifyCoachWithResult(subject, html)
  if (!mail.ok) errors.push(`Email: ${mail.error}`)
  return { pushed, emailed: mail.ok, errors }
}

// Called by the every-15-minutes reminders job. Sends once per India day,
// in the hour from 7:00 IST.
export const BRIEF_TIME_MIN = 7 * 60

export async function maybeSendMorningBrief(admin: SupabaseClient, today: string, nowMin: number) {
  if (nowMin < BRIEF_TIME_MIN || nowMin >= BRIEF_TIME_MIN + 60) return null
  // Claim the day first: an overlapping run finds the row and skips
  const { data: claimed, error } = await admin
    .from('coach_brief_log')
    .upsert({ day: today }, { onConflict: 'day', ignoreDuplicates: true })
    .select('day')
  if (error || !claimed?.length) return error ? { error: error.message } : null
  try {
    const r = await sendMorningBrief(admin, today)
    await admin.from('coach_brief_log').update({ pushed: r.pushed, emailed: r.emailed, error: r.errors.join(' | ') || null }).eq('day', today)
    return r
  } catch (e) {
    await admin.from('coach_brief_log').update({ error: (e as Error).message }).eq('day', today)
    return { error: (e as Error).message }
  }
}
