import type { PointerEvent as ReactPointerEvent } from "react";
import { useRef, useState } from "react";

import type { StickVector } from "@/gi/joystick";
import { NEUTRAL_STICK, stickVector } from "@/gi/joystick";

type JoystickProps = {
  readonly label: string;
  readonly className: string;
  readonly onChange: (stick: StickVector) => void;
};

const BASE_PX = 96;
const KNOB_PX = 40;
const TRAVEL_PX = (BASE_PX - KNOB_PX) / 2;

export const Joystick = ({ label, className, onChange }: JoystickProps) => {
  const pointerRef = useRef<number | null>(null);
  const [knob, setKnob] = useState<StickVector>(NEUTRAL_STICK);

  const track = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const rect = event.currentTarget.getBoundingClientRect();
    const stick = stickVector(
      event.clientX - (rect.left + rect.width / 2),
      event.clientY - (rect.top + rect.height / 2),
      TRAVEL_PX,
    );
    setKnob(stick);
    onChange(stick);
  };
  const release = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (pointerRef.current !== event.pointerId) return;
    pointerRef.current = null;
    setKnob(NEUTRAL_STICK);
    onChange(NEUTRAL_STICK);
  };

  return (
    <div
      role="application"
      aria-label={label}
      onPointerDown={(event) => {
        if (event.button !== 0 || pointerRef.current !== null) return;
        pointerRef.current = event.pointerId;
        event.currentTarget.setPointerCapture(event.pointerId);
        track(event);
      }}
      onPointerMove={(event) => {
        if (pointerRef.current === event.pointerId) track(event);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      style={{ width: BASE_PX, height: BASE_PX }}
      className={`absolute z-20 touch-none rounded-full border border-neutral-700 bg-neutral-950/60 backdrop-blur select-none ${className}`}
    >
      <div
        aria-hidden="true"
        style={{
          width: KNOB_PX,
          height: KNOB_PX,
          transform: `translate(${String(knob.x * TRAVEL_PX)}px, ${String(knob.y * TRAVEL_PX)}px)`,
        }}
        className="pointer-events-none absolute top-1/2 left-1/2 -mt-5 -ml-5 rounded-full bg-neutral-300/80"
      />
    </div>
  );
};
