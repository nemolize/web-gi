import { Pin } from "lucide-react";
import { createContext, type ReactNode, useContext, useEffect } from "react";
import { createPortal } from "react-dom";

import type { PinId } from "@/utils/pins";

type PinContextValue = {
  readonly pins: readonly PinId[];
  readonly togglePin: (id: PinId) => void;
  readonly setPinned: (ids: readonly PinId[], pinned: boolean) => void;
  // Returns the call that takes the control off the view again.
  readonly showPin: () => () => void;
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
  const pinned = context?.pins.includes(id) === true;
  const showPin = context?.showPin;
  useEffect(() => {
    if (pinned) return showPin?.();
    return undefined;
  }, [pinned, showPin]);
  if (context === null) return children;

  const { togglePin, tray } = context;
  const name = group === undefined ? label : `${group}: ${label}`;
  const slot = tray?.querySelector(`[data-pin-slot="${id}"]`);
  return (
    <>
      <div className="flex items-center gap-1">
        <div className="min-w-0 grow">{children}</div>
        <button
          type="button"
          aria-pressed={pinned}
          title={`Pin ${name}`}
          onClick={() => {
            togglePin(id);
          }}
          className={`grid size-9 shrink-0 place-items-center rounded focus-visible:outline-2 focus-visible:outline-sky-400 ${
            pinned ? "bg-sky-500/30" : "opacity-40 hover:opacity-100"
          }`}
        >
          <Pin aria-hidden="true" className="size-5 text-neutral-100" />
          {/* Not aria-label: that would also match a search for the control. */}
          <span className="sr-only">Pin {name}</span>
        </button>
      </div>
      {pinned && slot != null && createPortal(children, slot)}
    </>
  );
};
