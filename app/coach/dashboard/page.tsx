'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { NeedsYouPanel } from '@/components/dashboard/NeedsYouPanel'
import type { ClientNeed } from '@/lib/coach/needsYou'
import { RenewalsPanel } from '@/components/dashboard/RenewalsPanel'
import { ReferralMomentsPanel } from '@/components/dashboard/ReferralMomentsPanel'
import { CallNotesInbox } from '@/components/dashboard/CallNotesInbox'
import { UpcomingCallsPanel } from '@/components/dashboard/UpcomingCallsPanel'
import { YesterdayPanel } from '@/components/dashboard/YesterdayPanel'
import { TodayBox, useTodayStatuses, type TodayTab } from '@/components/dashboard/TodayBox'
import { useClients, ClientSummary } from '@/hooks/useClients'
import { useMessaged } from '@/hooks/useMessaged'
import { ClientList } from '@/components/dashboard/ClientList'
import { DetailPanel } from '@/components/dashboard/DetailPanel'
import { PageLoader } from '@/components/ui/PageLoader'
import { useAuthGuard } from '@/hooks/useAuthGuard'
import { go } from '@/lib/ui/navigate'
import { Icon, type IconName } from '@/components/ui/Icon'

const TOOLS: { href: string; icon: IconName; label: string; color: string }[] = [
  { href: '/coach/dashboard/daily', icon: 'clipboard', label: 'Daily check-ins', color: '#007A8A' },
  { href: '/coach/dashboard/reports', icon: 'chart', label: 'Sunday reports', color: '#DC2626' },
  { href: '/coach/dashboard/workouts', icon: 'dumbbell', label: 'Workouts', color: '#4a7fd4' },
  { href: '/coach/dashboard/nutrition', icon: 'leaf', label: 'Nutrition', color: '#16A34A' },
  { href: '/plate', icon: 'plate', label: 'PEAK Plate', color: '#D97706' },
  { href: '/coach/dashboard/content', icon: 'book', label: 'Courses & audios', color: '#7C3AED' },
  { href: '/coach/dashboard/ideas', icon: 'bulb', label: 'PEAK Ideas', color: '#CA8A04' },
  { href: '/coach/dashboard/referrals', icon: 'heart', label: 'Referrals', color: '#DB2777' },
  { href: '/coach/dashboard/blueprint-calculator', icon: 'calculator', label: 'Blueprint calc', color: '#1a1f3a' },
]

const PHASE_COLORS: Record<string, string> = {
  Onboarding: '#f59e0b',
  Adaptation: '#4a7fd4',
  Building: '#00D4E8',
  Performance: '#22c55e',
  Maintenance: '#a855f7',
}


type PhoneTab = 'today' | 'clients' | 'tools'

function readSession(key: string): string | null {
  try { return typeof window === 'undefined' ? null : sessionStorage.getItem(key) } catch { return null }
}
function writeSession(key: string, value: string | null) {
  try { if (value) sessionStorage.setItem(key, value) } catch {}
}

export default function DashboardPage() {

  const { checking } = useAuthGuard('coach')

  const { clients, loading, error, flagClient, saveNotes, setClientStatus } = useClients()
  const [selected, setSelected] = useState<ClientSummary | null>(null)
  const [needs, setNeeds] = useState<{ today: string; needs: ClientNeed[]; synced?: boolean; messaged?: string[] } | null>(null)

  // Automatic risk score (lib/coach/needsYou.ts), refreshed after a manual flag
  const loadNeeds = useCallback(() => {
    fetch('/api/coach/needs-you')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j?.needs) setNeeds(j) })
      .catch(() => {})
  }, [])
  useEffect(() => { if (!checking) loadNeeds() }, [checking, loadNeeds])
  // Coming back to the tab (or from the phone to the laptop) picks up
  // ticks made on the other device
  useEffect(() => {
    if (checking) return
    const onVisible = () => { if (document.visibilityState === 'visible') loadNeeds() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [checking, loadNeeds])
  const { messaged, mark: markMessaged } = useMessaged(needs?.today ?? null, needs ? { synced: !!needs.synced, messaged: needs.messaged || [] } : null)

  // The list and counts show the automatic tier; the detail panel keeps the
  // coach's own flag, which feeds into the score
  const tierBy = useMemo(() => new Map((needs?.needs || []).map((n) => [n.clientId, n.tier])), [needs])
  const listClients = useMemo(
    () => clients.map((c) => ({ ...c, risk_status: tierBy.get(c.id) ?? c.risk_status })),
    [clients, tierBy]
  )
  // Today box tab and the phone's bottom tab, kept for this browser session
  // so coming back from a tool lands where you were
  const [todayTab, setTodayTab] = useState<TodayTab | null>(() => readSession('gfm-coach-today-tab') as TodayTab | null)
  const [phoneTab, setPhoneTab] = useState<PhoneTab>(() => (readSession('gfm-coach-phone-tab') as PhoneTab) || 'today')
  useEffect(() => { writeSession('gfm-coach-today-tab', todayTab) }, [todayTab])
  useEffect(() => { writeSession('gfm-coach-phone-tab', phoneTab) }, [phoneTab])
  const [todayCollapsed, setTodayCollapsed] = useState(() => readSession('gfm-coach-today-collapsed') === '1')
  useEffect(() => { writeSession('gfm-coach-today-collapsed', todayCollapsed ? '1' : '0') }, [todayCollapsed])
  const [toolsOpen, setToolsOpen] = useState(false)
  const { statuses, setters } = useTodayStatuses()

  // The 7 am brief opens /coach/dashboard?tab=yesterday
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('tab')
    if (t !== 'yesterday') return
    setTodayTab('yesterday') // eslint-disable-line react-hooks/set-state-in-effect
    setTodayCollapsed(false)
    setPhoneTab('today')
    window.history.replaceState(null, '', window.location.pathname)
  }, [])

  // Needs you: the panel shows a list of amber/red clients (or "all on track")
  // Needs you counts down as he messages people: badge = still to message
  const needList = useMemo(() => (needs?.needs || []).filter((n) => n.tier !== 'green'), [needs])
  const needCount = needList.filter((n) => !messaged.includes(n.clientId)).length
  const allMessaged = needList.length > 0 && needCount === 0
  useEffect(() => { if (needs) setters.needs({ count: needCount, show: true }) }, [needs, needCount, setters])

  const onFlag = async (id: string, risk: 'green' | 'amber' | 'red') => {
    await flagClient(id, risk)
    loadNeeds()
  }

  if (checking) return <PageLoader />

  const activeClients = listClients.filter((c) => (c.status || 'active') === 'active')
  const atRisk = activeClients.filter((c) => c.risk_status === 'red').length
  const phaseCounts = ['Onboarding', 'Adaptation', 'Building', 'Performance', 'Maintenance']
    .map((phase) => ({ phase, count: activeClients.filter((c) => c.phase === phase).length, color: PHASE_COLORS[phase] }))
    .filter((p) => p.count > 0)

  if (loading) return <PageLoader />

  if (error) {
    return (
      <div className="min-h-screen bg-[#F2F4F7] flex items-center justify-center px-6">
        <p className="text-base text-[#B91C1C] bg-[#FEF2F2] rounded-2xl px-4 py-3">Error: {error}</p>
      </div>
    )
  }

  const hour = Number(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', hour12: false }))
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const today = new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long' })

  // Phones show one tab at a time (and only the open client when one is
  // selected); from md up everything is on one page.
  const onPhone = (t: PhoneTab, display = 'block') => (!selected && phoneTab === t ? display : 'hidden') + ` md:${display}`

  const openTab = (t: TodayTab) => { setTodayTab(t); setTodayCollapsed(false); setPhoneTab('today'); setSelected(null) }
  const showClients = () => {
    setPhoneTab('clients')
    setSelected(null)
    document.getElementById('clients')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const numbers: { label: string; value: number | string | null; color: string; onClick: () => void }[] = [
    { label: 'Active', value: activeClients.length, color: '#0f172a', onClick: showClients },
    { label: allMessaged ? 'All done' : needList.length > needCount ? 'To message' : 'Need you', value: needs ? (allMessaged ? '✓' : needCount) : null, color: needCount ? '#DC2626' : '#16A34A', onClick: () => openTab('needs') },
    { label: 'Calls', value: statuses.calls?.count ?? null, color: '#2563EB', onClick: () => openTab('calls') },
    { label: 'Renewals', value: statuses.renewals?.count ?? 0, color: statuses.renewals?.count ? '#D97706' : '#94a3b8', onClick: () => openTab('renewals') },
  ]

  const toolGrid = (onPick?: () => void) => (
    <div className="grid grid-cols-3 gap-2">
      {TOOLS.map((t) => (
        <button
          key={t.href}
          type="button"
          onClick={() => { onPick?.(); go(t.href) }}
          className="flex flex-col items-center justify-center gap-1.5 rounded-2xl bg-white px-2 py-3.5 text-center hover:bg-[#F8FAFC] transition-colors min-h-[92px]"
          style={{ boxShadow: '0 0 0 1px rgba(15,23,42,0.06)' }}
        >
          <span className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: `${t.color}1A`, color: t.color }}>
            <Icon name={t.icon} size={21} />
          </span>
          <span className="text-[13px] font-semibold leading-tight">{t.label}</span>
        </button>
      ))}
    </div>
  )

  return (
    <div className="min-h-screen bg-[#F2F4F7] text-[#0f172a]">
      <div className="max-w-7xl mx-auto px-3 md:px-6 pt-4 md:py-6 flex flex-col gap-3 md:gap-4" style={{ paddingBottom: 'calc(84px + env(safe-area-inset-bottom))' }}>

        {/* Desktop header: greeting, at-risk count, Tools menu */}
        <div className="hidden md:flex rounded-3xl bg-[#1a1f3a] px-6 py-4 items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <img src="/logo.png" alt="" className="w-11 h-11 object-contain flex-shrink-0" />
            <div className="min-w-0">
              <p className="m-0 text-xs font-bold tracking-[0.12em] uppercase text-[#00D4E8]">Coach dashboard · {today}</p>
              <h1 className="m-0 mt-0.5 text-white text-[24px] leading-tight font-bold tracking-tight">{greeting}, Mohit.</h1>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            {atRisk > 0 && (
              <button type="button" onClick={() => openTab('needs')} className="flex items-center gap-1.5 text-sm font-semibold px-3 py-1.5 rounded-full whitespace-nowrap bg-[#EF4444]/15 text-[#FCA5A5]">
                <Icon name="alert" size={16} />{atRisk} at risk
              </button>
            )}
            <div className="relative">
              <button
                type="button"
                onClick={() => setToolsOpen((o) => !o)}
                aria-expanded={toolsOpen}
                className="flex items-center gap-2 min-h-10 px-4 rounded-full text-[15px] font-semibold text-white bg-white/10 hover:bg-white/15"
              >
                <Icon name="grid" size={17} />Tools
              </button>
              {toolsOpen && (
                <>
                  <button type="button" aria-label="Close tools" className="fixed inset-0 z-30 cursor-default" onClick={() => setToolsOpen(false)} />
                  <div className="absolute right-0 top-12 z-40 w-[26rem] bg-[#F2F4F7] rounded-3xl p-3 shadow-2xl">
                    {toolGrid(() => setToolsOpen(false))}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Phone header: slim greeting */}
        <div className={`${onPhone('today')} md:hidden px-1 pt-1`}>
          <p className="m-0 text-[13px] font-semibold text-[#64748b]">{today}</p>
          <h1 className="m-0 text-[28px] leading-tight font-bold tracking-tight">{greeting}, Mohit</h1>
        </div>

        {/* The four numbers. Tap one to open its list. */}
        <div className={`${onPhone('today', 'grid')} grid-cols-4 gap-2`}>
          {numbers.map((n) => (
            <button
              key={n.label}
              type="button"
              onClick={n.onClick}
              className="bg-white rounded-2xl px-3 py-3 md:px-4 text-left hover:shadow-md transition-shadow"
              style={{ boxShadow: '0 0 0 1px rgba(15,23,42,0.04)' }}
            >
              <div className="text-[24px] md:text-[26px] leading-none font-extrabold tracking-tight" style={{ color: n.color }}>{n.value ?? '–'}</div>
              <div className="mt-1.5 text-[12px] md:text-[13px] font-medium text-[#64748b] whitespace-nowrap">{n.label}</div>
            </button>
          ))}
        </div>

        {/* Today: one tabbed box for everything that needs action */}
        <div className={onPhone('today')}>
          <TodayBox
            tab={todayTab}
            onTab={setTodayTab}
            collapsed={todayCollapsed}
            onCollapsed={setTodayCollapsed}
            statuses={statuses}
            panels={{
              yesterday: <YesterdayPanel onStatus={setters.yesterday} />,
              needs: <NeedsYouPanel needs={needs?.needs ?? null} messaged={messaged} onMessaged={markMessaged} />,
              calls: <UpcomingCallsPanel clients={clients} onStatus={setters.calls} />,
              renewals: <RenewalsPanel onStatus={setters.renewals} />,
              referrals: <ReferralMomentsPanel onStatus={setters.referrals} />,
              notes: <CallNotesInbox clients={clients} onStatus={setters.notes} />,
            }}
          />
        </div>

        {/* Phone: Tools tab */}
        <div className={`${onPhone('tools')} md:hidden`}>
          <h1 className="m-0 px-1 pt-1 pb-3 text-[28px] leading-tight font-bold tracking-tight">Tools</h1>
          {toolGrid()}
        </div>

        {/* Clients: list + profile. Phones show one pane at a time: the list,
            or the selected client full-screen with a back button. */}
        <div id="clients" className={`${selected || phoneTab === 'clients' ? 'flex' : 'hidden md:flex'} gap-4 items-start scroll-mt-4`}>

          <div
            className={`${selected ? 'hidden md:flex' : 'flex'} w-full md:w-80 flex-shrink-0 flex-col bg-white rounded-3xl overflow-hidden md:sticky md:top-4 md:h-[calc(100vh-2rem)]`}
            style={{ boxShadow: '0 0 0 1px rgba(15,23,42,0.04)' }}
          >
            <div className="px-4 pt-4 pb-1 flex flex-col gap-1.5">
              <div className="flex items-center gap-2">
                <Icon name="users" size={18} />
                <span className="text-[17px] font-bold">Clients</span>
                <span className="text-[13px] font-medium text-[#64748b]">{activeClients.length} active</span>
              </div>
              {phaseCounts.length > 0 && (
                <div className="flex items-center gap-x-3 gap-y-1 flex-wrap">
                  {phaseCounts.map(({ phase, count, color }) => (
                    <span key={phase} className="flex items-center gap-1 text-[12px] text-[#64748b]">
                      <span className="w-1.5 h-1.5 rounded-full" style={{ background: color }} />
                      <b className="text-[#0f172a]">{count}</b> {phase}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <div className="flex-1 min-h-0 flex flex-col">
            <ClientList
              clients={listClients}
              selectedId={selected?.id || null}
              onSelect={(c) => { setSelected(clients.find((x) => x.id === c.id) || c); window.scrollTo(0, 0) }}
              onStatusChange={setClientStatus}
            />
            </div>
          </div>

          <div
            className={`${selected ? 'flex' : 'hidden md:flex'} flex-1 min-w-0 flex-col bg-white rounded-3xl overflow-hidden md:sticky md:top-4 md:h-[calc(100vh-2rem)]`}
            style={{ boxShadow: '0 0 0 1px rgba(15,23,42,0.04)' }}
          >
            {selected && (
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="md:hidden flex items-center gap-1 min-h-12 px-3 text-[17px] font-medium text-[#007A8A] border-b border-[#E5E7EB] bg-white sticky top-0 z-10"
              >
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
                All clients
              </button>
            )}
            <div className="flex-1 min-h-0">
              <DetailPanel
                client={selected}
                onFlag={onFlag}
                onSaveNotes={saveNotes}
              />
            </div>
          </div>

        </div>
      </div>

      {/* Phone tab bar: Today · Clients · Tools */}
      <nav
        aria-label="Coach"
        className="md:hidden fixed inset-x-0 bottom-0 z-40 border-t border-[#E5E7EB]"
        style={{ background: 'rgba(255,255,255,0.94)', backdropFilter: 'saturate(180%) blur(16px)', WebkitBackdropFilter: 'saturate(180%) blur(16px)', paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="flex" style={{ height: 64 }}>
          {([
            { key: 'today', label: 'Today', icon: 'sun', badge: needCount },
            { key: 'clients', label: 'Clients', icon: 'users', badge: 0 },
            { key: 'tools', label: 'Tools', icon: 'grid', badge: 0 },
          ] as { key: PhoneTab; label: string; icon: IconName; badge: number }[]).map((t) => {
            const on = phoneTab === t.key && !(selected && t.key !== 'clients')
            return (
              <button
                key={t.key}
                type="button"
                aria-current={on ? 'page' : undefined}
                onClick={() => { setPhoneTab(t.key); setSelected(null); window.scrollTo(0, 0) }}
                className="flex-1 flex flex-col items-center justify-center gap-0.5 relative"
                style={{ color: on ? '#007A8A' : '#64748b' }}
              >
                <span className="relative">
                  <Icon name={t.icon} size={25} strokeWidth={on ? 2.2 : 2} />
                  {t.badge > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#DC2626] text-white text-[11px] font-bold flex items-center justify-center">{t.badge}</span>
                  )}
                </span>
                <span className="text-[11px]" style={{ fontWeight: on ? 600 : 500 }}>{t.label}</span>
              </button>
            )
          })}
        </div>
      </nav>
    </div>
  )
}
