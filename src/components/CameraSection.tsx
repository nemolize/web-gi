import { Select, Toggle } from "@nemolize/frame-ui";

import { Section } from "@/components/controls";
import { ExposureSlider } from "@/components/ExposureSlider";
import { Pinnable } from "@/components/Pinnable";
import { clamp } from "@/gi/math";
import type { RenderSettings } from "@/gi/settings";
import { EXPOSURE_RANGE, LENS_FLARE_BLADES } from "@/gi/settings";

type CameraSectionProps = {
  readonly settings: RenderSettings;
  readonly defaults: RenderSettings;
  readonly updateSettings: (patch: Partial<RenderSettings>) => void;
  readonly meteredExposure: number;
};

export const CameraSection = ({
  settings,
  defaults,
  updateSettings,
  meteredExposure,
}: CameraSectionProps) => (
  <Section title="Camera" pinSection="Camera">
    <Pinnable id="autoExposure" label="Automatic brightness">
      <Toggle
        label="Automatic brightness"
        hint="The exposure slider shows the automatic value while automatic brightness is on."
        defaultValue={defaults.autoExposure}
        checked={settings.autoExposure}
        onChange={(autoExposure) => {
          updateSettings(
            autoExposure || !defaults.autoExposure
              ? { autoExposure }
              : {
                  autoExposure,
                  exposure: clamp(
                    meteredExposure,
                    EXPOSURE_RANGE.min,
                    EXPOSURE_RANGE.max,
                  ),
                },
          );
        }}
      />
    </Pinnable>
    <Pinnable id="exposure" label="Exposure">
      <ExposureSlider
        exposure={settings.autoExposure ? meteredExposure : settings.exposure}
        defaultExposure={defaults.autoExposure ? undefined : defaults.exposure}
        disabled={settings.autoExposure}
        onChange={(exposure) => {
          updateSettings({ exposure });
        }}
      />
    </Pinnable>
    <Pinnable id="glare" label="Glare">
      <Toggle
        label="Glare"
        hint="Changes only how the image is shown, not the light that is computed."
        defaultValue={defaults.glare}
        checked={settings.glare}
        onChange={(glare) => {
          updateSettings({ glare });
        }}
      />
    </Pinnable>
    <Pinnable id="lensFlare" label="Lens flare">
      <Toggle
        label="Lens flare"
        hint="Changes only how the image is shown, not the light that is computed."
        defaultValue={defaults.lensFlare}
        checked={settings.lensFlare}
        onChange={(lensFlare) => {
          updateSettings({ lensFlare });
        }}
      />
    </Pinnable>
    <Pinnable id="lensFlareBlades" label="Lens flare aperture">
      <Select<string>
        label="Lens flare aperture"
        defaultValue={String(defaults.lensFlareBlades)}
        value={String(settings.lensFlareBlades)}
        disabled={!settings.lensFlare}
        options={LENS_FLARE_BLADES.map((blades) => ({
          value: String(blades),
          label: blades === 0 ? "Circular" : `${String(blades)} blades`,
        }))}
        onChange={(selected) => {
          const lensFlareBlades = LENS_FLARE_BLADES.find(
            (blades) => String(blades) === selected,
          );
          if (lensFlareBlades !== undefined) {
            updateSettings({ lensFlareBlades });
          }
        }}
      />
    </Pinnable>
    <Pinnable id="lensFlareImperfections" label="Lens flare imperfections">
      <Toggle
        label="Lens flare imperfections"
        hint="Adds the streaks of a few fine scratches on the glass."
        defaultValue={defaults.lensFlareImperfections}
        checked={settings.lensFlareImperfections}
        disabled={!settings.lensFlare}
        onChange={(lensFlareImperfections) => {
          updateSettings({ lensFlareImperfections });
        }}
      />
    </Pinnable>
  </Section>
);
