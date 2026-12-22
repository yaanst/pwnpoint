import { useState } from 'preact/hooks';
import { SaveToLibraryDialog } from '../library/SaveToLibraryDialog';
import type { Recommendation } from '../recommendations/model';
import { listRecommendations } from '../recommendations/repository';
import type { Vault } from '../storage/vault';
import { setAuditMessage } from '../ui/audits';
import type { Finding } from './model';

/** Keeps a vulnerability's write-up for the next audits. */
export function SaveToLibraryButton({ vault, finding }: { vault: Vault; finding: Finding }) {
  const [recs, setRecs] = useState<Recommendation[] | null>(null);
  return (
    <>
      <button
        type="button"
        disabled={!finding.title.trim()}
        title={finding.title.trim() ? undefined : 'Give it a title first'}
        onClick={() =>
          void listRecommendations(vault, finding.projectId).then((all) =>
            setRecs(all.filter((r) => r.findingIds.includes(finding.id))),
          )
        }
      >
        Save to library…
      </button>
      {recs && (
        <SaveToLibraryDialog
          vault={vault}
          finding={finding}
          recommendations={recs}
          onClose={(message) => {
            setRecs(null);
            if (message) setAuditMessage(message);
          }}
        />
      )}
    </>
  );
}
