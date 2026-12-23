import { useState } from 'preact/hooks';
import { canvasToPng, decodeImages, renderSlideToCanvas } from '../export/canvas';
import { copyPng, copyText, downloadBlob, safeFileName } from '../export/collect';
import { scenarioMarkdown } from '../export/markdown';
import { type Finding, findingRef, type Project } from '../findings/model';
import { type Recommendation, recommendationRef } from '../recommendations/model';
import { type Scenario, scenarioRef } from '../scenarios/model';
import type { Slide, SlideElement } from '../slides/layout';
import { SlideSvg } from '../slides/SlideSvg';
import type { Vault } from '../storage/vault';
import { type ReportDeck, type ReportKind, slidesOf } from './deck';
import { reportFindingMarkdown, slidesPptx } from './exportReport';
import { KindSwitch } from './KindSwitch';
import { hasRetest } from './retest';
import { type Edited, type ReportData, useReportDeck } from './useReportDeck';

type Kind = 'finding' | 'scenario' | 'recommendation';
type Record<K extends Kind> = {
  finding: Finding;
  scenario: Scenario;
  recommendation: Recommendation;
}[K];
type Action = 'pptx' | 'png' | 'copy-png' | 'markdown';

const lineOf = (e: SlideElement) =>
  e.kind === 'text' && e.role === 'cell'
    ? e.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join(' ')
    : '';

/** The action plan slide with a frame around the recommendation's row, or null without it. */
function withRowMarked(slide: Slide, ref: string, colour: string): Slide | null {
  // A table row is a rect and a text for each of its three cells.
  const at = slide.elements.findIndex((e) => lineOf(e) === ref);
  const cells = [at - 1, at + 1, at + 3].map((i) => slide.elements[i]);
  const [first, , last] = cells;
  if (at < 1 || first?.kind !== 'rect' || last?.kind !== 'rect') return null;
  const w = last.x + last.w - first.x;
  const frame: SlideElement = { ...first, w, fill: 'none', stroke: colour, strokePt: 3 };
  return { ...slide, elements: [...slide.elements, frame] };
}

/** The slides of the deck that show the record. */
function pagesOf(kind: Kind, deck: ReportDeck, id: string, record: Edited) {
  if (kind !== 'recommendation') return slidesOf(deck, kind, id);
  const ref = record.recommendation && recommendationRef(record.recommendation);
  if (!ref) return [];
  const accent = deck.theme.severity.High.bg;
  return slidesOf(deck, 'plan').flatMap(({ slide, page }) => {
    const marked = withRowMarked(slide, ref, accent);
    return marked ? [{ slide: marked, page }] : [];
  });
}

/**
 * What a record looks like in the report: its slides taken from the report deck, with their
 * number there, what does not fit, and the exports of these same slides.
 */
export function EntityPreview<K extends Kind>(props: {
  vault: Vault;
  project: Project | null | undefined;
  kind: K;
  id: string;
  /** The editor's current state of the record. */
  edited: Record<K>;
}) {
  const { vault, project, kind, id } = props;
  const record = { [kind]: props.edited } as Edited;
  const [wanted, setWanted] = useState<ReportKind>('audit');
  const f = record.finding;
  // A draft is shown as if it were in the report, like its slides.
  const retested = !!f && hasRetest([{ ...f, status: 'validated' }]);
  const shownKind = retested ? wanted : 'audit';
  const report = useReportDeck(vault, project, record, shownKind);
  const [index, setIndex] = useState(0);
  const pages = report ? pagesOf(kind, report.deck, id, record) : [];
  const at = Math.min(index, Math.max(0, pages.length - 1));
  const shown = pages[at];
  const several = pages.length > 1;
  const name =
    record.finding?.title || record.scenario?.title || record.recommendation?.title || '';
  const label =
    kind === 'scenario'
      ? `Scenario slide ${at + 1} of ${pages.length}: ${name || 'untitled'}`
      : kind === 'recommendation'
        ? `Action plan slide with ${name || 'this recommendation'}`
        : `Slide preview of ${name || 'this vulnerability'}` +
          (several ? ` (${at + 1} of ${pages.length})` : '');
  const warnings =
    kind === 'recommendation'
      ? []
      : pages.flatMap(({ slide }, i) =>
          slide.warnings.map((w) => (several ? `Slide ${i + 1} of ${pages.length}: ${w}` : w)),
        );

  return (
    <section class="slide-preview" aria-labelledby="slide-preview-title">
      <h3 id="slide-preview-title">Slide preview</h3>
      {retested && (
        <KindSwitch
          kind={shownKind}
          onChange={(next) => {
            setWanted(next);
            setIndex(0);
          }}
        />
      )}
      {!report ? (
        <p aria-busy="true">Loading…</p>
      ) : !shown ? (
        <p class="muted">
          {shownKind === 'retest'
            ? 'Fixed, and nothing more to say: it is only in the table of the results.'
            : 'No slide of the report shows this record.'}
        </p>
      ) : (
        <>
          <div class="row spread slide-position">
            <span class="muted small-text" data-testid="slide-position">
              {report.draft
                ? 'Draft: not in the report'
                : `Slide ${shown.page} in the ${shownKind === 'retest' ? 'retest ' : ''}report`}
              {several ? ` (${at + 1} of ${pages.length})` : ''}
            </span>
            {several && (
              <span class="row">
                <button
                  type="button"
                  class="small"
                  aria-label="Previous slide"
                  disabled={at === 0}
                  onClick={() => setIndex(at - 1)}
                >
                  ←
                </button>
                <button
                  type="button"
                  class="small"
                  aria-label="Next slide"
                  disabled={at === pages.length - 1}
                  onClick={() => setIndex(at + 1)}
                >
                  →
                </button>
              </span>
            )}
          </div>
          <div class="slide-frame">
            <SlideSvg slide={shown.slide} images={report.urls} label={label} />
          </div>
          {kind !== 'recommendation' && (
            <div role="status" data-testid="slide-warnings">
              {warnings.length > 0 ? (
                <ul class="todo slide-warnings">
                  {warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              ) : (
                <p class="muted small-text">Everything fits on the slide{several ? 's' : ''}.</p>
              )}
            </div>
          )}
          {kind !== 'recommendation' && project && (
            <EntityExport
              report={report}
              project={project}
              record={record}
              kind={kind}
              id={id}
              at={at}
              several={several}
            />
          )}
        </>
      )}
    </section>
  );
}

function EntityExport(props: {
  report: ReportData;
  project: Project;
  record: Edited;
  kind: Kind;
  id: string;
  /** The slide shown: the one "Copy PNG" copies. */
  at: number;
  several: boolean;
}) {
  const { report, project, record, kind, id, at, several } = props;
  const [busy, setBusy] = useState<Action | null>(null);
  const [status, setStatus] = useState('');

  const run = async (action: Action) => {
    setBusy(action);
    setStatus('');
    try {
      const { finding: f, scenario: s } = record;
      const ref = f ? findingRef(f) : s ? scenarioRef(s) : '';
      const title = (f ?? s)?.title ?? '';
      const base = safeFileName(`${ref}-${title}`, ref);
      if (action === 'markdown') {
        const byId = new Map(report.findings.map((x) => [x.id, x]));
        await copyText(
          f
            ? reportFindingMarkdown(f, report, project)
            : s
              ? scenarioMarkdown(s, byId, report.theme.language, 2, report.recommendations)
              : '',
        );
        setStatus('Markdown copied to the clipboard.');
        return;
      }
      // Built again now, so that an export right after typing has the last words.
      const slides = pagesOf(kind, report.fresh(), id, record).map((p) => p.slide);
      if (action === 'pptx') {
        downloadBlob(slidesPptx(slides, report, `${ref} ${title}`.trim()), `${base}.pptx`);
        setStatus('PowerPoint file downloaded.');
        return;
      }
      const images = await decodeImages(report.bytes);
      const png = (slide: Slide) => canvasToPng(renderSlideToCanvas(slide, images));
      if (action === 'copy-png') {
        const slide = slides[Math.min(at, slides.length - 1)];
        if (slide) await copyPng(await png(slide));
        setStatus('Slide image copied to the clipboard.');
        return;
      }
      for (const [i, slide] of slides.entries()) {
        const suffix = slides.length > 1 ? `-${i + 1}` : '';
        downloadBlob(await png(slide), `${base}${suffix}.png`);
      }
      setStatus(
        slides.length > 1
          ? `${slides.length} PNG files downloaded (one per slide).`
          : 'PNG downloaded.',
      );
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Export failed.');
    } finally {
      setBusy(null);
    }
  };
  const button = (action: Action, text: string) => (
    <button
      type="button"
      class="small"
      disabled={busy !== null}
      aria-busy={busy === action}
      onClick={() => void run(action)}
    >
      {text}
    </button>
  );

  return (
    <div
      class="export-bar"
      role="group"
      aria-label={kind === 'scenario' ? 'Export this scenario' : 'Export this vulnerability'}
    >
      <div class="row">
        {button('pptx', 'Download .pptx')}
        {button('png', several ? 'Download PNGs' : 'Download PNG')}
        {button('copy-png', 'Copy PNG')}
        {button('markdown', 'Copy Markdown')}
      </div>
      <p class="muted small-text" role="status" data-testid="export-status">
        {status}
      </p>
    </div>
  );
}
