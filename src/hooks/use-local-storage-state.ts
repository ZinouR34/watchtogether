"use client";

import { useCallback, useState } from "react";

function read<T>(key: string, initial: T, validate?: (value: unknown) => value is T): T {
  if (typeof window === "undefined") return initial;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return initial;
    const parsed = JSON.parse(raw) as unknown;
    return !validate || validate(parsed) ? (parsed as T) : initial;
  } catch {
    return initial; // storage unavailable (private mode, blocked site data) or corrupt
  }
}

/**
 * Per-browser preference persisted in localStorage. Intended for client-only
 * trees (the watch room mounts after the media connection is established), so
 * reading storage in the initial state does not cause hydration mismatches.
 */
export function useLocalStorageState<T>(key: string, initial: T, validate?: (value: unknown) => value is T) {
  const [value, setValue] = useState<T>(() => read(key, initial, validate));

  const update = useCallback(
    (next: T) => {
      setValue(next);
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // ignore
      }
    },
    [key],
  );

  return [value, update] as const;
}
