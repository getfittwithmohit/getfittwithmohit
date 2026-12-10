import { addDaysIST, todayIST } from '@/lib/utils/istDate'

// The one place that works out a client's programme week.
//
// Weeks count from start_date, but days inside a break (client_breaks,
// recorded with Pause / Resume on the client profile) don't count. A client
// who stopped in Week 12 comes back in Week 13, and while on a break their
// week stays frozen. With no breaks this is plain (days since start / 7) + 1.
//
// All dates are India-time 'YYYY-MM-DD' strings.

export interface ClientBreak {
  id?: string
  start_date: string // first day of the break
  end_date: string | null // last day of the break; null = still on it
  note?: string | null
}

const day = (v: string) => v.slice(0, 10)

function daysBetween(from: string, to: string): number {
  const utc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))
  return Math.round((utc(day(to)) - utc(day(from))) / 86400000)
}

// Break days in [from, to) — from inclusive, to exclusive.
export function breakDaysBetween(breaks: ClientBreak[] | null | undefined, from: string, to: string): number {
  let n = 0
  for (const b of breaks || []) {
    const s = day(b.start_date) > day(from) ? day(b.start_date) : day(from)
    const lastPlusOne = b.end_date ? addDaysIST(day(b.end_date), 1) : day(to)
    const e = lastPlusOne < day(to) ? lastPlusOne : day(to)
    if (e > s) n += daysBetween(s, e)
  }
  return n
}

// Days of programme from start up to (not including) `at`, break days left out.
export function activeDays(startDate: string, breaks: ClientBreak[] | null | undefined, at: string = todayIST()): number {
  if (day(at) <= day(startDate)) return 0
  return daysBetween(startDate, at) - breakDaysBetween(breaks, startDate, at)
}

export function programmeWeek(startDate: string | null | undefined, breaks?: ClientBreak[] | null, at: string = todayIST()): number {
  if (!startDate) return 1
  // On a break, the week stays at the last week they actually trained in
  const onBreak = breakOn(breaks, at)
  const when = onBreak && day(onBreak.start_date) > day(startDate) ? addDaysIST(day(onBreak.start_date), -1) : at
  return Math.max(1, Math.floor(activeDays(startDate, breaks, when) / 7) + 1)
}

// The break `date` falls in, if any.
export function breakOn(breaks: ClientBreak[] | null | undefined, date: string = todayIST()): ClientBreak | null {
  return (
    (breaks || []).find((b) => day(b.start_date) <= day(date) && (!b.end_date || day(b.end_date) >= day(date))) || null
  )
}

export function isOnBreak(breaks: ClientBreak[] | null | undefined, date: string = todayIST()): boolean {
  return !!breakOn(breaks, date)
}

// First day back after the most recent break that has ended by `today`
// (null if they've never come back from one).
export function lastResumeDate(breaks: ClientBreak[] | null | undefined, today: string = todayIST()): string | null {
  let latest: string | null = null
  for (const b of breaks || []) {
    if (!b.end_date || day(b.end_date) >= day(today)) continue
    const back = addDaysIST(day(b.end_date), 1)
    if (!latest || back > latest) latest = back
  }
  return latest
}

// The later of the start date and the last resume date: where "recent
// activity" rules (grace days, check-in gaps) should start counting from.
export function restartDate(startDate: string | null | undefined, breaks: ClientBreak[] | null | undefined, today: string = todayIST()): string | null {
  const start = startDate ? day(startDate) : null
  const back = lastResumeDate(breaks, today)
  if (!start) return back
  return back && back > start ? back : start
}
