import { addDaysIST, istDate } from '@/lib/utils/istDate'
import { isOnBreak, type ClientBreak } from '@/lib/utils/programmeWeek'

// The one streak shown everywhere: consecutive days with an on-time daily
// check-in. Same rule the XP streak bonuses use (gfm_xp_events in
// supabase/xp_v2.sql): a check-in counts when it was submitted on its own
// India-time day. Today not checked in yet doesn't break it — the streak
// stays alive until the day is over. Break days (Pause / Resume) are skipped,
// so a streak is frozen during a break, matching supabase/client_breaks.sql.

export const STREAK_LOOKBACK_DAYS = 400

export function checkinStreak(
  rows: { checkin_date: string; submitted_at: string }[],
  today: string,
  breaks?: ClientBreak[] | null,
): number {
  const onTime = new Set(
    rows.filter((r) => r.submitted_at && istDate(new Date(r.submitted_at)) === r.checkin_date).map((r) => r.checkin_date),
  )
  const hasBreaks = !!breaks?.length
  // The active day before `d`, stepping over break days
  const prev = (d: string) => {
    let p = addDaysIST(d, -1)
    for (let guard = 0; hasBreaks && guard < 3660 && isOnBreak(breaks, p) && !onTime.has(p); guard++) p = addDaysIST(p, -1)
    return p
  }
  let day = onTime.has(today) ? today : prev(today)
  let n = 0
  while (onTime.has(day)) {
    n++
    day = prev(day)
  }
  return n
}
