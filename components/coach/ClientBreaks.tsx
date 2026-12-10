'use client'

import { useState } from 'react'
import { addDaysIST, formatDayLabel, todayIST } from '@/lib/utils/istDate'
import { breakOn, type ClientBreak } from '@/lib/utils/programmeWeek'
import { subscriptionEndDate, weeksToCover, daysBetween } from '@/lib/utils/subscription'
import { deleteBreak, pauseClient, resumeClient, saveBreak } from '@/lib/supabase/queries/breaks'
import { copyPlan, getActivePlan } from '@/lib/supabase/queries/workouts'
import type { WorkoutPlan } from '@/lib/types/workouts'
import { confirmDialog, toast } from '@/lib/ui/feedback'

// Pause / Resume and the client's break history (client profile → Profile).
// Break weeks don't count as programme weeks: see lib/utils/programmeWeek.ts
// and supabase/client_breaks.sql.

interface Props {
  clientId: string
  status: string | null
  startDate: string | null
  programWeeks: number | null
  subscriptionEnd: string | null
  breaks: ClientBreak[]
  currentWeek: number
  onChanged: () => void
  onOpenWorkouts: () => void
}

type Mode = null | 'pause' | 'resume' | 'past' | { edit: ClientBreak }

const card = 'bg-white rounded-3xl shadow-[0_0_0_1px_rgba(15,23,42,0.05)] p-6 mb-4'
const input = 'w-full px-3.5 py-2.5 bg-[#F2F4F7] border border-transparent rounded-xl text-[15px] focus:outline-none focus:bg-white focus:border-[#00D4E8] focus:ring-4 focus:ring-[#00D4E8]/15 transition-colors'
const label = 'text-[13px] font-semibold text-[#475569] mb-1.5 block'
const primary = 'min-h-10 px-4 rounded-full bg-[#1a1f3a] text-[#00D4E8] text-sm font-semibold disabled:opacity-50'
const secondary = 'min-h-10 px-4 rounded-full border border-[#e2e8f0] text-[#0f172a] text-sm font-semibold disabled:opacity-50'

const length = (b: ClientBreak, today: string) => {
  const days = daysBetween(b.start_date, b.end_date || today) + 1
  return days >= 14 ? `${Math.round(days / 7)} weeks` : `${days} day${days === 1 ? '' : 's'}`
}

export function ClientBreaks(props: Props) {
  const { clientId, status, startDate, breaks, currentWeek, onChanged, onOpenWorkouts } = props
  const today = todayIST()
  const open = breaks.find((b) => !b.end_date) || null
  const paused = status === 'paused' || !!open
  const currentEnd = subscriptionEndDate(
    { start_date: startDate, program_duration_weeks: props.programWeeks, subscription_end_date: props.subscriptionEnd },
    breaks,
  )

  const [mode, setMode] = useState<Mode>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(today)
  const [backOn, setBackOn] = useState(today)
  const [newEnd, setNewEnd] = useState('')
  // After Resume: what to do with their workout plan
  const [planPrompt, setPlanPrompt] = useState<{ plan: WorkoutPlan; on: string } | null>(null)

  const start = (m: Mode) => {
    setError(null)
    setMode(m)
    if (m === 'pause') setFrom(today)
    if (m === 'past') { setFrom(''); setTo('') }
    if (m && typeof m === 'object') { setFrom(m.edit.start_date); setTo(m.edit.end_date || '') }
    if (m === 'resume') {
      setFrom(open?.start_date || '')
      setBackOn(today)
      // Suggest pushing a custom end date back by the length of the break.
      // Without one, the end date already moves back by itself.
      const breakStart = open?.start_date
      setNewEnd(breakStart && props.subscriptionEnd ? addDaysIST(props.subscriptionEnd.slice(0, 10), daysBetween(breakStart, today)) : '')
    }
  }

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const doPause = () => run(async () => {
    if (!from || from > today) throw new Error('Pick a start date of today or earlier.')
    const ok = await confirmDialog(
      `Pause from ${formatDayLabel(from)}? Their app will be locked until you resume them, and their week count, streak and review calls stop for the break.`,
      { confirmLabel: 'Pause' },
    )
    if (!ok) return
    await pauseClient(clientId, from)
    setMode(null)
    toast('Paused. Use Resume when they’re back.', 'success')
    onChanged()
  })

  const doResume = () => run(async () => {
    if (!from) throw new Error('When did the break start?')
    if (!backOn || backOn > today) throw new Error('Pick a resume date of today or earlier.')
    if (backOn <= from) throw new Error('The resume date has to be after the break started.')
    if (newEnd && newEnd <= backOn) throw new Error('The new end date has to be after they come back.')
    // Programme length that reaches the new end date, with this break left out
    const after = [...breaks.filter((b) => b.end_date), { start_date: from, end_date: addDaysIST(backOn, -1) }]
    const weeks = newEnd ? weeksToCover(startDate, newEnd, after) : null
    await resumeClient({ clientId, on: backOn, breakStart: from, endDate: newEnd || null, weeks })
    setMode(null)
    toast('Welcome back! Resumed.', 'success')
    const plan = await getActivePlan(clientId).catch(() => null)
    if (plan) setPlanPrompt({ plan, on: backOn })
    onChanged()
  })

  const doSavePast = (id?: string) => run(async () => {
    if (!from || !to) throw new Error('Pick both dates.')
    if (to < from) throw new Error('The break has to end on or after the day it starts.')
    if (to >= today) throw new Error('A past break has to end before today. For a break that’s still going, use Pause.')
    await saveBreak(clientId, { id, start_date: from, end_date: to })
    setMode(null)
    onChanged()
  })

  const doDelete = (b: ClientBreak) => run(async () => {
    if (!b.id) return
    const ok = await confirmDialog(
      b.end_date
        ? `Remove the break ${formatDayLabel(b.start_date)} – ${formatDayLabel(b.end_date)}? Those weeks will count as programme weeks again.`
        : 'Remove this break? The client stays paused — set them to Active (or use Resume) when they’re back.',
      { confirmLabel: 'Remove', destructive: true },
    )
    if (!ok) return
    await deleteBreak(b.id)
    onChanged()
  })

  const restartPlan = () => run(async () => {
    if (!planPrompt) return
    await copyPlan(planPrompt.plan.id, clientId, planPrompt.on, planPrompt.plan.name)
    setPlanPrompt(null)
    toast('Plan restarted from Day 1.', 'success')
  })

  const past = [...breaks].sort((a, b) => b.start_date.localeCompare(a.start_date))
  const onBreakToday = breakOn(breaks, today)

  return (
    <div className={card}>
      <div className="flex items-start justify-between gap-3 mb-1">
        <p className="text-xs font-bold text-[#475569] uppercase tracking-[0.12em]">Breaks</p>
        {!mode && !planPrompt && (
          <div className="flex gap-2 flex-wrap justify-end">
            {paused
              ? <button onClick={() => start('resume')} className={primary}>Resume</button>
              : <button onClick={() => start('pause')} className={secondary}>Pause</button>}
          </div>
        )}
      </div>
      <p className="text-xs text-[#94a3b8] mb-4">
        Break weeks don’t count: the week number, streaks and review calls carry on from where they stopped.
      </p>

      {paused && !mode && (
        <div className="rounded-2xl bg-[#fffbeb] border border-[#fde68a] px-4 py-3 mb-4 text-sm text-[#92400e]">
          ⏸️ {onBreakToday || open
            ? <>On a break since <b>{formatDayLabel((onBreakToday || open)!.start_date)}</b> · paused at Week {currentWeek}. Their app is locked.</>
            : <>Paused, but no break is recorded. Use Resume to record when it started.</>}
        </div>
      )}

      {planPrompt && (
        <div className="rounded-2xl bg-[#ecfeff] border border-[#a5f3fc] px-4 py-4 mb-4 flex flex-col gap-3">
          <p className="m-0 text-sm text-[#0f172a]">
            Their workout plan is <b>{planPrompt.plan.name}</b>. After a break, what should they do?
          </p>
          <div className="flex flex-wrap gap-2">
            <button onClick={restartPlan} disabled={busy} className={primary}>Restart it from Day 1</button>
            <button onClick={() => { setPlanPrompt(null); onOpenWorkouts() }} disabled={busy} className={secondary}>Choose a new template</button>
            <button onClick={() => setPlanPrompt(null)} disabled={busy} className="min-h-10 px-3 text-sm text-[#64748b] underline">Keep it as is</button>
          </div>
          <p className="m-0 text-xs text-[#64748b]">The app suggests weights from their last sessions, so you may want to lower the loads for the first week or two.</p>
        </div>
      )}

      {mode === 'pause' && (
        <div className="flex flex-col gap-3 mb-4">
          <div>
            <label className={label}>Break starts on</label>
            <input type="date" max={today} value={from} onChange={(e) => setFrom(e.target.value)} className={input} />
            <p className="text-xs text-[#94a3b8] mt-1">Can be a past date if they already stopped.</p>
          </div>
          <div className="flex gap-2">
            <button onClick={doPause} disabled={busy} className={primary}>{busy ? 'Pausing…' : 'Pause'}</button>
            <button onClick={() => setMode(null)} disabled={busy} className={secondary}>Cancel</button>
          </div>
        </div>
      )}

      {mode === 'resume' && (
        <div className="flex flex-col gap-3 mb-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={label}>Break started on</label>
              <input type="date" max={today} value={from} onChange={(e) => setFrom(e.target.value)} className={input} />
            </div>
            <div>
              <label className={label}>Back from</label>
              <input type="date" max={today} value={backOn} onChange={(e) => setBackOn(e.target.value)} className={input} />
            </div>
          </div>
          <div>
            <label className={label}>New subscription end date (renewal)</label>
            <input type="date" value={newEnd} onChange={(e) => setNewEnd(e.target.value)} className={input} />
            <p className="text-xs text-[#94a3b8] mt-1">
              {currentEnd ? `Currently ends ${formatDayLabel(currentEnd)}. ` : ''}Leave blank to keep the current end date.
            </p>
          </div>
          <div className="flex gap-2">
            <button onClick={doResume} disabled={busy} className={primary}>{busy ? 'Resuming…' : 'Resume'}</button>
            <button onClick={() => setMode(null)} disabled={busy} className={secondary}>Cancel</button>
          </div>
        </div>
      )}

      {(mode === 'past' || (mode && typeof mode === 'object')) && (
        <div className="flex flex-col gap-3 mb-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={label}>First day of the break</label>
              <input type="date" max={today} value={from} onChange={(e) => setFrom(e.target.value)} className={input} />
            </div>
            <div>
              <label className={label}>Last day of the break</label>
              <input type="date" max={addDaysIST(today, -1)} value={to} onChange={(e) => setTo(e.target.value)} className={input} />
            </div>
          </div>
          <p className="m-0 text-xs text-[#94a3b8]">
            Review calls and progress photos already logged after this break keep the week numbers they were saved with.
          </p>
          <div className="flex gap-2">
            <button onClick={() => doSavePast(typeof mode === 'object' && mode ? mode.edit.id : undefined)} disabled={busy} className={primary}>
              {busy ? 'Saving…' : 'Save break'}
            </button>
            <button onClick={() => setMode(null)} disabled={busy} className={secondary}>Cancel</button>
          </div>
        </div>
      )}

      {error && <p className="text-sm text-[#ef4444] bg-red-50 border border-red-200 rounded-xl px-4 py-3 mb-4">{error}</p>}

      {past.length > 0 && (
        <ul className="m-0 p-0 list-none flex flex-col divide-y divide-[#f1f5f9]">
          {past.map((b) => (
            <li key={b.id || b.start_date} className="flex items-center justify-between gap-3 py-2.5">
              <span className="text-sm text-[#0f172a]">
                {formatDayLabel(b.start_date)} – {b.end_date ? formatDayLabel(b.end_date) : 'now'}
                <span className="text-[#94a3b8]"> · {length(b, today)}</span>
              </span>
              <span className="flex gap-3 flex-shrink-0">
                {b.end_date && <button onClick={() => start({ edit: b })} disabled={busy} className="text-sm text-[#007A8A]">Edit</button>}
                <button onClick={() => doDelete(b)} disabled={busy} className="text-sm text-[#ef4444]">Remove</button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {!mode && !paused && (
        <button onClick={() => start('past')} className="mt-3 text-sm text-[#007A8A] font-semibold">
          + Add a past break
        </button>
      )}
    </div>
  )
}
