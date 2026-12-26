import { useMemo, useRef } from 'react'
import { Link } from 'react-router-dom'
import { useLang, useT } from '../i18n'
import { answerKey, useAnnouncedAnswer, useSpeakingLine } from '../lib/announcedAnswer'
import { useAnswer } from '../lib/useAnswer'
import { answerRequest } from '../lib/answerRequest'
import { LIVE_COPY } from '../lib/liveCopy'
import { profileGaps } from '../lib/profileGaps'
import { MAX_AGE } from '../lib/resultsModel'
import { useProfile } from '../lib/store'
import { today } from '../lib/today'
import { useSettled } from '../lib/useSettled'

// « Votre réponse : 59 ans » — the line under the first-visit path's question (components/Onboarding.tsx), in the flow, so a typed figure visibly
// moves the one thing the figures are for. The SAME job as the results page (`useAnswer`: the earliest age, in a worker, from a profile that has
// rested 300 ms), and nothing else: no chart, no cards. It remembers the answer it first saw and says how far an edit has moved it. Silent until the
// profile holds enough to mean something, and for a household already retired (its answer is a plan, not an age). A passive line: it never takes focus.
// (It used to be pinned under the top bar on Profil and Hypothèses; the age now sits IN the bar, on every page — components/BarAnswer.tsx.)
export function LiveAnswer() {
  const { lang } = useLang()
  const t = useT()
  const copy = LIVE_COPY[lang]
  const profile = useProfile()
  const slow = useSettled(profile)
  const { year, month } = today()
  const request = useMemo(() => answerRequest(slow, { year, month }), [slow, year, month])
  const ready = profileGaps(profile).length === 0 && !request.everyoneRetired
  const answer = useAnswer(request, ready)
  const got = ready ? answer.value : null
  // The first answer seen is the reference: « since your first answer ». null = it was « no age », the only value that is not a number.
  const first = useRef<{ earliest: number | null } | null>(null)
  if (got !== null && first.current === null) first.current = { earliest: got.earliest }
  if (!ready) first.current = null

  const e = got?.earliest ?? null
  const base = first.current?.earliest
  const now = got?.nowOk ?? false
  const said = e === null ? copy.none(MAX_AGE) : now ? copy.now : copy.at(e)
  let moved: string | null = null
  if (first.current !== null && base !== e) {
    if (base === null && e !== null) moved = copy.found
    else if (base !== null && base !== undefined && e === null) moved = copy.lost
    else if (base !== null && base !== undefined && e !== null) moved = e < base ? copy.earlier(base - e) : copy.later(e - base)
  }
  // What is ANNOUNCED is a hidden line of its own, always mounted, that changes only when a new answer lands (lib/announcedAnswer.ts): never the « … », never the
  // link. The top bar carries the same answer and is silent while this line is on screen.
  useSpeakingLine()
  const settled = got !== null && !answer.busy && slow === profile ? { key: answerKey(e, now), text: `${copy.label}${t.common.colon} ${said}${moved === null ? '' : `, ${moved}`}` } : null
  const announced = useAnnouncedAnswer(settled, ready ? 'speaks' : 'silent')
  const live = (
    <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
      {announced}
    </span>
  )
  if (got === null) return live
  return (
    <>
      {live}
      <div className={'live-answer surface' + (answer.busy ? ' is-busy' : '')}>
        <span className="live-answer__label">{copy.label}</span>
        <strong className="live-answer__age">{answer.busy ? `${said} ${copy.working}` : said}</strong>
        {moved !== null && <span className={'live-answer__moved' + (e !== null && base !== null && base !== undefined && e < base ? ' is-better' : '')}>{moved}</span>}
        <Link className="live-answer__see" to="/resultats">
          {copy.see}
        </Link>
      </div>
    </>
  )
}
