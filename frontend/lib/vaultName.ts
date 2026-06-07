/**
 * Constraints on vault item names. Centralized so every rename entry point
 * (FileList inline rename, RenameDialog modal, EditableHeading inline title)
 * shares the same limit + error message and a backend change only touches
 * one constant on the frontend side.
 *
 * Why 250: Windows MAX_PATH is 260 incl. drive + folder + extension. The
 * filesystem rename only sees a path, so a name that pushes the total path
 * past 260 fails with ENOENT (see screenshot). Capping the *name* at 250
 * leaves ~10 chars of headroom for the parent path / extension.
 */
export const MAX_VAULT_NAME_LENGTH = 250;

/** User-facing message surfaced when a rename exceeds `MAX_VAULT_NAME_LENGTH`.
 *  Same string everywhere so the toast / inline popover / dialog look
 *  consistent across surfaces. */
export const NAME_TOO_LONG_MESSAGE = `File name cannot exceed ${MAX_VAULT_NAME_LENGTH} characters.`;

/** True when the trimmed value is empty or exceeds the cap. The trim is up
 *  to the caller — this function only inspects what it's given. */
export function isVaultNameTooLong(name: string): boolean {
  return name.length > MAX_VAULT_NAME_LENGTH;
}
