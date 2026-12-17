import type { LucideIcon } from "lucide-react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { useRef } from "react";

type HoldButtonProps = {
  readonly label: string;
  readonly icon: LucideIcon;
  readonly onHoldChange: (held: boolean) => void;
};

export const HoldButton = ({
  label,
  icon: Icon,
  onHoldChange,
}: HoldButtonProps) => {
  const pointerRef = useRef<number | null>(null);

  const release = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    if (pointerRef.current !== event.pointerId) return;
    pointerRef.current = null;
    onHoldChange(false);
  };

  return (
    <button
      type="button"
      aria-label={label}
      onPointerDown={(event) => {
        if (event.button !== 0 || pointerRef.current !== null) return;
        pointerRef.current = event.pointerId;
        event.currentTarget.setPointerCapture(event.pointerId);
        onHoldChange(true);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      className="size-11 touch-none rounded-full border border-neutral-700 bg-neutral-950/60 text-neutral-200 backdrop-blur select-none active:bg-neutral-700"
    >
      <Icon aria-hidden="true" className="mx-auto size-5" />
    </button>
  );
};
