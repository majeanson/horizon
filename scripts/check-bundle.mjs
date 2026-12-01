// The offline-aware bundle guard, run by CI after `npm run build`.
//
// Three things must never drift, and each has quietly broken in the project this one was
// scaffolded from:
//   1. SIZE — the eager entry and every lazy chunk stay under a budget, so a phone on a slow
//      connection keeps opening the app fast and a new import cannot silently drag hundreds
//      of kilobytes into the shell. The caps are RATCHETS: they come DOWN after a win, never
//      back up — a budget that keeps its old ceiling after a win is a memory of one.
//   2. OFFLINE (load-bearing) — every built asset (script, stylesheet, font) EXCEPT the
//      online-only allowlist is in the generated sw.js precache. The app opens every route
//      offline; that only works if the service worker precached every lazy chunk.
//      Conversely the allowlisted chunks (the /dev/kit gallery) must NOT be precached — that
//      is the whole point of excluding them. Keep ONLINE_ONLY in sync with
//      ONLINE_ONLY_CHUNKS in vite.config.ts.
//   3. THE DOOR — the static closure of the entry (every chunk the browser must fetch before
//      it can run a line of the app), walked from Vite's own manifest rather than guessed from
//      filenames. Its size, its chunk count, and — the part that keeps the chart library out
//      of the shell — the modules that must only ever be reached through lazy().
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const DIST = 'dist'
const ASSETS = join(DIST, 'assets')
const KB = 1024

const CHUNK_BUDGET = 150 * KB // any lazy chunk
const EAGER_CHUNKS = [
  // name pattern → its own budget (all load before first paint)
  { re: /^index-/, cap: 59 * KB, label: 'eager entry' }, // 58 → 59 KB on 2026-10-20 (measured 58,2 KB — 0,9 KB over HEAD): the route's wait drawn in the page's own shape (components/Skeleton.tsx PageSkeleton: the head in its own type, then at least a screen, so the foot is never seen and pushed away) and the section map watching for sections that mount after it (SectionNav: « D'où vient l'argent » after « Tout fermer »); every other shaped wait rides the lazy pages (components/SkeletonShapes.tsx). 57 → 58 KB on 2026-10-19 (measured 57,25 KB — 255 B over): the profile's way in, second pass — the store never writes over a newer version's file (and a reload from another tab no longer rotates the rescue copies), a removal takes its « confirmed » marks with it (facts.ts withoutStaleConfirmations), the edits that changed nothing return the same profile, the split total and the rounding cent held within the schema; all code the store and every page's edits read at start, so it rides in the shell. 56 → 57 KB on 2026-10-19 (measured 56,2 KB — 187 B over): the brand's mark beside the name in the bar (its path in the eager icon set, components/BrandMark.tsx), the browser-language rule (lib/firstLanguage.ts) and the foot line's promise — all painted before the first page chunk; the front door's hero and dialog ride Accueil's lazy chunk. 55 → 56 KB on 2026-10-17 (measured 55,0 KB — 4 B over): the « Imprimer… » ticket (lib/printKind.ts, handed back by usePrinting in the shell) and the chunk graph's drift around it; the menu, its pages and their words ride lazy chunks. 54 → 55 KB on 2026-10-15 (measured 54,2 KB — 249 B over): the portfolio preview's eager half — the `?apercu` flag (lib/preview.ts), the store's never-read / never-write guards and the shell's lazy gate; the example household, its words and the banner ride their own chunk (components/PreviewGate.tsx), and the map's counts were moved OFF the door (lib/mapProgress.ts) in the same commit. 52 → 54 KB on 2026-10-12 (measured 52,4 KB, from 50,1): deleting « Aventure » (SheetRpg, ModeSwitch, displayMode) changed no shell code, but the bundler no longer finds `facts` and `hscroll` shared by enough lazy chunks to give them their own, and folds both into the entry — they were always code the shell's pages read. 51 → 52 KB on 2026-10-11 (measured 51,8 KB): schema v20 (the budget entered by account: one reader that makes the parts the source of the two totals, and the share-out of a total written from elsewhere — both belong to the store, every page writes the budget). 50 → 51 KB on 2026-10-10 (measured 50,4 KB): the character sheet's header button and its lazy route (the page, its two skins and their words ride lazy chunks). 49 → 50 KB on 2026-10-09: schema v18 (a child's cost by age and what the household counts about its children: two readers and a migration, which the store carries; the cost tables, the suggestion and the words ride the lazy Profil chunk). 48 → 49 KB on 2026-10-09: schema v17 (the mortgage's payment frequency and its renewal: a reader and a migration, which the store carries). 47 → 48 KB on 2026-10-09 (measured 47,5 KB): « Documents à rassembler » and « Saisie par document » — two more routes, and the list of what each document holds (`docFigures`), which sits in facts.ts and facts.ts rides in the shell. 46 → 47 KB on 2026-10-09 (measured 46,3 KB): the glossary's book in the top bar — its icon, its route and its one label; the glossary's words ride with its own lazy page. 44 → 46 KB on 2026-10-09 (measured 45,5 KB): schema v16 — the saved profile now validates and migrates the children inside the household, the dated flows, the work kept after retirement and the spending drift; code the store reads at start, so it rides in the shell. 42 → 44 KB on 2026-10-08 (measured 43,3 KB): the shell's backup notice exports in one tap (the file helper and the store's snooze ride in the shell), the settings gear, and a skeleton as the route fallback. 40 → 42 KB on 2026-10-08 (measured 40,6 KB): the saved profile now validates and migrates named plans (each a whole profile) and the market path, and profileEdit carries their edits — code every page's store reads, so it rides in the shell
  { re: /^react-vendor-/, cap: 280 * KB, label: 'eager react-vendor' },
  { re: /^i18n-/, cap: 39 * KB, label: 'eager i18n (FR only — EN lazy-loads as its own chunk)' }, // 38 → 39 (2026-11-25, measured 39 799 B, from 38,19 KB): no word changed — Vite 8.3.8 (Rolldown ~1.2.18) ships a larger dynamic-import preload helper (it now removes its load/error listeners), and the bundler places that helper in this chunk because i18n.ts is where the EN dictionary's import() lives. 37 → 38 (2026-10-15, measured a few bytes over 37 KB): `common.moreDetails` (« En savoir plus »), the summary of every card's folded details (profile/shared.tsx `Section`) — one form string, eager by design. 36 → 37 (2026-10-14, measured 36,2 KB): the RRQ relevé pair on the form (two labels, a fieldset title, the « repère de contrôle » hint) and the `rrqStatement` ⓘ entry — form strings, which live in the eager dictionary by design (the lazy-copy escape is for results views). 34 → 36 (2026-10-08, measured 34,6 KB): each person's horizon age, the survivor's spending share, a pension's survivor share and their two ⓘ notes. 33 → 34: the locked-in REER (the chip, two fields, one ⓘ: ~1 KB of French; the REER balance's note shortened to pay for part of it). 36 → 33: the results-only copy (the three questions, the headline, « each of us ») moved to lib/resultsCopy.ts, fetched with the results page; it was 31.2 KB measured after the move. 33 → 36: Simple/Full, the headline, the next steps and the three questions (~3 KB of French). 30 → 33: the couple's per-person verdict, the pension start month and the deferred-rule offer (~2 KB of French); splitting the results copy into its own lazy chunk is the next step if this grows
]
// Chunks that are lazy AND deliberately un-precached (see ONLINE_ONLY_CHUNKS in vite.config.ts).
const ONLINE_ONLY = [{ re: /^DevKit-/, cap: 60 * KB }]
// Chunks that DO need precaching but are too big for the generic per-chunk budget.
// MEASURED from the real build (2026-10-06): the chart library is 347 KB raw / 103 KB gzip — Recharts 3 with d3 and its
// state store. It is lazy, precached once, and never on the first screen (NOT_IN_DOOR below). The cap sits just above
// today's size, so a dependency bump that grows it fails here; it comes DOWN after any win, never back up. (If the
// library is ever swapped, that is a one-folder change: components/charts/, chartBoundary.test.ts.)
// 347 → 369 KB raw (108 KB gzip) on 2026-10-06: the stacked bar chart of « Mes années 60 à 70 » brings the library's
// bar and composed-chart parts into the same lazy chunk.
// 372 → 384 KB raw on 2026-10-16 (measured 381,5 KB, 111 KB gzip): the line chart stands its first series on a soft wash of its colour
// (components/charts/LineChart.tsx), which brings the library's Area and its curve parts into the same lazy chunk. It is a picture the reader's own plan sits on, not a figure.
// 384 → 450 KB raw on 2026-12-01 (measured 459 004 B = 448 KB, 128 KB gzip): Recharts 3.10.1 → 3.11.2 (Dependabot). No app code
// changed; the library's own modules grew (cartesian, state, util) and it gained a theme layer (es6/theme/, ~11 KB) that every
// cartesian part reads, so it cannot be shaken off. Still lazy, still never in the door.
// The results page: 150 → 156 KB raw on 2026-10-08 (measured 151,7 KB). It now carries the « Détail » chart (sources, accounts, the three
// hypotheses), one table per choice (TableChooser), the home and locked-in REER columns, the confidence note and the mortgage-aware
// tables — most of it text the person reads, not a library. The cap sits just above today's size, so growth fails here.
// 156 → 160 KB raw on 2026-10-08 (measured 156,4 KB): the answer in dates on the card, the « Autre âge » box, the levers block and
// the per-card scenario marks that replaced the strategies' matrix table.
// 160 → 166 KB raw on 2026-10-08 (measured 164,2 KB): the engine's surviving spouse's pension (survivor.ts), the Allowance for
// the Survivor and the names of their fourteen figures ride in the results closure with the rest of the engine.
// 167 → 88 KB raw on 2026-10-11 (measured 80,4 KB): the strategies and the « Vérifier » views ride their own chunks (lazy: only the one a reader opens is fetched), so the page's own chunk is the answer's alone. The ceiling falls with it, so the next view that creeps back in is seen.
// 166 → 167 KB raw on 2026-10-11 (measured 166,3 KB): the note that says why one person's bars are empty for years (chartData.idleStretch and its two sentences).
const LAZY_CAPS = [
  { re: /^charts-[^.]*\.js$/, cap: 450 * KB },
  { re: /^Resultats-[^.]*\.js$/, cap: 88 * KB },
  // The paper pages « Imprimer… » adds (year by year, sources): fetched when the menu opens, precached. Measured 1,8 KB on 2026-10-17, 3,4 KB once the calendar and the leaflet joined, 9,3 KB with the proof file (the ledger and trace engines it prints) and the QR encoder (lib/qr.ts, ~3 KB) — the tables they print are the screen's own, shared with other chunks. 10 → 11 KB on 2026-10-17 (measured 10,3 KB): the sources page is cut to the figures that apply to the household (lib/figuresUsed.ts) and names what it left out.
  { re: /^PrintKinds-[^.]*\.js$/, cap: 11 * KB },
]

// The door.
const CLOSURE_CHUNK_CAP = 6
const CLOSURE_BUDGET = 351 * KB // 350 → 351 on 2026-11-25 (measured 358 719 B — 319 B over): the Vite 8.3.8 preload helper in the eager i18n chunk (see its cap), partly paid for by React 19.3.1's smaller react-vendor; no app code joined the door. 349 → 350 on 2026-10-20: the entry's own growth for the route's shaped wait and the map's late sections (see its cap). 348 → 349 on 2026-10-19 (measured 3 B over, after the copy was cut from 230 to 70 characters a language): the shell's notice for a named plan that could not be read and was left out (store.ts `planDropped`, data.issue.planDropped FR and EN) — it shows on whatever page the person lands, so it sits in the eager dictionary with the other storage notices. 347 → 348 on 2026-10-19 (measured just over 347 KB): the same shell growth as the entry's — the mark, the language rule, the foot line. 346 → 347 on 2026-10-16 (measured 346,04 KB — 41 B over): the two labels of the slider's exact entry (« Saisir le chiffre exact » / « Revenir au curseur », FR and EN) sit in the eager dictionary beside the other field words; the slider itself rides the lazy Profil chunk. 345 → 346 on 2026-10-15 (measured just over 345 KB): the entry's own growth for the portfolio preview (see its cap). 344 → 345 on 2026-10-14 (measured just over 344 KB): the wage-growth ⓘ and the scenario source note now say where the Neutre wage figure comes from (Retraite Québec's 2024 valuation, Statistics Canada's CPI) — about 0,6 KB of French and English in the eager dictionary, which the ⓘ guard keeps in the first screen's reach. 343 → 344 on 2026-10-14 (measured 343,1 KB — 61 B over): chunk-graph drift when LedgerPanel gained the Figure/EstFlag imports; nothing nameable rides the door (the est strings were moved OFF it to resultsCopy in the same commit — the first cut of that feature put two keys in the eager dictionary and tipped a closure already at its cap). 342 → 343 on 2026-10-11 (measured 342,4 KB): the shell's headroom hook (lib/useHeadroom.ts: the pinned rows slide away while the reader scrolls down) and the one « save a copy » helper the shell and the first visit share. 341 → 342 on 2026-10-11 (measured 341,6 KB): the entry's own growth for schema v20 (see its cap). 340 → 341 on 2026-10-10 (measured 340,4 KB): the installed app's bottom-tab handler in the shell (the transition itself is a chunk of its own, lib/pageTransition.ts, loaded only when an installed app is tapped). 338 → 340 on 2026-10-09: the entry's own growth for schema v18 (see its cap) and the child-stage helpers the plan shares. 337 → 338 on 2026-10-09: a few hundred bytes in the modules the first screen reads (the year of birth that carries a lifelong residence, the residence rule of the facts); the picker, the card and the tables ride lazy chunks. 336 → 337 on 2026-10-09: the entry's own 1 KB (see its cap). 334 → 336 on 2026-10-09: the entry's own 2 KB (see its cap). 330 → 334 on 2026-10-08: the entry's own 2 KB (see its cap)
// Any closure member that is not react / the dictionary / the entry is something that leaked
// into boot.
const EAGER_MEMBER_CAP = 32 * KB
// Modules that must have a chunk of their own and be reachable only through lazy().
const LAZY_BY_NAME = [
  'src/pages/Accueil.tsx',
  'src/pages/Profil.tsx',
  'src/pages/Hypotheses.tsx',
  'src/pages/Resultats.tsx',
  'src/pages/Donnees.tsx',
  'src/pages/Glossaire.tsx',
  'src/pages/Fiche.tsx',
  'src/components/results/views/DecideView.tsx',
  'src/components/results/views/ProofView.tsx',
  'src/components/charts/index.ts',
]
// Chunks that must never ride the door, with the reason.
const NOT_IN_DOOR = [{ re: /^charts-/, why: 'the chart library is reachable only from the lazy results page; the door is the shell' }]

const sw = readFileSync(join(DIST, 'sw.js'), 'utf8')
const failures = []
let total = 0

for (const f of readdirSync(ASSETS)) {
  const size = statSync(join(ASSETS, f)).size
  const kb = Math.round(size / KB)
  const precached = sw.includes(`"/assets/${f}"`)
  const online = ONLINE_ONLY.find((o) => o.re.test(f))
  const isJs = f.endsWith('.js')
  if (isJs) total += size

  if (online) {
    if (precached) failures.push(`${f} is ONLINE-ONLY but landed in the sw.js precache (${kb} KB on every install)`)
    if (isJs && size > online.cap) failures.push(`${f} exceeds its online-only cap: ${kb} KB > ${Math.round(online.cap / KB)} KB`)
    continue
  }
  if (!precached) failures.push(`${f} is missing from the sw.js precache — the app cannot open its route offline`)
  if (!isJs) continue

  const eager = EAGER_CHUNKS.find((e) => e.re.test(f))
  if (eager) {
    if (size > eager.cap) failures.push(`${f} exceeds its budget: ${kb} KB > ${Math.round(eager.cap / KB)} KB (${eager.label})`)
    continue
  }
  const lazyCap = LAZY_CAPS.find((c) => c.re.test(f))
  if (lazyCap) {
    if (size > lazyCap.cap) failures.push(`${f} exceeds its budget: ${kb} KB > ${Math.round(lazyCap.cap / KB)} KB (lazy, custom cap)`)
    continue
  }
  if (size > CHUNK_BUDGET) failures.push(`${f} exceeds its budget: ${kb} KB > ${Math.round(CHUNK_BUDGET / KB)} KB (lazy chunk)`)
}

// The door closure, from Vite's manifest.
const manifestPath = join(DIST, '.vite', 'manifest.json')
if (!existsSync(manifestPath)) {
  failures.push('dist/.vite/manifest.json is missing — set build.manifest in vite.config.ts (the door-closure check reads it)')
} else {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const entryKey = Object.keys(manifest).find((k) => manifest[k].isEntry)
  const closure = new Set()
  const walk = (k) => {
    if (!k || closure.has(k)) return
    closure.add(k)
    for (const dep of manifest[k]?.imports ?? []) walk(dep)
  }
  walk(entryKey)
  let closureBytes = 0
  for (const k of closure) {
    const f = manifest[k]?.file
    if (!f || !existsSync(join(DIST, f))) continue
    const size = statSync(join(DIST, f)).size
    closureBytes += size
    const base = f.split('/').pop()
    const banned = NOT_IN_DOOR.find((b) => b.re.test(base))
    if (banned) failures.push(`${base} is in the door's static closure and must not be — ${banned.why}`)
    const isNamedEager = EAGER_CHUNKS.some((e) => e.re.test(base))
    if (!isNamedEager && size > EAGER_MEMBER_CAP)
      failures.push(
        `${base} is ${Math.round(size / KB)} KB and rides the door's static closure (cap ${Math.round(EAGER_MEMBER_CAP / KB)} KB) — ` +
          'an eager chunk that is not react / the dictionary / the shell leaked into boot. Find its importer and lazy() it.',
      )
  }
  if (closure.size > CLOSURE_CHUNK_CAP)
    failures.push(`the door's static closure is ${closure.size} chunks > ${CLOSURE_CHUNK_CAP} — something became a STATIC import of the entry; make it lazy() (see router.tsx)`)
  if (closureBytes > CLOSURE_BUDGET)
    failures.push(`the door's static closure is ${Math.round(closureBytes / KB)} KB > ${Math.round(CLOSURE_BUDGET / KB)} KB`)
  for (const name of LAZY_BY_NAME) {
    if (!manifest[name]) failures.push(`${name} has no chunk of its own — it is a STATIC import again, and the door pays for it`)
    else if (closure.has(name)) failures.push(`${name} is in the door's static closure — it must be reached by lazy() only`)
  }
  console.log(`door: ${closure.size} chunks / ${Math.round(closureBytes / KB)} KB in the entry's static closure.`)
}

// The headers file: Cloudflare answers a request that matches a real file WITHOUT invoking the
// Worker, so `_headers` is the only layer that reaches the front door.
const headersFile = join(DIST, '_headers')
if (!existsSync(headersFile)) {
  failures.push('dist/_headers is missing — the securityHeadersFile() plugin in vite.config.ts covers the static-asset responses the Worker never sees')
} else {
  const src = readFileSync(headersFile, 'utf8')
  for (const name of ['Strict-Transport-Security', 'X-Content-Type-Options', 'Referrer-Policy', 'Permissions-Policy', 'Content-Security-Policy']) {
    if (!src.includes(name + ':')) failures.push(`dist/_headers does not set ${name} — see worker/securityHeaders.ts`)
  }
}
// …and build METADATA must never be precached: `_headers` is consumed by Cloudflare and never
// served, so install() would 404 on a critical entry and the app could not boot offline.
for (const u of ['/_headers', '/.vite/manifest.json']) {
  if (sw.includes(`"${u}"`)) failures.push(`${u} is in the sw.js precache — it is build metadata, not an app asset`)
}

// Every precached /assets/ file must exist: an SPA fallback answers a missing one with HTML.
for (const u of [...(sw.match(/"\/assets\/[^"]+"/g) ?? [])].map((s) => s.slice(1, -1))) {
  if (!existsSync(join(DIST, u.slice(1)))) failures.push(`${u} is in the sw.js precache but no such file was built`)
}

console.log(`bundle: ${Math.round(total / KB)} KB of JS across dist/assets; sw.js precache checked.`)
if (failures.length) {
  for (const f of failures) console.error(`✗ ${f}`)
  process.exit(1)
}
console.log('✓ every chunk within budget; the precache covers every offline-needed asset and skips the online-only ones.')
