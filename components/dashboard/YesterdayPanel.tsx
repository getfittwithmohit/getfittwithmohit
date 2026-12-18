'use client'

import { useEffect, useState } from 'react'
import { Icon } from '@/components/ui/Icon'
import { go } from '@/lib/ui/navigate'
import { toast } from '@/lib/ui/feedback'
import { enablePush, pushStatus, type PushStatus } from '@/lib/push/client'
import type { PanelStatus } from '@/components/dashboard/TodayBox'
import type { Avg, MorningBrief } from '@/lib/coach/morningBrief'

// Dashboard "Yesterday" tab: the morning brief (lib/coach/morningBrief.ts).
// The same brief is pushed to Mohit's phone and emailed at 7 am.

const card = 'bg-white rounded-3xl p-4 md:p-5 flex flex-col gap-3'
const ring = { boxShadow: '0 0 0 1px rgba(15,23,42,0.04)' }
const first = (s: string) => s.trim().split(/\s+/)[0]

export function YesterdayPanel({ onStatus }: { onStatus?: (s: PanelStatus) => void }) {
  const [b, setB] = useState<MorningBrief | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/coach/morning-brief')
      .then(async (r) => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'Could not load yesterday’s check-ins')
        setB(j)
      })
      .catch((e: Error) => setError(e.message))
  }, [])

  // Always shown; no badge (Needs you stays the default tab)
  useEffect(() => { onStatus?.({ count: 0, show: !!b || !!error }) }, [b, error, onStatus])

  if (error) return <section className={card} style={ring}><p className="m-0 text-[15px] text-[#B91C1C]">{error}</p></section>
  if (!b) return null

  const pct = b.expected ? Math.round((b.checkedIn / b.expected) * 100) : 0
  const wa = (phone: string | null) => (phone ? () => window.open(`https://wa.me/${phone}`, '_blank', 'noopener') : undefined)

  return (
    <section className="flex flex-col gap-3" aria-label="Yesterday">
      {/* Check-ins */}
      <div className={card} style={ring}>
        <div className="flex items-center justify-between gap-3">
          <span className="text-[17px] font-bold">Check-ins · {b.yesterdayLabel}</span>
          <span className="text-sm font-semibold text-[#64748b]">{pct}%</span>
        </div>
        <div className="flex items-end gap-3">
          <span className="text-[34px] leading-none font-extrabold">{b.checkedIn}<span className="text-xl text-[#94a3b8]">/{b.expected}</span></span>
          <div className="flex-1 h-2.5 rounded-full bg-[#F1F5F9] overflow-hidden mb-1.5">
            <div className="h-full rounded-full" style={{ width: `${pct}%`, background: pct >= 80 ? '#16A34A' : pct >= 50 ? '#D97706' : '#DC2626' }} />
          </div>
        </div>
        {b.missed.length === 0 ? (
          <p className="m-0 text-[15px] font-semibold text-[#166534]">Everyone checked in 🎉</p>
        ) : (
          <div className="flex flex-col gap-1.5">
            <p className="m-0 text-xs font-bold uppercase tracking-wide text-[#64748b]">Missed · {b.missed.length}</p>
            <div className="flex flex-wrap gap-2">
              {b.missed.map((m) => (
                <button
                  key={m.clientId}
                  type="button"
                  onClick={wa(m.phone) || (() => go(`/coach/dashboard/client/${m.clientId}`))}
                  className="min-h-10 px-3 rounded-full text-[15px] font-semibold flex items-center gap-1.5 bg-[#F8FAFC]"
                  style={{ boxShadow: '0 0 0 1px rgba(15,23,42,0.08)' }}
                >
                  {m.phone && <Icon name="chat" size={15} />}
                  {first(m.name)}
                  {m.streakLost >= 3 && <span className="text-xs font-bold text-[#DC2626]">🔥{m.streakLost}</span>}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Support requests */}
      {b.support.length > 0 && (
        <div className={card} style={ring}>
          <span className="text-[17px] font-bold">🆘 Asked for support</span>
          {b.support.map((s) => (
            <div key={s.clientId} className="rounded-2xl bg-[#FEF2F2] p-3 flex flex-col md:flex-row md:items-center gap-2.5">
              <button type="button" onClick={() => go(`/coach/dashboard/client/${s.clientId}`)} className="flex-1 min-w-0 text-left">
                <span className="block text-base font-bold">{s.name}</span>
                <span className="block text-sm text-[#475569]">“{s.message}”</span>
              </button>
              {s.phone && (
                <button type="button" onClick={wa(s.phone)} className="min-h-11 px-4 rounded-xl text-[15px] font-semibold text-white bg-[#16A34A] flex items-center justify-center gap-1.5">
                  <Icon name="chat" size={17} />WhatsApp
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Team averages + workouts */}
      <div className={card} style={ring}>
        <span className="text-[17px] font-bold">Team averages</span>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          <Stat label="Energy" icon="⚡" a={b.averages.energy} />
          <Stat label="Sleep" icon="😴" a={b.averages.sleep} unit=" h" />
          <Stat label="Nutrition" icon="🥗" a={b.averages.nutrition} />
          <Stat label="Water" icon="💧" a={b.averages.water} unit=" L" />
        </div>
        <p className="m-0 text-[15px] text-[#334155]">
          🏋️ Workouts: <b>{b.workouts.done}</b> done
          {b.workouts.modified > 0 && <>, {b.workouts.modified} modified</>}
          {b.workouts.skipped > 0 && <>, {b.workouts.skipped} skipped</>}
        </p>
      </div>

      {/* Wins */}
      {(b.streaks.length > 0 || b.wins.length > 0) && (
        <div className={card} style={ring}>
          <span className="text-[17px] font-bold">Wins</span>
          <ul className="m-0 pl-0 list-none flex flex-col gap-1.5 text-[15px]">
            {b.streaks.map((s) => <li key={'s' + s.clientId}>🔥 <b>{first(s.name)}</b>: {s.days}-day streak</li>)}
            {b.wins.map((w) => <li key={'w' + w.clientId}>🏆 <b>{first(w.name)}</b>: {w.text}</li>)}
          </ul>
        </div>
      )}

      {/* Today */}
      <div className={card} style={ring}>
        <span className="text-[17px] font-bold">Today</span>
        <ul className="m-0 pl-0 list-none flex flex-col gap-1.5 text-[15px]">
          <li><b>{b.todayPlan.needYou}</b> client{b.todayPlan.needYou === 1 ? '' : 's'} need you</li>
          {b.todayPlan.calls.map((c, i) => <li key={'c' + i}>📞 {c.time}: {c.name}</li>)}
          {b.todayPlan.calls.length === 0 && <li className="text-[#64748b]">📞 No calls booked today</li>}
          {b.todayPlan.renewals.map((r) => (
            <li key={'r' + r.clientId}>🔁 {r.name}: {r.daysLeft > 0 ? `renews in ${r.daysLeft} day${r.daysLeft === 1 ? '' : 's'}` : r.daysLeft === 0 ? 'renews today' : 'renewal overdue'}</li>
          ))}
        </ul>
      </div>

      <BriefSettings />
    </section>
  )
}

function Stat({ label, icon, a, unit = '' }: { label: string; icon: string; a: Avg; unit?: string }) {
  const diff = a.value !== null && a.prev !== null ? Math.round((a.value - a.prev) * 10) / 10 : null
  return (
    <div className="rounded-2xl bg-[#F8FAFC] px-3 py-2.5">
      <div className="text-[13px] font-medium text-[#64748b]">{icon} {label}</div>
      <div className="flex items-baseline gap-1.5">
        <span className="text-[22px] font-extrabold">{a.value ?? '–'}{a.value !== null ? unit : ''}</span>
        {diff !== null && diff !== 0 && (
          <span className="text-xs font-bold" style={{ color: diff > 0 ? '#16A34A' : '#DC2626' }}>{diff > 0 ? '▲' : '▼'} {Math.abs(diff)}</span>
        )}
      </div>
      <div className="text-[11px] text-[#94a3b8]">vs 7 days before</div>
    </div>
  )
}

// Turn on the 7 am push on this phone, and send a test now
function BriefSettings() {
  const [status, setStatus] = useState<PushStatus | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { pushStatus().then(setStatus).catch(() => setStatus('unsupported')) }, [])

  const turnOn = async () => {
    setBusy(true)
    try {
      const s = await enablePush('/api/coach/push')
      setStatus(s)
      if (s === 'on') toast('Morning brief will arrive here at 7 am', 'success')
      else if (s === 'denied') toast('Notifications are blocked for this app in your phone settings')
    } catch (e) {
      toast((e as Error).message)
    }
    setBusy(false)
  }
  const test = async () => {
    setBusy(true)
    try {
      const r = await fetch('/api/coach/morning-brief', { method: 'POST' })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Could not send')
      const parts = [j.pushed ? `pushed to ${j.pushed} device${j.pushed === 1 ? '' : 's'}` : null, j.emailed ? 'emailed' : null].filter(Boolean)
      if (j.errors?.length) toast(j.errors.join(' · '))
      else toast(parts.length ? `Brief ${parts.join(' and ')}` : 'Nothing sent', parts.length ? 'success' : 'info')
    } catch (e) {
      toast((e as Error).message)
    }
    setBusy(false)
  }

  const label =
    status === 'on' ? '🔔 7 am brief is on for this device'
      : status === 'needs-install' ? 'Add the app to your Home Screen to get the 7 am brief here'
      : status === 'denied' ? 'Notifications are blocked for this app in settings'
      : status === 'unsupported' ? 'This browser can’t show notifications. The brief still comes by email.'
      : 'Get this brief on this device at 7 am'

  return (
    <div className="rounded-3xl bg-[#E6F6F8] p-4 flex flex-col md:flex-row md:items-center gap-3">
      <p className="m-0 flex-1 text-[15px] font-semibold text-[#035E6A]">{label}<span className="block text-sm font-normal text-[#0E7490]">It’s also emailed to you every morning.</span></p>
      <div className="flex gap-2">
        {status === 'off' && (
          <button type="button" disabled={busy} onClick={turnOn} className="flex-1 md:flex-none min-h-11 px-4 rounded-xl text-[15px] font-semibold text-white bg-[#007A8A] disabled:opacity-60">
            Turn on
          </button>
        )}
        <button type="button" disabled={busy} onClick={test} className="flex-1 md:flex-none min-h-11 px-4 rounded-xl text-[15px] font-semibold text-[#007A8A] bg-white disabled:opacity-60">
          Send me a test
        </button>
      </div>
    </div>
  )
}
