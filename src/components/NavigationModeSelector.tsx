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

type SegmentedProps<Option extends string> = {
  readonly label: string;
  readonly options: readonly Option[];
  readonly labels: Record<Option, string>;
  readonly selected: Option;
  readonly onChange: (option: Option) => void;
  readonly caption?: string;
};

const Segmented = <Option extends string>({
  label,
  options,
  labels,
  selected,
  onChange,
  caption,
}: SegmentedProps<Option>) => (
  <div
    role="group"
    aria-label={label}
    className="flex items-center rounded-full border border-neutral-700 bg-neutral-950/80 p-0.5 whitespace-nowrap backdrop-blur"
  >
    {caption !== undefined && (
      <span
        aria-hidden
        className="short-wide:max-[42rem]:hidden pr-1 pl-2 text-xs text-neutral-400"
      >
        {caption}
      </span>
    )}
    {options.map((option) => (
      <button
        key={option}
        type="button"
        aria-pressed={selected === option}
        onClick={() => {
          onChange(option);
        }}
        className={`short-wide:max-[42rem]:px-2 min-h-9 rounded-full px-3 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 max-[23rem]:px-2 ${
          selected === option
            ? "bg-neutral-200 text-neutral-950"
            : "text-neutral-300 hover:bg-neutral-800"
        }`}
      >
        {labels[option]}
      </button>
    ))}
  </div>
);

type NavigationModeSelectorProps = {
  readonly mode: NavigationMode;
  readonly onChange: (mode: NavigationMode) => void;
  readonly pinchMode: PinchMode;
  readonly onPinchModeChange: (mode: PinchMode) => void;
};

export const NavigationModeSelector = ({
  mode,
  onChange,
  pinchMode,
  onPinchModeChange,
}: NavigationModeSelectorProps) => (
  <div className="short-wide:right-2 short-wide:left-auto short-wide:w-(--navigation-mode-short-wide-width) short-wide:translate-x-0 short-wide:justify-end absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 gap-1 text-sm">
    <Segmented
      label="Navigation mode"
      options={NAVIGATION_MODES}
      labels={NAVIGATION_LABELS}
      selected={mode}
      onChange={onChange}
    />
    <Segmented
      label="Pinch and scroll action"
      caption="Pinch"
      options={PINCH_MODES}
      labels={PINCH_LABELS}
      selected={pinchMode}
      onChange={onPinchModeChange}
    />
  </div>
);
