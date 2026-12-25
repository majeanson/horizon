import { act, cleanup, render, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CareView } from '../components/results/CareView.tsx'
import { ReverseView } from '../components/results/ReverseView.tsx'
import { SaveView } from '../components/results/SaveView.tsx'
import { SpendView } from '../components/results/SpendView.tsx'
import { GOLDEN_ASSUMPTIONS, GOLDEN_HOUSEHOLD } from '../engine/golden/household.fixture.ts'
import { CARE_START } from './careModel.ts'
import { saveAsFile } from './download.ts'
import { FUTURE_COPY } from './futureCopy.ts'
import { formatMoney } from './money.ts'
import { RESULTS_COPY } from './resultsCopy.ts'
import { REVERSE_COPY } from './reverseCopy.ts'
import { defaultProfile, type Profile } from './schema.ts'
import { forgetKeptAnswers } from './useOffThread.ts'
import { useRuns } from './useRuns.ts'

// RESULTS ON SCREEN, the review of 2026-10-19: what a figure on the page is read against, and what a download leaves behind.

class FakeWorker {
  static all: FakeWorker[] = []
  onmessage: ((e: { data: unknown }) => void) | null = null
  onerror: (() => void) | null = null
  posted: unknown[] = []
  constructor() {
    FakeWorker.all.push(this)
  }
  postMessage(m: unknown) {
    this.posted.push(m)
  }
  terminate() {}
  say(data: unknown) {
    this.onmessage?.({ data })
  }
}

beforeEach(() => {
  FakeWorker.all = []
  vi.useFakeTimers()
  vi.stubGlobal('Worker', FakeWorker)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const today = { year: 2026, month: 10 }
const withInflation = (inflation: number): Profile => {
  const p = defaultProfile(today)
  return { ...p, assumptions: { ...p.assumptions, inflation } }
}

describe('the runs on screen and the profile they were projected from', () => {
  it('the basis is the request the held answer belongs to — kept while a new one is worked out, moved only when it lands', () => {
    const a = withInflation(0.021)
    const b = withInflation(0.035)
    const { result, rerender } = renderHook(({ p }) => useRuns(p, today, ['plan'], true), { initialProps: { p: a } })
    expect(result.current.basis).toBeNull() // nothing held yet: nothing to read against
    act(() => void vi.advanceTimersByTime(0))
    act(() => FakeWorker.all[0].say([{ selection: 'plan', result: 'A' }]))
    expect(result.current.busy).toBe(false)
    expect(result.current.basis).toBe(a)
    // the person changes inflation: the runs on screen are still A's — and so must be what they are deflated with
    rerender({ p: b })
    expect(result.current.busy).toBe(true)
    expect(result.current.basis).toBe(a)
    act(() => void vi.advanceTimersByTime(1000))
    act(() => FakeWorker.all[FakeWorker.all.length - 1].say([{ selection: 'plan', result: 'B' }]))
    expect(result.current.busy).toBe(false)
    expect(result.current.basis).toBe(b)
  })
})

describe('a file handed to the browser', () => {
  it('its link is IN the page while clicked, and its address outlives the click (iOS fetches after click() returns)', () => {
    const created: string[] = []
    const revoked: string[] = []
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: () => (created.push('blob:x'), 'blob:x'), revokeObjectURL: (u: string) => void revoked.push(u) }))
    let attachedWhenClicked = false
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      attachedWhenClicked = document.body.contains(this)
    })
    saveAsFile('a,b\n1,2', 'plan.csv', 'text/csv;charset=utf-8')
    expect(click).toHaveBeenCalledTimes(1)
    expect(attachedWhenClicked).toBe(true)
    expect(revoked).toEqual([]) // not yet: the download has not been fetched
    vi.advanceTimersByTime(1000)
    expect(revoked).toEqual(['blob:x'])
    expect(document.querySelectorAll('a[download]').length).toBe(0) // and the page keeps no stray link
    click.mockRestore()
  })
})

describe('a figure held while a new age is worked out says the age it was worked out FOR', () => {
  const noop = () => {}
  const props = { household: GOLDEN_HOUSEHOLD, assumptions: GOLDEN_ASSUMPTIONS, onAge: noop, minAge: 50, maxAge: 70 }
  const workerFor = (what: (posted: unknown) => boolean) => FakeWorker.all.filter((w) => w.posted.some(what)).at(-1)!

  it('« Viser un âge »: the levers for 60, held while 65 is worked out, are worded for 60 — never « -2 years »', () => {
    const c = REVERSE_COPY.fr
    const { container, rerender } = render(<ReverseView {...props} age={60} />)
    act(() => void vi.advanceTimersByTime(2000))
    const reverse = workerFor((m) => (m as { req?: { what?: string } }).req?.what === 'reverse')
    act(() => reverse.say({ what: 'reverse', answer: { age: 60, works: false, spend: { current: 60_000, max: null }, save: null, earliest: 63, partTime: null, returns: null } }))
    expect(container.textContent).toContain(c.needs(60))
    rerender(<ReverseView {...props} age={65} />) // the slider moved: 65 is being worked out, 60's answer is still the one held
    expect(container.textContent).toContain(c.needs(60))
    expect(container.textContent).not.toContain(c.needs(65))
    expect(container.textContent).toContain(c.work(63, 3))
    expect(container.textContent).not.toContain(c.work(63, -2))
  })

  it('« Combien épargner ? »: the amount for 61, held while 62 is worked out, is « to retire at 61 »', () => {
    const q = RESULTS_COPY.fr.questions.save
    const { container, rerender } = render(<SaveView {...props} age={61} />)
    act(() => void vi.advanceTimersByTime(2000))
    act(() => FakeWorker.all.at(-1)!.say({ answer: { age: 61, extraPerYear: 1200 } }))
    expect(container.textContent).toContain(q.why(61))
    rerender(<SaveView {...props} age={62} />)
    expect(container.textContent).toContain(q.why(61))
    expect(container.textContent).not.toContain(q.why(62))
  })
})

// Each card used to be ONE live region: slider, hints, caveat and button were all read out at every answer. Only its sentence is, from an element that is there before the answer.
describe('a what-if card announces its sentence alone', () => {
  beforeEach(forgetKeptAnswers)
  const noop = () => {}
  const plan = { household: GOLDEN_HOUSEHOLD, assumptions: GOLDEN_ASSUMPTIONS }
  const ages = { ...plan, onAge: noop, minAge: 50, maxAge: 70 }
  const own = GOLDEN_HOUSEHOLD.spending.retiredToday
  const spendCard = (spend: number) => <SpendView {...plan} spend={spend} onSpend={noop} earliest={60} now={false} maxAge={70} />
  const careCard = <CareView {...plan} care={CARE_START} onCare={noop} earliest={60} age={60} maxAge={70} />
  const q = RESULTS_COPY.fr.questions
  const care = FUTURE_COPY.fr.care
  const reverse = REVERSE_COPY.fr
  const dollars = (n: number) => formatMoney(n, 'fr')
  const levers = { spend: { current: 60_000, max: null }, save: null, earliest: 63, partTime: null, returns: null }
  const cared = { now: false, age: 60, ok: true, firstShortfallYear: null, worthWith: 1, worthWithout: 1, unmet: 0 }

  const regionOf = (container: HTMLElement) => {
    const root = container.querySelector('.answer')!
    expect(root.hasAttribute('aria-live')).toBe(false)
    expect(root.hasAttribute('aria-busy')).toBe(true) // the browser specs wait on it
    const regions = root.querySelectorAll('[aria-live]')
    expect(regions.length).toBe(1)
    expect(regions[0].getAttribute('aria-live')).toBe('polite')
    expect(regions[0].getAttribute('aria-atomic')).toBe('true')
    expect(regions[0].querySelector('input, button, a, ul, details, [role="slider"], [role="status"]')).toBeNull()
    return regions[0]
  }
  /** The worker's answer. ReverseView asks two questions (its « wait » curve has a worker of its own), so `what` picks one. */
  const answerWith = (data: unknown, what?: string) => {
    act(() => void vi.advanceTimersByTime(2000))
    const asked = FakeWorker.all.filter((w) => what === undefined || w.posted.some((m) => (m as { req?: { what?: string } }).req?.what === what))
    act(() => asked.at(-1)!.say(data))
  }

  it.each([
    { name: 'spend: an age', card: spendCard(own + 5000), data: { retiredToday: own + 5000, earliest: 62, now: false }, says: q.spend.at(dollars(own + 5000), 62), outside: q.spend.caveat },
    { name: 'spend: right now', card: spendCard(own - 5000), data: { retiredToday: own - 5000, earliest: 50, now: true }, says: q.spend.now(dollars(own - 5000)), outside: q.spend.caveat },
    { name: 'spend: no age', card: spendCard(own + 9000), data: { retiredToday: own + 9000, earliest: null, now: false }, says: q.spend.none(dollars(own + 9000), 70), outside: q.spend.caveat },
    { name: 'save: an amount', card: <SaveView {...ages} age={61} />, data: { answer: { age: 61, extraPerYear: 1200, account: null } }, says: q.save.amount(dollars(1200)), outside: q.save.caveat },
    { name: 'save: nothing more', card: <SaveView {...ages} age={61} />, data: { answer: { age: 61, extraPerYear: 0, account: null } }, says: q.save.nothing(61), outside: q.save.caveat },
    { name: 'save: out of reach', card: <SaveView {...ages} age={61} />, data: { answer: { age: 61, extraPerYear: null, account: null } }, says: q.save.unreachable(61), outside: q.save.caveat },
    { name: 'care: later', card: careCard, data: { ...cared, earliest: 62 }, says: care.later(care.yearsOf(2), 62, 60), outside: care.caveat },
    { name: 'care: no age', card: careCard, data: { ...cared, earliest: null }, says: care.none(70), outside: care.caveat },
    { name: 'reverse: it holds', card: <ReverseView {...ages} age={62} />, what: 'reverse', data: { what: 'reverse', answer: { ...levers, age: 62, works: true } }, says: reverse.works(62), outside: reverse.waitTitle },
    { name: 'reverse: it needs', card: <ReverseView {...ages} age={60} />, what: 'reverse', data: { what: 'reverse', answer: { ...levers, age: 60, works: false } }, says: reverse.needs(60), outside: reverse.waitTitle },
  ])('$name', ({ card, data, says, outside, what }) => {
    const { container } = render(card)
    const region = regionOf(container)
    expect(region.textContent).toBe('') // waiting: a ghost, hidden from a screen reader, never the answer
    expect(region.querySelector('[data-ghost]')!.getAttribute('aria-hidden')).toBe('true')
    answerWith(data, what)
    expect(regionOf(container)).toBe(region) // the same element: one inserted with its text is often not announced
    expect(region.textContent).toBe(says) // the sentence and nothing else
    expect(container.textContent).toContain(outside) // on the card, not in the region
  })

  it('spend: the held sentence keeps its own amount until the new age lands, and « your own amount » is said from the same element', () => {
    const { container, rerender } = render(spendCard(own + 5000))
    const region = regionOf(container)
    answerWith({ retiredToday: own + 5000, earliest: 62, now: false })
    rerender(spendCard(own + 9000)) // being worked out: 62 is still the age for the OLD amount
    expect(container.querySelector('.answer')!.getAttribute('aria-busy')).toBe('true')
    expect(region.textContent).toBe(q.spend.at(dollars(own + 5000), 62))
    answerWith({ retiredToday: own + 9000, earliest: 64, now: false })
    expect(region.textContent).toBe(q.spend.at(dollars(own + 9000), 64))
    rerender(spendCard(own))
    expect(regionOf(container)).toBe(region)
    expect(region.textContent).toBe(q.spend.sameAmount + ' ' + q.spend.current)
  })
})
