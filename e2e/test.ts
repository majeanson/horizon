import { test as base, type BrowserContext } from '@playwright/test'

export { expect } from '@playwright/test'
export type { Browser, BrowserContext, Download, Locator, Page, Route } from '@playwright/test'

// THE SPECS' CALENDAR. The app reads « now » in one place (src/lib/today.ts) and projects every profile from it, so a
// spec that expects an exact age or amount silently depends on the year it runs in — and from 2027-01-01 the engine
// projects the 2026 figures (params/index.ts `KNOWN`), which moves amounts. Every main-suite spec imports `test` from
// HERE (src/lib/e2eClock.test.ts fails the build on a direct import), and each page starts at the same December 2026
// moment. e2e/new-year.spec.ts is the one spec that asks for January 2027 on purpose.
//
// The clock is SHIFTED, not frozen: `new Date()` and `Date.now()` start at the pinned moment and keep running, because
// lib/motion.ts measures elapsed time with `Date.now()` (page.clock.setFixedTime would stall its waits). Everything
// else about `Date` — `new Date(value)`, `Date.parse`, `Date.UTC`, `instanceof Date` — is untouched.

/** Noon, Toronto time, in mid-December 2026: what « today » is for every spec unless it says otherwise. */
export const PINNED = '2026-12-15T12:00:00-05:00'
/** The year a spec lives in — the year of {@link PINNED}. */
export const THIS_YEAR = Number(PINNED.slice(0, 4))

// Runs in the page, before any of its scripts. `offset` is computed once in Node, so a reload or a navigation inside the
// same test resumes the same shifted time instead of jumping back to the pinned instant.
function shift(offset: number): void {
  const Real = Date
  const realNow = Real.now.bind(Real)
  const now = (): number => realNow() + offset
  const Shifted = new Proxy(Real, {
    construct: (target, args: unknown[], newTarget) => Reflect.construct(target, args.length ? args : [now()], newTarget),
    // `Date()` called without `new` returns the current time as a string.
    apply: () => new Real(now()).toString(),
  })
  Real.now = now
  ;(globalThis as { Date: DateConstructor }).Date = Shifted
}

/** Give `context` the shifted clock, starting at `at`. The `test` below does it for the context each test gets; a spec that opens its own with `browser.newContext` calls this on it. */
export async function shiftClock(context: BrowserContext, at: string = PINNED): Promise<void> {
  const offset = Date.parse(at) - Date.now()
  await context.addInitScript(shift, offset)
}

export const test = base.extend<{ clockAt: string }>({
  /** When the test's clock starts: `test.use({ clockAt: '2027-01-05T12:00:00-05:00' })` to move it. */
  clockAt: [PINNED, { option: true }],
  context: async ({ context, clockAt }, use) => {
    await shiftClock(context, clockAt)
    await use(context)
  },
})
