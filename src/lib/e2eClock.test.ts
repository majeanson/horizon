import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { readScanned, sourceFiles } from './buildGuardScan'

// EVERY SPEC LIVES IN THE SAME DECEMBER.
//
// The app projects a profile from « now » (lib/today.ts), and the specs expect exact ages and amounts. Run on
// 2027-01-05 (2026-12-18, measured), 8 of the 73 tests in bridge, detail, examples, kids, ledger, live, questions and
// results failed on a figure: a chart that read « de 2026 à 2076 » read « de 2027 », the example households were a year older and their
// answers moved (57 → 58 ans, 68 → 67, « 27 ans » gone from the heir's comparison). Nothing in the app was wrong; the
// suite was simply reading the calendar. So the specs take `test` from e2e/test.ts, whose context starts every page's
// clock at the same December 2026 moment — and a spec that takes `test` straight from @playwright/test gets the real
// clock back, silently, until the next 1st of January turns it red.
//
// A type-only import (`import type { Page }`, `import('@playwright/test').Page`) carries no clock and is fine.

const e2eDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'e2e')

// An import that brings a VALUE from @playwright/test: `import { test } …`, `import { expect, test, type Page } …`.
// Not `import type { … }` and not the inline `import('@playwright/test').Page` type.
const VALUE_IMPORT = /^\s*import\s+(?!type\b)[^;]*?\bfrom\s+['"]@playwright\/test['"]/gm

const ALLOWED: Record<string, string> = {
  // The service-worker harness runs on its own config against the PROD bundle and reads nothing dated.
  'sw.spec.ts': 'its own harness (e2e/sw.config.ts) on the built bundle; it checks offline caching, not a dated figure',
}

function scan(): string[] {
  return sourceFiles(e2eDir)
    .filter((f) => f.endsWith('.spec.ts'))
    .filter((f) => [...readScanned(f).matchAll(VALUE_IMPORT)].length > 0)
    .map((f) => relative(e2eDir, f).split(sep).join('/'))
}

describe('every main-suite spec runs on the pinned clock', () => {
  it('the detector sees a value import and none of the type-only ones', () => {
    const fixture = [
      `import { expect, test } from '@playwright/test'`, // ← 1
      `import { test, expect, type Page } from "@playwright/test"`, // ← 2
      `import {\n  expect,\n  test,\n} from '@playwright/test'`, // ← 3 (prettier's broken-up form)
      `import type { Page } from '@playwright/test'`, // type only
      `const f = (p: import('@playwright/test').Page) => p`, // inline type
      `import { expect, test } from './test'`, // the right one
    ].join('\n')
    expect([...fixture.matchAll(VALUE_IMPORT)]).toHaveLength(3)
  })

  const specs = sourceFiles(e2eDir).filter((f) => f.endsWith('.spec.ts'))
  const found = scan()

  it('walks the real suite (an empty walk proves nothing)', () => {
    expect(specs.length).toBeGreaterThan(80)
  })

  it('no spec takes `test` from @playwright/test: it comes from e2e/test.ts, with the clock', () => {
    expect(found.filter((f) => !ALLOWED[f])).toEqual([])
  })

  it('every allowed spec still exists and still needs its exemption', () => {
    expect(Object.keys(ALLOWED).filter((f) => !found.includes(f))).toEqual([])
  })
})
