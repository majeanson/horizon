import { describe, expect, it } from 'vitest'
import { EXAMPLES, EXAMPLE_IDS } from './golden/examples.ts'
import { GOLDEN_ASSUMPTIONS, GOLDEN_HOUSEHOLD } from './golden/household.fixture.ts'
import { resolve } from './projection.ts'
import type { YearMonth } from './rrq.ts'
import { makeRrqRules } from './rrqRules.ts'
import type { Person } from './types.ts'
import { yearToEstimate } from './yearJustEnded.ts'

// THE NEW YEAR. The salary is projected from today's year on and the relevé's list stops at the last year it printed: on 1 January the year just ended was in neither, and
// counted as zero in the QPP pension of someone who had edited nothing. The engine now estimates that ONE year from the salary; every other blank still counts as zero.

const A = GOLDEN_ASSUMPTIONS
const G = 1 + A.wageGrowth
const RULES = makeRrqRules({ inflation: A.inflation, wageGrowth: A.wageGrowth })
const DECEMBER: YearMonth = { year: 2026, month: 12 }
const JANUARY: YearMonth = { year: 2027, month: 1 }

/** Alex: born September 1981, 65 000 $ a year (under the ceiling), a history from 2002 through 2025, leaves at 62. */
const ALEX = GOLDEN_HOUSEHOLD.persons[1]
const at = (today: YearMonth, over: Partial<Person> = {}) => resolve({ ...ALEX, ...over }, { ...A, today }, {}, RULES)
const typed = (years: Record<number, number>): Partial<Person> => ({ earningsHistory: { ...ALEX.earningsHistory, ...years } })

describe('the same person in December 2026 and in January 2027', () => {
  it('2026 is not a hole: it is the salary, brought back by a year of wage growth', () => {
    expect(at(DECEMBER).earnings[2026]).toBeCloseTo(65_000, 2)
    expect(at(JANUARY).earnings[2026]).toBeCloseTo(65_000 / G, 2)
  })

  it('the QPP pension is the one a typed 2026 gives, not the one a zero gives', () => {
    const december = at(DECEMBER).rrq.monthly
    const january = at(JANUARY).rrq.monthly
    const filled = at(JANUARY, typed({ 2026: 65_000 / G })).rrq.monthly
    const hole = at(JANUARY, typed({ 2026: 0 })).rrq.monthly
    const seen = `December ${december}, January ${january}, 2026 typed ${filled}, 2026 at zero ${hole}`
    expect(january, seen).toBeCloseTo(filled, 2)
    expect(january, seen).toBeGreaterThan(hole + 10)
  })

  it('every example household still working has a 2026', () => {
    const working = EXAMPLE_IDS.flatMap((id) => EXAMPLES[id].household.persons.filter((p) => p.salaryToday > 0).map((p) => ({ id, p })))
    expect(working.length).toBeGreaterThan(10)
    for (const { id, p } of working) expect(resolve(p, { ...A, today: JANUARY }, {}, RULES).earnings[2026], `${id} ${p.name}`).toBeGreaterThan(0)
  })
})

describe('what is typed wins, and only the year just ended is estimated', () => {
  const january = (over: Partial<Person>) => at(JANUARY, over).earnings
  const through = (last: number): Partial<Person> => ({ earningsHistory: Object.fromEntries(Object.entries(ALEX.earningsHistory).filter(([y]) => Number(y) <= last)) })

  it('a typed figure wins', () => {
    expect(january(typed({ 2026: 41_000 }))[2026]).toBe(41_000)
  })

  it('a typed 0 is an answer', () => {
    expect(january(typed({ 2026: 0 }))[2026]).toBe(0)
  })

  it('a gap of two years is left as it is', () => {
    const e = january(through(2024))
    expect(e[2025]).toBeUndefined()
    expect(e[2026]).toBeUndefined()
  })

  it('an older blank stays blank beside the estimated year', () => {
    const { 2020: _, ...rest } = ALEX.earningsHistory
    const e = january({ earningsHistory: rest })
    expect(e[2020]).toBeUndefined()
    expect(e[2026]).toBeGreaterThan(0)
  })

  it('an empty history is left empty', () => {
    expect(january({ earningsHistory: {} })[2026]).toBeUndefined()
  })

  it('no salary, nothing to estimate from', () => {
    expect(january({ salaryToday: 0 })[2026]).toBeUndefined()
  })

  it('someone who left during the year keeps the part they worked: born in September, eight months', () => {
    expect(january({ retirementAge: 45 })[2026]).toBeCloseTo((65_000 / G) * (8 / 12), 2)
  })

  it('someone who left earlier gets nothing, nor does a birthday in January leave a part of the year', () => {
    expect(january({ retirementAge: 44 })[2026]).toBeUndefined()
    expect(january({ retirementAge: 45, birth: { year: 1981, month: 1 } })[2026]).toBeUndefined()
  })

  it('an age tried by a scenario does not rewrite last year: someone who left in 2025 did not work in 2026', () => {
    const left = { ...ALEX, retirementAge: 44 }
    expect(resolve(left, { ...A, today: JANUARY }, { retirementAge: { spouse: 60 } }, RULES).earnings[2026]).toBeUndefined()
  })

  it('says which year and how much of it, and leaves the profile alone', () => {
    const before = JSON.stringify(ALEX)
    expect(yearToEstimate(ALEX, JANUARY)).toEqual({ year: 2026, worked: 1 })
    expect(yearToEstimate(ALEX, DECEMBER)).toBeNull()
    at(JANUARY)
    expect(JSON.stringify(ALEX)).toBe(before)
  })
})
