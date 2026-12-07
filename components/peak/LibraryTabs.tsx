'use client'

import Link from 'next/link'
import { PEAK } from '@/lib/constants/peakIdeas'

// One "PEAK Ideas library" with three tabs, so Learn needs one row instead of three.
const TABS = [
  { href: '/ideas/stash', label: 'Saved' },
  { href: '/ideas/books', label: 'Books' },
  { href: '/ideas/recap', label: 'This week' },
] as const

export function LibraryTabs({ active }: { active: (typeof TABS)[number]['href'] }) {
  return (
    <nav aria-label="PEAK Ideas library" className="mx-4 mt-4 p-1 rounded-[14px] flex gap-1" style={{ background: PEAK.surface }}>
      {TABS.map((t) => {
        const on = t.href === active
        return (
          <Link
            key={t.href}
            href={t.href}
            replace
            aria-current={on ? 'page' : undefined}
            className="flex-1 min-h-10 rounded-[10px] flex items-center justify-center text-sm font-semibold"
            style={on ? { background: PEAK.text, color: PEAK.ink } : { color: PEAK.muted }}
          >
            {t.label}
          </Link>
        )
      })}
    </nav>
  )
}
