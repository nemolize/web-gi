import { ChevronDown, ChevronUp } from "lucide-react";
import { useEffect, useRef } from "react";

import { HoldButton } from "@/components/HoldButton";
import { Joystick } from "@/components/Joystick";
import type { OrbitCamera } from "@/gi/camera";
import type { NavigationMode } from "@/gi/camera-input";
import type { StickVector } from "@/gi/joystick";
import {
  applyLift,
  applyLookStick,
  applyMoveStick,
  NEUTRAL_STICK,
} from "@/gi/joystick";

type JoystickControlsProps = {
  readonly navigationMode: NavigationMode;
  readonly getSceneFovY: () => number;
  readonly updateCamera: (
    transform: (camera: OrbitCamera) => OrbitCamera,
  ) => void;
};

const MAX_FRAME_SECONDS = 0.1;

export const JoystickControls = ({
  navigationMode,
  getSceneFovY,
  updateCamera,
}: JoystickControlsProps) => {
  const moveRef = useRef<StickVector>(NEUTRAL_STICK);
  const lookRef = useRef<StickVector>(NEUTRAL_STICK);
  const riseRef = useRef(false);
  const descendRef = useRef(false);
  const modeRef = useRef(navigationMode);

  useEffect(() => {
    modeRef.current = navigationMode;
  }, [navigationMode]);

  useEffect(() => {
    let frame = 0;
    let previous: number | null = null;
    const tick = (now: number): void => {
      frame = requestAnimationFrame(tick);
      const seconds =
        previous === null
          ? 0
          : Math.min((now - previous) / 1000, MAX_FRAME_SECONDS);
      previous = now;
      const move = moveRef.current;
      const look = lookRef.current;
      const moving = move.x !== 0 || move.y !== 0;
      const looking = look.x !== 0 || look.y !== 0;
      const lift = Number(riseRef.current) - Number(descendRef.current);
      if (seconds === 0 || (!moving && !looking && lift === 0)) return;
      updateCamera((camera) => {
        const moved = moving ? applyMoveStick(camera, move, seconds) : camera;
        const lifted = lift === 0 ? moved : applyLift(moved, lift, seconds);
        return looking
          ? applyLookStick(
              lifted,
              look,
              seconds,
              modeRef.current,
              getSceneFovY(),
            )
          : lifted;
      });
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [getSceneFovY, updateCamera]);

  return (
    <>
      <Joystick
        label="Move joystick"
        className="bottom-16 left-3"
        onChange={(stick) => {
          moveRef.current = stick;
        }}
      />
      <Joystick
        label="Look joystick"
        className="right-3 bottom-16"
        onChange={(stick) => {
          lookRef.current = stick;
        }}
      />
      <div className="absolute right-(--rise-column-right) bottom-16 z-20 flex flex-col gap-2">
        <HoldButton
          label="Rise"
          icon={ChevronUp}
          onHoldChange={(held) => {
            riseRef.current = held;
          }}
        />
        <HoldButton
          label="Descend"
          icon={ChevronDown}
          onHoldChange={(held) => {
            descendRef.current = held;
          }}
        />
      </div>
    </>
  );
};
