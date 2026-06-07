import useSWR, { useSWRConfig } from "swr";
import useSWRMutation from "swr/mutation";

import { fetcher, mutationFetcher } from "@/lib/fetcher";
import type {
  NoteRenameRequest,
  NoteResponse,
  NoteUpdateRequest,
} from "@/lib/types/vault";

const fileKey = (path: string): string =>
  `/api/v1/vault/file?path=${encodeURIComponent(path)}`;

const renameKey = (path: string): string =>
  `/api/v1/vault/rename?path=${encodeURIComponent(path)}`;

const TREE_KEY = "/api/v1/vault/tree";

// Bind HTTP method into the mutationFetcher so each useSWRMutation only needs
// to pass its body as `arg`.
const putFetcher = <T, TArg>(
  url: string,
  opts: { arg: TArg },
): Promise<T> => mutationFetcher<T, TArg>(url, opts, "PUT");

const postFetcher = <T, TArg>(
  url: string,
  opts: { arg: TArg },
): Promise<T> => mutationFetcher<T, TArg>(url, opts, "POST");

interface UseNoteResult {
  note: NoteResponse | undefined;
  error: unknown;
  isLoading: boolean;
  save: (content: string) => Promise<NoteResponse | undefined>;
  rename: (newName: string) => Promise<NoteResponse | undefined>;
  isSaving: boolean;
  isRenaming: boolean;
}

export const useNote = (path: string | null): UseNoteResult => {
  const key = path ? fileKey(path) : null;
  const { data, error, isLoading, mutate } = useSWR<NoteResponse>(key, fetcher);
  const { mutate: globalMutate } = useSWRConfig();

  const { trigger: triggerSave, isMutating: isSaving } = useSWRMutation<
    NoteResponse,
    Error,
    string | null,
    NoteUpdateRequest
  >(key, putFetcher);

  const { trigger: triggerRename, isMutating: isRenaming } = useSWRMutation<
    NoteResponse,
    Error,
    string | null,
    NoteRenameRequest
  >(path ? renameKey(path) : null, postFetcher);

  const save = async (
    content: string,
  ): Promise<NoteResponse | undefined> => {
    if (!key) return;
    const next = await triggerSave({ content });
    if (next) await mutate(next, { revalidate: false });
    return next;
  };

  const rename = async (
    newName: string,
  ): Promise<NoteResponse | undefined> => {
    if (!path) return;
    const next = await triggerRename({ name: newName });
    if (!next) return;
    // Move the cached entry from the old key to the new one, then refresh the
    // tree so the sidebar reflects the rename.
    await globalMutate(fileKey(next.path), next, { revalidate: false });
    await globalMutate(TREE_KEY);
    return next;
  };

  return {
    note: data,
    error,
    isLoading,
    save,
    rename,
    isSaving,
    isRenaming,
  };
};
