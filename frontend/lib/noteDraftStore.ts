// In-memory pub/sub store keyed by vault item id. The EditorPane writes to it
// on every keystroke so subscribers (e.g. the Outline panel) see unsaved drafts
// without waiting for autosave to round-trip through the server. The SWR cache
// for `/api/vault/items/{id}` continues to hold the last-saved content as a
// fallback for consumers that read while the editor is not mounted.

type Listener = () => void;

class NoteDraftStore {
  private drafts = new Map<number, string>();
  private listeners = new Set<Listener>();

  get(id: number): string | undefined {
    return this.drafts.get(id);
  }

  set(id: number, content: string): void {
    if (this.drafts.get(id) === content) return;
    this.drafts.set(id, content);
    this.listeners.forEach((l) => l());
  }

  clear(id: number): void {
    if (!this.drafts.has(id)) return;
    this.drafts.delete(id);
    this.listeners.forEach((l) => l());
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export const noteDraftStore = new NoteDraftStore();
