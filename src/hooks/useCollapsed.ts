import { useState } from "react";

import { readStored, writeStored } from "@/utils/storage";

export const PANEL_COLLAPSED_STORAGE_KEY = "web-gi.collapsed-sections";
export const TRAY_COLLAPSED_STORAGE_KEY = "web-gi.collapsed-tray-sections";

const load = (storageKey: string): readonly string[] => {
  const stored = readStored(storageKey);
  if (stored === null) return [];
  try {
    const value: unknown = JSON.parse(stored);
    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === "string")
      : [];
  } catch (error) {
    if (error instanceof SyntaxError) return [];
    throw error;
  }
};

export const useCollapsed = (storageKey: string, key: string) => {
  const [open, setOpen] = useState(() => !load(storageKey).includes(key));
  const toggle = (): void => {
    const next = !open;
    setOpen(next);
    const rest = load(storageKey).filter((item) => item !== key);
    writeStored(storageKey, JSON.stringify(next ? rest : [...rest, key]));
  };
  return { open, toggle };
};
