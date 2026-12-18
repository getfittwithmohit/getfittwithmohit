'use client'

import { useEffect, useState } from 'react'
import type { PanelStatus } from '@/components/dashboard/TodayBox'
import { Icon } from '@/components/ui/Icon'
import { toast } from '@/lib/ui/feedback'
import {
  assignBooking,
  formatCallTime,
  getUnmatchedBookings,
  getUpcomingBookingsByClient,
  type CallBooking,
} from '@/lib/supabase/queries/callBookings'

type ClientLite = { id: string; full_name: string; status?: string | null }

// Dashboard panel: review calls booked through cal.com, who hasn't booked
// yet, and any booking whose email didn't match a client (link it here).
export function UpcomingCallsPanel({ clients, onStatus }: { clients: ClientLite[]; onStatus?: (s: PanelStatus) => void }) {
  const [booked, setBooked] = useState<Record<string, CallBooking> | null>(null)
  const [failed, setFailed] = useState(false)
  const [unmatched, setUnmatched] = useState<CallBooking[]>([])
  const [pick, setPick] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const [showUnbooked, setShowUnbooked] = useState(false)
  const [now, setNow] = useState(0)

  useEffect(() => {
    let cancelled = false
    Promise.all([getUpcomingBookingsByClient(), getUnmatchedBookings()]).then(([b, u]) => {
      if (cancelled) return
      if (!b) { setFailed(true); return }
      setBooked(b)
      setUnmatched(u)
      setNow(Date.now())
    })
    return () => { cancelled = true }
  }, [tick])

  // Tab count for the dashboard's Today box: upcoming calls + bookings to match
  const callCount = booked ? Object.keys(booked).length + unmatched.length : 0
  const callsShow = !failed && !!booked
  useEffect(() => { onStatus?.({ count: callCount, show: callsShow }) }, [callCount, callsShow, onStatus])

  if (failed || !booked) return null

  const name = new Map(clients.map((c) => [c.id, c.full_name]))
  const list = Object.values(booked).sort((a, b) => a.start_time.localeCompare(b.start_time))
  const active = clients.filter((c) => (c.status || 'active') === 'active')
  const notBooked = active.filter((c) => !booked[c.id]).sort((a, b) => a.full_name.localeCompare(b.full_name))

  const link = async (b: CallBooking) => {
    if (!pick[b.id]) return
    setBusy(b.id)
    try {
      await assignBooking(b.id, pick[b.id])
      setTick((n) => n + 1)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not link the booking')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="bg-white rounded-3xl px-4 md:px-5 py-4 flex flex-col gap-2" style={{ boxShadow: '0 0 0 1px rgba(15,23,42,0.04)' }}>
      <p className="text-[17px] font-bold text-[#0f172a] m-0 flex items-center gap-2">
        <Icon name="calendar" size={18} />Review calls booked
        <span className="text-[13px] font-medium text-[#64748b]">{list.length} of {active.length} active</span>
      </p>

      {list.length === 0 && unmatched.length === 0 && (
        <p className="text-sm text-[#64748b] m-0 px-1">No upcoming calls booked yet. Bookings from cal.com show up here automatically.</p>
      )}

      {list.map((b) => {
        const soon = now >= new Date(b.start_time).getTime() - 15 * 60 * 1000
        return (
          <div key={b.id} className="flex items-center justify-between gap-3 rounded-2xl bg-[#F7F9FB] px-4 py-3">
            <a href={`/coach/dashboard/client/${b.client_id}?tab=calls`} className="min-w-0">
              <span className="block text-sm font-medium text-[#0f172a] truncate">{name.get(b.client_id!) || b.attendee_name || 'Client'}</span>
              <span className="block text-xs text-[#64748b]">{formatCallTime(b.start_time)}</span>
            </a>
            {b.meeting_url && (
              <a
                href={b.meeting_url}
                target="_blank"
                rel="noopener noreferrer"
                className={`text-xs font-semibold px-3 py-1.5 rounded-full whitespace-nowrap ${soon ? 'bg-[#00D4E8] text-[#1a1f3a]' : 'bg-[#E6F7F9] text-[#007A8A]'}`}
              >
                Join
              </a>
            )}
          </div>
        )
      })}

      {unmatched.map((b) => (
        <div key={b.id} className="rounded-2xl border border-dashed border-[#cbd5e1] px-4 py-3 flex flex-col gap-2">
          <div className="min-w-0">
            <p className="text-sm font-medium text-[#0f172a] m-0 truncate">{b.attendee_name || 'Someone'} · {formatCallTime(b.start_time)}</p>
            <p className="text-xs text-[#94a3b8] m-0 truncate">Booked with an email that isn’t a client’s ({b.attendee_email || 'no email'})</p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={pick[b.id] || ''}
              onChange={(e) => setPick((p) => ({ ...p, [b.id]: e.target.value }))}
              className="flex-1 min-w-[160px] text-sm border border-[#e2e8f0] rounded-lg px-2 py-2 bg-white"
              aria-label="Which client booked this call"
            >
              <option value="">Which client?</option>
              {[...clients].sort((x, y) => x.full_name.localeCompare(y.full_name)).map((c) => (
                <option key={c.id} value={c.id}>{c.full_name}</option>
              ))}
            </select>
            <button
              onClick={() => link(b)}
              disabled={!pick[b.id] || busy === b.id}
              className="text-xs font-semibold px-3 py-2 rounded-lg bg-[#1a1f3a] text-[#00D4E8] disabled:opacity-40"
            >
              {busy === b.id ? 'Linking…' : 'Link'}
            </button>
          </div>
        </div>
      ))}

      {notBooked.length > 0 && (
        <button
          type="button"
          onClick={() => setShowUnbooked((s) => !s)}
          className="text-left text-[13px] text-[#64748b] px-1 pt-1"
        >
          {showUnbooked
            ? `Not booked yet: ${notBooked.map((c) => c.full_name.split(' ')[0]).join(', ')}`
            : `${notBooked.length} active client${notBooked.length === 1 ? '' : 's'} not booked yet — show`}
        </button>
      )}
    </div>
  )
}
