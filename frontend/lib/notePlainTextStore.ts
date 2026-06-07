// Sibling of `noteDraftStore` that carries the *rendered* plain-text of the
// active note (what the user actually sees in the editor) rather than its
// markdown serialization. Counts (words / characters in the status bar) use
// this so Enter-after-text immediately bumps the character count: the
// markdown serializer drops trailing empty paragraphs, but
// `editor.getText({ blockSeparator: "\n" })` keeps them as newlines — which
// matches what the user counts visually and what Obsidian shows.

type Listener = () => void;

class NotePlainTextStore {
  private texts = new Map<number, string>();
  private listeners = new Set<Listener>();

  get(id: number): string | undefined {
    return this.texts.get(id);
  }

  set(id: number, text: string): void {
    if (this.texts.get(id) === text) return;
    this.texts.set(id, text);
    this.listeners.forEach((l) => l());
  }

  clear(id: number): void {
    if (!this.texts.has(id)) return;
    this.texts.delete(id);
    this.listeners.forEach((l) => l());
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export const notePlainTextStore = new NotePlainTextStore();
