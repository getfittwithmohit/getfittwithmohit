import { addDaysIST, istDate } from '@/lib/utils/istDate'

// The one streak shown everywhere: consecutive days with an on-time daily
// check-in. Same rule the XP streak bonuses use (gfm_xp_events in
// supabase/xp_v2.sql): a check-in counts when it was submitted on its own
// India-time day. Today not checked in yet doesn't break it — the streak
// stays alive until the day is over.

export const STREAK_LOOKBACK_DAYS = 400

export function checkinStreak(
  rows: { checkin_date: string; submitted_at: string }[],
  today: string,
): number {
  const onTime = new Set(
    rows.filter((r) => r.submitted_at && istDate(new Date(r.submitted_at)) === r.checkin_date).map((r) => r.checkin_date),
  )
  let day = onTime.has(today) ? today : addDaysIST(today, -1)
  let n = 0
  while (onTime.has(day)) {
    n++
    day = addDaysIST(day, -1)
  }
  return n
}
