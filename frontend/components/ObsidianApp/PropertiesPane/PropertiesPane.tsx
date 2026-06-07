"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { X } from "lucide-react";

import { fetcher, mutationFetcher } from "@/lib/fetcher";
import type { Property, PropertyType } from "@/lib/types/properties";

import { AddPropertyRow } from "./AddPropertyRow";
import { PropertyRow } from "./PropertyRow";

interface VaultPropertyRegistry {
  name: string;
  type: PropertyType | "automatic";
}

interface PropertiesPaneProps {
  properties: Property[];
  /** Vault item id — when present, rows render as editable and PATCH on
   *  commit, and the "Add property" affordance is shown. Omit (e.g. embedded
   *  preview) to keep the pane read-only and hide it if empty. */
  itemId?: number;
  // Notified when the user clicks a wikilink-typed property value.
  onOpenLink?: (name: string) => void;
  /** Compact rendering — hides the "Properties" section header so the pane
   *  reads as just rows + "+ Add property". Used by the right-sidebar
   *  variant where the panel chrome already labels what the user is
   *  looking at, so the inline header is redundant. */
  compact?: boolean;
  /** Hide the inline "+ Add property" affordance. The editor pane sets
   *  this so the only ways to add a property are the more-menu / tab
   *  context menu / command palette (which all dispatch
   *  `file:add-property` and insert directly into the frontmatter). The
   *  right-sidebar Properties panel still passes `hideAdd={false}` so
   *  its dedicated button stays visible. */
  hideAdd?: boolean;
}

// Obsidian-style Properties pane. Renders typed rows above the note body and
// (when editable) the inline "Add property" affordance.
//
// Visibility:
//   - editable + has props      → header + rows + "Add property"
//   - editable + empty props    → "Add property" only (no header — feels lighter)
//   - read-only + has props     → header + rows
//   - read-only + empty props   → null (collapsed, same as before)
//
// Editing flow:
//   1. PropertyRow → EditableValue calls onCommit(next) with the new value
//      OR AddPropertyRow → onAdd(key, defaultValue)
//   2. PropertiesPane sends `PATCH /api/vault/items/{id}/properties` with
//      `{set: {[key]: value}}` — single-row update is safe with the audit
//      triggers (per memory note).
//   3. SWR cache for the item detail is mutated; downstream readers re-render
//      with the new content.
export function PropertiesPane({
  properties,
  itemId,
  onOpenLink,
  compact = false,
  hideAdd = false,
}: PropertiesPaneProps) {
  const { mutate } = useSWRConfig();

  // Vault-wide property type registry. Used to OVERRIDE the inferred
  // type for properties whose value alone doesn't reveal their shape —
  // most notably list-type properties whose current value is `null`
  // (the backend collapses `categories: []` → bare `categories:` in
  // YAML; that round-trips as null and `inferPropertyType` then
  // returns `text`, even though the vault registry says this key is a
  // list). Without this, picking an existing list property from
  // suggestions would render as a single-line text input — QA round
  // 3's "still single entry for existing properties" complaint.
  const { data: vaultProps } = useSWR<VaultPropertyRegistry[]>(
    "/api/properties",
    fetcher,
  );
  const registryByName = useMemo(() => {
    const map = new Map<string, PropertyType>();
    for (const p of vaultProps ?? []) {
      // Skip `automatic` — fall back to the inferred type when nothing
      // explicit is known so brand-new untyped properties don't get
      // accidentally promoted.
      if (p.type === "automatic") continue;
      map.set(p.name.toLowerCase(), p.type);
    }
    return map;
  }, [vaultProps]);
  const overrideTypeFromRegistry = useCallback(
    (p: Property): Property => {
      const registered = registryByName.get(p.key.toLowerCase());
      if (!registered) return p;
      if (registered === p.type) return p;
      // Don't downgrade a scalar value that's clearly typed
      // (e.g. a number stored at this key on this note) just because
      // the vault registry says something else. Only override when
      // the inferred type is `text` (the ambiguous-fallback case).
      if (p.type !== "text") return p;
      return { ...p, type: registered };
    },
    [registryByName],
  );

  // Inline error banner replaces the prior `window.alert(...)` flow — mirrors
  // Inline error banner replaces the prior blocking-dialog flow — mirrors
  // the title-rename popover pattern in EditableHeading. Auto-dismisses after
  // ~3 seconds so it doesn't linger after the user has moved on. Null = no
  // error showing.
  const [error, setError] = useState<string | null>(null);
  // The key the user just added via `+ Add property`. The matching
  // PropertyRow mounts with `autoFocus` so the caret lands in its value
  // field — no extra click needed to start typing the value.
  //
  // We *do* need to clear it once consumed: while non-null, it props up
  // `showAdd` so the pane stays mounted across the commit-to-PATCH
  // window. If we leave it set forever, deleting every property leaves
  // a stray "+ Add property" button on disk because `showAdd` stays
  // true. The effect below clears it the moment the new property lands
  // in `properties` — PropertyRow has already captured `autoFocus=true`
  // into its useState initializer at mount, so clearing later is safe.
  const [justAddedKey, setJustAddedKey] = useState<string | null>(null);
  useEffect(() => {
    if (!error) return;
    const id = window.setTimeout(() => setError(null), 3000);
    return () => window.clearTimeout(id);
  }, [error]);

  // Once the just-added property lands in `properties`, the new
  // PropertyRow has already mounted and captured `autoFocus=true` in its
  // useState initializer — keeping `justAddedKey` set past that point
  // serves no purpose and prevents `showAdd` from collapsing when the
  // user later deletes every property. Defer the clear by one macrotask
  // so React commits the row mount first.
  useEffect(() => {
    if (justAddedKey == null) return;
    if (!properties.some((p) => p.key === justAddedKey)) return;
    const t = window.setTimeout(() => setJustAddedKey(null), 0);
    return () => window.clearTimeout(t);
  }, [properties, justAddedKey]);

  // Counter bumped whenever the command palette's "Add file property" fires
  // for this note. The AddPropertyRow watches it via `openSignal` and pops
  // itself open (focused, with suggestions visible). We compare detail.itemId
  // strictly so a multi-pane workspace only opens the row in the active note.
  const [addPropertySignal, setAddPropertySignal] = useState(0);
  // Whether an "Add file property" request is currently in-flight. Forces
  // the AddPropertyRow to render even on an empty + `hideAdd` pane so the
  // user has somewhere for the name input to land. Cleared when the row
  // closes (commit OR cancel), via `onClose` below.
  const [addPropertyRequested, setAddPropertyRequested] = useState(false);
  useEffect(() => {
    if (itemId == null) return;
    if (typeof window === "undefined") return;
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ itemId?: number }>).detail;
      if (detail?.itemId === itemId) {
        setAddPropertySignal((n) => n + 1);
        setAddPropertyRequested(true);
      }
    };
    window.addEventListener("obs:add-file-property", handler);
    return () => window.removeEventListener("obs:add-file-property", handler);
  }, [itemId]);

  // Extracted so the 3 catch sites stay short and consistent. Pulls the
  // server-side detail from ApiError if present, otherwise falls back to the
  // Error's plain message, otherwise a generic label.
  const reportError = useCallback((e: unknown, fallback: string) => {
    const msg = (e as Error)?.message;
    setError(msg && msg.trim() ? msg : fallback);
  }, []);

  const patchProperties = useCallback(
    async (set: Record<string, unknown>) => {
      if (itemId == null) return;
      try {
        await mutationFetcher(`/api/vault/items/${itemId}/properties`, {
          arg: { set },
          method: "PATCH",
        });
        await mutate(`/api/vault/items/${itemId}`);
        // The vault-wide All-Properties aggregate (right sidebar) needs to
        // pick up new keys + bumped counts. Without this, adding "hello"
        // here leaves the right sidebar showing only the locked defaults.
        await mutate("/api/properties");
      } catch (e) {
        reportError(e, "Property update failed");
      }
    },
    [itemId, mutate, reportError],
  );

  const removeProperty = useCallback(
    async (key: string) => {
      if (itemId == null) return;
      try {
        await mutationFetcher(`/api/vault/items/${itemId}/properties`, {
          arg: { remove: [key] },
          method: "PATCH",
        });
        await mutate(`/api/vault/items/${itemId}`);
        // Same reason as patchProperties — counts must decrement, and a
        // property used only by this note should drop out of the aggregate.
        await mutate("/api/properties");
      } catch (e) {
        reportError(e, "Failed to remove property");
      }
    },
    [itemId, mutate, reportError],
  );

  // Vault-wide property type change. Mirrors the right-sidebar All-Properties
  // panel — the type is stored in `vault_property_types`, so changing it here
  // affects every note that uses this key. SWR invalidates both the property
  // aggregate and this note's detail so the row re-types immediately.
  const changeType = useCallback(
    async (key: string, type: PropertyType) => {
      try {
        await mutationFetcher(`/api/properties/${encodeURIComponent(key)}/type`, {
          arg: { type },
          method: "PATCH",
        });
        await mutate("/api/properties");
        if (itemId != null) await mutate(`/api/vault/items/${itemId}`);
      } catch (e) {
        reportError(e, "Failed to change property type");
      }
    },
    [itemId, mutate, reportError],
  );

  const editable = itemId != null;
  // When `hideAdd` is set (editor pane), suppress the "+ Add property"
  // button only on an empty pane with no in-flight add request. Once the
  // user has added at least one property (or just invoked "Add file
  // property" from the menu / command palette), the inline button / row
  // becomes available so they can land the cursor in the name field
  // without re-opening a menu.
  //
  // `justAddedKey != null` keeps the pane mounted across the brief window
  // between `commitFromSuggestion` and the PATCH landing in SWR. Without
  // it, `addPropertyRequested` flips to false (via onClose) BEFORE the new
  // property appears in `properties`, the pane returns null, the
  // AddPropertyRow unmounts and loses its `lastSignalRef`. When the PATCH
  // lands and the pane re-mounts, the still-stale `openSignal` reopens
  // AddPropertyRow — stealing focus from the just-mounted value field.
  const showAdd =
    editable &&
    (!hideAdd ||
      properties.length > 0 ||
      addPropertyRequested ||
      justAddedKey != null);

  // Collapse the pane entirely when there's nothing to render — no rows
  // AND no "+ Add property" affordance.
  if (properties.length === 0 && !showAdd) return null;

  return (
    <section className="mb-6 relative" aria-label="Properties">
      {/* Inline error popover — replaces a prior native-dialog flow so a
          failed PATCH no longer interrupts the user with a blocking popup.
          `role="alert"` makes screen readers announce it; the manual close
          (X) lets keyboard users dismiss before the auto-timeout. */}
      {error ? (
        <div
          role="alert"
          className="mb-2 flex items-start gap-2 bg-obs-red text-white text-[13px] font-medium px-3 py-2 rounded-md shadow-md"
        >
          <span className="flex-1 min-w-0 whitespace-pre-line break-words">
            {error}
          </span>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setError(null)}
            className="shrink-0 -mr-1 -my-0.5 p-1 rounded hover:bg-black/20 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" strokeWidth={2} />
          </button>
        </div>
      ) : null}
      {!compact && properties.length > 0 ? (
        <div className="mb-2 text-[16px] font-medium text-[color:var(--obs-text,#dcddde)]">
          Properties
        </div>
      ) : null}
      <div className="flex flex-col gap-1.5">
        {properties.map((p) => (
          <PropertyRow
            key={p.key}
            property={overrideTypeFromRegistry(p)}
            onOpenLink={onOpenLink}
            onCommitValue={
              editable
                ? (next) => patchProperties({ [p.key]: next })
                : undefined
            }
            onRemove={editable ? removeProperty : undefined}
            onChangeType={editable ? changeType : undefined}
            autoFocus={p.key === justAddedKey}
          />
        ))}
        {showAdd ? (
          <AddPropertyRow
            existingKeys={properties.map((p) => p.key)}
            onAdd={(key, value) => {
              // Record the key BEFORE the PATCH resolves so the new
              // PropertyRow's first render (triggered by the SWR mutate)
              // sees `autoFocus={true}` and mounts directly into edit mode.
              setJustAddedKey(key);
              return patchProperties({ [key]: value });
            }}
            openSignal={addPropertySignal}
            // Clear the request flag the instant the row closes — covers
            // both "user committed a name" and "user clicked outside to
            // cancel". The empty-pane case (no properties yet, hideAdd on)
            // collapses the whole pane back to nothing on cancel.
            onClose={() => setAddPropertyRequested(false)}
          />
        ) : null}
      </div>
    </section>
  );
}
