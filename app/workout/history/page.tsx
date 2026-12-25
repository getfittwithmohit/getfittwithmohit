'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useAuthGuard } from '@/hooks/useAuthGuard'
import { useClient } from '@/hooks/useClient'
import { Card, Group, LargeTitle, Screen, T, ScreenSkeleton } from '@/components/ui/ios'
import { editFinishedSet, getExercises, getLogs, getSetsForLog } from '@/lib/supabase/queries/workouts'
import { formatKg, formatSeconds } from '@/lib/utils/workouts'
import { formatDayLabel, istDate } from '@/lib/utils/istDate'
import { friendlyError } from '@/lib/utils/network'
import { toast } from '@/lib/ui/feedback'
import type { Exercise, LogType, WorkoutLog, WorkoutSet } from '@/lib/types/workouts'

type Values = { weight: string; reps: string; minutes: string; seconds: string; distance: string }

const describe = (lt: LogType | undefined, s: WorkoutSet) => {
  if (lt === 'weight_reps' || (s.weight_kg !== null && s.reps !== null)) return `${formatKg(s.weight_kg || 0)} kg × ${s.reps}`
  if (lt === 'reps' || s.reps !== null) return `${s.reps} reps`
  if (lt === 'time') return formatSeconds(s.seconds || 0)
  return [s.seconds ? `${Math.round(s.seconds / 60)} min` : null, s.distance_km ? `${s.distance_km} km` : null].filter(Boolean).join(' · ')
}

// Workout history: every past session, and a way to fix a set that was
// logged wrong (weight, reps, time or distance).
export default function WorkoutHistoryPage() {
  const { checking } = useAuthGuard()
  const { client, loading: clientLoading } = useClient()
  const [logs, setLogs] = useState<WorkoutLog[] | null>(null)
  const [exercises, setExercises] = useState<Record<string, Exercise>>({})
  const [openId, setOpenId] = useState<string | null>(null)
  const [sets, setSets] = useState<Record<string, WorkoutSet[]>>({})
  const [editing, setEditing] = useState<{ set: WorkoutSet; values: Values } | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (clientLoading || !client) return
    let cancelled = false
    Promise.all([getLogs(client.id, 40), getExercises()])
      .then(([l, ex]) => {
        if (cancelled) return
        setLogs(l)
        setExercises(Object.fromEntries(ex.map((e) => [e.id, e])))
      })
      .catch((e) => { if (!cancelled) { setLogs([]); setError(friendlyError(e)) } })
    return () => { cancelled = true }
  }, [client, clientLoading])

  if (checking || clientLoading || logs === null) return <ScreenSkeleton title="Workout history" blocks={[72, 72, 72]} />

  const toggle = async (log: WorkoutLog) => {
    setEditing(null)
    if (openId === log.id) return setOpenId(null)
    setOpenId(log.id)
    if (sets[log.id]) return
    try {
      const s = await getSetsForLog(log.id)
      setSets((m) => ({ ...m, [log.id]: s }))
    } catch (e) {
      toast(friendlyError(e))
    }
  }

  const startEdit = (s: WorkoutSet) =>
    setEditing({
      set: s,
      values: {
        weight: s.weight_kg === null ? '' : String(s.weight_kg),
        reps: s.reps === null ? '' : String(s.reps),
        minutes: s.seconds === null ? '' : String(Math.round(s.seconds / 60)),
        seconds: s.seconds === null ? '' : String(s.seconds),
        distance: s.distance_km === null ? '' : String(s.distance_km),
      },
    })

  const save = async (log: WorkoutLog) => {
    if (!editing) return
    const lt = exercises[editing.set.exercise_id]?.log_type || 'weight_reps'
    const n = (v: string) => (v.trim() === '' ? null : Number(v))
    const v = editing.values
    const values = {
      weight_kg: lt === 'weight_reps' ? n(v.weight) ?? 0 : null,
      reps: lt === 'weight_reps' || lt === 'reps' ? n(v.reps) : null,
      seconds: lt === 'time' ? n(v.seconds) : lt === 'time_distance' ? (n(v.minutes) ?? 0) * 60 || null : null,
      distance_km: lt === 'time_distance' ? n(v.distance) : null,
    }
    const bad = Object.values(values).some((x) => x !== null && (Number.isNaN(x) || x < 0))
    if (bad) return toast('Use numbers only')
    if ((lt === 'weight_reps' || lt === 'reps') && !values.reps) return toast('How many reps did you do?')
    if (lt === 'time' && !values.seconds) return toast('How many seconds?')
    if (lt === 'time_distance' && !values.seconds && !values.distance_km) return toast('Add your time or distance')

    setSaving(true)
    try {
      const { set, totalVolumeKg } = await editFinishedSet(log, editing.set, lt, values)
      setSets((m) => ({ ...m, [log.id]: (m[log.id] || []).map((s) => (s.id === set.id ? set : s)) }))
      setLogs((ls) => (ls || []).map((l) => (l.id === log.id ? { ...l, total_volume_kg: totalVolumeKg } : l)))
      setEditing(null)
      toast(set.is_pr ? 'Saved — and that’s a personal best!' : 'Set updated', 'success')
    } catch (e) {
      toast(friendlyError(e))
    } finally {
      setSaving(false)
    }
  }

  const field = (key: keyof Values, label: string, step = '1') =>
    editing && (
      <label className="flex-1 flex flex-col gap-1 text-xs font-semibold" style={{ color: T.ter }}>
        {label}
        <input
          type="number"
          inputMode="decimal"
          min={0}
          step={step}
          value={editing.values[key]}
          onChange={(e) => setEditing({ ...editing, values: { ...editing.values, [key]: e.target.value } })}
          className="h-11 rounded-xl border px-3 text-[17px] font-semibold text-center"
          style={{ borderColor: T.line, color: T.ink }}
        />
      </label>
    )

  return (
    <Screen>
      <Link href="/train" className="self-start text-[17px] min-h-11 flex items-center -ml-1" style={{ color: T.teal }}>‹ Train</Link>
      <LargeTitle title="Workout history" />
      {error && <p className="text-sm text-red-600 px-1">{error}</p>}
      {logs.length === 0 && !error && (
        <Card><p className="m-0 text-[15px]" style={{ color: T.sec }}>No workouts yet. Your sessions will show up here.</p></Card>
      )}

      <Group>
        {logs.map((log, i) => {
          const marked = log.status === 'completed' && !log.completed_at
          const unfinished = log.status === 'in_progress'
          const own = !log.plan_id && !log.session_id
          const date = formatDayLabel(istDate(new Date(log.completed_at || log.started_at)))
          const open = openId === log.id
          const logSets = sets[log.id] || []
          const byExercise = logSets.reduce<Record<string, WorkoutSet[]>>((m, s) => {
            ;(m[s.exercise_id] ||= []).push(s)
            return m
          }, {})
          return (
            <div key={log.id} style={{ borderBottom: i === logs.length - 1 ? 'none' : `1px solid ${T.line}` }}>
              <button onClick={() => toggle(log)} className="w-full flex items-center gap-3 px-4 py-3 text-left min-h-16" aria-expanded={open}>
                <span className="flex-1 min-w-0">
                  <span className="block text-base font-semibold truncate">{log.session_name}</span>
                  <span className="block text-sm" style={{ color: T.ter }}>
                    {[
                      date,
                      log.entry_type === 'backup' ? 'no-gym backup' : null,
                      marked ? 'marked done' : unfinished ? 'not finished' : null,
                      log.duration_seconds ? formatSeconds(log.duration_seconds) : null,
                      log.total_volume_kg ? `${Math.round(log.total_volume_kg).toLocaleString('en-IN')} kg` : null,
                    ].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <span className="text-sm" style={{ color: '#94a3b8' }}>{open ? '▲' : '▼'}</span>
              </button>

              {open && (
                <div className="px-4 pb-4 flex flex-col gap-3">
                  {marked && <p className="m-0 text-sm" style={{ color: T.ter }}>Marked done without logging sets.</p>}
                  {unfinished && (
                    <Link
                      href={own ? '/workout?own=1' : `/workout?session=${log.session_id}`}
                      className="self-start text-sm font-semibold px-4 min-h-10 rounded-full flex items-center"
                      style={{ background: T.cyan, color: T.navy }}
                    >
                      Continue this workout
                    </Link>
                  )}
                  {!marked && logSets.length === 0 && <p className="m-0 text-sm" style={{ color: T.ter }}>No sets logged.</p>}

                  {Object.entries(byExercise).map(([exerciseId, exSets]) => {
                    const ex = exercises[exerciseId]
                    return (
                      <div key={exerciseId} className="flex flex-col gap-1.5">
                        <p className="m-0 text-sm font-bold">{ex?.name || 'Exercise'}</p>
                        {[...exSets].sort((a, b) => a.set_number - b.set_number).map((s) =>
                          editing?.set.id === s.id ? (
                            <div key={s.id} className="rounded-xl p-3 flex flex-col gap-2.5" style={{ background: '#F0FDFF', border: `1px solid ${T.cyan}` }}>
                              <p className="m-0 text-sm font-semibold">Fix set {s.set_number}</p>
                              <div className="flex gap-2">
                                {ex?.log_type === 'weight_reps' && <>{field('weight', 'Weight (kg)', '0.5')}{field('reps', 'Reps')}</>}
                                {ex?.log_type === 'reps' && field('reps', 'Reps')}
                                {ex?.log_type === 'time' && field('seconds', 'Seconds')}
                                {ex?.log_type === 'time_distance' && <>{field('minutes', 'Minutes')}{field('distance', 'Distance (km)', '0.1')}</>}
                              </div>
                              <div className="flex gap-2">
                                <button onClick={() => save(log)} disabled={saving} className="flex-1 min-h-11 rounded-full text-[15px] font-bold disabled:opacity-50" style={{ background: T.cyan, color: T.navy }}>
                                  {saving ? 'Saving…' : 'Save'}
                                </button>
                                <button onClick={() => setEditing(null)} className="min-h-11 px-4 rounded-full text-[15px]" style={{ border: `1px solid ${T.line}`, color: T.sec }}>Cancel</button>
                              </div>
                            </div>
                          ) : (
                            <button
                              key={s.id}
                              onClick={() => startEdit(s)}
                              disabled={unfinished}
                              className="flex items-center justify-between gap-3 rounded-xl px-3 min-h-11 text-left"
                              style={{ background: s.is_pr ? '#FEF3C7' : '#F7F9FB' }}
                              aria-label={`Set ${s.set_number}: ${describe(ex?.log_type, s)}. Tap to fix`}
                            >
                              <span className="text-sm" style={{ color: T.sec }}>Set {s.set_number}{s.is_pr ? ' · PB' : ''}</span>
                              <span className="flex items-center gap-2">
                                <span className="text-[15px] font-semibold tabular-nums">{describe(ex?.log_type, s)}</span>
                                {!unfinished && <span className="text-xs font-semibold" style={{ color: T.teal }}>Edit</span>}
                              </span>
                            </button>
                          )
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
      </Group>
    </Screen>
  )
}
