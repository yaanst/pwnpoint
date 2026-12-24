import {
  CRITERION_INFO,
  type Criterion,
  QUADRANT_NAMES,
  type Quadrant,
  type Recommendation,
  recommendationRef,
  type RecommendationRow,
  recommendationRows,
} from '../recommendations/model';
import type { Project, RetestResult } from '../findings/model';
import type { SlideLanguage } from '../slides/theme';
import type { SecurityLevel, SecurityStatus } from './mission';
import type { ScenarioState } from './retest';

/** Report deck sections, in order. */
export const SECTIONS = [
  'introduction',
  'summary',
  'scenarios',
  'vulnerabilities',
  'recommendations',
  'appendix',
] as const;
/** `retest`: the first section of the retest report. */
export type Section = (typeof SECTIONS)[number] | 'retest';

export interface ReportLabels {
  title: string;
  agenda: string;
  /** Name of the closing slide (not drawn). */
  closing: string;
  page: string;
  sections: Record<Section, string>;
  modalities: {
    title: string;
    date: string;
    from: string;
    to: string;
    leadAuditor: string;
    auditors: string;
    client: string;
    auditType: string;
    scope: string;
    version: string;
    infraType: string;
    comments: string;
  };
  summary: {
    title: string;
    status: string;
    strengths: string;
    weaknesses: string;
    footnote: string;
    /** The same without the mention of the appendix, when the report has none. */
    footnoteAlone: string;
    /** The auditor chose the level: no scenario is rated. */
    footnoteChosen: string;
    /** The auditor chose the level and says why; `alone`: the level the scenarios give. */
    setByAuditors: (why: string, alone?: string) => string;
    none: string;
    /** "<product>'s security level is " */
    statusOf: (product: string) => string;
    /** Between the level and the reason: ", as ". */
    because: string;
  };
  /** Stands for the product while it is not filled in. */
  assessedScope: string;
  retest: {
    title: string;
    on: (date: string) => string;
    results: Record<RetestResult, string>;
    /** Title of the retest report. */
    report: string;
    resultsTitle: string;
    result: string;
    date: string;
    conclusion: string;
    /** The security level in the audit report, and once the fixes are checked. */
    before: string;
    after: string;
    /** Heading of the explanation of the level after the retest. */
    levelAfter: string;
    scenariosTitle: string;
    initialSeverity: string;
    states: Record<ScenarioState, string>;
    fixed: string;
    open: string;
    /** Title of the action plan without the actions already done. */
    actions: string;
  };
  levels: Record<SecurityLevel, { name: string; rule: string }>;
  appendix: {
    statusScale: string;
    status: string;
    description: string;
    severityScale: string;
    baseScore: string;
    severity: string;
    severityNames: { info: string; low: string; medium: string; high: string; critical: string };
    metrics: string;
    value: string;
    letter: string;
    score: string;
    scenarioScale: string;
    scenarioScaleTable: string;
    exploitability: string;
    impact: string;
    exploitabilityRule: string;
    impactRule: string;
    scenarioSeverity: string;
    scenarioSeverityTable: string;
    recoScales: string;
    criterion: string;
    lowest: string;
    highest: string;
    classification: string;
    recoClassification: string;
    rules: Record<Quadrant, string>;
  };
  criteria: Record<Criterion, { name: string; levels: Record<1 | 2 | 3, string> }>;
  quadrants: Record<Quadrant, string>;
  scenarios: {
    title: string;
    reference: string;
    scenario: string;
    severity: string;
    description: string;
    rationale: string;
    main: string;
    fixes: string;
    exploitabilityAxis: string;
    impactAxis: string;
  };
  vulns: {
    /** Title of the table of every vulnerability. */
    overview: string;
    vulnerability: string;
    score: string;
    baseScore: string;
    envScore: string;
    severity: string;
    reference: string;
    category: string;
    recommendation: string;
    description: string;
    continued: string;
  };
  plan: {
    title: string;
    ref: string;
    name: string;
    priority: string;
    /** Recommendations without the ratings needed to place them. */
    unclassified: (refs: string) => string;
    /** An empty client reads "the client". */
    footnote: (client: string) => string;
  };
}

const ASSESSED_SCOPE_FR = 'Le périmètre évalué';
const deFr = (product: string) =>
  product === ASSESSED_SCOPE_FR ? 'du périmètre évalué' : `de ${product}`;

/** Built-in recommendation categories in French (the app shows them in English). */
const CATEGORIES_FR: Record<string, string> = {
  ACC: 'Contrôle d’accès',
  ARC: 'Architecture',
  HAR: 'Durcissement',
  MON: 'Surveillance et détection',
  ORG: 'Organisation',
  PAT: 'Gestion des correctifs',
  PHY: 'Sécurité physique',
};

/** The recommendations linked to a vulnerability, with category names in the report language. */
export function reportRecommendationRows(
  findingId: string,
  recs: Recommendation[],
  project: Pick<Project, 'recommendationCategories'> | undefined,
  language: SlideLanguage,
): RecommendationRow[] {
  if (language !== 'fr') return recommendationRows(findingId, recs, project);
  // Built-in codes cannot be used by the audit's own categories, so the code is enough.
  const french = recs.map((r) => r.category && CATEGORIES_FR[r.category]);
  const names = new Map(recs.map((r, i) => [recommendationRef(r), french[i]]));
  return recommendationRows(findingId, recs, project).map((row) => ({
    ...row,
    category: names.get(row.ref) || row.category,
  }));
}

export const REPORT_LABELS: Record<SlideLanguage, ReportLabels> = {
  en: {
    title: 'Assessment report',
    agenda: 'Agenda',
    closing: 'Closing',
    page: 'Page',
    sections: {
      retest: 'Retest results',
      introduction: 'Introduction',
      summary: 'Executive summary',
      scenarios: 'Attack scenarios',
      vulnerabilities: 'Vulnerabilities',
      recommendations: 'Recommendations',
      appendix: 'Appendix',
    },
    modalities: {
      title: 'Assessment modalities',
      date: 'Assessment date',
      from: 'from',
      to: 'to',
      leadAuditor: 'Lead auditor',
      auditors: 'Auditors',
      client: 'Client',
      auditType: 'Assessment type',
      scope: 'Scope',
      version: 'Version',
      infraType: 'Infrastructure type',
      comments: 'Comments',
    },
    summary: {
      title: 'Security status',
      status: 'Security status*',
      strengths: 'Strengths',
      weaknesses: 'Areas of improvement',
      footnote: '*Based on the attack scenario severity scale described in the appendix.',
      footnoteAlone: '*Based on the severity of the attack scenarios.',
      footnoteChosen: '*Set by the auditors: no attack scenario was rated.',
      setByAuditors: (why, alone) =>
        `${alone ? `Set by the auditors (attack scenarios alone: ${alone})` : 'Set by the auditors'}: ${why}`,
      none: 'None listed.',
      statusOf: (p) => `${p}${p.endsWith('s') ? '’' : '’s'} security level is `,
      because: ', as ',
    },
    assessedScope: 'The assessed scope',
    retest: {
      title: 'Retest',
      on: (date) => `Retest on ${date}`,
      results: {
        fixed: 'Fixed',
        partial: 'Partially fixed',
        'not-fixed': 'Not fixed',
        'not-tested': 'Not retested',
      },
      report: 'Retest report',
      resultsTitle: 'Retest results',
      result: 'Result',
      date: 'Retested on',
      conclusion: 'Conclusion',
      before: 'Initial audit',
      after: 'After the retest',
      levelAfter: 'Security level after the retest',
      scenariosTitle: 'Attack scenarios after the retest',
      initialSeverity: 'Severity',
      states: {
        broken: 'No longer possible',
        reduced: 'Possible by another path',
        possible: 'Still possible',
      },
      fixed: 'Fixed',
      open: 'Still open',
      actions: 'Remaining actions*',
    },
    levels: {
      Satisfactory: {
        name: 'Satisfactory',
        rule: 'No or only minor attack scenarios identified',
      },
      Pass: { name: 'Pass', rule: 'At least 1 moderate attack scenario identified' },
      'Improvements required': {
        name: 'Improvements required',
        rule: 'At least 1 major attack scenario identified',
      },
      Unsatisfactory: {
        name: 'Unsatisfactory',
        rule: 'At least 1 severe attack scenario identified',
      },
    },
    appendix: {
      statusScale: 'Global security status scale',
      status: 'Status',
      description: 'Description',
      severityScale: 'Vulnerability severity scale',
      baseScore: 'CVSS 3.1 score',
      severity: 'Severity',
      severityNames: {
        info: 'Info',
        low: 'Low',
        medium: 'Medium',
        high: 'High',
        critical: 'Critical',
      },
      metrics: 'CVSS 3.1 base metrics',
      value: 'Value',
      letter: 'Letter',
      score: 'Weight',
      scenarioScale: 'Attack scenario exploitability and impact scale',
      scenarioScaleTable: 'Scenario exploitability and impact scale',
      exploitability: 'Exploitability',
      impact: 'Impact',
      exploitabilityRule:
        'Attack scenarios chain vulnerabilities. A scenario’s exploitability is the minimum exploitability of the vulnerabilities along its easiest path.',
      impactRule:
        'Attack scenarios chain vulnerabilities. A scenario’s impact is the maximum impact of the vulnerabilities composing it.',
      scenarioSeverity: 'Attack scenario severity scale',
      scenarioSeverityTable: 'Scenario severity scale',
      recoScales: 'Recommendation scales',
      criterion: 'Criterion',
      lowest: 'Lowest – 1',
      highest: 'Highest – 3',
      classification: 'Classification',
      recoClassification: 'Recommendation classification',
      rules: {
        'quick-win': 'Complexity + Workload + Cost < 6 and Priority = 3',
        'side-action': 'Complexity + Workload + Cost < 6 and Priority ≤ 2',
        'heavy-project': 'Complexity + Workload + Cost ≥ 6 and Priority = 3',
        'can-be-delayed': 'Complexity + Workload + Cost ≥ 6 and Priority ≤ 2',
      },
    },
    criteria: CRITERION_INFO,
    quadrants: QUADRANT_NAMES,
    scenarios: {
      title: 'Identified attack scenarios',
      reference: 'Reference',
      scenario: 'Attack scenario',
      severity: 'Severity',
      description: 'Description',
      rationale: 'Rationale',
      main: 'Main scenario',
      fixes: 'Break the chain',
      exploitabilityAxis: '↑ Exploitability',
      impactAxis: 'Impact →',
    },
    vulns: {
      overview: 'Identified vulnerabilities',
      vulnerability: 'Vulnerability',
      score: 'CVSS 3.1',
      baseScore: 'Base score',
      envScore: 'Env. score',
      severity: 'Severity',
      reference: 'Reference',
      category: 'Category',
      recommendation: 'Recommendation',
      description: 'Description',
      continued: '(continued)',
    },
    plan: {
      title: 'Proposed action plan* to mitigate attack scenarios',
      ref: 'Ref.',
      name: 'Name',
      priority: 'Priority',
      unclassified: (refs) => `Not classified yet: ${refs}.`,
      footnote: (client) => {
        const whose = client ? `${client}${client.endsWith('s') ? '’' : '’s'}` : 'the client’s';
        return `*Remediation actions are classified by the auditors from their understanding of ${whose} organisational and technical context. This classification is not definitive and should be challenged by ${whose} stakeholders.`;
      },
    },
  },
  fr: {
    title: 'Rapport d’audit',
    agenda: 'Sommaire',
    closing: 'Fin',
    page: 'Page',
    sections: {
      retest: 'Résultats du contre-audit',
      introduction: 'Introduction',
      summary: 'Synthèse',
      scenarios: 'Scénarios d’attaque',
      vulnerabilities: 'Vulnérabilités',
      recommendations: 'Recommandations',
      appendix: 'Annexes',
    },
    modalities: {
      title: 'Modalités de l’audit',
      date: 'Dates de l’audit',
      from: 'du',
      to: 'au',
      leadAuditor: 'Auditeur principal',
      auditors: 'Auditeurs',
      client: 'Client',
      auditType: 'Type d’audit',
      scope: 'Périmètre',
      version: 'Version',
      infraType: 'Type d’infrastructure',
      comments: 'Commentaires',
    },
    summary: {
      title: 'Niveau de sécurité',
      status: 'Niveau de sécurité*',
      strengths: 'Points forts',
      weaknesses: 'Axes d’amélioration',
      footnote: '*Selon l’échelle de sévérité des scénarios d’attaque décrite en annexe.',
      footnoteAlone: '*Selon la sévérité des scénarios d’attaque.',
      footnoteChosen: '*Fixé par les auditeurs : aucun scénario d’attaque n’a été coté.',
      setByAuditors: (why, alone) =>
        `${alone ? `Fixé par les auditeurs (scénarios d’attaque seuls : ${alone})` : 'Fixé par les auditeurs'} : ${why}`,
      none: 'Aucun.',
      statusOf: (p) => `Le niveau de sécurité ${deFr(p)} est `,
      because: ', car ',
    },
    assessedScope: ASSESSED_SCOPE_FR,
    retest: {
      title: 'Contre-audit',
      on: (date) => `Contre-audit du ${date}`,
      results: {
        fixed: 'Corrigée',
        partial: 'Partiellement corrigée',
        'not-fixed': 'Non corrigée',
        'not-tested': 'Non retestée',
      },
      report: 'Rapport de contre-audit',
      resultsTitle: 'Résultats du contre-audit',
      result: 'Résultat',
      date: 'Retestée le',
      conclusion: 'Conclusion',
      before: 'Audit initial',
      after: 'Après contre-audit',
      levelAfter: 'Niveau de sécurité après contre-audit',
      scenariosTitle: 'Scénarios d’attaque après le contre-audit',
      initialSeverity: 'Sévérité',
      states: {
        broken: 'Plus réalisable',
        reduced: 'Réalisable par un autre chemin',
        possible: 'Toujours réalisable',
      },
      fixed: 'Corrigées',
      open: 'Encore ouvertes',
      actions: 'Actions restantes*',
    },
    levels: {
      Satisfactory: {
        name: 'Satisfaisant',
        rule: 'Aucun scénario d’attaque, ou seulement des scénarios mineurs',
      },
      Pass: { name: 'Acceptable', rule: 'Au moins 1 scénario d’attaque modéré' },
      'Improvements required': {
        name: 'Améliorations requises',
        rule: 'Au moins 1 scénario d’attaque majeur',
      },
      Unsatisfactory: {
        name: 'Insuffisant',
        rule: 'Au moins 1 scénario d’attaque sévère',
      },
    },
    appendix: {
      statusScale: 'Échelle du niveau de sécurité',
      status: 'Niveau',
      description: 'Description',
      severityScale: 'Échelle de sévérité des vulnérabilités',
      baseScore: 'Score CVSS 3.1',
      severity: 'Sévérité',
      severityNames: {
        info: 'Info',
        low: 'Faible',
        medium: 'Moyenne',
        high: 'Élevée',
        critical: 'Critique',
      },
      metrics: 'Métriques de base CVSS 3.1',
      value: 'Valeur',
      letter: 'Lettre',
      score: 'Poids',
      scenarioScale: 'Échelle d’exploitabilité et d’impact des scénarios',
      scenarioScaleTable: 'Exploitabilité et impact des scénarios',
      exploitability: 'Exploitabilité',
      impact: 'Impact',
      exploitabilityRule:
        'Un scénario d’attaque enchaîne des vulnérabilités. Son exploitabilité est la plus faible exploitabilité des vulnérabilités de son chemin le plus facile.',
      impactRule:
        'Un scénario d’attaque enchaîne des vulnérabilités. Son impact est le plus fort impact des vulnérabilités qui le composent.',
      scenarioSeverity: 'Échelle de sévérité des scénarios d’attaque',
      scenarioSeverityTable: 'Sévérité des scénarios',
      recoScales: 'Échelles des recommandations',
      criterion: 'Critère',
      lowest: 'Plus faible – 1',
      highest: 'Plus fort – 3',
      classification: 'Classement',
      recoClassification: 'Classement des recommandations',
      rules: {
        'quick-win': 'Complexité + Charge + Coût < 6 et Priorité = 3',
        'side-action': 'Complexité + Charge + Coût < 6 et Priorité ≤ 2',
        'heavy-project': 'Complexité + Charge + Coût ≥ 6 et Priorité = 3',
        'can-be-delayed': 'Complexité + Charge + Coût ≥ 6 et Priorité ≤ 2',
      },
    },
    criteria: {
      complexity: {
        name: 'Complexité',
        levels: { 1: 'Action simple', 2: 'Quelques changements', 3: 'Projet lourd' },
      },
      workload: {
        name: 'Charge',
        levels: { 1: '0 à 10 jours-homme', 2: '10 à 20 jours-homme', 3: 'Plus de 20 jours-homme' },
      },
      cost: { name: 'Coût', levels: { 1: 'Faible', 2: 'Moyen', 3: 'Élevé' } },
      priority: {
        name: 'Priorité',
        levels: { 1: 'Peut être reportée', 2: 'Action secondaire', 3: 'Priorité haute' },
      },
    },
    quadrants: {
      'quick-win': 'Gain rapide',
      'heavy-project': 'Projet lourd',
      'side-action': 'Action secondaire',
      'can-be-delayed': 'Peut être reportée',
    },
    scenarios: {
      title: 'Scénarios d’attaque identifiés',
      reference: 'Référence',
      scenario: 'Scénario d’attaque',
      severity: 'Sévérité',
      description: 'Description',
      rationale: 'Justification',
      main: 'Scénario principal',
      fixes: 'Briser la chaîne',
      exploitabilityAxis: '↑ Exploitabilité',
      impactAxis: 'Impact →',
    },
    vulns: {
      overview: 'Vulnérabilités identifiées',
      vulnerability: 'Vulnérabilité',
      score: 'CVSS 3.1',
      baseScore: 'Score de base',
      envScore: 'Score env.',
      severity: 'Sévérité',
      reference: 'Référence',
      category: 'Catégorie',
      recommendation: 'Recommandation',
      description: 'Description',
      continued: '(suite)',
    },
    plan: {
      title: 'Plan d’action* proposé pour traiter les scénarios d’attaque',
      ref: 'Réf.',
      name: 'Intitulé',
      priority: 'Priorité',
      unclassified: (refs) => `Pas encore classées : ${refs}.`,
      footnote: (client) => {
        const of = client ? `de ${client}` : 'du client';
        return `*Le classement des actions est proposé par les auditeurs selon leur compréhension du contexte organisationnel et technique ${of}. Il n’est pas définitif et doit être discuté avec les équipes ${of}.`;
      },
    },
  },
};

/** Why the auditors chose the security level themselves, or empty when they did not explain it. */
export function levelNote(
  L: ReportLabels,
  status: Pick<SecurityStatus, 'chosen' | 'fromScenarios' | 'note'>,
): string {
  if (!status.chosen || !status.note) return '';
  const alone = status.fromScenarios && L.levels[status.fromScenarios].name;
  return L.summary.setByAuditors(status.note.replace(/\s+/g, ' '), alone ?? undefined);
}
