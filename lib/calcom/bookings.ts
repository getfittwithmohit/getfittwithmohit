import { createHmac, timingSafeEqual } from 'crypto'

// cal.com — review call bookings (server only: webhook verification).
// Docs: https://cal.com/docs/developing/guides/automation/webhooks

/** x-cal-signature-256 = HMAC-SHA256 of the raw body with the webhook secret. */
export function verifyCalSignature(rawBody: string, signature: string | null, secret: string): boolean {
  if (!signature) return false
  const digest = createHmac('sha256', secret).update(rawBody).digest()
  const candidates = [digest.toString('hex'), digest.toString('base64')]
  const got = Buffer.from(signature.trim().replace(/^sha256=/, ''))
  return candidates.some((c) => {
    const want = Buffer.from(c)
    return want.length === got.length && timingSafeEqual(want, got)
  })
}

export interface CalWebhook {
  triggerEvent: string
  payload?: {
    uid?: string
    rescheduleUid?: string
    startTime?: string
    endTime?: string
    attendees?: { email?: string; name?: string }[]
    responses?: { email?: { value?: string } }
    metadata?: { videoCallUrl?: string }
    videoCallData?: { url?: string }
    location?: string
  }
}

export function meetingUrl(p: NonNullable<CalWebhook['payload']>): string | null {
  const url = p.metadata?.videoCallUrl || p.videoCallData?.url || (p.location?.startsWith('http') ? p.location : null)
  return url || null
}
