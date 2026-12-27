import { Slider } from "@nemolize/frame-ui";

import { formatExposure } from "@/components/format";
import { clamp } from "@/gi/math";
import { EXPOSURE_RANGE } from "@/gi/settings";

type ExposureSliderProps = {
  readonly exposure: number;
  readonly defaultExposure?: number;
  readonly disabled: boolean;
  readonly onChange: (exposure: number) => void;
};

export const ExposureSlider = ({
  exposure,
  defaultExposure,
  disabled,
  onChange,
}: ExposureSliderProps) => (
  <Slider
    label="Exposure"
    defaultValue={
      defaultExposure === undefined ? undefined : Math.log10(defaultExposure)
    }
    value={Math.log10(clamp(exposure, EXPOSURE_RANGE.min, EXPOSURE_RANGE.max))}
    shown={Math.log10(exposure)}
    disabled={disabled}
    min={Math.log10(EXPOSURE_RANGE.min)}
    max={Math.log10(EXPOSURE_RANGE.max)}
    step={0.02}
    format={(decades) => formatExposure(10 ** decades)}
    onChange={(decades) => {
      // The logarithm round trip lands just outside the range at either end.
      onChange(clamp(10 ** decades, EXPOSURE_RANGE.min, EXPOSURE_RANGE.max));
    }}
  />
);
