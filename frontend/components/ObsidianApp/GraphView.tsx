"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import useSWR, { useSWRConfig } from "swr";
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  ChevronDown,
  ChevronRight,
  Image as ImageIcon,
  MoreVertical,
  RotateCcw,
  Search as SearchIcon,
  Settings as SettingsIcon,
  SplitSquareHorizontal,
  SplitSquareVertical,
  Wand2,
  X,
} from "lucide-react";
import { fetcher, mutationFetcher } from "@/lib/fetcher";
import { Menu, type MenuItem } from "./Menu";
import { Switch } from "./Switch";
import type { GraphData, VaultItem } from "./types";
import { useGraphCommands } from "./GraphView/useGraphCommands";
import { useGraphScreenshot } from "./GraphView/useGraphScreenshot";
import { usePersistedState } from "@/hooks/usePersistedState";

type Props = {
  onSelectItem: (id: number) => void;
  canBack: boolean;
  canForward: boolean;
  onBack: () => void;
  onForward: () => void;
};

type SimNode = {
  id: number;
  name: string;
  kind: string;
  degree: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
};

// Base physics constants — slider values scale these. Tuned so the layout
// settles within ~300 ticks under the default slider positions.
const BASE_REPEL = 1800;
const BASE_LINK_DIST = 80;
const BASE_LINK_STIFF = 0.06;
const BASE_GRAVITY = 0.008;
// Fraction of velocity that survives each tick. Matches d3-force's
// `velocityDecay = 0.4` (i.e. keep 60% of v) — was 0.78 which let the sim
// oscillate forever.
const DAMPING = 0.6;
const MOVEMENT_EPS = 0.15;
// Hard cap on per-tick speed. Prevents the rare cluster-explosion when two
// nodes start very close (1/d² blow-up).
const MAX_VELOCITY = 10;
// Number of consecutive sub-MOVEMENT_EPS ticks before we treat the layout as
// "settled" and skip integration. Cheap stand-in for d3's alpha cooling that
// preserves constant force magnitudes — so repel keeps holding node spacing
// even after the layout comes to rest.
const SETTLED_TICKS = 60;

// Default slider positions (0..1). Each force/display slider maps these to a
// physics value via lerp-style scaling — see the tick loop for the formulas.
const DEFAULTS = {
  centerForce: 0.5,
  repelForce: 0.5,
  linkForce: 0.5,
  linkDistance: 0.5,
  nodeSizeFactor: 0.3,
  linkThickness: 0.4,
  textFadeThreshold: 0.2,
  showArrows: false,
  showTags: false,
  showAttachments: false,
  existingOnly: false,
  showOrphans: true,
  searchFiles: "",
};

function nodeRadius(node: SimNode, factor: number): number {
  // factor in [0..1] — 0 is small, 0.5 is "normal", 1 is large. Base range
  // ~2.5..7 (degree 0 → ~2.5, degree 20+ → 7). Matches the dotted look of
  // Obsidian's reference graph instead of the chunky bubbles we had before.
  const base = 2.5 + Math.min(4.5, Math.log2(node.degree + 1) * 1.1);
  return base * (0.5 + factor * 1.5);
}

/**
 * Force-directed graph of the vault.
 *
 * Controls (mirror Obsidian's side panel):
 *   - Filters: search, orphans toggle (plus visual-only tags/attachments/existing).
 *   - Groups: visual stub (New group button).
 *   - Display: arrows toggle, text fade, node size, link thickness, disabled Animate.
 *   - Forces: center / repel / link force / link distance.
 *
 * "Animate" and the top-right timelapse wand are intentionally disabled here.
 */
export function GraphView({
  onSelectItem,
  canBack,
  canForward,
  onBack,
  onForward,
}: Props) {
  const { data } = useSWR<GraphData>("/api/graph", fetcher);
  // Subscribe to the vault items list so we can trigger a graph re-fetch when
  // any other component (FileList, ObsidianApp, EditorPane) mutates it.
  const { data: vaultItems } = useSWR<VaultItem[]>("/api/vault/items", fetcher);
  const { mutate } = useSWRConfig();
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  // Pan/zoom + user-tweaked settings persist between sessions (graph
  // settings are user-level in Obsidian, not per-graph). View transform
  // shares one key — every graph tab opens to the last viewport you used.
  const [view, setView] = usePersistedState("graph:view", {
    tx: 0,
    ty: 0,
    scale: 1,
  });
  const [, setTickCounter] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const [visibleCount, setVisibleCount] = useState(0);
  const visibleCountRef = useRef(0);
  // The physics tick runs in a rAF closure that captures values from effect
  // setup time; mirror `hover` into a ref so the loop can read the latest
  // value and pause itself while a node is focused.
  const hoverRef = useRef<number | null>(null);
  useEffect(() => {
    hoverRef.current = hover;
  }, [hover]);

  // Top-right UI state (ephemeral — not persisted across reloads).
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  // Section expand/collapse state inside the settings panel.
  const [secFilters, setSecFilters] = usePersistedState("graph:sec:filters", true);
  const [secGroups, setSecGroups] = usePersistedState("graph:sec:groups", false);
  const [secDisplay, setSecDisplay] = usePersistedState("graph:sec:display", false);
  const [secForces, setSecForces] = usePersistedState("graph:sec:forces", false);

  // Filter state.
  const [searchFiles, setSearchFiles] = usePersistedState("graph:searchFiles", DEFAULTS.searchFiles);
  const [showTags, setShowTags] = usePersistedState("graph:showTags", DEFAULTS.showTags);
  const [showAttachments, setShowAttachments] = usePersistedState("graph:showAttachments", DEFAULTS.showAttachments);
  const [existingOnly, setExistingOnly] = usePersistedState("graph:existingOnly", DEFAULTS.existingOnly);
  const [showOrphans, setShowOrphans] = usePersistedState("graph:showOrphans", DEFAULTS.showOrphans);

  // Display state.
  const [showArrows, setShowArrows] = usePersistedState("graph:showArrows", DEFAULTS.showArrows);
  const [textFadeThreshold, setTextFadeThreshold] = usePersistedState("graph:textFadeThreshold", DEFAULTS.textFadeThreshold);
  const [nodeSizeFactor, setNodeSizeFactor] = usePersistedState("graph:nodeSizeFactor", DEFAULTS.nodeSizeFactor);
  const [linkThickness, setLinkThickness] = usePersistedState("graph:linkThickness", DEFAULTS.linkThickness);

  // Forces state (slider values in [0..1]).
  const [centerForce, setCenterForce] = usePersistedState("graph:centerForce", DEFAULTS.centerForce);
  const [repelForce, setRepelForce] = usePersistedState("graph:repelForce", DEFAULTS.repelForce);
  const [linkForce, setLinkForce] = usePersistedState("graph:linkForce", DEFAULTS.linkForce);
  const [linkDistance, setLinkDistance] = usePersistedState("graph:linkDistance", DEFAULTS.linkDistance);

  // Mirror live settings into refs so the physics tick (running on rAF) reads
  // fresh values without us having to restart the effect.
  const forcesRef = useRef({
    center: centerForce,
    repel: repelForce,
    link: linkForce,
    dist: linkDistance,
  });
  const filtersRef = useRef({
    search: searchFiles,
    orphans: showOrphans,
    existingOnly,
    tags: showTags,
    attachments: showAttachments,
  });

  useEffect(() => {
    forcesRef.current = {
      center: centerForce,
      repel: repelForce,
      link: linkForce,
      dist: linkDistance,
    };
    settledRef.current = 0;
  }, [centerForce, repelForce, linkForce, linkDistance]);

  useEffect(() => {
    filtersRef.current = {
      search: searchFiles,
      orphans: showOrphans,
      existingOnly,
      tags: showTags,
      attachments: showAttachments,
    };
    settledRef.current = 0;
  }, [searchFiles, showOrphans, existingOnly, showTags, showAttachments]);

  // Mutable simulation state.
  const nodesRef = useRef<SimNode[]>([]);
  const linksRef = useRef<{ source: number; target: number }[]>([]);
  const draggingRef = useRef<number | null>(null);
  const panRef = useRef<{ startX: number; startY: number; tx: number; ty: number } | null>(null);
  const adjRef = useRef<Map<number, Set<number>>>(new Map());
  const pressRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  // Counts consecutive "barely moved" ticks; once it exceeds SETTLED_TICKS the
  // physics loop short-circuits until something perturbs the layout (data
  // change, slider tweak, drag). Forces themselves stay at full strength so
  // node spacing is held by repel even at rest.
  const settledRef = useRef(0);
  // When search is active, expand the result set to include direct neighbors
  // of any matching node (mirrors Obsidian's behavior — search surfaces local
  // context, not just isolated hits). `null` when search is empty.
  const searchExpandedRef = useRef<Set<number> | null>(null);
  // Fingerprint of the last applied graph payload. SWR returns a fresh array
  // reference on every revalidation even when JSON is identical, so we use
  // this to detect *real* changes (rename / delete / link-set change / new
  // nodes) versus no-op revalidations. Real changes force a re-render so the
  // SVG reflects the new nodes/edges even when the physics layout is settled.
  const lastDataFingerprintRef = useRef<string>("");

  // Live updates: when the vault items list changes (rename / create / delete
  // from any other component), the graph nodes/links can be stale. Re-fetch.
  // Key on a fingerprint that includes link-affecting fields: id, path (drives
  // link target resolution), and updated_at (content edits change [[wiki]]
  // links). SWR's regular revalidations with identical content still produce
  // the same fingerprint string, so we don't churn unnecessarily — but real
  // edits that affect the graph now reliably invalidate it.
  const itemsFingerprint = vaultItems
    ?.map((i) => `${i.id}:${i.path}:${i.updated_at}`)
    .sort()
    .join("|");
  useEffect(() => {
    if (!itemsFingerprint) return;
    mutate("/api/graph");
  }, [itemsFingerprint, mutate]);

  // Resize observer for the canvas area.
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0].contentRect;
      setSize({ w: Math.max(200, rect.width), h: Math.max(200, rect.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Initialise / update the sim whenever the graph data changes.
  // We never blanket-reset positions here: SWR returns a new array reference
  // on every revalidation even when JSON is identical, and blowing away
  // positions would restart the reveal and replay all entry animations
  // (visible as the "blink"). Instead we preserve existing nodes in place,
  // refresh their metadata (name/kind/degree), and only seed brand-new nodes.
  useEffect(() => {
    if (!data) return;
    const degree = new Map<number, number>();
    const adj = new Map<number, Set<number>>();
    for (const l of data.links) {
      degree.set(l.source, (degree.get(l.source) ?? 0) + 1);
      degree.set(l.target, (degree.get(l.target) ?? 0) + 1);
      if (!adj.has(l.source)) adj.set(l.source, new Set());
      if (!adj.has(l.target)) adj.set(l.target, new Set());
      adj.get(l.source)!.add(l.target);
      adj.get(l.target)!.add(l.source);
    }
    adjRef.current = adj;
    linksRef.current = data.links;

    const existingById = new Map(nodesRef.current.map((n) => [n.id, n]));
    const isFirstLoad = existingById.size === 0;
    const { w, h } = size;
    const cx = w / 2;
    const cy = h / 2;
    let addedNew = isFirstLoad;
    nodesRef.current = data.nodes.map((n) => {
      const existing = existingById.get(n.id);
      if (existing) {
        // Keep position + velocity; refresh derived metadata.
        existing.name = n.name;
        existing.kind = n.kind;
        existing.degree = degree.get(n.id) ?? 0;
        return existing;
      }
      addedNew = true;
      // First-load: spread randomly across most of the viewport. A circular
      // seed (what we had before) gave every node the same distance from the
      // center, which made gravity and tangential repel cancel symmetrically
      // and the whole ring collapsed inward into the chunky cluster you saw.
      // Random Gaussian-ish spread breaks the symmetry so repel can actually
      // separate neighbors.
      if (isFirstLoad) {
        return {
          id: n.id,
          name: n.name,
          kind: n.kind,
          degree: degree.get(n.id) ?? 0,
          x: cx + (Math.random() - 0.5) * w * 0.7,
          y: cy + (Math.random() - 0.5) * h * 0.7,
          vx: 0,
          vy: 0,
        };
      }
      // Later additions spawn near the center so they're visibly "new".
      return {
        id: n.id,
        name: n.name,
        kind: n.kind,
        degree: degree.get(n.id) ?? 0,
        x: cx + (Math.random() - 0.5) * 80,
        y: cy + (Math.random() - 0.5) * 80,
        vx: 0,
        vy: 0,
      };
    });
    // Detect any real change (added/removed nodes, renames, link-set diffs).
    // SWR revalidations that produce identical JSON keep the same fingerprint
    // and are treated as a no-op so we don't restart the layout.
    const fingerprint = `${data.nodes
      .map((n) => `${n.id}:${n.name}:${n.kind}`)
      .sort()
      .join("|")}#${data.links
      .map((l) => `${l.source}->${l.target}`)
      .sort()
      .join("|")}`;
    const dataChanged = fingerprint !== lastDataFingerprintRef.current;
    lastDataFingerprintRef.current = fingerprint;
    if (addedNew || dataChanged) {
      // Wake the physics loop AND force a render — the SVG reads node names
      // and link endpoints directly from refs, so without a render rename /
      // delete / new-link changes never reach the screen.
      settledRef.current = 0;
      setTickCounter((t) => (t + 1) % 1000000);
    }
  }, [data, size]);

  // Recompute the search-expanded id set whenever the query or data changes.
  // Includes every node whose name matches the query plus each of their direct
  // neighbors, so the surrounding link context is preserved.
  useEffect(() => {
    if (!searchFiles || !data) {
      searchExpandedRef.current = null;
      return;
    }
    const q = searchFiles.toLowerCase();
    const matching = new Set<number>();
    for (const n of data.nodes) {
      if (n.name.toLowerCase().includes(q)) matching.add(n.id);
    }
    const expanded = new Set(matching);
    for (const l of data.links) {
      if (matching.has(l.source)) expanded.add(l.target);
      if (matching.has(l.target)) expanded.add(l.source);
    }
    searchExpandedRef.current = expanded;
  }, [searchFiles, data]);

  // All nodes render together; physics provides the visible motion.
  // We keep `visibleCount` in sync with the data length so the existing
  // slice-based render path keeps working, but it never gates anything.
  const totalNodes = data?.nodes.length ?? 0;
  useEffect(() => {
    if (totalNodes === 0) return;
    visibleCountRef.current = totalNodes;
    setVisibleCount(totalNodes);
  }, [totalNodes]);

  // Does a node pass the active filters? Search by name, orphan/attachment/
  // tag/existing-only toggles all participate. Tags aren't first-class graph
  // nodes in our backend yet — when `tags` is off, anything named `#tag` is
  // excluded; attachments are non-markdown items (canvas/base/etc.).
  const passesFilter = (n: SimNode): boolean => {
    const f = filtersRef.current;
    if (f.search) {
      // Direct-name match OR a neighbor of a match (precomputed in the
      // search-expanded set). Falls back to the substring check if the
      // expanded set hasn't been built yet (first tick after typing).
      const expanded = searchExpandedRef.current;
      if (expanded) {
        if (!expanded.has(n.id)) return false;
      } else if (!n.name.toLowerCase().includes(f.search.toLowerCase())) {
        return false;
      }
    }
    if (!f.orphans && n.degree === 0) return false;
    // Markdown / canvas / base are first-class vault items in Obsidian (and
    // here). Phantoms (unresolved wikilink targets) are also first-class —
    // they appear in the graph as soon as you write `[[X]]` to a non-existing
    // note, matching the reference. Only "true" attachments (PDFs, images,
    // etc — none in our model yet) are gated by this toggle.
    const isAttachment =
      n.kind !== "markdown" &&
      n.kind !== "canvas" &&
      n.kind !== "base" &&
      n.kind !== "phantom";
    if (!f.attachments && isAttachment) return false;
    const isTag = n.name.startsWith("#");
    if (!f.tags && isTag) return false;
    // Existing-only: graph nodes always correspond to real items in our
    // model, so this is effectively a no-op until phantom/missing-link nodes
    // are surfaced. Kept as the toggle hook so future link-targeting work
    // doesn't need to re-wire the filter.
    if (f.existingOnly) {
      // no-op for now; placeholder for future "missing" nodes
    }
    return true;
  };

  // Physics loop. We start unconditionally — `tick` is a no-op when no nodes
  // are present yet, so this survives the (data arrives after mount) race
  // without needing `data` in the dep array (which would tear down/restart the
  // loop on every revalidation).
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const allNodes = nodesRef.current;
      const visibleSlice = allNodes.slice(0, visibleCountRef.current);
      const arr = visibleSlice.filter(passesFilter);
      if (arr.length === 0) {
        raf = requestAnimationFrame(tick);
        return;
      }

      // Once the layout has been still for a while and the user isn't
      // dragging, skip integration entirely. Forces stay full-strength so as
      // soon as something perturbs it (drag, slider, new node) the sim
      // resumes; the counter is reset in those code paths.
      if (settledRef.current > SETTLED_TICKS && draggingRef.current == null) {
        raf = requestAnimationFrame(tick);
        return;
      }

      const visibleIdSet = new Set(arr.map((n) => n.id));
      const links = linksRef.current.filter(
        (l) => visibleIdSet.has(l.source) && visibleIdSet.has(l.target),
      );
      const { w, h } = size;
      const cx = w / 2;
      const cy = h / 2;

      // Map slider values to physics constants. Forces are constant in
      // magnitude (no alpha decay) — DAMPING handles settling, repel keeps
      // node spacing intact at rest.
      const f = forcesRef.current;
      const gravity = BASE_GRAVITY * f.center * 2;
      const repel = BASE_REPEL * (0.2 + f.repel * 1.8);
      const stiff = BASE_LINK_STIFF * (0.2 + f.link * 1.8);
      const linkLen = BASE_LINK_DIST * (0.5 + f.dist * 1);

      const fx = new Map<number, number>();
      const fy = new Map<number, number>();
      for (const n of arr) {
        fx.set(n.id, 0);
        fy.set(n.id, 0);
      }
      for (let i = 0; i < arr.length; i++) {
        for (let j = i + 1; j < arr.length; j++) {
          const a = arr[i];
          const b = arr[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const d2 = dx * dx + dy * dy + 0.01;
          const fmag = repel / d2;
          const d = Math.sqrt(d2);
          const nx = dx / d;
          const ny = dy / d;
          fx.set(a.id, (fx.get(a.id) ?? 0) + fmag * nx);
          fy.set(a.id, (fy.get(a.id) ?? 0) + fmag * ny);
          fx.set(b.id, (fx.get(b.id) ?? 0) - fmag * nx);
          fy.set(b.id, (fy.get(b.id) ?? 0) - fmag * ny);
        }
      }
      const byId = new Map(arr.map((n) => [n.id, n]));
      for (const l of links) {
        const a = byId.get(l.source);
        const b = byId.get(l.target);
        if (!a || !b) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.sqrt(dx * dx + dy * dy) + 0.01;
        const delta = (d - linkLen) * stiff;
        const nx = dx / d;
        const ny = dy / d;
        fx.set(a.id, (fx.get(a.id) ?? 0) + nx * delta);
        fy.set(a.id, (fy.get(a.id) ?? 0) + ny * delta);
        fx.set(b.id, (fx.get(b.id) ?? 0) - nx * delta);
        fy.set(b.id, (fy.get(b.id) ?? 0) - ny * delta);
      }
      let maxStep = 0;
      for (const n of arr) {
        if (n.id === draggingRef.current) continue;
        n.vx = (n.vx + (fx.get(n.id) ?? 0) + (cx - n.x) * gravity) * DAMPING;
        n.vy = (n.vy + (fy.get(n.id) ?? 0) + (cy - n.y) * gravity) * DAMPING;
        // Velocity cap: prevents the rare two-nodes-on-top-of-each-other case
        // (where 1/d² blows up) from launching either node across the canvas.
        const sp = Math.hypot(n.vx, n.vy);
        if (sp > MAX_VELOCITY) {
          n.vx = (n.vx / sp) * MAX_VELOCITY;
          n.vy = (n.vy / sp) * MAX_VELOCITY;
        }
        n.x += n.vx;
        n.y += n.vy;
        const step = Math.abs(n.vx) + Math.abs(n.vy);
        if (step > maxStep) maxStep = step;
      }
      // Track stillness so the loop can freeze once equilibrium is reached.
      if (maxStep < MOVEMENT_EPS) {
        settledRef.current += 1;
      } else {
        settledRef.current = 0;
      }
      if (maxStep > MOVEMENT_EPS || draggingRef.current != null) {
        setTickCounter((t) => (t + 1) % 1000000);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [size]);

  const toWorld = useCallback(
    (sx: number, sy: number) => {
      const rect = wrapRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      const wx = (sx - rect.left - view.tx) / view.scale;
      const wy = (sy - rect.top - view.ty) / view.scale;
      return { x: wx, y: wy };
    },
    [view],
  );

  const nodeAt = (sx: number, sy: number): SimNode | undefined => {
    const world = toWorld(sx, sy);
    const sizeF = nodeSizeFactor;
    return nodesRef.current
      .slice(0, visibleCountRef.current)
      .filter(passesFilter)
      .find((n) => {
        const r = nodeRadius(n, sizeF);
        return (n.x - world.x) ** 2 + (n.y - world.y) ** 2 <= (r + 4) ** 2;
      });
  };

  const onMouseDown = (e: React.MouseEvent) => {
    pressRef.current = { x: e.clientX, y: e.clientY, moved: false };
    const hit = nodeAt(e.clientX, e.clientY);
    if (hit) {
      draggingRef.current = hit.id;
      // Wake the loop so neighbors slide instead of staying frozen.
      settledRef.current = 0;
    } else {
      panRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        tx: view.tx,
        ty: view.ty,
      };
    }
  };

  const onMouseMove = (e: React.MouseEvent) => {
    if (pressRef.current && !pressRef.current.moved) {
      const dx = e.clientX - pressRef.current.x;
      const dy = e.clientY - pressRef.current.y;
      if (dx * dx + dy * dy > 9) pressRef.current.moved = true;
    }
    if (draggingRef.current != null) {
      const world = toWorld(e.clientX, e.clientY);
      const node = nodesRef.current.find((n) => n.id === draggingRef.current);
      if (node) {
        node.x = world.x;
        node.y = world.y;
        node.vx = 0;
        node.vy = 0;
      }
    } else if (panRef.current) {
      const p = panRef.current;
      setView((v) => ({
        ...v,
        tx: p.tx + (e.clientX - p.startX),
        ty: p.ty + (e.clientY - p.startY),
      }));
    }
  };

  // Materialise an unresolved wikilink target into a real markdown note and
  // navigate to it. Mirrors Obsidian's behavior: phantom graph nodes act as
  // "create on click" placeholders for the missing reference.
  const createPhantomNote = useCallback(
    async (name: string) => {
      try {
        const created = await mutationFetcher<VaultItem>("/api/vault/items", {
          arg: { kind: "markdown", name, parent_path: "" },
        });
        // Refresh both caches so the new node replaces the phantom on the
        // next paint and downstream consumers (FileList, backlinks) update.
        await Promise.all([
          mutate("/api/vault/items"),
          mutate("/api/graph"),
        ]);
        onSelectItem(created.id);
      } catch (err) {
        console.error("Failed to create note from unresolved graph link:", err);
      }
    },
    [mutate, onSelectItem],
  );

  const onMouseUp = (e: React.MouseEvent) => {
    const wasClick = pressRef.current != null && !pressRef.current.moved;
    draggingRef.current = null;
    panRef.current = null;
    pressRef.current = null;
    if (wasClick) {
      const hit = nodeAt(e.clientX, e.clientY);
      if (!hit) return;
      // Phantom nodes (negative id, kind=="phantom") represent unresolved
      // wikilink targets — create the missing note, then open it.
      if (hit.kind === "phantom") {
        void createPhantomNote(hit.name);
      } else if (hit.id >= 0) {
        onSelectItem(hit.id);
      }
    }
  };

  const onMouseLeave = () => {
    draggingRef.current = null;
    panRef.current = null;
    pressRef.current = null;
  };

  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return;
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    setView((v) => {
      const nextScale = Math.max(0.2, Math.min(4, v.scale * factor));
      const k = nextScale / v.scale;
      return {
        scale: nextScale,
        tx: cx - (cx - v.tx) * k,
        ty: cy - (cy - v.ty) * k,
      };
    });
  };

  const resetSettings = () => {
    setSearchFiles(DEFAULTS.searchFiles);
    setShowTags(DEFAULTS.showTags);
    setShowAttachments(DEFAULTS.showAttachments);
    setExistingOnly(DEFAULTS.existingOnly);
    setShowOrphans(DEFAULTS.showOrphans);
    setShowArrows(DEFAULTS.showArrows);
    setTextFadeThreshold(DEFAULTS.textFadeThreshold);
    setNodeSizeFactor(DEFAULTS.nodeSizeFactor);
    setLinkThickness(DEFAULTS.linkThickness);
    setCenterForce(DEFAULTS.centerForce);
    setRepelForce(DEFAULTS.repelForce);
    setLinkForce(DEFAULTS.linkForce);
    setLinkDistance(DEFAULTS.linkDistance);
  };

  // Shell-level commands (split right/down, bookmark tabs) ride the
  // `obs:command` bus; screenshot writes to the clipboard or downloads as
  // fallback. Both flows extracted into hooks to keep this file under the
  // 800-line guideline.
  const { fireCommand } = useGraphCommands();
  const { copyScreenshot: onCopyScreenshot } = useGraphScreenshot({
    svgRef,
    wrapRef,
    size,
  });

  const moreMenuItems: MenuItem[] = [
    {
      kind: "item",
      label: "Split right",
      icon: SplitSquareHorizontal,
      onSelect: () => fireCommand("workspace:split-vertical"),
    },
    {
      kind: "item",
      label: "Split down",
      icon: SplitSquareVertical,
      onSelect: () => fireCommand("workspace:split-horizontal"),
    },
    { kind: "separator" },
    {
      kind: "item",
      label: "Copy screenshot",
      icon: ImageIcon,
      onSelect: () => {
        void onCopyScreenshot();
      },
    },
    {
      kind: "item",
      label: "Bookmark...",
      icon: Bookmark,
      onSelect: () => fireCommand("workspace:bookmark-tabs"),
    },
  ];

  const railBtn =
    "w-7 h-7 flex items-center justify-center rounded text-obs-textFaint hover:text-obs-textNormal hover:bg-white/[0.067] disabled:opacity-40 disabled:cursor-not-allowed";

  // Apply text-fade scaling.
  const renderTextThreshold = textFadeThreshold; // 0..1

  return (
    <div className="flex-1 flex flex-col bg-obs-bg min-w-0 relative">
      {/* Top bar */}
      <div className="h-[42px] flex items-center px-2">
        <button
          className={railBtn}
          aria-label="Back"
          title="Back"
          onClick={onBack}
          disabled={!canBack}
        >
          <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
        </button>
        <button
          className={railBtn}
          aria-label="Forward"
          title="Forward"
          onClick={onForward}
          disabled={!canForward}
        >
          <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
        </button>
        <div className="flex-1 text-center text-[12.5px] text-obs-textMuted select-none">
          Graph view
        </div>
        <div className="relative">
          <button
            className={moreOpen ? `${railBtn} bg-white/[0.067] text-obs-textNormal` : railBtn}
            aria-label="More options"
            title="More options"
            onClick={() => setMoreOpen((v) => !v)}
          >
            <MoreVertical className="w-4 h-4" strokeWidth={1.5} />
          </button>
          <Menu
            open={moreOpen}
            onClose={() => setMoreOpen(false)}
            items={moreMenuItems}
            width={200}
          />
        </div>
      </div>

      {/* Right-side floating controls */}
      <div className="absolute top-12 right-3 z-10 flex flex-col gap-1 items-end">
        <button
          aria-label="Open graph settings"
          title="Open graph settings"
          onClick={() => setSettingsOpen((v) => !v)}
          className={settingsOpen ? `${railBtn} bg-white/[0.067] text-obs-textNormal` : railBtn}
        >
          <SettingsIcon className="w-4 h-4" strokeWidth={1.5} />
        </button>
        <button
          aria-label="Start timelapse animation"
          title="Start timelapse animation"
          disabled
          className={`${railBtn} cursor-not-allowed`}
        >
          <Wand2 className="w-4 h-4" strokeWidth={1.5} />
        </button>
      </div>

      {/* Settings panel */}
      {settingsOpen ? (
        <div className="absolute top-12 right-12 z-20 w-[240px] max-w-[calc(100%-32px)] max-h-[calc(100vh-80px)] overflow-y-auto bg-obs-bgAlt border border-white/[0.06] rounded-md shadow-xl text-[12.5px] text-obs-textNormal">
          {/* Filters */}
          <Section
            title="Filters"
            expanded={secFilters}
            onToggle={() => setSecFilters((v) => !v)}
            extra={
              <div className="flex items-center gap-0.5">
                <button
                  onClick={resetSettings}
                  aria-label="Restore default settings"
                  title="Restore default settings"
                  className={railBtn}
                >
                  <RotateCcw className="w-3 h-3" strokeWidth={1.5} />
                </button>
                <button
                  onClick={() => setSettingsOpen(false)}
                  aria-label="Close"
                  title="Close"
                  className={railBtn}
                >
                  <X className="w-3 h-3" strokeWidth={1.5} />
                </button>
              </div>
            }
          >
            <div className="px-2.5 pb-2 space-y-2">
              <div className="flex items-center h-[26px] bg-obs-bg border border-white/[0.06] focus-within:border-obs-accent rounded px-1.5 gap-1.5">
                <SearchIcon className="w-3 h-3 text-obs-textFaint shrink-0" strokeWidth={1.5} />
                <input
                  value={searchFiles}
                  onChange={(e) => setSearchFiles(e.target.value)}
                  placeholder="Search files..."
                  className="flex-1 bg-transparent outline-none text-[12.5px] text-obs-textNormal placeholder:text-obs-textFaint"
                />
              </div>
              <ToggleRow label="Tags" checked={showTags} onChange={setShowTags} />
              <ToggleRow
                label="Attachments"
                checked={showAttachments}
                onChange={setShowAttachments}
              />
              <ToggleRow
                label="Existing files only"
                checked={existingOnly}
                onChange={setExistingOnly}
              />
              <ToggleRow label="Orphans" checked={showOrphans} onChange={setShowOrphans} />
            </div>
          </Section>

          {/* Groups */}
          <Section
            title="Groups"
            expanded={secGroups}
            onToggle={() => setSecGroups((v) => !v)}
          >
            <div className="px-2.5 pb-2">
              <button
                disabled
                title="Group creation is not yet implemented"
                className="w-full h-7 rounded bg-obs-accent text-white text-[12.5px] font-medium opacity-40 cursor-not-allowed"
              >
                New group
              </button>
            </div>
          </Section>

          {/* Display */}
          <Section
            title="Display"
            expanded={secDisplay}
            onToggle={() => setSecDisplay((v) => !v)}
          >
            <div className="px-2.5 pb-2 space-y-2">
              <ToggleRow label="Arrows" checked={showArrows} onChange={setShowArrows} />
              <SliderRow
                label="Text fade threshold"
                value={textFadeThreshold}
                onChange={setTextFadeThreshold}
              />
              <SliderRow
                label="Node size"
                value={nodeSizeFactor}
                onChange={setNodeSizeFactor}
              />
              <SliderRow
                label="Link thickness"
                value={linkThickness}
                onChange={setLinkThickness}
              />
              <button
                disabled
                className="w-full h-7 rounded bg-obs-accent text-white text-[12.5px] font-medium opacity-40 cursor-not-allowed"
                title="Disabled"
              >
                Animate
              </button>
            </div>
          </Section>

          {/* Forces */}
          <Section
            title="Forces"
            expanded={secForces}
            onToggle={() => setSecForces((v) => !v)}
            isLast
          >
            <div className="px-2.5 pb-2 space-y-2">
              <SliderRow
                label="Center force"
                value={centerForce}
                onChange={setCenterForce}
              />
              <SliderRow
                label="Repel force"
                value={repelForce}
                onChange={setRepelForce}
              />
              <SliderRow label="Link force" value={linkForce} onChange={setLinkForce} />
              <SliderRow
                label="Link distance"
                value={linkDistance}
                onChange={setLinkDistance}
              />
            </div>
          </Section>
        </div>
      ) : null}

      {/* Canvas */}
      <div
        ref={wrapRef}
        className="flex-1 overflow-hidden cursor-grab active:cursor-grabbing select-none"
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onMouseLeave={onMouseLeave}
        onWheel={onWheel}
      >
        {!data ? (
          <div className="h-full flex items-center justify-center text-obs-textFaint text-[13px]">
            Loading graph…
          </div>
        ) : (
          <svg
            ref={svgRef}
            width={size.w}
            height={size.h}
            className="block"
          >
            {showArrows ? (
              <defs>
                <marker
                  id="graph-arrow"
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                  className="fill-obs-textFaint"
                >
                  <path d="M0,0 L10,5 L0,10 z" />
                </marker>
              </defs>
            ) : null}
            <g transform={`translate(${view.tx},${view.ty}) scale(${view.scale})`}>
              {(() => {
                const visibleSlice = nodesRef.current.slice(0, visibleCount);
                const visibleNodes = visibleSlice.filter(passesFilter);
                const visibleSet = new Set(visibleNodes.map((n) => n.id));
                const strokeW = 0.4 + linkThickness * 2.6;
                // Hover focus: neighbors of the hovered node stay at full
                // opacity; everything else fades. Mirrors Obsidian's behavior.
                const hoverNeighbors =
                  hover != null ? adjRef.current.get(hover) : null;
                const isFocused = (id: number) =>
                  hover == null ||
                  id === hover ||
                  (hoverNeighbors?.has(id) ?? false);
                const DIM_OPACITY = 0.2;
                // Degree-based brightness baseline. Highly-connected nodes
                // appear at full opacity; lonely nodes fade toward 0.35 so the
                // graph naturally surfaces its hubs. Log-scale so a single
                // outlier-degree hub doesn't drag everyone else into the floor.
                const maxLogDegree = Math.max(
                  1,
                  Math.log2(
                    visibleNodes.reduce((m, n) => Math.max(m, n.degree), 0) + 2,
                  ),
                );
                const MIN_NODE_OPACITY = 0.35;
                const baseNodeOpacity = (degree: number) =>
                  MIN_NODE_OPACITY +
                  (1 - MIN_NODE_OPACITY) *
                    (Math.log2(degree + 1) / maxLogDegree);
                // Links are always greyed unless they touch the hovered node.
                const LINK_BASE_OPACITY = 0.35;
                const LINK_DIM_OPACITY = 0.06;
                return (
                  <>
                    {linksRef.current.map((l, i) => {
                      if (!visibleSet.has(l.source) || !visibleSet.has(l.target))
                        return null;
                      const a = nodesRef.current.find((n) => n.id === l.source);
                      const b = nodesRef.current.find((n) => n.id === l.target);
                      if (!a || !b) return null;
                      const touchesHover =
                        hover != null && (a.id === hover || b.id === hover);
                      const dimmed = hover != null && !touchesHover;
                      return (
                        <line
                          key={i}
                          x1={a.x}
                          y1={a.y}
                          x2={b.x}
                          y2={b.y}
                          stroke="currentColor"
                          strokeWidth={touchesHover ? strokeW * 1.6 : strokeW}
                          strokeOpacity={
                            touchesHover
                              ? 1
                              : dimmed
                                ? LINK_DIM_OPACITY
                                : LINK_BASE_OPACITY
                          }
                          markerEnd={showArrows ? "url(#graph-arrow)" : undefined}
                          className={
                            touchesHover ? "text-obs-accent" : "text-obs-textFaint/70"
                          }
                        />
                      );
                    })}
                    {visibleNodes.map((n) => {
                      const isPhantom = n.kind === "phantom";
                      // Phantom nodes render smaller so they don't visually
                      // dominate the real notes that reference them.
                      const r = isPhantom
                        ? Math.max(1.5, nodeRadius(n, nodeSizeFactor) * 0.7)
                        : nodeRadius(n, nodeSizeFactor);
                      const isHover = hover === n.id;
                      const focused = isFocused(n.id);
                      // Hovered node + its direct neighbors always show labels;
                      // unrelated nodes only show labels at high zoom.
                      const isNeighborOfHover =
                        hover != null &&
                        hover !== n.id &&
                        (hoverNeighbors?.has(n.id) ?? false);
                      const showLabel =
                        isHover ||
                        isNeighborOfHover ||
                        (hover == null &&
                          view.scale > 0.4 + renderTextThreshold * 1.6);
                      const circleClass = isHover
                        ? "fill-obs-accent"
                        : isPhantom
                          ? "fill-obs-textFaint"
                          : "fill-obs-textMuted";
                      const labelClass = isHover
                        ? "fill-obs-accent text-[10px] pointer-events-none"
                        : isPhantom
                          ? "fill-obs-textFaint text-[10px] pointer-events-none"
                          : "fill-obs-textNormal text-[10px] pointer-events-none";
                      // Base opacity scales with degree so heavily-connected
                      // hubs read as bright and orphans fade back. Phantoms
                      // get a flat low baseline regardless of degree (they're
                      // "missing" nodes — visual weight should be minimal).
                      const baseOpacity = isPhantom
                        ? 0.45
                        : baseNodeOpacity(n.degree);
                      return (
                        <g
                          key={n.id}
                          onMouseEnter={() => {
                            // While dragging, the rendered node position lags
                            // behind the cursor by a frame, so the cursor
                            // sweeps across unrelated nodes and would flip
                            // the hover state every tick. Lock it.
                            if (draggingRef.current != null) return;
                            setHover(n.id);
                          }}
                          onMouseLeave={() => {
                            if (draggingRef.current != null) return;
                            setHover(null);
                          }}
                          opacity={focused ? baseOpacity : DIM_OPACITY}
                          style={
                            isPhantom ? { cursor: "pointer" } : undefined
                          }
                        >
                          <circle
                            cx={n.x}
                            cy={n.y}
                            r={isHover ? r * 1.15 : r}
                            className={circleClass}
                          />
                          {showLabel ? (
                            <text
                              x={n.x}
                              y={n.y - r - 6}
                              textAnchor="middle"
                              className={labelClass}
                            >
                              {n.name}
                            </text>
                          ) : null}
                        </g>
                      );
                    })}
                  </>
                );
              })()}
            </g>
          </svg>
        )}
      </div>
    </div>
  );
}

/* ----------------------------- sub-components ---------------------------- */

function Section({
  title,
  expanded,
  onToggle,
  extra,
  isLast,
  children,
}: {
  title: string;
  expanded: boolean;
  onToggle: () => void;
  extra?: React.ReactNode;
  isLast?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className={isLast ? "" : "border-b border-white/[0.06]"}>
      <div className="flex items-center pl-1.5 pr-1 py-1.5">
        <button
          onClick={onToggle}
          className="flex items-center gap-1 flex-1 text-left text-[12.5px] font-medium text-obs-textNormal"
        >
          {expanded ? (
            <ChevronDown className="w-3 h-3" strokeWidth={2} />
          ) : (
            <ChevronRight className="w-3 h-3" strokeWidth={2} />
          )}
          {title}
        </button>
        {extra}
      </div>
      {expanded ? children : null}
    </div>
  );
}

function ToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-[12.5px] text-obs-textNormal">{label}</span>
      <Switch checked={checked} onChange={onChange} ariaLabel={label} />
    </div>
  );
}

function SliderRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <div className="text-[12.5px] text-obs-textNormal mb-1">{label}</div>
      <input
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full accent-obs-accent h-1"
      />
    </div>
  );
}
