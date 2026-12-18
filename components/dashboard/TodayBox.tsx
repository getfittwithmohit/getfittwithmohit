'use client'

import { useCallback, useEffect, useState, type ReactNode } from 'react'

// The coach dashboard's single "Today" box: one tab per inbox (Needs you,
// Calls, Renewals, Referrals, Call notes), one list open at a time. Every
// panel stays mounted (hidden) so it keeps loading and reports its count; a
// tab whose panel has nothing to show disappears. Tapping the open tab again
// folds the list away; tapping any tab opens it again.

export type PanelStatus = { count: number; show: boolean }
export type TodayTab = 'yesterday' | 'needs' | 'calls' | 'renewals' | 'referrals' | 'notes'

export const TODAY_TABS: { key: TodayTab; label: string }[] = [
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'needs', label: 'Needs you' },
  { key: 'calls', label: 'Calls' },
  { key: 'renewals', label: 'Renewals' },
  { key: 'referrals', label: 'Referrals' },
  { key: 'notes', label: 'Call notes' },
]

export type TodayStatuses = Partial<Record<TodayTab, PanelStatus>>

// Status callbacks, stable per tab so panels' effects don't loop
export function useTodayStatuses() {
  const [statuses, setStatuses] = useState<TodayStatuses>({})
  const [setters] = useState(() => {
    const make = (k: TodayTab) => (s: PanelStatus) =>
      setStatuses((prev) => (prev[k]?.count === s.count && prev[k]?.show === s.show ? prev : { ...prev, [k]: s }))
    return Object.fromEntries(TODAY_TABS.map((t) => [t.key, make(t.key)])) as Record<TodayTab, (s: PanelStatus) => void>
  })
  return { statuses, setters }
}

export function TodayBox({
  tab,
  onTab,
  collapsed,
  onCollapsed,
  statuses,
  panels,
}: {
  tab: TodayTab | null
  onTab: (t: TodayTab) => void
  collapsed: boolean
  onCollapsed: (c: boolean) => void
  statuses: TodayStatuses
  panels: Record<TodayTab, ReactNode>
}) {
  const visible = TODAY_TABS.filter((t) => statuses[t.key]?.show)
  // Open the chosen tab if it has something, else the first one that does
  const firstWithItems = visible.find((t) => (statuses[t.key]?.count ?? 0) > 0)?.key
  const active: TodayTab | undefined = tab && statuses[tab]?.show ? tab : firstWithItems ?? visible[0]?.key

  const scrollTabIntoView = useCallback((el: HTMLButtonElement | null) => {
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [])

  // Remember the last tab for this browser session
  useEffect(() => {
    if (active && active !== tab) onTab(active)
  }, [active, tab, onTab])

  return (
    <section aria-label="Today" className="flex flex-col gap-2.5">
      {visible.length > 0 && (
        <div role="tablist" aria-label="Today" className="flex gap-2 overflow-x-auto gfm-no-scrollbar -mx-3 px-3 md:mx-0 md:px-0">
          {visible.map((t) => {
            const on = t.key === active
            const n = statuses[t.key]?.count ?? 0
            return (
              <button
                key={t.key}
                ref={on ? scrollTabIntoView : undefined}
                role="tab"
                aria-selected={on}
                aria-expanded={on ? !collapsed : undefined}
                type="button"
                onClick={() => {
                  if (on) return onCollapsed(!collapsed)
                  onTab(t.key)
                  onCollapsed(false)
                }}
                className="flex-shrink-0 min-h-10 px-4 rounded-full text-[15px] font-semibold flex items-center gap-1.5 transition-colors"
                style={on ? { background: '#1a1f3a', color: '#fff' } : { background: '#fff', color: '#334155', boxShadow: '0 0 0 1px rgba(15,23,42,0.06)' }}
              >
                {t.label}
                {n > 0 && (
                  <span
                    className="min-w-5 h-5 px-1.5 rounded-full text-xs font-bold flex items-center justify-center"
                    style={on ? { background: 'rgba(255,255,255,0.2)' } : { background: t.key === 'needs' ? '#FEE2E2' : '#E6F6F8', color: t.key === 'needs' ? '#B91C1C' : '#007A8A' }}
                  >
                    {n}
                  </span>
                )}
                {on && (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="transition-transform" style={{ transform: collapsed ? 'rotate(-90deg)' : 'none', opacity: 0.8 }}>
                    <path d="M6 9l6 6 6-6" />
                  </svg>
                )}
              </button>
            )
          })}
        </div>
      )}

      {TODAY_TABS.map((t) => (
        <div key={t.key} role="tabpanel" hidden={collapsed || t.key !== active} className="empty:hidden">
          {panels[t.key]}
        </div>
      ))}
    </section>
  )
}
