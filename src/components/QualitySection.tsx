import { Select, Slider, Toggle } from "@nemolize/frame-ui";

import { Section } from "@/components/controls";
import { Pinnable } from "@/components/Pinnable";
import type { AntiAliasing, RenderSettings } from "@/gi/settings";
import {
  ANTI_ALIASING_MODES,
  antiAliasingApplies,
  LIGHTING_DIVISORS,
  MOTION_RESOLUTION_SCALE_RANGE,
  MOTION_RESTORE_DELAY_RANGE,
  RESOLUTION_SCALE_RANGE,
  supportsReducedLighting,
} from "@/gi/settings";

const ANTI_ALIASING_LABELS: Readonly<Record<AntiAliasing, string>> = {
  off: "Off",
  fxaa: "FXAA",
  smaa: "SMAA",
  taa: "TAA",
};

type QualitySectionProps = {
  readonly settings: RenderSettings;
  readonly updateSettings: (patch: Partial<RenderSettings>) => void;
};

export const QualitySection = ({
  settings,
  updateSettings,
}: QualitySectionProps) => {
  const motionUnsupported =
    settings.mode === "reference" ||
    (settings.mode === "restir" && settings.restirMethod === "bdpt");
  const motionControlsOff = motionUnsupported || !settings.smoothMotion;

  return (
    <Section title="Quality & performance" pinSection="Quality & performance">
      <Pinnable id="resolutionScale" label="Resolution scale">
        <Slider
          label="Resolution scale"
          value={settings.resolutionScale}
          min={RESOLUTION_SCALE_RANGE.min}
          max={RESOLUTION_SCALE_RANGE.max}
          step={0.05}
          format={(value) => `${String(Math.round(value * 100))}%`}
          onChange={(resolutionScale) => {
            updateSettings({ resolutionScale });
          }}
        />
      </Pinnable>
      <Pinnable id="lightingDivisor" label="Lighting resolution">
        <Select<string>
          label="Lighting resolution"
          value={String(settings.lightingDivisor)}
          disabled={!supportsReducedLighting(settings)}
          options={LIGHTING_DIVISORS.map((divisor) => ({
            value: String(divisor),
            label: divisor === 1 ? "Full" : `1/${String(divisor)}`,
          }))}
          onChange={(selected) => {
            const lightingDivisor = LIGHTING_DIVISORS.find(
              (divisor) => String(divisor) === selected,
            );
            if (lightingDivisor !== undefined) {
              updateSettings({ lightingDivisor });
            }
          }}
        />
      </Pinnable>
      <p className="text-xs text-neutral-400">
        Light at a fraction of each dimension and upsample along surface edges.
        Not used by Reference PT or BDPT.
      </p>
      <Pinnable id="antiAliasing" label="Anti-aliasing">
        {antiAliasingApplies(settings) ? (
          <Select<AntiAliasing>
            label="Anti-aliasing"
            value={settings.antiAliasing}
            options={ANTI_ALIASING_MODES.map((value) => ({
              value,
              label: ANTI_ALIASING_LABELS[value],
            }))}
            onChange={(antiAliasing) => {
              updateSettings({ antiAliasing });
            }}
          />
        ) : (
          <Select<string>
            label="Anti-aliasing"
            value="progressive"
            disabled
            options={[{ value: "progressive", label: "Progressive sampling" }]}
            onChange={() => undefined}
          />
        )}
      </Pinnable>
      <p className="text-xs text-neutral-400">
        Anti-aliasing changes only how the image is shown, not the light that is
        computed.
      </p>
      <Pinnable id="smoothMotion" label="Smooth camera motion">
        <Toggle
          label="Smooth camera motion"
          checked={settings.smoothMotion}
          disabled={motionUnsupported}
          onChange={(smoothMotion) => {
            updateSettings({ smoothMotion });
          }}
        />
      </Pinnable>
      <p className="text-xs text-neutral-400">
        Render at a reduced resolution while moving, then restore full detail.
        Not used by Reference PT or BDPT.
      </p>
      <Pinnable id="motionResolutionScale" label="Resolution while moving">
        <Slider
          label="Resolution while moving"
          value={settings.motionResolutionScale}
          min={MOTION_RESOLUTION_SCALE_RANGE.min}
          max={MOTION_RESOLUTION_SCALE_RANGE.max}
          step={0.05}
          disabled={motionControlsOff}
          format={(value) => `${String(Math.round(value * 100))}%`}
          onChange={(motionResolutionScale) => {
            updateSettings({ motionResolutionScale });
          }}
        />
      </Pinnable>
      <Pinnable id="motionRestoreDelayMs" label="Wait before restoring">
        <Slider
          label="Wait before restoring"
          value={settings.motionRestoreDelayMs}
          min={MOTION_RESTORE_DELAY_RANGE.min}
          max={MOTION_RESTORE_DELAY_RANGE.max}
          step={50}
          disabled={motionControlsOff}
          format={(value) => `${String(value)} ms`}
          onChange={(motionRestoreDelayMs) => {
            updateSettings({ motionRestoreDelayMs });
          }}
        />
      </Pinnable>
    </Section>
  );
};
