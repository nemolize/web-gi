import { useEffect, useRef } from "react";

import { Joystick } from "@/components/Joystick";
import type { OrbitCamera } from "@/gi/camera";
import type { NavigationMode } from "@/gi/camera-input";
import type { StickVector } from "@/gi/joystick";
import { applyLookStick, applyMoveStick, NEUTRAL_STICK } from "@/gi/joystick";

type JoystickControlsProps = {
  readonly navigationMode: NavigationMode;
  readonly updateCamera: (
    transform: (camera: OrbitCamera) => OrbitCamera,
  ) => void;
};

const MAX_FRAME_SECONDS = 0.1;

export const JoystickControls = ({
  navigationMode,
  updateCamera,
}: JoystickControlsProps) => {
  const moveRef = useRef<StickVector>(NEUTRAL_STICK);
  const lookRef = useRef<StickVector>(NEUTRAL_STICK);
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
      if (seconds === 0 || (!moving && !looking)) return;
      updateCamera((camera) => {
        const moved = moving ? applyMoveStick(camera, move, seconds) : camera;
        return looking
          ? applyLookStick(moved, look, seconds, modeRef.current)
          : moved;
      });
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [updateCamera]);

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
    </>
  );
};
