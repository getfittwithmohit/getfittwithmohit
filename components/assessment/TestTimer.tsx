'use client'

import { useEffect, useRef, useState } from 'react'

// Timer for the timed assessment tests.
// - countdown: 3-2-1, then counts down `seconds` and beeps at the end
// - stopwatch: 3-2-1, then counts up until the client taps Stop; the time is
//   handed back so the result field fills itself
type Phase = 'idle' | 'ready' | 'running' | 'done'

function beep(times = 1) {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const ctx = new Ctx()
    for (let i = 0; i < times; i++) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.frequency.value = 880
      osc.connect(gain)
      gain.connect(ctx.destination)
      const t = ctx.currentTime + i * 0.35
      gain.gain.setValueAtTime(0.25, t)
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.3)
      osc.start(t)
      osc.stop(t + 0.3)
    }
    setTimeout(() => ctx.close().catch(() => {}), 1500)
  } catch {
    // No audio available — the on-screen timer still works
  }
  try { navigator.vibrate?.(times > 1 ? [200, 100, 200] : 200) } catch {}
}

export function TestTimer({
  mode,
  seconds = 30,
  color,
  onStop,
}: {
  mode: 'countdown' | 'stopwatch'
  seconds?: number
  color: string
  onStop?: (elapsedSeconds: number) => void
}) {
  const [phase, setPhase] = useState<Phase>('idle')
  const [ready, setReady] = useState(3)
  const [elapsed, setElapsed] = useState(0)
  const startRef = useRef(0)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const clear = () => {
    if (timerRef.current) clearInterval(timerRef.current)
    timerRef.current = null
  }
  useEffect(() => clear, [])

  const start = () => {
    clear()
    setElapsed(0)
    setReady(3)
    setPhase('ready')
    let n = 3
    timerRef.current = setInterval(() => {
      n -= 1
      if (n > 0) {
        setReady(n)
        return
      }
      clear()
      beep()
      startRef.current = Date.now()
      setPhase('running')
      timerRef.current = setInterval(() => {
        const e = (Date.now() - startRef.current) / 1000
        if (mode === 'countdown' && e >= seconds) {
          clear()
          setElapsed(seconds)
          setPhase('done')
          beep(2)
          return
        }
        setElapsed(e)
      }, 100)
    }, 1000)
  }

  const stop = () => {
    clear()
    const e = Math.round((Date.now() - startRef.current) / 1000)
    setElapsed(e)
    setPhase('done')
    onStop?.(e)
  }

  const reset = () => {
    clear()
    setPhase('idle')
    setElapsed(0)
  }

  const shown =
    phase === 'ready'
      ? String(ready)
      : mode === 'countdown'
        ? String(Math.max(0, Math.ceil(seconds - elapsed)))
        : formatClock(elapsed)

  return (
    <div className="rounded-2xl p-4 mb-5 flex flex-col items-center gap-3" style={{ background: `${color}10` }}>
      <p className="m-0 text-xs font-bold uppercase tracking-[0.12em]" style={{ color }}>
        {phase === 'ready' ? 'Get ready' : phase === 'done' ? (mode === 'countdown' ? 'Time’s up — count your reps' : 'Time saved below') : mode === 'countdown' ? `${seconds}-second timer` : 'Stopwatch'}
      </p>
      <p className="m-0 text-[56px] leading-none font-extrabold tabular-nums" style={{ color: phase === 'idle' ? '#94a3b8' : color }}>
        {phase === 'idle' ? (mode === 'countdown' ? String(seconds) : '0:00') : shown}
      </p>
      {phase === 'idle' || phase === 'done' ? (
        <button
          type="button"
          onClick={phase === 'done' ? reset : start}
          className="min-h-11 px-6 rounded-full text-[15px] font-bold text-white active:scale-[0.97] transition-transform"
          style={{ background: color }}
        >
          {phase === 'done' ? 'Reset timer' : 'Start timer'}
        </button>
      ) : mode === 'stopwatch' && phase === 'running' ? (
        <button
          type="button"
          onClick={stop}
          className="min-h-11 px-6 rounded-full text-[15px] font-bold text-white active:scale-[0.97] transition-transform"
          style={{ background: '#0f172a' }}
        >
          Stop
        </button>
      ) : (
        <button type="button" onClick={reset} className="min-h-11 px-4 text-[15px] font-semibold" style={{ color: '#64748b' }}>
          Cancel
        </button>
      )}
    </div>
  )
}

function formatClock(s: number) {
  const whole = Math.floor(s)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}
