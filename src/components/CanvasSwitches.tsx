import { PillSwitch } from "@/components/PillSwitch";
import type { NavigationMode, PinchMode } from "@/gi/camera-input";
import { NAVIGATION_MODES, PINCH_MODES } from "@/gi/camera-input";

const NAVIGATION_LABELS: Record<NavigationMode, string> = {
  orbit: "Orbit",
  "look-around": "Look around",
};

const PINCH_LABELS: Record<PinchMode, string> = {
  move: "Move",
  zoom: "Zoom",
};

type CanvasSwitchesProps = {
  readonly navigationMode: NavigationMode;
  readonly onNavigationModeChange: (mode: NavigationMode) => void;
  readonly pinchMode: PinchMode;
  readonly onPinchModeChange: (mode: PinchMode) => void;
};

export const CanvasSwitches = ({
  navigationMode,
  onNavigationModeChange,
  pinchMode,
  onPinchModeChange,
}: CanvasSwitchesProps) => (
  // Short wide screens have no room for both at the bottom: each takes its own corner.
  <div className="short-wide:contents absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 gap-1 text-sm">
    <PillSwitch
      label="Navigation mode"
      value={navigationMode}
      options={NAVIGATION_MODES.map((value) => ({
        value,
        label: NAVIGATION_LABELS[value],
      }))}
      onChange={onNavigationModeChange}
      className="short-wide:absolute short-wide:right-2 short-wide:bottom-3 short-wide:z-20 short-wide:w-(--navigation-mode-short-wide-width) short-wide:justify-center"
    />
    <PillSwitch
      label="Pinch and scroll action"
      caption="Pinch"
      value={pinchMode}
      options={PINCH_MODES.map((value) => ({
        value,
        label: PINCH_LABELS[value],
      }))}
      onChange={onPinchModeChange}
      className="short-wide:absolute short-wide:top-17 short-wide:right-2 short-wide:z-20"
      optionClassName="short-wide:px-2"
    />
  </div>
);
