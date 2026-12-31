import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { Link, useNavigate } from 'react-router-dom'
import { rregopPension } from '../engine/presets'
import type { PersonId } from '../engine/types'
import { useLang, useT } from '../i18n'
import { forgetOnboardStep, lastOnboardStep, rememberOnboardStep } from '../lib/onboardStep'
import { saveCopy } from '../lib/saveCopy'
import { useNotice } from '../lib/toast'
import { useConfirm } from '../lib/confirm'
import { formatMoney } from '../lib/money'
import { DOCUMENTS_COPY } from '../lib/documentsCopy'
import { ONBOARD_COPY } from '../lib/onboardCopy'
import { addHome, addPension, addSpouse, hasSpouse, isRregopRules, mapPerson, removeHome, removePensionOf, setBirthYear, removeSpouse, setFacts, setSpending, updateHome, updatePension } from '../lib/profileEdit'
import { factId } from '../lib/facts'
import type { Profile } from '../lib/schema'
import { profileGaps, type ProfileGap } from '../lib/profileGaps'
import { applies, PERSON_TOPICS, useYes } from '../lib/situation'
import { updateProfile, useProfile } from '../lib/store'
import { today } from '../lib/today'
import type { ConceptId } from '../lib/concepts'
import { Chip } from './Chip'
import { ConceptPip } from './ConceptPip'
import { Cluster } from './Layout'
import { LiveAnswer } from './LiveAnswer'
import { SituationQuestions } from './profile/SituationCard'
import { FieldRow } from './FieldRow'
import { NumberField } from './NumberField'
import { NumberSlider } from './NumberSlider'

// THE FIRST VISIT: one question per screen. A blank form is a wall; this asks for what a first answer needs, in the order a person
// thinks of it — who, born when, earns what, saves what, has a pension where, wants to stop when, spends what, owns what — each with
// the one line of why it is asked. Every answer is written straight to the same stored profile the full form edits (nothing here is a
// copy), so a person can leave at any point and find what they typed. The last screen says what is still missing — and takes the
// reader back to that question — or hands over to the answer; and says plainly that these figures are estimates until confirmed.
//
// What a screen asks is a QUESTION, so: the box it reveals takes focus (the « Suivant » tap asked for it), Enter in the last box
// moves on, and a year of birth is typed, never pre-filled — a summary that stated « Né en 1981 » about a default was a lie.

type StepId = 'who' | 'birth' | 'situation' | 'income' | 'savings' | 'pension' | 'spouseBirth' | 'spouseIncome' | 'spouseSavings' | 'spousePension' | 'retire' | 'spending' | 'home' | 'done'

// « Ma situation » comes right after who and when: what it says decides which of the later screens a person is asked at all — an employer plan, a home — so a « non » to
// either skips its screen (and the form that follows shows only what applies). A « oui » keeps the screen, which asks for the details.
const stepsOf = (couple: boolean, has: { pension: boolean; spousePension: boolean; home: boolean }): StepId[] => [
  'who',
  'birth',
  'situation',
  'income',
  'savings',
  ...(has.pension ? (['pension'] as const) : []),
  ...(couple ? (['spouseBirth', 'spouseIncome', 'spouseSavings', ...(has.spousePension ? (['spousePension'] as const) : [])] as const) : []),
  'retire',
  'spending',
  ...(has.home ? (['home'] as const) : []),
  'done',
]

// THE QUICK PATH (`?debut=rapide`, « J'ai 2 minutes »): only what a first answer cannot be made without — who, born when, earns what, saves what, spends what. It
// never asks for « Ma situation », an employer plan, a retirement age or a home, so the last screen must call what it did not ask an ASSUMPTION (the departure age
// it shows is the profile's default, not an answer), and its « Préciser » re-opens the FULL questions at « Ma situation »: the document checklist also reads
// those answers, and would otherwise leave documents out.
const quickStepsOf = (couple: boolean): StepId[] => [
  'who',
  'birth',
  ...(couple ? (['spouseBirth'] as const) : []),
  'income',
  ...(couple ? (['spouseIncome'] as const) : []),
  'savings',
  ...(couple ? (['spouseSavings'] as const) : []),
  'spending',
  'done',
]

/** What each screen is about, as the app's own pip (lib/concepts.ts): the same glyph the form's card and the Glossaire give the idea. */
const STEP_CONCEPT: Record<StepId, ConceptId> = {
  who: 'famille',
  birth: 'evenements',
  spouseBirth: 'evenements',
  situation: 'situation',
  income: 'salaire',
  spouseIncome: 'salaire',
  savings: 'reer',
  spouseSavings: 'reer',
  pension: 'employeur',
  spousePension: 'employeur',
  retire: 'depart',
  spending: 'depenses',
  home: 'maison',
  done: 'reponse',
}
const SPOUSE_STEPS: readonly StepId[] = ['spouseBirth', 'spouseIncome', 'spouseSavings', 'spousePension']
const SELF_STEPS: readonly StepId[] = ['birth', 'income', 'savings', 'pension']
/** A screen about one person of a couple wears that person's colour (the first marigold, the second sky); every other screen wears its family's. */
const personHue = (step: StepId, couple: boolean): 'marigold' | 'sky' | undefined => (SPOUSE_STEPS.includes(step) ? 'sky' : couple && SELF_STEPS.includes(step) ? 'marigold' : undefined)

/** The question a gap a result needs is answered on. */
const STEP_OF_GAP: Record<ProfileGap, StepId> = { income: 'income', spending: 'spending' }

/** The first box of this question whose text was refused (NumberField keeps the text and says why), if any. */
const refusedBox = (body: HTMLElement | null) => body?.querySelector<HTMLInputElement>('[aria-invalid="true"]') ?? null

export default function Onboarding({ onSkip, mode = 'full' }: { onSkip: () => void; mode?: 'full' | 'quick' }) {
  const t = useT()
  const { lang } = useLang()
  const notice = useNotice()
  const c = ONBOARD_COPY[lang]
  const navigate = useNavigate()
  const confirm = useConfirm()
  const profile = useProfile()
  const couple = hasSpouse(profile)
  const yes = useYes()
  // The quick path ends the first time « Préciser » is tapped: from then on the person is on the full questions.
  const [quick, setQuick] = useState(mode === 'quick')
  const steps = quick ? quickStepsOf(couple) : stepsOf(couple, { pension: applies(profile, yes, 'pension', 'self'), spousePension: couple && applies(profile, yes, 'pension', 'spouse'), home: applies(profile, yes, 'home') })
  // A return after the tab was closed lands on the screen the person left (lib/onboardStep.ts), if that screen is still one of the questions asked.
  const [startAt] = useState(() => Math.max(0, steps.indexOf(lastOnboardStep() as StepId)))
  const [at, setAt] = useState(startAt)
  // Only a tap on a button of this section asks for a box to take focus: arriving mid-way is not such a tap.
  const [moved, setMoved] = useState(false)
  const step = steps[Math.min(at, steps.length - 1)]
  useEffect(() => {
    if (step === 'done' || step === 'who') forgetOnboardStep()
    else rememberOnboardStep(step)
  }, [step])
  const last = steps.length - 1
  const money = (n: number) => formatMoney(n, lang)
  const self = profile.household.persons[0]
  const spouse = profile.household.persons[1]
  const edit = (id: PersonId, change: Parameters<typeof mapPerson>[2]) => updateProfile((p) => mapPerson(p, id, change))
  // A figure the person TYPES here is one they chose to write down: it is called confirmed (the first-visit path asks for what they know). An estimate
  // — the « Estimer » button — never is, and typing over it confirms it.
  const typed = (change: (p: Profile) => Profile, ...facts: string[]) => updateProfile((p) => setFacts(change(p), facts, true))
  const personOf = (id: PersonId) => profile.household.persons.find((x) => x.id === id)!
  // Which years of birth were TYPED: the stored profile always holds one (a default), and a default is not an answer.
  // A person who comes back past the birth screens has typed those years (they cannot leave the screen without).
  const [birthTyped, setBirthTyped] = useState<Partial<Record<PersonId, true>>>(() => ({
    ...(startAt > steps.indexOf('birth') ? { self: true as const } : {}),
    ...(steps.includes('spouseBirth') && startAt > steps.indexOf('spouseBirth') ? { spouse: true as const } : {}),
  }))
  // A box that appears on the tap that asked for it takes focus — never on the landing screen, which has none.
  const focus = at > 0 && (moved || startAt === 0)
  const goTo = (i: number) => {
    setMoved(true)
    setAt(Math.max(0, Math.min(last, i)))
  }
  // A figure still in its box is committed before the screen moves: a tap blurs the box first, but a keyboard or screen-reader activation may not.
  // A refused figure holds the question: moving on would unmount its text with its reason, and the plan would silently keep the old figure. The blur is flushed
  // because its refusal has to be in the DOM by the next line.
  const bodyRef = useRef<HTMLDivElement>(null)
  const commitBox = () => {
    const active = document.activeElement
    if (active instanceof HTMLInputElement) flushSync(() => active.blur())
  }
  const next = () => {
    commitBox()
    const refused = refusedBox(bodyRef.current)
    if (refused) return refused.focus()
    goTo(at + 1)
  }
  // Going back is not accepting the answer: a figure that reads is kept, a refused one leaves with its screen and never holds it.
  const back = () => {
    commitBox()
    goTo(at - 1)
  }
  // A button acts when Enter goes DOWN and hands the focus to another question's box, so the key comes UP there: a release answers a question only if its press began in
  // a box of that SAME question (each question has its own body element). And a held key repeats: a button that keeps the focus would be pressed again on every screen.
  const enterBegan = useRef<HTMLElement | null>(null)
  const onKeyDownCapture = (e: KeyboardEvent) => {
    if (e.key !== 'Enter') return
    if (!e.repeat) enterBegan.current = e.target instanceof HTMLInputElement ? bodyRef.current : null
    else if (e.target instanceof HTMLButtonElement) e.preventDefault()
  }
  // The box keeps the focus until the click itself: blurred on pointer-down, a refusal would draw its line, push the button from under the finger and lose the tap.
  const holdFocus = (e: MouseEvent) => {
    if (bodyRef.current?.contains(document.activeElement)) e.preventDefault()
  }
  // Enter in a box commits it (the box's own handler), then moves on — unless the box refused what was typed.
  const onKeyUp = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Enter') return
    const beganHere = enterBegan.current === bodyRef.current
    enterBegan.current = null
    if (!beganHere || !(e.target instanceof HTMLInputElement)) return
    if (refusedBox(bodyRef.current)) return
    if (step !== 'done' && canLeave) next()
  }

  // The three account totals of one person: one box each (the form splits room, cost base and contributions).
  const savingsFields = (id: PersonId): ReactNode =>
    (['rrsp', 'tfsa', 'nonReg'] as const)
      .filter((kind) => kind !== 'nonReg' || applies(profile, yes, 'nonReg', id))
      .map((kind, i) => {
      const person = personOf(id)
      return (
        <FieldRow key={kind} label={c.savings[kind]} infoId={kind === 'rrsp' ? 'rrspBalance' : kind === 'tfsa' ? 'tfsaBalance' : 'nonRegBalance'}>
          {(w) => <NumberField kind="money" max={1e9} value={person.accounts[kind].balance} onChange={(balance) => typed((p) => mapPerson(p, id, (x) => ({ ...x, accounts: { ...x.accounts, [kind]: { ...x.accounts[kind], balance } } })), factId(id, kind === 'rrsp' ? 'rrspBalance' : kind === 'tfsa' ? 'tfsaBalance' : 'nonRegBalance'))} id={w.id} ariaDescribedBy={w.describedBy} autoFocus={focus && i === 0} />}
        </FieldRow>
      )
    })
  const birthField = (id: PersonId): ReactNode => {
    const person = personOf(id)
    return (
      <FieldRow label={c.birth.year} help="birthYear">
        {(w) => (
          <NumberField
            kind="year"
            allowEmpty
            min={1900}
            max={2100}
            placeholder={c.birth.placeholder}
            value={birthTyped[id] ? person.birth.year : null}
            onChange={(year) => {
              if (year === null) return
              setBirthTyped((b) => ({ ...b, [id]: true }))
              edit(id, (x) => setBirthYear(x, year))
            }}
            id={w.id}
            autoFocus={focus}
          />
        )}
      </FieldRow>
    )
  }
  const incomeField = (id: PersonId, label: string): ReactNode => {
    const person = personOf(id)
    return (
      <FieldRow label={label} infoId="salary">
        {(w) => <NumberField kind="money" max={1e8} value={person.salaryToday} onChange={(salaryToday) => typed((p) => mapPerson(p, id, (x) => ({ ...x, salaryToday })), factId(id, 'salary'))} id={w.id} autoFocus={focus} />}
      </FieldRow>
    )
  }
  // An employer plan: none, the RREGOP (cited rules, one figure to type), or another one — added later on the form, with its
  // booklet's rules. A blank plan is never added here: it would count as income while paying nothing.
  const [otherPlan, setOtherPlan] = useState<Partial<Record<PersonId, true>>>({})
  const pensionFields = (id: PersonId): ReactNode => {
    const person = personOf(id)
    const rregop = person.pensions.findIndex((p) => isRregopRules(p) && !p.inPay)
    const choice = rregop >= 0 ? 'rregop' : otherPlan[id] ? 'other' : 'none'
    const pick = (next: 'none' | 'rregop' | 'other') => {
      setOtherPlan((o) => ({ ...o, [id]: next === 'other' ? true : undefined }))
      if (next === 'rregop' && rregop < 0) edit(id, (x) => addPension(x, rregopPension({ serviceYearsToDate: 0, startAge: Math.max(55, Math.min(x.retirementAge, 65)) })))
      if (next !== 'rregop' && rregop >= 0) updateProfile((p) => removePensionOf(p, id, rregop))
    }
    return (
      <>
        <Cluster role="group" aria-label={id === 'self' ? c.pension.q : c.pension.spouseQ}>
          <Chip radio selected={choice === 'none'} onClick={() => pick('none')}>
            {c.pension.none}
          </Chip>
          <Chip radio selected={choice === 'rregop'} onClick={() => pick('rregop')}>
            {c.pension.rregop}
          </Chip>
          <Chip radio selected={choice === 'other'} onClick={() => pick('other')}>
            {c.pension.other}
          </Chip>
        </Cluster>
        {choice === 'rregop' && (
          <FieldRow label={c.pension.service} infoId="dbService">
            {(w) => <NumberField kind="decimal" min={0} max={60} unit={t.fields.years} value={person.pensions[rregop].serviceYearsToDate} onChange={(serviceYearsToDate) => typed((p) => mapPerson(p, id, (x) => updatePension(x, rregop, (q) => ({ ...q, serviceYearsToDate }))), factId(id, 'pension'))} id={w.id} />}
          </FieldRow>
        )}
        {choice === 'other' && <p className="field-row__hint">{c.pension.otherNote}</p>}
      </>
    )
  }

  const grossIncome = profile.household.persons.reduce((s, p) => s + p.salaryToday, 0)
  const [estimate, setEstimate] = useState<number | null>(null)
  const home = profile.household.home ?? null
  const gaps = profileGaps(profile)
  // A year of birth is the one answer a screen cannot be left without: everything downstream is an age.
  const canLeave = step === 'birth' ? !!birthTyped.self : step === 'spouseBirth' ? !!birthTyped.spouse : true

  let body: ReactNode = null
  let question = ''
  let why = ''
  // What is assumed if this screen is left as it is — said only while its value IS still the default (derived from the stored profile, never kept).
  let skipped = ''
  const emptySavings = (id: PersonId) => (['rrsp', 'tfsa', 'nonReg'] as const).every((kind) => personOf(id).accounts[kind].balance === 0)
  const noPlan = (id: PersonId) => !personOf(id).pensions.some((p) => isRregopRules(p) && !p.inPay) && !otherPlan[id]
  switch (step) {
    case 'who':
      question = c.who.q
      why = c.who.why
      body = (
        <Cluster role="group" aria-label={c.who.q}>
          <Chip
            radio
            selected={!couple}
            onClick={async () => {
              if (!couple) return
              // Taking the partner away erases what was typed for them: said first, like the form's own « Retirer ».
              const typed = spouse !== undefined && (spouse.salaryToday > 0 || spouse.accounts.rrsp.balance + spouse.accounts.tfsa.balance + spouse.accounts.nonReg.balance > 0 || birthTyped.spouse)
              if (typed && !(await confirm({ message: c.who.dropSpouse, confirmLabel: c.who.dropSpouseLabel }))) return
              setBirthTyped((b) => ({ ...b, spouse: undefined }))
              updateProfile(removeSpouse)
            }}
          >
            {c.who.alone}
          </Chip>
          <Chip radio selected={couple} onClick={() => updateProfile((p) => addSpouse(p, today()))}>
            {c.who.couple}
          </Chip>
        </Cluster>
      )
      break
    case 'birth':
      question = c.birth.q
      why = c.birth.why
      body = birthField('self')
      break
    case 'spouseBirth':
      question = c.spouseBirth.q
      why = c.spouseBirth.why
      body = birthField('spouse')
      break
    case 'situation':
      question = c.situation.q
      why = c.situation.why
      body = <SituationQuestions householdTopics={['kids', 'home']} personTopics={PERSON_TOPICS} />
      break
    case 'income':
      question = c.income.q
      why = c.income.why
      body = incomeField('self', c.income.label)
      break
    case 'spouseIncome':
      question = c.spouseIncome.q
      why = c.spouseIncome.why
      body = incomeField('spouse', c.income.label)
      break
    case 'savings':
      question = c.savings.q
      why = c.savings.why
      if (emptySavings('self')) skipped = c.ifSkipped.savings
      body = savingsFields('self')
      break
    case 'spouseSavings':
      question = c.spouseSavings.q
      why = c.spouseSavings.why
      if (emptySavings('spouse')) skipped = c.ifSkipped.savings
      body = savingsFields('spouse')
      break
    case 'pension':
      question = c.pension.q
      why = c.pension.why
      if (noPlan('self')) skipped = c.ifSkipped.pension
      body = pensionFields('self')
      break
    case 'spousePension':
      question = c.pension.spouseQ
      why = c.pension.why
      if (noPlan('spouse')) skipped = c.ifSkipped.pension
      body = pensionFields('spouse')
      break
    case 'retire':
      question = c.retire.q
      why = c.retire.why
      body = (
        <>
          {[self, ...(spouse ? [spouse] : [])].map((p, i) => (
            <NumberSlider key={p.id} kind="int" label={i === 0 ? c.retire.you : c.retire.spouse} help="retirementAge" min={40} max={75} bounds={[18, 80]} step={1} value={p.retirementAge} onChange={(retirementAge) => edit(p.id, (x) => ({ ...x, retirementAge }))} marks={[55, 60, 65, 70].map((value) => ({ value, label: String(value) }))} />
          ))}
        </>
      )
      break
    case 'spending':
      question = c.spending.q
      why = c.spending.why
      if (profile.household.spending.retiredToday <= 0) skipped = grossIncome > 0 ? c.ifSkipped.spendingEstimate : c.ifSkipped.spending
      body = (
        <>
          <FieldRow label={c.spending.label} infoId="spendingRetired">
            {(w) => (
              <NumberField
                kind="money"
                max={1e8}
                value={profile.household.spending.retiredToday}
                onChange={(v) => {
                  setEstimate(null)
                  typed((p) => setSpending(p, { workingToday: v, retiredToday: v }), factId('household', 'spendingWorking'), factId('household', 'spendingRetired'))
                }}
                id={w.id}
                autoFocus={focus}
              />
            )}
          </FieldRow>
          {grossIncome > 0 && (
            <>
              <Chip
                onClick={() => {
                  const v = Math.round((grossIncome * 0.6) / 1000) * 1000
                  setEstimate(v)
                  updateProfile((p) => setFacts(setSpending(p, { workingToday: v, retiredToday: v }), [factId('household', 'spendingWorking'), factId('household', 'spendingRetired')], false))
                }}
              >
                {c.spending.estimate}
              </Chip>
              {estimate !== null && <p className="field-row__hint">{c.spending.estimated(money(estimate))}</p>}
            </>
          )}
        </>
      )
      break
    case 'home':
      question = c.home.q
      why = c.home.why
      if (home === null) skipped = c.ifSkipped.home
      body = (
        <>
          <Cluster role="group" aria-label={c.home.q}>
            <Chip radio selected={home === null} onClick={() => updateProfile(removeHome)}>
              {c.home.no}
            </Chip>
            <Chip radio selected={home !== null} onClick={() => updateProfile(addHome)}>
              {c.home.yes}
            </Chip>
          </Cluster>
          {home !== null && (
            <>
              <FieldRow label={c.home.value} help="homeValue">
                {(w) => <NumberField kind="money" max={1e8} value={home.value} onChange={(value) => typed((p) => updateHome(p, (x) => ({ ...x, value })), factId('household', 'homeValue'))} id={w.id} />}
              </FieldRow>
              <FieldRow label={c.home.balance} help="mortgageBalance">
                {(w) => <NumberField kind="money" max={1e8} value={home.mortgage.balance} onChange={(balance) => typed((p) => updateHome(p, (x) => ({ ...x, mortgage: { ...x.mortgage, balance } })), factId('household', 'mortgage'))} id={w.id} />}
              </FieldRow>
              {home.mortgage.balance > 0 && (
                <FieldRow label={c.home.payment} help="mortgagePayment">
                  {(w) => <NumberField kind="money" max={1e6} value={home.mortgage.monthlyPayment} onChange={(monthlyPayment) => updateProfile((p) => updateHome(p, (x) => ({ ...x, mortgage: { ...x.mortgage, monthlyPayment } })))} id={w.id} />}
                </FieldRow>
              )}
            </>
          )}
        </>
      )
      break
    case 'done': {
      question = gaps.length > 0 ? c.done.qMissing : c.done.q
      why = c.done.why
      const savings = profile.household.persons.reduce((s, p) => s + p.accounts.rrsp.balance + p.accounts.tfsa.balance + p.accounts.nonReg.balance, 0)
      const plans = profile.household.persons.flatMap((p) => p.pensions.map((d) => d.label || t.plans.unnamed))
      const s = c.done.summary
      body = (
        <>
          <ul className="onboard__summary">
            {birthTyped.self && <li>{s.birth(self.birth.year)}</li>}
            {couple && <li>{s.spouse}</li>}
            <li>{s.income(money(grossIncome))}</li>
            <li>{s.savings(money(savings))}</li>
            {plans.length > 0 && <li>{s.pension(plans.join(', '))}</li>}
            {/* The quick path never asked the departure age: it is the profile's own default, so it is said as an assumption — never as « Retraite visée à… ». */}
            {quick ? <li>{c.done.assumed.retire(self.retirementAge, spouse ? spouse.retirementAge : null)}</li> : <li>{s.retire(self.retirementAge)}</li>}
            <li>{s.spending(money(profile.household.spending.retiredToday))}</li>
            {home && <li>{s.home(money(home.value))}</li>}
            {quick && plans.length === 0 && !home && <li>{c.done.assumed.skipped}</li>}
          </ul>
          {gaps.length > 0 && (
            <div className="onboard__missing">
              <p className="field-row__label">{c.done.missing}</p>
              <ul className="onboard__gaps">
                {gaps.map((g) => (
                  <li key={g}>
                    {t.results.gaps[g]}{' '}
                    <Chip icon="arrow-left-bold" onClick={() => goTo(steps.indexOf(STEP_OF_GAP[g]))} ariaLabel={`${c.done.fix} — ${t.results.gaps[g]}`}>
                      {c.done.fix}
                    </Chip>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )
      break
    }
  }

  return (
    <section className="onboard surface" aria-labelledby="onboard-q" onKeyDownCapture={onKeyDownCapture}>
      <p className="onboard__lead">
        <strong>{c.promise(last)}</strong> {c.privacy}
      </p>
      {step !== 'done' && (
        <div className="onboard__progress">
          <div className="meter" role="progressbar" aria-valuemin={1} aria-valuemax={last} aria-valuenow={at + 1} aria-label={c.progress(at + 1, last)}>
            <span className="meter__fill" style={{ width: `${Math.round((100 * (at + 1)) / last)}%` }} />
          </div>
          <p className="onboard__step">{c.progress(at + 1, last)}</p>
        </div>
      )}
      <h2 id="onboard-q" className="onboard__question">
        {/* The pip is the question's subject in a picture (hidden from a screen reader: the question is written); a person's own screens wear their colour. */}
        <ConceptPip id={STEP_CONCEPT[step]} hue={personHue(step, couple)} />
        <span>{question}</span>
      </h2>
      <p className="onboard__why">{why}</p>
      {/* Keyed by the screen: each question mounts its OWN boxes. One input reused from the screen before is already focused, so its autoFocus never fires and its text is never selected. */}
      <div key={step} ref={bodyRef} className="onboard__body" onKeyUp={onKeyUp}>
        {body}
      </div>
      {/* What is assumed if the box stays as it is, and — once the answer can be computed — the answer itself: a passive line (a status, no box, no focus) that moves
          as the figures are typed. Under a question they share ONE slot of reserved height: the note leaves and the answer arrives on the blur that « Suivant » itself
          causes, and a button that moves between pointer-down and pointer-up loses the tap. Not on the landing screen, which has neither. */}
      {at > 0 && step !== 'done' ? (
        <div className="onboard__slot">
          {skipped && <p className="field-row__hint">{skipped}</p>}
          {gaps.length === 0 && <LiveAnswer />}
        </div>
      ) : (
        at > 0 && gaps.length === 0 && <LiveAnswer />
      )}
      <div className="onboard__nav">
        {at > 0 && (
          <button type="button" className="btn btn--ghost" onMouseDown={holdFocus} onClick={back}>
            {c.back}
          </button>
        )}
        {step !== 'done' ? (
          <button type="button" className="btn btn--primary" onMouseDown={holdFocus} onClick={next} disabled={!canLeave}>
            {c.next}
          </button>
        ) : (
          <>
            <button type="button" className="btn btn--primary" onClick={() => navigate('/resultats')} disabled={gaps.length > 0}>
              {c.done.see}
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={
                quick
                  ? () => {
                      // Back into the FULL questions, at « Ma situation » (the third screen): the answers there decide which documents the checklist lists.
                      setQuick(false)
                      goTo(stepsOf(couple, { pension: false, spousePension: false, home: false }).indexOf('situation'))
                    }
                  : onSkip
              }
            >
              {quick ? c.done.refineQuick : c.done.refine}
            </button>
          </>
        )}
      </div>
      <Cluster className="onboard__aside">
        <Link className="btn btn--sm btn--ghost" to="/donnees?autres=examples">
          {c.example}
        </Link>
        <Link className="btn btn--sm btn--ghost" to="/profil?form=1&par=document&etape=gather">
          {DOCUMENTS_COPY[lang].link}
        </Link>
        {/* The moment the work is freshest is the one to keep it: the figures live on this device alone, and a copy is one tap. */}
        {step === 'done' && (
          <button
            type="button"
            className="btn btn--sm btn--ghost"
            onClick={() => {
              saveCopy()
              notice(t.data.export.done)
            }}
          >
            {t.data.backup.button}
          </button>
        )}
        {step !== 'done' && (
          <button type="button" className="btn btn--sm btn--ghost" onClick={onSkip}>
            {c.skip}
          </button>
        )}
      </Cluster>
    </section>
  )
}
