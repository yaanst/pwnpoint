import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Severity } from '../cvss/cvss31';
import { SEVERITIES, severityLabel } from '../findings/model';
import { listFindings } from '../findings/repository';
import { Errors } from '../storage/PassphraseFields';
import type { Vault } from '../storage/vault';
import { plural } from '../ui/plural';
import { SeverityBadge } from '../ui/SeverityBadge';
import { MAX_SCAN_BYTES, readScan, type Scan, ScanError } from './scan';
import { importIssues } from './scanRepository';

const sameTitle = (t: string) => t.trim().toLowerCase();

/** Picks which issues of a scanner's file become draft vulnerabilities of the current audit. */
export function ScanDialog(props: {
  vault: Vault;
  file: File;
  project: { id: string; name: string };
  onClose: (message?: string) => void;
}) {
  const { vault, file, project, onClose } = props;
  const ref = useRef<HTMLDialogElement>(null);
  const [scan, setScan] = useState<Scan | null>(null);
  const [known, setKnown] = useState<Set<string>>(new Set());
  const [least, setLeast] = useState<Severity>('Low');
  /** Issues whose tick differs from the default (ticked, unless already in the audit). */
  const [flipped, setFlipped] = useState<Set<string>>(new Set());
  const [recommendations, setRecommendations] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    ref.current?.showModal();
    void (async () => {
      try {
        if (file.size > MAX_SCAN_BYTES) throw new ScanError('This file is larger than 200 MB.');
        const have = await listFindings(vault, project.id);
        const read = readScan(new Uint8Array(await file.arrayBuffer()));
        setKnown(new Set(have.flatMap((f) => [sameTitle(f.title), f.scannerId ?? ''])));
        // Nothing but information: show it rather than an empty list.
        if (read.issues.every((i) => i.severity === 'None')) setLeast('None');
        setScan(read);
      } catch (e) {
        setError(e instanceof ScanError ? e.message : 'This file could not be read.');
      }
    })();
  }, []);

  const shown = useMemo(
    () =>
      (scan?.issues ?? []).filter(
        (i) => SEVERITIES.indexOf(i.severity) <= SEVERITIES.indexOf(least),
      ),
    [scan, least],
  );
  /** Already imported (even with another title since), or written by hand with this title. */
  const isKnown = (i: { key: string; title: string }) =>
    known.has(i.key) || known.has(sameTitle(i.title));
  const ticked = (i: { key: string; title: string }) => flipped.has(i.key) === isKnown(i);
  const picked = shown.filter(ticked);
  const tick = (keys: string[], on: boolean) =>
    setFlipped((old) => {
      const next = new Set(old);
      for (const i of shown) {
        if (!keys.includes(i.key)) continue;
        if (on === isKnown(i)) next.add(i.key);
        else next.delete(i.key);
      }
      return next;
    });

  const importNow = async () => {
    setBusy(true);
    try {
      const n = await importIssues(vault, project.id, picked, { recommendations });
      onClose(
        `Imported ${plural(n.findings, 'vulnerability', 'vulnerabilities')}` +
          (n.recommendations ? ` and ${plural(n.recommendations, 'recommendation')}` : '') +
          ' as drafts. Check each one before you validate it.',
      );
    } catch {
      setBusy(false);
      setError('The import stopped before the end. Check the list, then try again.');
    }
  };

  return (
    <dialog
      ref={ref}
      class="dialog import-dialog"
      aria-labelledby="scan-title"
      aria-busy={busy || (!scan && !error)}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <h2 id="scan-title">Import from a scanner</h2>
      {!scan && !error && <p role="status">Reading {file.name}…</p>}
      {error && <Errors id="scan-errors" errors={[error]} />}
      {!scan && error && (
        <div class="dialog-actions">
          <button type="button" onClick={() => onClose()}>
            Close
          </button>
        </div>
      )}
      {scan && (
        <>
          <p>
            <strong>{file.name}</strong> ({scan.tool}): {plural(scan.issues.length, 'issue')}. The
            ones you tick become draft vulnerabilities in <strong>{project.name}</strong>.
          </p>
          <div class="row">
            <label for="scan-least">Show</label>
            <select
              id="scan-least"
              value={least}
              onChange={(e) => setLeast(e.currentTarget.value as Severity)}
            >
              {SEVERITIES.map((s) => (
                <option key={s} value={s}>
                  {s === 'Critical'
                    ? 'Critical only'
                    : s === 'None'
                      ? 'Everything'
                      : `${severityLabel(s)} and above`}
                </option>
              ))}
            </select>
            <span class="muted" role="status" data-testid="scan-count">
              {picked.length} selected out of {shown.length}
              {shown.length < scan.issues.length &&
                ` (${scan.issues.length - shown.length} less severe not shown)`}
            </span>
          </div>
          <div class="table-scroll" tabIndex={0} role="region" aria-label="Issues found">
            <table class="import-table">
              <thead>
                <tr>
                  <th scope="col">
                    <input
                      type="checkbox"
                      aria-label="Select all"
                      checked={shown.length > 0 && picked.length === shown.length}
                      onChange={(e) =>
                        tick(
                          shown.map((i) => i.key),
                          e.currentTarget.checked,
                        )
                      }
                    />
                  </th>
                  <th scope="col">Issue</th>
                  <th scope="col">Severity</th>
                  <th scope="col">Found in</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((i) => (
                  <tr key={i.key}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Select ${i.title}`}
                        checked={ticked(i)}
                        onChange={(e) => tick([i.key], e.currentTarget.checked)}
                      />
                    </td>
                    <th scope="row">
                      {i.title}
                      {isKnown(i) && <span class="muted"> (already in this audit)</span>}
                    </th>
                    <td>
                      <SeverityBadge severity={i.severity} />
                    </td>
                    <td class="sample">
                      {i.assets.length === 1 ? i.assets[0] : plural(i.assets.length, 'place')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <label class="checkbox">
            <input
              type="checkbox"
              checked={recommendations}
              onChange={(e) => setRecommendations(e.currentTarget.checked)}
            />
            Also create a recommendation from each solution
          </label>
          <p class="hint">
            The scanner's output and severity go to the private notes. Without a CVSS 3 vector, the
            vulnerability is not rated yet.
          </p>
          <div class="dialog-actions">
            <button type="button" disabled={busy} onClick={() => onClose()}>
              Cancel
            </button>
            <button
              type="button"
              class="primary"
              disabled={busy || !picked.length}
              onClick={() => void importNow()}
            >
              {busy
                ? 'Importing…'
                : `Import ${plural(picked.length, 'vulnerability', 'vulnerabilities')}`}
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}

/** A button that picks a scanner's file and opens the dialog. */
export function ImportScanButton(props: {
  vault: Vault;
  project: { id: string; name: string };
  onImported: (message: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  return (
    <>
      <button
        type="button"
        title="Nessus (.nessus) or Burp Suite (issues as XML)"
        onClick={() => input.current?.click()}
      >
        From a scanner…
      </button>
      <input
        ref={input}
        type="file"
        accept=".nessus,.xml"
        hidden
        data-testid="scan-file"
        onChange={(e) => {
          const chosen = e.currentTarget.files?.[0] ?? null;
          e.currentTarget.value = '';
          setFile(chosen);
        }}
      />
      {file && (
        <ScanDialog
          key={`${file.name}-${file.lastModified}`}
          vault={props.vault}
          file={file}
          project={props.project}
          onClose={(message) => {
            setFile(null);
            if (message) props.onImported(message);
          }}
        />
      )}
    </>
  );
}
