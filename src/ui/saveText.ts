import type { SaveStatus } from '../findings/useAutosave';

/** What every editor says about its autosave. */
export const SAVE_TEXT: Record<SaveStatus, string> = {
  saved: 'All changes saved',
  unsaved: 'Unsaved changes…',
  saving: 'Saving…',
  error: 'Could not save. Your changes are still on screen; try again.',
};
