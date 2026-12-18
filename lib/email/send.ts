import { Resend } from 'resend'

const resend = new Resend(process.env.RESEND_API_KEY)

// Resend's test sender (onboarding@resend.dev) only delivers to the Resend
// account's own address. To email clients, verify a domain in Resend and set
// RESEND_FROM_EMAIL, e.g. 'Coach Mohit <mohit@yourdomain.com>'.
const FROM_EMAIL = process.env.RESEND_FROM_EMAIL || 'GetFittWithMohit <onboarding@resend.dev>'
const COACH_EMAIL = process.env.COACH_EMAIL || 'getfittwithmohit@gmail.com'

export async function sendEmail({
  to,
  subject,
  html,
}: {
  to: string
  subject: string
  html: string
}) {
  try {
    const { data, error } = await resend.emails.send({
      from: FROM_EMAIL,
      to,
      subject,
      html,
    })

    if (error) {
      console.error('Email send error:', error)
      return false
    }

    return true
  } catch (err) {
    console.error('Email error:', err)
    return false
  }
}

export async function notifyCoach(subject: string, html: string) {
  return sendEmail({ to: COACH_EMAIL, subject, html })
}

// Like sendEmail, but returns Resend's error message so the caller can show
// exactly why a send failed instead of failing silently.
export async function sendEmailWithResult({
  to,
  subject,
  html,
  replyTo,
}: {
  to: string
  subject: string
  html: string
  replyTo?: string
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!process.env.RESEND_API_KEY) return { ok: false, error: 'RESEND_API_KEY is not set' }
  try {
    const { error } = await resend.emails.send({
      from: FROM_EMAIL,
      to,
      subject,
      html,
      replyTo: replyTo || COACH_EMAIL,
    })
    if (error) return { ok: false, error: error.message || 'Email could not be sent' }
    return { ok: true }
  } catch (err) {
    return { ok: false, error: (err as Error)?.message || 'Email could not be sent' }
  }
}

// Email to Coach Mohit, returning why it failed if it did
export async function notifyCoachWithResult(subject: string, html: string) {
  return sendEmailWithResult({ to: COACH_EMAIL, subject, html })
}
