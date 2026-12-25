import { supabase } from '@/lib/supabase/client'
import { getActivePlan, getBackupPlan, getIdentityStatement, getLogs } from '@/lib/supabase/queries/workouts'
import { getTodayIdea } from '@/lib/supabase/queries/peakIdeas'
import { getClientXp } from '@/lib/supabase/queries/dailyCheckin'
import { checkinStreak, STREAK_LOOKBACK_DAYS } from '@/lib/checkin/streak'
import { getClientBreaks } from '@/lib/supabase/queries/breaks'
import { backupLogs, isoWeekday, nextBackupSession, todaysSession } from '@/lib/utils/workouts'
import { addDaysIST, istDate, todayIST } from '@/lib/utils/istDate'
import type { IconName } from '@/components/ui/Icon'
import { photosDue } from '@/lib/photos/progressPhotos'
import { platform, shouldSuggestInstall } from '@/lib/ui/install'
import { pushStatus } from '@/lib/push/client'
import type { WorkoutLog, WorkoutPlan } from '@/lib/types/workouts'
import { FORMATS, isHiit, sessionMinutes } from '@/lib/workouts/hiit'
import type { PlanDoc, PlanMeal } from '@/lib/nutrition/plan'
import { nextOpenMeal, summarise, type MealTick } from '@/lib/nutrition/ticks'
import { currentMealIndex, nowMinutes } from '@/lib/nutrition/meals'
import { shortTitle } from '@/components/eat/MealOptions'
import { isAssessmentDue } from '@/lib/assessment/progress'

// Everything the Today screen needs, read in parallel. Each source fails on
// its own: a slow or broken one hides its step, never the whole screen.

export type StepKey = 'ritual' | 'idea' | 'workout' | 'meals' | 'checkin'

export interface TodayStep {
  key: StepKey
  icon: IconName
  when: string // "Morning", "Workout", …
  title: string
  meta: string // shown when to-do
  doneNote: string // shown when done
  cta: string
  href: string
  done: boolean
  optional?: boolean // shown, but never the "up now" card and not counted
}

export interface SetupItem {
  key: string
  icon: IconName
  title: string
  subtitle: string
  href: string
  badge?: string
}

export interface TodayData {
  steps: TodayStep[]
  setup: SetupItem[]
  streak: number
  xpToday: number
  totalXp: number
  identity: string | null // the client's own identity statement
  // Never miss twice: 'due' = yesterday was missed and today isn't in yet,
  // 'done' = checked in today after a missed day (comeback XP earned)
  comeback: 'due' | 'done' | null
  highFive: string | null
}


const logDate = (l: WorkoutLog) => istDate(new Date(l.completed_at || l.started_at))

const settle = async <T,>(p: Promise<T>): Promise<T | null> => {
  try { return await p } catch (e) { console.warn('Today:', e); return null }
}

export async function loadToday(client: { id: string; current_week: number; phase?: string }): Promise<TodayData> {
  const today = todayIST()

  const [ritualRow, idea, plan, logs, checkins, xp, meals, setup, eat, identity, breaks, backup] = await Promise.all([
    settle(Promise.resolve(supabase.from('daily_rituals').select('completed_at').eq('client_id', client.id).eq('date', today).maybeSingle()).then((r) => r.data)),
    settle(getTodayIdea(client.id)),
    settle(getActivePlan(client.id)),
    settle(getLogs(client.id, 40)),
    settle(getCheckinDays(client.id, today)),
    settle(getClientXp(client.id)),
    settle(fetch('/api/plate/today').then((r) => (r.ok ? r.json() : null)) as Promise<{ meals: { calories: number | null }[] } | null>),
    settle(loadSetupItems(client)),
    settle(loadEat(today)),
    settle(getIdentityStatement(client.id)),
    settle(getClientBreaks(client.id)),
    settle(getBackupPlan(client.id)),
  ])

  const steps: TodayStep[] = []

  steps.push({
    key: 'ritual', icon: 'sunrise', when: 'Morning',
    title: 'Morning ritual',
    meta: isoWeekday(today) === 7 ? 'Full ritual · Sunday · the whole talk' : 'Daily core · about 10 minutes',
    doneNote: 'Done this morning',
    cta: 'Begin ritual', href: '/ritual',
    done: !!ritualRow?.completed_at,
  })

  if (idea) {
    steps.push({
      key: 'idea', icon: 'bulb', when: 'Morning',
      title: 'Today’s PEAK Idea',
      meta: idea.peak_ideas.hook,
      doneNote: 'Promise made',
      cta: idea.opened_at ? 'Finish it' : 'Read idea', href: '/ideas',
      done: !!idea.committed_at,
    })
  }

  if (plan && plan.plan_sessions.length) {
    steps.push(workoutStep(plan, backup, logs || [], today))
  }

  const mealList = meals?.meals || []
  const kcal = Math.round(mealList.reduce((s, m) => s + (m.calories || 0), 0))
  if (eat) steps.push(eatStep(eat))
  else steps.push({
    key: 'meals', icon: 'camera', when: 'Nutrition',
    title: 'PEAK Plate',
    meta: mealList.length ? `${mealList.length} meal${mealList.length === 1 ? '' : 's'} logged · ${kcal} kcal` : 'Snap a meal · calories, macros, swaps',
    doneNote: '',
    cta: 'Snap a meal', href: '/plate',
    done: false, optional: true,
  })

  steps.push({
    key: 'checkin', icon: 'moon', when: 'Before bed',
    title: 'Daily check-in',
    meta: '1 minute · earns XP',
    doneNote: 'Checked in · tap to edit',
    cta: 'Check in now', href: '/daily-checkin',
    done: !!checkins?.some((c) => c.checkin_date === today),
  })

  const streak = checkins ? checkinStreak(checkins, today, breaks) : 0
  const xpToday = (xp || []).filter((e) => e.event_date === today).reduce((s, e) => s + e.points, 0)
  const totalXp = (xp || []).reduce((s, e) => s + e.points, 0)
  const days = new Set((checkins || []).map((c) => c.checkin_date))
  const yesterday = addDaysIST(today, -1)
  const hadEarlier = (checkins || []).some((c) => c.checkin_date < yesterday)
  const comeback = !checkins || days.has(yesterday) || !hadEarlier ? null : days.has(today) ? 'done' : 'due'
  const recentFive = (logs || []).find((l) => l.status === 'completed' && l.coach_high_five && logDate(l) >= addDaysIST(today, -3))

  return {
    steps,
    setup: setup || [],
    streak,
    xpToday,
    totalXp,
    identity: identity || null,
    comeback,
    highFive: recentFive ? recentFive.session_name : null,
  }
}

// Just the dates of recent daily check-ins: enough for "done today" and the streak.
export async function getCheckinDays(clientId: string, today: string) {
  const { data, error } = await supabase
    .from('daily_checkins')
    .select('checkin_date, submitted_at')
    .eq('client_id', clientId)
    .gte('checkin_date', addDaysIST(today, -STREAK_LOOKBACK_DAYS))
  if (error) throw new Error(`Could not load check-ins: ${error.message}`)
  return (data || []) as { checkin_date: string; submitted_at: string }[]
}

// The client's plan + today's ticks, for the "Next meal" step. Null without a plan.
async function loadEat(today: string): Promise<{ meals: PlanMeal[]; target: number; ticks: MealTick[] } | null> {
  const [n, m] = await Promise.all([
    fetch('/api/me/nutrition').then((r) => (r.ok ? r.json() : null)) as Promise<{ plan: { doc: PlanDoc } | null } | null>,
    fetch(`/api/me/meals?date=${today}`).then((r) => (r.ok ? r.json() : null)) as Promise<{ ticks: MealTick[] } | null>,
  ])
  const doc = n?.plan?.doc
  if (!doc?.meals?.length) return null
  return { meals: doc.meals, target: doc.targets.protein_g, ticks: m?.ticks || [] }
}

function eatStep({ meals, target, ticks }: { meals: PlanMeal[]; target: number; ticks: MealTick[] }): TodayStep {
  const s = summarise(meals, ticks)
  const idx = nextOpenMeal(meals, currentMealIndex(meals, nowMinutes()), new Set(ticks.map((t) => t.meal_id)))
  const next = idx >= 0 ? meals[idx] : null
  const protein = `${s.protein}/${target} g protein`
  return {
    key: 'meals', icon: 'plate', when: 'Nutrition',
    title: next ? `Next: ${next.name}` : 'Meals for today',
    meta: next ? [next.time, next.options.map((o) => shortTitle(o.title)).join(' or '), s.ticked ? protein : ''].filter(Boolean).join(' · ') : protein,
    doneNote: `All meals logged · ${protein}`,
    cta: next ? 'Open Eat' : 'Catch up', href: '/eat',
    done: s.ticked >= meals.length, optional: true,
  }
}

function workoutStep(plan: WorkoutPlan, backup: WorkoutPlan | null, logs: WorkoutLog[], today: string): TodayStep {
  const state = todaysSession(plan, logs, today, logDate)
  const base = { key: 'workout' as const, icon: 'dumbbell' as IconName, when: 'Workout' }
  // Did the backup (no gym) workout: today is done, the gym plan waits
  const home = state.kind === 'done_today' ? undefined : backupLogs(logs).find((l) => logDate(l) === today)
  if (home) {
    const next = plan.schedule_type === 'rolling' && state.kind === 'ready' ? state.session.name : null
    return { ...base, title: home.session_name, meta: '', doneNote: next ? `Done · next gym day: ${next}` : 'Done · recover well', cta: '', href: '/workout/plan', done: true }
  }
  if (state.kind === 'ready') {
    const s = state.session
    return { ...base, title: s.name, meta: `${s.label} · ${isHiit(s) ? `HIIT ${FORMATS[s.format].label}` : `${s.plan_exercises.length} exercises`} · ~${sessionMinutes(s)} min${nextBackupSession(backup, logs, today, logDate) ? ' · no gym? See Train' : ''}`, doneNote: '', cta: 'Start workout', href: '/workout', done: false }
  }
  if (state.kind === 'done_today') {
    return { ...base, title: state.session.name, meta: '', doneNote: state.next ? `Done · next up: ${state.next.name}` : 'Done · recover well', cta: '', href: '/workout/plan', done: true }
  }
  if (state.kind === 'rest_day') {
    return { ...base, title: 'Rest day', meta: '', doneNote: state.next ? `Recover · next up: ${state.next.name}` : 'Recover well', cta: '', href: '/workout/plan', done: true }
  }
  return { ...base, title: 'Workout', meta: 'Your plan is being built', doneNote: '', cta: 'See plan', href: '/workout/plan', done: false, optional: true }
}

// Setup tasks and the weekly check-in: what used to be "Pending" on Home.
export async function loadSetupItems(client: { id: string; current_week: number; phase?: string }): Promise<SetupItem[]> {
  const today = todayIST()
  const weekday = isoWeekday(today) // 5 = Fri, 6 = Sat, 7 = Sun
  const checkinWindow = weekday >= 5

  const [pledge, identity, weekly, photoWeeks, lastAssessment] = await Promise.all([
    supabase.from('commitment_pledges').select('id').eq('client_id', client.id).maybeSingle(),
    supabase.from('identity_cards').select('id').eq('client_id', client.id).limit(1),
    checkinWindow && client.current_week
      ? supabase.from('weekly_checkins').select('id').eq('client_id', client.id).eq('week_number', client.current_week).maybeSingle()
      : Promise.resolve({ data: { id: 'n/a' } }),
    supabase.from('progress_photos').select('week_number').eq('client_id', client.id),
    supabase.from('assessments').select('assessed_at').eq('client_id', client.id).order('assessed_at', { ascending: false, nullsFirst: false }).limit(1),
  ])

  const items: SetupItem[] = []
  if (shouldSuggestInstall()) items.push({ key: 'install', icon: 'rocket', title: 'Put GFM 1:1 on your Home Screen', subtitle: 'Opens like an app · 1 minute', href: '/me/guide' })
  else if (platform() !== 'other' && (await pushStatus().catch(() => 'unsupported')) === 'off') {
    items.push({ key: 'reminders', icon: 'bell', title: 'Turn on reminders', subtitle: 'Nudges only when something’s still to do', href: '/me/reminders' })
  }
  if (!weekly.data) items.push({ key: 'weekly', icon: 'clipboard', title: `Week ${client.current_week} check-in`, subtitle: 'About 10 minutes · weight, measurements', href: '/checkin', badge: weekday === 7 ? 'Due today' : 'Due Sun' })
  const sets = (photoWeeks.data || []).map((r) => ({ week: r.week_number ?? 1 }))
  if (!photoWeeks.error && photosDue(sets, client.current_week, client.phase || '')) {
    items.push({ key: 'photos', icon: 'camera', title: 'Progress photos', subtitle: 'Front, side, back · 2 minutes', href: '/me/photos', badge: 'Due' })
  }
  // 7-parameter assessment: baseline first, then every 14 days
  if (!lastAssessment.error && isAssessmentDue(lastAssessment.data || [])) {
    const first = !(lastAssessment.data || []).length
    items.push({
      key: 'assessment',
      icon: 'activity',
      title: first ? 'Set your fitness baseline' : 'Fitness assessment',
      subtitle: '7 tests · about 30 minutes',
      href: '/assessment',
      badge: 'Due',
    })
  }
  if (!pledge.data) items.push({ key: 'pledge', icon: 'pen', title: 'Sign your pledge', subtitle: 'Your promise to yourself', href: '/pledge' })
  if (!identity.data?.length) items.push({ key: 'identity', icon: 'target', title: 'Purpose & identity', subtitle: 'Your why, values and vision', href: '/identity' })
  return items
}
