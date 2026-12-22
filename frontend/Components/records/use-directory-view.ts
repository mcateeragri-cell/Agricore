"use client";
import { useCallback, useEffect, useState } from "react";
import { readView, writeView } from "@/lib/directory-view-memory";
// The directory parent is keyed by workspaceKey; each field has a distinct key.
export function useDirectoryView<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(initial);
  const [ready, setReady] = useState(false);
  useEffect(() => { setValue(readView(key, initial)); setReady(true); }, [key, initial]);
  const update = useCallback((next: T) => { setValue(next); writeView(key, next); }, [key]);
  return [ready ? value : initial, update] as const;
}
