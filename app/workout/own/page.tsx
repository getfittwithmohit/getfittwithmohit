'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { useAuthGuard } from '@/hooks/useAuthGuard'
import { useClient } from '@/hooks/useClient'
import { PageLoader } from '@/components/ui/PageLoader'
import { go } from '@/lib/ui/navigate'
import { addCustomExercise, getPickableExercises } from '@/lib/supabase/queries/workouts'
import { defaultSetsFor, loadOwnPicks, storeOwnPicks, type OwnPick } from '@/lib/workouts/ownWorkout'
import { friendlyError } from '@/lib/utils/network'
import { LOG_TYPE_LABEL, MUSCLE_GROUPS, type Exercise, type LogType } from '@/lib/types/workouts'

const CYAN = '#00D4E8'

// "Log my own workout": pick exercises from Coach Mohit's library (or type in
// one that isn't there), choose sets, then run it on the normal workout
// screen. Counts for XP like a plan session; doesn't move the plan on.
export default function OwnWorkoutPage() {
  const { checking } = useAuthGuard()
  const { client, loading: clientLoading } = useClient()

  const [library, setLibrary] = useState<Exercise[] | null>(null)
  const [picks, setPicks] = useState<OwnPick[]>([])
  const [query, setQuery] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [custom, setCustom] = useState<{ name: string; log_type: LogType; muscle_group: string }>({ name: '', log_type: 'weight_reps', muscle_group: 'Full body' })
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (clientLoading || !client) return
    let cancelled = false
    const id = client.id
    getPickableExercises(id)
      .then((ex) => {
        if (cancelled) return
        setPicks(loadOwnPicks(id))
        setLibrary(ex)
      })
      .catch((e) => {
        if (cancelled) return
        setPicks(loadOwnPicks(id))
        setLibrary([])
        setError(friendlyError(e))
      })
    return () => { cancelled = true }
  }, [client, clientLoading])

  const picked = useMemo(() => new Set(picks.map((p) => p.exercise.id)), [picks])
  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = (library || []).filter((e) => !picked.has(e.id))
    if (!q) return list.slice(0, 40)
    return list.filter((e) => e.name.toLowerCase().includes(q) || e.muscle_group.toLowerCase().includes(q)).slice(0, 40)
  }, [library, query, picked])

  if (checking || clientLoading || (client && library === null)) return <PageLoader />
  if (!client) return <PageLoader />

  const update = (next: OwnPick[]) => {
    setPicks(next)
    storeOwnPicks(client.id, next)
  }
  const add = (exercise: Exercise) => {
    update([...picks, { exercise, sets: defaultSetsFor(exercise) }])
    setQuery('')
  }
  const changeSets = (i: number, d: number) =>
    update(picks.map((p, j) => (j === i ? { ...p, sets: Math.max(1, Math.min(10, p.sets + d)) } : p)))
  const move = (i: number, d: number) => {
    const j = i + d
    if (j < 0 || j >= picks.length) return
    const next = [...picks]
    ;[next[i], next[j]] = [next[j], next[i]]
    update(next)
  }

  const saveCustom = async () => {
    setSaving(true)
    setError(null)
    try {
      const ex = await addCustomExercise({ clientId: client.id, ...custom })
      setLibrary((l) => (l && !l.some((e) => e.id === ex.id) ? [...l, ex] : l))
      if (!picked.has(ex.id)) add(ex)
      setAdding(false)
      setCustom({ name: '', log_type: 'weight_reps', muscle_group: 'Full body' })
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="min-h-[100dvh] bg-[#0a0f1a] text-white">
      <div className="max-w-[480px] mx-auto px-4 pt-5 pb-32 flex flex-col gap-4">
        <Link href="/train" className="text-white/60 text-[15px] inline-flex items-center gap-1 min-h-11 self-start">‹ Train</Link>
        <div>
          <h1 className="text-[28px] font-bold leading-tight">Your own workout</h1>
          <p className="text-sm text-[#94a3b8] mt-1">Pick your exercises, then log every set. Counts for XP like a plan session — your plan stays where it is.</p>
        </div>

        {picks.length > 0 && (
          <div className="rounded-[18px] bg-[#121626] overflow-hidden">
            {picks.map((p, i) => (
              <div key={p.exercise.id} className="flex items-center gap-2 px-3 py-3 border-b border-white/5 last:border-0">
                <div className="flex flex-col">
                  <button onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${p.exercise.name} up`} className="w-7 h-6 text-[#94a3b8] disabled:opacity-20">▲</button>
                  <button onClick={() => move(i, 1)} disabled={i === picks.length - 1} aria-label={`Move ${p.exercise.name} down`} className="w-7 h-6 text-[#94a3b8] disabled:opacity-20">▼</button>
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[15px] font-semibold truncate">{p.exercise.name}</p>
                  <p className="text-xs text-[#94a3b8]">{LOG_TYPE_LABEL[p.exercise.log_type]}{p.exercise.is_custom ? ' · added by you' : ''}</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button onClick={() => changeSets(i, -1)} aria-label="Fewer sets" className="w-8 h-8 rounded-lg bg-white/5">−</button>
                  <span className="text-sm w-12 text-center tabular-nums">{p.sets} set{p.sets === 1 ? '' : 's'}</span>
                  <button onClick={() => changeSets(i, 1)} aria-label="More sets" className="w-8 h-8 rounded-lg bg-white/5">+</button>
                </div>
                <button onClick={() => update(picks.filter((_, j) => j !== i))} aria-label={`Remove ${p.exercise.name}`} className="w-8 h-8 text-[#94a3b8]">✕</button>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-col gap-2">
          <p className="text-xs tracking-[0.12em] uppercase text-[#94a3b8] font-semibold">{picks.length ? 'Add another exercise' : 'Add exercises'}</p>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search — e.g. squat, chest, plank"
            className="h-12 rounded-xl bg-[#121626] border border-white/10 px-4 text-[16px] text-white placeholder:text-[#64748b]"
          />
          <div className="rounded-[18px] bg-[#121626] overflow-hidden max-h-[45vh] overflow-y-auto">
            {results.map((e) => (
              <button key={e.id} onClick={() => add(e)} className="w-full flex items-center justify-between gap-3 px-4 py-3 border-b border-white/5 last:border-0 text-left">
                <span className="min-w-0">
                  <span className="block text-[15px] truncate">{e.name}</span>
                  <span className="block text-xs text-[#94a3b8]">{e.muscle_group} · {LOG_TYPE_LABEL[e.log_type]}</span>
                </span>
                <span className="text-xl" style={{ color: CYAN }}>+</span>
              </button>
            ))}
            {results.length === 0 && <p className="px-4 py-4 text-sm text-[#94a3b8]">No match in the library.</p>}
          </div>
        </div>

        {!adding ? (
          <button
            onClick={() => { setAdding(true); setCustom((c) => ({ ...c, name: query.trim() })) }}
            className="h-12 rounded-xl text-sm font-semibold"
            style={{ border: `1px dashed ${CYAN}`, color: CYAN }}
          >
            Not in the list? Type your own exercise
          </button>
        ) : (
          <div className="rounded-[18px] bg-[#121626] p-4 flex flex-col gap-3" style={{ border: `1px solid ${CYAN}` }}>
            <p className="text-[15px] font-semibold">Your own exercise</p>
            <input
              value={custom.name}
              onChange={(e) => setCustom({ ...custom, name: e.target.value })}
              placeholder="Exercise name"
              maxLength={60}
              className="h-12 rounded-xl bg-[#0a0f1a] border border-white/10 px-4 text-[16px] text-white placeholder:text-[#64748b]"
            />
            <div className="grid grid-cols-2 gap-2">
              {(['weight_reps', 'reps', 'time', 'time_distance'] as LogType[]).map((lt) => (
                <button
                  key={lt}
                  onClick={() => setCustom({ ...custom, log_type: lt })}
                  className="h-11 rounded-xl text-[13px]"
                  style={custom.log_type === lt ? { border: `1px solid ${CYAN}`, background: 'rgba(0,212,232,0.12)', color: '#fff', fontWeight: 600 } : { border: '1px solid rgba(255,255,255,0.1)', color: '#cbd5e1' }}
                >
                  Log {LOG_TYPE_LABEL[lt]}
                </button>
              ))}
            </div>
            <select
              value={custom.muscle_group}
              onChange={(e) => setCustom({ ...custom, muscle_group: e.target.value })}
              className="h-11 rounded-xl bg-[#0a0f1a] border border-white/10 px-3 text-[15px] text-white"
              aria-label="Muscle group"
            >
              {MUSCLE_GROUPS.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
            <div className="flex gap-2">
              <button onClick={saveCustom} disabled={saving || custom.name.trim().length < 2} className="flex-1 h-11 rounded-xl text-sm font-bold disabled:opacity-40" style={{ background: CYAN, color: '#0a0f1a' }}>
                {saving ? 'Adding…' : 'Add to workout'}
              </button>
              <button onClick={() => setAdding(false)} className="h-11 px-4 rounded-xl text-sm text-[#cbd5e1] border border-white/10">Cancel</button>
            </div>
          </div>
        )}

        {error && <p className="text-sm text-red-300">{error}</p>}
      </div>

      <div className="fixed bottom-0 inset-x-0 bg-[#0a0f1a]/95 border-t border-white/10" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <div className="max-w-[480px] mx-auto px-4 py-3">
          <button
            onClick={() => go('/workout?own=1')}
            disabled={picks.length === 0}
            className="w-full h-[58px] rounded-[18px] text-[17px] font-bold disabled:opacity-40"
            style={{ background: CYAN, color: '#0a0f1a' }}
          >
            {picks.length ? `Start workout · ${picks.length} exercise${picks.length === 1 ? '' : 's'}` : 'Pick at least one exercise'}
          </button>
        </div>
      </div>
    </div>
  )
}
