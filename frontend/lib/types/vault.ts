// Mirrors backend/app/schemas/vault.py exactly. Keep in sync.

export type FileKind =
  | "folder"
  | "note"
  | "canvas"
  | "base"
  | "image"
  | "pdf"
  | "other";

export interface VaultEntry {
  name: string;
  path: string;
  type: FileKind;
  extension: string | null;
  size: number | null;
  modified: number | null;
  children: VaultEntry[] | null;
}

export interface VaultTreeResponse {
  root: VaultEntry;
}

export interface NoteResponse {
  path: string;
  name: string;
  type: FileKind;
  extension: string | null;
  content: string;
  size: number;
  modified: number;
  created: number;
}

export interface NoteUpdateRequest {
  content: string;
}

export interface NoteRenameRequest {
  name: string;
}
