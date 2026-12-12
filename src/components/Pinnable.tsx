import { createContext, type ReactNode, useContext } from "react";
import { createPortal } from "react-dom";

import { PIN_IDS, type PinId } from "@/hooks/usePins";

type PinContextValue = {
  readonly pins: readonly PinId[];
  readonly togglePin: (id: PinId) => void;
  readonly tray: HTMLElement | null;
};

export const PinContext = createContext<PinContextValue | null>(null);

type PinnableProps = {
  readonly id: PinId;
  readonly label: string;
  readonly group?: string;
  readonly children: ReactNode;
};

export const Pinnable = ({ id, label, group, children }: PinnableProps) => {
  const context = useContext(PinContext);
  if (context === null) return children;

  const { pins, togglePin, tray } = context;
  const pinned = pins.includes(id);
  const name = group === undefined ? label : `${group}: ${label}`;

  return (
    <>
      <div className="flex items-center gap-1">
        <div className="min-w-0 grow">
          {pinned ? (
            <p className="text-sm text-neutral-500">{label} — on screen</p>
          ) : (
            children
          )}
        </div>
        <button
          type="button"
          aria-pressed={pinned}
          title={`Pin ${name}`}
          onClick={() => {
            togglePin(id);
          }}
          className={`grid size-9 shrink-0 place-items-center rounded focus-visible:outline-2 focus-visible:outline-sky-400 ${
            pinned ? "bg-sky-500/30" : "opacity-40 grayscale hover:opacity-100"
          }`}
        >
          <span aria-hidden="true">📌</span>
          {/* Not aria-label: that would also match a search for the control. */}
          <span className="sr-only">Pin {name}</span>
        </button>
      </div>
      {pinned &&
        tray !== null &&
        createPortal(
          <div
            style={{ order: PIN_IDS.indexOf(id) }}
            className="rounded-xl border border-neutral-700 bg-neutral-950/80 px-3 py-1.5 backdrop-blur"
          >
            {group !== undefined && (
              <p className="text-xs text-neutral-400">{group}</p>
            )}
            {children}
          </div>,
          tray,
        )}
    </>
  );
};
