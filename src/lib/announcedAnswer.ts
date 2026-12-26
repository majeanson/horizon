import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'

// WHAT A SCREEN READER HEARS of the answer, outside the results page: the words of an always-mounted, hidden live region beside the age in the top bar
// (components/BarAnswer.tsx) or beside the first-visit line (components/LiveAnswer.tsx). Both used to be live regions themselves, so one edit was read out
// twice — « 60 ans … », then « 60 ans » — even when the age had not moved. The line here changes only when a NEW answer lands: held while one is worked out,
// untouched when the same one comes back.

interface SettledAnswer {
  /** The answer itself (`answerKey`), whatever the language or the words around it. */
  key: string
  text: string
}

/** `speaks`: this region says it. `page`: the page's own card says it, so it counts as heard. `silent`: nothing to say, or another region says it. */
type Voice = 'speaks' | 'page' | 'silent'

interface Announcement {
  /** The last answer said aloud, by whichever region. */
  heard: string | null
  line: string
}

export const answerKey = (earliest: number | null, nowOk: boolean): string => (earliest === null ? 'none' : nowOk ? 'now' : String(earliest))

/** `settled` is null while an answer is being worked out. */
export function nextAnnouncement(was: Announcement, settled: SettledAnswer | null, voice: Voice): Announcement {
  if (voice === 'silent') return { heard: was.heard, line: '' }
  if (voice === 'page') return { heard: settled?.key ?? was.heard, line: '' }
  if (settled === null) return was
  // Heard already: the same words stay put; other words for the same answer (the language changed) are no news, and emptying a region says nothing.
  if (settled.key === was.heard) return settled.text === was.line ? was : { heard: was.heard, line: '' }
  return { heard: settled.key, line: settled.text }
}

// One for the whole app: the first-visit line is mounted afresh on the last screen, and the bar takes over once the questions are done. Neither repeats the other.
let heard: string | null = null

/** For the tests: nothing was said yet. */
export function forgetHeardAnswer(): void {
  heard = null
}

/** The words of the live region. Set after the render, never in it: the region is in the page, empty, before its first words (one inserted with its text is often not announced). */
export function useAnnouncedAnswer(settled: SettledAnswer | null, voice: Voice): string {
  const [line, setLine] = useState('')
  const held = useRef('')
  const key = settled?.key ?? null
  const text = settled?.text ?? ''
  useEffect(() => {
    const next = nextAnnouncement({ heard, line: held.current }, key === null ? null : { key, text }, voice)
    heard = next.heard
    held.current = next.line
    setLine(next.line)
  }, [key, text, voice])
  return line
}

// The bar is on every page and the first-visit line on one of them, with the same answer. While the line is there it speaks (it also says how far the answer
// moved) and the bar is silent.
let lines = 0
const listeners = new Set<() => void>()
const count = (by: 1 | -1) => {
  lines += by
  for (const tell of listeners) tell()
}
const subscribe = (tell: () => void) => {
  listeners.add(tell)
  return () => void listeners.delete(tell)
}

/** Called by the first-visit line: « I am on screen ». */
export function useSpeakingLine(): void {
  useLayoutEffect(() => {
    count(1)
    return () => count(-1)
  }, [])
}

export const useLineSpeaks = (): boolean => useSyncExternalStore(subscribe, () => lines > 0)
