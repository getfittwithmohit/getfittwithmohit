'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { beep, unlockAudio } from '@/lib/utils/workoutDevice'
import { haptic } from '@/lib/ui/feel'
import { confirmDialog } from '@/lib/ui/feedback'
import { FORMATS, buildTimeline, describeFormat, exerciseTarget, timelineSeconds, type Step } from '@/lib/workouts/hiit'
import type { PlanSession } from '@/lib/types/workouts'
import type { HiitFormat } from '@/lib/workouts/hiit'

const CYAN = '#00D4E8'
const GOLD = '#F5B83D'

const LOOK: Record<Step['kind'], { word: string; color: string; bg: string }> = {
  ready: { word: 'Get ready', color: '#ffffff', bg: 'radial-gradient(120% 80% at 50% 30%, #1a1f3a 0%, #0a0f1a 70%)' },
  work: { word: 'Work', color: CYAN, bg: 'radial-gradient(120% 80% at 50% 25%, rgba(0,212,232,0.28) 0%, #0a0f1a 70%)' },
  amrap: { word: 'AMRAP', color: CYAN, bg: 'radial-gradient(120% 80% at 50% 25%, rgba(0,212,232,0.22) 0%, #0a0f1a 70%)' },
  rest: { word: 'Rest', color: GOLD, bg: 'radial-gradient(120% 80% at 50% 25%, rgba(245,184,61,0.22) 0%, #0a0f1a 70%)' },
  roundRest: { word: 'Recover', color: GOLD, bg: 'radial-gradient(120% 80% at 50% 25%, rgba(245,184,61,0.22) 0%, #0a0f1a 70%)' },
}

const clock = (s: number) => {
  const v = Math.max(0, Math.ceil(s))
  return v >= 60 ? `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}` : String(v)
}

// done = seconds of finished work/rest steps, for the progress bar
type Pos = { idx: number; start: number; pausedAt: number | null; done: number }

// Client: the guided HIIT timer. Plays the session's timeline step by step
// from wall-clock time (so it stays right if the phone sleeps), beeps the
// last 3 seconds and every change, and calls onFinish at the end.
export function HiitPlayer({ session, finishing, error, onFinish }: {
  session: PlanSession & { format: HiitFormat }
  finishing: boolean
  error: string | null
  onFinish: () => void
}) {
  const steps = useMemo(() => buildTimeline(session), [session])
  const total = useMemo(() => timelineSeconds(steps), [steps])
  const [started, setStarted] = useState(false)
  const [view, setView] = useState<{ pos: Pos; now: number }>({ pos: { idx: 0, start: 0, pausedAt: null, done: 0 }, now: 0 })
  const pos = useRef<Pos>(view.pos)
  const lastBeep = useRef('')
  const finished = useRef(false)

  const enter = (idx: number) => {
    const s = steps[idx]
    if (!s) return
    if (s.kind === 'work' || s.kind === 'amrap') { beep(2, 1040); haptic('success') } else if (s.kind !== 'ready') { beep(1, 520); haptic('tap') }
  }

  const finishOnce = () => {
    if (finished.current) return
    finished.current = true
    onFinish()
  }

  // Advance through every step whose time has passed, then render
  const advance = (now: number) => {
    const p = pos.current
    if (p.pausedAt !== null) return setView({ pos: { ...p }, now })
    let { idx, start, done } = p
    while (idx < steps.length) {
      const sec = steps[idx].seconds
      if (sec === null || now - start < sec * 1000) break
      start += sec * 1000
      if (steps[idx].kind !== 'ready') done += sec
      idx++
      if (idx < steps.length && now - start < 1500) enter(idx)
    }
    pos.current = { idx, start, pausedAt: null, done }
    if (idx >= steps.length) { finishOnce(); return setView({ pos: pos.current, now }) }
    const sec = steps[idx].seconds
    if (sec !== null) {
      const left = Math.ceil(sec - (now - start) / 1000)
      const key = `${idx}:${left}`
      if (left >= 1 && left <= 3 && lastBeep.current !== key) { lastBeep.current = key; beep(1, 660) }
    }
    setView({ pos: pos.current, now })
  }

  useEffect(() => {
    if (!started) return
    const t = setInterval(() => advance(Date.now()), 200)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started])

  const start = () => {
    unlockAudio()
    haptic('tap')
    const now = Date.now()
    pos.current = { idx: 0, start: now, pausedAt: null, done: 0 }
    setView({ pos: pos.current, now })
    setStarted(true)
  }

  const togglePause = () => {
    const now = Date.now()
    const p = pos.current
    pos.current = p.pausedAt === null ? { ...p, pausedAt: now } : { ...p, start: p.start + (now - p.pausedAt), pausedAt: null }
    haptic('tap')
    setView({ pos: pos.current, now })
  }

  // Skip ahead, or "Done" on an untimed step
  const next = () => {
    const now = Date.now()
    const p = pos.current
    const s = steps[p.idx]
    const done = p.done + (s && s.kind !== 'ready' ? s.seconds ?? Math.round((now - p.start) / 1000) : 0)
    const idx = p.idx + 1
    pos.current = { idx, start: now, pausedAt: null, done }
    if (idx >= steps.length) { finishOnce(); return setView({ pos: pos.current, now }) }
    enter(idx)
    setView({ pos: pos.current, now })
  }

  const endEarly = async () => {
    if (await confirmDialog('Finish the workout now? It still counts as done.')) finishOnce()
  }

  const info = FORMATS[session.format]

  // ── Before starting: what's coming ──────────────────────────────────────
  if (!started) {
    return (
      <div className="flex-1 flex flex-col px-5 pt-10 pb-8 gap-5" style={{ background: LOOK.ready.bg }}>
        <div className="flex flex-col gap-2">
          <span className="text-[11px] tracking-[0.16em] uppercase font-semibold" style={{ color: CYAN }}>HIIT · {info.label}</span>
          <h1 className="text-[30px] leading-tight font-bold">{session.name}</h1>
          <p className="text-sm text-[#cbd5e1]">{describeFormat(session)} · about {Math.max(1, Math.round(total / 60))} min</p>
        </div>
        <p className="text-sm text-[#94a3b8] leading-relaxed">{info.short}</p>
        {session.coach_note && (
          <p className="text-sm text-[#e2e8f0] leading-snug rounded-xl p-3" style={{ background: 'rgba(0,212,232,0.08)' }}>
            <span className="text-[#94a3b8]">Coach Mohit: </span>{session.coach_note}
          </p>
        )}
        <ol className="flex flex-col gap-2">
          {session.plan_exercises.map((pe, i) => (
            <li key={pe.id} className="rounded-xl px-3.5 py-3 flex items-center gap-3" style={{ background: 'rgba(255,255,255,0.05)' }}>
              <span className="text-xs font-bold w-4" style={{ color: CYAN }}>{i + 1}</span>
              <span className="flex-1 min-w-0">
                <span className="block text-[15px] font-medium truncate">{pe.exercise?.name || 'Exercise'}</span>
                {pe.note && <span className="block text-xs text-[#94a3b8] truncate">{pe.note}</span>}
              </span>
              {(session.format === 'emom' || session.format === 'amrap' || session.format === 'circuit') && (
                <span className="text-sm text-[#cbd5e1] whitespace-nowrap">{exerciseTarget(pe)}</span>
              )}
            </li>
          ))}
        </ol>
        <span className="flex-1" />
        <p className="text-xs text-[#94a3b8] text-center">Turn your sound on. The timer beeps the last 3 seconds of every interval.</p>
        <button onClick={start} className="h-14 rounded-2xl text-[17px] font-bold" style={{ background: CYAN, color: '#0a0f1a' }}>
          Start
        </button>
      </div>
    )
  }

  const { pos: p, now } = view
  const step = steps[p.idx]

  // ── Finished: waiting on the save ───────────────────────────────────────
  if (!step) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-4 px-8 text-center">
        <p className="text-2xl font-bold">{finishing ? 'Saving your workout…' : 'Done!'}</p>
        {error && (
          <>
            <p className="text-sm text-[#fca5a5]">{error}</p>
            <button onClick={onFinish} className="h-12 px-6 rounded-2xl font-semibold" style={{ background: CYAN, color: '#0a0f1a' }}>Finish</button>
          </>
        )}
      </div>
    )
  }

  const paused = p.pausedAt !== null
  const at = paused ? p.pausedAt! : now
  const inStep = Math.max(0, (at - p.start) / 1000)
  const left = step.seconds === null ? null : step.seconds - inStep
  const look = LOOK[step.kind]
  const doneSec = p.done + (step.kind === 'ready' ? 0 : step.seconds === null ? inStep : Math.min(step.seconds, inStep))
  const progress = total ? Math.min(1, doneSec / total) : 0
  const show = step.kind === 'rest' || step.kind === 'roundRest' || step.kind === 'ready' ? step.next : step.pe
  const ex = show?.exercise

  return (
    <div className="flex-1 flex flex-col px-5 pt-6 pb-6 gap-4" style={{ background: look.bg }}>
      <div className="flex items-center gap-3">
        <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
          <div className="h-full rounded-full transition-[width] duration-200" style={{ width: `${progress * 100}%`, background: CYAN }} />
        </div>
        <button onClick={endEarly} className="text-xs text-[#94a3b8] underline">End</button>
      </div>

      <p className="text-center text-[13px] text-[#94a3b8] min-h-5">{step.kind === 'ready' ? session.name : step.where}</p>

      <div className="flex flex-col items-center gap-1 mt-2">
        <p className="text-[15px] font-bold tracking-[0.2em] uppercase" style={{ color: look.color }}>{paused ? 'Paused' : look.word}</p>
        <p className="font-bold tabular-nums leading-none" style={{ fontSize: left !== null && left >= 60 ? 96 : 132, color: left !== null && left <= 3 && !paused ? look.color : '#fff' }}>
          {left === null ? clock(inStep) : clock(left)}
        </p>
        {left === null && <p className="text-xs text-[#94a3b8]">Take your time. Tap Done when you finish.</p>}
      </div>

      {step.kind === 'amrap' ? (
        <div className="flex flex-col gap-2 mt-2">
          <p className="text-xs text-[#94a3b8] text-center">Go through the list, then start again. Keep going until the clock hits zero.</p>
          {step.list?.map((pe, i) => (
            <div key={pe.id} className="rounded-xl px-3.5 py-3 flex items-center gap-3" style={{ background: 'rgba(255,255,255,0.06)' }}>
              <span className="text-xs font-bold w-4" style={{ color: CYAN }}>{i + 1}</span>
              <span className="flex-1 text-[16px] font-semibold">{pe.exercise?.name}</span>
              <span className="text-[15px] text-[#cbd5e1]">{exerciseTarget(pe)}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center text-center gap-1.5 mt-2">
          {step.kind !== 'work' && show && <p className="text-xs tracking-[0.14em] uppercase text-[#94a3b8]">Up next</p>}
          <p className="text-[28px] leading-tight font-bold">{ex?.name || (step.kind === 'roundRest' ? 'Breathe' : '')}</p>
          {step.kind === 'work' && step.target && <p className="text-[18px] font-semibold" style={{ color: CYAN }}>{step.target}</p>}
          {step.kind !== 'work' && show && <p className="text-[15px] text-[#cbd5e1]">{step.next && session.format !== 'intervals' && session.format !== 'tabata' ? exerciseTarget(step.next) : ''}</p>}
          {show?.note && <p className="text-sm text-[#cbd5e1] italic">{show.note}</p>}
          {ex?.cues?.[0] && <p className="text-sm text-[#94a3b8] max-w-[320px]">{ex.cues[0]}</p>}
          {step.kind === 'work' && step.next && <p className="text-xs text-[#94a3b8] mt-2">Next: {step.next.exercise?.name}</p>}
        </div>
      )}

      <span className="flex-1" />

      <div className="flex gap-2">
        <button onClick={togglePause} className="flex-1 h-14 rounded-2xl text-[16px] font-semibold border border-white/15">
          {paused ? 'Resume' : 'Pause'}
        </button>
        <button
          onClick={next}
          className="flex-1 h-14 rounded-2xl text-[16px] font-bold"
          style={left === null ? { background: CYAN, color: '#0a0f1a' } : { background: 'rgba(255,255,255,0.08)' }}
        >
          {left === null ? 'Done →' : 'Skip →'}
        </button>
      </div>
    </div>
  )
}
