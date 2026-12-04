import { describe, expect, it, vi } from 'vitest';
import { findingMarkdown } from '../export/markdown';
import { buildFindingSlides } from '../report/deck';
import { SAMPLE_PROJECT } from '../slides/sample';
import { fakeMeasure } from '../slides/testing';
import { DEFAULT_THEME } from '../slides/theme';
import {
  cvssSeverity,
  effectiveSeverity,
  type Finding,
  findingCvss,
  newFinding,
  sortForReport,
} from './model';

const flags = vi.hoisted(() => ({ cvssAdvanced: true }));
vi.mock('../flags', () => ({ isEnabled: (f: 'cvssAdvanced') => flags[f] }));

const critical = (id: string, number: number): Finding => ({
  ...newFinding(id, 'p', number, 0),
  title: `Vulnerability ${number}`,
  cvss: { AV: 'N', AC: 'L', PR: 'N', UI: 'N', S: 'U', C: 'H', I: 'H', A: 'H' }, // 9.8
});
const lowered = (f: Finding): Finding => ({ ...f, cvssEnv: { CR: 'L', IR: 'L', AR: 'L' } }); // 8.0

/** Every text run on the vulnerability's first slide. */
const slideTexts = (f: Finding) =>
  (
    buildFindingSlides(
      { project: SAMPLE_PROJECT, finding: f, evidence: [], recommendations: [] },
      DEFAULT_THEME,
      fakeMeasure,
    )[0]?.elements ?? []
  ).flatMap((e) =>
    e.kind === 'text' ? e.paragraphs.flatMap((p) => p.runs.map((r) => r.text)) : [],
  );

describe('environmental score precedence', () => {
  it('uses the base score by default and the environmental score once one metric is set', () => {
    flags.cvssAdvanced = true;
    const f = critical('a', 1);
    expect(findingCvss(f)).toMatchObject({ kind: 'base', score: 9.8 });
    expect(findingCvss(lowered(f))).toMatchObject({ kind: 'environmental', score: 8.0 });
    expect(cvssSeverity(lowered(f))).toBe('High');
    expect(effectiveSeverity(lowered(f))).toBe('High');
    // A severity override still wins over both.
    const overridden = {
      ...lowered(f),
      severityOverride: { severity: 'Low' as const, justification: 'Lab only' },
    };
    expect(effectiveSeverity(overridden)).toBe('Low');
  });

  it('sorts by the score in use', () => {
    flags.cvssAdvanced = true;
    const a = lowered(critical('a', 1)); // 8.0
    const b = critical('b', 2); // 9.8
    expect(sortForReport([a, b]).map((f) => f.id)).toEqual(['b', 'a']);
  });

  it('ignores environmental metrics while the feature is off', () => {
    flags.cvssAdvanced = false;
    expect(findingCvss(lowered(critical('a', 1)))).toMatchObject({ kind: 'base', score: 9.8 });
    flags.cvssAdvanced = true;
  });

  it('labels the slide score as environmental and shows the modified metrics', () => {
    flags.cvssAdvanced = true;
    const base = slideTexts(critical('a', 1));
    expect(base).toContain('Base score');
    expect(base).toContain('9.8');
    const env = slideTexts({
      ...lowered(critical('a', 1)),
      cvssEnv: { CR: 'L', IR: 'L', AR: 'L', MC: 'L' },
    });
    expect(env).toContain('Env. score');
    expect(env).not.toContain('Base score');
  });

  it('writes the environmental score and full vector in Markdown', () => {
    flags.cvssAdvanced = true;
    const md = findingMarkdown(lowered(critical('a', 1)), [], 'en');
    expect(md).toContain(
      '(CVSS 3.1 environmental 8.0, `CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H/CR:L/IR:L/AR:L`)',
    );
  });
});
