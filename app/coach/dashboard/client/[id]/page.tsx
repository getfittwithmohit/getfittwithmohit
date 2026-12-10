'use client'

import { toast } from '@/lib/ui/feedback'
import { useEffect, useState } from 'react'
import { subscriptionEndDate, weeksToCover } from '@/lib/utils/subscription'
import { formatDayLabel } from '@/lib/utils/istDate'
import { DailyHistory } from '@/components/coach/DailyHistory'
import { ClientWorkouts } from '@/components/coach/ClientWorkouts'
import { ClientPhotos } from '@/components/coach/ClientPhotos'
import { ClientBrief } from '@/components/coach/ClientBrief'
import { CallDrafts, type CallDraft } from '@/components/coach/CallDrafts'
import { ClientNutrition } from '@/components/nutrition/coach/ClientNutrition'
import { useParams } from 'next/navigation'
import { useAuthGuard } from '@/hooks/useAuthGuard'
import { PageLoader } from '@/components/ui/PageLoader'
import { Icon } from '@/components/ui/Icon'
import {
  getClientProgress,
  getThisWeekCheckinStatus,
  calcCheckinStreak,
  calcWorkoutStreak,
  calcTransformation,
} from '@/lib/supabase/queries/clients'
import { StatusCards } from '@/components/dashboard/StatusBadges'
import { StreaksPanel } from '@/components/progress/StreaksPanel'
import { BodyChart } from '@/components/progress/BodyChart'
import { TrendCharts } from '@/components/progress/TrendCharts'
import { supabase } from '@/lib/supabase/client'
import { getTransformationReport, TransformationReportData } from '@/lib/supabase/queries/transformationReport'
import { TransformationReport } from '@/components/reports/TransformationReport'
import { FitnessRadar } from '@/components/assessment/FitnessRadar'
import { assessedDate, formatResult } from '@/lib/assessment/progress'
import { BlueprintCard } from '@/components/blueprint/BlueprintCard'
import { generateBlueprint, isHeightPlausible, totalToFeetInches, feetInchesToTotal, formatHeight } from '@/lib/utils/blueprint'
import { calcWHtR } from '@/lib/utils/whtr'
import { WHtRCard } from '@/components/blueprint/WHtRCard'
import { WHtRTrendChart } from '@/components/progress/WHtRTrendChart'
import { calcCurrentWeek } from '@/lib/supabase/queries/clients'
import { getClientBreaks } from '@/lib/supabase/queries/breaks'
import { isOnBreak, type ClientBreak } from '@/lib/utils/programmeWeek'
import { ClientBreaks } from '@/components/coach/ClientBreaks'

type Tab = 'brief' | 'progress' | 'edit' | 'calls' | 'report' | 'checkins' | 'daily' | 'workouts' | 'nutrition' | 'photos'

// Five tabs; Progress and Plan open a second row with their views.
const TAB_GROUPS: { label: string; tabs: { key: Tab; label: string }[] }[] = [
  { label: 'Brief', tabs: [{ key: 'brief', label: 'Brief' }] },
  {
    label: 'Progress',
    tabs: [
      { key: 'progress', label: 'Overview' },
      { key: 'daily', label: 'Daily' },
      { key: 'checkins', label: 'Weekly' },
      { key: 'photos', label: 'Photos' },
      { key: 'report', label: 'Report' },
    ],
  },
  { label: 'Plan', tabs: [{ key: 'workouts', label: 'Workouts' }, { key: 'nutrition', label: 'Nutrition' }] },
  { label: 'Calls', tabs: [{ key: 'calls', label: 'Calls' }] },
  { label: 'Profile', tabs: [{ key: 'edit', label: 'Profile' }] },
]

const FEET_OPTIONS = [3, 4, 5, 6, 7]
const INCH_OPTIONS = Array.from({ length: 12 }, (_, i) => i)

function calcAge(dob: string): number {
  const birth = new Date(dob)
  const today = new Date()
  let age = today.getFullYear() - birth.getFullYear()
  const monthDiff = today.getMonth() - birth.getMonth()
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
    age--
  }
  return age
}

function formatVal(v: any): string {
  if (v === null || v === undefined || v === '') return '—'
  if (Array.isArray(v)) return v.join(', ') || '—'
  if (typeof v === 'boolean') return v ? 'Yes' : 'No'
  return String(v)
}

const PHASES = ['Onboarding', 'Adaptation', 'Building', 'Performance', 'Maintenance']
const RISK_OPTIONS = [
  { value: 'green', label: '🟢 On Track' },
  { value: 'amber', label: '🟡 Needs Attention' },
  { value: 'red', label: '🔴 At Risk' },
]

function InfoSection({ title, data }: { title: string; data: Record<string, any> }) {
  const entries = Object.entries(data).filter(
    ([k, v]) => v !== null && v !== undefined && v !== '' && k !== 'id' && k !== 'client_id' && k !== 'created_at' && k !== 'updated_at'
  )
  if (!entries.length) return null
  return (
    <div className="bg-white rounded-3xl shadow-[0_0_0_1px_rgba(15,23,42,0.05)] p-6 mb-4">
      <p className="text-xs font-bold text-[#475569] uppercase tracking-[0.12em] mb-4">{title}</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
        {entries.map(([key, value]) => (
          <div key={key}>
            <p className="text-xs text-[#94a3b8] mb-0.5 capitalize">
              {key.replace(/_/g, ' ')}
            </p>
            <p className="text-sm text-[#0f172a] leading-relaxed">
              {Array.isArray(value)
                ? value.join(', ') || '—'
                : typeof value === 'boolean'
                  ? value ? 'Yes' : 'No'
                  : String(value) || '—'
              }
            </p>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function ClientProgressPage() {
  const { checking } = useAuthGuard('coach')
  const params = useParams()
  const clientId = params.id as string

  const [loading, setLoading] = useState(true)
  const [progressData, setProgressData] = useState<any>(null)
  const [breaks, setBreaks] = useState<ClientBreak[]>([])
  const [reloadKey, setReloadKey] = useState(0)
  // ?tab=calls (from the dashboard's call-notes inbox) opens that tab directly.
  const [tab, setTab] = useState<Tab>(() => {
    if (typeof window === 'undefined') return 'progress'
    const t = new URLSearchParams(window.location.search).get('tab')
    return t === 'calls' || t === 'brief' || t === 'nutrition' ? t : 'progress'
  })
  const [expandedCheckin, setExpandedCheckin] = useState<string | null>(null)

  // Edit form state
  const [editData, setEditData] = useState<any>(null)
  const [bodyMetrics, setBodyMetrics] = useState<any>(null)
  // null = no height saved yet — never pre-fill a fake height (it looked saved when it wasn't)
  const [heightFeet, setHeightFeet] = useState<number | null>(null)
  const [heightInch, setHeightInch] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveSuccess, setSaveSuccess] = useState(false)

  // Weekly Calls tab state
  const [calls, setCalls] = useState<any[]>([])
  const [callsLoading, setCallsLoading] = useState(false)
  const [editingWeek, setEditingWeek] = useState<number | null>(null)
  const [callForm, setCallForm] = useState({
    status: 'completed' as 'completed' | 'missed' | 'rescheduled' | 'pending',
    discussed: '',
    changes: '',
    next_focus: '',
    share_focus: false,
  })
  const [savingCall, setSavingCall] = useState(false)
  // The call-notes draft (Fathom / pasted transcript) the open form was filled from
  const [activeDraft, setActiveDraft] = useState<{ id: string; week: number } | null>(null)
  const [draftsKey, setDraftsKey] = useState(0)

  // Report tab state
  const [reportData, setReportData] = useState<TransformationReportData | null>(null)
  const [reportLoading, setReportLoading] = useState(false)

  // Export modal state
  const [exportOpen, setExportOpen] = useState(false)

  // Opening a tab also loads what it needs the first time
  const openTab = (t: Tab) => {
    setTab(t)
    if (t === 'calls' && calls.length === 0) loadCalls()
    if (t === 'report' && !reportData) loadReport()
  }

  const loadReport = async () => {
    setReportLoading(true)
    try {
      const data = await getTransformationReport(clientId)
      setReportData(data)
    } catch (err) {
      console.error('Failed to load report:', err)
    } finally {
      setReportLoading(false)
    }
  }

  useEffect(() => {
    if (!clientId) return
    getClientBreaks(clientId).then(setBreaks).catch(() => setBreaks([]))
    getClientProgress(clientId).then((data) => {
      setProgressData(data)
      setLoading(false)
      // Opened straight on the Calls tab (?tab=calls): load the call list too
      if (new URLSearchParams(window.location.search).get('tab') === 'calls') {
        setCallsLoading(true)
        fetch(`/api/review-calls/list?clientId=${clientId}`)
          .then((r) => r.json())
          .then((d) => setCalls(d.calls || []))
          .catch(() => {})
          .finally(() => setCallsLoading(false))
      }

      setEditData({
        full_name: data.client?.full_name || '',
        email: data.client?.email || '',
        phone: data.client?.phone || '',
        gender: data.client?.gender || '',
        city: data.client?.city || '',
        occupation: data.client?.occupation || '',
        date_of_birth: data.client?.date_of_birth || '',
        phase: data.client?.phase || 'Onboarding',
        risk_status: data.client?.risk_status || 'green',
        start_date: data.client?.start_date || '',
        current_week: data.client?.current_week || 1,
        program_duration_weeks: data.client?.program_duration_weeks || 12,
        subscription_end_date: data.client?.subscription_end_date || '',
      })

      const metrics = data.client?.body_metrics?.[0] || {}
      setBodyMetrics({
        weight_kg: metrics.weight_kg || '',
        height_inches: metrics.height_inches || '',
        waist_inches: metrics.waist_inches || '',
        chest_inches: metrics.chest_inches || '',
        hip_inches: metrics.hip_inches || '',
        target_weight_kg: metrics.target_weight_kg || '',
        primary_goal: metrics.primary_goal || '',
      })

      if (metrics.height_inches) {
        const { feet, inches } = totalToFeetInches(parseFloat(metrics.height_inches))
        setHeightFeet(feet)
        setHeightInch(inches)
      }
    })
  }, [clientId, reloadKey])

  const loadCalls = async () => {
    setCallsLoading(true)
    try {
      const res = await fetch(`/api/review-calls/list?clientId=${clientId}`)
      const data = await res.json()
      setCalls(data.calls || [])
    } catch (err) {
      console.error('Failed to load calls:', err)
    } finally {
      setCallsLoading(false)
    }
  }

  const startEditCall = (call: any) => {
    setEditingWeek(call.week_number)
    setCallForm({
      status: call.status || 'pending',
      discussed: call.discussed || '',
      changes: call.changes || '',
      next_focus: call.next_focus || '',
      share_focus: !!call.share_focus,
    })
    setActiveDraft(null)
  }

  const applyDraft = (d: CallDraft, week: number) => {
    setEditingWeek(week)
    setCallForm({
      status: 'completed',
      discussed: d.discussed || '',
      changes: d.changes || '',
      next_focus: d.next_focus || '',
      share_focus: true,
    })
    setActiveDraft({ id: d.id, week })
    setTimeout(() => document.getElementById(`call-week-${week}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }

  const saveCall = async (weekNumber: number) => {
    setSavingCall(true)
    try {
      const res = await fetch('/api/review-calls/mark', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId,
          weekNumber,
          status: callForm.status,
          discussed: callForm.discussed || null,
          changes: callForm.changes || null,
          next_focus: callForm.next_focus || null,
          share_focus: callForm.status === 'completed' && !!callForm.next_focus && callForm.share_focus,
        }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error || 'Save failed')
      }
      if (activeDraft && activeDraft.week === weekNumber) {
        await fetch('/api/coach/call-notes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'applied', draftId: activeDraft.id, weekNumber }),
        }).catch(() => {})
        setActiveDraft(null)
        setDraftsKey((k) => k + 1)
        toast('Saved. Copy the WhatsApp recap from "Notes from calls".', 'success')
      }
      setEditingWeek(null)
      await loadCalls()
    } catch (err) {
      console.error('Save call error:', err)
      toast('Something went wrong.')
    } finally {
      setSavingCall(false)
    }
  }

  if (checking || loading) return <PageLoader />

  const {
    client, checkins, identity, pledge,
    medical, fitness, lifestyle, nutrition,
    psychology, expectations, assessments, hormonal,
  } = progressData
  const currentWeek =
  client?.phase === 'Onboarding' || !client?.start_date
    ? client?.current_week || 1
    : calcCurrentWeek(client.start_date, breaks)
  const onBreak = client?.status === 'paused' || isOnBreak(breaks)
  const checkinStatus = getThisWeekCheckinStatus(checkins, currentWeek)
  const checkinStreak = calcCheckinStreak(checkins)
  const workoutStreak = calcWorkoutStreak(checkins)
  const { startWeight, currentWeight, weightLost, maxEnergy, maxSteps } =
    calcTransformation(client, checkins)

  const latestCheckin = [...checkins].sort(
    (a, b) => (b.week_number || 0) - (a.week_number || 0)
  )[0]

  const handleSave = async () => {
    setSaving(true)
    setSaveSuccess(false)
    try {
      const currentWeekCalc =
  editData.phase === 'Onboarding' || !editData.start_date
    ? editData.current_week
    : calcCurrentWeek(editData.start_date, breaks)

      await supabase
        .from('clients')
        .update({
          full_name: editData.full_name,
          email: editData.email,
          phone: editData.phone,
          gender: editData.gender,
          city: editData.city,
          occupation: editData.occupation,
          date_of_birth: editData.date_of_birth || null,
          phase: editData.phase,
          risk_status: editData.risk_status,
          start_date: editData.start_date || null,
          current_week: currentWeekCalc,
          subscription_end_date: editData.subscription_end_date || null,
          // A custom end date decides the programme length, so weekly review
          // calls and "Week X of Y" run right up to it
          program_duration_weeks:
            (editData.subscription_end_date && weeksToCover(editData.start_date, editData.subscription_end_date, breaks)) ||
            parseInt(editData.program_duration_weeks) || 12,
        })
        .eq('id', clientId)

      const totalHeightInches = heightFeet != null ? feetInchesToTotal(heightFeet, heightInch ?? 0) : null

      if (client?.body_metrics?.[0]?.id) {
        const { error: bmErr } = await supabase
          .from('body_metrics')
          .update({
            weight_kg: parseFloat(bodyMetrics.weight_kg) || null,
            height_inches: totalHeightInches || null,
            waist_inches: parseFloat(bodyMetrics.waist_inches) || null,
            chest_inches: parseFloat(bodyMetrics.chest_inches) || null,
            hip_inches: parseFloat(bodyMetrics.hip_inches) || null,
            target_weight_kg: parseFloat(bodyMetrics.target_weight_kg) || null,
            primary_goal: bodyMetrics.primary_goal || null,
          })
          .eq('id', client.body_metrics[0].id)
        if (bmErr) throw bmErr
      } else {
        const { error: bmErr } = await supabase
          .from('body_metrics')
          .insert({
            client_id: clientId,
            weight_kg: parseFloat(bodyMetrics.weight_kg) || null,
            height_inches: totalHeightInches || null,
            waist_inches: parseFloat(bodyMetrics.waist_inches) || null,
            chest_inches: parseFloat(bodyMetrics.chest_inches) || null,
            hip_inches: parseFloat(bodyMetrics.hip_inches) || null,
            target_weight_kg: parseFloat(bodyMetrics.target_weight_kg) || null,
            primary_goal: bodyMetrics.primary_goal || null,
          })
        if (bmErr) throw bmErr
      }

      setBodyMetrics((prev: any) => ({ ...prev, height_inches: totalHeightInches }))
      setSaveSuccess(true)
      setTimeout(() => setSaveSuccess(false), 3000)
    } catch (err: any) {
      console.error('Save error:', err)
      toast('Something went wrong. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  const field = (
    label: string,
    key: string,
    type = 'text',
    source: 'client' | 'metrics' = 'client'
  ) => {
    const data = source === 'client' ? editData : bodyMetrics
    const setter = source === 'client' ? setEditData : setBodyMetrics
    return (
      <div>
        <label className="text-[13px] font-semibold text-[#475569] mb-1.5 block">{label}</label>
        <input
          type={type}
          value={data?.[key] || ''}
          onChange={(e) => setter((prev: any) => ({ ...prev, [key]: e.target.value }))}
          className="w-full px-3.5 py-2.5 bg-[#F2F4F7] border border-transparent rounded-xl text-[15px] focus:outline-none focus:bg-white focus:border-[#00D4E8] focus:ring-4 focus:ring-[#00D4E8]/15 transition-colors"
        />
      </div>
    )
  }

  // ── Export helpers — top-level, not nested inside any render loop ──
  const buildExportText = () => {
    const lines: string[] = []
    const age = client?.date_of_birth ? calcAge(client.date_of_birth) : null

    lines.push(`# Client Profile — ${client?.full_name || ''}`)
    lines.push('')
    lines.push(`Generated: ${new Date().toLocaleDateString('en-IN')}`)
    lines.push('')

    lines.push('## Personal Information')
    lines.push(`- Full name: ${formatVal(client?.full_name)}`)
    lines.push(`- Age: ${age !== null ? age + ' years' : '—'}`)
    lines.push(`- Gender: ${formatVal(client?.gender)}`)
    lines.push(`- City: ${formatVal(client?.city)}`)
    lines.push(`- Occupation: ${formatVal(client?.occupation)}`)
    lines.push(`- Phase: ${formatVal(client?.phase)} · Week ${formatVal(client?.current_week)}`)
    lines.push('')

    lines.push('## Body Metrics')
    lines.push(`- Starting weight: ${formatVal(bodyMetrics?.weight_kg)} kg`)
    lines.push(`- Target weight: ${formatVal(bodyMetrics?.target_weight_kg)} kg`)
    lines.push(`- Height: ${formatHeight(bodyMetrics?.height_inches ? parseFloat(bodyMetrics.height_inches) : null)}`)
    lines.push(`- Waist: ${formatVal(bodyMetrics?.waist_inches)} inches`)
    lines.push(`- Chest: ${formatVal(bodyMetrics?.chest_inches)} inches`)
    lines.push(`- Hip: ${formatVal(bodyMetrics?.hip_inches)} inches`)
    lines.push(`- Primary goal: ${formatVal(bodyMetrics?.primary_goal)}`)
    lines.push('')

    if (medical) {
      lines.push('## Medical History')
      lines.push(`- Conditions: ${formatVal(medical.conditions)}`)
      lines.push(`- Injuries: ${formatVal(medical.injuries)}`)
      lines.push(`- Medications: ${formatVal(medical.medications)}`)
      lines.push(`- Recent surgery: ${formatVal(medical.recent_surgery)}`)
      lines.push(`- Under doctor's care: ${formatVal(medical.doctors_care)}`)
      lines.push('')
    }

    if (fitness) {
      lines.push('## Fitness Background')
      lines.push(`- Fitness level: ${formatVal(fitness.fitness_level)}`)
      lines.push(`- Training environments: ${formatVal(fitness.environments)}`)
      lines.push(`- Training days/week: ${formatVal(fitness.training_days)}`)
      lines.push(`- Session duration: ${formatVal(fitness.session_duration)}`)
      lines.push(`- Current activities: ${formatVal(fitness.current_activities)}`)
      lines.push('')
    }

    if (lifestyle) {
      lines.push('## Lifestyle')
      lines.push(`- Sleep duration: ${formatVal(lifestyle.sleep_duration)}`)
      lines.push(`- Sleep quality: ${formatVal(lifestyle.sleep_quality)}`)
      lines.push(`- Stress level: ${formatVal(lifestyle.stress_level)}`)
      lines.push(`- Stress sources: ${formatVal(lifestyle.stress_sources)}`)
      lines.push(`- Daily steps: ${formatVal(lifestyle.daily_steps)}`)
      lines.push(`- Typical day: ${formatVal(lifestyle.day_in_life)}`)
      lines.push('')
    }

    if (nutrition) {
      lines.push('## Nutrition')
      lines.push(`- Diet preference: ${formatVal(nutrition.diet_preference)}`)
      lines.push(`- Allergies: ${formatVal(nutrition.allergies)}`)
      lines.push(`- Disliked foods: ${formatVal(nutrition.disliked_foods)}`)
      lines.push(`- Meals per day: ${formatVal(nutrition.meals_per_day)}`)
      lines.push(`- Eating out frequency: ${formatVal(nutrition.eating_out_frequency)}`)
      lines.push(`- Digestion issues: ${formatVal(nutrition.digestion_issues)}`)
      lines.push(`- Water intake: ${formatVal(nutrition.water_intake)}`)
      lines.push('')
    }

    if (hormonal) {
      lines.push('## Hormonal Health')
      lines.push(`- Cycle regularity: ${formatVal(hormonal.cycle_regularity)}`)
      lines.push(`- Mood fluctuations: ${formatVal(hormonal.mood_fluctuations)}`)
      lines.push(`- Hormonal conditions: ${formatVal(hormonal.hormonal_conditions)}`)
      lines.push(`- Additional context: ${formatVal(hormonal.additional_context)}`)
      lines.push('')
    }

    if (psychology) {
      lines.push('## Psychology & Mindset')
      lines.push(`- Previous attempts: ${formatVal(psychology.previous_attempts)}`)
      lines.push(`- Why didn't last: ${formatVal(psychology.why_didnt_last)}`)
      lines.push(`- Readiness score: ${formatVal(psychology.readiness_score)}/10`)
      lines.push(`- Willingness score: ${formatVal(psychology.willingness_score)}/10`)
      lines.push(`- Biggest fear: ${formatVal(psychology.biggest_fear)}`)
      lines.push(`- Support system: ${formatVal(psychology.support_system)}`)
      lines.push('')
    }

    if (expectations) {
      lines.push('## Goals & Expectations')
      lines.push(`- Success in 3 months: ${formatVal(expectations.success_3_months)}`)
      lines.push(`- Success in 12 months: ${formatVal(expectations.success_12_months)}`)
      lines.push(`- Anything else: ${formatVal(expectations.anything_else)}`)
      lines.push('')
    }

    if (pledge) {
      lines.push('## Commitment Pledge')
      lines.push(`- Why transform: ${formatVal(pledge.why_transform)}`)
      lines.push(`- Doing this for: ${formatVal(pledge.doing_this_for)}`)
      lines.push(`- Cost of inconsistency: ${formatVal(pledge.cost_of_inconsistency)}`)
      lines.push(`- Person becoming: ${formatVal(pledge.person_becoming)}`)
      lines.push('')
    }

    if (identity) {
      lines.push('## Purpose & Identity')
      lines.push(`- Surface goal: ${formatVal(identity.surface_goal)}`)
      lines.push(`- Deep why: ${formatVal(identity.deep_why)}`)
      lines.push(`- Identity statement: ${formatVal(identity.identity_statement)}`)
      lines.push(`- Identity person: ${formatVal(identity.identity_person)}`)
      lines.push(`- Values: ${formatVal(identity.values)}`)
      lines.push(`- Obstacle: ${formatVal(identity.obstacle)}`)
      lines.push(`- Personal commitment: ${formatVal(identity.personal_commitment)}`)
      lines.push(`- Life vision: ${formatVal(identity.life_vision)}`)
      lines.push(`- Re-engagement anchor: ${formatVal(identity.reengagement_anchor)}`)
      lines.push('')
    }

    if (checkins?.length) {
      lines.push('## Recent Check-ins (most recent 5)')
      const recent = [...checkins]
        .sort((a, b) => (b.week_number || 0) - (a.week_number || 0))
        .slice(0, 5)
      recent.forEach((c: any) => {
        lines.push(`### Week ${formatVal(c.week_number)}`)
        lines.push(`- Weight: ${formatVal(c.weight_kg)} kg`)
        lines.push(`- Workouts completed: ${formatVal(c.workouts_completed)}`)
        lines.push(`- Nutrition adherence: ${formatVal(c.nutrition_adherence)}/10`)
        lines.push(`- Energy level: ${formatVal(c.energy_level)}/10`)
        lines.push(`- Sleep quality: ${formatVal(c.sleep_quality)}`)
        lines.push(`- Stress level: ${formatVal(c.stress_level)}`)
        lines.push(`- Biggest win: ${formatVal(c.biggest_win)}`)
        lines.push(`- Biggest challenge: ${formatVal(c.biggest_challenge)}`)
        lines.push('')
      })
    }

    if (assessments?.length) {
      const a = assessments[0]
      lines.push('## Latest Assessment')
      lines.push(`- Environment: ${formatVal(a.environment)}`)
      lines.push(`- Endurance: ${formatVal(a.endurance_result)}`)
      lines.push(`- Strength reps: ${formatVal(a.strength_reps)}`)
      lines.push(`- Flexibility: ${formatVal(a.flexibility_result)}`)
      lines.push(`- Mobility: ${formatVal(a.mobility_result)}`)
      lines.push(`- Stamina (plank hold, s): ${formatVal(a.stamina_result)}`)
      lines.push(`- Speed (30s high knees): ${formatVal(a.speed_result)}`)
      lines.push(`- Agility (30s line hops): ${formatVal(a.agility_result)}`)
      lines.push('')
    }

    lines.push('---')
    lines.push('Use the information above to create a personalised workout plan, nutrition plan, or lifestyle/wellbeing plan for this client, tailored to their goals, constraints, and routine.')

    return lines.join('\n')
  }

  const handleCopyExport = () => {
    navigator.clipboard.writeText(buildExportText())
    toast('Copied — paste it into ChatGPT or any AI tool', 'success')
  }

  const handleDownloadExport = () => {
    const blob = new Blob([buildExportText()], { type: 'text/markdown' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${(client?.full_name || 'client').replace(/\s+/g, '_')}_profile.md`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="min-h-screen bg-[#F2F4F7] text-[#0f172a]">

      {/* Header */}
      <div className="max-w-3xl mx-auto px-3 md:px-4 pt-3 md:pt-6">
        <button
          onClick={() => (window.history.length > 1 ? window.history.back() : window.close())}
          className="text-[17px] min-h-11 flex items-center gap-0.5 -ml-1 text-[#007A8A]"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
          Dashboard
        </button>
        <div className="mt-1 rounded-3xl bg-[#1a1f3a] p-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-14 h-14 rounded-full bg-[#00D4E8] text-[#1a1f3a] flex items-center justify-center text-lg font-extrabold flex-shrink-0">
              {(client?.full_name || '?').split(' ').map((w: string) => w[0]).slice(0, 2).join('').toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="m-0 text-xs font-bold tracking-[0.12em] uppercase text-[#00D4E8] truncate">
                Week {currentWeek} · {onBreak ? 'On a break' : client?.phase}
              </p>
              <h1 className="m-0 mt-0.5 text-white text-[24px] leading-tight font-extrabold tracking-tight truncate">{client?.full_name}</h1>
            </div>
          </div>
          <button
            onClick={() => setExportOpen(true)}
            aria-label="Export data"
            className="flex-shrink-0 inline-flex items-center justify-center gap-1.5 text-white/80 hover:text-white text-sm font-semibold w-10 sm:w-auto sm:px-3.5 min-h-10 rounded-full bg-white/10 hover:bg-white/15 transition-colors whitespace-nowrap"
          >
            <Icon name="file" size={16} /><span className="hidden sm:inline">Export</span>
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="sticky top-0 z-20 bg-[#F2F4F7]/90 backdrop-blur-md mt-3">
        <div className="max-w-3xl mx-auto px-3 md:px-4 py-2 flex gap-1.5 overflow-x-auto gfm-no-scrollbar" role="tablist">
          {TAB_GROUPS.map((g) => {
            const on = g.tabs.some((t) => t.key === tab)
            return (
              <button
                key={g.label}
                onClick={() => openTab(on ? tab : g.tabs[0].key)}
                role="tab"
                aria-selected={on}
                className={`px-4 min-h-10 rounded-full text-[15px] font-semibold transition-colors whitespace-nowrap flex-shrink-0 ${
                  on ? 'bg-[#1a1f3a] text-white' : 'bg-white text-[#475569] hover:text-[#0f172a]'
                }`}
              >
                {g.label}
              </button>
            )
          })}
        </div>
        {/* Second row: the views inside Progress and Plan */}
        {(() => {
          const g = TAB_GROUPS.find((x) => x.tabs.some((t) => t.key === tab))
          if (!g || g.tabs.length < 2) return null
          return (
            <div className="max-w-3xl mx-auto px-3 md:px-4 pb-2">
              <div className="flex gap-1 p-1 rounded-xl bg-[#E4E8EE] overflow-x-auto gfm-no-scrollbar" role="tablist" aria-label={g.label}>
                {g.tabs.map((t) => (
                  <button
                    key={t.key}
                    onClick={() => openTab(t.key)}
                    role="tab"
                    aria-selected={tab === t.key}
                    className="flex-1 min-w-[5.5rem] min-h-9 rounded-lg text-sm font-semibold transition-all whitespace-nowrap px-2"
                    style={tab === t.key ? { background: '#fff', color: '#0f172a', boxShadow: '0 1px 2px rgba(0,0,0,0.08)' } : { color: '#64748b' }}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          )
        })()}
      </div>

      {/* Progress Tab */}
      {tab === 'progress' && (
        <div className="max-w-3xl mx-auto px-3 md:px-4 py-4">
          <div className="mb-2">
            <p className="text-xs font-bold text-[#475569] uppercase tracking-[0.12em] mb-3">
              Programme Status
            </p>
            <StatusCards
              hasOnboarding={!!client?.full_name}
              hasIdentity={!!identity}
              hasPledge={!!pledge}
              checkinStatus={checkinStatus}
              currentWeek={currentWeek}
              identityDate={identity?.created_at}
              pledgeDate={pledge?.signed_at}
              checkinDate={latestCheckin?.submitted_at}
            />
          </div>

          <p className="text-xs font-bold text-[#475569] uppercase tracking-[0.12em] mb-3">
            Achievements & Streaks
          </p>
          <StreaksPanel
            checkinStreak={checkinStreak}
            workoutStreak={workoutStreak}
            totalCheckins={checkins.length}
            weightLost={weightLost}
            maxEnergy={maxEnergy}
            maxSteps={maxSteps}
            doingThisFor={pledge?.doing_this_for || null}
          />

          <div className="bg-white rounded-3xl shadow-[0_0_0_1px_rgba(15,23,42,0.05)] p-5 mb-4">
            <BodyChart checkins={checkins} startWeight={startWeight} />
          </div>

          <p className="text-xs font-bold text-[#475569] uppercase tracking-[0.12em] mb-3">
            Weekly Trends
          </p>
          <TrendCharts checkins={checkins} />

          {bodyMetrics?.height_inches && isHeightPlausible(parseFloat(bodyMetrics.height_inches)) && (
            <div className="mt-4">
              <WHtRTrendChart
                checkins={checkins}
                heightInches={parseFloat(bodyMetrics.height_inches)}
              />
            </div>
          )}
        </div>
      )}

      {/* Edit Profile Tab */}
      {tab === 'edit' && editData && (
        <div className="max-w-3xl mx-auto px-3 md:px-4 py-4">

          {/* Section 1 — Personal */}
          <div className="bg-white rounded-3xl shadow-[0_0_0_1px_rgba(15,23,42,0.05)] p-6 mb-4">
            <p className="text-xs font-bold text-[#475569] uppercase tracking-[0.12em] mb-4">
              Personal Information
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {field('Full name', 'full_name')}
              {field('Email', 'email', 'email')}
              {field('Phone', 'phone', 'tel')}
              {field('Gender', 'gender')}
              {field('City', 'city')}
              {field('Occupation', 'occupation')}
              {field('Date of birth', 'date_of_birth', 'date')}
              <div>
                <label className="text-[13px] font-semibold text-[#475569] mb-1.5 block">Age</label>
                <div className="w-full px-3.5 py-2.5 bg-[#F7F9FB] border border-transparent rounded-xl text-[15px] text-[#64748b]">
                  {editData.date_of_birth ? `${calcAge(editData.date_of_birth)} years` : '—'}
                </div>
              </div>
            </div>
          </div>

          {/* Section 2 — Programme */}
          <div className="bg-white rounded-3xl shadow-[0_0_0_1px_rgba(15,23,42,0.05)] p-6 mb-4">
            <p className="text-xs font-bold text-[#475569] uppercase tracking-[0.12em] mb-4">
              Programme
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
              <div>
                <label className="text-[13px] font-semibold text-[#475569] mb-1.5 block">Phase</label>
                <select
                  value={editData.phase}
                  onChange={(e) => setEditData((p: any) => ({ ...p, phase: e.target.value }))}
                  className="w-full px-3.5 py-2.5 bg-[#F2F4F7] border border-transparent rounded-xl text-[15px] focus:outline-none focus:bg-white focus:border-[#00D4E8] focus:ring-4 focus:ring-[#00D4E8]/15 transition-colors"
                >
                  {PHASES.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[13px] font-semibold text-[#475569] mb-1.5 block">Risk status</label>
                <select
                  value={editData.risk_status}
                  onChange={(e) => setEditData((p: any) => ({ ...p, risk_status: e.target.value }))}
                  className="w-full px-3.5 py-2.5 bg-[#F2F4F7] border border-transparent rounded-xl text-[15px] focus:outline-none focus:bg-white focus:border-[#00D4E8] focus:ring-4 focus:ring-[#00D4E8]/15 transition-colors"
                >
                  {RISK_OPTIONS.map((r) => (
                    <option key={r.value} value={r.value}>{r.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[13px] font-semibold text-[#475569] mb-1.5 block">
                  Start date
                </label>
                <input
                  type="date"
                  value={editData.start_date || ''}
                  onChange={(e) => setEditData((p: any) => ({ ...p, start_date: e.target.value }))}
                  className="w-full px-3.5 py-2.5 bg-[#F2F4F7] border border-transparent rounded-xl text-[15px] focus:outline-none focus:bg-white focus:border-[#00D4E8] focus:ring-4 focus:ring-[#00D4E8]/15 transition-colors"
                />
              </div>
              <div>
                <label className="text-[13px] font-semibold text-[#475569] mb-1.5 block">
                  Current week (auto-calculated from start date on save)
                </label>
                <div className="w-full px-3.5 py-2.5 bg-[#F7F9FB] border border-transparent rounded-xl text-[15px] text-[#64748b]">
                  Week {editData.current_week}
                </div>
              </div>
              <div>
                <label className="text-[13px] font-semibold text-[#475569] mb-1.5 block">
                  Programme duration (weeks)
                </label>
                <input
                  type="number"
                  value={editData.program_duration_weeks || ''}
                  onChange={(e) => setEditData((p: any) => ({ ...p, program_duration_weeks: e.target.value }))}
                  placeholder="12"
                  disabled={!!editData.subscription_end_date}
                  className="w-full px-3.5 py-2.5 bg-[#F2F4F7] border border-transparent rounded-xl text-[15px] focus:outline-none focus:bg-white focus:border-[#00D4E8] focus:ring-4 focus:ring-[#00D4E8]/15 transition-colors disabled:bg-[#f8fafc] disabled:text-[#94a3b8]"
                />
              </div>
              <div>
                <label className="text-[13px] font-semibold text-[#475569] mb-1.5 block">
                  Subscription end date (optional — custom ends, renewals, pauses)
                </label>
                <div className="flex gap-2">
                  <input
                    type="date"
                    value={editData.subscription_end_date || ''}
                    onChange={(e) => setEditData((p: any) => ({ ...p, subscription_end_date: e.target.value }))}
                    className="flex-1 min-w-0 px-3.5 py-2.5 bg-[#F2F4F7] border border-transparent rounded-xl text-[15px] focus:outline-none focus:bg-white focus:border-[#00D4E8] focus:ring-4 focus:ring-[#00D4E8]/15 transition-colors"
                  />
                  {editData.subscription_end_date && (
                    <button
                      type="button"
                      onClick={() => setEditData((p: any) => ({ ...p, subscription_end_date: '' }))}
                      className="text-sm text-[#64748b] underline px-1 flex-shrink-0"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <p className="text-xs text-[#94a3b8] mt-1">
                  {editData.subscription_end_date
                    ? 'Programme length will be set to cover this date when you save.'
                    : (() => {
                        const end = subscriptionEndDate(editData, breaks)
                        return end ? `Blank = start date + programme length → ends ${formatDayLabel(end)}` : 'Blank = start date + programme length'
                      })()}
                </p>
              </div>
            </div>
          </div>

          {/* Section 2b — Breaks (Pause / Resume) */}
          {editData.phase !== 'Onboarding' && client?.start_date && (
            <ClientBreaks
              clientId={clientId}
              status={client?.status || null}
              startDate={client.start_date}
              programWeeks={client?.program_duration_weeks || null}
              subscriptionEnd={client?.subscription_end_date || null}
              breaks={breaks}
              currentWeek={currentWeek}
              onChanged={() => setReloadKey((k) => k + 1)}
              onOpenWorkouts={() => openTab('workouts')}
            />
          )}

          {/* Section 3 — Body Metrics */}
          <div className="bg-white rounded-3xl shadow-[0_0_0_1px_rgba(15,23,42,0.05)] p-6 mb-4">
            <p className="text-xs font-bold text-[#475569] uppercase tracking-[0.12em] mb-4">
              Body Metrics
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {field('Starting weight (kg)', 'weight_kg', 'number', 'metrics')}
              {field('Target weight (kg)', 'target_weight_kg', 'number', 'metrics')}

              {/* Height — Feet + Inches */}
              <div className="col-span-2">
                <label className="text-[13px] font-semibold text-[#475569] mb-1.5 block">Height</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="text-[13px] font-medium text-[#64748b] mb-1 block">Feet</label>
                    <select
                      value={heightFeet ?? ''}
                      onChange={(e) => {
                        const v = e.target.value === '' ? null : parseInt(e.target.value)
                        setHeightFeet(v)
                        if (v != null && heightInch == null) setHeightInch(0)
                      }}
                      className="w-full px-3.5 py-2.5 bg-[#F2F4F7] border border-transparent rounded-xl text-[15px] focus:outline-none focus:bg-white focus:border-[#00D4E8] focus:ring-4 focus:ring-[#00D4E8]/15 transition-colors"
                    >
                      <option value="">— ft</option>
                      {FEET_OPTIONS.map((f) => (
                        <option key={f} value={f}>{f} ft</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[13px] font-medium text-[#64748b] mb-1 block">Inches</label>
                    <select
                      value={heightInch ?? ''}
                      disabled={heightFeet == null}
                      onChange={(e) => setHeightInch(e.target.value === '' ? null : parseInt(e.target.value))}
                      className="w-full px-3.5 py-2.5 bg-[#F2F4F7] border border-transparent rounded-xl text-[15px] focus:outline-none focus:bg-white focus:border-[#00D4E8] focus:ring-4 focus:ring-[#00D4E8]/15 transition-colors disabled:bg-[#f8fafc]"
                    >
                      <option value="">— in</option>
                      {INCH_OPTIONS.map((i) => (
                        <option key={i} value={i}>{i} in</option>
                      ))}
                    </select>
                  </div>
                </div>
                {heightFeet != null ? (
                  <p className="text-xs text-[#94a3b8] mt-1.5">
                    {heightFeet}' {heightInch ?? 0}" — {feetInchesToTotal(heightFeet, heightInch ?? 0)} inches total
                  </p>
                ) : (
                  <p className="text-xs text-[#d97706] mt-1.5">
                    Height not set — pick feet and inches, then Save. The nutrition Blueprint needs it.
                  </p>
                )}
              </div>

              {field('Waist (inches)', 'waist_inches', 'number', 'metrics')}
              {field('Chest (inches)', 'chest_inches', 'number', 'metrics')}
              {field('Hip (inches)', 'hip_inches', 'number', 'metrics')}
              <div className="col-span-2">
                <label className="text-[13px] font-semibold text-[#475569] mb-1.5 block">Primary goal</label>
                <input
                  type="text"
                  value={bodyMetrics?.primary_goal || ''}
                  onChange={(e) => setBodyMetrics((p: any) => ({ ...p, primary_goal: e.target.value }))}
                  placeholder="e.g. Fat loss, muscle gain, body recomposition..."
                  className="w-full px-3.5 py-2.5 bg-[#F2F4F7] border border-transparent rounded-xl text-[15px] focus:outline-none focus:bg-white focus:border-[#00D4E8] focus:ring-4 focus:ring-[#00D4E8]/15 transition-colors"
                />
              </div>
            </div>
          </div>

          {/* Check-in history — read only */}
          {checkins.length > 0 && (
            <div className="bg-white rounded-3xl shadow-[0_0_0_1px_rgba(15,23,42,0.05)] p-6 mb-4">
              <p className="text-xs font-bold text-[#475569] uppercase tracking-[0.12em] mb-4">
                Check-in History ({checkins.length} total)
              </p>
              <div className="flex flex-col gap-2">
                {[...checkins]
                  .sort((a, b) => new Date(b.submitted_at).getTime() - new Date(a.submitted_at).getTime())
                  .map((c, i) => (
                    <div key={i} className="flex items-center justify-between py-2.5 px-3 bg-[#f8fafc] rounded-xl border border-[#e2e8f0]">
                      <div className="flex items-center gap-3">
                        <span className="text-xs font-medium text-[#0f172a]">
                          {c.week_number ? `Week ${c.week_number}` : `#${checkins.length - i}`}
                        </span>
                        <span className="text-xs text-[#94a3b8]">
                          {new Date(c.submitted_at).toLocaleDateString('en-IN', {
                            day: 'numeric', month: 'short', year: 'numeric'
                          })}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 text-xs text-[#64748b]">
                        {c.weight_kg && <span>⚖️ {c.weight_kg}kg</span>}
                        {c.workouts_completed && <span>💪 {c.workouts_completed} workouts</span>}
                        {c.energy_level && <span>⚡ {c.energy_level}/10</span>}
                        {c.week_rating && <span>⭐ {c.week_rating}/10</span>}
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {/* Commitment Pledge */}
          {pledge && (
            <InfoSection title="Commitment Pledge" data={{
              signed_at: new Date(pledge.signed_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }),
              doing_this_for: pledge.doing_this_for,
              why_transform: pledge.why_transform,
              cost_of_inconsistency: pledge.cost_of_inconsistency,
              person_becoming: pledge.person_becoming,
              agreements: pledge.agreements,
            }} />
          )}

          {/* Purpose & Identity */}
          {identity && (
            <InfoSection title="Purpose & Identity" data={{
              submitted: new Date(identity.created_at).toLocaleDateString('en-IN'),
              surface_goal: identity.surface_goal,
              deep_why: identity.deep_why,
              identity_statement: identity.identity_statement,
              identity_person: identity.identity_person,
              values: identity.values,
              obstacle: identity.obstacle,
              personal_commitment: identity.personal_commitment,
              life_vision: identity.life_vision,
              reengagement_anchor: identity.reengagement_anchor,
            }} />
          )}

          {/* Medical History */}
          {medical && (
            <InfoSection title="Medical History" data={{
              conditions: medical.conditions,
              injuries: medical.injuries,
              medications: medical.medications,
              recent_surgery: medical.recent_surgery,
              doctors_care: medical.doctors_care,
            }} />
          )}

          {/* Fitness Background */}
          {fitness && (
            <InfoSection title="Fitness Background" data={{
              fitness_level: fitness.fitness_level,
              environments: fitness.environments,
              training_days: fitness.training_days,
              session_duration: fitness.session_duration,
              current_activities: fitness.current_activities,
              best_training_time: fitness.preferred_training_time,
              fitness_tracker: fitness.fitness_tracker,
            }} />
          )}

          {/* Lifestyle */}
          {lifestyle && (
            <InfoSection title="Lifestyle" data={{
              sleep_duration: lifestyle.sleep_duration,
              sleep_quality: lifestyle.sleep_quality,
              stress_level: lifestyle.stress_level,
              stress_sources: lifestyle.stress_sources,
              daily_steps: lifestyle.daily_steps,
              day_in_life: lifestyle.day_in_life,
              alcohol: lifestyle.alcohol_frequency,
              smoking: lifestyle.smoking,
            }} />
          )}

          {/* Starting measurements not covered by the editable fields above */}
          {client?.body_metrics?.[0] && (
            <InfoSection title="Starting measurements" data={{
              lower_belly_inches: client.body_metrics[0].lower_belly_inches,
              thigh_inches: client.body_metrics[0].thigh_inches,
              trouser_waist_size: client.body_metrics[0].trouser_waist_size,
            }} />
          )}

          {/* Nutrition */}
          {nutrition && (
            <InfoSection title="Nutrition" data={{
              diet_preference: nutrition.diet_preference,
              allergies: nutrition.allergies,
              disliked_foods: nutrition.disliked_foods,
              meals_per_day: nutrition.meals_per_day,
              eating_out_frequency: nutrition.eating_out_frequency,
              digestion_issues: nutrition.digestion_issues,
              water_intake: nutrition.water_intake,
            }} />
          )}

          {/* Hormonal Health */}
          {hormonal && (
            <InfoSection title="Hormonal Health" data={{
              cycle_regularity: hormonal.cycle_regularity,
              mood_fluctuations: hormonal.mood_fluctuations,
              hormonal_conditions: hormonal.hormonal_conditions,
              additional_context: hormonal.additional_context,
            }} />
          )}

          {/* Psychology */}
          {psychology && (
            <InfoSection title="Psychology & Mindset" data={{
              previous_attempts: psychology.previous_attempts,
              why_didnt_last: psychology.why_didnt_last,
              readiness_score: psychology.readiness_score ? `${psychology.readiness_score}/10` : null,
              willingness_score: psychology.willingness_score ? `${psychology.willingness_score}/10` : null,
              biggest_fear: psychology.biggest_fear,
              support_system: psychology.support_system,
            }} />
          )}

          {/* Expectations */}
          {expectations && (
            <InfoSection title="Goals & Expectations" data={{
              success_3_months: expectations.success_3_months,
              success_12_months: expectations.success_12_months,
              referral_source: expectations.referral_source,
              anything_else: expectations.anything_else,
            }} />
          )}

          {/* Assessments */}
          {assessments.length > 0 && (
            <div className="flex flex-col gap-4 mb-4">
              <FitnessRadar rows={assessments} audience="coach" />
              <div className="bg-white rounded-3xl shadow-[0_0_0_1px_rgba(15,23,42,0.05)] p-6">
                <p className="text-xs font-bold text-[#475569] uppercase tracking-[0.12em] mb-4">
                  Assessments ({assessments.length} total)
                </p>
                <div className="flex flex-col gap-3">
                  {assessments.map((a: any, i: number) => {
                    const when = assessedDate(a)
                    const env = a.environment as string | null
                    const id = (p: string) => (env ? `${env}_${p}` : '')
                    const items: [string, string, unknown, string][] = [
                      ['🏃', 'Endurance', a.endurance_result, id('endurance')],
                      ['💪', 'Strength', a.strength_reps, id('strength')],
                      ['⏱️', 'Stamina', a.stamina_result, 'all_stamina'],
                      ['⚡', 'Mobility', a.mobility_result, id('mobility')],
                      ['🧘', 'Flexibility', a.flexibility_result, id('flexibility')],
                      ['💨', 'Speed', a.speed_result, 'all_speed'],
                      ['🔀', 'Agility', a.agility_result, 'all_agility'],
                    ]
                    return (
                      <div key={a.id ?? i} className="p-4 bg-[#F7F9FB] rounded-2xl">
                        <div className="flex items-center justify-between mb-2">
                          <p className="text-sm font-medium text-[#0f172a]">
                            Assessment #{a.assessment_number ?? assessments.length - i}
                            {env && <span className="text-[#94a3b8] font-normal"> · {env}</span>}
                          </p>
                          <p className="text-xs text-[#94a3b8]">
                            {when ? when.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}
                          </p>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-xs">
                          {items.map(([emoji, label, value, testId]) => {
                            if (value === null || value === undefined || value === '') return null
                            const n = Number(value)
                            const shown = testId === 'gym_endurance' && a.endurance_unit !== 'seconds'
                              ? `${n} min`
                              : formatResult(testId, n)
                            return <span key={label} className="text-[#64748b]">{emoji} {label}: {shown}</span>
                          })}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Save button */}
          <div className="flex items-center justify-between">
            {saveSuccess && (
              <p className="text-sm text-emerald-600 font-medium">
                ✅ Saved successfully
              </p>
            )}
            {!saveSuccess && <div />}
            <button
              onClick={handleSave}
              disabled={saving}
              className="bg-[#1a1f3a] text-[#00D4E8] px-8 py-3 rounded-xl text-sm font-medium hover:bg-[#141930] transition-colors disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save changes →'}
            </button>
          </div>

        </div>
      )}

      {/* Weekly Calls Tab */}
      {tab === 'calls' && (
        <div className="max-w-3xl mx-auto px-3 md:px-4 py-4">

          {/* Programme summary */}
          <div className="bg-white rounded-3xl shadow-[0_0_0_1px_rgba(15,23,42,0.05)] p-5 mb-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-bold text-[#475569] uppercase tracking-[0.12em] mb-1">Programme</p>
                <p className="text-lg font-semibold text-[#0f172a]">
                  Week {currentWeek} of {editData?.program_duration_weeks || client?.program_duration_weeks || 12}
                </p>
              </div>
              <div className="flex gap-4">
                <div className="text-center">
                  <p className="text-xl font-bold text-emerald-600">
                    {calls.filter((c) => c.status === 'completed').length}
                  </p>
                  <p className="text-xs text-[#94a3b8]">Completed</p>
                </div>
                <div className="text-center">
                  <p className="text-xl font-bold text-red-500">
                    {calls.filter((c) => c.status === 'missed').length}
                  </p>
                  <p className="text-xs text-[#94a3b8]">Missed</p>
                </div>
                <div className="text-center">
                  <p className="text-xl font-bold text-amber-500">
                    {calls.filter((c) => c.status === 'pending').length}
                  </p>
                  <p className="text-xs text-[#94a3b8]">Pending</p>
                </div>
              </div>
            </div>
          </div>

          {/* Program duration setting */}
          <div className="bg-white rounded-3xl shadow-[0_0_0_1px_rgba(15,23,42,0.05)] p-5 mb-5">
            <label className="text-[13px] font-semibold text-[#475569] mb-1.5 block">
              Programme duration (weeks)
            </label>
            <div className="flex gap-3 items-center">
              <input
                type="number"
                value={editData?.program_duration_weeks || ''}
                onChange={(e) => setEditData((p: any) => ({ ...p, program_duration_weeks: e.target.value }))}
                placeholder="12"
                className="w-32 px-3.5 py-2.5 bg-[#F2F4F7] border border-transparent rounded-xl text-[15px] focus:outline-none focus:bg-white focus:border-[#00D4E8] focus:ring-4 focus:ring-[#00D4E8]/15 transition-colors"
              />
              <button
                onClick={async () => {
                  await supabase
                    .from('clients')
                    .update({ program_duration_weeks: parseInt(editData.program_duration_weeks) || 12 })
                    .eq('id', clientId)
                  toast('Programme duration updated', 'success')
                }}
                className="bg-[#1a1f3a] text-[#00D4E8] px-5 min-h-10 rounded-xl text-sm font-semibold hover:bg-[#141930] transition-colors"
              >
                Update
              </button>
            </div>
          </div>

          <CallDrafts
            clientId={clientId}
            maxWeek={calls.length || currentWeek}
            reloadKey={draftsKey}
            onUse={applyDraft}
          />

          {/* Call history */}
          {callsLoading && (
            <div className="text-center py-12 text-sm text-[#94a3b8]">Loading call history...</div>
          )}

          {!callsLoading && calls.length === 0 && (
            <div className="text-center py-12 text-sm text-[#94a3b8]">
              No review calls yet. They'll appear here as weeks progress.
            </div>
          )}

          <div className="flex flex-col gap-2">
            {calls.map((call) => {
              const statusConfig: Record<string, { emoji: string; color: string; bg: string }> = {
                completed: { emoji: '✅', color: '#22c55e', bg: '#f0fdf4' },
                missed: { emoji: '❌', color: '#ef4444', bg: '#fef2f2' },
                rescheduled: { emoji: '🔄', color: '#4a7fd4', bg: '#eff6ff' },
                pending: { emoji: '⏳', color: '#f59e0b', bg: '#fffbeb' },
              }
              const cfg = statusConfig[call.status] || statusConfig.pending
              const isEditing = editingWeek === call.week_number

              return (
                <div
                  key={call.week_number}
                  id={`call-week-${call.week_number}`}
                  className="bg-white rounded-2xl shadow-[0_0_0_1px_rgba(15,23,42,0.05)] overflow-hidden scroll-mt-4"
                >
                  <div
                    className="flex items-center justify-between px-4 py-3 cursor-pointer"
                    onClick={() => isEditing ? setEditingWeek(null) : startEditCall(call)}
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className="text-xs font-medium px-2.5 py-1 rounded-full"
                        style={{ background: cfg.bg, color: cfg.color }}
                      >
                        {cfg.emoji} Week {call.week_number}
                      </span>
                      {call.status === 'completed' && call.discussed && (
                        <p className="text-xs text-[#64748b] truncate max-w-xs">
                          {call.discussed}
                        </p>
                      )}
                    </div>
                    <span className="text-xs text-[#94a3b8]">
                      {isEditing ? 'Close ▲' : 'Edit ▼'}
                    </span>
                  </div>

                  {isEditing && (
                    <div className="px-4 pb-4 border-t border-[#e2e8f0] pt-4">
                      <div className="flex gap-2 mb-3">
                        {[
                          { value: 'completed', label: '✅ Completed' },
                          { value: 'missed', label: '❌ Missed' },
                          { value: 'rescheduled', label: '🔄 Rescheduled' },
                          { value: 'pending', label: '⏳ Pending' },
                        ].map((opt) => (
                          <button
                            key={opt.value}
                            onClick={() => setCallForm((p) => ({ ...p, status: opt.value as any }))}
                            className={`flex-1 py-2 rounded-lg text-xs font-medium border transition-colors ${
                              callForm.status === opt.value
                                ? 'bg-[#1a1f3a] text-[#00D4E8] border-[#1a1f3a]'
                                : 'bg-white text-[#64748b] border-[#e2e8f0]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>

                      {callForm.status === 'completed' && (
                        <div className="flex flex-col gap-2 mb-3">
                          <div>
                            <label className="text-[13px] font-medium text-[#64748b] mb-1 block">What we discussed</label>
                            <textarea
                              value={callForm.discussed}
                              onChange={(e) => setCallForm((p) => ({ ...p, discussed: e.target.value }))}
                              rows={activeDraft ? 4 : 2}
                              className="w-full px-3.5 py-2.5 bg-[#F2F4F7] border border-transparent rounded-xl text-sm focus:outline-none focus:bg-white focus:border-[#00D4E8] focus:ring-4 focus:ring-[#00D4E8]/15 resize-none"
                            />
                          </div>
                          <div>
                            <label className="text-[13px] font-medium text-[#64748b] mb-1 block">What we're changing</label>
                            <textarea
                              value={callForm.changes}
                              onChange={(e) => setCallForm((p) => ({ ...p, changes: e.target.value }))}
                              rows={activeDraft ? 4 : 2}
                              className="w-full px-3.5 py-2.5 bg-[#F2F4F7] border border-transparent rounded-xl text-sm focus:outline-none focus:bg-white focus:border-[#00D4E8] focus:ring-4 focus:ring-[#00D4E8]/15 resize-none"
                            />
                          </div>
                          <div>
                            <label className="text-[13px] font-medium text-[#64748b] mb-1 block">Next week's focus</label>
                            <textarea
                              value={callForm.next_focus}
                              onChange={(e) => setCallForm((p) => ({ ...p, next_focus: e.target.value }))}
                              rows={activeDraft ? 4 : 2}
                              className="w-full px-3.5 py-2.5 bg-[#F2F4F7] border border-transparent rounded-xl text-sm focus:outline-none focus:bg-white focus:border-[#00D4E8] focus:ring-4 focus:ring-[#00D4E8]/15 resize-none"
                            />
                          </div>
                          <label className="flex items-start gap-2 text-xs text-[#0f172a] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={callForm.share_focus}
                              onChange={(e) => setCallForm((p) => ({ ...p, share_focus: e.target.checked }))}
                              className="mt-0.5 accent-[#00D4E8]"
                            />
                            <span>
                              Show “What we’re changing” and “Next week’s focus” on {client?.full_name?.split(' ')[0] || 'the client'}’s Today screen
                              <span className="block text-[#94a3b8]">“What we discussed” always stays private to you.</span>
                            </span>
                          </label>
                        </div>
                      )}

                      <button
                        onClick={() => saveCall(call.week_number)}
                        disabled={savingCall}
                        className="w-full bg-[#1a1f3a] text-[#00D4E8] min-h-11 rounded-xl text-sm font-semibold disabled:opacity-50"
                      >
                        {savingCall ? 'Saving...' : 'Save'}
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>

        </div>
      )}

      {/* Report Tab */}
      {/* Check-ins Tab — full weekly_checkins data, ordered like the coach's SQL query */}
      {tab === 'checkins' && (
        <div className="max-w-3xl mx-auto px-3 md:px-4 py-4">
          {checkins.length === 0 ? (
            <p className="text-sm text-[#94a3b8] text-center py-16">
              No check-ins yet.
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {[...checkins]
                .sort((a, b) => (a.week_number ?? 0) - (b.week_number ?? 0))
                .map((c, i) => {
                  const isOpen = expandedCheckin === c.id
                  return (
                    <div key={c.id} className="bg-white rounded-3xl shadow-[0_0_0_1px_rgba(15,23,42,0.05)] overflow-hidden">
                      <button
                        onClick={() => setExpandedCheckin(isOpen ? null : c.id)}
                        className="w-full flex items-center justify-between px-5 py-3.5 text-left hover:bg-[#f8fafc] transition-colors"
                      >
                        <div className="flex items-center gap-3">
                          <span className="text-sm font-medium text-[#0f172a]">
                            {c.week_number ? `Week ${c.week_number}` : `Check-in ${i + 1}`}
                          </span>
                          <span className="text-xs text-[#94a3b8]">
                            {new Date(c.submitted_at).toLocaleDateString('en-IN', {
                              day: 'numeric', month: 'short', year: 'numeric'
                            })}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 text-xs text-[#64748b]">
                          {c.weight_kg != null && <span>⚖️ {c.weight_kg}kg</span>}
                          {c.workouts_completed != null && <span>💪 {c.workouts_completed} workouts</span>}
                          {c.energy_level != null && <span>⚡ {c.energy_level}/10</span>}
                          {c.week_rating != null && <span>⭐ {c.week_rating}/10</span>}
                          <span className="text-[#94a3b8]">{isOpen ? '▲' : '▼'}</span>
                        </div>
                      </button>
                      {isOpen && (
                        <div className="border-t border-[#e2e8f0] px-5 py-4 bg-[#f8fafc]">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
                            {Object.entries({
                              'Weight (kg)': c.weight_kg,
                              'Waist (in)': c.waist_inches,
                              'Chest (in)': c.chest_inches,
                              'Hips (in)': c.hip_inches,
                              'Lower belly (in)': c.lower_belly_inches,
                              'Thigh (in)': c.thigh_inches,
                              'Trouser size': c.trouser_waist_size,
                              'Daily steps': c.daily_steps,
                              'Health issues': c.health_issues,
                              'Workouts completed': c.workouts_completed,
                              'Workout intensity': c.workout_intensity,
                              'Nutrition adherence': c.nutrition_adherence,
                              'Water intake': c.water_intake,
                              'Meals followed': c.meals_followed,
                              'Mood': c.mood,
                              'Energy level': c.energy_level,
                              'Sleep duration': c.sleep_duration,
                              'Sleep quality': c.sleep_quality,
                              'Stress level': c.stress_level,
                              'Hunger & cravings': c.hunger_level,
                              'Alcoholic drinks': c.drinks_this_week,
                              'Cycle phase': c.cycle_phase,
                              'Biggest win': c.biggest_win,
                              'Biggest challenge': c.biggest_challenge,
                              'Real-life context': c.real_life_context,
                              'Mindset answer': c.mindset_answer,
                              'Why connection': c.why_connection,
                              'Needs from coach': c.needs_from_coach,
                              'Week rating': c.week_rating,
                              'Call booked': c.call_booked,
                              'Coach notes': c.coach_notes,
                            }).map(([label, value]) => (
                              <div key={label}>
                                <p className="text-xs text-[#94a3b8] mb-0.5">{label}</p>
                                <p className="text-sm text-[#0f172a] leading-relaxed">{formatVal(value)}</p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
            </div>
          )}
        </div>
      )}

      {tab === 'daily' && <DailyHistory clientId={clientId} />}

      {tab === 'workouts' && <ClientWorkouts clientName={client?.full_name || ''} clientId={clientId} />}

      {tab === 'nutrition' && <ClientNutrition clientId={clientId} clientName={client?.full_name || ''} />}

      {tab === 'brief' && (
        <div className="max-w-3xl mx-auto px-3 md:px-4 py-4">
          <ClientBrief clientId={clientId} clientName={client?.full_name || ''} />
        </div>
      )}

      {tab === 'photos' && (
        <div className="max-w-3xl mx-auto px-3 md:px-4 py-4">
          <ClientPhotos clientId={clientId} clientName={client?.full_name || ''} />
        </div>
      )}

      {tab === 'report' && (
        <div>
          {reportLoading && (
            <div className="text-center py-16 text-sm text-[#94a3b8]">
              Generating transformation report...
            </div>
          )}
          {!reportLoading && !reportData && (
            <div className="text-center py-16 text-sm text-[#94a3b8]">
              Not enough check-in data yet to generate a report.
            </div>
          )}
          {!reportLoading && reportData && (
            <>
              <TransformationReport data={reportData} />
              {bodyMetrics?.height_inches && (
                <div className="max-w-2xl mx-auto px-4 pb-8 flex flex-col gap-4">
                  {isHeightPlausible(parseFloat(bodyMetrics.height_inches)) ? (
                    <>
                      <BlueprintCard
                        data={generateBlueprint(
                          reportData.currentWeight || 0,
                          parseFloat(bodyMetrics.height_inches),
                          client?.gender || null
                        )}
                        currentWeightKg={reportData.currentWeight || 0}
                        clientName={client?.full_name}
                      />
                      {bodyMetrics?.waist_inches && (() => {
                        const heightIn = parseFloat(bodyMetrics.height_inches)
                        const waistIn = parseFloat(bodyMetrics.waist_inches)
                        const whtr = calcWHtR(waistIn, heightIn)
                        return whtr ? (
                          <WHtRCard data={whtr} waistInches={waistIn} heightInches={heightIn} />
                        ) : null
                      })()}
                    </>
                  ) : (
                    <div className="bg-white border border-amber-200 rounded-2xl p-6">
                      <h3 className="text-base font-semibold text-[#0f172a] mb-2">
                        Fat Loss Blueprint
                      </h3>
                      <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
                        <p className="text-sm text-amber-700 leading-relaxed">
                          ⚠ Height on file looks incorrect. Please correct the height in the{' '}
                          <button
                            onClick={() => setTab('edit')}
                            className="underline font-medium hover:text-amber-800"
                          >
                            Edit Profile
                          </button>{' '}
                          tab to see the blueprint.
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Export modal */}
      {exportOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={() => setExportOpen(false)}
        >
          <div
            className="bg-white rounded-2xl max-w-2xl w-full max-h-[80vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#e2e8f0]">
              <h3 className="text-base font-semibold text-[#0f172a]">Export Client Data</h3>
              <button
                onClick={() => setExportOpen(false)}
                className="text-[#94a3b8] hover:text-[#64748b] text-xl leading-none"
              >
                ×
              </button>
            </div>
            <div className="px-6 py-4 overflow-y-auto flex-1">
              <p className="text-xs text-[#64748b] mb-3">
                Copy this and paste into ChatGPT (or any AI tool) to generate a personalised
                workout, nutrition, or lifestyle plan for this client.
              </p>
              <textarea
                readOnly
                value={buildExportText()}
                rows={16}
                className="w-full px-3.5 py-2.5 bg-[#F2F4F7] border border-transparent rounded-xl text-xs font-mono focus:outline-none resize-none"
              />
            </div>
            <div className="flex gap-3 px-6 py-4 border-t border-[#e2e8f0]">
              <button
                onClick={handleCopyExport}
                className="flex-1 bg-[#1a1f3a] text-[#00D4E8] py-2.5 rounded-lg text-sm font-medium hover:bg-[#141930] transition-colors"
              >
                Copy to Clipboard
              </button>
              <button
                onClick={handleDownloadExport}
                className="px-5 py-2.5 rounded-lg text-sm text-[#64748b] border border-[#e2e8f0] hover:border-[#94a3b8] transition-colors"
              >
                Download .md
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}