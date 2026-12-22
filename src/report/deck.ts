import type { Finding, Project } from '../findings/model';
import type { Recommendation } from '../recommendations/model';
import { CRITERIA, QUADRANTS, SCALE3 } from '../recommendations/model';
import type { Scenario } from '../scenarios/model';
import { RATINGS, scenarioSeverity, SEVERITY_COLOURS } from '../scenarios/rating';
import {
  fitImage,
  LINE_HEIGHT,
  type EvidenceRef,
  ptToIn,
  type Slide,
  SLIDE_H,
  SLIDE_W,
  type SlideElement,
  type SlideSource,
  textBox,
} from '../slides/layout';
import { cellParagraphs } from '../slides/table';
import { LABELS, type SlideTheme, themeForAudit } from '../slides/theme';
import type { Measure } from '../slides/wrap';
import {
  type Cell,
  CONTENT_BOTTOM,
  CONTENT_TOP,
  CONTENT_W,
  type Ctx,
  fitTable,
  footer,
  header,
  headRow,
  makeCtx,
  MARGIN,
  newSlide,
  para,
  table,
  titleBox,
  titleRow,
} from './draw';
import { findingSlides, findingsOverview, NO_TEXT_WARNING, UNRATED_WARNING } from './findingSlides';
import { type Section, SECTIONS } from './labels';
import { scenarioSlides } from './scenarioSlides';
import { actionPlan, reportFindings, scenarioSummary, type SlideBody } from './sections';
import {
  EMPTY_MISSION,
  formatDateRange,
  type MissionDetails,
  SECURITY_LEVELS,
  type SecurityLevel,
  securityStatus,
} from './mission';

/**
 * The report deck, the only source of slides: cover, an agenda before each section, the
 * sections' slides, appendices and a closing slide. Every preview and export shows slides of
 * this deck (`slidesOf`). Pure: template + data + Measure → slides.
 */

export interface ReportInput {
  project: Project;
  scenarios: Scenario[];
  /** Every finding of the project (validated ones are reported; others resolve scenario steps). */
  findings?: Finding[];
  recommendations?: Recommendation[];
  /** Evidence of each finding, in order. */
  evidence?: Map<string, EvidenceRef[]>;
  /** A draft to show as if it were validated (the vulnerability being edited). */
  draftId?: string;
}

export interface ReportDeck {
  slides: Slide[];
  /** Where each section starts (1-based slide number), for sections that have slides. */
  sections: { section: Section; page: number }[];
  /** The template with this audit's language and footer: what the slides were drawn with. */
  theme: SlideTheme;
}

/** The slides about one vulnerability or scenario, with their number in the report. */
export function slidesOf(
  deck: Pick<ReportDeck, 'slides'>,
  kind: SlideSource['kind'],
  id?: string,
): { slide: Slide; page: number }[] {
  return deck.slides.flatMap((slide, i) =>
    slide.source?.kind === kind && (id === undefined || slide.source.id === id)
      ? [{ slide, page: i + 1 }]
      : [],
  );
}

/** The security level's colours: the severity colours of the matching scenario severity. */
const LEVEL_SEVERITY = {
  Satisfactory: 'Low',
  Pass: 'Medium',
  'Improvements required': 'High',
  Unsatisfactory: 'Critical',
} as const;

const names = (m: MissionDetails) => [m.client, m.product].map((t) => t.trim()).filter(Boolean);

/** The product assessed, or "The assessed scope" while it is not filled in. */
const productName = (ctx: Ctx, m: MissionDetails) => m.product.trim() || ctx.L.assessedScope;

/** Slides of one record: header, title (numbered when there are several), section, source. */
function contentSlides(
  ctx: Ctx,
  m: MissionDetails,
  section: Section,
  source: SlideSource,
  bodies: SlideBody[],
): Slide[] {
  const running = [ctx.L.title, names(m).join(' ')].filter(Boolean).join(' – ');
  return bodies.map((b, i) => {
    const title = bodies.length > 1 ? `${b.title} (${i + 1}/${bodies.length})` : b.title;
    return {
      ...newSlide(
        [...header(ctx, ctx.L.sections[section], title, running), ...b.elements],
        ctx.background,
      ),
      title,
      section,
      source,
      warnings: [...b.warnings],
    };
  });
}

function coverBackground(ctx: Ctx): { elements: SlideElement[]; background: string } {
  const cover = ctx.style.cover;
  if (!cover) return { elements: [], background: ctx.style.dark };
  // Fill the slide, cropping the image's overflow by centring it (PowerPoint keeps it whole).
  const scale = Math.max(SLIDE_W / cover.width, SLIDE_H / cover.height);
  const w = cover.width * scale;
  const h = cover.height * scale;
  return {
    background: ctx.style.dark,
    elements: [
      { kind: 'image', source: 'cover', alt: '', x: (SLIDE_W - w) / 2, y: (SLIDE_H - h) / 2, w, h },
    ],
  };
}

function coverSlide(ctx: Ctx, m: MissionDetails): Slide {
  const { elements, background } = coverBackground(ctx);
  const c = ctx.style.onPrimary;
  const who = names(m).join(' - ');
  const meta = [
    formatDateRange(m.from, m.to, ctx.theme.language),
    m.version.trim() ? `v${m.version.trim()}` : '',
    ctx.theme.footerText,
  ]
    .filter(Boolean)
    .join(' | ');
  const box = (text: string, role: string, y: number, size: number, bold = false) =>
    textBox(
      [para(text, bold)],
      {
        role,
        x: MARGIN,
        y,
        w: SLIDE_W * 0.55,
        h: ptToIn(ctx.pt(size)) * LINE_HEIGHT * 2,
        sizePt: ctx.pt(size),
        color: c,
        ...ctx.heading,
      },
      ctx.measure,
    );
  elements.push(
    box(ctx.L.title, 'cover-title', 1.6, 32),
    box(who, 'cover-subtitle', 2.4, 16),
    box(meta, 'cover-meta', 2.95, 10),
  );
  const logo = ctx.style.coverLogo;
  if (logo) {
    const fit = fitImage(logo.width, logo.height, { x: MARGIN, y: 6.3, w: 2.6, h: 0.6 });
    elements.push({ kind: 'image', source: 'coverLogo', alt: 'Logo', ...fit, x: MARGIN });
  }
  return {
    ...newSlide(elements, background),
    title: ctx.L.title,
    source: { kind: 'cover' },
    warnings: who ? [] : [NO_CLIENT_WARNING],
  };
}

/** The closing slide, or nothing when there is no logo to show on it. */
function closingSlide(ctx: Ctx): Slide[] {
  const logo = ctx.style.coverLogo;
  if (!logo) return [];
  const { elements, background } = coverBackground(ctx);
  const box = { x: SLIDE_W / 2 - 2, y: SLIDE_H / 2 - 1.2, w: 4, h: 2.4 };
  const fit = fitImage(logo.width, logo.height, box);
  elements.push({ kind: 'image', source: 'coverLogo', alt: 'Logo', ...fit });
  return [{ ...newSlide(elements, background), title: ctx.L.closing, source: { kind: 'closing' } }];
}

/** `current` is highlighted; without it the agenda is the report's only one. */
function agendaSlide(
  ctx: Ctx,
  entries: ReportDeck['sections'],
  current: Section | undefined,
): Slide {
  const { style } = ctx;
  const size = ctx.pt(14);
  const elements: SlideElement[] = [titleBox(ctx, ctx.L.agenda.toUpperCase())];
  entries.forEach((e, i) => {
    const y = 1.3 + i * 0.55;
    const h = ptToIn(size) * LINE_HEIGHT;
    const on = e.section === current;
    elements.push(
      textBox(
        [para(`${i + 1}`, true)],
        {
          role: 'agenda-number',
          x: MARGIN + 0.1,
          y,
          w: 0.5,
          h,
          sizePt: size,
          color: style.accent,
          ...ctx.body,
        },
        ctx.measure,
      ),
      textBox(
        [para(ctx.L.sections[e.section], on)],
        {
          role: on ? 'agenda-current' : 'agenda-item',
          x: MARGIN + 1,
          y,
          w: 8,
          h,
          sizePt: size,
          color: style.primary,
          ...ctx.body,
        },
        ctx.measure,
      ),
      textBox(
        [para(`${ctx.L.page} ${e.page}`)],
        {
          role: 'agenda-page',
          x: SLIDE_W - MARGIN - 1.5,
          y: y + 0.03,
          w: 1.5,
          h,
          sizePt: ctx.pt(10),
          color: style.primary,
          align: 'right',
          ...ctx.body,
        },
        ctx.measure,
      ),
    );
  });
  return {
    ...newSlide(elements, ctx.background),
    title: current ? `${ctx.L.agenda} – ${ctx.L.sections[current]}` : ctx.L.agenda,
    source: { kind: 'agenda' },
    ...(current ? { section: current } : {}),
  };
}

function modalitiesSlides(ctx: Ctx, m: MissionDetails): SlideBody[] {
  const L = ctx.L.modalities;
  const s = ctx.style;
  const label = (text: string): Cell => ({ text, fill: s.primary, color: s.onPrimary, bold: true });
  const day = (d: string) => formatDateRange(d, d, ctx.theme.language);
  const rows: Cell[][] = [];
  if (day(m.from) || day(m.to)) {
    rows.push([
      label(L.date),
      { text: L.from, fill: s.primary, color: s.onPrimary },
      { text: day(m.from) || '—' },
      { text: L.to, fill: s.primary, color: s.onPrimary },
      { text: day(m.to) || '—' },
    ]);
  }
  // What is not filled in is left out: the client should not read empty rows.
  const add = (name: string, text: Cell['text']) => {
    if (text.length) rows.push([label(name), { text, colSpan: 4 }]);
  };
  add(L.leadAuditor, m.leadAuditor.trim());
  add(L.auditors, m.auditors.join(', '));
  add(L.client, m.client.trim());
  add(L.auditType, m.auditType.trim());
  add(L.scope, m.scope.trim());
  add(L.version, m.version.trim());
  add(L.infraType, m.infraType.trim());
  if (m.comments.trim()) add(L.comments, cellParagraphs(m.comments));
  if (!rows.length) add(L.client, '—');
  const bodies: SlideBody[] = [];
  let rest = rows;
  while (rest.length) {
    const widths = [2.6, 2.43, 2.43, 2.43, 2.44];
    const t = fitTable(ctx, MARGIN, CONTENT_TOP + 0.1, widths, [], rest, {
      minRowH: 0.38,
      split: true,
    });
    bodies.push({ title: L.title, elements: t.table?.elements ?? [], warnings: [] });
    rest = t.rest;
  }
  return bodies;
}

function summarySlide(ctx: Ctx, m: MissionDetails, scenarios: Scenario[]): SlideBody {
  const { style } = ctx;
  const L = ctx.L.summary;
  const level = securityStatus(scenarios).level;
  const levelName = level ? ctx.L.levels[level].name : LABELS[ctx.theme.language].scenario.notRated;
  const warnings: string[] = [];
  if (!level) warnings.push(NO_LEVEL_WARNING);
  const body = ctx.pt(12);
  const elements: SlideElement[] = [];

  // The security status sentence, on a band across the slide.
  const product = productName(ctx, m);
  const reason = m.securityLevelReason.trim().replace(/\.$/, '');
  const sentence = [
    { text: L.statusOf(product) },
    { text: levelName, bold: true },
    { text: reason ? `${L.because}${reason}.` : '.' },
  ];
  const line = ptToIn(body) * LINE_HEIGHT;
  const status = textBox(
    [{ runs: sentence }],
    {
      role: 'status-sentence',
      x: MARGIN,
      y: 1.05,
      w: CONTENT_W,
      h: line * 3,
      sizePt: body,
      color: style.onPrimary,
      align: 'center',
      valign: 'middle',
      ...ctx.body,
    },
    ctx.measure,
  );
  if (status.hiddenLines) {
    warnings.push('The reason for the security level is too long for the slide. Shorten it.');
  }
  status.h = Math.max(0.55, status.lines.length * line + 0.12);
  elements.push(
    { kind: 'rect', x: 0, y: 1.05, w: SLIDE_W, h: status.h, fill: style.primary },
    status,
  );

  // Strengths and areas of improvement.
  const listBox = (
    title: string,
    items: string[],
    mark: string,
    y: number,
    h: number,
    role: string,
  ) => {
    const w = 7.6;
    elements.push({
      kind: 'rect',
      x: MARGIN,
      y,
      w,
      h,
      fill: ctx.background,
      stroke: style.primary,
      strokePt: 1,
      radius: 0.15,
    });
    elements.push(
      textBox(
        [para(title, true)],
        {
          role: `${role}-title`,
          x: MARGIN + 0.2,
          y: y + 0.12,
          w: w - 0.4,
          h: ptToIn(ctx.pt(13)) * LINE_HEIGHT,
          sizePt: ctx.pt(13),
          color: style.primary,
          ...ctx.body,
        },
        ctx.measure,
      ),
    );
    const list = textBox(
      items.length ? items.map((t) => ({ runs: [{ text: `${mark}  ${t}` }] })) : [para(L.none)],
      {
        role,
        x: MARGIN + 0.3,
        y: y + 0.5,
        w: w - 0.55,
        h: h - 0.6,
        sizePt: body,
        color: ctx.theme.colors.text,
        ...ctx.body,
      },
      ctx.measure,
    );
    elements.push(list);
    if (list.hiddenLines) warnings.push(`“${title}” does not fit. Shorten the list.`);
  };
  listBox(L.strengths, m.strengths, '✓', 1.85, 2.2, 'strengths');
  listBox(L.weaknesses, m.weaknesses, '▢', 4.2, 2.3, 'weaknesses');

  // Security status scale, with the current level ticked.
  const x = 8.5;
  const w = SLIDE_W - MARGIN - x;
  elements.push(
    { kind: 'rect', x, y: 1.85, w, h: 0.6, fill: style.primary, radius: 0.08 },
    textBox(
      [para(L.status, true)],
      {
        role: 'status-title',
        x,
        y: 1.85,
        w,
        h: 0.6,
        sizePt: ctx.pt(16),
        color: style.onPrimary,
        align: 'center',
        valign: 'middle',
        ...ctx.body,
      },
      ctx.measure,
    ),
    {
      kind: 'rect',
      x,
      y: 2.55,
      w,
      h: 3.95,
      fill: ctx.background,
      stroke: style.primary,
      strokePt: 1,
      radius: 0.08,
    },
  );
  SECURITY_LEVELS.forEach((l: SecurityLevel, i) => {
    const y = 2.68 + i * 0.95;
    const colours = ctx.theme.severity[LEVEL_SEVERITY[l]];
    elements.push(
      { kind: 'rect', x: x + 0.15, y: y + 0.05, w: 0.12, h: 0.75, fill: colours.bg },
      textBox(
        [para(ctx.L.levels[l].name, true)],
        {
          role: 'level-name',
          x: x + 0.4,
          y,
          w: w - 1.1,
          h: ptToIn(ctx.pt(13)) * LINE_HEIGHT,
          sizePt: ctx.pt(13),
          color: style.primary,
          ...ctx.body,
        },
        ctx.measure,
      ),
      textBox(
        [para(ctx.L.levels[l].rule)],
        {
          role: 'level-rule',
          x: x + 0.4,
          y: y + 0.3,
          w: w - 1.1,
          h: ptToIn(ctx.pt(10)) * LINE_HEIGHT * 2,
          sizePt: ctx.pt(10),
          color: ctx.theme.colors.muted,
          ...ctx.body,
        },
        ctx.measure,
      ),
      {
        kind: 'rect',
        x: x + w - 0.55,
        y: y + 0.15,
        w: 0.32,
        h: 0.32,
        fill: ctx.background,
        stroke: style.primary,
        strokePt: 1,
      },
    );
    if (l === level) {
      elements.push(
        textBox(
          [para('X', true)],
          {
            role: 'level-tick',
            x: x + w - 0.55,
            y: y + 0.15,
            w: 0.32,
            h: 0.32,
            sizePt: ctx.pt(14),
            color: style.primary,
            align: 'center',
            valign: 'middle',
            ...ctx.body,
          },
          ctx.measure,
        ),
      );
    }
  });
  elements.push(
    textBox(
      [para(m.appendix === false ? L.footnoteAlone : L.footnote)],
      {
        role: 'footnote',
        x,
        y: 6.56,
        w,
        h: ptToIn(ctx.pt(8)) * LINE_HEIGHT * 2,
        sizePt: ctx.pt(8),
        color: ctx.theme.colors.muted,
        ...ctx.body,
      },
      ctx.measure,
    ),
  );
  return { title: `${L.title} – ${product}`, elements, warnings };
}

// --- Appendix ---------------------------------------------------------------------------

function statusScaleSlide(ctx: Ctx): SlideBody {
  const A = ctx.L.appendix;
  const rows: Cell[][] = [
    titleRow(ctx, A.statusScale, 2),
    headRow(ctx, [A.status, A.description]),
    ...SECURITY_LEVELS.map((l): Cell[] => {
      const c = ctx.theme.severity[LEVEL_SEVERITY[l]];
      return [
        { text: ctx.L.levels[l].name, fill: c.bg, color: c.fg, bold: true, align: 'center' },
        { text: ctx.L.levels[l].rule, fill: ctx.background },
      ];
    }),
  ];
  const t = table(ctx, MARGIN, 2, [3, CONTENT_W - 3], rows, {
    minRowH: 0.5,
    grid: ctx.style.light,
  });
  return { title: A.statusScale, elements: t.elements, warnings: [] };
}

function severityScaleSlide(ctx: Ctx): SlideBody {
  const A = ctx.L.appendix;
  const N = A.severityNames;
  const sev = ctx.theme.severity;
  const cell = (s: keyof typeof sev, text: string): Cell => ({
    text,
    fill: sev[s].bg,
    color: sev[s].fg,
    align: 'center',
    bold: true,
  });
  const rows: Cell[][] = [
    titleRow(ctx, A.severityScale, 6),
    headRow(ctx, [A.baseScore, '0', '0.1 – 3.9', '4.0 – 6.9', '7.0 – 8.9', '9.0 – 10.0']),
    [
      { text: A.severity, bold: true, align: 'center', fill: ctx.background },
      cell('None', N.info),
      cell('Low', N.low),
      cell('Medium', N.medium),
      cell('High', N.high),
      cell('Critical', N.critical),
    ],
  ];
  const first = 2.4;
  const rest = (CONTENT_W - first) / 5;
  const t = table(ctx, MARGIN, 2, [first, rest, rest, rest, rest, rest], rows, { minRowH: 0.45 });
  return { title: A.severityScale, elements: t.elements, warnings: [] };
}

/** CVSS 3.1 base metric values with their weights and a one-line description. */
const METRICS: {
  metric: { en: string; fr: string };
  values: {
    en: string;
    fr: string;
    letter: string;
    weight: string;
    desc: { en: string; fr: string };
  }[];
}[] = [
  {
    metric: { en: 'Attack Vector', fr: 'Vecteur d’attaque' },
    values: [
      {
        en: 'Network',
        fr: 'Réseau',
        letter: 'N',
        weight: '0.85',
        desc: {
          en: 'Exploitable remotely, up to the whole Internet.',
          fr: 'Exploitable à distance, jusqu’à tout Internet.',
        },
      },
      {
        en: 'Adjacent',
        fr: 'Adjacent',
        letter: 'A',
        weight: '0.62',
        desc: {
          en: 'Exploitable only from the same local network.',
          fr: 'Exploitable uniquement depuis le même réseau local.',
        },
      },
      {
        en: 'Local',
        fr: 'Local',
        letter: 'L',
        weight: '0.55',
        desc: {
          en: 'Needs local access to the vulnerable component.',
          fr: 'Nécessite un accès local au composant vulnérable.',
        },
      },
      {
        en: 'Physical',
        fr: 'Physique',
        letter: 'P',
        weight: '0.20',
        desc: {
          en: 'Needs to physically touch the vulnerable component.',
          fr: 'Nécessite d’intervenir physiquement sur le composant.',
        },
      },
    ],
  },
  {
    metric: { en: 'Attack Complexity', fr: 'Complexité d’attaque' },
    values: [
      {
        en: 'Low',
        fr: 'Faible',
        letter: 'L',
        weight: '0.77',
        desc: {
          en: 'No special conditions: repeatable success.',
          fr: 'Aucune condition particulière : succès reproductible.',
        },
      },
      {
        en: 'High',
        fr: 'Élevée',
        letter: 'H',
        weight: '0.44',
        desc: {
          en: 'Needs preparation or conditions outside the attacker’s control.',
          fr: 'Nécessite une préparation ou des conditions hors du contrôle de l’attaquant.',
        },
      },
    ],
  },
  {
    metric: { en: 'Privileges Required', fr: 'Privilèges requis' },
    values: [
      {
        en: 'None',
        fr: 'Aucun',
        letter: 'N',
        weight: '0.85',
        desc: { en: 'Unauthenticated attacker.', fr: 'Attaquant non authentifié.' },
      },
      {
        en: 'Low',
        fr: 'Faibles',
        letter: 'L',
        weight: '0.62 (0.68)',
        desc: { en: 'Basic user privileges.', fr: 'Privilèges d’utilisateur standard.' },
      },
      {
        en: 'High',
        fr: 'Élevés',
        letter: 'H',
        weight: '0.27 (0.50)',
        desc: { en: 'Administrative privileges.', fr: 'Privilèges d’administration.' },
      },
    ],
  },
  {
    metric: { en: 'User Interaction', fr: 'Interaction utilisateur' },
    values: [
      {
        en: 'None',
        fr: 'Aucune',
        letter: 'N',
        weight: '0.85',
        desc: { en: 'No action from another user.', fr: 'Aucune action d’un autre utilisateur.' },
      },
      {
        en: 'Required',
        fr: 'Requise',
        letter: 'R',
        weight: '0.62',
        desc: { en: 'Another user must take an action.', fr: 'Un autre utilisateur doit agir.' },
      },
    ],
  },
  {
    metric: { en: 'Impact (C, I, A)', fr: 'Impact (C, I, D)' },
    values: [
      {
        en: 'None',
        fr: 'Aucun',
        letter: 'N',
        weight: '0',
        desc: { en: 'No impact.', fr: 'Aucun impact.' },
      },
      {
        en: 'Low',
        fr: 'Faible',
        letter: 'L',
        weight: '0.22',
        desc: {
          en: 'Limited loss; the attacker does not control what is affected.',
          fr: 'Perte limitée ; l’attaquant ne choisit pas ce qui est touché.',
        },
      },
      {
        en: 'High',
        fr: 'Élevé',
        letter: 'H',
        weight: '0.56',
        desc: {
          en: 'Total loss, or a limited loss with a serious direct impact.',
          fr: 'Perte totale, ou perte limitée à l’impact direct grave.',
        },
      },
    ],
  },
  {
    metric: { en: 'Scope', fr: 'Portée' },
    values: [
      {
        en: 'Unchanged',
        fr: 'Inchangée',
        letter: 'U',
        weight: '—',
        desc: {
          en: 'Impact stays within the vulnerable component’s authority.',
          fr: 'L’impact reste dans le périmètre du composant vulnérable.',
        },
      },
      {
        en: 'Changed',
        fr: 'Changée',
        letter: 'C',
        weight: '—',
        desc: {
          en: 'Impact reaches components beyond its authority.',
          fr: 'L’impact touche des composants hors de son périmètre.',
        },
      },
    ],
  },
];

function metricsSlide(ctx: Ctx): SlideBody {
  const A = ctx.L.appendix;
  const lang = ctx.theme.language;
  const rows: Cell[][] = [
    titleRow(ctx, A.metrics, 5),
    headRow(ctx, ['', A.value, A.letter, A.score, A.description]),
  ];
  for (const group of METRICS) {
    group.values.forEach((v, i) => {
      const row: Cell[] = [];
      if (i === 0) {
        row.push({
          text: group.metric[lang],
          rowSpan: group.values.length,
          fill: ctx.style.primary,
          color: ctx.style.onPrimary,
          bold: true,
          align: 'center',
        });
      }
      row.push(
        { text: v[lang], align: 'center', fill: ctx.background },
        { text: v.letter, align: 'center', fill: ctx.background },
        { text: v.weight, align: 'center', fill: ctx.background },
        { text: v.desc[lang], fill: ctx.background },
      );
      rows.push(row);
    });
  }
  const t = table(ctx, MARGIN, CONTENT_TOP, [2.3, 1.4, 0.9, 1.3, CONTENT_W - 5.9], rows, {
    sizePt: 10,
    minRowH: 0.27,
    grid: ctx.style.light,
  });
  return {
    title: A.metrics,
    elements: t.elements,
    warnings: t.overflow
      ? ['The CVSS metrics table does not fit: lower the theme’s minimum font size.']
      : [],
  };
}

function scenarioScaleSlide(ctx: Ctx): SlideBody {
  const A = ctx.L.appendix;
  const S = LABELS[ctx.theme.language].scenario;
  const rows: Cell[][] = [
    titleRow(ctx, A.scenarioScaleTable, 3),
    headRow(ctx, ['#', A.exploitability, A.impact]),
    ...RATINGS.map((r): Cell[] => [
      { text: String(r), align: 'center', fill: ctx.background, bold: true },
      { text: S.levels.exploitability[r], align: 'center', fill: ctx.background },
      { text: S.levels.impact[r], align: 'center', fill: ctx.background },
    ]),
  ];
  const t = table(ctx, MARGIN + 1.5, CONTENT_TOP + 0.3, [0.8, 4.2, 4.3], rows, {
    minRowH: 0.42,
    grid: ctx.style.light,
  });
  const rules = textBox(
    [
      { runs: [{ text: `${A.exploitability}: `, bold: true }, { text: A.exploitabilityRule }] },
      { runs: [{ text: `${A.impact}: `, bold: true }, { text: A.impactRule }] },
    ],
    {
      role: 'scale-rules',
      x: MARGIN + 1.5,
      y: t.bottom + 0.35,
      w: 9.3,
      h: CONTENT_BOTTOM - t.bottom - 0.35,
      sizePt: ctx.pt(12),
      color: ctx.theme.colors.text,
      ...ctx.body,
    },
    ctx.measure,
  );
  return { title: A.scenarioScale, elements: [...t.elements, rules], warnings: [] };
}

function scenarioSeveritySlide(ctx: Ctx): SlideBody {
  const A = ctx.L.appendix;
  const S = LABELS[ctx.theme.language].scenario;
  const label = {
    fill: ctx.style.primary,
    color: ctx.style.onPrimary,
    bold: true,
    align: 'center' as const,
  };
  const rows: Cell[][] = [titleRow(ctx, A.scenarioSeverityTable, 7)];
  [...RATINGS].reverse().forEach((e, i) => {
    const row: Cell[] = [];
    if (i === 0) row.push({ ...label, text: A.exploitability, rowSpan: 5 });
    row.push({ text: S.levels.exploitability[e], align: 'center', fill: ctx.background });
    for (const imp of RATINGS) {
      const sev = scenarioSeverity(e, imp);
      const c = ctx.theme.severity[SEVERITY_COLOURS[sev]];
      row.push({ text: S.levels.severity[sev], fill: c.bg, color: c.fg, align: 'center' });
    }
    rows.push(row);
  });
  rows.push([
    { text: '', colSpan: 2, fill: ctx.background },
    ...RATINGS.map((r): Cell => ({
      text: S.levels.impact[r],
      align: 'center',
      fill: ctx.background,
    })),
  ]);
  rows.push([
    { text: '', colSpan: 2, fill: ctx.background },
    { ...label, text: A.impact, colSpan: 5 },
  ]);
  const cw = (CONTENT_W - 3.3) / 5;
  const t = table(ctx, MARGIN, CONTENT_TOP + 0.2, [1.5, 1.8, cw, cw, cw, cw, cw], rows, {
    minRowH: 0.55,
    grid: ctx.style.light,
  });
  return { title: A.scenarioSeverity, elements: t.elements, warnings: [] };
}

function recoScalesSlide(ctx: Ctx): SlideBody {
  const A = ctx.L.appendix;
  const crit = ctx.L.criteria;
  const first: Cell[][] = [
    titleRow(ctx, A.recoScales, 4),
    headRow(ctx, [A.criterion, A.lowest, '2', A.highest]),
    ...CRITERIA.map((k): Cell[] => [
      { text: crit[k].name, bold: true, align: 'center', fill: ctx.background },
      ...SCALE3.map((v): Cell => ({
        text: crit[k].levels[v],
        align: 'center',
        fill: ctx.background,
      })),
    ]),
  ];
  const w = (CONTENT_W - 2.3) / 3;
  const t1 = table(ctx, MARGIN, CONTENT_TOP, [2.3, w, w, w], first, { grid: ctx.style.light });
  const second: Cell[][] = [
    titleRow(ctx, A.recoClassification, 2),
    headRow(ctx, [A.classification, A.description]),
    ...QUADRANTS.map((q): Cell[] => [
      { text: ctx.L.quadrants[q], bold: true, align: 'center', fill: ctx.background },
      { text: A.rules[q], fill: ctx.background },
    ]),
  ];
  const t2 = table(ctx, MARGIN, t1.bottom + 0.4, [2.3, CONTENT_W - 2.3], second, {
    grid: ctx.style.light,
  });
  return {
    title: A.recoScales,
    elements: [...t1.elements, ...t2.elements],
    warnings: t2.overflow ? ['The recommendation scales do not fit on one slide.'] : [],
  };
}

const NO_CLIENT_WARNING = 'Add the client and product in the audit details.';
const NO_LEVEL_WARNING = 'No attack scenario is rated: the security level is “not rated”.';
/** Warnings about missing content, which the report checks already say in their own words. */
export const CONTENT_WARNINGS: ReadonlySet<string> = new Set([
  NO_CLIENT_WARNING,
  NO_LEVEL_WARNING,
  NO_TEXT_WARNING,
  UNRATED_WARNING,
]);

/** Builds the deck. Sections without slides are left out of the agenda. */
export function buildReportDeck(
  input: ReportInput,
  template: SlideTheme,
  measure: Measure,
): ReportDeck {
  const theme = themeForAudit(template, input.project.mission);
  const ctx = makeCtx(theme, measure);
  const m = { ...EMPTY_MISSION, ...input.project.mission };
  const all = input.findings ?? [];
  const findings = new Map(all.map((f) => [f.id, f]));
  const reported = reportFindings(
    all.map((f) => (f.id === input.draftId ? { ...f, status: 'validated' as const } : f)),
  );
  const recs = input.recommendations ?? [];
  const slidesFor = (section: Section, source: SlideSource, bodies: SlideBody[]) =>
    contentSlides(ctx, m, section, source, bodies);
  const appendix = [
    statusScaleSlide,
    severityScaleSlide,
    metricsSlide,
    scenarioScaleSlide,
    scenarioSeveritySlide,
    recoScalesSlide,
  ];
  const content: Record<Section, Slide[]> = {
    introduction: slidesFor('introduction', { kind: 'details' }, modalitiesSlides(ctx, m)),
    summary: slidesFor('summary', { kind: 'summary' }, [summarySlide(ctx, m, input.scenarios)]),
    scenarios: [
      ...slidesFor('scenarios', { kind: 'overview' }, scenarioSummary(ctx, input.scenarios)),
      ...[...input.scenarios]
        .sort((a, b) => a.number - b.number)
        .flatMap((s) =>
          slidesFor(
            'scenarios',
            { kind: 'scenario', id: s.id },
            scenarioSlides(ctx, s, findings, recs),
          ),
        ),
    ],
    vulnerabilities: [
      ...slidesFor('vulnerabilities', { kind: 'overview' }, findingsOverview(ctx, reported)),
      ...reported.flatMap((f) =>
        slidesFor(
          'vulnerabilities',
          { kind: 'finding', id: f.id },
          findingSlides(ctx, f, input.evidence?.get(f.id) ?? [], recs, input.project),
        ),
      ),
    ],
    recommendations: slidesFor('recommendations', { kind: 'plan' }, actionPlan(ctx, recs, m)),
    appendix:
      m.appendix === false
        ? []
        : appendix.flatMap((build) => slidesFor('appendix', { kind: 'appendix' }, [build(ctx)])),
  };
  const used = SECTIONS.filter((s) => content[s].length > 0);
  const repeat = m.sectionAgendas !== false;
  // Page numbers: the cover, one agenda (or one per section), then each section's slides.
  const sections: ReportDeck['sections'] = [];
  let page = repeat ? 1 : 2;
  for (const s of used) {
    if (repeat) page += 1;
    sections.push({ section: s, page: page + 1 });
    page += content[s].length;
  }
  const slides: Slide[] = [coverSlide(ctx, m)];
  if (!repeat) slides.push(agendaSlide(ctx, sections, undefined));
  for (const s of used) {
    if (repeat) slides.push(agendaSlide(ctx, sections, s));
    slides.push(...content[s]);
  }
  slides.push(...closingSlide(ctx));
  slides.forEach((slide, i) => {
    const kind = slide.source?.kind;
    if (kind !== 'cover' && kind !== 'closing') slide.elements.push(...footer(ctx, i + 1));
    // Nothing is cut without saying so.
    const cut = slide.elements.some((e) => e.kind === 'text' && e.hiddenLines > 0);
    if (cut && !slide.warnings.some((w) => /too long|fit|shorten/i.test(w))) {
      slide.warnings.push('Some text is too long for the slide and ends with “…”. Shorten it.');
    }
  });
  return { slides, sections, theme };
}
