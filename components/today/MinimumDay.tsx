'use client'

import Link from 'next/link'
import { Icon, type IconName } from '@/components/ui/Icon'
import { T } from '@/components/ui/ios'

// Rough-day mode: the day shrinks to its minimum version. The daily check-in
// is the one that keeps the streak; the rest are ticked here (kept on this
// phone for today only — nothing is sent to the coach).

export const MINIMUM_ITEMS: { key: string; icon: IconName; title: string; text: string; href?: string }[] = [
  { key: 'move', icon: 'footprints', title: '10-minute move', text: 'A walk, a stretch or any short session' },
  { key: 'protein', icon: 'plate', title: 'Protein at one meal', text: 'Eggs, paneer, dal, chicken — one good portion' },
  { key: 'goal', icon: 'target', title: 'Read your goal card', text: 'Two minutes. Out loud if you can', href: '/ritual/goal-card' },
]

const key = (date: string) => `gfm-rough-day:${date}`

export type RoughDay = { on: boolean; ticks: string[] }

export function loadRoughDay(date: string): RoughDay {
  try {
    const raw = localStorage.getItem(key(date))
    return raw ? (JSON.parse(raw) as RoughDay) : { on: false, ticks: [] }
  } catch {
    return { on: false, ticks: [] }
  }
}

export function saveRoughDay(date: string, value: RoughDay) {
  try {
    localStorage.setItem(key(date), JSON.stringify(value))
  } catch {
    // Private mode etc. — the toggle still works until the page closes
  }
}

export function MinimumDay({
  ticks,
  onTick,
  checkedIn,
  onExit,
}: {
  ticks: string[]
  onTick: (key: string) => void
  checkedIn: boolean
  onExit: () => void
}) {
  return (
    <div className="rounded-[22px] p-5 flex flex-col gap-3 text-white" style={{ background: T.navy }}>
      <div className="flex flex-col gap-1">
        <span className="text-xs font-bold tracking-[0.12em] uppercase" style={{ color: T.cyan }}>Minimum day</span>
        <span className="text-[22px] leading-tight font-extrabold tracking-tight">Bad days happen. Do the minimum, keep the streak.</span>
      </div>

      <div className="flex flex-col gap-2">
        {MINIMUM_ITEMS.map((item) => {
          const done = ticks.includes(item.key)
          return (
            <div key={item.key} className="flex items-center gap-3 rounded-2xl px-3 min-h-[60px]" style={{ background: 'rgba(255,255,255,0.06)' }}>
              <button
                type="button"
                role="checkbox"
                aria-checked={done}
                aria-label={item.title}
                onClick={() => onTick(item.key)}
                className="w-11 h-11 -ml-1 rounded-full flex items-center justify-center flex-shrink-0"
              >
                <span
                  className="w-8 h-8 rounded-full flex items-center justify-center transition-colors"
                  style={done ? { background: '#22C55E', color: '#fff' } : { border: '2px solid rgba(255,255,255,0.35)', color: T.cyan }}
                >
                  {done ? <Icon name="check" size={18} strokeWidth={2.6} /> : <Icon name={item.icon} size={16} />}
                </span>
              </button>
              <span className="flex-1 min-w-0 flex flex-col">
                <span className="text-base font-semibold" style={{ opacity: done ? 0.6 : 1 }}>{item.title}</span>
                <span className="text-sm text-[#CBD5E1]">{item.text}</span>
              </span>
              {item.href && !done && (
                <Link href={item.href} className="min-h-11 px-2 flex items-center text-[15px] font-semibold" style={{ color: T.cyan }}>
                  Open
                </Link>
              )}
            </div>
          )
        })}

        <Link href="/daily-checkin" className="flex items-center gap-3 rounded-2xl px-3 min-h-[60px]" style={{ background: 'rgba(255,255,255,0.06)' }}>
          <span className="w-11 h-11 -ml-1 flex items-center justify-center flex-shrink-0">
            <span
              className="w-8 h-8 rounded-full flex items-center justify-center"
              style={checkedIn ? { background: '#22C55E', color: '#fff' } : { border: '2px solid rgba(255,255,255,0.35)', color: T.cyan }}
            >
              {checkedIn ? <Icon name="check" size={18} strokeWidth={2.6} /> : <Icon name="moon" size={16} />}
            </span>
          </span>
          <span className="flex-1 min-w-0 flex flex-col">
            <span className="text-base font-semibold" style={{ opacity: checkedIn ? 0.6 : 1 }}>Daily check-in</span>
            <span className="text-sm text-[#CBD5E1]">{checkedIn ? 'Done · streak kept' : 'Keeps your streak alive'}</span>
          </span>
          {!checkedIn && <span style={{ color: T.cyan }}><Icon name="chevron" size={18} /></span>}
        </Link>
      </div>

      <button type="button" onClick={onExit} className="self-center min-h-11 px-3 text-sm font-semibold" style={{ color: T.cyan }}>
        Back to my full day
      </button>
    </div>
  )
}
