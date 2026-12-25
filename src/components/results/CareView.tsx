import type { Assumptions, Household } from '../../engine/types'
import { useLang, useT } from '../../i18n'
import { pageFor } from '../../engine/params/twins'
import { CARE_AMOUNT_MAX, CARE_AMOUNT_MIN, chsldReferences, chsldSource, CARE_AMOUNT_STEP, CARE_FROM_MAX, CARE_FROM_MIN, CARE_START, CARE_YEARS_MAX, CARE_YEARS_MIN, careFlow, oldestBirthYear, sameCare, withoutKeptCare, type Care } from '../../lib/careModel'
import { formatCompactMoney, formatMoney } from '../../lib/money'
import { formatYearAge } from '../../lib/format'
import { FUTURE_COPY } from '../../lib/futureCopy'
import { LIFE_COPY } from '../../lib/lifeCopy'
import { keepFlowByLabel } from '../../lib/profileLife'
import { MAX_FLOWS } from '../../lib/schema'
import { updateProfile } from '../../lib/store'
import { useNotice } from '../../lib/toast'
import { useCareEarliest } from '../../lib/useCareEarliest'
import { Chip } from '../Chip'
import { Cluster } from '../Layout'
import { Fold } from '../Fold'
import { Cascade } from '../Cascade'
import { SkeletonStatus } from '../Skeleton'
import { SkeletonText } from '../SkeletonShapes'
import { Slider } from '../Slider'

// « And if the last years cost more? » Three sliders — what it costs a year, from what age, for how long — and the plan back with that
// cost added: the earliest age that then works against the verdict's own, what the plan leaves at its horizon, and whether stopping at
// the verdict's age still lasts. A what-if: the care lives in the address (`?care=`), never in the profile, until the person adds it —
// then it becomes a dated expense on Profil (the same one the « Soins en fin de vie » chip makes) and the whole page follows.

export function CareView({
  household,
  assumptions,
  care,
  onCare,
  earliest,
  age,
  maxAge,
}: {
  household: Household
  assumptions: Assumptions
  /** The care on the sliders. */
  care: Care
  /** A slider was released: the new care, or null when it is back on the starting figures. */
  onCare: (care: Care | null) => void
  /** The verdict's age with no care (null: no age works). */
  earliest: number | null
  /** The age the plan is read at for « what is left »: the verdict's, or the plan's own when none works. */
  age: number
  maxAge: number
}) {
  const { lang } = useLang()
  const t = useT()
  const c = FUTURE_COPY[lang].care
  const notice = useNotice()
  const money = (n: number) => formatMoney(n, lang)
  const births = household.persons.map((p) => p.birth.year)
  const label = LIFE_COPY[lang].flows.starters.care
  // The care expense kept from here, in whichever language it was kept: the « déjà là » note and the replace both read this.
  const careLabels = Object.values(LIFE_COPY).map((l) => l.flows.starters.care)
  const flows = household.flows ?? []
  const alreadyThere = flows.some((f) => f.kind === 'expense' && careLabels.includes(f.label))
  // A full list leaves « Garder » when it only REPLACES the care already kept (no flow is added).
  const full = flows.length >= MAX_FLOWS && !alreadyThere
  // The trial is the plan with this care INSTEAD of the one kept, since that is what « Garder » stores.
  const answer = useCareEarliest(withoutKeptCare(household, careLabels), assumptions, care, age, true)
  const a = answer.value
  const busy = answer.busy
  const change = (patch: Partial<Care>) => {
    const next = { ...care, ...patch }
    onCare(sameCare(next, CARE_START) ? null : next)
  }
  const keep = () => {
    // one care expense: a second « Garder » replaces the first (lib/profileLife.ts keepFlowByLabel)
    updateProfile((p) => keepFlowByLabel(p, careFlow(household, care, label), careLabels))
    onCare(null)
    notice(c.kept)
  }

  const refs = chsldReferences(assumptions)
  const refSource = chsldSource()
  const refPage = pageFor(refSource, lang)
  const earliestLine =
    a === null
      ? null
      : a.earliest === null
        ? c.none(maxAge)
        : earliest !== null && a.earliest > earliest
          ? c.later(c.yearsOf(a.earliest - earliest), a.earliest, earliest)
          : a.now
            ? c.sameNow
            : c.same(a.earliest)
  const worthGap = a === null ? 0 : a.worthWithout - a.worthWith

  return (
    <div className="surface answer" aria-busy={busy}>
      <Slider label={c.amount} value={care.amount} min={Math.min(CARE_AMOUNT_MIN, care.amount)} max={Math.max(CARE_AMOUNT_MAX, care.amount)} step={CARE_AMOUNT_STEP} valueText={money} onCommit={(v) => change({ amount: v })} />
      <Cluster role="group" aria-label={c.refTitle}>
        {refs.map((r) => (
          <Chip key={r.key} radio selected={care.amount === r.yearly} onClick={() => change({ amount: r.yearly })}>
            {c.refChip(c.refs[r.key], money(r.yearly))}
          </Chip>
        ))}
      </Cluster>
      <p className="field-row__hint">
        {c.refNote(refSource.year, money(refs[0].monthly))} {c.refSource}{' '}
        <a className="info-note__link" href={refPage.url} target="_blank" rel="noopener noreferrer">
          {refPage.title}
        </a>
      </p>
      <Slider label={c.fromAge} value={care.fromAge} min={CARE_FROM_MIN} max={CARE_FROM_MAX} valueText={c.age} onCommit={(v) => change({ fromAge: v })} />
      <Slider label={c.years} value={care.years} min={CARE_YEARS_MIN} max={CARE_YEARS_MAX} valueText={c.yearsOf} onCommit={(v) => change({ years: v })} />
      {/* The reference amounts' source stays beside them (a cited figure is traceable on sight); what the what-if means is one tap away. */}
      <Fold summary={t.common.howToRead}>
        <p className="field-row__hint">{c.hint}</p>
      </Fold>
      <p className="answer__note">{c.starts(formatYearAge(oldestBirthYear(household) + care.fromAge, births, lang))}</p>
      <p className="answer__note">{c.total(money(care.amount * care.years), care.years)}</p>
      {busy && a !== null && (
        <p className="bridge__updating" role="status">
          {c.updating}
        </p>
      )}
      {a === null && <SkeletonStatus />}
      {/* The sentence ALONE is announced (AnswerView says why): always mounted, polite even while busy, since the held sentence stays put until the new one lands. */}
      <div aria-live="polite" aria-atomic="true">
        {a === null ? (
          <p key="wait" className="skeleton-as-answer__big">
            <SkeletonText>{c.same(age)}</SkeletonText>
          </p>
        ) : (
          <p className="answer__big"><Cascade>{earliestLine ?? ''}</Cascade></p>
        )}
      </div>
      {a === null ? (
        // the common answer (the age holds, the money lasts, what is left) in its own sentences, as ghost text
        <>
          <p className="skeleton-as-answer__note">
            <SkeletonText>{c.holds(age)}</SkeletonText>
          </p>
          <p className="skeleton-as-answer__note">
            <SkeletonText>{c.leaves(formatCompactMoney(850000, lang), formatCompactMoney(1200000, lang))}</SkeletonText>
          </p>
        </>
      ) : (
        <>
          {a.ok ? <p className="answer__note">{c.holds(a.age)}</p> : <p className="answer__note">{c.short(a.age, a.firstShortfallYear === null ? '' : formatYearAge(a.firstShortfallYear, births, lang))}</p>}
          {!a.ok && a.unmet >= 1 && <p className="answer__note">{c.unmet(formatCompactMoney(a.unmet, lang))}</p>}
          {/* What is left at the horizon says something only while the plan holds; once it runs out it floors near nothing whatever the care costs. */}
          {a.ok && worthGap >= 1000 && <p className="answer__note">{c.leaves(formatCompactMoney(Math.max(0, a.worthWith), lang), formatCompactMoney(a.worthWithout, lang))}</p>}
        </>
      )}
      {alreadyThere && <p className="answer__note">{c.already}</p>}
      <Cluster>
        {full ? (
          <p className="field-row__hint">{c.full(MAX_FLOWS)}</p>
        ) : (
          <Chip icon="check-bold" onClick={keep}>
            {c.keep}
          </Chip>
        )}
      </Cluster>
      <p className="answer__note">{c.caveat}</p>
    </div>
  )
}
