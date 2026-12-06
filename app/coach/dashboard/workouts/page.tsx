'use client'

import { CoachShell } from '@/components/layout/CoachShell'
import { useState } from 'react'
import { useAuthGuard } from '@/hooks/useAuthGuard'
import { PageLoader } from '@/components/ui/PageLoader'
import { PlansList } from '@/components/workouts/coach/PlansList'
import { LibraryManager } from '@/components/workouts/coach/LibraryManager'
import { SessionLibrary } from '@/components/workouts/coach/SessionLibrary'

type Tab = 'plans' | 'sessions' | 'library'

export default function CoachWorkoutsPage() {
  const { checking } = useAuthGuard('coach')
  const [tab, setTab] = useState<Tab>(() => {
    const t = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('tab') : null
    return t === 'library' || t === 'sessions' ? t : 'plans'
  })

  if (checking) return <PageLoader />

  return (
    <CoachShell
      title="Workouts"
      subtitle="Build plans, reuse templates and sessions, manage the exercise library."
      tabs={[{ key: 'plans', label: 'Plans' }, { key: 'sessions', label: 'Session library' }, { key: 'library', label: 'Exercise library' }]}
      activeTab={tab}
      onTab={(k) => {
        setTab(k as typeof tab)
        window.history.replaceState(null, '', k === 'plans' ? window.location.pathname : `?tab=${k}`)
      }}
    >
      <div className="py-2">
        {tab === 'plans' ? <PlansList /> : tab === 'sessions' ? <SessionLibrary /> : <LibraryManager />}
      </div>
    </CoachShell>
  )
}
