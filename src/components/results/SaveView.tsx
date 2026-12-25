import type { Assumptions, Household } from '../../engine/types'
import { useLang } from '../../i18n'
import { RESULTS_COPY } from '../../lib/resultsCopy'
import { formatMoney } from '../../lib/money'
import { useSavingsNeeded } from '../../lib/useSavingsNeeded'
import { NumberSlider } from '../NumberSlider'
import { Cascade } from '../Cascade'
import { CountUp } from '../CountUp'
import { SkeletonStatus } from '../Skeleton'
import { SkeletonText } from '../SkeletonShapes'

// « How much should I put aside to retire at X? » One age to choose, one number back: the yearly amount to move from
// spending (while working) into saving so the plan lasts, from engine/savingsNeeded.ts, computed in a worker.

export function SaveView({
  household,
  assumptions,
  age,
  onAge,
  minAge,
  maxAge,
  expectNothing = false,
}: {
  household: Household
  assumptions: Assumptions
  age: number
  onAge: (age: number) => void
  minAge: number
  maxAge: number
  /** Whether the age already works (Décider knows the earliest age): the waiting card takes the shape of « nothing more ». */
  expectNothing?: boolean
}) {
  const { lang } = useLang()
  const q = RESULTS_COPY[lang].questions.save
  // The old answer stays on screen at full strength while a new age computes: each keystroke used
  // to swap the figure for a skeleton inside the live region — a height jump and a screen-reader
  // announcement per keystroke.
  const { value: answer, busy } = useSavingsNeeded(household, assumptions, age, true)
  // …and its sentences say the age it was worked out FOR (answer.age), never the slider's: the amount for 61 is not « to retire at 62 ».
  const saving = household.persons.reduce((s, p) => s + p.accounts.rrsp.annualContribution + p.accounts.tfsa.annualContribution + p.accounts.nonReg.annualContribution, 0)
  return (
    <div className="surface answer" aria-busy={busy}>
      <NumberSlider kind="int" label={q.age} help="saveTargetAge" min={minAge} max={maxAge} step={1} value={age} onChange={onAge} />
      {busy && answer !== null && (
        <p className="bridge__updating" role="status">
          {q.updating}
        </p>
      )}
      {answer === null && <SkeletonStatus />}
      {/* The sentence ALONE is announced (AnswerView says why): always mounted, polite even while busy, since the held sentence stays put until the new one lands. */}
      <div aria-live="polite" aria-atomic="true">
        {answer === null ? (
          // the answer about to come, in its own sentences (ghost text): « nothing more » when the age already works, else an amount — the card is already its size
          <p key="wait" className="skeleton-as-answer__big">
            <SkeletonText>{expectNothing ? q.nothing(age) : q.amount(formatMoney(4800, lang))}</SkeletonText>
          </p>
        ) : answer.extraPerYear === null ? (
          <p className="answer__big answer__big--short"><Cascade>{q.unreachable(answer.age)}</Cascade></p>
        ) : answer.extraPerYear === 0 ? (
          <p className="answer__big"><Cascade>{q.nothing(answer.age)}</Cascade></p>
        ) : (
          <p className="answer__big"><CountUp>{q.amount(formatMoney(answer.extraPerYear, lang))}</CountUp></p>
        )}
      </div>
      {answer === null ? (
        expectNothing ? (
          <p className="skeleton-as-answer__note">
            <SkeletonText>{q.nothingWhy}</SkeletonText>
          </p>
        ) : (
        <>
          <p className="skeleton-as-answer__note">
            <SkeletonText>{q.perMonth(formatMoney(400, lang))}</SkeletonText>
          </p>
          <p className="skeleton-as-answer__note">
            <SkeletonText>{q.why(age)}</SkeletonText>
          </p>
        </>
        )
      ) : answer.extraPerYear === null ? (
        <p className="answer__note">{q.unreachableWhy}</p>
      ) : answer.extraPerYear === 0 ? (
        <p className="answer__note">{q.nothingWhy}</p>
      ) : (
        <>
          <p className="answer__note">{q.perMonth(formatMoney(answer.extraPerYear / 12, lang))}</p>
          <p className="answer__note">{q.why(answer.age)}</p>
          {answer.account !== null && <p className="answer__note">{q.into[answer.account]}</p>}
        </>
      )}
      {saving > 0 && <p className="answer__note">{q.already(formatMoney(saving, lang))}</p>}
      <p className="answer__note">{q.caveat}</p>
    </div>
  )
}
