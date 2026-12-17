import { useContext, useId, useState } from "react";

import { PinContext } from "@/components/Pinnable";
import { PIN_SECTIONS, type PinId, type PinSectionTitle } from "@/utils/pins";
import { readStored, writeStored } from "@/utils/storage";

export type SliderProps = {
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number | "any";
  readonly format: (value: number) => string;
  readonly onChange: (value: number) => void;
  readonly disabled?: boolean;
  readonly shown?: number;
};

export const Slider = ({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
  disabled,
  shown = value,
}: SliderProps) => (
  <label
    className={`block text-sm ${
      disabled === true ? "text-neutral-600" : "text-neutral-200"
    }`}
  >
    <span className="flex justify-between">
      <span>{label}</span>
      <span className="font-mono text-neutral-400">{format(shown)}</span>
    </span>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      onChange={(event) => {
        onChange(Number(event.target.value));
      }}
      className="mt-1 w-full accent-sky-400"
    />
  </label>
);

const COLLAPSED_STORAGE_KEY = "web-gi.collapsed-sections";

const loadCollapsed = (): readonly string[] => {
  const stored = readStored(COLLAPSED_STORAGE_KEY);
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

export const Section = ({
  title,
  pinSection,
  children,
}: {
  readonly title: string;
  readonly pinSection?: PinSectionTitle;
  readonly children: React.ReactNode;
}) => {
  const key = pinSection ?? title;
  const bodyId = useId();
  const [open, setOpen] = useState(() => !loadCollapsed().includes(key));
  const pinContext = useContext(PinContext);
  const ids: readonly PinId[] =
    pinSection === undefined
      ? []
      : (PIN_SECTIONS.find((section) => section.title === pinSection)?.ids ??
        []);
  const allPinned =
    ids.length > 0 && ids.every((id) => pinContext?.pins.includes(id) === true);

  const toggleOpen = (): void => {
    const next = !open;
    setOpen(next);
    const rest = loadCollapsed().filter((item) => item !== key);
    writeStored(
      COLLAPSED_STORAGE_KEY,
      JSON.stringify(next ? rest : [...rest, key]),
    );
  };

  return (
    <section
      aria-label={title}
      className="space-y-2 border-t border-neutral-800 pt-3 first:border-0 first:pt-0"
    >
      <div className="flex items-center gap-1">
        <h2 className="min-w-0 grow text-xs font-semibold tracking-widest text-neutral-500 uppercase">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={toggleOpen}
            className="flex w-full items-center gap-1 rounded py-1 text-left uppercase focus-visible:outline-2 focus-visible:outline-sky-400"
          >
            <span aria-hidden="true">{open ? "▾" : "▸"}</span>
            {title}
          </button>
        </h2>
        {pinContext !== null && ids.length > 0 && (
          <button
            type="button"
            aria-pressed={allPinned}
            title={`Pin ${title} section`}
            onClick={() => {
              pinContext.setPinned(ids, !allPinned);
            }}
            className={`grid size-9 shrink-0 place-items-center rounded focus-visible:outline-2 focus-visible:outline-sky-400 ${
              allPinned
                ? "bg-sky-500/30"
                : "opacity-40 grayscale hover:opacity-100"
            }`}
          >
            <span aria-hidden="true">📌</span>
            <span className="sr-only">Pin {title} section</span>
          </button>
        )}
      </div>
      {/* Hidden, not unmounted: a pinned control keeps its tray copy alive. */}
      <div id={bodyId} hidden={!open} className="space-y-2">
        {children}
      </div>
    </section>
  );
};
