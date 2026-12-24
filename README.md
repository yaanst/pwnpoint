# PwnPoint

Turn a pentest vulnerability (CVSS 3.1 score + screenshot evidence) into a client-ready slide, and
chain vulnerabilities into full compromise scenarios shown as a flow.

> **Status:** v0.10. Audits and vulnerabilities (editor, list, filters, optional categories such as
> `VLN.NET.01`), CVSS 3.1 base and environmental scoring, evidence screenshots with redaction, a
> live preview of the real report slides, export to PowerPoint, PNG and Markdown, attack
> scenarios (straight or branching) rated on exploitability and impact, recommendations with an
> action plan, a reusable vulnerability library, a full report (cover, executive summary,
> scenarios, vulnerabilities, action plan, appendices) and a retest report, import from Excel,
> Nessus and Burp Suite, encrypted audit files that two auditors can merge, light and dark mode.

## Finding your way

The sidebar has two parts:

- **The audit**, in the order it usually goes: **Audit details**, **Vulnerabilities**,
  **Scenarios**, **Recommendations**, **Report**. Each stop shows how much it holds and whether
  something is left to do (amber). Nothing is locked: go in any order.
- **PwnPoint itself**, the same for every audit: **Library**, **CVSS calculator** and
  **Settings**. **Lock** asks for the passphrase again.

**Go to…** (Ctrl+K, or Cmd+K) opens any vulnerability, scenario or recommendation of the audit by
its reference, its title or an affected asset, from any page.

What changes with the client is in Audit details. What stays the same is in Settings.

## Audits

Everything belongs to an **audit** (one per engagement). The current audit shows at the top of
the sidebar; its menu switches audits, saves the audit file, renames or deletes the audit, creates
a new one or opens an audit file. Switching audit while editing a vulnerability,
scenario or recommendation goes to that page's list in the other audit.

### Import from Excel

An audit can start from an Excel workbook (`.xlsx`) that already maps vulnerabilities, attack
scenarios and recommendations: **Start from an Excel file…** on a new installation, or **Import
from Excel…** in the audit menu (into a new audit, or into the current one while it is empty).

1. **Sheets:** PwnPoint guesses what each sheet holds (vulnerabilities, scenarios, recommendations, a
   mapping sheet that links them, the audit details) and you correct it. By
   default the file's references (`VLN.05a`, `REC01`, `SCN.01`) and categories are kept;
   unticked, PwnPoint numbers everything itself and imports no categories.
2. **Columns:** each column's field is suggested from its header (English or French) and can be
   changed: CVSS metric columns or a vector, ratings as numbers or words, and so on. A
   vulnerabilities sheet without a title column uses its Description column as the title.
3. **Review:** what will be created, and what to check (a severity different from the CVSS
   vector, Excel errors such as `#N/A`, unknown references).

Vulnerabilities are imported as **Draft**. The file does not say in which order an attacker chains the
vulnerabilities of a scenario, so imported scenarios are marked **order to check** until you put their
steps in attack order and confirm. The workbook is read in the browser; formulas are never run
(PwnPoint uses the values Excel saved), and only `.xlsx` files are read (no CSV yet).

### Import from Nessus or Burp Suite

**From a scanner…** (Vulnerabilities page) reads a Nessus file (`.nessus`) or the issues Burp Suite
exports as XML, and adds the ones you tick to the current audit:

- **One vulnerability per kind of problem**, with every host and port, or web address, where it was
  found. Issues of severity Info are hidden at first, and those already in the audit (even if you
  changed their title since) are not ticked.
- **Everything is a draft.** The CVSS 3 vector is used when the file has one (Burp has none: those
  are not rated). References are kept as text.
- **What the scanner printed** and the severity it gave go to the private notes, cut to about 4,000
  characters.
- **Each solution** becomes a recommendation, one per different text, linked to what it fixes. Untick
  the box to do without.

## Vulnerabilities

- **List:** click the **Ref**, **Severity**, **CVSS** or **Status** column header to sort; click
  again to reverse. The first click puts what matters first: references in order, most severe
  and highest CVSS first, drafts first.
- **Editor:** the title, category, status and CVSS are always shown. Affected assets,
  description, impact, steps to reproduce, references and the evidence caption are optional: each
  sits behind a small switch, off by default. A field with content opens switched on; switching
  it off asks first, then empties it, so a field that is off is never on the slide.
- **Several at once:** tick vulnerabilities in the list to validate them, put them back to
  draft, record the same retest result or delete them. Those without a title or a score are not validated, and are named.
- **Formatting:** `**bold**`, `` `code` ``, and lines starting with `- ` for bullets. For a request, a
  script or a tool's output, put ` ``` ` on the line before and on the line after: slides, PowerPoint
  and Markdown then show it in the monospaced font exactly as typed, with its indents and empty lines,
  over several slides if needed. Lines too wide for the slide are wrapped.
- **Review:** ← and → at the top of the editor go through the vulnerabilities in report order.
- **Retest:** record the result (fixed, partially fixed, not fixed, not retested), its date and
  what was checked. The report shows it next to the original severity, which does not change. Tick
  **Taken at the retest** under the screenshots of the retest. See [Retest report](#retest-report).
- **Private notes** stay in PwnPoint and in audit files: they are never on slides or in exports.
  Remember them before sending an audit file to a client.

## Vulnerability numbers and categories

Vulnerabilities are numbered `VLN.01`, `VLN.02`… per audit. A vulnerability can also have a **category**,
which adds its code to the reference: `VLN.NET.01`, `VLN.PHY.01`. Each category is numbered on
its own, and vulnerabilities without a category keep `VLN.NN`. Categories can be mixed in one audit.

- Built-in codes: `PHY` physical, `NET` network (LAN, WAN, Wi-Fi), `WEB` web applications and
  websites, `APP` applications, `AD` Active Directory, `SYS` systems and services, `WIN` Windows,
  `LIN` Linux. **Categories…** (Vulnerabilities page) adds an audit's own codes (2 to 6 capital letters
  or digits) and removes unused ones.
- Pick the category from the **▾** next to **+ New vulnerability**, or change it in the editor.
  Changing it gives the
  vulnerability the next number in the new category; switching back before leaving the editor gives
  its old number back.
- Numbers are never reused, even after a delete or a change of category, so references in
  reports already sent stay valid.

## Library

The **library** keeps write-ups you reuse from one audit to the next. It belongs to no audit.

- **An entry** holds a title, category, language, description, impact, steps, references, CVSS 3.1
  base score and a recommendation. It never holds assets, screenshots, captions, private notes,
  retest results, environmental metrics, severity overrides or imported references.
- **Save to library…**, in a vulnerability's editor, shows its text for review first and points out what may
  identify the client: the audit's assets, name, client and product, IP addresses, e-mail
  addresses, internal host names. The check can miss some, so read the text too.
- **From the library…**, on the Vulnerabilities page, creates one draft per entry picked, and its recommendation
  if you want it. A recommendation with the same title in the audit is linked instead of duplicated.
- **Add starter entries**, on an empty library, adds 12 common write-ups in English.
- **Export…** and **Import…** share the library as a JSON file (not encrypted). When an entry is
  already there, the most recently changed version is kept.

## Recommendations

**Recommendations** (Recommendations page) are remediation actions, separate from vulnerabilities:

- **References:** `REC.01`, or `REC.ACC.01` with a category. Recommendations have their own
  categories, each numbered on its own: `ACC` access control, `ARC` architecture, `HAR`
  hardening, `MON` monitoring and detection, `ORG` organizational, `PAT` patch management, `PHY`
  physical. **Categories…** adds an audit's own codes. Numbers are never reused.
- **Links to vulnerabilities:** one recommendation can address several vulnerabilities, and a vulnerability can
  have several recommendations. Link them from the recommendation's checklist or from the
  vulnerability editor (**Linked recommendations**, **+ New recommendation for this vulnerability**). A
  recommendation opened from a vulnerability has **Done, back to VLN.NN** to return to it. Deleting a vulnerability removes it from its recommendations.
- **Action plan:** rate complexity, workload, cost and priority from 1 to 3. Effort is
  complexity + workload + cost:

  | Effort    | Priority 3    | Priority 1–2   |
  | --------- | ------------- | -------------- |
  | Below 6   | Quick win     | Side action    |
  | 6 or more | Heavy project | Can be delayed |

Vulnerabilities have no free-text recommendation: their slide shows a table of the linked
recommendations (reference, category, title, description), highest priority first. Rows that do
not fit continue on the next slide. Text typed in the old **Recommendation** box (before 0.5) is
no longer shown or saved.

## Audit details

The **Audit details** page is where an audit opens. It shows the security level, what is left to
do before the report (each point links to where it is fixed), and what the first slides need:

- **Engagement:** client, product or system, first and last day, lead
  auditor, auditors, assessment type, scope, infrastructure type and comments.
- **Conclusion:** strengths, areas of improvement, and the **security level**. The
  level is set by the worst rated attack scenario (unrated ones are listed and not counted):

  | Worst scenario | Security level            |
  | -------------- | ------------------------- |
  | None rated yet | Not rated, or your choice |
  | Minor          | Satisfactory              |
  | Moderate       | Pass                      |
  | Major          | Improvements required     |
  | Severe         | Unsatisfactory            |

  You can also choose the level yourself, for an audit without attack scenarios or when they do not
  tell the whole story. Once a scenario is rated, your choice counts only when you say why. The
  summary slide prints that explanation and the level of the scenarios alone. PwnPoint asks you to
  fix a level that looks too good: Satisfactory with a Critical or High vulnerability in the report,
  or Pass with a Critical one.
  You complete the level in in one sentence: "Customer portal's security level is Improvements required,
  as …".

- **Report options**, for this audit only: report language (English or French), version, footer
  text, and whether to repeat the agenda before each section and to add the appendix.
- **Retest**, once there is one: the conclusion shown first in the retest report.

The top of the page also says whether the latest work is in an audit file.

## Report

The **Report** page shows every slide as it will be exported, one large and the others as
thumbnails (arrow keys move along), what to check before exporting, and the exports: **Export
report (.pptx)**, and the whole report as Markdown. Points marked **Fix first** would mislead the
client, e.g. a scenario that cites a draft vulnerability, which has no slide of its own. They
never block the export.

1. **Cover:** client, product, dates, version.
2. **An agenda before each section,** with the page numbers worked out.
3. **Introduction:** the assessment details.
4. **Executive summary:** the security status sentence, strengths, areas of improvement and the
   status scale with the current level ticked.
5. **Attack scenarios:**
   - the exploitability × impact matrix, with each scenario in its cell;
   - the scenario list, worst first;
   - each scenario: rating with rationales, description, attack path from the starting position to
     the goal, and the fixes that break the chain.
6. **Vulnerabilities:** a table of all **validated** vulnerabilities with the count per severity, then
   each one: CVSS vector letters, score, severity, retest result, texts, up to 4 screenshots and
   the linked recommendations.
7. **Recommendations:** the action plan table by priority and the four quadrants.
8. **Appendix:** the status, severity, CVSS, scenario and recommendation scales.
9. **Closing slide,** when the theme has a cover logo.

Long content continues on numbered slides, such as “(2/3)”.

Sections with nothing to show are left out. For a PDF, save the PowerPoint file as PDF.

### Retest report

Once a validated vulnerability has a retest result, the Report page also has a **Retest report**, a
deck of its own with only what changed:

1. **Results:** the count per result, the security level before and after, your conclusion, and every
   vulnerability with its result, what is still open first.
2. **Attack scenarios after the retest:** _no longer possible_ (every path goes through a fixed
   vulnerability), _possible by another path_, or _still possible_. A partial fix counts as open.
3. **Vulnerabilities** that are not fixed, or with something to say: what was checked, and the
   screenshots of the retest. A fixed one without a note is in the table only.
4. **Remaining actions:** the action plan without what is done.

The level after the retest comes from the scenarios that are still possible: Satisfactory when none
is. You can choose it yourself, with an explanation that is printed, and you have to when you chose
the level of the audit yourself. PwnPoint asks you to fix a level that looks too good for the
vulnerabilities still open.

### Look

The look comes from **Settings → Report template**: fonts, colours, severity colours, default
language and footer, logo, cover background and cover logo. Export the template to reuse it, and
keep a branded template as a local file.

## CVSS 3.1

Each vulnerability is scored with the CVSS 3.1 base metrics, or a vector string pasted at the top of
the CVSS box. A new vulnerability is **Not rated** until you apply a vector or choose a metric, and
cannot be validated before that (a justified severity override also counts). A score of 0.0 is
**Info**. **Clear score** puts a vulnerability back to Not rated. Vulnerabilities saved by earlier versions
count as rated when they score above 0.0.

The optional **environmental metrics** describe the client's own context: how much
confidentiality, integrity and availability matter for the asset, and base metrics that differ in
their environment (e.g. a service only reachable internally). By default the base score is
used; once any environmental metric is set, the environmental score replaces it for the
severity, the sort order, the slide (labelled "CVSS 3.1 environmental") and Markdown, with the
full vector.
Temporal metrics are not supported.

## Evidence screenshots

Paste a screenshot (Ctrl/Cmd+V) anywhere on a vulnerability, drop image files, or pick them. Every
image is re-encoded through a canvas, which removes EXIF/GPS data, comments and every other
piece of metadata, and only the image data chunks are kept in the stored PNG. Images wider than
2560 px are downscaled. SVG files are refused. Images are stored encrypted like everything else.

Each screenshot has its own caption, and **Caption for all the evidence** adds one caption for
the set. Both are shown under the images on the vulnerability slide and the report deck's
vulnerability slides, and in Markdown.

To hide secrets or point at what matters, open **Redact / crop** on a screenshot: draw black
boxes, pixelated areas or **red frames** that highlight key information (with the mouse or by
entering coordinates) and crop. **Apply** shows the flattened result; the
original is only replaced when you confirm, and the hidden pixels are gone for good. Pixelation
has a **Square size**: Large (default, the safest), Medium or Small, relative to the area. Prefer
black boxes for passwords, tokens and keys: pixelated text can sometimes be reconstructed, more
easily with smaller squares.

## Slides

Each vulnerability and scenario shows its own slides from the report next to the editor, live, with
their page number there (a draft is marked as not in the report). Previews, exports and the
report are the same slides. Text is never shrunk under the theme's minimum: long text continues on the
next slides, and the preview says what is still too long.

**Settings → Report template** sets the language of the slide labels (English or French), system
fonts, colours (with a contrast check), severity badge colours, the footer, the smallest font
size and an optional logo. Templates can be exported and imported as JSON files.

### Export

- **One vulnerability or scenario** (under its preview): download a `.pptx`, download or copy the
  slides as PNG (1920 × 1080), or copy it as Markdown.
- **The whole audit:** see [Report](#report).

PowerPoint files are written by PwnPoint itself (no third-party library): every title, text
box, badge and line is a native, editable shape, and images carry their caption as alternative
text. Slides show the first four screenshots; Markdown lists every caption. Exports
warn when text does not fit on a slide.

## Attack scenarios

**Scenarios** chain vulnerabilities into the path an attacker follows, shown as a flow on one slide.
A scenario (`SCN.01`, numbered per audit) has a title, a starting position, a goal, a
description, a rating and ordered steps. A step is a vulnerability (pick it by typing
its reference or title) or a free technique with an optional MITRE ATT&CK id. A step can have
its **own title**, to say what the attacker does there; the vulnerability's reference stays, and
its own title is unchanged everywhere else. Each step says
what the attacker gains, can carry a note, and can be marked as a **chain breaker**: fixing it
stops the attack. Chain breakers are listed under **Break the chain**, with the step's note or,
if empty, the vulnerability's linked recommendations.

Reorder steps by dragging their handle, with the ↑/↓ buttons, or with Alt+↑/↓. A vulnerability's
editor shows the scenarios that use it; if a vulnerability is deleted, its steps stay as a visible
"missing vulnerability" placeholder.

The flow is laid out as a snake (left to right, then right to left). When it does not fit, the
step text is reduced down to the theme's minimum font size, then the flow continues on further
slides with "continued" markers. Branches that do not fit are listed as numbered steps, each
saying where it leads.

### Scenario rating

A scenario is rated on two 5-level scales, each with an optional rationale:

- **Exploitability:** 1 Rare, 2 Unlikely, 3 Possible, 4 Likely, 5 Very likely.
- **Impact:** 1 Negligible, 2 Low, 3 Medium, 4 Significant, 5 Very significant.

The **severity** (Minor, Moderate, Major, Severe) is read from the exploitability × impact
matrix:

| Exploitability ↓ / Impact → | Negligible | Low      | Medium   | Significant | Very significant |
| --------------------------- | ---------- | -------- | -------- | ----------- | ---------------- |
| Very likely                 | Moderate   | Major    | Major    | Severe      | Severe           |
| Likely                      | Moderate   | Moderate | Major    | Severe      | Severe           |
| Possible                    | Minor      | Moderate | Moderate | Major       | Severe           |
| Unlikely                    | Minor      | Minor    | Moderate | Moderate    | Major            |
| Rare                        | Minor      | Minor    | Moderate | Moderate    | Major            |

PwnPoint **suggests** a rating from the scenario's vulnerabilities, which you apply or ignore:

- Each vulnerability's exploitability comes from its CVSS exploitability sub-score, and its impact
  from its CVSS impact sub-score, each cut into 5 bands. Modified (environmental) metrics are
  used when they are set.
- Along a path, the hardest step limits exploitability (minimum). With alternative paths, the
  easiest path counts.
- Impact is the highest impact among the vulnerabilities.

Scenarios rated before 0.4 on 4 levels are converted once: Critical → 5, High → 4, Medium → 3,
Low → 2. Their likelihood becomes the exploitability.

### Branching scenarios

A step can lead to several later steps (**Leads to**, in a step once there are three): use it to show
alternative routes to the same goal, e.g. phishing or an exposed RDP server, both ending in
domain admin. By default each step leads to the next one, and a step that leads nowhere
reaches the goal. Links only go forward, so there are no loops. A branching scenario is drawn
left to right on one slide; PwnPoint warns when a step marked as a chain breaker can be
bypassed by another route.

## Audit files and backups

Browser storage is not a backup. Save your work to `.pwnp` files:

- **Save audit file…** (audit menu at the top) saves the current audit: vulnerabilities, screenshots,
  scenarios and recommendations. **Back up everything…** (Settings) saves every audit, the
  library and the report template. The library is never in a single audit's file.
- Files are **encrypted by default** with a passphrase you choose (AES-GCM 256, key derived
  with PBKDF2-SHA256, 600,000 iterations). Unticking the box saves a plain file, with a warning.
- Chrome and Edge open the native save dialog; Firefox downloads the file.
- **Open audit file…** (audit menu) or **Restore from a file…** (Settings) imports a file. You
  see what it contains first. If an audit already exists, merge the two versions, keep both (the
  file is imported as a copy) or replace it with the file's version.
- Files saved by this version (format 10) need this version of PwnPoint or later; files saved
  by older versions still open.
- Import is strict: the file is a plain ZIP (`pwnpoint.json`, `data.json`, `images/*.png`, or
  an encrypted `payload.bin`), every record is validated field by field, nothing in it is ever
  run, and every screenshot is re-encoded through a canvas.

### Working with another auditor

Give a colleague the audit file, work each on your side, then open their file and choose **Merge the
two versions**. You see every change before anything is written:

- What only one of you has is kept. What one of you deleted goes away, unless the other changed it
  since.
- When both versions of a vulnerability, scenario or recommendation differ, the most recent one is
  chosen, and you can pick the other. Versions are not mixed: one of them is lost.
- Two items with the same reference: the one from the file gets the next number.
- Each screenshot keeps its latest redaction and its latest caption, whichever side made them. When
  both of you redacted the same one, only the latest is kept and PwnPoint asks you to check it.
  Redactions made before v0.10 have no date: check those screenshots after a merge.
- Audit details: empty fields are filled, and what differs stays as it is here. Lists (auditors,
  strengths, areas of improvement) are joined, and you see the lines added: a line that one of you
  reworded or deleted comes back, so check them after the merge.

To share the result, save the audit file again. A file from another audit can be added to the current
one in the same way.

## Privacy model

PwnPoint is built for confidential client data:

- It is a **single HTML file** that runs entirely in your browser, opened from disk.
- It makes **no network requests**. A strict Content Security Policy blocks them, and CI
  checks it.
- Your data stays on your device: in browser storage and in audit files you save yourself.
- **Encrypted at rest by default.** On first run PwnPoint asks for a passphrase and encrypts
  everything it stores with AES-GCM 256 (key derived with PBKDF2-SHA256, 600,000 iterations).
  You enter the passphrase each time you open PwnPoint. There is no recovery if you forget it.
- You can turn encryption off in Settings after acknowledging the risk: browsers share storage
  between all local HTML files, so any other file you open from disk could read clear data.

Supported browsers: Chrome, Edge and Firefox (desktop).

## Accessibility and appearance

PwnPoint works with the keyboard alone and with screen readers, and every page is checked in CI
against the WCAG 2.1 A and AA rules of axe-core, in light and dark mode. The app follows the
system's light or dark mode; Settings → Appearance can force one. Slides always keep the report
template's colours.

## Running it

1. Download `pwnpoint.html` from the [latest release](https://github.com/yaanst/pwnpoint/releases/latest),
   or build it yourself (below).
2. Open the file in Chrome, Edge or Firefox (double-click it, or drag it into the browser).

That's it: no server, no install. The file contains all of the app's code and styles.

### Updating

The version is at the bottom of the sidebar. Before you update, save a backup (**Settings → Back up
everything…**).

- **Firefox** keeps your data with the exact file you opened: same folder, same name. Replace the old
  file with the new one, **keeping the old one's name** (for example `pwnpoint-v0.9.0.html`). Firefox
  names a second download `pwnpoint(1).html`: opened under that name, or from another folder, PwnPoint
  starts empty. Your audits are not lost: open the old file again, or restore the backup.
- **Chrome and Edge** share the data between all local files: open the new file from anywhere.

### Verify a download

Each release includes a `SHA256SUMS` file and a signed build provenance attestation that
ties the file to the workflow run that built it:

```bash
sha256sum -c SHA256SUMS
gh attestation verify pwnpoint.html --repo yaanst/pwnpoint
```

## Development

Requires Node.js 22 or later.

```bash
npm ci            # install pinned dependencies
npm run dev       # start the dev server
npm run lint      # ESLint + Prettier
npm run typecheck # strict TypeScript
npm test          # unit tests
npm run build     # build the single file dist/index.html
npm run check:urls # fail on unexpected http(s) URLs in dist/
npm run test:e2e  # Playwright on the built file (file://), Chromium + Firefox
```

Run `npx playwright install chromium firefox` once before the end-to-end tests.

See [CLAUDE.md](CLAUDE.md) for conventions, the local-only rules and the workflow.
