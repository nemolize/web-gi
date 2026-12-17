import { Disclosure } from "@/components/Disclosure";
import { SectionPinButton } from "@/components/Pinnable";
import { PANEL_COLLAPSED_STORAGE_KEY } from "@/hooks/useCollapsed";
import type { PinSectionTitle } from "@/utils/pins";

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
  pinSection,
  children,
}: {
  readonly title: string;
  readonly pinSection?: PinSectionTitle;
  readonly children: React.ReactNode;
}) => (
  <section
    aria-label={title}
    className="space-y-2 border-t border-neutral-800 pt-3 first:border-0 first:pt-0"
  >
    <Disclosure
      title={title}
      storageKey={PANEL_COLLAPSED_STORAGE_KEY}
      foldKey={pinSection ?? title}
      action={
        pinSection === undefined ? undefined : (
          <SectionPinButton section={pinSection} title={title} />
        )
      }
      bodyClassName="space-y-2"
    >
      {children}
    </Disclosure>
  </section>
);
