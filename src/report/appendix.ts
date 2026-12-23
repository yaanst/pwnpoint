import { CRITERIA, QUADRANTS, SCALE3 } from '../recommendations/model';
import { RATINGS, scenarioSeverity, SEVERITY_COLOURS } from '../scenarios/rating';
import { textBox } from '../slides/layout';
import { LABELS } from '../slides/theme';
import {
  type Cell,
  CONTENT_BOTTOM,
  CONTENT_TOP,
  CONTENT_W,
  type Ctx,
  headRow,
  MARGIN,
  table,
  titleRow,
} from './draw';
import { SECURITY_LEVELS } from './mission';
import type { SlideBody } from './sections';

/** The report's appendix: the scales every score of the report is read with. Pure. */

/** The security level's colours: the severity colours of the matching scenario severity. */
export const LEVEL_SEVERITY = {
  Satisfactory: 'Low',
  Pass: 'Medium',
  'Improvements required': 'High',
  Unsatisfactory: 'Critical',
} as const;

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

/** One body per slide of the appendix, in order. */
export const appendixSlides = (ctx: Ctx): SlideBody[] =>
  [
    statusScaleSlide,
    severityScaleSlide,
    metricsSlide,
    scenarioScaleSlide,
    scenarioSeveritySlide,
    recoScalesSlide,
  ].map((build) => build(ctx));
