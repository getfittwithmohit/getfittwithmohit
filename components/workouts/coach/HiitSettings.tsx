'use client'

import { FIELDS, FORMATS, HIIT_FORMATS, describeFormat, isHiit, sessionMinutes, type HiitFormat } from '@/lib/workouts/hiit'
import type { SessionChanges } from '@/lib/supabase/queries/workouts'
import type { PlanSession, WorkoutPlan } from '@/lib/types/workouts'

const cell = 'w-full px-2 py-1.5 text-sm border border-[#e2e8f0] rounded-md bg-white focus:outline-none focus:border-[#00D4E8]'
const label = 'text-xs font-medium text-[#64748b]'

const FIELD_LABEL = {
  rounds: 'Rounds',
  work_seconds: 'Work (s)',
  rest_seconds: 'Rest (s)',
  round_rest_seconds: 'Rest between rounds (s)',
  time_cap_seconds: 'Time cap (min)',
} as const

// Coach: the session type (normal sets or one of the five HIIT formats) and
// its timing. Changing the format fills in sensible defaults.
export function HiitSettings({ session, busy, onSave }: { session: PlanSession; busy: boolean; onSave: (c: SessionChanges) => void }) {
  const hiit = isHiit(session)
  const format = (session.format || 'sets') as 'sets' | HiitFormat

  const pick = (next: string) => {
    if (next === format) return
    if (next === 'sets') return onSave({ format: 'sets' })
    onSave({ format: next as HiitFormat, ...FORMATS[next as HiitFormat].defaults })
  }

  return (
    <div className={`p-4 border-b border-[#e2e8f0] flex flex-col gap-3 ${hiit ? 'bg-[#F0FBFC]' : ''}`}>
      <div className="flex flex-wrap gap-3 items-end">
        <label className="flex flex-col gap-1.5 min-w-[180px]">
          <span className={label}>Session type</span>
          <select className={cell} value={format} disabled={busy} onChange={(e) => pick(e.target.value)}>
            <option value="sets">Sets &amp; reps (normal)</option>
            {HIIT_FORMATS.map((f) => <option key={f} value={f}>HIIT · {FORMATS[f].label}</option>)}
          </select>
        </label>
        {hiit && FIELDS[session.format].map((k) => {
          const raw = session[k] ?? FORMATS[session.format].defaults[k]
          const shown = k === 'time_cap_seconds' && raw ? Math.round(raw / 60) : raw
          return (
            <label key={k} className="flex flex-col gap-1.5 w-28">
              <span className={label}>{session.format === 'emom' && k === 'work_seconds' ? 'Each interval (s)' : session.format === 'emom' && k === 'rounds' ? 'Times through' : session.format === 'tabata' && k === 'round_rest_seconds' ? 'Rest between exercises (s)' : FIELD_LABEL[k]}</span>
              <input
                type="number"
                min={k === 'rounds' || k === 'time_cap_seconds' ? 1 : k === 'work_seconds' ? 5 : 0}
                max={k === 'rounds' ? 50 : k === 'time_cap_seconds' ? 120 : 600}
                key={`${k}-${session.id}-${raw}`}
                defaultValue={shown ?? ''}
                className={cell}
                onBlur={(e) => {
                  if (e.target.value.trim() === '') return
                  const v = Number(e.target.value)
                  const value = k === 'time_cap_seconds' ? Math.round(v * 60) : Math.round(v)
                  if (value !== session[k]) onSave({ [k]: value })
                }}
              />
            </label>
          )
        })}
      </div>
      {hiit && (
        <p className="text-xs text-[#475569] leading-relaxed m-0">
          <span className="font-semibold text-[#0f172a]">{describeFormat(session)} · ~{sessionMinutes(session)} min.</span>{' '}
          {FORMATS[session.format].short} The client gets a guided timer with beeps and just taps Finish and how it felt.
          {session.format === 'circuit' ? ' Reps-based exercises wait for the client to tap Done; timed ones run on the clock.' : ''}
        </p>
      )}
    </div>
  )
}

// Coach: pick a Session Library entry to add to the plan being built.
export function LibraryPicker({ sessions, busy, onPick, onClose }: {
  sessions: WorkoutPlan[] | null
  busy: boolean
  onPick: (sessionId: string) => void
  onClose: () => void
}) {
  return (
    <div className="bg-white border border-[#00D4E8] rounded-2xl overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-[#e2e8f0]">
        <p className="text-sm font-semibold m-0">Add a session from your library</p>
        <button onClick={onClose} className="text-xs text-[#64748b] underline">Close</button>
      </div>
      {!sessions && <p className="text-sm text-[#94a3b8] px-4 py-6 text-center m-0">Loading…</p>}
      {sessions && !sessions.length && (
        <p className="text-sm text-[#94a3b8] px-4 py-6 text-center m-0">No library sessions yet. Build one under Workouts → Session library, or use “Save to session library” on any session.</p>
      )}
      {sessions?.map((p) => {
        const s = p.plan_sessions[0]
        if (!s) return null
        return (
          <button
            key={p.id}
            disabled={busy}
            onClick={() => onPick(s.id)}
            className="w-full text-left px-4 py-3 border-b border-[#f1f5f9] hover:bg-[#f8fafc] flex items-center justify-between gap-3 disabled:opacity-50"
          >
            <span className="min-w-0">
              <span className="block text-sm font-medium text-[#0f172a] truncate">{p.name}</span>
              <span className="block text-xs text-[#94a3b8] mt-0.5 truncate">
                {isHiit(s) ? describeFormat(s) : `${s.plan_exercises.length} exercises`} · ~{sessionMinutes(s)} min
              </span>
            </span>
            <span className="text-xs text-[#2563eb] whitespace-nowrap">Add →</span>
          </button>
        )
      })}
    </div>
  )
}
