import { plural } from '../ui/plural';
import {
  type Difference,
  type MergeOutcome,
  nothingToMerge,
  type RecordName,
  type Side,
} from './merge';

const KIND_LABELS = {
  finding: 'vulnerability',
  scenario: 'scenario',
  recommendation: 'recommendation',
} as const;

const when = (time: number) => new Date(time).toLocaleString();

/** What a merge would change, record by record. The auditor picks between two versions. */
export function MergeReview(p: {
  auditName: string;
  outcome: MergeOutcome;
  onChoose: (ids: string[], use: Side) => void;
  onBack: () => void;
  onMerge: () => void;
}) {
  const { outcome: o } = p;
  const nothing = nothingToMerge(o) && !o.differences.length;
  const allIds = o.differences.map((d) => d.id);
  return (
    <div class="stack">
      {nothing ? (
        <p>
          <strong>{p.auditName}</strong> already has everything in this file.
        </p>
      ) : (
        <p>
          The file is added to <strong>{p.auditName}</strong>. What is only in this browser stays.
        </p>
      )}

      {o.differences.length > 0 && (
        <section aria-labelledby="merge-differences" data-testid="merge-differences">
          <h3 id="merge-differences">
            Different in the two versions ({o.differences.length}): choose which one to keep
          </h3>
          <p class="hint">
            The most recent version is chosen. The other one is lost, so check both when they
            matter.
          </p>
          {o.differences.length > 1 && (
            <div class="row">
              <button type="button" class="small" onClick={() => p.onChoose(allIds, 'local')}>
                Keep all from this browser
              </button>
              <button type="button" class="small" onClick={() => p.onChoose(allIds, 'file')}>
                Take all from the file
              </button>
            </div>
          )}
          <ul class="merge-list">
            {o.differences.map((d) => (
              <DifferenceRow key={d.id} d={d} onChoose={(use) => p.onChoose([d.id], use)} />
            ))}
          </ul>
        </section>
      )}

      <Records title="Added" list={o.added} />
      <Records
        title="Deleted"
        list={o.removed}
        hint="Deleted in the file's version, and not changed here since."
      />
      {o.renumbered.length > 0 && (
        <section>
          <h3>New references ({o.renumbered.length})</h3>
          <p class="hint">Both versions used the same reference for different items.</p>
          <ul class="merge-list">
            {o.renumbered.map((r) => (
              <li key={r.to}>
                {r.from} → <strong>{r.to}</strong> {r.title}
              </li>
            ))}
          </ul>
        </section>
      )}
      {(o.images.added > 0 || o.images.updated > 0 || o.images.removed > 0) && (
        <p>
          Screenshots: {o.images.added} added, {o.images.updated} replaced by a more recent version,{' '}
          {o.images.removed} deleted.
        </p>
      )}
      {o.checkImages.length > 0 && (
        <p class="warning">
          ⚠️ Screenshots of {o.checkImages.join(', ')} were redacted or cropped in both versions.
          Only the latest edit is kept: check that nothing hidden shows again.
        </p>
      )}
      {o.joinedLists.length > 0 && (
        <section aria-labelledby="merge-lists">
          <h3 id="merge-lists">Added to the audit details</h3>
          <p class="hint">
            Only in the file. A line reworded or deleted in one version comes back next to the
            other: check the audit details after the merge.
          </p>
          <ul class="merge-list">
            {o.joinedLists.map((l) => (
              <li key={l.name}>
                <strong>{l.name}</strong>: {l.lines.join(' · ')}
              </li>
            ))}
          </ul>
        </section>
      )}
      {o.keptDetails.length > 0 && (
        <p>
          Audit details that differ stay as they are in this browser: {o.keptDetails.join(', ')}.
        </p>
      )}
      <div class="dialog-actions">
        <button type="button" onClick={p.onBack}>
          Back
        </button>
        <button type="button" class="primary" onClick={p.onMerge}>
          {nothing ? 'Close' : 'Merge'}
        </button>
      </div>
    </div>
  );
}

function DifferenceRow({ d, onChoose }: { d: Difference; onChoose: (use: Side) => void }) {
  const newest = d.localAt === d.fileAt ? null : d.fileAt > d.localAt ? 'file' : 'local';
  const option = (use: Side, label: string, at: number) => (
    <label class="checkbox">
      <input
        type="radio"
        name={`merge-${d.id}`}
        checked={d.use === use}
        onChange={() => onChoose(use)}
      />
      <span>
        {label}, changed {when(at)}
        {newest === use && ' (most recent)'}
      </span>
    </label>
  );
  return (
    <li>
      <fieldset>
        <legend>
          {d.ref} {d.title || `Untitled ${KIND_LABELS[d.kind]}`}
        </legend>
        <p class="muted small-text">Different: {d.fields.join(', ')}</p>
        {option('local', 'This browser', d.localAt)}
        {option('file', 'The file', d.fileAt)}
      </fieldset>
    </li>
  );
}

function Records({ title, list, hint }: { title: string; list: RecordName[]; hint?: string }) {
  if (!list.length) return null;
  return (
    <section>
      <h3>
        {title} ({list.length})
      </h3>
      {hint && <p class="hint">{hint}</p>}
      <ul class="merge-list">
        {list.map((r) => (
          <li key={r.id}>
            <strong>{r.ref}</strong> {r.title || `Untitled ${KIND_LABELS[r.kind]}`}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** One line saying what the merge did. */
export function mergedMessage(name: string, o: MergeOutcome): string {
  const taken = o.differences.filter((d) => d.use === 'file').length;
  const parts = [
    o.added.length && `${plural(o.added.length, 'item')} added`,
    taken && `${taken} updated`,
    o.removed.length && `${o.removed.length} deleted`,
    o.images.added && `${plural(o.images.added, 'screenshot')} added`,
    o.images.updated && `${plural(o.images.updated, 'screenshot')} updated`,
    o.images.removed && `${plural(o.images.removed, 'screenshot')} deleted`,
  ].filter(Boolean);
  return `File merged into ${name}: ${parts.join(', ') || 'nothing new'}.`;
}
