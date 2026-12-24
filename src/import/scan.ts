import { type BaseMetrics, parseVector, type Severity } from '../cvss/cvss31';
import { SEVERITIES } from '../findings/model';
import { htmlToText, linksOf, unwrapText } from './plainText';
import { childNamed, childrenNamed, parseXml, textOf, type XmlElement, XmlError } from './xml';

/**
 * Reads the results of a scanner: Nessus (.nessus, version 2) and Burp Suite (issues exported as
 * XML). One issue per kind of problem, with every place it was found. The files are untrusted:
 * everything is kept as text and nothing is fetched. Pure.
 */

export class ScanError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScanError';
  }
}

export const MAX_SCAN_BYTES = 200 * 1024 * 1024;
/** Text kept from the scanner's output, per issue: enough to judge it, not the whole log. */
const MAX_OUTPUT = 4_000;
const MAX_REFERENCES = 30;

export interface ScanIssue {
  /** The scanner and its id of this kind of problem, kept on the vulnerability. */
  key: string;
  title: string;
  /** Severity given by the scanner. */
  severity: Severity;
  /** Its CVSS v3 metrics, when it gives a vector. */
  cvss?: BaseMetrics;
  /** Markdown-lite. */
  description: string;
  /** Where it was found: host:port, or web addresses. */
  assets: string[];
  references: string[];
  /** How to fix it, Markdown-lite, or empty. */
  solution: string;
  /** For the auditor's private notes: what the scanner reported, never shown in the report. */
  notes: string;
}

export interface Scan {
  tool: 'Nessus' | 'Burp Suite';
  /** Most severe first. */
  issues: ScanIssue[];
}

const clip = (t: string, max: number) => (t.length > max ? `${t.slice(0, max).trimEnd()}…` : t);
const oneLine = (t: string) => t.replace(/\s+/g, ' ').trim();
const field = (el: XmlElement, name: string) => {
  const child = childNamed(el, name);
  return child ? textOf(child).trim() : '';
};

/** CVSS 3.0 and 3.1 have the same base metrics: a 3.0 vector is read as 3.1. */
function metrics(vector: string): BaseMetrics | undefined {
  const bare = oneLine(vector).replace(/^CVSS:3\.[01]\//, '');
  const result = parseVector(`CVSS:3.1/${bare}`);
  return result.ok ? result.metrics : undefined;
}

/** Collects one kind of problem over every place it was found. */
interface Group {
  issue: Omit<ScanIssue, 'assets' | 'references' | 'notes'>;
  /** First line of the notes. The severity follows. */
  about: string;
  assets: Set<string>;
  references: Set<string>;
  /** What the scanner printed, with the first place it did. */
  outputs: { where: string; text: string }[];
}

function finish(groups: Iterable<Group>): ScanIssue[] {
  const rank = (i: ScanIssue) => SEVERITIES.indexOf(i.severity);
  return [...groups]
    .map((g): ScanIssue => {
      const severity = g.issue.severity === 'None' ? 'Info' : g.issue.severity;
      let notes = `${g.about}\nSeverity given by the scanner: ${severity}`;
      for (const { where, text } of g.outputs) {
        const room = MAX_OUTPUT - notes.length;
        if (room < 200) break;
        notes += `\n\n${where}:\n${clip(text, room)}`;
      }
      return {
        ...g.issue,
        assets: [...g.assets],
        references: [...g.references].slice(0, MAX_REFERENCES),
        notes,
      };
    })
    .sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title));
}

const NESSUS_SEVERITY: Record<string, Severity> = {
  '0': 'None',
  '1': 'Low',
  '2': 'Medium',
  '3': 'High',
  '4': 'Critical',
};

function nessus(root: XmlElement): ScanIssue[] {
  const groups = new Map<string, Group>();
  for (const report of childrenNamed(root, 'Report')) {
    for (const host of childrenNamed(report, 'ReportHost')) {
      const name = oneLine(host.attrs.name ?? '') || 'Unknown host';
      for (const item of childrenNamed(host, 'ReportItem')) {
        const key = item.attrs.pluginID ?? '';
        const title = oneLine(item.attrs.pluginName ?? '');
        if (!key || !title) continue;
        const port = item.attrs.port ?? '0';
        const where = port === '0' ? name : `${name}:${port}`;
        const severity = NESSUS_SEVERITY[item.attrs.severity ?? ''] ?? 'None';
        let g = groups.get(key);
        if (!g) {
          const cvss = metrics(field(item, 'cvss3_vector'));
          const solution = unwrapText(field(item, 'solution'));
          const v2 = field(item, 'cvss_base_score');
          const family = oneLine(item.attrs.pluginFamily ?? '');
          g = {
            issue: {
              key: `nessus:${key}`,
              title,
              severity,
              ...(cvss ? { cvss } : {}),
              description: unwrapText(field(item, 'description') || field(item, 'synopsis')),
              solution: /^n\/?a\.?$/i.test(solution) ? '' : solution,
            },
            about:
              `Nessus plugin ${key}${family && ` (${family})`}` +
              (!cvss && v2 ? `. CVSS 2 score: ${oneLine(v2)}` : ''),
            assets: new Set(),
            references: new Set([
              ...childrenNamed(item, 'cve').map((c) => oneLine(textOf(c))),
              ...field(item, 'see_also')
                .split(/\s+/)
                .filter((u) => /^https?:\/\//i.test(u)),
            ]),
            outputs: [],
          };
          groups.set(key, g);
        } else if (SEVERITIES.indexOf(severity) < SEVERITIES.indexOf(g.issue.severity)) {
          g.issue.severity = severity; // changed by the tester on one host
        }
        g.assets.add(where);
        const text = field(item, 'plugin_output');
        if (text) g.outputs.push({ where, text });
      }
    }
  }
  return finish(groups.values());
}

const BURP_SEVERITY: Record<string, Severity> = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  information: 'None',
};

function burp(root: XmlElement): ScanIssue[] {
  const groups = new Map<string, Group>();
  for (const el of childrenNamed(root, 'issue')) {
    const title = oneLine(field(el, 'name'));
    const severity = BURP_SEVERITY[field(el, 'severity').toLowerCase()];
    // What the tester marked as a false positive has a severity of its own: left out.
    if (!title || !severity) continue;
    const key = `burp:${field(el, 'type')}:${title}`;
    const where = `${field(el, 'host')}${oneLine(field(el, 'location') || field(el, 'path'))}`;
    let g = groups.get(key);
    if (!g) {
      const classes = htmlToText(field(el, 'vulnerabilityClassifications'))
        .split('\n')
        .map((l) => l.replace(/^- /, '').trim())
        .filter(Boolean);
      const background = htmlToText(field(el, 'issueBackground'));
      g = {
        issue: {
          key,
          title,
          severity,
          description: background || htmlToText(field(el, 'issueDetail')),
          solution: [field(el, 'remediationDetail'), field(el, 'remediationBackground')]
            .map(htmlToText)
            .filter(Boolean)
            .join('\n\n'),
        },
        about: `Burp Suite, confidence ${field(el, 'confidence') || 'unknown'}`,
        assets: new Set(),
        references: new Set([...classes, ...linksOf(field(el, 'references'))]),
        outputs: [],
      };
      groups.set(key, g);
    } else if (SEVERITIES.indexOf(severity) < SEVERITIES.indexOf(g.issue.severity)) {
      g.issue.severity = severity;
    }
    if (where) g.assets.add(where);
    const detail = htmlToText(field(el, 'issueDetail'));
    if (detail) g.outputs.push({ where, text: detail });
  }
  return finish(groups.values());
}

export function readScan(bytes: Uint8Array): Scan {
  if (bytes.length > MAX_SCAN_BYTES) throw new ScanError('This file is larger than 200 MB.');
  let root: XmlElement;
  try {
    // Burp declares its own document type: it is skipped, and nothing in it is used.
    root = parseXml(new TextDecoder().decode(bytes), undefined, { skipDoctype: true });
  } catch (e) {
    if (!(e instanceof XmlError)) throw e;
    throw new ScanError(`This is not a readable XML file. ${e.message}`);
  }
  const scan: Scan | null =
    root.local === 'NessusClientData_v2'
      ? { tool: 'Nessus', issues: nessus(root) }
      : root.local === 'issues'
        ? { tool: 'Burp Suite', issues: burp(root) }
        : null;
  if (!scan) {
    throw new ScanError(
      'This is not a Nessus (.nessus) or Burp Suite (issues as XML) export. In Burp, use “Report issues” with the XML format.',
    );
  }
  if (!scan.issues.length) throw new ScanError(`This ${scan.tool} file has no issue in it.`);
  return scan;
}

/** The title of the action that applies a solution: its first sentence when it is short. */
export function solutionTitle(solution: string, issueTitle: string): string {
  const [line = ''] = solution.split('\n');
  const [sentence = ''] = /^.*?[.;](?=\s|$)/.exec(line) ?? [line];
  const text = sentence
    .replace(/^- /, '')
    .replace(/\\([\\*`])/g, '$1')
    .replace(/\*\*/g, '')
    .replace(/[.;]$/, '')
    .trim();
  return text && text.length <= 110 ? text : `Fix: ${issueTitle}`;
}
