# PwnPoint: conventions for contributors and agents

PwnPoint turns pentest findings (CVSS 3.1 + screenshot evidence) into client-ready slides
and chains them into attack scenarios. It ships as **one standalone HTML file** opened
from disk (`file://`). Supported browsers: Chrome, Edge, Firefox (all first-class).

## Local-only rules (non-negotiable, checked in CI)

- No runtime network access: no backend, API, analytics, telemetry, error reporting, CDN,
  web fonts, remote images or update checks. Everything is inlined into the HTML file.
- CSP (hash-based, injected at build): `default-src 'none'`, scripts and styles allowed only
  by SHA-256 hash, `img-src blob: data:`, `connect-src 'none'`, `object-src 'none'`,
  `base-uri 'none'`, `form-action 'none'`. No inline event handlers, no `eval`, no
  `new Function`, no `innerHTML` with user data.
- Data lives in the browser (IndexedDB, encrypted at rest by default) and in mission
  files (`.pwnp`) the user saves to disk. `localStorage` is for UI preferences only.
- Every imported image is re-encoded through a canvas to strip metadata.
- References/URLs typed by the user are stored as text and never fetched.

## Supply chain

- Keep dependencies minimal; prefer a small in-house utility over a package.
  Justify every new dependency in the PR description.
- `.npmrc` sets `ignore-scripts=true` and `save-exact=true`. Commit `package-lock.json`.
  Install with `npm ci`.
- Pin GitHub Actions by full commit SHA (tag in a comment). Give workflows least-privilege
  `permissions:`. Dependabot updates npm and actions weekly.

## Workflow (trunk-based)

- `main` is always releasable and protected (PR + green `ci` check, linear history).
- Short-lived branches (< 1 day): `feat/…`, `fix/…`, `chore/…`. Each PR delivers a whole, usable
  feature (maintainer's choice); size is secondary. Split only parts that stand on their own.
  Squash-merge, delete the branch.
- Conventional Commits for commit messages and PR titles (`feat:`, `fix:`, `chore:`, …).
- Unfinished features are merged behind flags in `src/flags.ts`, never on long-lived branches.
- PR description: what changed, how it was tested, screenshots for UI changes.
- The maintainer reviews and merges every PR. Start the next slice from an up-to-date `main`.

## Delivery

- Release: bump `version` in `package.json` in a PR and merge it. Then either push tag `vX.Y.Z`
  on `main`, or run the Release workflow manually on `main` (Actions → Release → Run workflow),
  which creates the tag itself. `.github/workflows/release.yml` checks the version, runs every
  check and publishes `pwnpoint.html` (always this name: Firefox ties the data to the file's path), `SHA256SUMS` and a build provenance attestation.

## Definition of done (per PR)

CI green; new logic has tests; no new network calls; dependencies justified; README updated
when behaviour changes.

## Commands

| Command              | What it does                                                     |
| -------------------- | ---------------------------------------------------------------- |
| `npm ci`             | Install exactly what the lock file pins                          |
| `npm run dev`        | Dev server (no CSP, for development only)                        |
| `npm run lint`       | ESLint + Prettier check                                          |
| `npm run format`     | Prettier write                                                   |
| `npm run typecheck`  | `tsc --noEmit` (strict)                                          |
| `npm test`           | Vitest unit tests                                                |
| `npm run build`      | Build the single file `dist/index.html`                          |
| `npm run check:urls` | Fail on URLs in `dist/` not in `scripts/url-allowlist.json`      |
| `npm run test:e2e`   | Playwright on the built file over `file://` (Chromium + Firefox) |

## Layout

- `src/flags.ts`: feature flags (none in use now).
- `tools/single-file.ts`: build plugin that inlines all JS/CSS and injects the hash-based CSP.
- `tests/e2e/fixtures.ts`: the local-only guard. Every e2e test fails if a request leaves the
  device, a CSP violation fires or a page error occurs. Always import `test` from there.
- Node-side code (tools, tests, scripts, configs) is typechecked with `tsconfig.node.json`;
  app code in `src/` with `tsconfig.json` (no Node types).
- `src/cvss/`: pure CVSS 3.1 module (`cvss31.ts`), FIRST definitions and the calculator UI.
  `environmental.ts`: environmental metrics and score (spec 7.3), full vector parse/write (temporal
  metrics refused). A finding's score always comes from
  `findingCvss()` (`findings/model.ts`): base by default, environmental once any metric is set.
- **Design ("Route")**: nodes joined by a line (logo, sidebar, scenario steps). One accent (plum); amber =
  to do, red = error or deletion, green = done; severity colours only for severities. Every page starts
  with `PageHeader`, editors are made of `FormSection`s, severities show through `SeverityBadge` /
  `ScenarioSeverityBadge`, tables sit in `.table-wrap`. Rare or destructive buttons are `quiet`.
  Colours are CSS variables in `src/styles.css`, redefined for dark mode.
- **Where things go**: what changes with the client is in Audit details (`#/audit`, the home page), what
  is the same for every audit is in Settings (`#/settings`, `/template`, `/backup`, `/security`).
- **Security level**: always from `securityStatus(scenarios, mission)` (`report/mission.ts`): the worst rated
  scenario, or the auditor's own level, which needs an explanation (`securityLevelNote`, printed) once a
  scenario is rated. Same for the level after the retest (`retestLevel`, `retestView`). `tooSevereFor` is the
  one rule for “too good a level for these vulnerabilities”, a blocker in both reports.
- `src/audit/`: `LevelChoice.tsx`, `AuditPage.tsx` (security level, checks, details, report options), `StartScreen.tsx` (no
  audit yet, shown by every audit page), `useAuditData.ts` (records + `reportChecks`, refreshed by
  `vault.onChange`; used by the sidebar and the pages, so they never disagree), `progress.ts` (pure:
  state of each stop of the sidebar), `CheckList.tsx`.
- `src/ui/`: shared UI helpers (e.g. radio-group keyboard model). `audits.ts`: the store of audits
  (projects; "audit" on screen, `Project` in code) and the current one, used by every page through
  `useAudits(vault)`; `AuditSwitcher.tsx`: the menu at the top of the sidebar (`Sidebar.tsx`) (switch, save audit
  file, rename, new, open). Pages have no project picker of their own. e2e: `createAudit(page, name)`
  (ends on Vulnerabilities), `openPage(page, name)`.
- `src/storage/crypto.ts`: encryption at rest (PBKDF2 → wrapped AES-GCM data key, per-record AAD).
- `src/storage/schema.ts`: IndexedDB schema. `MIGRATIONS[n]` upgrades version n → n+1; never edit a
  released migration, append one.
- `src/storage/vault.ts`: the only way to read/write user data (setup / locked / ready, seals records).
  `fileState` / `markSaved`: whether an audit changed since it was last saved to a file.
- `src/storage/VaultGate.tsx`: first-run setup, unlock screen; renders the app only when ready.
  e2e tests start with `openWithNewVault(page)` from the fixtures.
- `src/text/markdownLite.ts`: the only free-text formatting (bold, code, bullets, fenced code blocks) → a tree, never
  HTML. In the slide model a line of a code block is a `Paragraph` with `code`: spaces kept, empty lines too.
  Render it with `<MarkdownLite>`. ESLint bans `dangerouslySetInnerHTML`, `innerHTML` & co.
- `src/findings/`: finding model (`VLN.NN` / `VLN.NET.NN` refs via `findingRef(finding)`, effective
  severity, filters) and repository on the vault. Numbers come from per-project counters, one per
  category (`categories.ts`: built-in codes + `Project.categories`), and are never reused.
  `CategoriesDialog.tsx` manages a project's own codes. `refs.ts`: a reference kept from an imported
  file (`ref` on findings, scenarios and recommendations, e.g. `VLN.05a`) is shown instead of the
  built one by `findingRef` / `recommendationRef` / `scenarioRef(s)`; changing the category then keeps
  the number, and a duplicate gets a new number without the `ref`.
- `src/findings/FindingsPage.tsx`, `FindingEditor.tsx`: list (column sort: `sortFindings`, kept while
  the app is open) and editor (autosave via `useAutosave`). Shared form fields live in
  `src/ui/fields.tsx`; optional fields sit in `OptionalField` (switch, off by default, on when
  filled, off empties after a confirmation). On screen a finding is a **vulnerability** (EN/FR, slides,
  exports, docs); code keeps `Finding`. Routes `#/vulnerabilities`, `#/vulnerabilities/<id>`; old
  `#/findings` links still match.
- `src/evidence/`: screenshot import (`image.ts`: canvas re-encode, 2560 px cap), `png.ts` chunk
  whitelist (no metadata ever stored), repository (images are sealed vault bytes, metadata separate),
  `EvidencePanel.tsx`. Use `vault.put(…, bytes)` / `vault.getBytes` for binary content.
  Redaction/crop: pure pixel ops in `edits.ts`, UI in `RedactionEditor.tsx` (apply → review →
  replace; the original is kept until the user confirms).
- `src/slides/`: the slide model that drives every output. `layout.ts` (pure: `Slide` with its `source`
  record, `textBox`: wrapped lines, text that does not fit is cut with "…" the same way in every output
  and never shrunk below `theme.minFontPt`; `splitParagraphs`), `table.ts` (pure: `drawTable` with
  row/column spans, `takeRows` to continue on the next slide), `wrap.ts`, `measure.ts` (canvas),
  `SlideSvg.tsx`, `theme.ts` (EN/FR labels, `themeForAudit`), `themeStore.ts` (vault storage + strict
  JSON import), `sample.ts` (`buildSampleDeck` for the settings). Tests use `testing.ts`.
- `src/export/`: outputs from the slide model. `pptx.ts` (in-house OOXML writer, native shapes;
  its namespace URLs are allowlisted identifiers), `zip.ts` (stored-only ZIP, deterministic),
  `canvas.ts` (PNG renderer, same lines as `SlideSvg`), `markdown.ts`, `collect.ts` (file
  names, downloads, clipboard). No export library: keep it that way.
- `src/scenarios/`: attack scenarios. `model.ts` (steps: finding or technique, `SCN.NN` refs,
  `stepView` resolves findings, missing ones included), `layout.ts` (pure `flowPages`:
  the attack path as boxes in areas given by the report's scenario slides; long chains continue on more
  slides, branches that do not fit become a numbered list),
  repository, `ScenarioEditor.tsx`, `StepList.tsx` (drag, buttons, Alt+arrows), `FindingPicker.tsx`
  (combobox), `ScenarioPreview.tsx` (its slides in the report). Routes `#/scenarios`, `#/scenarios/<id>`.
  Branching: `graph.ts` (pure: `step.next` links, forward only so no loops;
  no link = the next step, empty = the goal; columns by longest path, `canBypass` for chain
  breakers). The graph is drawn on one slide left to right; links that skip columns go round.
  Rating: `rating.ts` (pure: 5-level exploitability and impact, severity matrix, suggestion from the
  findings' CVSS sub-scores; `upgradeScenario` maps older 4-level ratings on read), `RatingFields.tsx`.
- `src/recommendations/`: remediation actions. `model.ts` (pure: `REC.NN` / `REC.ACC.NN` refs, own
  categories via `categories.ts` `kind: 'recommendation'`, counters on the project, 1–3 criteria,
  `quadrantOf` for the action plan), repository (`findingIds` links; `deleteFinding` unlinks),
  `RecommendationsPage.tsx`, `RecommendationEditor.tsx`, `LinkedRecommendations.tsx` (finding
  editor). Routes `#/recommendations`, `#/recommendations/<id>`. IndexedDB store added by migration 1 → 2.
- `src/report/`: `mission.ts` (pure: `Project.mission` details, security status from the worst rated
  scenario, executive sentence, date range EN/FR, missing items), `repository.ts` (`saveMission`
  re-reads the project), `ReportPage.tsx` (route `#/report`). Full report deck: `deck.ts` `buildReportDeck` (pure) is the only slide source: every preview and export is a
  filtered view of it (`slidesOf(deck, kind, id)`). `findingSlides.ts`, `scenarioSlides.ts`,
  `sections.ts` (matrix, action plan), `flow.ts` (text blocks continued over columns and slides), `draw.ts`
  (header, footer, tables), `labels.ts` (EN/FR). `useReportDeck.ts` (loads the audit, swaps in the record
  being edited, image URLs), `EntityPreview.tsx` (one record's slides, page numbers, exports),
  `exportReport.ts` (.pptx and Markdown). Two reports: `ReportInput.kind` `audit` or `retest`
  (`retest.ts`: pure, scenarios still possible and level after; `retestDeck.ts`: its slides;
  `KindSwitch.tsx`); `Evidence.retest` images are in the retest report only, `checks.ts` (pure `reportChecks`: what to fix before sending),
  `ReportPage.tsx` (viewer, checks, exports). `wysiwyg.test.ts` checks bounds, cuts and .pptx text. Look: `SlideTheme.report`
  (`ReportStyle`: colours, cover image and cover logo stored as their own `themes` records), edited
  in `slides/ReportStyleFields.tsx`. Branded themes are local files: never commit one.
- `src/library/`: vulnerability library, tied to no audit (IndexedDB store added by migration 2 → 3; in
  full backups only). `model.ts` (pure: `entryFromFinding` copies field by field and must never carry
  client data, `findingContent`, search, `findClientData` hints), `repository.ts` (`mergeEntries`: newer
  `updatedAt` wins; `createFromLibrary`), `file.ts` (JSON; records checked by `libraryEntries` in
  `backup/validate.ts`), `starter.ts` (fixed ids and date, so edited versions win a merge),
  `LibraryPage.tsx`, `LibraryEntryPage.tsx`, `LibraryPicker.tsx`, `SaveToLibraryDialog.tsx`. Routes
  `#/library`, `#/library/<id>`.
- `src/import/`: reading files the user imports (issue #43). `xlsx.ts` (`readXlsx`: every
  sheet as rows of typed cells; formulas never evaluated, the saved value is used; dates as ISO text;
  size, row, column and cell limits), `unzip.ts` (stored + deflate via `DecompressionStream`, CRC and
  inflated-size limits against ZIP bombs), `xml.ts` (small parser, DOCTYPE refused). Untrusted input:
  refuse with an `XlsxError` message. `mapping.ts` (pure: `suggestMapping` guesses each sheet's role,
  header row and column fields, EN/FR headers; the user corrects them), `build.ts` (pure: `buildPlan`
  → findings, scenarios, recommendations, categories with codes from initials, links from a mapping
  sheet, report details from a summary sheet, and the problems to check; `keepRefs` keeps the file's
  references and categories, else PwnPoint numbers everything and imports no categories). Tests build
  workbooks with `testing.ts` (`buildXlsx`, `templateSheets`: made-up data, never a real file).
  `repository.ts` (`writePlan`: new audit or an empty one; drafts; counters past every imported
  number; scenarios with several steps get `stepsUnordered` until the auditor confirms the order),
  `ImportDialog.tsx` (sheets → columns → review; `ImportExcelButton`, `afterImport`).
  Scanners: `scan.ts` (pure `readScan`: Nessus v2 and Burp XML → issues grouped by plugin),
  `plainText.ts` (scanner text and HTML → Markdown-lite), `scanRepository.ts` (keeps the scanner's id as `Finding.scannerId`), `ScanDialog.tsx`. Entry points:
  the audit menu and the Findings empty state. Never write the HTML comment opener as one string
  literal in app code: the single-file build refuses it.
- `src/backup/`: mission files (`.pwnp`, format version 10; versions 1–9 still read, a finding's old
  free-text `recommendation` is ignored; 8 added kept `ref`s, 9 step titles, retest, private notes and per-audit report options, 10 retest
  screenshots and conclusion, image dates, deletions, chosen security levels with their reason and scanner ids). `mission.ts` (stored ZIP; plain or AES-GCM payload under a
  PBKDF2 key, `encryptWithPassphrase` in `crypto.ts`), `validate.ts` (strict field-by-field rebuild,
  limits, cross-references; never trust the file), `repository.ts` (collect, restore with replace /
  copy, re-encode every image before writing), `files.ts` (native save dialog or download),
  `SaveMissionDialog.tsx`, `OpenMission.tsx`. `merge.ts` (pure `mergeAudits`: two versions of an audit matched by
  record id, most recent `updatedAt` unless the auditor chose; `Project.deleted` keeps deletions, written by
  `findings/deletions.ts`: every new way to delete a record must call `rememberDeleted`), `MergeReview.tsx`. `unzipStored` is hardened for untrusted input.
- Local Firefox e2e: `PLAYWRIGHT_BROWSERS_PATH=<dir> npx playwright install firefox`, then run
  `npm run test:e2e -- --project=firefox` with the same variable.
- `src/findings/pendingSaves.ts`: wrap every async save in `trackSave()`; readers call `whenSaved()`. A
  delayed save must also run on the `flush-saves` event (sent before locking).
- `src/ui/jump.ts` (pure) and `JumpDialog.tsx`: “Go to…” (Ctrl+K). `src/ui/textLang.tsx`: use its
  `<TextArea>` for report text, so that the browser checks spelling in the report's language.
- `src/ui/prefs.ts`: localStorage UI preferences (colour mode), safe when storage is blocked.
- Accessibility: `tests/e2e/a11y.spec.ts` runs axe-core (dev dependency, injected by the test, never
  shipped) on every page in light and dark mode. Add new pages and dialogs to it.
- `src/settings/`: Settings panels. `src/ui/router.ts`: hash router (`matchRoute`: `#/vulnerabilities`,
  `#/vulnerabilities/<id>` (old `#/findings…` aliases), `#/scenarios`, `#/scenarios/<id>`, `#/recommendations`,
  `#/recommendations/<id>` (`?from=<findingId>`: back/Done/Delete return to that finding), `#/report`,
  `#/cvss`, `#/audit`, `#/library`, `#/settings/<section>`).
- Pure logic lives in plain `.ts` modules with colocated `*.test.ts` files; UI in `.tsx`.
