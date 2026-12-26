type PillSwitchProps<Value extends string> = {
  readonly label: string;
  readonly caption?: string;
  readonly value: Value;
  readonly options: readonly {
    readonly value: Value;
    readonly label: string;
  }[];
  readonly onChange: (value: Value) => void;
  readonly className?: string;
  readonly optionClassName?: string;
};

export const PillSwitch = <Value extends string>({
  label,
  caption,
  value,
  options,
  onChange,
  className = "",
  optionClassName = "",
}: PillSwitchProps<Value>) => (
  <div
    role="group"
    aria-label={label}
    className={`flex items-center rounded-full border border-neutral-700 bg-neutral-950/80 p-0.5 whitespace-nowrap backdrop-blur ${className}`}
  >
    {caption !== undefined && (
      <span aria-hidden className="pr-1 pl-2 text-xs text-neutral-400">
        {caption}
      </span>
    )}
    {options.map((option) => (
      <button
        key={option.value}
        type="button"
        aria-pressed={value === option.value}
        onClick={() => {
          onChange(option.value);
        }}
        className={`min-h-9 rounded-full px-3 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 max-[23rem]:px-2 ${optionClassName} ${
          value === option.value
            ? "bg-neutral-200 text-neutral-950"
            : "text-neutral-300 hover:bg-neutral-800"
        }`}
      >
        {option.label}
      </button>
    ))}
  </div>
);
