// Shared file-name validation. Used by the RenameDialog (right-click
// rename), FileList's inline rename row, and EditableHeading (inline
// title rename in the editor) so all surfaces reject the same illegal
// characters with the same error message.
//
// Character set mirrors Obsidian's own rename dialog, which mirrors
// Windows filesystem restrictions (`* " \ / < > : | ?`). Avoid these in
// vault file names regardless of host OS — keeps notes portable.

export const FORBIDDEN_NAME_RE = /[*"\\/<>:|?]/;

export const FORBIDDEN_NAME_MSG =
  'File name cannot contain any of these characters: * " \\ / < > : | ?';

export const EMPTY_NAME_MSG = "File name cannot be empty.";

/** Returns the error message describing why `name` is invalid, or null when
 *  the name passes all checks. Order matters: empty is checked first so a
 *  whitespace-only string surfaces the "empty" message instead of slipping
 *  through to the forbidden-char check (which would say nothing was wrong).
 *  Both messages render in the same coral popover the three rename surfaces
 *  share, so callers don't need to distinguish — they just display whatever
 *  string this returns. */
export function validateFileName(name: string): string | null {
  if (!name.trim()) return EMPTY_NAME_MSG;
  if (FORBIDDEN_NAME_RE.test(name)) return FORBIDDEN_NAME_MSG;
  return null;
}
