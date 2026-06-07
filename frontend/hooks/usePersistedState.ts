"use client";

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

// useState that mirrors itself to localStorage under `key`.
//
// Hydration strategy mirrors `useHotkeyBindings`: the first render returns
// `initial` (so the SSR HTML and the first client paint produce identical
// markup — no Radix/useId mismatch downstream), and the post-mount effect
// swaps in any persisted value. Subsequent state changes persist back.
//
// Pass `null` for `key` to skip persistence entirely (useful when the parent
// doesn't yet know which key to use, e.g. an item id hasn't loaded). When
// the key changes, the hook rehydrates from the new slot.
export function usePersistedState<T>(
  key: string | null,
  initial: T,
): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(initial);
  const lastHydratedKey = useRef<string | null>(null);
  // Hold the latest `initial` in a ref so the hydration effect can reset to
  // it on a key change without taking `initial` as a dep (which would
  // re-fire the effect every render when `initial` is an inline object).
  const initialRef = useRef(initial);
  initialRef.current = initial;

  // Hydrate from localStorage whenever the key changes (also covers the
  // initial mount — `lastHydratedKey` starts as null). When the new key
  // has no persisted value, reset to `initial` so state doesn't bleed
  // from the previous key.
  useEffect(() => {
    if (key === null) {
      lastHydratedKey.current = null;
      return;
    }
    if (lastHydratedKey.current === key) return;
    lastHydratedKey.current = key;
    if (typeof window === "undefined") return;
    let parsed: T | undefined;
    try {
      const raw = window.localStorage.getItem(key);
      if (raw !== null) {
        parsed = JSON.parse(raw) as T;
      }
    } catch {
      // Bad JSON or storage disabled — fall through and reset to initial.
    }
    setValue(parsed !== undefined ? parsed : initialRef.current);
  }, [key]);

  // Persist on change, but only after we've hydrated from this key (so a
  // fresh render with defaults doesn't immediately overwrite the stored
  // value before we've had a chance to read it).
  useEffect(() => {
    if (key === null) return;
    if (lastHydratedKey.current !== key) return;
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Quota / disabled storage — silently fail to match existing
      // `loadStored` / `storeValue` semantics in this codebase.
    }
  }, [key, value]);

  return [value, setValue];
}
