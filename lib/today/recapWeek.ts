import { addDaysIST } from '@/lib/utils/istDate'
import { isoWeekday } from '@/lib/utils/workouts'

// Which week the weekly recap covers: Monday–Sunday of this week, except on
// Monday, which looks back at the week just finished.
export function recapWeek(today: string) {
  const wd = isoWeekday(today)
  const monday = addDaysIST(today, -(wd - 1) - (wd === 1 ? 7 : 0))
  return { start: monday, end: addDaysIST(monday, 6), last: wd === 1 }
}

// Today shows the recap card on Sunday and Monday
export function recapDay(today: string) {
  const wd = isoWeekday(today)
  return wd === 7 || wd === 1
}
