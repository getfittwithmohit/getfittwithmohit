'use client'

import { useCallback, useEffect, useState } from 'react'
import { Icon } from '@/components/ui/Icon'
import { go } from '@/lib/ui/navigate'
import { toast } from '@/lib/ui/feedback'
import type { PanelStatus } from '@/components/dashboard/TodayBox'
import { STAGE_META, type ReferralMoment, type WaitingAsk } from '@/lib/coach/referrals'

// Coach dashboard: clients at a good moment to ask for a referral (worked out
// live in lib/coach/referrals.ts), with a WhatsApp message for their stage and
// win, plus asks waiting on a reply. Tapping WhatsApp records the ask, so
// nobody is asked twice for the same stage.

type Data = { moments: ReferralMoment[]; waiting: WaitingAsk[] }

const SHOW = 5

export async function referralsPost(body: Record<string, unknown>) {
  const r = await fetch('/api/coach/referrals', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error || 'Something went wrong')
  return j
}

export async function openWhatsApp(phone: string | null, message: string, firstName: string) {
  if (phone) {
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(message)}`, '_blank', 'noopener')
    return
  }
  try {
    await navigator.clipboard.writeText(message)
    toast(`No phone number for ${firstName}. Message copied`, 'info')
  } catch {
    window.prompt('Copy this and send it on WhatsApp:', message)
  }
}

export function ReferralMomentsPanel({ onStatus }: { onStatus?: (s: PanelStatus) => void } = {}) {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [leadFor, setLeadFor] = useState<WaitingAsk | null>(null)

  const load = useCallback(() => {
    fetch('/api/coach/referrals')
      .then(async (r) => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'Could not load referral moments')
        setData({ moments: j.moments || [], waiting: j.waiting || [] })
        setError(null)
      })
      .catch((e: Error) => setError(e.message))
  }, [])
  useEffect(() => { load() }, [load])

  // Tab count for the dashboard's Today box
  const refCount = data ? data.moments.length + data.waiting.length : 0
  const refShow = !!error || refCount > 0
  useEffect(() => { onStatus?.({ count: error ? 1 : refCount, show: refShow }) }, [refCount, refShow, error, onStatus])

  const ask = async (m: ReferralMoment) => {
    setBusy(m.clientId)
    // Open WhatsApp first (popup blockers need it inside the tap), then record
    await openWhatsApp(m.phone, m.message, m.firstName)
    try {
      await referralsPost({ action: 'ask', clientId: m.clientId, stage: m.stage, win: m.win })
      load()
    } catch (e) {
      toast((e as Error).message)
    }
    setBusy(null)
  }

  const outcome = async (a: WaitingAsk, status: 'not_now') => {
    setBusy(a.id)
    try {
      await referralsPost({ action: 'outcome', askId: a.id, status })
      load()
    } catch (e) {
      toast((e as Error).message)
    }
    setBusy(null)
  }

  if (error) {
    return (
      <section className="bg-white rounded-3xl p-4 md:p-5" style={{ boxShadow: '0 0 0 1px rgba(15,23,42,0.04)' }}>
        <div className="flex items-center gap-2 mb-2"><Icon name="heart" size={18} /><span className="text-[17px] font-bold">Referral moments</span></div>
        <p className="m-0 text-[15px] text-[#B91C1C]">{error}</p>
      </section>
    )
  }
  if (!data || (!data.moments.length && !data.waiting.length)) return null

  const shown = all ? data.moments : data.moments.slice(0, SHOW)

  return (
    <section className="bg-white rounded-3xl p-4 md:p-5 flex flex-col gap-3" style={{ boxShadow: '0 0 0 1px rgba(15,23,42,0.04)' }} aria-label="Referral moments">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Icon name="heart" size={18} />
          <span className="text-[17px] font-bold">Referral moments</span>
        </div>
        <button type="button" onClick={() => go('/coach/dashboard/referrals')} className="text-sm font-semibold text-[#007A8A] min-h-9">
          Leads →
        </button>
      </div>

      {data.moments.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="m-0 text-xs font-bold uppercase tracking-wide text-[#64748b]">Ready to ask · {data.moments.length}</p>
          {shown.map((m) => {
            const s = STAGE_META[m.stage]
            return (
              <div key={m.clientId} className="rounded-2xl p-3 flex flex-col md:flex-row md:items-center gap-2.5" style={{ background: s.bg }}>
                <button type="button" onClick={() => go(`/coach/dashboard/client/${m.clientId}`)} className="flex-1 min-w-0 text-left flex flex-col gap-1">
                  <span className="flex items-center gap-2 flex-wrap">
                    <span className="text-base font-bold truncate">{m.name}</span>
                    <span className="text-xs font-bold uppercase tracking-wide" style={{ color: s.color }}>{s.emoji} {s.label}</span>
                  </span>
                  <span className="text-sm text-[#475569]">{m.win}</span>
                </button>
                <button
                  type="button"
                  disabled={busy === m.clientId}
                  onClick={() => ask(m)}
                  className="min-h-11 px-4 rounded-xl text-[15px] font-semibold text-white flex items-center justify-center gap-1.5 disabled:opacity-60 flex-shrink-0"
                  style={{ background: '#16A34A' }}
                >
                  <Icon name="chat" size={17} />{m.phone ? 'Ask on WhatsApp' : 'Copy ask'}
                </button>
              </div>
            )
          })}
          {data.moments.length > SHOW && (
            <button type="button" onClick={() => setAll(!all)} className="self-center min-h-11 px-3 text-[15px] font-semibold text-[#007A8A]">
              {all ? 'Show fewer' : `Show all ${data.moments.length}`}
            </button>
          )}
        </div>
      )}

      {data.waiting.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="m-0 text-xs font-bold uppercase tracking-wide text-[#64748b]">Asked · waiting on reply</p>
          {data.waiting.map((a) => (
            <div key={a.id} className="rounded-2xl p-3 bg-[#F8FAFC] flex flex-col md:flex-row md:items-center gap-2.5">
              <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                <span className="flex items-center gap-2 flex-wrap">
                  <span className="text-base font-bold truncate">{a.name}</span>
                  <span className="text-xs font-semibold text-[#64748b]">{STAGE_META[a.stage].emoji} {STAGE_META[a.stage].label} · asked {new Date(a.asked_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}</span>
                </span>
                {a.trigger_text && <span className="text-sm text-[#64748b]">{a.trigger_text}</span>}
              </div>
              <div className="flex gap-2 flex-shrink-0">
                <button type="button" disabled={busy === a.id} onClick={() => setLeadFor(a)} className="flex-1 md:flex-none min-h-11 px-4 rounded-xl text-[15px] font-semibold text-white bg-[#007A8A] disabled:opacity-60">
                  Referred someone
                </button>
                <button type="button" disabled={busy === a.id} onClick={() => outcome(a, 'not_now')} className="min-h-11 px-3.5 rounded-xl text-[15px] font-semibold bg-white text-[#0f172a] disabled:opacity-60" style={{ boxShadow: '0 0 0 1px rgba(15,23,42,0.08)' }}>
                  Not now
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {leadFor && (
        <AddLeadSheet
          referrerId={leadFor.client_id}
          referrerName={leadFor.name}
          askId={leadFor.id}
          onClose={() => setLeadFor(null)}
          onSaved={() => { setLeadFor(null); load() }}
        />
      )}
    </section>
  )
}

// Name + phone of the person a client referred. Saving marks the ask "referred".
export function AddLeadSheet({
  referrerId,
  referrerName,
  askId,
  referrers,
  onClose,
  onSaved,
}: {
  referrerId: string | null
  referrerName?: string
  askId?: string | null
  referrers?: { id: string; name: string }[] // when adding from the leads page
  onClose: () => void
  onSaved: () => void
}) {
  const [who, setWho] = useState(referrerId || '')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [count, setCount] = useState(0)

  const save = async (another: boolean) => {
    setSaving(true)
    setErr(null)
    try {
      await referralsPost({ action: 'add_lead', referrerId: who || null, askId: askId || null, name, phone, note })
      toast(`${name.trim()} added to leads`, 'success')
      if (another) {
        setName(''); setPhone(''); setNote(''); setCount((c) => c + 1)
      } else {
        onSaved()
      }
    } catch (e) {
      setErr((e as Error).message)
    }
    setSaving(false)
  }

  const input = 'w-full min-h-12 rounded-xl border border-[#E2E8F0] px-3.5 text-base bg-white focus:outline-none focus:border-[#007A8A]'
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end md:items-center justify-center p-0 md:p-6" onClick={() => (count ? onSaved() : onClose())}>
      <div className="bg-white w-full md:max-w-md rounded-t-3xl md:rounded-3xl p-5 flex flex-col gap-3" onClick={(e) => e.stopPropagation()}>
        <div>
          <p className="m-0 text-lg font-bold">Add referred lead</p>
          {referrerName && <p className="m-0 text-sm text-[#64748b]">Referred by {referrerName}</p>}
        </div>
        {referrers && (
          <select value={who} onChange={(e) => setWho(e.target.value)} className={input}>
            <option value="">Referred by… (optional)</option>
            {referrers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        )}
        <input className={input} placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        <input className={input} placeholder="Phone (WhatsApp)" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <input className={input} placeholder="Note (e.g. her husband, wants fat loss)" value={note} onChange={(e) => setNote(e.target.value)} />
        {err && <p className="m-0 text-sm text-[#B91C1C]">{err}</p>}
        <div className="flex gap-2 pt-1">
          <button type="button" disabled={saving || !name.trim()} onClick={() => save(false)} className="flex-1 min-h-12 rounded-xl text-base font-semibold text-white bg-[#007A8A] disabled:opacity-50">
            Save
          </button>
          <button type="button" disabled={saving || !name.trim()} onClick={() => save(true)} className="min-h-12 px-4 rounded-xl text-base font-semibold text-[#007A8A] bg-[#E6F6F8] disabled:opacity-50">
            Save + add another
          </button>
        </div>
        <button type="button" onClick={() => (count ? onSaved() : onClose())} className="min-h-11 text-[15px] font-semibold text-[#64748b]">
          {count ? 'Done' : 'Cancel'}
        </button>
      </div>
    </div>
  )
}
