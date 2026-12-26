import { useMemo } from 'react'
import { NavLink, useMatch } from 'react-router-dom'
import { useLang, useT } from '../i18n'
import { answerKey, useAnnouncedAnswer, useLineSpeaks } from '../lib/announcedAnswer'
import { answerRequest } from '../lib/answerRequest'
import { LIVE_COPY } from '../lib/liveCopy'
import { profileGaps } from '../lib/profileGaps'
import { useProfile } from '../lib/store'
import { today } from '../lib/today'
import { useAnswer } from '../lib/useAnswer'
import { useChangePulse } from '../lib/useChangePulse'
import { useSettled } from '../lib/useSettled'
import { DeltaBadge } from './DeltaBadge'

// « 60 ans » IN THE TOP BAR — the answer one glance away on every page, where the language and the theme buttons used to be (both live on the
// settings page and on a first visit's front door). The SAME job as the results page (`useAnswer`: the earliest age, in a worker, from a profile that has
// rested 300 ms) and nothing else; a tap opens Résultats. Silent — absent — until the profile holds enough to mean something, and for a household
// already retired (its answer is a plan, not an age). It replaced the strip that was pinned under the bar on Profil and Hypothèses: one row of
// chrome less on a phone, and the age is there on every page, not two.
//
// A LAZY chunk of the shell (AppShell.tsx): the worker, the request builder and these words are not the door's business — the bar paints, then
// the age arrives. Busy is said in words (« … »), never dimmed below 4.5:1.
export default function BarAnswer() {
  const { lang } = useLang()
  const t = useT()
  const onResults = useMatch('/resultats') !== null
  const copy = LIVE_COPY[lang]
  const profile = useProfile()
  const slow = useSettled(profile)
  const { year, month } = today()
  const request = useMemo(() => answerRequest(slow, { year, month }), [slow, year, month])
  const ready = profileGaps(profile).length === 0 && !request.everyoneRetired
  const answer = useAnswer(request, ready)
  const got = ready ? answer.value : null
  // A ring around the pill when the age MOVES (not when it first arrives): sage if earlier, accent if later (styles/motion.css). Decoration — the hidden line says the age.
  // And under the pill, what the edit changed in figures (DeltaBadge): the years, and the money left at the horizon — the latter on every move, the age held or not.
  const pulse = useChangePulse(got === null ? null : got.nowOk ? null : got.earliest, got?.headline.netWorthAtHorizon ?? null)
  const said = got === null ? '' : got.earliest === null ? copy.bar.none : got.nowOk ? copy.now : copy.at(got.earliest)
  // What is ANNOUNCED is a hidden line of its own, always mounted, that changes only when a new answer lands (lib/announcedAnswer.ts): never the « … », never the link.
  // Résultats says its own answer, and so does the line under the first-visit questions: the bar is silent beside either.
  const settled = got !== null && !answer.busy && slow === profile ? { key: answerKey(got.earliest, got.nowOk), text: `${copy.label}${t.common.colon} ${said}` } : null
  const lineSpeaks = useLineSpeaks()
  const announced = useAnnouncedAnswer(settled, !ready || lineSpeaks ? 'silent' : onResults ? 'page' : 'speaks')
  const live = (
    <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
      {announced}
    </span>
  )
  if (got === null) return live
  const text = answer.busy ? `${said} ${copy.working}` : said
  return (
    <>
      {live}
      <div className={'shell__answer' + (answer.busy ? ' is-busy' : '')}>
        <NavLink to="/resultats" className={({ isActive }) => 'shell__answer-link' + (isActive ? ' is-active' : '')} aria-label={copy.bar.aria(text)} title={copy.bar.aria(text)}>
          {pulse.count > 0 && <span key={pulse.count} className="answer-pulse" data-dir={pulse.dir ?? undefined} aria-hidden="true" />}
          {pulse.delta && <DeltaBadge take={pulse.delta.take} years={pulse.delta.years} money={pulse.delta.money} lang={lang} />}
          <span className="shell__answer-label">{copy.label}</span>{' '}
          {/* On a narrow phone the full label goes; this one word stays, so the age is not read as the visitor's own (the link's aria-label already says it all). */}
          <span className="shell__answer-short" aria-hidden="true">
            {copy.bar.short}
          </span>{' '}
          {/* Keyed on the age said, not on the busy suffix: the figure settles into place (styles/motion.css) when it CHANGES, and sits still while it is being worked out again.
              The spaces between the words are real text (a flex row draws none; the `gap` does): the link's text must read « Votre réponse 60 ans », a phrase
              its aria-label contains, never « Votre réponse60 ans » (axe's label-content-name-mismatch, WCAG 2.5.3 Label in Name). */}
          <strong key={said} className="shell__answer-age">
            {text}
          </strong>
        </NavLink>
      </div>
    </>
  )
}
