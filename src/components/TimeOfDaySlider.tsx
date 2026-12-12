import { SUN_HOUR_RANGE } from "@/gi/settings";

const formatHour = (hour: number): string => {
  const minutes = Math.round(hour * 60);
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;
};

type TimeOfDaySliderProps = {
  readonly hour: number;
  readonly onChange: (hour: number) => void;
};

export const TimeOfDaySlider = ({ hour, onChange }: TimeOfDaySliderProps) => (
  <div className="absolute bottom-15 left-1/2 z-20 flex w-80 max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-neutral-700 bg-neutral-950/80 px-3 text-sm text-neutral-200 backdrop-blur">
    <span aria-hidden="true">☀</span>
    <input
      type="range"
      aria-label="Time of day"
      aria-valuetext={formatHour(hour)}
      min={SUN_HOUR_RANGE.min}
      max={SUN_HOUR_RANGE.max}
      step={0.25}
      value={hour}
      onChange={(event) => {
        onChange(Number(event.target.value));
      }}
      className="min-h-11 min-w-0 grow accent-sky-400"
    />
    <span aria-hidden="true" className="font-mono text-neutral-400">
      {formatHour(hour)}
    </span>
  </div>
);
