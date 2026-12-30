import { leavingDate } from './dbPension.ts'
import type { YearMonth } from './rrq.ts'
import type { Person } from './types.ts'

/** The share of a year a person who leaves at `leaving` is employed: 1 before that year, the months before the birthday in it, 0 after. */
export function workFraction(leaving: YearMonth, year: number): number {
  if (year < leaving.year) return 1
  if (year === leaving.year) return (leaving.month - 1) / 12
  return 0
}

/**
 * The year just ended, when its earnings must be ESTIMATED from the salary, and the share of it the person worked; null when nothing is to be estimated.
 *
 * On 1 January the year just ended leaves the projection (which pays the salary from today's year on) and the relevé does not list it yet: without this it
 * would count as zero in the QPP pension of someone who changed nothing. Only that single year, and only when the year before it is in the history:
 * an older blank, or an empty history, still counts as zero, as the page says. A typed figure always wins, a typed 0 included (the KEY is what is looked for).
 *
 * It reads the person's own retirement age, not the age a scenario tries: whether they worked last year is a fact, and the page asks the same question.
 */
export function yearToEstimate(p: Person, today: YearMonth): { year: number; worked: number } | null {
  const year = today.year - 1
  if (p.salaryToday <= 0 || year in p.earningsHistory || !(year - 1 in p.earningsHistory)) return null
  const worked = workFraction(leavingDate(p.birth, p.retirementAge), year)
  return worked > 0 ? { year, worked } : null
}
