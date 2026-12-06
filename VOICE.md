# Voice and copy rules

How Horizon sounds, and the check that keeps AI-sounding text out of it. Most
of the text here is drafted with Claude; readers notice the tells (em dashes,
"not X, it's Y", "seamless", "au cœur de") within a sentence, and a
retirement planner has to read as careful. Read this before writing or
changing any text a reader will see.

## The voice

- **French first, Québécois register, "vous".** Write the French, then the
  English, and rewrite rather than translate (CLAUDE.md has the register).
- **Plain and exact.** Short sentences, the official names of things (RRQ,
  PSV, CELI), figures from the engine, never typed into a sentence.
- **Say what happens.** "The answer follows every change", not what doesn't,
  and don't tell the reader how to feel about it.

## Where text lives

- `src/i18n.ts` (`FR`) and `src/i18n.en.ts` (`EN`): the eager dictionaries.
- `src/lib/*Copy.ts`: per-feature copy kept out of the eager bundle on
  purpose (bundle budget), each with its own `const FR` / `const EN`.
- A few `{ fr, en }` objects and `lang === 'fr' ? … : …` ternaries.

The copy lint reads all of these. Text in any other shape (a bare string in a
component) isn't checked: put it in a copy file.

**Not linted, on purpose:** words quoted verbatim from an official document
(the `quotes` of `facsimileCopy.ts`, the `label` of each `info` note). The
reader matches the screen to the paper, so they keep the document's own
punctuation, dashes included. `src/engine/` is skipped too (sources' own page
titles).

## The copy lint

`npm run lint:copy` runs [Vale](https://vale.sh) over every string above and
reports the file, line and key of each problem. CI runs it in `ci.yml` and
fails on any error or warning.

- **Install Vale 3.28.1** (same version as CI): `winget install --id
  errata-ai.Vale --version 3.28.1 --exact` then `winget pin add --id
  errata-ai.Vale --version 3.28.1`. On macOS/Linux, the release tarball from
  GitHub. Or point `VALE_BIN` at any Vale binary.
- **Parser:** the script needs the TypeScript 5 API; this repo is on
  TypeScript 7 (no JS API), so it pins `typescript-api` (an alias of
  `typescript@5`) as a dev dependency.
- **Levels:** errors and warnings fail; suggestions are printed and never fail.
- `node scripts/copy-lint.mjs --only cardCopy,FR.next` checks some files or
  keys only; `--json` for tooling.
- `scripts/copy-lint.mjs` is shared by Marc's apps: change only `DIRS`,
  `SKIP` and `VERBATIM` at its top.

### What it flags

| Rule | Level | Example | Instead |
|---|---|---|---|
| `Portal.Dash` (both languages) | error | `Estimé — à confirmer` | `Estimé : à confirmer`. Ranges like `1–4` pass. |
| `PortalEN.Banned`, `Filler`, `Setup`, `Puffery`, `IngTail` | error / warning | `when it comes to`, `…, highlighting` | Start with the point |
| `AiTells.*` (vendored, EN) | mostly suggestion | `never a rate to count on` | `not a rate to count on` |
| `PortalFR.Tics` | warning | `au cœur de`, `véritable`, `incontournable` | Dites la chose simplement |
| `PortalFR.OQLF` | warning | `checklist`, `bug`, `meeting` | `liste de vérification`, `bogue`, `réunion` |
| `PortalFR.Contraste`, `Adverbes` | suggestion | `pas de X, pas de Y` | Ce qui se passe |

The rules are in `.vale/styles/` (copied from marc-portal, where they were
written). « leviers » is allowed here: a lever is Horizon's own feature.

### What it can't catch

A lint matches patterns. After a lint pass, read new text once for endings
that tell the reader what to conclude, contrasts with an imaginary objection,
and three abstract nouns in a row.

## Conventions

- **No em dashes** in anything a reader sees. A label and its value take the
  colon (`t.common.colon` in components; U+00A0 before it in French copy, see
  `frenchSpacing.test.ts`); joined values take `·`.
- **Every English revision gets a French one** that follows the same rules,
  and the other way round.

## Status

- 2026-12-06: all copy passes with 0 errors and 0 warnings; the CI gate is on.
