'use client'

import { useState } from 'react'
import { Icon } from '@/components/ui/Icon'
import { go } from '@/lib/ui/navigate'
import { toast } from '@/lib/ui/feedback'
import type { ClientNeed } from '@/lib/coach/needsYou'

// Top of the coach dashboard: who needs Mohit today, why, and a WhatsApp
// message ready to send. "Messaged" is remembered on this device for the day.

const TIER = {
  red: { color: '#DC2626', bg: '#FEF2F2', label: 'At risk' },
  amber: { color: '#D97706', bg: '#FFFBEB', label: 'Attention' },
} as const

const SHOW = 6

export function NeedsYouPanel({ needs, today }: { needs: ClientNeed[] | null; today: string | null }) {
  const [all, setAll] = useState(false)
  const key = today ? `gfm-messaged:${today}` : null
  const [saved, setSaved] = useState<{ key: string | null; ids: string[] }>({ key: null, ids: [] })
  const messaged = saved.key === key ? saved.ids : readMessaged(key)

  if (!needs) return null
  const list = needs.filter((n) => n.tier !== 'green')
  const markMessaged = (id: string) => {
    const next = [...new Set([...messaged, id])]
    setSaved({ key, ids: next })
    try { if (key) localStorage.setItem(key, JSON.stringify(next)) } catch {}
  }

  const send = async (n: ClientNeed) => {
    if (n.phone) {
      window.open(`https://wa.me/${n.phone}?text=${encodeURIComponent(n.message)}`, '_blank', 'noopener')
    } else {
      try {
        await navigator.clipboard.writeText(n.message)
        toast(`No phone number for ${n.firstName}. Message copied`, 'info')
      } catch {
        window.prompt('Copy this and send it on WhatsApp:', n.message)
      }
    }
    markMessaged(n.clientId)
  }

  // Not yet messaged first, then by score
  const sorted = [...list].sort((a, b) => Number(messaged.includes(a.clientId)) - Number(messaged.includes(b.clientId)) || b.score - a.score)
  const shown = all ? sorted : sorted.slice(0, SHOW)
  const left = list.filter((n) => !messaged.includes(n.clientId)).length

  return (
    <section className="bg-white rounded-3xl p-4 md:p-5 flex flex-col gap-3" style={{ boxShadow: '0 0 0 1px rgba(15,23,42,0.04)' }} aria-label="Who needs you today">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Icon name="alert" size={18} />
          <span className="text-[17px] font-bold">Who needs you today</span>
        </div>
        {list.length > 0 && <span className="text-sm font-semibold text-[#64748b]">{left ? `${left} to message` : 'All messaged ✓'}</span>}
      </div>

      {list.length === 0 ? (
        <p className="m-0 text-[15px] text-[#475569]">Everyone’s on track today 🎉 No check-ins missed, no support requests, workouts on plan.</p>
      ) : (
        <div className="flex flex-col gap-2">
          {shown.map((n) => {
            const t = TIER[n.tier as 'red' | 'amber']
            const done = messaged.includes(n.clientId)
            return (
              <div key={n.clientId} className="rounded-2xl p-3 flex flex-col md:flex-row md:items-center gap-2.5" style={{ background: done ? '#F8FAFC' : t.bg, opacity: done ? 0.7 : 1 }}>
                <button type="button" onClick={() => go(`/coach/dashboard/client/${n.clientId}?tab=brief`)} className="flex-1 min-w-0 text-left flex flex-col gap-1">
                  <span className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: t.color }} />
                    <span className="text-base font-bold truncate">{n.name}</span>
                    <span className="text-xs font-bold uppercase tracking-wide" style={{ color: t.color }}>{t.label} · {n.score}</span>
                  </span>
                  <span className="text-sm text-[#475569]">{n.reasons.map((r) => r.text).join(' · ')}</span>
                </button>
                <div className="flex gap-2 flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => send(n)}
                    className="flex-1 md:flex-none min-h-11 px-4 rounded-xl text-[15px] font-semibold text-white flex items-center justify-center gap-1.5"
                    style={{ background: done ? '#94a3b8' : '#16A34A' }}
                  >
                    <Icon name="chat" size={17} />{done ? 'Messaged' : n.phone ? 'WhatsApp' : 'Copy message'}
                  </button>
                  <button
                    type="button"
                    onClick={() => go(`/coach/dashboard/client/${n.clientId}?tab=brief`)}
                    className="min-h-11 px-3.5 rounded-xl text-[15px] font-semibold bg-white text-[#0f172a]"
                    style={{ boxShadow: '0 0 0 1px rgba(15,23,42,0.08)' }}
                  >
                    Open
                  </button>
                </div>
              </div>
            )
          })}
          {sorted.length > SHOW && (
            <button type="button" onClick={() => setAll(!all)} className="self-center min-h-11 px-3 text-[15px] font-semibold text-[#007A8A]">
              {all ? 'Show fewer' : `Show all ${sorted.length}`}
            </button>
          )}
        </div>
      )}
    </section>
  )
}

function readMessaged(key: string | null): string[] {
  if (!key || typeof window === 'undefined') return []
  try { return JSON.parse(localStorage.getItem(key) || '[]') } catch { return [] }
}
