import { NextRequest, NextResponse } from 'next/server'
import { AuthError, requireCoach, authErrorResponse } from '@/lib/supabase/serverAuth'
import { db, loadWeeklyReports, weekBounds } from '@/lib/weeklyReport/load'
import { emailHtml, emailSubject, type ReportPeriod } from '@/lib/weeklyReport/build'
import { sendEmailWithResult } from '@/lib/email/send'

export const maxDuration = 60

const isMissingTable = (e: { code?: string } | null) => e?.code === '42P01' || e?.code === 'PGRST205'

function periodOf(v: unknown): ReportPeriod {
  return v === 'last_week' ? 'last_week' : 'week'
}

function errorResponse(err: unknown) {
  if (err instanceof AuthError) return authErrorResponse(err)
  return NextResponse.json({ error: (err as { message?: string })?.message || 'Something went wrong' }, { status: 500 })
}

// GET ?period=week|last_week → every active client's report + what's been sent
export async function GET(req: NextRequest) {
  try {
    await requireCoach()
    const period = periodOf(req.nextUrl.searchParams.get('period'))
    const { weekStart, weekEnd, reports, leaderboard, leaderboardError } = await loadWeeklyReports(period)

    const { data: sends, error } = await db
      .from('weekly_report_sends')
      .select('client_id, channel, sent_at')
      .eq('week_start', weekStart)
    if (error && !isMissingTable(error)) throw error

    return NextResponse.json({
      weekStart,
      weekEnd,
      reports,
      leaderboard,
      leaderboardError,
      sends: sends || [],
      setupNeeded: !!error && isMissingTable(error),
    })
  } catch (err) {
    return errorResponse(err)
  }
}

// POST { action: 'mark' | 'unmark', clientId, period, channel: 'whatsapp' | 'email' }
// POST { action: 'email', clientId, period, force? }  — one client per request,
//      so the page can show progress and a failure never hides the others.
export async function POST(req: NextRequest) {
  try {
    await requireCoach()
    const body = await req.json()
    const period = periodOf(body.period)
    const clientId = String(body.clientId || '')
    if (!clientId) return NextResponse.json({ error: 'clientId is required' }, { status: 400 })
    const { weekStart } = weekBounds(period)

    if (body.action === 'mark' || body.action === 'unmark') {
      const channel = body.channel === 'email' ? 'email' : 'whatsapp'
      const q =
        body.action === 'mark'
          ? db.from('weekly_report_sends').upsert(
              { client_id: clientId, week_start: weekStart, channel, tier: body.tier || null, sent_at: new Date().toISOString() },
              { onConflict: 'client_id,week_start,channel' }
            )
          : db.from('weekly_report_sends').delete().eq('client_id', clientId).eq('week_start', weekStart).eq('channel', channel)
      const { error } = await q
      if (error) {
        if (isMissingTable(error)) {
          return NextResponse.json({ error: 'Run supabase/weekly_reports.sql in Supabase first' }, { status: 409 })
        }
        throw error
      }
      return NextResponse.json({ ok: true })
    }

    if (body.action === 'email') {
      const { data: already, error: sentErr } = await db
        .from('weekly_report_sends')
        .select('sent_at')
        .eq('client_id', clientId)
        .eq('week_start', weekStart)
        .eq('channel', 'email')
        .maybeSingle()
      if (sentErr && isMissingTable(sentErr)) {
        return NextResponse.json({ error: 'Run supabase/weekly_reports.sql in Supabase first' }, { status: 409 })
      }
      if (sentErr) throw sentErr
      if (already && !body.force) {
        return NextResponse.json({ error: 'Already emailed this week' }, { status: 409 })
      }

      const { reports } = await loadWeeklyReports(period)
      const report = reports.find((r) => r.clientId === clientId)
      if (!report) return NextResponse.json({ error: 'Client not found or not active' }, { status: 404 })
      if (!report.email) return NextResponse.json({ error: `${report.fullName} has no email address` }, { status: 400 })

      const result = await sendEmailWithResult({ to: report.email, subject: emailSubject(report), html: emailHtml(report) })
      if (!result.ok) return NextResponse.json({ error: result.error }, { status: 502 })

      const { error } = await db.from('weekly_report_sends').upsert(
        { client_id: clientId, week_start: weekStart, channel: 'email', tier: report.tier, sent_at: new Date().toISOString() },
        { onConflict: 'client_id,week_start,channel' }
      )
      if (error) throw new Error(`Email sent, but could not record it: ${error.message}`)
      return NextResponse.json({ ok: true })
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  } catch (err) {
    return errorResponse(err)
  }
}
