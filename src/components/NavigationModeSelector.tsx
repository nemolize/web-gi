import type { NavigationMode } from "@/gi/camera-input";
import { NAVIGATION_MODES } from "@/gi/camera-input";

const LABELS: Record<NavigationMode, string> = {
  orbit: "Orbit",
  "look-around": "Look around",
};

type NavigationModeSelectorProps = {
  readonly mode: NavigationMode;
  readonly onChange: (mode: NavigationMode) => void;
};

export const NavigationModeSelector = ({
  mode,
  onChange,
}: NavigationModeSelectorProps) => (
  <div
    role="group"
    aria-label="Navigation mode"
    className="short-wide:right-2 short-wide:left-auto short-wide:w-(--navigation-mode-short-wide-width) short-wide:translate-x-0 short-wide:justify-center absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 rounded-full border border-neutral-700 bg-neutral-950/80 p-0.5 text-sm backdrop-blur"
  >
    {NAVIGATION_MODES.map((option) => (
      <button
        key={option}
        type="button"
        aria-pressed={mode === option}
        onClick={() => {
          onChange(option);
        }}
        className={`min-h-9 rounded-full px-3 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 ${
          mode === option
            ? "bg-neutral-200 text-neutral-950"
            : "text-neutral-300 hover:bg-neutral-800"
        }`}
      >
        {LABELS[option]}
      </button>
    ))}
  </div>
);
