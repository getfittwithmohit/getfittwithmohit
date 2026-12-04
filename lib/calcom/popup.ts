'use client'

import { getCalApi } from '@calcom/embed-react'
import { BOOKING_CAL_LINK, bookingUrlFor } from '@/lib/calcom/links'

// cal.com booking pop-up: the client books without leaving the app. If the
// cal.com script can't load (bad signal, blocked), fall back to opening the
// booking page in a new tab so booking never breaks.

type Client = { full_name?: string | null; email?: string | null } | null

export interface BookedCall {
  uid: string
  startTime: string
  endTime: string | null
  videoCallUrl: string | null
}

const NS = 'review-call'
const LOAD_TIMEOUT_MS = 6000

type CalFn = (action: string, ...args: unknown[]) => void

let ready: Promise<CalFn> | null = null
function loadCal(): Promise<CalFn> {
  if (!ready) {
    ready = Promise.race([
      getCalApi({ namespace: NS }).then((cal) => {
        const fn = cal as unknown as CalFn
        fn('ui', { hideEventTypeDetails: false, layout: 'month_view', theme: 'light' })
        return fn
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('cal.com did not load')), LOAD_TIMEOUT_MS)),
    ]).catch((e) => {
      ready = null // try again next time
      throw e
    })
  }
  return ready
}

/** Warm the cal.com script up early so the pop-up opens instantly. */
export function preloadBooking() {
  loadCal().catch(() => {})
}

let onBooked: ((b: BookedCall) => void) | null = null
let listening = false

function listen(cal: CalFn) {
  if (listening) return
  listening = true
  cal('on', {
    action: 'bookingSuccessfulV2',
    callback: (e: { detail?: { data?: Record<string, unknown> } }) => {
      const d = e?.detail?.data || {}
      if (!d.uid || !d.startTime) return
      onBooked?.({
        uid: String(d.uid),
        startTime: String(d.startTime),
        endTime: d.endTime ? String(d.endTime) : null,
        videoCallUrl: d.videoCallUrl ? String(d.videoCallUrl) : null,
      })
    },
  })
}

/**
 * Open the booking pop-up (or the reschedule flow for `rescheduleUid`).
 * `booked` is called as soon as the client confirms a time.
 */
export async function openBooking(client: Client, booked?: (b: BookedCall) => void, rescheduleUid?: string) {
  onBooked = booked || null
  try {
    const cal = await loadCal()
    listen(cal)
    cal('modal', {
      calLink: rescheduleUid ? `reschedule/${rescheduleUid}` : BOOKING_CAL_LINK,
      config: {
        ...(client?.full_name ? { name: client.full_name } : {}),
        ...(client?.email ? { email: client.email } : {}),
        overlayCalendar: 'true',
        layout: 'month_view',
      },
    })
  } catch {
    window.open(rescheduleUid ? `https://cal.com/reschedule/${rescheduleUid}` : bookingUrlFor(client), '_blank', 'noopener')
  }
}
