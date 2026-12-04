import { supabase } from '@/lib/supabase/client'

export interface CallBooking {
  id: string
  cal_uid: string
  client_id: string | null
  attendee_name: string | null
  attendee_email: string | null
  start_time: string
  end_time: string | null
  status: 'booked' | 'cancelled' | 'rescheduled'
  meeting_url: string | null
}

/**
 * The client's next booked review call (or one happening right now).
 * Returns null — never throws — so a missing table or a network blip just
 * shows the "Book" button instead of an error.
 */
export async function getUpcomingBooking(clientId: string): Promise<CallBooking | null> {
  const since = new Date(Date.now() - 90 * 60 * 1000).toISOString() // still show it during the call
  const { data, error } = await supabase
    .from('call_bookings')
    .select('*')
    .eq('client_id', clientId)
    .eq('status', 'booked')
    .gte('start_time', since)
    .order('start_time', { ascending: true })
    .limit(1)
    .maybeSingle()
  if (error) return null
  return (data as CallBooking) || null
}

/** Coach: every upcoming booked call, keyed by client id (earliest first). null = couldn't load (e.g. table not set up). */
export async function getUpcomingBookingsByClient(): Promise<Record<string, CallBooking> | null> {
  const since = new Date(Date.now() - 90 * 60 * 1000).toISOString()
  const { data, error } = await supabase
    .from('call_bookings')
    .select('*')
    .eq('status', 'booked')
    .gte('start_time', since)
    .order('start_time', { ascending: true })
  if (error) return null
  const out: Record<string, CallBooking> = {}
  for (const b of (data || []) as CallBooking[]) if (b.client_id && !out[b.client_id]) out[b.client_id] = b
  return out
}

/** Coach: bookings whose email didn't match a client, so they can be spotted. */
export async function getUnmatchedBookings(): Promise<CallBooking[]> {
  const since = new Date(Date.now() - 90 * 60 * 1000).toISOString()
  const { data, error } = await supabase
    .from('call_bookings')
    .select('*')
    .is('client_id', null)
    .eq('status', 'booked')
    .gte('start_time', since)
    .order('start_time', { ascending: true })
  if (error) return []
  return (data || []) as CallBooking[]
}

/** Coach: link an unmatched booking to the right client. */
export async function assignBooking(bookingId: string, clientId: string) {
  const { error } = await supabase.from('call_bookings').update({ client_id: clientId }).eq('id', bookingId)
  if (error) throw new Error(`Could not link the booking: ${error.message}`)
}

/** "Sat 6 Dec · 6:00 pm" in India time. */
export function formatCallTime(iso: string): string {
  const d = new Date(iso)
  const day = d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' })
  const time = d.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true })
  return `${day} · ${time}`
}
