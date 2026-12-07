'use client'

import { useEffect, useMemo, useState } from 'react'
import { go } from '@/lib/ui/navigate'
import { createLibrarySession, getLibrarySessions } from '@/lib/supabase/queries/workouts'
import { FORMATS, HIIT_FORMATS, describeFormat, isHiit, sessionMinutes, type HiitFormat } from '@/lib/workouts/hiit'
import type { WorkoutPlan } from '@/lib/types/workouts'

type Filter = 'all' | 'sets' | HiitFormat

// Coach: reusable single sessions (HIIT or normal). Build once, then add a
// copy to any plan from the plan builder.
export function SessionLibrary() {
  const [items, setItems] = useState<WorkoutPlan[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [format, setFormat] = useState<'sets' | HiitFormat>('intervals')
  const [creating, setCreating] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')

  useEffect(() => {
    let cancelled = false
    getLibrarySessions()
      .then((d) => { if (!cancelled) setItems(d) })
      .catch((err: Error) => { if (!cancelled) setError(err.message) })
    return () => { cancelled = true }
  }, [])

  const shown = useMemo(() => (items || []).filter((p) => {
    if (filter === 'all') return true
    return (p.plan_sessions[0]?.format || 'sets') === filter
  }), [items, filter])

  const create = async () => {
    if (!name.trim()) return setError('Name the session first, e.g. "Fat Burn Tabata – Home".')
    setCreating(true)
    setError(null)
    try {
      const id = await createLibrarySession(name, format === 'sets' ? {} : { format, ...FORMATS[format].defaults })
      go(`/coach/dashboard/workouts/plans/${id}`)
    } catch (err) {
      setError((err as Error).message)
      setCreating(false)
    }
  }

  const formats: Filter[] = ['all', ...HIIT_FORMATS, 'sets']
  const filterLabel = (f: Filter) => (f === 'all' ? 'All' : f === 'sets' ? 'Sets & reps' : FORMATS[f].label)

  return (
    <div className="flex flex-col gap-4">
      {error && <p className="text-sm text-[#ef4444] bg-red-50 border border-red-200 rounded-xl px-4 py-3">{error}</p>}

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#0f172a]">Session library</h2>
          <p className="text-xs text-[#94a3b8]">Single sessions you reuse: HIIT finishers, conditioning days, travel workouts. Add one to any plan with “+ From session library”.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="New session name"
            aria-label="New session name"
            className="h-10 px-3 text-sm border border-[#e2e8f0] rounded-lg bg-white focus:outline-none focus:border-[#00D4E8]"
          />
          <select
            value={format}
            onChange={(e) => setFormat(e.target.value as typeof format)}
            aria-label="Session type"
            className="h-10 px-2 text-sm border border-[#e2e8f0] rounded-lg bg-white focus:outline-none focus:border-[#00D4E8]"
          >
            {HIIT_FORMATS.map((f) => <option key={f} value={f}>HIIT · {FORMATS[f].label}</option>)}
            <option value="sets">Sets &amp; reps</option>
          </select>
          <button
            onClick={create}
            disabled={creating}
            className="h-10 px-4 rounded-lg bg-[#1a1f3a] text-[#00D4E8] text-sm font-medium disabled:opacity-50"
          >
            {creating ? 'Creating…' : '+ New session'}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {formats.map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`h-8 px-3 rounded-full text-xs font-medium border ${filter === f ? 'bg-[#1a1f3a] border-[#1a1f3a] text-white' : 'bg-white border-[#e2e8f0] text-[#475569]'}`}
          >
            {filterLabel(f)}
          </button>
        ))}
      </div>

      <div className="bg-white rounded-3xl shadow-[0_0_0_1px_rgba(15,23,42,0.05)] overflow-hidden">
        {!items && !error && <p className="text-sm text-[#94a3b8] text-center py-8">Loading sessions…</p>}
        {items && !shown.length && (
          <p className="text-sm text-[#94a3b8] text-center py-8">
            {items.length ? 'No sessions of this type yet.' : 'No sessions yet. Create your first above, or run supabase/workout_hiit_seed.sql for the 10 starter HIIT sessions.'}
          </p>
        )}
        {shown.map((p) => {
          const s = p.plan_sessions[0]
          const hiit = isHiit(s)
          return (
            <a
              key={p.id}
              href={`/coach/dashboard/workouts/plans/${p.id}`}
              className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[#f1f5f9] hover:bg-[#f8fafc]"
            >
              <span className="min-w-0">
                <span className="flex items-center gap-2">
                  {s && hiit && <span className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-[#E6F7F9] text-[#007A8A]">{FORMATS[s.format].label}</span>}
                  <span className="text-sm font-medium text-[#0f172a] truncate">{p.name}</span>
                </span>
                <span className="block text-xs text-[#94a3b8] mt-0.5 truncate">
                  {s ? `${hiit ? describeFormat(s) : `${s.plan_exercises.length} exercises`} · ~${sessionMinutes(s)} min` : 'Empty'}
                </span>
              </span>
              <span className="text-xs text-[#2563eb]">Open →</span>
            </a>
          )
        })}
      </div>
    </div>
  )
}
