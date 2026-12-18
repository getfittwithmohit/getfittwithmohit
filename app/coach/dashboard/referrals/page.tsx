'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { CoachShell } from '@/components/layout/CoachShell'
import { PageLoader } from '@/components/ui/PageLoader'
import { useAuthGuard } from '@/hooks/useAuthGuard'
import { confirmDialog, toast } from '@/lib/ui/feedback'
import { go } from '@/lib/ui/navigate'
import { waPhone } from '@/lib/coach/needsYou'
import { AddLeadSheet, openWhatsApp, referralsPost } from '@/components/dashboard/ReferralMomentsPanel'

// Referred leads: who referred whom, where each lead is
// (new → contacted → call booked → joined / not interested), and the
// referrer's reward once a lead joins (30 days free coaching or 20% off).

type Lead = {
  id: string
  referrer_id: string | null
  name: string
  phone: string | null
  note: string | null
  status: 'new' | 'contacted' | 'call_booked' | 'joined' | 'not_interested'
  reward: 'extra_month' | 'discount_20' | null
  reward_given_at: string | null
  created_at: string
}

const STATUS: { key: Lead['status']; label: string; color: string }[] = [
  { key: 'new', label: 'New', color: '#64748b' },
  { key: 'contacted', label: 'Contacted', color: '#2563EB' },
  { key: 'call_booked', label: 'Call booked', color: '#D97706' },
  { key: 'joined', label: 'Joined', color: '#16A34A' },
  { key: 'not_interested', label: 'Not interested', color: '#94a3b8' },
]

const REWARD = { extra_month: '30 days free coaching', discount_20: '20% off renewal' } as const

export default function ReferralsPage() {
  const { checking } = useAuthGuard('coach')
  const [leads, setLeads] = useState<Lead[] | null>(null)
  const [names, setNames] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<'open' | 'joined' | 'all'>('open')
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(() => {
    fetch('/api/coach/referrals')
      .then(async (r) => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'Could not load leads')
        setLeads(j.leads || [])
        setNames(j.names || {})
        setError(null)
      })
      .catch((e: Error) => { setError(e.message); setLeads([]) })
  }, [])
  useEffect(() => { if (!checking) load() }, [checking, load])

  const referrers = useMemo(() => Object.entries(names).map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)), [names])

  const run = async (id: string, body: Record<string, unknown>, done?: string) => {
    setBusy(id)
    try {
      const j = await referralsPost(body)
      if (done) toast(done + (j.newEnd ? ` New end date: ${new Date(j.newEnd).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''), 'success')
      load()
    } catch (e) {
      toast((e as Error).message)
    }
    setBusy(null)
  }

  const giveReward = async (l: Lead) => {
    const who = l.referrer_id ? names[l.referrer_id] : 'the referrer'
    const msg = l.reward === 'extra_month'
      ? `Give ${who} 30 days of free coaching? Their subscription end date moves 30 days later.`
      : `Mark ${who}’s 20% off as given? Apply the discount when you bill their renewal.`
    if (!(await confirmDialog(msg, { confirmLabel: 'Give reward' }))) return
    run(l.id, { action: 'give_reward', id: l.id }, 'Reward given.')
  }

  const thankReferrer = (l: Lead) => {
    if (!l.referrer_id) return
    const name = names[l.referrer_id] || ''
    const first = name.split(/\s+/)[0] || 'there'
    const reward = l.reward === 'extra_month' ? 'I’ve added 30 days of FREE 1:1 coaching to your programme' : l.reward === 'discount_20' ? 'you’ve got 20% off your next renewal' : null
    const text = `Hey ${first} 🙏 ${l.name.split(/\s+/)[0]} has joined! Thank you so much for trusting me with someone close to you.${reward ? ` As promised, ${reward} 🎁` : ''} 💪`
    openWhatsApp(null, text, first) // referrer's phone isn't loaded here: copy to paste in their group
  }

  if (checking || !leads) return <PageLoader />

  const shown = leads.filter((l) => filter === 'all' || (filter === 'joined' ? l.status === 'joined' : !['joined', 'not_interested'].includes(l.status)))
  const joined = leads.filter((l) => l.status === 'joined').length
  const rewardsDue = leads.filter((l) => l.status === 'joined' && !l.reward_given_at).length

  return (
    <CoachShell
      title="Referrals"
      subtitle="Leads your clients referred, and their rewards. Ask from the dashboard’s Referral moments."
      width="max-w-3xl"
      right={
        <button type="button" onClick={() => setAdding(true)} className="min-h-11 px-4 rounded-xl text-[15px] font-semibold text-white bg-[#007A8A]">
          + Add lead
        </button>
      }
    >
      {error && <div className="bg-red-50 border border-red-200 text-[#B91C1C] text-[15px] rounded-xl px-4 py-3 mb-4">{error}</div>}

      <div className="grid grid-cols-3 gap-2 mb-4">
        {[
          { label: 'Leads', value: leads.length, color: '#0f172a' },
          { label: 'Joined', value: joined, color: '#16A34A' },
          { label: 'Rewards due', value: rewardsDue, color: rewardsDue ? '#D97706' : '#94a3b8' },
        ].map((s) => (
          <div key={s.label} className="bg-white rounded-2xl px-4 py-3" style={{ boxShadow: '0 0 0 1px rgba(15,23,42,0.04)' }}>
            <div className="text-[26px] leading-none font-extrabold" style={{ color: s.color }}>{s.value}</div>
            <div className="mt-1.5 text-[13px] font-medium text-[#64748b]">{s.label}</div>
          </div>
        ))}
      </div>

      <div className="flex bg-[#E4E8EE] rounded-xl p-1 mb-4">
        {([['open', 'In progress'], ['joined', 'Joined'], ['all', 'All']] as const).map(([k, label]) => (
          <button key={k} onClick={() => setFilter(k)} className={`flex-1 min-h-10 rounded-lg text-[15px] font-semibold ${filter === k ? 'bg-white text-[#0f172a] shadow-sm' : 'text-[#64748b]'}`}>
            {label}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-2">
        {shown.length === 0 && (
          <p className="text-[15px] text-[#64748b] text-center bg-white rounded-3xl py-10 px-6 m-0">
            {leads.length ? 'Nothing here.' : 'No referred leads yet. When a client refers someone, tap “Referred someone” on the dashboard or + Add lead.'}
          </p>
        )}
        {shown.map((l) => {
          const st = STATUS.find((s) => s.key === l.status)!
          const phone = waPhone(l.phone)
          return (
            <div key={l.id} className="bg-white rounded-2xl p-4 flex flex-col gap-3" style={{ boxShadow: '0 0 0 1px rgba(15,23,42,0.04)' }}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="m-0 text-base font-bold">{l.name}</p>
                  <p className="m-0 text-sm text-[#64748b]">
                    {l.referrer_id ? (
                      <>Referred by <button type="button" className="underline underline-offset-2" onClick={() => go(`/coach/dashboard/client/${l.referrer_id}`)}>{names[l.referrer_id] || 'a client'}</button></>
                    ) : 'No referrer'}
                    {' · '}{new Date(l.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}
                    {l.phone ? ` · ${l.phone}` : ''}
                  </p>
                  {l.note && <p className="m-0 mt-1 text-sm text-[#475569]">{l.note}</p>}
                </div>
                <span className="text-xs font-bold uppercase tracking-wide whitespace-nowrap" style={{ color: st.color }}>{st.label}</span>
              </div>

              <div className="flex flex-wrap gap-2">
                <select
                  value={l.status}
                  disabled={busy === l.id}
                  onChange={(e) => run(l.id, { action: 'update_lead', id: l.id, status: e.target.value })}
                  className="min-h-11 rounded-xl border border-[#E2E8F0] px-3 text-[15px] bg-white"
                  aria-label="Lead status"
                >
                  {STATUS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                </select>
                {phone && (
                  <button type="button" onClick={() => window.open(`https://wa.me/${phone}`, '_blank', 'noopener')} className="min-h-11 px-3.5 rounded-xl text-[15px] font-semibold text-white bg-[#16A34A]">
                    WhatsApp
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy === l.id}
                  onClick={async () => { if (await confirmDialog(`Delete ${l.name} from leads?`, { destructive: true })) run(l.id, { action: 'delete_lead', id: l.id }) }}
                  className="min-h-11 px-3 text-[15px] font-semibold text-[#94a3b8] ml-auto"
                >
                  Delete
                </button>
              </div>

              {l.status === 'joined' && l.referrer_id && (
                <div className="rounded-xl bg-[#F0FDF4] p-3 flex flex-col gap-2">
                  {l.reward_given_at ? (
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <p className="m-0 text-[15px] font-semibold text-[#166534]">🎁 {l.reward ? REWARD[l.reward] : 'Reward'} given to {names[l.referrer_id]?.split(/\s+/)[0]}</p>
                      <button type="button" onClick={() => thankReferrer(l)} className="min-h-10 px-3 rounded-lg text-sm font-semibold text-[#166534] bg-white">Copy thank-you</button>
                    </div>
                  ) : (
                    <>
                      <p className="m-0 text-[15px] font-semibold text-[#166534]">Reward for {names[l.referrer_id]?.split(/\s+/)[0] || 'the referrer'}</p>
                      <div className="flex flex-wrap gap-2">
                        {(Object.keys(REWARD) as (keyof typeof REWARD)[]).map((k) => (
                          <button
                            key={k}
                            type="button"
                            disabled={busy === l.id}
                            onClick={() => run(l.id, { action: 'update_lead', id: l.id, reward: k })}
                            className={`min-h-11 px-3.5 rounded-xl text-[15px] font-semibold ${l.reward === k ? 'bg-[#166534] text-white' : 'bg-white text-[#166534]'}`}
                          >
                            {REWARD[k]}
                          </button>
                        ))}
                        <button
                          type="button"
                          disabled={busy === l.id || !l.reward}
                          onClick={() => giveReward(l)}
                          className="min-h-11 px-4 rounded-xl text-[15px] font-semibold text-white bg-[#16A34A] disabled:opacity-40"
                        >
                          Give reward
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {adding && (
        <AddLeadSheet referrerId={null} referrers={referrers} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load() }} />
      )}
    </CoachShell>
  )
}
