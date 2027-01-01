import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Chip } from '../components/Chip'
import { Cluster } from '../components/Layout'
import { PageHead } from '../components/PageHead'
import { InstallLine } from '../components/install/InstallHint'
import { PlanStoryFold } from '../components/PlanStoryFold'
import { PlansSection } from '../components/PlansSection'
import { Section } from '../components/profile/shared'
import { StatusMessage } from '../components/StatusMessage'
import { Fold } from '../components/Fold'
import { PrintChip } from '../components/PrintChip'
import { PRINT_MENU_COPY } from '../lib/printMenuCopy'
import { DisplayControls } from '../components/DisplayControls'
import { useLang, useT } from '../i18n'
import { useConfirm } from '../lib/confirm'
import { saveAsFile } from '../lib/download'
import { EXAMPLE_IDS, type ExampleId } from '../engine/golden/examples'
import { exampleProfile, loadExample } from '../lib/example'
import { HouseholdGlyphs } from '../components/HouseholdGlyphs'
import { EXAMPLE_COPY } from '../lib/exampleCopy'
import { freshStart, profileLooksReal } from '../lib/freshStart'
import { FRESH_START_COPY } from '../lib/freshStartCopy'
import { readProfileJson, type ReadResult } from '../lib/migrations'
import type { Profile } from '../lib/schema'
import { saveCopy } from '../lib/saveCopy'
import { TIME_BUDGETS, setTimeBudget, useTimeBudget } from '../lib/timeBudget'
import { TIME_BUDGET_COPY } from '../lib/timeBudgetCopy'
import { clearProfile, getProfile, noteDroppedPlans, noteRestoredFromFile, replaceProfile, unreadableCopies, useStorageIssue } from '../lib/store'
import { SHEET_COPY } from '../lib/sheetCopy'
import { useNotice } from '../lib/toast'
import { useParamChoice } from '../lib/useParamChoice'

// The pictogram of each example is read off its profile; the fourteen are built once, when the list is first opened.
const examplePictures = new Map<ExampleId, Profile>()
const profileOfExample = (id: ExampleId): Profile => {
  let p = examplePictures.get(id)
  if (!p) examplePictures.set(id, (p = exampleProfile(id)))
  return p
}

// Where the figures go — which is nowhere — and the device's own settings. Save a copy to keep, restore one, see an
// example household, set the display, or erase this device's copy. Every action that replaces the profile asks first,
// in words that say what is lost. Behind the gear in the top bar: used a few times a year, not a main destination.
export function Donnees() {
  const t = useT()
  const { lang } = useLang()
  const d = t.data
  const confirm = useConfirm()
  const notice = useNotice()
  // Subscribed for its RE-RENDERS: the store announces a clear, a reload or a new unreadable copy through it, and the
  // rescue section below reads storage afresh each time. (The banner itself lives in the shell, on every page.)
  useStorageIssue()
  const copies = unreadableCopies()
  // No switch on this page: the copy (save · restore) and the plans are plain sections, one under the other. Only the long list of examples — a try-out, used once —
  // is a fold, and the address keeps it open (`?autres=examples`) so a link from the home page or the first-visit path can land on it.
  const [otherView, setOtherView] = useParamChoice('autres', ['plans', 'examples'] as const, 'plans')
  const fileInput = useRef<HTMLInputElement>(null)
  const [failure, setFailure] = useState<Extract<ReadResult, { ok: false }> | null>(null)
  // The profile as it was before the last replace or clear, held in memory for this visit: the confirm
  // promises « rétablir tout de suite après », and this is what keeps the promise. Gone on navigation —
  // beyond the visit, the saved copy remains the only way back, as the confirm also says.
  const [previous, setPrevious] = useState<Profile | null>(null)
  const restorePrevious = () => {
    if (previous === null) return
    replaceProfile(previous)
    setPrevious(null)
    notice(d.undo.done)
  }

  const download = () => {
    saveCopy()
    notice(d.export.done)
  }

  // « Repartir à neuf » (lib/freshStart.ts): the device as a first visit finds it, then the front door — which asks its two questions again. A profile
  // that looks like somebody's asks first, in words that say what is lost; a blank one is not worth a question. No notice: the first-visit dialog
  // that opens IS the confirmation, and it covers the screen.
  const navigate = useNavigate()
  const fc = FRESH_START_COPY[lang]
  const restart = async () => {
    if (profileLooksReal(getProfile()) && !(await confirm({ message: fc.confirm, confirmLabel: fc.confirmLabel, tone: 'danger' }))) return
    freshStart()
    navigate('/')
  }

  const onFile = async (file: File | undefined) => {
    if (!file) return
    setFailure(null)
    try {
      let text: string
      try {
        text = await file.text()
      } catch {
        // A file the browser cannot read (removed, or a permission) is a file that is not JSON, as far as this person goes.
        return setFailure({ ok: false, reason: 'json', problems: [] })
      }
      const result = readProfileJson(text)
      if (!result.ok) return setFailure(result)
      if (await confirm({ message: d.import.confirm, confirmLabel: d.import.confirmLabel, tone: 'default' })) {
        setPrevious(getProfile())
        replaceProfile(result.profile)
        // a plan in the file that could not be read: the file is kept, and the shell says so (as at a load)
        if (result.droppedPlans > 0) noteDroppedPlans(text)
        else noteRestoredFromFile()
        notice(d.import.done)
      }
    } finally {
      // Always: an input that keeps its file does not fire `change` when the SAME file is chosen again, so a refused
      // file could never be retried after it was mended.
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  return (
    <section className="page-body">
      <PageHead title={d.title} subtitle={d.privacy} />

      {previous !== null && (
        <Cluster className="data-undo surface">
          <StatusMessage tone="info">{d.undo.offer}</StatusMessage>
          <button type="button" className="btn btn--sm" onClick={restorePrevious}>
            {d.undo.button}
          </button>
        </Cluster>
      )}

      {/* An unreadable copy found on this device comes first: it is the one thing here that may be urgent. */}
      {copies.length > 0 && (
        <Section title={d.rescue.title} subtitle={d.rescue.hint} concept="copieIllisible">
          <Cluster>
            {copies.map((text, i) => (
              <button key={i} type="button" className="btn" onClick={() => saveAsFile(text, d.rescue.fileName(i))}>
                {i === 0 ? d.rescue.button : `${d.rescue.older} (${i + 1})`}
              </button>
            ))}
          </Cluster>
        </Section>
      )}
      {/* The copy is the whole reason this page exists: its button is the one filled button here. */}
      <Section title={d.export.title} subtitle={d.export.hint} concept="sauvegarde">
        <Cluster>
          <button type="button" className="btn btn--primary" onClick={download}>
            {d.export.button}
          </button>
        </Cluster>
      </Section>
      <Section title={PRINT_MENU_COPY[lang].section.title} subtitle={PRINT_MENU_COPY[lang].section.hint} concept="imprimer">
        <Cluster>
          <PrintChip />
        </Cluster>
      </Section>
      <Section title={d.import.title} subtitle={d.import.hint} concept="restaurer">
        <Cluster>
          <button type="button" className="btn" onClick={() => fileInput.current?.click()}>
            {d.import.button}
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            className="sr-only"
            tabIndex={-1}
            aria-label={d.import.button}
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
        </Cluster>
        {failure && (
          <div role="alert" className="import-errors">
            <StatusMessage tone="error">{failure.reason === 'json' ? d.import.notJson : failure.reason === 'newer' ? d.import.newer : d.import.problems}</StatusMessage>
            {failure.problems.length > 0 && failure.reason !== 'newer' && (
              <ul className="import-errors__list mono">
                {failure.problems.slice(0, 12).map((p) => (
                  <li key={p.path + p.problem}>
                    {p.path} — {d.import.problem[p.problem]}
                  </li>
                ))}
                {failure.problems.length > 12 && <li>…</li>}
              </ul>
            )}
          </div>
        )}
      </Section>

      <PlansSection onReplace={setPrevious} />
      <Fold id="exemples" className="surface" open={otherView === 'examples'} onToggle={(open) => setOtherView(open ? 'examples' : 'plans')} summary={d.example.title}>
        <p className="field-row__hint">{d.example.hint}</p>
        <ul className="example-list">
          {EXAMPLE_IDS.map((id: ExampleId) => (
            <li key={id}>
              <HouseholdGlyphs profile={profileOfExample(id)} />
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={async () => {
                  if (await confirm({ message: d.example.confirm(EXAMPLE_COPY[lang][id].name), confirmLabel: d.example.confirmLabel, tone: 'default' })) {
                    setPrevious(loadExample(id))
                    notice(d.example.done)
                  }
                }}
              >
                {EXAMPLE_COPY[lang][id].name}
              </button>
              <span className="field-row__hint">{EXAMPLE_COPY[lang][id].story}</span>
              <PlanStoryFold id={id} profile={profileOfExample(id)} />
            </li>
          ))}
        </ul>
      </Fold>

      {/* The settings a person comes here for sit above the long list of examples (a try-out, used once). */}
      <DisplaySection />

      <InstallLine />

      <Section title={d.clear.title} subtitle={d.clear.hint} concept="effacer" className="section--danger">
        <Cluster>
          <button
            type="button"
            className="btn btn--danger"
            onClick={async () => {
              if (await confirm({ message: d.clear.confirm, confirmLabel: d.clear.confirmLabel, tone: 'danger' })) {
                setPrevious(getProfile())
                clearProfile()
                notice(d.clear.done)
              }
            }}
          >
            {d.clear.button}
          </button>
        </Cluster>
      </Section>
      {/* No icon: the core set (lib/pipIcons.ts, in the shell) has no « again » glyph and the eager entry is at its cap; the words carry it. */}
      <Section title={fc.title} subtitle={fc.hint} concept="repartir" className="section--danger">
        <Cluster>
          <button type="button" className="btn btn--danger" onClick={() => void restart()}>
            {fc.button}
          </button>
        </Cluster>
      </Section>

      {/* The version, and — while developing only — the door to the component gallery: a reader of the live app has no use for it. */}
      <p className="data-foot">
        {d.build(__BUILD_SHA__)}
        {import.meta.env.DEV && (
          <>
            {' '}
            · <Link to="/dev/kit">{d.kit}</Link>
          </>
        )}
      </p>
    </section>
  )
}

// The reading settings in ONE place: the theme (the bar's moon is a shortcut to the same choice), the contrast and the
// text size — the same machinery the dev gallery flips, but ON a page of the app. The setters write the DOM attribute
// (the cascade does the rest) and persist to this device; local state only mirrors them so the control shows what is in force.
function DisplaySection() {
  const t = useT()
  const { lang } = useLang()
  const d = t.data.display
  return (
    <Section title={d.title} subtitle={d.hint} concept="affichage">
      <DisplayControls />
      <TimeBudgetRow />
      <div className="field-row">
        <Chip to="/fiche" icon="identification-card-bold">
          {SHEET_COPY[lang].open}
        </Chip>
      </div>
    </Section>
  )
}

// « Combien de temps avez-vous ? », asked on the front door and changeable here for good (lib/timeBudget.ts): the way in the front door and the Profil
// tab propose. A choose-one row of chips; nothing chosen is a valid state (the question was put off), so no chip is lit then.
function TimeBudgetRow() {
  const c = TIME_BUDGET_COPY[useLang().lang]
  const budget = useTimeBudget()
  return (
    <div className="field-row">
      <p className="field-row__label">{c.settings.label}</p>
      <Cluster role="group" aria-label={c.settings.label}>
        {TIME_BUDGETS.map((b) => (
          <Chip key={b} radio selected={budget === b} onClick={() => setTimeBudget(b)}>
            {c.options[b].label}
          </Chip>
        ))}
      </Cluster>
      <p className="field-row__hint">{c.settings.hint}</p>
    </div>
  )
}
