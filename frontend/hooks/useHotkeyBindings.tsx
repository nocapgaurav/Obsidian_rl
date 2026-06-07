"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import useSWR from "swr";

import { fetcher, mutationFetcher } from "@/lib/fetcher";
import { PRIORITY_HOTKEYS, type KeyBinding } from "@/lib/hotkeys";

/**
 * Single source of truth for keyboard bindings at runtime.
 *
 * `bindings` maps command id → list of KeyBindings (Obsidian lets you bind
 * multiple combos to the same command). Defaults come from
 * `PRIORITY_HOTKEYS`; user overrides are persisted to the backend via
 * `/api/settings/hotkeys/{command_id}` and cached locally via SWR.
 *
 * `capturing` holds the command id currently waiting for a key press, or
 * `null`. While non-null, the global hotkey listener skips dispatching so
 * the rebinding flow can capture without colliding with the live shortcut.
 *
 * The server stores OVERRIDES — a diff from defaults. An override of
 * `null`/`[]` means the user explicitly cleared a default binding; an
 * override of a list replaces it entirely; absence means "default stands".
 * This component owns the merge so consumers only see the resolved map.
 */

const ENDPOINT = "/api/settings/hotkeys";

/** Hard ceiling on how many bindings can be attached to a single command.
 *  Real Obsidian doesn't enforce a number, but in practice >5 is rare and
 *  unbounded growth would let a careless user pile up duplicate-looking
 *  rows that bloat the settings table. 20 is the visible cap. */
export const MAX_BINDINGS_PER_COMMAND = 20;

interface HotkeyBindingsContextValue {
  bindings: ReadonlyMap<string, readonly KeyBinding[]>;
  capturing: string | null;
  startCapturing: (commandId: string) => void;
  cancelCapturing: () => void;
  addBinding: (commandId: string, binding: KeyBinding) => void;
  removeBinding: (commandId: string, index: number) => void;
  /** Reset this command's bindings to whatever the catalog declares as
   *  its default. Internally clears the server-side override row so the
   *  command falls through to `PRIORITY_HOTKEYS`. No-op for commands
   *  that have no default. */
  restoreDefault: (commandId: string) => void;
}

const HotkeyBindingsContext = createContext<HotkeyBindingsContextValue | null>(null);

interface OverridesResponse {
  overrides: Record<string, KeyBinding[] | null>;
}

function buildDefaults(): Map<string, KeyBinding[]> {
  const initial = new Map<string, KeyBinding[]>();
  for (const def of PRIORITY_HOTKEYS) {
    if (def.defaultBinding) initial.set(def.id, [def.defaultBinding]);
  }
  return initial;
}

/** Default binding list (or undefined when the command has no default). */
function defaultsFor(commandId: string): KeyBinding[] | undefined {
  for (const def of PRIORITY_HOTKEYS) {
    if (def.id === commandId) return def.defaultBinding ? [def.defaultBinding] : [];
  }
  return undefined;
}

/** Merge defaults with the server-side override map. Returns the *resolved*
 *  bindings the rest of the app should react to. */
function mergeOverrides(
  overrides: Record<string, KeyBinding[] | null> | undefined,
): Map<string, KeyBinding[]> {
  const merged = buildDefaults();
  if (!overrides) return merged;
  for (const [id, list] of Object.entries(overrides)) {
    if (list === null || (Array.isArray(list) && list.length === 0)) {
      merged.delete(id);
    } else if (Array.isArray(list)) {
      merged.set(id, list);
    }
  }
  return merged;
}

export function HotkeyBindingsProvider({ children }: { children: ReactNode }) {
  const { data, mutate } = useSWR<OverridesResponse>(ENDPOINT, fetcher, {
    revalidateOnFocus: false,
  });

  // Always render with the defaults first (so SSR + initial CSR trees match)
  // and the merged map after hydration. `useMemo` keeps the reference stable
  // across renders that don't change the source data — important because
  // consumers use this map as an effect dependency (useGlobalHotkeys).
  const bindings = useMemo(
    () => mergeOverrides(data?.overrides),
    [data?.overrides],
  );

  const [capturing, setCapturing] = useState<string | null>(null);

  const startCapturing = useCallback((commandId: string) => {
    setCapturing(commandId);
  }, []);

  const cancelCapturing = useCallback(() => {
    setCapturing(null);
  }, []);

  /** Push the user's new binding list for a command up to the server.
   *  We optimistically update the SWR cache so the UI reflects the change
   *  immediately, then send the PATCH and let SWR revalidate. */
  const persistOverride = useCallback(
    (commandId: string, nextList: KeyBinding[]) => {
      // What does the server actually need? We compare against defaults:
      //   - nextList equals defaults → DELETE the override row
      //   - nextList is empty       → PATCH with bindings: null (cleared)
      //   - otherwise               → PATCH with bindings: nextList
      const defaults = defaultsFor(commandId);

      const nextOverrides: Record<string, KeyBinding[] | null> = {
        ...(data?.overrides ?? {}),
      };

      const equalsDefaults =
        defaults !== undefined &&
        defaults.length === nextList.length &&
        defaults.every((d, i) => bindingsEqual(d, nextList[i]));

      void mutate(
        async () => {
          if (equalsDefaults) {
            // Remove the override entirely — server returns the latest map.
            return mutationFetcher<OverridesResponse>(
              `${ENDPOINT}/${encodeURIComponent(commandId)}`,
              undefined,
              "DELETE",
            );
          }
          return mutationFetcher<OverridesResponse, { bindings: KeyBinding[] | null }>(
            `${ENDPOINT}/${encodeURIComponent(commandId)}`,
            { arg: { bindings: nextList.length === 0 ? null : nextList } },
            "PATCH",
          );
        },
        {
          // Optimistic: reflect the change locally before the network lands.
          optimisticData: (() => {
            const opt = { ...nextOverrides };
            if (equalsDefaults) {
              delete opt[commandId];
            } else {
              opt[commandId] = nextList.length === 0 ? null : nextList;
            }
            return { overrides: opt };
          })(),
          rollbackOnError: true,
          revalidate: false,
        },
      ).catch(() => {
        // SWR's rollbackOnError already restored the cache; nothing else
        // to do. Errors are silent — matches the previous localStorage
        // store's "best effort" semantics.
      });
    },
    [data?.overrides, mutate],
  );

  const addBinding = useCallback(
    (commandId: string, binding: KeyBinding) => {
      const current = bindings.get(commandId) ?? [];
      // De-dup: silently ignore an add that would produce a chip identical
      // to one already on this row. Without this, pressing the same combo
      // twice during the capture flow yields two visually-identical pills,
      // which feels broken — even though the underlying keystroke would
      // only fire the command once. Cross-command duplicates are still
      // allowed (they surface as the coral "conflict" pill instead).
      if (current.some((b) => bindingsEqual(b, binding))) return;
      // Cap at MAX_BINDINGS_PER_COMMAND. The HotkeysPage UI disables the
      // `+` button when this is reached, so hitting this branch only
      // happens via a stale capture session — silently no-op.
      if (current.length >= MAX_BINDINGS_PER_COMMAND) return;
      // APPEND the new binding to the end of the list. Combined with
      // the chip cluster's `flex-wrap + spacer` layout in HotkeysPage,
      // this gives: while row 1 has space, the new chip joins it on
      // the right; once row 1 is full, the new chip wraps to row 2
      // and lands at its LEFT edge. Effectively, a new binding always
      // "lands at the next available slot," which the UX brief
      // expressed as "add from the second row not the first" — i.e.
      // overflow naturally feeds row 2 rather than reflowing row 1.
      persistOverride(commandId, [...current, binding]);
    },
    [bindings, persistOverride],
  );

  const removeBinding = useCallback(
    (commandId: string, index: number) => {
      const current = bindings.get(commandId);
      if (!current) return;
      const filtered = current.filter((_, i) => i !== index);
      persistOverride(commandId, filtered);
    },
    [bindings, persistOverride],
  );

  const restoreDefault = useCallback(
    (commandId: string) => {
      // Roll the live binding list back to the catalog default. The
      // `persistOverride` helper detects "equals defaults" and DELETEs
      // the override row server-side, so this cleanly returns the
      // command to its factory state instead of writing a redundant
      // override that matches the default.
      const defaults = defaultsFor(commandId);
      if (defaults === undefined) return;
      persistOverride(commandId, defaults);
    },
    [persistOverride],
  );

  const value = useMemo<HotkeyBindingsContextValue>(
    () => ({
      bindings,
      capturing,
      startCapturing,
      cancelCapturing,
      addBinding,
      removeBinding,
      restoreDefault,
    }),
    [
      bindings,
      capturing,
      startCapturing,
      cancelCapturing,
      addBinding,
      removeBinding,
      restoreDefault,
    ],
  );

  return (
    <HotkeyBindingsContext.Provider value={value}>
      {children}
    </HotkeyBindingsContext.Provider>
  );
}

export function useHotkeyBindings(): HotkeyBindingsContextValue {
  const ctx = useContext(HotkeyBindingsContext);
  if (!ctx) {
    throw new Error("useHotkeyBindings must be used inside <HotkeyBindingsProvider>");
  }
  return ctx;
}

// The frontend `KeyBinding` only models `ctrl/shift/alt/key` (cmdKey is
// folded into ctrl by `bindingMatches`). The backend tolerates an extra
// `meta` field but it's not part of the local type — don't compare it here.
function bindingsEqual(a: KeyBinding, b: KeyBinding): boolean {
  return (
    a.key === b.key &&
    !!a.ctrl === !!b.ctrl &&
    !!a.shift === !!b.shift &&
    !!a.alt === !!b.alt
  );
}
