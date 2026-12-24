import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { CheckList } from '../audit/CheckList';
import { StartScreen } from '../audit/StartScreen';
import { copyText, downloadBlob } from '../export/collect';
import type { Project } from '../findings/model';
import type { Slide } from '../slides/layout';
import { SlideSvg } from '../slides/SlideSvg';
import type { Vault } from '../storage/vault';
import { setAuditMessage, useAudits } from '../ui/audits';
import { PageHeader } from '../ui/PageHeader';
import { plural } from '../ui/plural';
import { findingHref, scenarioHref } from '../ui/router';
import type { ReportKind } from './deck';
import { reportMarkdown, reportPptx, retestMarkdown } from './exportReport';
import { KindSwitch } from './KindSwitch';
import { hasRetest } from './retest';
import { reportChecks } from './checks';
import { type ReportData, useReportDeck } from './useReportDeck';

/** The report of the current audit: what is left to do, every slide as exported, the export. */
export function ReportPage({ vault }: { vault: Vault }) {
  const { projects, project } = useAudits(vault);
  if (!projects) return <p aria-busy="true">Loading…</p>;
  if (!project) return <StartScreen vault={vault} />;
  return <Report key={project.id} vault={vault} project={project} />;
}

/** The report last shown, kept while the app is open (back from an editor). */
let lastKind: { projectId: string; kind: ReportKind } | null = null;

function Report({ vault, project }: { vault: Vault; project: Project }) {
  const [wanted, setWanted] = useState<ReportKind>(
    lastKind?.projectId === project.id ? lastKind.kind : 'audit',
  );
  const [retested, setRetested] = useState(false);
  const kind = retested ? wanted : 'audit';
  const report = useReportDeck(vault, project, undefined, kind);
  const anyRetest = !!report && hasRetest(report.findings);
  useEffect(() => setRetested(anyRetest), [anyRetest]);
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const slides = report?.deck.slides ?? [];
  const index = Math.min(at, Math.max(0, slides.length - 1));
  // Only this page lays the slides out, so only it knows what does not fit.
  const checks = report
    ? reportChecks({
        kind,
        project,
        findings: report.findings,
        scenarios: report.scenarios,
        recommendations: report.recommendations,
        evidenceCounts: new Map([...report.evidence].map(([id, list]) => [id, list.length])),
        deck: report.deck,
      })
    : [];
  const blockers = checks.filter((c) => c.level === 'blocker').length;
  const drafts = report?.findings.filter((f) => f.status === 'draft').length ?? 0;

  const run = (action: (r: ReportData) => Promise<void> | void) => async () => {
    if (!report) return;
    setBusy(true);
    setError('');
    try {
      await action(report);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The report could not be exported.');
    } finally {
      setBusy(false);
    }
  };
  const markdown = kind === 'retest' ? retestMarkdown : reportMarkdown;
  const exportPptx = run((r) => {
    const file = reportPptx(r, project, kind);
    downloadBlob(file.blob, file.fileName);
    setAuditMessage(
      `${kind === 'retest' ? 'Retest report' : 'Report'} exported: ${plural(file.slides, 'slide')}.` +
        (drafts
          ? ` ${plural(drafts, 'draft vulnerability was', 'draft vulnerabilities were')} left out.`
          : ''),
    );
  });

  return (
    <section aria-labelledby="report-title">
      <PageHeader
        id="report-title"
        title="Report"
        summary={
          report
            ? `${plural(slides.length, 'slide')}, exactly as they are exported.${kind === 'retest' ? ' Only what the retest changed: results, scenarios still possible, actions left.' : ''} For a PDF, export the slides and save them as PDF from PowerPoint.`
            : 'Preparing the slides…'
        }
        actions={
          <>
            <button
              type="button"
              class="quiet"
              disabled={!report || busy}
              onClick={run(async (r) => {
                await copyText(markdown(r, project).text);
                setAuditMessage('Report copied as Markdown.');
              })}
            >
              Copy Markdown
            </button>
            <button
              type="button"
              disabled={!report || busy}
              onClick={run((r) => {
                const file = markdown(r, project);
                downloadBlob(new Blob([file.text], { type: 'text/markdown' }), file.fileName);
              })}
            >
              Download Markdown
            </button>
            <button type="button" class="primary" disabled={!report || busy} onClick={exportPptx}>
              {busy
                ? 'Exporting…'
                : kind === 'retest'
                  ? 'Export retest report (.pptx)'
                  : 'Export report (.pptx)'}
            </button>
          </>
        }
      />
      {retested && (
        <KindSwitch
          kind={kind}
          onChange={(next) => {
            lastKind = { projectId: project.id, kind: next };
            setWanted(next);
            setAt(0);
          }}
        />
      )}
      <div role="alert">{error && <p class="notice error">{error}</p>}</div>

      {checks.length > 0 && (
        <details class="notice" data-testid="report-problems">
          <summary>
            <strong>{plural(checks.length, 'point')} to check before you export</strong>
            {blockers > 0 && `, ${blockers} to fix first`}
            {drafts > 0 &&
              ` · ${plural(drafts, 'draft vulnerability is', 'draft vulnerabilities are')} not in the report`}
          </summary>
          <CheckList
            checks={checks}
            here="#/report"
            action={(c) => {
              const n = /^slide:(\d+):/.exec(c.id)?.[1];
              return (
                n && (
                  <button type="button" class="link" onClick={() => setAt(Number(n) - 1)}>
                    Show slide {n}
                  </button>
                )
              );
            }}
          />
        </details>
      )}

      {report ? (
        <Viewer slides={slides} urls={report.urls} index={index} onIndex={setAt} />
      ) : (
        <p aria-busy="true">Loading…</p>
      )}
    </section>
  );
}

/** One large slide, and every slide as a thumbnail to jump to. Arrow keys move along. */
function Viewer(props: {
  slides: Slide[];
  urls: Record<string, string>;
  index: number;
  onIndex: (i: number) => void;
}) {
  const { slides, urls, index, onIndex } = props;
  const rail = useRef<HTMLDivElement>(null);
  const slide = slides[index];
  const thumbs = useMemo(
    () =>
      slides.map((s, i) => (
        <SlideSvg key={i} slide={s} images={urls} label={`Slide ${i + 1}`} showOverflow={false} />
      )),
    [slides, urls],
  );
  useEffect(() => {
    rail.current
      ?.querySelector('[aria-current="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [index]);
  if (!slide) return null;
  const go = (i: number) => onIndex(Math.max(0, Math.min(slides.length - 1, i)));
  const edit =
    slide.source?.kind === 'finding' && slide.source.id
      ? { href: findingHref(slide.source.id), label: 'Edit this vulnerability' }
      : slide.source?.kind === 'scenario' && slide.source.id
        ? { href: scenarioHref(slide.source.id), label: 'Edit this scenario' }
        : ['details', 'summary', 'retest'].includes(slide.source?.kind ?? '')
          ? { href: '#/audit', label: 'Edit the audit details' }
          : slide.source?.kind === 'plan'
            ? { href: '#/recommendations', label: 'Edit the recommendations' }
            : null;

  return (
    <div
      class="report-viewer"
      onKeyDown={(e) => {
        const step = { ArrowRight: 1, PageDown: 1, ArrowLeft: -1, PageUp: -1 }[e.key];
        if (!step) return;
        e.preventDefault();
        go(index + step);
      }}
    >
      <div class="report-rail" ref={rail}>
        <ol aria-label="Report slides">
          {slides.map((s, i) => (
            <li key={i}>
              {thumbs[i]}
              <button
                type="button"
                aria-current={i === index ? 'true' : undefined}
                onClick={() => go(i)}
              >
                {i + 1}. {s.title}
              </button>
            </li>
          ))}
        </ol>
      </div>
      <div class="report-stage" role="group" aria-label="Slide shown">
        <div class="slide-tray">
          <div class="slide-frame" data-testid="report-slide">
            <SlideSvg slide={slide} images={urls} label={`Slide ${index + 1}: ${slide.title}`} />
          </div>
        </div>
        <div class="row stage-bar">
          <span class="row">
            <button type="button" disabled={index === 0} onClick={() => go(index - 1)}>
              Previous
            </button>
            <button
              type="button"
              disabled={index === slides.length - 1}
              onClick={() => go(index + 1)}
            >
              Next
            </button>
          </span>
          <span role="status">
            Slide {index + 1} of {slides.length}
          </span>
          <span>{edit && <a href={edit.href}>{edit.label}</a>}</span>
        </div>
      </div>
    </div>
  );
}
