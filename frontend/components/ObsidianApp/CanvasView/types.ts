// JSONCanvas v1.0 document shape — kept binary-compatible with Obsidian's
// `.canvas` files so vaults stay portable. We model the full spec (text,
// file, link, group node kinds plus edge label/color/fromEnd/toEnd) and
// round-trip unknown fields verbatim so files written by Obsidian itself
// don't lose data after a save here.

export type CardSide = "top" | "right" | "bottom" | "left";

export type EdgeEnd = "none" | "arrow";

// Color values per spec: preset id "1".."6" OR a hex string like "#FF0000".
export type CanvasColor = string;

export type BaseNode = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color?: CanvasColor;
};

export type TextNode = BaseNode & {
  type: "text";
  text: string;
};

export type FileNode = BaseNode & {
  type: "file";
  file: string;
  subpath?: string;
};

export type LinkNode = BaseNode & {
  type: "link";
  url: string;
};

export type GroupNode = BaseNode & {
  type: "group";
  label?: string;
  background?: string;
  backgroundStyle?: "cover" | "ratio" | "repeat";
};

export type CanvasNode = TextNode | FileNode | LinkNode | GroupNode;

export type CanvasEdge = {
  id: string;
  fromNode: string;
  toNode: string;
  fromSide?: CardSide;
  toSide?: CardSide;
  fromEnd?: EdgeEnd;
  toEnd?: EdgeEnd;
  label?: string;
  color?: CanvasColor;
};

export type CanvasDoc = {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
};

export type CanvasView = {
  tx: number;
  ty: number;
  scale: number;
};

export const EMPTY_DOC: CanvasDoc = { nodes: [], edges: [] };

// Factory ensures every empty-doc instance owns its own arrays. Spreading
// `EMPTY_DOC` would share the inner `nodes`/`edges` references — safe today,
// but a future direct mutation (e.g. `doc.nodes.push(...)`) would leak across
// all callers.
function makeEmptyDoc(): CanvasDoc {
  return { nodes: [], edges: [] };
}

const NODE_TYPES = new Set(["text", "file", "link", "group"]);
const SIDES = new Set<CardSide>(["top", "right", "bottom", "left"]);

// Symbol-keyed bag of unknown fields we didn't model. Non-enumerable so it
// won't accidentally leak through JSON.stringify or `Object.entries`; we
// merge them back in `serializeCanvas` so files written by Obsidian (or a
// future spec rev) round-trip without losing data.
const EXTRAS = Symbol("canvas-extras");

const KNOWN_NODE_KEYS = new Set([
  "id",
  "type",
  "x",
  "y",
  "width",
  "height",
  "color",
  // text
  "text",
  // file
  "file",
  "subpath",
  // link
  "url",
  // group
  "label",
  "background",
  "backgroundStyle",
]);

const KNOWN_EDGE_KEYS = new Set([
  "id",
  "fromNode",
  "toNode",
  "fromSide",
  "toSide",
  "fromEnd",
  "toEnd",
  "label",
  "color",
]);

function collectExtras(
  raw: Record<string, unknown>,
  known: ReadonlySet<string>,
): Record<string, unknown> | undefined {
  let extras: Record<string, unknown> | undefined;
  for (const [k, v] of Object.entries(raw)) {
    if (known.has(k)) continue;
    if (extras === undefined) extras = {};
    extras[k] = v;
  }
  return extras;
}

function attachExtras<T extends object>(
  obj: T,
  extras: Record<string, unknown> | undefined,
): T {
  if (extras === undefined) return obj;
  Object.defineProperty(obj, EXTRAS, {
    value: extras,
    enumerable: false,
    writable: true,
    configurable: true,
  });
  return obj;
}

function readExtras(obj: object): Record<string, unknown> | undefined {
  return (obj as { [EXTRAS]?: Record<string, unknown> })[EXTRAS];
}

function isFiniteNumber(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

function coerceNode(raw: unknown): CanvasNode | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string") return null;
  if (typeof r.type !== "string" || !NODE_TYPES.has(r.type)) return null;
  if (
    !isFiniteNumber(r.x) ||
    !isFiniteNumber(r.y) ||
    !isFiniteNumber(r.width) ||
    !isFiniteNumber(r.height)
  ) {
    return null;
  }
  const base: BaseNode = {
    id: r.id,
    x: r.x,
    y: r.y,
    width: r.width,
    height: r.height,
    color: typeof r.color === "string" ? r.color : undefined,
  };
  const extras = collectExtras(r, KNOWN_NODE_KEYS);
  let node: CanvasNode | null = null;
  switch (r.type) {
    case "text":
      node = { ...base, type: "text", text: typeof r.text === "string" ? r.text : "" };
      break;
    case "file":
      node = {
        ...base,
        type: "file",
        file: typeof r.file === "string" ? r.file : "",
        subpath: typeof r.subpath === "string" ? r.subpath : undefined,
      };
      break;
    case "link":
      node = {
        ...base,
        type: "link",
        url: typeof r.url === "string" ? r.url : "",
      };
      break;
    case "group":
      node = {
        ...base,
        type: "group",
        label: typeof r.label === "string" ? r.label : undefined,
        background: typeof r.background === "string" ? r.background : undefined,
        backgroundStyle:
          r.backgroundStyle === "cover" ||
          r.backgroundStyle === "ratio" ||
          r.backgroundStyle === "repeat"
            ? r.backgroundStyle
            : undefined,
      };
      break;
  }
  return node ? attachExtras(node, extras) : null;
}

function coerceEdge(raw: unknown): CanvasEdge | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (
    typeof r.id !== "string" ||
    typeof r.fromNode !== "string" ||
    typeof r.toNode !== "string"
  ) {
    return null;
  }
  const fromSide = typeof r.fromSide === "string" && SIDES.has(r.fromSide as CardSide)
    ? (r.fromSide as CardSide)
    : undefined;
  const toSide = typeof r.toSide === "string" && SIDES.has(r.toSide as CardSide)
    ? (r.toSide as CardSide)
    : undefined;
  const fromEnd = r.fromEnd === "arrow" || r.fromEnd === "none" ? r.fromEnd : undefined;
  const toEnd = r.toEnd === "arrow" || r.toEnd === "none" ? r.toEnd : undefined;
  const edge: CanvasEdge = {
    id: r.id,
    fromNode: r.fromNode,
    toNode: r.toNode,
    fromSide,
    toSide,
    fromEnd,
    toEnd,
    label: typeof r.label === "string" ? r.label : undefined,
    color: typeof r.color === "string" ? r.color : undefined,
  };
  return attachExtras(edge, collectExtras(r, KNOWN_EDGE_KEYS));
}

export function parseCanvas(content: string | null | undefined): CanvasDoc {
  if (!content || !content.trim()) return makeEmptyDoc();
  try {
    const raw = JSON.parse(content) as Partial<CanvasDoc>;
    const nodes = Array.isArray(raw.nodes)
      ? (raw.nodes.map(coerceNode).filter(Boolean) as CanvasNode[])
      : [];
    const edges = Array.isArray(raw.edges)
      ? (raw.edges.map(coerceEdge).filter(Boolean) as CanvasEdge[])
      : [];
    return { nodes, edges };
  } catch {
    return makeEmptyDoc();
  }
}

// Strip undefined keys so the JSON stays diff-friendly and matches what
// Obsidian itself writes (omits empties rather than serializing `null`).
function omitUndef<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

// Merge any preserved unknown fields back into the serialized form. Known
// fields take precedence so callers editing typed fields can't be silently
// overridden by stale extras carried over from a prior parse.
function withExtras(typed: Record<string, unknown>, source: object): Record<string, unknown> {
  const extras = readExtras(source);
  if (!extras) return typed;
  return { ...extras, ...typed };
}

export function serializeCanvas(doc: CanvasDoc): string {
  const nodes = doc.nodes.map((n) =>
    withExtras(omitUndef(n as Record<string, unknown>), n),
  );
  const edges = doc.edges.map((e) =>
    withExtras(omitUndef(e as Record<string, unknown>), e),
  );
  return JSON.stringify({ nodes, edges }, null, "\t");
}

// Short random id for new nodes/edges. Avoids the crypto-UUID dep and keeps
// the canvas JSON human-readable when inspected directly.
export function newId(): string {
  return Math.random().toString(36).slice(2, 10);
}

// Resolve a node `color` field to a CSS color. Obsidian uses string preset
// ids "1".."6" (red, orange, yellow, green, cyan, purple) or a raw hex.
const PRESET_COLORS: Record<string, string> = {
  "1": "#e63946",
  "2": "#e9844a",
  "3": "#e5c11d",
  "4": "#3fb950",
  "5": "#3aa8c1",
  "6": "#a371f7",
};

export function resolveColor(c: CanvasColor | undefined): string | null {
  if (!c) return null;
  if (PRESET_COLORS[c]) return PRESET_COLORS[c];
  if (c.startsWith("#")) return c;
  return null;
}
