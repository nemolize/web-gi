import type { PointerEvent, RefObject } from "react";
import { useCallback, useEffect, useId, useRef, useState } from "react";

import type { CameraDirection } from "@/gi/camera";

type CameraNavigationProps = {
  readonly canvasRef: RefObject<HTMLCanvasElement | null>;
  readonly moveView: (direction: CameraDirection, distance: number) => void;
};

const DIRECTIONS = [
  {
    direction: "forward",
    label: "Forward",
    icon: "↑",
    key: "w",
    cell: "col-start-2",
  },
  { direction: "up", label: "Up", icon: "↑", key: "e", cell: "col-start-4" },
  {
    direction: "left",
    label: "Left",
    icon: "←",
    key: "a",
    cell: "col-start-1 row-start-2",
  },
  {
    direction: "backward",
    label: "Back",
    icon: "↓",
    key: "s",
    cell: "col-start-2 row-start-2",
  },
  {
    direction: "right",
    label: "Right",
    icon: "→",
    key: "d",
    cell: "col-start-3 row-start-2",
  },
  {
    direction: "down",
    label: "Down",
    icon: "↓",
    key: "q",
    cell: "col-start-4 row-start-2",
  },
] as const;

const STEP = 0.06;
const HOLD_DELAY_MS = 240;
const REPEAT_INTERVAL_MS = 50;

type Press = {
  readonly pointerId: number;
  timer: number;
  repeated: boolean;
};

export const CameraNavigation = ({
  canvasRef,
  moveView,
}: CameraNavigationProps) => {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const launcher = useRef<HTMLButtonElement>(null);
  const navigation = useRef<HTMLDivElement>(null);
  const press = useRef<Press | null>(null);

  const stop = useCallback((): void => {
    if (press.current === null) return;
    window.clearTimeout(press.current.timer);
    press.current = null;
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target;
      if (
        !(target instanceof Node) ||
        (target !== canvasRef.current &&
          navigation.current?.contains(target) !== true)
      )
        return;
      const direction = DIRECTIONS.find(
        ({ key }) => key === event.key.toLowerCase(),
      );
      if (
        direction === undefined ||
        event.defaultPrevented ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey
      )
        return;
      event.preventDefault();
      moveView(direction.direction, event.repeat ? STEP / 2 : STEP);
    };
    const onVisibilityChange = (): void => {
      if (document.hidden) stop();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("blur", stop);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("blur", stop);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      stop();
    };
  }, [canvasRef, moveView, stop]);

  const begin = (
    event: PointerEvent<HTMLButtonElement>,
    direction: CameraDirection,
  ): void => {
    if (event.button !== 0 || press.current !== null) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const repeat = (): void => {
      const current = press.current;
      if (current === null) return;
      current.repeated = true;
      moveView(direction, STEP / 2);
      current.timer = window.setTimeout(repeat, REPEAT_INTERVAL_MS);
    };
    press.current = {
      pointerId: event.pointerId,
      timer: window.setTimeout(repeat, HOLD_DELAY_MS),
      repeated: false,
    };
  };

  const end = (
    event: PointerEvent<HTMLButtonElement>,
    direction: CameraDirection,
  ): void => {
    const current = press.current;
    if (current === null || current.pointerId !== event.pointerId) return;
    stop();
    const { left, right, top, bottom } =
      event.currentTarget.getBoundingClientRect();
    if (
      !current.repeated &&
      event.clientX >= left &&
      event.clientX <= right &&
      event.clientY >= top &&
      event.clientY <= bottom
    )
      moveView(direction, STEP);
  };

  return (
    <div
      ref={navigation}
      className="absolute right-[max(0.75rem,env(safe-area-inset-right))] bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-20 flex flex-col-reverse items-end gap-2"
      onKeyDown={(event) => {
        if (!open || event.key !== "Escape") return;
        event.preventDefault();
        stop();
        setOpen(false);
        launcher.current?.focus();
      }}
    >
      <button
        type="button"
        ref={launcher}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          stop();
          setOpen(!open);
        }}
        className="min-h-11 rounded-full border border-neutral-700 bg-neutral-950/90 px-4 text-sm font-medium text-neutral-100 shadow-lg backdrop-blur hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
      >
        Move
      </button>
      <div id={panelId} hidden={!open}>
        <div
          role="group"
          aria-label="Move camera"
          className="grid grid-cols-[repeat(3,3rem)_3rem] grid-rows-2 gap-1 rounded-2xl border border-neutral-700 bg-neutral-950/90 p-2 shadow-lg backdrop-blur"
        >
          {DIRECTIONS.map(({ direction, label, icon, key, cell }) => (
            <button
              key={direction}
              type="button"
              aria-label={`Move ${direction}`}
              aria-keyshortcuts={key.toUpperCase()}
              className={`${cell} flex h-12 touch-none flex-col items-center justify-center rounded-lg bg-neutral-800 text-[0.6875rem] leading-none text-neutral-100 select-none hover:bg-neutral-700 focus-visible:outline-2 focus-visible:outline-sky-400 active:bg-sky-800`}
              onPointerDown={(event) => begin(event, direction)}
              onPointerUp={(event) => end(event, direction)}
              onPointerCancel={(event) => {
                if (press.current?.pointerId === event.pointerId) stop();
              }}
              onLostPointerCapture={(event) => {
                if (press.current?.pointerId === event.pointerId) stop();
              }}
              onContextMenu={(event) => event.preventDefault()}
              onClick={(event) => {
                if (event.detail === 0) moveView(direction, STEP);
              }}
            >
              <span aria-hidden="true" className="mb-1 text-lg">
                {icon}
              </span>
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
