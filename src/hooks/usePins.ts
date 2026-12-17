import { useCallback, useState } from "react";

import { PIN_IDS, type PinId } from "@/utils/pins";
import { readStored, writeStored } from "@/utils/storage";

export const PINS_STORAGE_KEY = "web-gi.pinned-controls";

const DEFAULT_PINS: readonly PinId[] = ["scene", "sunHour"];

const parsePins = (stored: string): readonly PinId[] => {
  let value: unknown;
  try {
    value = JSON.parse(stored);
  } catch (error) {
    if (error instanceof SyntaxError) return DEFAULT_PINS;
    throw error;
  }
  if (!Array.isArray(value)) return DEFAULT_PINS;
  return PIN_IDS.filter((id) => value.includes(id));
};

const loadPins = (): readonly PinId[] => {
  const stored = readStored(PINS_STORAGE_KEY);
  return stored === null ? DEFAULT_PINS : parsePins(stored);
};

export const usePins = () => {
  const [pins, setPins] = useState(loadPins);
  // A pinned control that the current settings hide takes no room on the view.
  const [shownCount, setShownCount] = useState(0);

  const showPin = useCallback((): (() => void) => {
    setShownCount((count) => count + 1);
    return () => {
      setShownCount((count) => count - 1);
    };
  }, []);

  const [mounted, setMounted] = useState<readonly PinId[]>([]);

  const mount = useCallback((id: PinId): (() => void) => {
    setMounted((current) => [...current, id]);
    return () => {
      setMounted((current) => {
        const index = current.indexOf(id);
        return current.filter((_, position) => position !== index);
      });
    };
  }, []);

  const setPinned = useCallback(
    (ids: readonly PinId[], pinned: boolean): void => {
      setPins((current) => {
        const next = pinned
          ? [...current, ...ids.filter((id) => !current.includes(id))]
          : current.filter((id) => !ids.includes(id));
        writeStored(PINS_STORAGE_KEY, JSON.stringify(next));
        return next;
      });
    },
    [],
  );

  const togglePin = useCallback((id: PinId): void => {
    setPins((current) => {
      const next = current.includes(id)
        ? current.filter((pinned) => pinned !== id)
        : [...current, id];
      writeStored(PINS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  return {
    pins,
    mounted,
    mount,
    togglePin,
    setPinned,
    showPin,
    anyPinShown: shownCount > 0,
  };
};
