import { act, cleanup, render } from '@testing-library/react'
import { MemoryRouter, useNavigate, type NavigateFunction } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import BarAnswer from '../components/BarAnswer.tsx'
import { LiveAnswer } from '../components/LiveAnswer.tsx'
import { FR } from '../i18n.ts'
import { forgetHeardAnswer, nextAnnouncement } from './announcedAnswer.ts'
import { exampleProfile } from './example.ts'
import { LIVE_COPY } from './liveCopy.ts'
import { replaceProfile, updateProfile } from './store.ts'
import { forgetKeptAnswers } from './useOffThread.ts'

// ONE EDIT, ONE ANNOUNCEMENT AT MOST. The age in the top bar and the line under the first-visit questions were live regions around everything they show: an edit read out « 60 ans … » then
// « 60 ans », even when the age had not moved. Read here through the DOM (what the live region holds, and how often it changes), not through a screen reader.

class FakeWorker {
  static all: FakeWorker[] = []
  onmessage: ((e: { data: unknown }) => void) | null = null
  onerror: (() => void) | null = null
  constructor() {
    FakeWorker.all.push(this)
  }
  postMessage() {}
  terminate() {}
  say(data: unknown) {
    this.onmessage?.({ data })
  }
}

let navigate: NavigateFunction
const Navigator = () => {
  navigate = useNavigate()
  return null
}
const go = (to: string) => act(() => void navigate(to))
const at = (path: string, what: React.ReactNode) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Navigator />
      {what}
    </MemoryRouter>,
  )

const spend = (retiredToday: number) => act(() => updateProfile((p) => ({ ...p, household: { ...p.household, spending: { ...p.household.spending, retiredToday } } })))
/** The hand rests, the question is sent (to every component that asks it), the answer lands. */
const wait = () => {
  act(() => void vi.advanceTimersByTime(400))
  act(() => void vi.advanceTimersByTime(400))
}
const land = (earliest: number | null) => {
  wait()
  act(() => FakeWorker.all.splice(0).forEach((w) => w.say({ earliest, nowOk: false, headline: { netWorthAtHorizon: 1 } })))
}

/** The one live region of a component. */
const regionOf = (root: ParentNode) => {
  const regions = root.querySelectorAll('[aria-live], [role="status"]')
  expect(regions.length).toBe(1)
  const region = regions[0]
  expect(region.getAttribute('role')).toBe('status')
  expect(region.getAttribute('aria-live')).toBe('polite')
  expect(region.getAttribute('aria-atomic')).toBe('true')
  expect(region.className).toBe('sr-only')
  expect(region.querySelector('a, button')).toBeNull()
  return region
}
/** How many times the region changed from now on: each one is something a screen reader may read out. */
const listen = (region: Element) => {
  let changes = 0
  const seen = new MutationObserver(() => {})
  seen.observe(region, { childList: true, characterData: true, subtree: true })
  return () => {
    changes += seen.takeRecords().length
    return changes
  }
}

const bar = (age: number) => `${LIVE_COPY.fr.label}${FR.common.colon} ${LIVE_COPY.fr.at(age)}`

beforeEach(() => {
  FakeWorker.all = []
  forgetKeptAnswers()
  forgetHeardAnswer()
  localStorage.setItem('horizon-lang', 'fr')
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 9, 15))
  vi.stubGlobal('Worker', FakeWorker)
  replaceProfile(exampleProfile())
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe.each([
  { name: 'the bar', what: <BarAnswer />, shown: '.shell__answer', path: '/profil' },
  { name: 'the first-visit line', what: <LiveAnswer />, shown: '.live-answer', path: '/profil' },
])('$name', ({ what, shown, path }) => {
  it('its region is there before the answer, empty, and holds the settled answer without the link', () => {
    const { container } = at(path, what)
    const region = regionOf(container)
    expect(region.textContent).toBe('')
    land(60)
    expect(regionOf(container)).toBe(region) // the same element: one inserted with its text is often not announced
    expect(region.textContent).toBe(bar(60))
    expect(container.querySelector(`${shown} a`)).not.toBeNull() // the link is beside it, not in it
  })

  it('while busy it keeps the previous answer, with no « … »; a new age changes it once', () => {
    const { container } = at(path, what)
    land(60)
    const region = regionOf(container)
    const changes = listen(region)
    spend(70_000)
    wait()
    expect(container.querySelector(shown)!.textContent).toContain(LIVE_COPY.fr.working) // the eye still sees it
    expect(region.textContent).toBe(bar(60))
    expect(changes()).toBe(0)
    land(62)
    expect(region.textContent).toContain(bar(62))
    expect(changes()).toBe(1)
  })

  it('the same age coming back leaves it untouched', () => {
    const { container } = at(path, what)
    land(60)
    const changes = listen(regionOf(container))
    spend(70_000)
    wait()
    expect(changes()).toBe(0)
    land(60)
    expect(container.querySelector(shown)!.textContent).not.toContain(LIVE_COPY.fr.working) // the answer did land
    expect(changes()).toBe(0)
    expect(regionOf(container).textContent).toBe(bar(60))
  })
})

describe('the bar beside another voice', () => {
  it('is empty on Résultats, whose card speaks; leaving does not repeat the answer, and the next new one is said', () => {
    const { container } = at('/profil', <BarAnswer />)
    land(60)
    const region = regionOf(container)
    go('/resultats?cartes=all')
    expect(region.textContent).toBe('')
    spend(70_000)
    land(62) // said by the card
    expect(region.textContent).toBe('')
    go('/profil')
    expect(region.textContent).toBe('')
    spend(80_000)
    land(62)
    expect(region.textContent).toBe('')
    spend(95_000)
    land(64)
    expect(region.textContent).toBe(bar(64))
  })

  it('an answer that lands after Résultats was left was heard by nobody: it is said', () => {
    const { container } = at('/resultats', <BarAnswer />)
    land(60)
    spend(70_000)
    wait()
    go('/profil')
    expect(regionOf(container).textContent).toBe('')
    land(62)
    expect(regionOf(container).textContent).toBe(bar(62))
  })

  it('is silent while the first-visit line is on screen, and does not repeat it afterwards', () => {
    const both = (line: boolean) => (
      <MemoryRouter initialEntries={['/profil']}>
        <header>
          <BarAnswer />
        </header>
        <main>{line && <LiveAnswer />}</main>
      </MemoryRouter>
    )
    const { container, rerender } = render(both(true))
    const [top, line] = [container.querySelector('header')!, container.querySelector('main')!]
    land(60)
    expect(regionOf(line).textContent).toBe(bar(60))
    spend(70_000)
    land(62)
    expect(regionOf(line).textContent).toBe(`${bar(62)}, ${LIVE_COPY.fr.later(2)}`)
    expect(regionOf(top).textContent).toBe('')
    rerender(both(false))
    expect(regionOf(top).textContent).toBe('')
    rerender(both(true)) // the last screen of the questions mounts the line afresh
    expect(regionOf(line).textContent).toBe('')
    rerender(both(false))
    spend(80_000)
    land(64)
    expect(regionOf(top).textContent).toBe(bar(64))
  })
})

it('the same answer in other words (the language changed) empties the line instead of repeating it', () => {
  const was = { heard: '60', line: bar(60) }
  expect(nextAnnouncement(was, { key: '60', text: 'Your answer: age 60' }, 'speaks')).toEqual({ heard: '60', line: '' })
  expect(nextAnnouncement(was, null, 'speaks')).toBe(was)
})
