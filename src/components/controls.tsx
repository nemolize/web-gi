export {};

export type SliderProps = {
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number | "any";
  readonly format: (value: number) => string;
  readonly onChange: (value: number) => void;
  readonly disabled?: boolean;
  readonly shown?: number;
};

export const Slider = ({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
  disabled,
  shown = value,
}: SliderProps) => (
  <label
    className={`block text-sm ${
      disabled === true ? "text-neutral-600" : "text-neutral-200"
    }`}
  >
    <span className="flex justify-between">
      <span>{label}</span>
      <span className="font-mono text-neutral-400">{format(shown)}</span>
    </span>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      onChange={(event) => {
        onChange(Number(event.target.value));
      }}
      className="mt-1 w-full accent-sky-400"
    />
  </label>
);

export const Section = ({
  title,
  children,
}: {
  readonly title: string;
  readonly children: React.ReactNode;
}) => (
  <section
    aria-label={title}
    className="space-y-2 border-t border-neutral-800 pt-3 first:border-0 first:pt-0"
  >
    <h2 className="text-xs font-semibold tracking-widest text-neutral-500 uppercase">
      {title}
    </h2>
    {children}
  </section>
);
