import type { Finding } from '../findings/model';
import { trackSave } from '../findings/pendingSaves';
import { createFinding, saveFinding } from '../findings/repository';
import { createRecommendation, saveRecommendation } from '../recommendations/repository';
import type { Vault } from '../storage/vault';
import { type ScanIssue, solutionTitle } from './scan';

/**
 * Adds scanner issues to an audit as draft vulnerabilities. With `recommendations`, each
 * different solution becomes one action, linked to every vulnerability it fixes.
 */
export const importIssues = (
  vault: Vault,
  projectId: string,
  issues: ScanIssue[],
  options: { recommendations: boolean },
): Promise<{ findings: number; recommendations: number }> =>
  trackSave(
    (async () => {
      const bySolution = new Map<string, { title: string; findingIds: string[] }>();
      for (const issue of issues) {
        const created = await createFinding(vault, projectId);
        const f: Finding = {
          ...created,
          title: issue.title,
          description: issue.description,
          assets: issue.assets,
          references: issue.references,
          notes: issue.notes,
          scannerId: issue.key,
          ...(issue.cvss ? { cvss: issue.cvss, cvssRated: true } : {}),
        };
        await saveFinding(vault, f);
        if (!options.recommendations || !issue.solution) continue;
        const same = bySolution.get(issue.solution);
        if (same) same.findingIds.push(f.id);
        else {
          bySolution.set(issue.solution, {
            title: solutionTitle(issue.solution, issue.title),
            findingIds: [f.id],
          });
        }
      }
      for (const [description, { title, findingIds }] of bySolution) {
        const r = await createRecommendation(vault, projectId, { findingIds });
        await saveRecommendation(vault, { ...r, title, description });
      }
      return { findings: issues.length, recommendations: bySolution.size };
    })(),
  );
