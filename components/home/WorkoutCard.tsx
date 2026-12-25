'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { getActivePlan, getBackupPlan, getLogs, markSessionDone, undoMarkedDone } from '@/lib/supabase/queries/workouts'
import { backupLogs, nextBackupSession, todaysSession, type TodayState } from '@/lib/utils/workouts'
import { addDaysIST, istDate, todayIST } from '@/lib/utils/istDate'
import { confirmDialog, toast } from '@/lib/ui/feedback'
import { friendlyError } from '@/lib/utils/network'
import type { PlanSession, WorkoutLog, WorkoutPlan } from '@/lib/types/workouts'
import { sessionMinutes } from '@/lib/workouts/hiit'

const CYAN = '#00D4E8'
const WEEKDAYS = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

// Train-screen "Today's session" card. Hidden until the coach assigns a plan.
// Rolling plans show the session after the last one done; the client can
// also pick any other session, or mark this one done if they trained
// without logging it (so it doesn't keep coming back).
export function WorkoutCard({ clientId, onChange }: { clientId: string; onChange?: () => void }) {
  const [data, setData] = useState<{ plan: WorkoutPlan; backup: WorkoutPlan | null; logs: WorkoutLog[] } | null>(null)
  const [tick, setTick] = useState(0)
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    // A backup plan that fails to load only hides the "No gym today?" option
    Promise.all([getActivePlan(clientId), getLogs(clientId, 40), getBackupPlan(clientId).catch(() => null)])
      .then(([plan, logs, backup]) => { if (!cancelled && plan) setData({ plan, backup, logs }) })
      .catch(() => {}) // the card is optional; never break the screen over it
    return () => { cancelled = true }
  }, [clientId, tick])

  if (!data) return null
  const { plan, backup, logs } = data
  const today = todayIST()
  const logDate = (l: WorkoutLog) => istDate(new Date(l.completed_at || l.started_at))
  const state: TodayState = todaysSession(plan, logs, today, logDate)
  if (state.kind === 'no_sessions') return null

  const completed = logs.filter((l) => l.status === 'completed')
  const weekStart = addDaysIST(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7))
  const doneThisWeek = completed.filter((l) => (l.plan_id === plan.id || l.entry_type === 'backup') && logDate(l) >= weekStart).length
  const lastHighFive = completed.find((l) => l.coach_high_five)
  const missedLately = completed.length > 0 && logDate(completed[0]) <= addDaysIST(today, -4)

  // Did the backup workout today: today is done, and the gym plan waits
  const backupToday = state.kind === 'done_today' ? undefined : backupLogs(logs).find((l) => logDate(l) === today)
  const backupSession = state.kind === 'ready' && !backupToday ? nextBackupSession(backup, logs, today, logDate) : null

  const session = state.kind === 'ready' ? state.session : state.kind === 'done_today' ? state.session : state.next
  const exerciseCount = session?.plan_exercises.length || 0
  const minutes = session ? sessionMinutes(session) : 0

  // Today's "already did it" entry, if that's how today got done
  const markedToday = state.kind === 'done_today'
    ? completed.find((l) => l.plan_id === plan.id && !l.completed_at && logDate(l) === today && l.session_id === state.session.id)
    : undefined

  const refresh = () => { setTick((t) => t + 1); onChange?.() }

  const markDone = async (s: PlanSession) => {
    const ok = await confirmDialog(
      `Already did “${s.name}” without logging it? We’ll mark it done and move you to the next session. (No sets are saved, so no workout XP — tick “Workout done” in your daily check-in.)`,
      { confirmLabel: 'Mark done' }
    )
    if (!ok) return
    setBusy(true)
    try {
      await markSessionDone(clientId, plan.id, s)
      toast(`${s.name} marked done`, 'success')
      refresh()
    } catch (e) {
      toast(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }

  const undo = async (log: WorkoutLog) => {
    setBusy(true)
    try {
      await undoMarkedDone(log.id)
      refresh()
    } catch (e) {
      toast(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-3xl p-6 mb-3 flex flex-col gap-4 text-white" style={{ background: 'linear-gradient(160deg, #1a1f3a 0%, #121732 100%)', border: '1px solid rgba(0,212,232,0.25)' }}>
      <div className="flex justify-between items-center">
        <p className="text-[11px] tracking-[0.14em] uppercase text-[#94a3b8] font-semibold">
          {state.kind === 'done_today' || backupToday ? 'Done today' : state.kind === 'rest_day' ? 'Rest day' : missedLately ? 'Welcome back' : 'Today’s session'}
        </p>
        <p className="text-xs text-[#94a3b8]">{doneThisWeek}/{plan.sessions_per_week} this week</p>
      </div>

      {backupToday ? (
        <div className="flex flex-col gap-1">
          <h2 className="text-2xl font-bold">✓ {backupToday.session_name} done</h2>
          <p className="text-sm text-[#cbd5e1]">
            You still showed up. {plan.schedule_type === 'rolling' && session ? `Next gym day: ${session.label} · ${session.name}` : 'Recover well tonight.'}
          </p>
        </div>
      ) : state.kind === 'done_today' ? (
        <div className="flex flex-col gap-1">
          <h2 className="text-2xl font-bold">✓ {state.session.name} done</h2>
          <p className="text-sm text-[#cbd5e1]">{state.next ? `Next up: ${state.next.label} · ${state.next.name}` : 'Recover well tonight.'}</p>
          {markedToday && (
            <button onClick={() => undo(markedToday)} disabled={busy} className="self-start text-[13px] text-[#94a3b8] underline underline-offset-2 mt-1 min-h-8 disabled:opacity-50">
              Marked done by mistake? Undo
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          <h2 className="text-[30px] font-bold leading-tight">{session?.name}</h2>
          <p className="text-sm text-[#cbd5e1]">
            {state.kind === 'rest_day' ? 'Next session · ' : ''}~{minutes} min · {exerciseCount} exercise{exerciseCount === 1 ? '' : 's'}
          </p>
        </div>
      )}

      {state.kind === 'ready' && !backupToday && (
        <Link href={`/workout?session=${state.session.id}`} className="h-[58px] rounded-[18px] flex items-center justify-center gap-2.5 text-[17px] font-bold" style={{ background: CYAN, color: '#0a0f1a' }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="#0a0f1a" aria-hidden="true"><polygon points="7,4 20,12 7,20" /></svg>
          {missedLately ? 'Start your comeback' : 'Start workout'}
        </Link>
      )}
      {backupSession && (
        <Link
          href={`/workout?session=${backupSession.id}`}
          className="rounded-2xl px-4 py-3 flex items-center justify-between gap-3 bg-white/5 border border-white/15"
        >
          <span className="min-w-0">
            <span className="block text-[15px] font-semibold">No gym today? Do this instead</span>
            <span className="block text-[13px] text-[#94a3b8] truncate">
              {backupSession.name} · ~{sessionMinutes(backupSession)} min · same XP
            </span>
          </span>
          <span className="text-sm font-semibold flex-shrink-0" style={{ color: CYAN }}>Start ›</span>
        </Link>
      )}
      {state.kind === 'rest_day' && !backupToday && state.next && (
        <Link href={`/workout?session=${state.next.id}`} className="h-12 rounded-2xl flex items-center justify-center text-sm font-semibold" style={{ border: `1px solid ${CYAN}`, color: CYAN }}>
          Train anyway
        </Link>
      )}

      {state.kind === 'ready' && !backupToday && plan.schedule_type === 'rolling' && (
        <div className="grid grid-cols-2 gap-2">
          <button onClick={() => markDone(state.session)} disabled={busy} className="h-11 rounded-xl text-[13px] font-semibold border border-white/15 text-[#e2e8f0] disabled:opacity-50">
            Already did this one
          </button>
          <button onClick={() => setPicking((p) => !p)} className="h-11 rounded-xl text-[13px] font-semibold border border-white/15 text-[#e2e8f0]">
            {picking ? 'Close' : 'Do a different day'}
          </button>
        </div>
      )}
      {!(state.kind === 'ready' && !backupToday && plan.schedule_type === 'rolling') && (
        <button onClick={() => setPicking((p) => !p)} className="h-11 rounded-xl text-[13px] font-semibold border border-white/15 text-[#e2e8f0]">
          {picking ? 'Close' : 'Do a different session'}
        </button>
      )}

      {picking && (
        <div className="rounded-2xl bg-white/5 overflow-hidden">
          {plan.plan_sessions.map((s) => (
            <Link
              key={s.id}
              href={`/workout?session=${s.id}`}
              className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/5 last:border-0"
            >
              <span className="min-w-0">
                <span className="block text-[15px] font-semibold truncate">{s.label ? `${s.label} · ` : ''}{s.name}</span>
                <span className="block text-xs text-[#94a3b8]">
                  {[s.weekday ? WEEKDAYS[s.weekday] : null, `${s.plan_exercises.length} exercises`].filter(Boolean).join(' · ')}
                </span>
              </span>
              <span className="text-sm font-semibold flex-shrink-0" style={{ color: CYAN }}>Start ›</span>
            </Link>
          ))}
        </div>
      )}

      {session?.coach_note && state.kind !== 'done_today' && !backupToday && (
        <p className="text-sm text-[#e2e8f0] leading-snug"><span className="text-[#94a3b8]">Coach Mohit: </span>{session.coach_note}</p>
      )}
      <Link href="/workout/plan" className="text-sm font-semibold self-start" style={{ color: CYAN }}>
        View full plan →
      </Link>
      {lastHighFive && (
        <p className="text-sm text-[#e2e8f0]">🔥 Coach Mohit high-fived your {lastHighFive.session_name} session</p>
      )}
    </div>
  )
}
