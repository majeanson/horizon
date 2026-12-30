import { useMemo, useState } from 'react'
import { makeRrqRules } from '../../engine/rrqRules'
import { yearToEstimate } from '../../engine/yearJustEnded'
import { useLang, useT } from '../../i18n'
import { CARD_COPY, YEAR_ESTIMATED } from '../../lib/cardCopy'
import { earningsCeiling, fillFromSalary, historyYears } from '../../lib/earnings'
import { factId } from '../../lib/facts'
import { useGuided } from '../../lib/guide'
import { FactMark } from '../FactMark'
import { formatYearAge } from '../../lib/format'
import { formatMoney } from '../../lib/money'
import { setEarning, setStatement } from '../../lib/profileEdit'
import { canUndo, type FillDone } from '../../lib/fillUndo'
import { useProfile } from '../../lib/store'
import { today } from '../../lib/today'
import { Chip } from '../Chip'
import { FieldInfo } from '../FieldInfo'
import { FieldRow } from '../FieldRow'
import { NumberField } from '../NumberField'
import { NumberSlider } from '../NumberSlider'
import { SectionHeader } from '../SectionHeader'
import { StatusMessage } from '../StatusMessage'
import { PasteEarnings } from './PasteEarnings'
import { StatementCheck } from './StatementCheck'
import { Section, type PersonEditor } from './shared'

// The RRQ: when the pension starts, and the pensionable earnings the relevé lists year by year.

export function RrqSection({ person, edit }: PersonEditor) {
  const t = useT()
  const { lang } = useLang()
  const guided = useGuided()
  const r = t.profile.rrq
  const { assumptions } = useProfile()
  const now = today()
  const rules = useMemo(() => makeRrqRules({ inflation: assumptions.inflation, wageGrowth: assumptions.wageGrowth }), [assumptions.inflation, assumptions.wageGrowth])
  const ceiling = useMemo(() => earningsCeiling(rules), [rules])
  const years = useMemo(() => historyYears(person, now.year - 1), [person, now.year])
  const typed = Object.keys(person.earningsHistory).length
  const estimated = yearToEstimate(person, now)
  // The note under the fill action and, while nothing else has been touched since, the way back:
  // one tap writes ~30 estimated years that are indistinguishable from typed ones afterward, so the
  // state keeps the history as it was. A manual cell edit clears the offer (undoing would eat it).
  // The offer also goes when the history is replaced from elsewhere (« Coller mon relevé »): it stands only while the filled history is the one held.
  const [filledNote, setFilledNote] = useState<FillDone<Readonly<Record<number, number>>> | null>(null)

  const fill = () => {
    const filled = fillFromSalary(person, now, assumptions.wageGrowth)
    const added = Object.keys(filled).length - typed
    setFilledNote(added > 0 ? { note: r.filled(added), before: person.earningsHistory, after: filled } : { note: r.nothingToFill, before: null, after: null })
    if (added > 0) edit((x) => ({ ...x, earningsHistory: filled }))
  }
  const undoable = canUndo(filledNote, person.earningsHistory)
  const unfill = () => {
    const before = filledNote?.before
    if (!undoable || before == null) return
    edit((x) => ({ ...x, earningsHistory: before }))
    setFilledNote(null)
  }

  return (
    <Section title={r.title} subtitle={CARD_COPY[lang].rrq} concept="rrq">
      <NumberSlider kind="int" label={r.startAge} infoId="rrqStartAge" hint={r.startHint} min={60} max={72} step={1} value={person.rrq.startAge} onChange={(startAge) => edit((x) => ({ ...x, rrq: { ...x.rrq, startAge } }))} marks={[60,65,70].map((value) => ({ value, label: String(value) }))} />

      {/* The relevé's own « Montant actuel » at 60 and at 65 — the facsimile of « Par document » edits the same two fields. They are a CHECK against the
          engine, never an input (engine/types.ts), so no fact is confirmed here and the projection never reads them. */}
      <fieldset className="account-group">
        <legend className="account-group__title mono">{r.statementTitle}</legend>
        {([60, 65] as const).map((at) => (
          <FieldRow key={at} label={at === 60 ? r.statementAt60 : r.statementAt65} infoId="rrqStatement" hint={at === 65 ? r.statementHint : undefined}>
            {(w) => (
              <NumberField
                kind="money"
                allowEmpty
                max={1e5}
                value={at === 60 ? (person.rrq.statementAt60 ?? null) : (person.rrq.statementAt65 ?? null)}
                onChange={(v) => edit((x) => setStatement(x, at, v))}
                id={w.id}
                ariaDescribedBy={w.describedBy}
              />
            )}
          </FieldRow>
        ))}
        <StatementCheck person={person} />
      </fieldset>

        <div className={'earnings' + (guided === factId(person.id, 'earnings') ? ' earnings--guided' : '')} data-fact={factId(person.id, 'earnings')}>
          <SectionHeader title={r.earnings} subtitle={r.earningsCount(typed, years.length)} concept="releve" />
          <p className="field-row__hint">{r.earningsHint}</p>
          {estimated && <p className="field-row__hint">{YEAR_ESTIMATED[lang](estimated.year)}</p>}
          <FactMark id={factId(person.id, 'earnings')} label={r.earnings} line />
          <div className="earnings__tools">
            <FieldInfo id="earnings" label={r.earnings} />
            <Chip onClick={fill}>{r.fill}</Chip>
          </div>
          <p className="field-row__hint">{r.fillHint}</p>
          <div className="earnings__paste-wrap">
            <PasteEarnings person={person} edit={edit} years={years} />
          </div>
          {filledNote && (
            <div className="earnings__filled">
              <StatusMessage tone="info">{filledNote.note}</StatusMessage>
              {undoable && <Chip onClick={unfill}>{r.fillUndo}</Chip>}
            </div>
          )}
          {/* One line per year, oldest first, like the relevé: the year (with the age it falls at) on the left, the amount on the right. */}
          <div className="earnings__head" aria-hidden="true">
            <span>{r.colYear}</span>
            <span>{r.colAmount}</span>
          </div>
          <ul className="earnings__list">
            {years.map((year) => (
              <li key={year} className="earnings__row">
                <span className="earnings__year mono" aria-hidden="true">
                  {formatYearAge(year, [person.birth.year], lang)}
                  {(person.earningsHistory[year] ?? 0) >= ceiling(year) && <span className="earnings__cap"> · {r.capped(formatMoney(ceiling(year), lang))}</span>}
                </span>
                <NumberField
                  kind="money"
                  allowEmpty
                  max={1e9}
                  value={person.earningsHistory[year] ?? null}
                  onChange={(v) => {
                    setFilledNote(null)
                    edit((x) => setEarning(x, year, v))
                  }}
                  ariaLabel={r.earningsYear(year)}
                />
              </li>
            ))}
          </ul>
        </div>

    </Section>
  )
}

