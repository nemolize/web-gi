import { Slider } from "@nemolize/frame-ui";
import { useCallback, useEffect, useId, useRef, useState } from "react";

import { Section } from "@/components/controls";
import {
  type SceneControl,
  type SceneControlSection,
  type SceneControlSettings,
  validSceneControlValue,
} from "@/gi/scene-controls";

const COMMIT_DELAY_MS = 250;

const NumberControl = ({
  control,
  value,
  onChange,
}: {
  readonly control: Extract<SceneControl, { kind: "number" }>;
  readonly value: number;
  readonly onChange: (value: number) => void;
}) => {
  const id = useId();
  const [input, setInput] = useState<{
    text: string;
    value: number;
  } | null>(null);

  return (
    <div className="text-sm text-neutral-200">
      <label htmlFor={id} className="block">
        {control.label}
      </label>
      <div className="mt-1 flex gap-2">
        <input
          type="number"
          id={id}
          min={control.min}
          max={control.max}
          step={control.integer === true ? 1 : "any"}
          value={input?.value === value ? input.text : String(value)}
          onChange={(event) => {
            const next = event.target.valueAsNumber;
            const valid = validSceneControlValue(control, next);
            setInput({ text: event.target.value, value: valid ? next : value });
            if (valid) onChange(next);
          }}
          className="w-full rounded border border-neutral-700 bg-neutral-800 px-2 py-1 text-xs text-neutral-200"
        />
        {control.random === true && (
          <button
            type="button"
            onClick={() => {
              setInput(null);
              const min = Math.ceil(control.min);
              const size = Math.floor(control.max) - min + 1;
              onChange(min + Math.floor(Math.random() * size));
            }}
            className="rounded border border-neutral-700 bg-neutral-800 px-2 py-1 text-xs text-neutral-200 hover:bg-neutral-700"
          >
            Random
          </button>
        )}
      </div>
    </div>
  );
};

const SceneSlider = ({
  control,
  value,
  settings,
  onChange,
}: {
  readonly control: Extract<SceneControl, { kind: "slider" }>;
  readonly value: number;
  readonly settings: SceneControlSettings;
  readonly onChange: (value: number) => void;
}) => {
  const { min, max, step, label, format } = control;
  const nearestStep = (next: number): number => {
    const steps = Math.round((next - min) / step);
    return Number((min + steps * step).toPrecision(15));
  };
  const onStep = nearestStep(value) === value;
  return (
    <Slider
      label={label}
      value={value}
      defaultValue={control.defaultValue}
      min={min}
      max={max}
      step={onStep ? step : "any"}
      format={(shown) => format(shown, settings)}
      onChange={(next) =>
        onChange(onStep ? next : Math.min(max, nearestStep(next)))
      }
    />
  );
};

type SceneControlsSectionProps = Pick<
  SceneControlSection,
  "title" | "controls"
> & {
  readonly settings: SceneControlSettings;
  readonly updateSettings: (patch: Partial<SceneControlSettings>) => void;
};

export const SceneControlsSection = ({
  title,
  controls,
  settings,
  updateSettings,
}: SceneControlsSectionProps) => {
  const [draft, setDraft] = useState<Partial<SceneControlSettings> | null>(
    null,
  );
  const pending = useRef<typeof draft>(null);
  const commit = useRef(updateSettings);
  useEffect(() => {
    commit.current = updateSettings;
  }, [updateSettings]);

  const flush = useCallback((): void => {
    const next = pending.current;
    pending.current = null;
    if (next !== null) commit.current(next);
  }, []);

  useEffect(() => {
    if (draft === null) return;
    const timer = setTimeout(() => {
      flush();
      setDraft(null);
    }, COMMIT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [draft, flush]);

  useEffect(() => flush, [flush]);

  return (
    <Section title={title}>
      {controls.map((control) => {
        const { key } = control;
        const value = draft?.[key] ?? settings[key];
        const onChange = (next: number): void => {
          const { [key]: _previous, ...otherChanges } = pending.current ?? {};
          const patch =
            next === settings[key]
              ? otherChanges
              : { ...otherChanges, [key]: next };
          pending.current = Object.keys(patch).length === 0 ? null : patch;
          setDraft(pending.current);
        };
        if (control.kind === "number") {
          return (
            <NumberControl
              key={key}
              control={control}
              value={value}
              onChange={onChange}
            />
          );
        }
        return (
          <SceneSlider
            key={key}
            control={control}
            value={value}
            settings={{ ...settings, ...draft }}
            onChange={onChange}
          />
        );
      })}
    </Section>
  );
};
