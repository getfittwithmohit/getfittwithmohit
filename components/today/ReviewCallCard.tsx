'use client'

import { useEffect, useState } from 'react'
import { Card, SectionTitle, T } from '@/components/ui/ios'
import { Icon } from '@/components/ui/Icon'
import { bookingUrlFor } from '@/lib/calcom/links'
import { formatCallTime, getUpcomingBooking, type CallBooking } from '@/lib/supabase/queries/callBookings'

// Weekly review call: "Book" when nothing is booked, otherwise the booked
// time with Join (from 15 minutes before) and Reschedule.
export function ReviewCallCard({
  client,
  compact = false,
}: {
  client: { id: string; full_name?: string | null; email?: string | null }
  compact?: boolean
}) {
  const [booking, setBooking] = useState<CallBooking | null | undefined>(undefined)
  const [now, setNow] = useState(0)

  useEffect(() => {
    let cancelled = false
    const load = () => getUpcomingBooking(client.id).then((b) => {
      if (cancelled) return
      setBooking(b)
      setNow(Date.now())
    })
    load()
    // Coming back from cal.com in another tab: pick up the new booking
    const onFocus = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [client.id])

  if (booking === undefined) return null

  const open = (url: string) => window.open(url, '_blank', 'noopener')

  if (!booking) {
    return (
      <>
        {!compact && <SectionTitle>Weekly review call</SectionTitle>}
        <Card className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: '#E6F7F9', color: T.teal }}>
            <Icon name="calendar" size={20} />
          </span>
          <div className="flex-1 min-w-0">
            <p className="m-0 text-base font-semibold">Book your review call</p>
            <p className="m-0 text-sm" style={{ color: T.ter }}>1:1 with Coach Mohit · Sat &amp; Sun</p>
          </div>
          <button
            onClick={() => open(bookingUrlFor(client))}
            className="min-h-11 px-4 rounded-full text-[15px] font-bold flex-shrink-0"
            style={{ background: T.cyan, color: T.navy }}
          >
            Book
          </button>
        </Card>
      </>
    )
  }

  const start = new Date(booking.start_time).getTime()
  const canJoin = !!booking.meeting_url && now >= start - 15 * 60 * 1000

  return (
    <>
      {!compact && <SectionTitle>Weekly review call</SectionTitle>}
      <Card className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: '#DCFCE7', color: '#15803D' }}>
            <Icon name="check" size={20} strokeWidth={2.6} />
          </span>
          <div className="flex-1 min-w-0">
            <p className="m-0 text-xs font-bold uppercase tracking-[0.08em]" style={{ color: '#15803D' }}>Call booked</p>
            <p className="m-0 text-base font-semibold">{formatCallTime(booking.start_time)}</p>
          </div>
        </div>
        <div className="flex gap-2">
          {canJoin && (
            <button
              onClick={() => open(booking.meeting_url!)}
              className="flex-1 min-h-11 rounded-full text-[15px] font-bold"
              style={{ background: T.cyan, color: T.navy }}
            >
              Join call
            </button>
          )}
          <button
            onClick={() => open(`https://cal.com/reschedule/${booking.cal_uid}`)}
            className="flex-1 min-h-11 rounded-full text-[15px] font-semibold"
            style={{ background: '#fff', color: T.ink, border: `1px solid ${T.line}` }}
          >
            Reschedule
          </button>
        </div>
      </Card>
    </>
  )
}
