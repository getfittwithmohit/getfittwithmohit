'use client'

import { useEffect, useMemo, useState } from 'react'
import { useAuthGuard } from '@/hooks/useAuthGuard'
import { useClient } from '@/hooks/useClient'
import { Icon } from '@/components/ui/Icon'
import { T } from '@/components/ui/ios'
import { PageLoader } from '@/components/ui/PageLoader'
import { getClientXp, getDailyCheckins, getLeaderboard, type XpEvent } from '@/lib/supabase/queries/dailyCheckin'
import { getIdentityStatement } from '@/lib/supabase/queries/workouts'
import { getCheckinDays } from '@/lib/today/loadToday'
import { checkinStreak } from '@/lib/checkin/streak'
import { getClientBreaks } from '@/lib/supabase/queries/breaks'
import { levelFor } from '@/lib/constants/dailyCheckin'
import { getPhotoSets, mergeWeek, signPaths } from '@/lib/photos/progressPhotos'
import { todayIST } from '@/lib/utils/istDate'
import { recapWeek } from '@/lib/today/recapWeek'
import { bookingUrlFor } from '@/lib/calcom/links'
import { DEFAULT_IDENTITY } from '@/components/today/IdentityHeader'
import { go } from '@/lib/ui/navigate'

// "Your week": the Sunday mirror. A swipe-through recap of the week built
// from the client's own XP history, check-ins and photos. Opens from Today
// on Sunday and Monday (Monday shows last week).

type Slide = { key: string; eyebrow: string; big: string; line: string; extra?: React.ReactNode }

const fmt = (iso: string, opts: Intl.DateTimeFormatOptions) => {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', { ...opts, timeZone: 'UTC' })
}

export default function WeekRecapPage() {
  const { checking } = useAuthGuard()
  const { client, loading } = useClient()
  const [slides, setSlides] = useState<Slide[] | null>(null)
  const [i, setI] = useState(0)

  const today = useMemo(() => todayIST(), [])
  const week = useMemo(() => recapWeek(today), [today])

  useEffect(() => {
    if (checking || loading || !client) return
    let cancelled = false
    const safe = <T,>(p: Promise<T>) => p.catch(() => null)
    Promise.all([
      safe(getClientXp(client.id)),
      safe(getDailyCheckins(client.id, week.start)),
      safe(getCheckinDays(client.id, today)),
      safe(getLeaderboard(week.last ? 'last_week' : 'week')),
      safe(week.last ? Promise.resolve(null) : getLeaderboard('last_week')),
      safe(getIdentityStatement(client.id)),
      safe(getPhotoSets(client.id)),
      safe(getClientBreaks(client.id)),
    ]).then(async ([xp, daily, days, board, prevBoard, identity, photos, breaks]) => {
      if (cancelled) return
      const inWeek = (d: string) => d >= week.start && d <= week.end
      const events: XpEvent[] = (xp || []).filter((e) => inWeek(e.event_date))
      const count = (...sources: string[]) => events.filter((e) => sources.includes(e.source)).length
      const xpWeek = events.reduce((s, e) => s + e.points, 0)
      const xpAll = (xp || []).reduce((s, e) => s + e.points, 0)
      const level = levelFor(xpAll)
      const checkins = (daily || []).filter((d) => inWeek(d.checkin_date)).length
      const dayCount = Math.min(7, Math.round((Date.parse(week.last ? week.end : today) - Date.parse(week.start)) / 86400000) + 1)
      const workouts = count('Workout completed in app', 'Workout done')
      const prs = count('Personal best')
      const protein = count('Protein target hit')
      const allMeals = count('Every meal logged')
      const rituals = count('Full daily ritual')
      const streak = days ? checkinStreak(days, today, breaks) : 0
      const wins = (daily || []).filter((d) => inWeek(d.checkin_date) && d.daily_win?.trim()).sort((a, b) => a.checkin_date.localeCompare(b.checkin_date)).map((d) => d.daily_win!.trim())
      const byDay = new Map<string, number>()
      for (const e of events) byDay.set(e.event_date, (byDay.get(e.event_date) || 0) + e.points)
      const best = [...byDay.entries()].sort((a, b) => b[1] - a[1])[0]
      const me = (board || []).find((r) => r.is_me)
      const prev = (prevBoard || []).find((r) => r.is_me)

      const s: Slide[] = []
      s.push({
        key: 'open',
        eyebrow: `${fmt(week.start, { day: 'numeric', month: 'short' })} – ${fmt(week.end, { day: 'numeric', month: 'short' })}`,
        big: `+${xpWeek} XP`,
        line: `Your ${week.last ? 'last' : ''} week, ${client.full_name?.split(' ')[0] || 'champ'}. ${level.name} · Level ${level.number}.`.replace('  ', ' '),
      })
      s.push({
        key: 'showed',
        eyebrow: 'You showed up',
        big: `${checkins}/${dayCount}`,
        line: checkins >= dayCount ? 'Every single day. That’s who you are now 🔥' : checkins >= dayCount - 2 ? `Strong week. ${streak > 1 ? `${streak}-day streak going.` : 'Close the gaps next week.'}` : 'Some days slipped. Next week: never miss twice.',
      })
      if (workouts || prs) s.push({ key: 'train', eyebrow: 'Training', big: `${workouts} workout${workouts === 1 ? '' : 's'}`, line: prs ? `And ${prs} personal best${prs === 1 ? '' : 's'} 💪` : 'Every session is a vote for the new you.' })
      if (protein || allMeals) s.push({ key: 'eat', eyebrow: 'Nutrition', big: `${protein} protein day${protein === 1 ? '' : 's'}`, line: allMeals ? `Every meal logged on ${allMeals} day${allMeals === 1 ? '' : 's'}.` : 'Hit your protein and the rest gets easier.' })
      if (rituals) s.push({ key: 'ritual', eyebrow: 'Morning ritual', big: `${rituals} morning${rituals === 1 ? '' : 's'}`, line: 'You started the day as the person you’re becoming.' })
      if (best) s.push({ key: 'best', eyebrow: 'Best day', big: fmt(best[0], { weekday: 'long' }), line: `+${best[1]} XP. Do that day again.` })
      if (wins.length) {
        s.push({
          key: 'wins',
          eyebrow: 'Your wins',
          big: `${wins.length} win${wins.length === 1 ? '' : 's'}`,
          line: '',
          extra: <ul className="m-0 p-0 list-none flex flex-col gap-2 text-left">{wins.slice(-4).map((w, k) => <li key={k} className="rounded-2xl px-4 py-3 text-base" style={{ background: 'rgba(255,255,255,0.08)' }}>🏅 {w}</li>)}</ul>,
        })
      }
      if (me && !me.is_hidden) {
        const moved = prev && !prev.is_hidden ? prev.rank - me.rank : 0
        s.push({ key: 'rank', eyebrow: 'Leaderboard', big: `#${me.rank}`, line: moved > 0 ? `Up ${moved} place${moved === 1 ? '' : 's'} on last week 🚀` : moved < 0 ? `Down ${-moved}. Plenty of week left to climb.` : `${me.xp} XP this week.` })
      }
      // Before → now once there are at least two photo weeks
      const weeks = [...new Set((photos || []).map((p) => p.week))].sort((a, b) => a - b)
      if (photos && weeks.length >= 2) {
        const first = mergeWeek(photos, weeks[0]).front
        const last = mergeWeek(photos, weeks[weeks.length - 1]).front
        const urls = await signPaths([first, last]).catch(() => ({} as Record<string, string>))
        if (first && last && urls[first] && urls[last]) {
          s.push({
            key: 'photos',
            eyebrow: 'Look how far',
            big: `Week ${weeks[0]} → ${weeks[weeks.length - 1]}`,
            line: '',
            extra: (
              <div className="grid grid-cols-2 gap-2">
                {[[urls[first], `Week ${weeks[0]}`], [urls[last], `Week ${weeks[weeks.length - 1]}`]].map(([u, l]) => (
                  <div key={l} className="relative aspect-[3/4] rounded-2xl overflow-hidden">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={u} alt={l} className="w-full h-full object-cover" />
                    <span className="absolute left-2 bottom-2 px-2 py-0.5 rounded-full text-xs font-bold" style={{ background: 'rgba(15,23,42,0.7)' }}>{l}</span>
                  </div>
                ))}
              </div>
            ),
          })
        }
      }
      s.push({
        key: 'close',
        eyebrow: 'Who you’re becoming',
        big: `“${(identity || DEFAULT_IDENTITY).trim()}”`,
        line: 'Talk it through with Coach Mohit on your review call.',
        extra: (
          <div className="flex flex-col gap-2">
            <a href={bookingUrlFor(client)} target="_blank" rel="noopener noreferrer" className="h-[54px] rounded-2xl flex items-center justify-center text-[17px] font-bold" style={{ background: T.cyan, color: '#0a0f1a' }}>
              Book my review call
            </a>
            <button type="button" onClick={() => go('/home')} className="h-[50px] rounded-2xl text-base font-semibold text-white" style={{ background: 'rgba(255,255,255,0.1)' }}>
              Back to Today
            </button>
          </div>
        ),
      })
      setSlides(s)
    })
    return () => { cancelled = true }
  }, [checking, loading, client, week, today])

  if (checking || loading || !slides) return <PageLoader />

  const slide = slides[i]
  const last = i === slides.length - 1
  const next = () => (last ? null : setI(i + 1))
  const back = () => setI(Math.max(0, i - 1))

  return (
    <div className="fixed inset-0 z-50 flex flex-col text-white select-none" style={{ background: `radial-gradient(120% 80% at 50% 0%, #243056 0%, ${T.navy} 60%)` }}>
      <div className="px-4 pt-[max(env(safe-area-inset-top),12px)] flex flex-col gap-3">
        <div className="flex gap-1" aria-hidden="true">
          {slides.map((x, k) => (
            <span key={x.key} className="flex-1 h-1 rounded-full" style={{ background: k <= i ? T.cyan : 'rgba(255,255,255,0.2)' }} />
          ))}
        </div>
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold text-white/70">Your week · GFM 1:1</span>
          <button type="button" onClick={() => go('/home')} aria-label="Close" className="w-11 h-11 -mr-2 flex items-center justify-center text-white/80">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
      </div>

      <div className="relative flex-1 min-h-0">
        {/* Tap left third to go back, anywhere else for next (not on the last slide's buttons) */}
        {!last && (
          <>
            <button type="button" aria-label="Previous" onClick={back} className="absolute inset-y-0 left-0 w-1/3 z-10" />
            <button type="button" aria-label="Next" onClick={next} className="absolute inset-y-0 right-0 w-2/3 z-10" />
          </>
        )}
        <div key={slide.key} className="gfm-page h-full overflow-y-auto px-6 py-6 flex flex-col justify-center gap-4 max-w-lg mx-auto">
          <span className="text-xs font-bold tracking-[0.14em] uppercase" style={{ color: T.cyan }}>{slide.eyebrow}</span>
          <span className={`${slide.key === 'close' ? 'text-[30px]' : 'text-[52px]'} leading-[1.05] font-extrabold tracking-tight`}>{slide.big}</span>
          {slide.line && <span className="text-[19px] leading-snug text-white/80">{slide.line}</span>}
          {slide.extra}
        </div>
      </div>

      <div className="px-6 pb-[max(env(safe-area-inset-bottom),16px)] pt-2 flex items-center justify-between text-sm text-white/50">
        <button type="button" onClick={back} disabled={i === 0} className="min-h-11 px-2 flex items-center gap-1 disabled:opacity-0">
          <Icon name="chevron" size={16} className="rotate-180" />Back
        </button>
        <span>{i + 1} / {slides.length}</span>
        {!last ? (
          <button type="button" onClick={next} className="min-h-11 px-2 flex items-center gap-1 text-white">Next<Icon name="chevron" size={16} /></button>
        ) : <span className="w-14" />}
      </div>
    </div>
  )
}
