import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { AuthError, authErrorResponse, requireCoach } from '@/lib/supabase/serverAuth'
import { addDaysIST, todayIST } from '@/lib/utils/istDate'
import { fetchBreaks } from '@/lib/breaks/fetch'
import { loadNeeds } from '@/lib/coach/loadNeeds'
import { waPhone } from '@/lib/coach/needsYou'
import { checkinStreak } from '@/lib/checkin/streak'
import { isOnBreak, programmeWeek } from '@/lib/utils/programmeWeek'
import { daysLeft, subscriptionEndDate, weeksToCover } from '@/lib/utils/subscription'
import { ASSESSMENT_SELECT, LEGACY_SELECT, computeProgress, type AssessmentRow } from '@/lib/assessment/progress'
import {
  STAGES,
  computeMoments,
  inchesLost,
  lossFrom,
  SITES,
  type ClientFacts,
  type PastAsk,
  type Stage,
  type WaitingAsk,
} from '@/lib/coach/referrals'

// Referral Moments (lib/coach/referrals.ts): who's ready to be asked, asks
// waiting on a reply, and the referred-leads tracker. Coach only.
const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } }
)

const NOT_SET_UP = 'Referrals aren’t set up yet: run supabase/referrals.sql in the Supabase SQL Editor.'
const missingTable = (msg: string) => /referral_(asks|leads)|schema cache|does not exist/i.test(msg)

function fail(err: unknown, what: string) {
  if (err instanceof AuthError) return authErrorResponse(err)
  const msg = (err as Error).message || String(err)
  console.error(`Referrals ${what} failed`, err)
  return NextResponse.json({ error: missingTable(msg) ? NOT_SET_UP : msg }, { status: missingTable(msg) ? 503 : 500 })
}

export async function GET() {
  try {
    await requireCoach()
    const today = todayIST()
    const now = new Date()
    const breaks = await fetchBreaks(admin)

    const sites = SITES.join(', ')
    const [clients, metrics, weekly, daily, asks, leads, needs] = await Promise.all([
      admin.from('clients').select('id, full_name, phone, status, start_date, program_duration_weeks, subscription_end_date'),
      admin.from('body_metrics').select(`client_id, recorded_at, weight_kg, ${sites}`).order('recorded_at', { ascending: true }),
      admin.from('weekly_checkins').select(`client_id, submitted_at, weight_kg, ${sites}`).order('submitted_at', { ascending: true }),
      admin.from('daily_checkins').select('client_id, checkin_date, submitted_at').gte('checkin_date', addDaysIST(today, -60)),
      admin.from('referral_asks').select('id, client_id, stage, status, trigger_text, asked_at').order('asked_at', { ascending: false }),
      admin.from('referral_leads').select('*').order('created_at', { ascending: false }),
      loadNeeds(admin, today, breaks),
    ])
    for (const r of [clients, metrics, weekly, daily, asks, leads]) if (r.error) throw new Error(r.error.message)

    // Assessments: fall back if the seven-parameter columns aren't there yet
    let assess = await admin.from('assessments').select(`client_id, ${ASSESSMENT_SELECT}`)
    if (assess.error?.code === '42703') assess = await admin.from('assessments').select(`client_id, ${LEGACY_SELECT}`)
    if (assess.error) throw new Error(assess.error.message)

    const group = <T extends { client_id: string }>(rows: T[] | null) => {
      const m = new Map<string, T[]>()
      for (const r of rows || []) m.set(r.client_id, [...(m.get(r.client_id) || []), r])
      return m
    }
    type Row = Record<string, string | number | null> & { client_id: string }
    const startBy = new Map<string, Row>()
    for (const r of (metrics.data || []) as unknown as Row[]) if (!startBy.has(r.client_id)) startBy.set(r.client_id, r)
    const weeklyBy = group(weekly.data as unknown as Row[])
    const dailyBy = group(daily.data)
    const assessBy = group(assess.data as unknown as (AssessmentRow & { client_id: string })[])
    const tierBy = new Map(needs.map((n) => [n.clientId, n.tier]))

    const facts: ClientFacts[] = (clients.data || []).map((c) => {
      const b = breaks.get(c.id) || []
      const start = startBy.get(c.id) || null
      const wk = weeklyBy.get(c.id) || []
      const progress = computeProgress(assessBy.get(c.id) || []).filter((p) => p.tests >= 2)
      const best = progress.sort((x, y) => y.score - x.score)[0]
      return {
        clientId: c.id,
        name: c.full_name || 'Client',
        phone: waPhone(c.phone),
        active: (c.status || 'active') === 'active',
        onBreak: isOnBreak(b, today),
        week: programmeWeek(c.start_date, b, today),
        streak: checkinStreak(dailyBy.get(c.id) || [], today, b),
        kgLost: lossFrom(start, wk, 'weight_kg'),
        inchesLost: inchesLost(start, wk),
        bestAssessment: best ? { parameter: best.parameter, score: best.score } : null,
        daysLeft: c.start_date || c.subscription_end_date ? daysLeft(c, today, b) : null,
        needsTier: tierBy.get(c.id) ?? null,
      }
    })

    const past = (asks.data || []) as PastAsk[]
    const moments = computeMoments(facts, past, now)
    const factBy = new Map(facts.map((f) => [f.clientId, f]))
    const waiting: WaitingAsk[] = past
      .filter((a) => a.status === 'asked')
      .map((a) => {
        const f = factBy.get(a.client_id)
        const name = f?.name || 'Client'
        return { ...a, name, firstName: name.split(/\s+/)[0], phone: f?.phone ?? null }
      })
    const names = Object.fromEntries((clients.data || []).map((c) => [c.id, c.full_name || 'Client']))

    return NextResponse.json({ today, moments, waiting, leads: leads.data || [], names })
  } catch (err) {
    return fail(err, 'load')
  }
}

type Body =
  | { action: 'ask'; clientId: string; stage: Stage; win?: string }
  | { action: 'outcome'; askId: string; status: 'referred' | 'not_now' | 'asked' }
  | { action: 'add_lead'; referrerId: string | null; askId?: string | null; name: string; phone?: string; note?: string }
  | { action: 'update_lead'; id: string; status?: string; reward?: 'extra_month' | 'discount_20' | null; note?: string }
  | { action: 'give_reward'; id: string }
  | { action: 'delete_lead'; id: string }

const LEAD_STATUS = ['new', 'contacted', 'call_booked', 'joined', 'not_interested']

export async function POST(req: Request) {
  try {
    await requireCoach()
    const body = (await req.json()) as Body
    const bad = (m: string) => NextResponse.json({ error: m }, { status: 400 })

    switch (body.action) {
      case 'ask': {
        if (!body.clientId || !STAGES.includes(body.stage)) return bad('Missing client or stage')
        const { data, error } = await admin
          .from('referral_asks')
          .upsert({ client_id: body.clientId, stage: body.stage, status: 'asked', trigger_text: body.win || null, asked_at: new Date().toISOString(), outcome_at: null }, { onConflict: 'client_id,stage' })
          .select()
          .single()
        if (error) throw new Error(error.message)
        return NextResponse.json({ ask: data })
      }
      case 'outcome': {
        if (!['referred', 'not_now', 'asked'].includes(body.status)) return bad('Bad status')
        const { error } = await admin
          .from('referral_asks')
          .update({ status: body.status, outcome_at: body.status === 'asked' ? null : new Date().toISOString() })
          .eq('id', body.askId)
        if (error) throw new Error(error.message)
        return NextResponse.json({ ok: true })
      }
      case 'add_lead': {
        const name = (body.name || '').trim()
        if (!name) return bad('Add the referred person’s name')
        const { data, error } = await admin
          .from('referral_leads')
          .insert({ referrer_id: body.referrerId || null, ask_id: body.askId || null, name, phone: body.phone?.trim() || null, note: body.note?.trim() || null })
          .select()
          .single()
        if (error) throw new Error(error.message)
        // A lead from an ask means the client referred
        if (body.askId) await admin.from('referral_asks').update({ status: 'referred', outcome_at: new Date().toISOString() }).eq('id', body.askId)
        return NextResponse.json({ lead: data })
      }
      case 'update_lead': {
        const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
        if (body.status !== undefined) {
          if (!LEAD_STATUS.includes(body.status)) return bad('Bad status')
          patch.status = body.status
        }
        if (body.reward !== undefined) patch.reward = body.reward
        if (body.note !== undefined) patch.note = body.note
        const { data, error } = await admin.from('referral_leads').update(patch).eq('id', body.id).select().single()
        if (error) throw new Error(error.message)
        return NextResponse.json({ lead: data })
      }
      case 'give_reward': {
        // Marks the referrer's reward as given. "30 days free coaching" also pushes
        // their subscription end date out by 30 days (same as a renewal:
        // programme length kept in step so "Week X of Y" keeps running).
        const { data: lead, error } = await admin.from('referral_leads').select('*').eq('id', body.id).single()
        if (error) throw new Error(error.message)
        if (lead.status !== 'joined') return bad('The reward is given once the referred person has joined')
        if (!lead.reward) return bad('Pick the reward first: 30 days free coaching or 20% off')
        if (lead.reward_given_at) return bad('Reward already given')
        let newEnd: string | null = null
        if (lead.reward === 'extra_month' && lead.referrer_id) {
          const { data: c, error: cErr } = await admin
            .from('clients')
            .select('id, start_date, program_duration_weeks, subscription_end_date')
            .eq('id', lead.referrer_id)
            .single()
          if (cErr) throw new Error(cErr.message)
          const b = (await fetchBreaks(admin, [c.id])).get(c.id) || []
          const end = subscriptionEndDate(c, b)
          if (!end) return bad('The referrer has no start date yet, so there’s no end date to extend')
          newEnd = addDaysIST(end, 30)
          const weeks = weeksToCover(c.start_date, newEnd, b)
          const { error: uErr } = await admin
            .from('clients')
            .update({ subscription_end_date: newEnd, ...(weeks ? { program_duration_weeks: weeks } : {}) })
            .eq('id', c.id)
          if (uErr) throw new Error(uErr.message)
        }
        const { data: saved, error: sErr } = await admin
          .from('referral_leads')
          .update({ reward_given_at: new Date().toISOString(), updated_at: new Date().toISOString() })
          .eq('id', body.id)
          .select()
          .single()
        if (sErr) throw new Error(sErr.message)
        return NextResponse.json({ lead: saved, newEnd })
      }
      case 'delete_lead': {
        const { error } = await admin.from('referral_leads').delete().eq('id', body.id)
        if (error) throw new Error(error.message)
        return NextResponse.json({ ok: true })
      }
      default:
        return bad('Unknown action')
    }
  } catch (err) {
    return fail(err, 'update')
  }
}
