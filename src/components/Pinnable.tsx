import { Pin } from "lucide-react";
import { createContext, type ReactNode, useContext, useEffect } from "react";
import { createPortal } from "react-dom";

import { PIN_SECTIONS, type PinId, type PinSectionTitle } from "@/utils/pins";

type PinContextValue = {
  readonly pins: readonly PinId[];
  readonly togglePin: (id: PinId) => void;
  readonly setPinned: (ids: readonly PinId[], pinned: boolean) => void;
  readonly mounted: readonly PinId[];
  readonly mount: (id: PinId) => () => void;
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
  const mount = context?.mount;
  useEffect(() => mount?.(id), [id, mount]);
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
        <PinButton
          pressed={pinned}
          label={`Pin ${name}`}
          onClick={() => {
            togglePin(id);
          }}
        />
      </div>
      {pinned && slot != null && createPortal(children, slot)}
    </>
  );
};

type PinButtonProps = {
  readonly pressed: boolean;
  readonly label: string;
  readonly onClick: () => void;
};

const PinButton = ({ pressed, label, onClick }: PinButtonProps) => (
  <button
    type="button"
    aria-pressed={pressed}
    title={label}
    onClick={onClick}
    className={`grid size-9 shrink-0 place-items-center rounded focus-visible:outline-2 focus-visible:outline-sky-400 ${
      pressed ? "bg-sky-500/30" : "opacity-40 hover:opacity-100"
    }`}
  >
    <Pin aria-hidden="true" className="size-5 text-neutral-100" />
    {/* Not aria-label: that would also match a search for the control. */}
    <span className="sr-only">{label}</span>
  </button>
);

export const SectionPinButton = ({
  section,
  title,
}: {
  readonly section: PinSectionTitle;
  readonly title: string;
}) => {
  const context = useContext(PinContext);
  if (context === null) return null;
  const ids =
    PIN_SECTIONS.find((entry) => entry.title === section)?.ids.filter((id) =>
      context.mounted.includes(id),
    ) ?? [];
  if (ids.length === 0) return null;
  const allPinned = ids.every((id) => context.pins.includes(id));
  return (
    <PinButton
      pressed={allPinned}
      label={`Pin ${title} section`}
      onClick={() => {
        context.setPinned(ids, !allPinned);
      }}
    />
  );
};
