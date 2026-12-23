import { ConfirmDialog } from '../ui/ConfirmDialog';
import type { LibraryEntry } from './model';

export function DeleteEntryDialog(props: {
  entry: LibraryEntry;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <ConfirmDialog
      title="Delete this library entry?"
      confirmLabel="Delete entry"
      danger
      onConfirm={props.onConfirm}
      onCancel={props.onCancel}
    >
      <p>
        <strong>{props.entry.title || 'Untitled entry'}</strong> will be deleted from the library.
        Vulnerabilities already created from it are kept. This cannot be undone.
      </p>
    </ConfirmDialog>
  );
}
