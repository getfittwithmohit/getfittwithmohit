'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { CoachShell } from '@/components/layout/CoachShell'
import { PageLoader } from '@/components/ui/PageLoader'
import { useAuthGuard } from '@/hooks/useAuthGuard'
import { go } from '@/lib/ui/navigate'
import {
  leaderboardText,
  rangeLabel,
  TIER_LABEL,
  whatsappText,
  type ReportPeriod,
  type LeaderboardEntry,
  type ReportTier,
  type WeeklyReport,
} from '@/lib/weeklyReport/build'

type Send = { client_id: string; channel: 'whatsapp' | 'email'; sent_at: string }

const TABS = [
  { key: 'week', label: 'This week' },
  { key: 'last_week', label: 'Last week' },
] as const

const TIER_STYLE: Record<ReportTier, string> = {
  green: 'bg-[#DCFCE7] text-[#15803D]',
  amber: 'bg-[#FEF3C7] text-[#B45309]',
  red: 'bg-[#FEE2E2] text-[#B91C1C]',
}
const TIER_DOT: Record<ReportTier, string> = { green: '🟢', amber: '🟡', red: '🔴' }
const TIER_ORDER: Record<string, number> = { red: 0, amber: 1, green: 2, none: 3 }

// Sunday: report on this week. Any other day: last week's report.
function defaultPeriod(): ReportPeriod {
  const day = new Date().toLocaleDateString('en-US', { timeZone: 'Asia/Kolkata', weekday: 'short' })
  return day === 'Sun' ? 'week' : 'last_week'
}

async function postJson(body: Record<string, unknown>) {
  const res = await fetch('/api/coach/weekly-reports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`)
  return json
}

export default function CoachReportsPage() {
  const { checking } = useAuthGuard('coach')
  const [period, setPeriod] = useState<ReportPeriod>(defaultPeriod)
  const [data, setData] = useState<{
    weekStart: string
    weekEnd: string
    reports: WeeklyReport[]
    leaderboard: LeaderboardEntry[]
    leaderboardError: string | null
    setupNeeded: boolean
  } | null>(null)
  const [boardOpen, setBoardOpen] = useState(false)
  const [sends, setSends] = useState<Send[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [cardError, setCardError] = useState<Record<string, string>>({})
  const [bulk, setBulk] = useState<{ done: number; total: number } | null>(null)

  const load = useCallback(async (p: ReportPeriod) => {
    const res = await fetch(`/api/coach/weekly-reports?period=${p}`)
    const json = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(json.error || `Could not load reports (${res.status})`)
    return json
  }, [])

  useEffect(() => {
    if (checking) return
    let cancelled = false
    load(period)
      .then((json) => {
        if (cancelled) return
        setData({
          weekStart: json.weekStart,
          weekEnd: json.weekEnd,
          reports: json.reports,
          leaderboard: json.leaderboard || [],
          leaderboardError: json.leaderboardError || null,
          setupNeeded: json.setupNeeded,
        })
        setSends(json.sends)
        setError(null)
        setCardError({})
      })
      .catch((err: Error) => !cancelled && setError(err.message))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [checking, period, load])

  const sentOn = useCallback(
    (clientId: string, channel: Send['channel']) => sends.some((s) => s.client_id === clientId && s.channel === channel),
    [sends]
  )

  const reports = useMemo(
    () =>
      [...(data?.reports || [])].sort(
        (a, b) => TIER_ORDER[a.tier || 'none'] - TIER_ORDER[b.tier || 'none'] || a.fullName.localeCompare(b.fullName)
      ),
    [data]
  )

  if (checking || (loading && !data)) return <PageLoader />

  const setSent = (clientId: string, channel: Send['channel'], on: boolean) =>
    setSends((s) =>
      on
        ? [...s.filter((x) => !(x.client_id === clientId && x.channel === channel)), { client_id: clientId, channel, sent_at: new Date().toISOString() }]
        : s.filter((x) => !(x.client_id === clientId && x.channel === channel))
    )

  const fail = (clientId: string, msg: string) => setCardError((e) => ({ ...e, [clientId]: msg }))
  const clearFail = (clientId: string) =>
    setCardError((e) => {
      const next = { ...e }
      delete next[clientId]
      return next
    })

  // Copy = sent on WhatsApp (tap the chip to undo if you didn't send it)
  const copy = async (r: WeeklyReport) => {
    clearFail(r.clientId)
    try {
      await navigator.clipboard.writeText(whatsappText(r))
      setCopied(r.clientId)
      setTimeout(() => setCopied((c) => (c === r.clientId ? null : c)), 2000)
    } catch {
      fail(r.clientId, 'Could not copy — select the message text and copy it manually.')
      return
    }
    if (data?.setupNeeded || sentOn(r.clientId, 'whatsapp')) return
    setSent(r.clientId, 'whatsapp', true)
    postJson({ action: 'mark', clientId: r.clientId, period, channel: 'whatsapp', tier: r.tier }).catch((err: Error) => {
      setSent(r.clientId, 'whatsapp', false)
      fail(r.clientId, err.message)
    })
  }

  const copyBoard = async () => {
    if (!data) return
    try {
      await navigator.clipboard.writeText(leaderboardText(data.leaderboard, data.weekStart, data.weekEnd))
      setCopied('__board')
      setTimeout(() => setCopied((c) => (c === '__board' ? null : c)), 2000)
    } catch {
      setBoardOpen(true)
    }
  }

  const toggleWhatsapp = async (r: WeeklyReport) => {
    const on = !sentOn(r.clientId, 'whatsapp')
    clearFail(r.clientId)
    setSent(r.clientId, 'whatsapp', on)
    try {
      await postJson({ action: on ? 'mark' : 'unmark', clientId: r.clientId, period, channel: 'whatsapp', tier: r.tier })
    } catch (err) {
      setSent(r.clientId, 'whatsapp', !on)
      fail(r.clientId, (err as Error).message)
    }
  }

  const email = async (r: WeeklyReport, force = false) => {
    clearFail(r.clientId)
    setBusy(r.clientId)
    try {
      await postJson({ action: 'email', clientId: r.clientId, period, force })
      setSent(r.clientId, 'email', true)
      return true
    } catch (err) {
      fail(r.clientId, (err as Error).message)
      return false
    } finally {
      setBusy(null)
    }
  }

  const emailable = reports.filter((r) => r.email && r.tier && !sentOn(r.clientId, 'email'))
  const emailAll = async () => {
    if (!emailable.length) return
    if (!confirm(`Email the weekly report to ${emailable.length} client${emailable.length === 1 ? '' : 's'}?`)) return
    setBulk({ done: 0, total: emailable.length })
    for (let i = 0; i < emailable.length; i++) {
      await email(emailable[i])
      setBulk({ done: i + 1, total: emailable.length })
      await new Promise((res) => setTimeout(res, 600)) // stay under Resend's rate limit
    }
    setBulk(null)
  }

  const counts = { green: 0, amber: 0, red: 0 } as Record<ReportTier, number>
  reports.forEach((r) => r.tier && counts[r.tier]++)
  const whatsappSent = reports.filter((r) => sentOn(r.clientId, 'whatsapp')).length
  const emailSent = reports.filter((r) => sentOn(r.clientId, 'email')).length

  return (
    <CoachShell
      title="Sunday reports"
      subtitle={data ? `${rangeLabel(data.weekStart, data.weekEnd)} · WhatsApp ${whatsappSent}/${reports.length} · Email ${emailSent}/${reports.length}` : undefined}
      tabs={TABS}
      activeTab={period}
      onTab={(k) => {
        if (k === period) return
        setLoading(true)
        setPeriod(k as ReportPeriod)
      }}
      width="max-w-3xl"
    >
      <div className={`flex flex-col gap-3 transition-opacity ${loading ? 'opacity-50 pointer-events-none' : ''}`}>
        {error && <div className="bg-red-50 border border-red-200 text-[#B91C1C] text-sm rounded-xl px-4 py-3">{error}</div>}

        {data?.setupNeeded && (
          <div className="bg-amber-50 border border-amber-200 text-amber-900 text-sm rounded-xl px-4 py-3">
            One-time setup: run <code className="font-mono">supabase/weekly_reports.sql</code> in the Supabase SQL Editor so the app can remember who you&apos;ve sent reports to. Copying works already.
          </div>
        )}

        {/* Community leaderboard — for the group with all 1:1 clients */}
        {data && (
          <div className="bg-[#1a1f3a] rounded-2xl p-4 text-white">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="min-w-0">
                <p className="text-[16px] font-bold">🏆 Community leaderboard</p>
                <p className="text-[13px] text-white/60 mt-0.5">
                  For the 1:1 community group · first name + initial · hidden clients left out
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={copyBoard}
                  disabled={!!data.leaderboardError}
                  className="text-sm font-semibold px-4 min-h-10 rounded-full bg-[#00D4E8] text-[#1a1f3a] disabled:opacity-40"
                >
                  {copied === '__board' ? 'Copied ✓' : 'Copy for group'}
                </button>
                <button onClick={() => setBoardOpen(!boardOpen)} className="text-sm text-[#00D4E8] px-2 min-h-10">
                  {boardOpen ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>
            {data.leaderboardError && (
              <p className="text-[13px] text-[#FCA5A5] mt-2">Leaderboard couldn&apos;t load: {data.leaderboardError}</p>
            )}
            {boardOpen && !data.leaderboardError && (
              <pre className="mt-3 whitespace-pre-wrap break-words font-sans text-[14px] leading-relaxed bg-white/5 rounded-xl p-3 select-text">
                {leaderboardText(data.leaderboard, data.weekStart, data.weekEnd)}
              </pre>
            )}
          </div>
        )}

        {/* Summary + bulk email */}
        <div className="bg-white rounded-2xl px-4 py-3 flex items-center justify-between gap-3 flex-wrap" style={{ boxShadow: '0 0 0 1px rgba(15,23,42,0.04)' }}>
          <div className="flex items-center gap-4 text-[15px] font-semibold">
            <span>🔴 {counts.red}</span>
            <span>🟡 {counts.amber}</span>
            <span>🟢 {counts.green}</span>
          </div>
          <button
            onClick={emailAll}
            disabled={!!bulk || !!busy || !emailable.length || !!data?.setupNeeded}
            className="text-sm font-semibold px-4 min-h-10 rounded-full bg-[#007A8A] text-white disabled:opacity-40"
          >
            {bulk ? `Emailing ${bulk.done}/${bulk.total}…` : emailable.length ? `Email all (${emailable.length})` : 'All emailed ✓'}
          </button>
        </div>

        {period === 'week' && (
          <p className="text-xs text-[#64748b] px-1">
            Counts days up to yesterday, plus today once the client has checked in. Send on Sunday evening for the full week, or use Last week on Monday.
          </p>
        )}

        {reports.map((r) => {
          const wa = sentOn(r.clientId, 'whatsapp')
          const em = sentOn(r.clientId, 'email')
          const isOpen = open === r.clientId
          return (
            <div key={r.clientId} className="bg-white rounded-2xl p-4" style={{ boxShadow: '0 0 0 1px rgba(15,23,42,0.04)' }}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <button onClick={() => go(`/coach/dashboard/client/${r.clientId}`)} className="text-[16px] font-bold text-[#0f172a] hover:underline text-left">
                    {r.fullName}
                  </button>
                  <p className="text-[13px] text-[#64748b] mt-0.5">
                    {r.daysCounted ? `${r.checkins}/${r.daysCounted} check-ins` : 'No days yet'}
                    {r.missedDates.length > 0 && ` · missed ${r.missedDates.length}`}
                    {!r.weeklyCheckinDone && ' · no weekly check-in'}
                    {r.supportRequests > 0 && ` · 🆘 ${r.supportRequests}`}
                  </p>
                </div>
                {r.tier && (
                  <span className={`text-xs font-bold px-2.5 py-1 rounded-full whitespace-nowrap ${TIER_STYLE[r.tier]}`}>
                    {TIER_DOT[r.tier]} {TIER_LABEL[r.tier]}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 mt-3 flex-wrap">
                <button
                  onClick={() => copy(r)}
                  className="text-sm font-semibold px-4 min-h-10 rounded-full bg-[#16A34A] text-white"
                >
                  {copied === r.clientId ? 'Copied ✓' : 'Copy WhatsApp'}
                </button>
                <button
                  onClick={() => email(r, em)}
                  disabled={!r.email || busy === r.clientId || !!bulk || !!data?.setupNeeded}
                  title={r.email || 'No email address on file'}
                  className="text-sm font-semibold px-4 min-h-10 rounded-full border border-[#e2e8f0] text-[#0f172a] disabled:opacity-40"
                >
                  {busy === r.clientId ? 'Sending…' : !r.email ? 'No email' : em ? 'Email again' : 'Email'}
                </button>
                <button onClick={() => setOpen(isOpen ? null : r.clientId)} className="text-sm text-[#007A8A] px-2 min-h-10">
                  {isOpen ? 'Hide message' : 'Show message'}
                </button>
                <div className="ml-auto flex gap-1.5">
                  <button
                    onClick={() => toggleWhatsapp(r)}
                    disabled={!!data?.setupNeeded}
                    title="Tap to toggle"
                    className={`text-xs px-2.5 py-1 rounded-full ${wa ? 'bg-[#DCFCE7] text-[#15803D]' : 'bg-[#F1F5F9] text-[#94a3b8]'}`}
                  >
                    WhatsApp {wa ? '✓' : '–'}
                  </button>
                  <span className={`text-xs px-2.5 py-1 rounded-full ${em ? 'bg-[#DCFCE7] text-[#15803D]' : 'bg-[#F1F5F9] text-[#94a3b8]'}`}>
                    Email {em ? '✓' : '–'}
                  </span>
                </div>
              </div>

              {cardError[r.clientId] && <p className="text-[13px] text-[#B91C1C] mt-2">{cardError[r.clientId]}</p>}

              {isOpen && (
                <pre className="mt-3 whitespace-pre-wrap break-words font-sans text-[14px] leading-relaxed text-[#0f172a] bg-[#F8FAFC] rounded-xl p-3 select-text">
                  {whatsappText(r)}
                </pre>
              )}
            </div>
          )
        })}

        {reports.length === 0 && !error && <p className="text-center text-[#94a3b8] py-10">No active clients</p>}
      </div>
    </CoachShell>
  )
}
