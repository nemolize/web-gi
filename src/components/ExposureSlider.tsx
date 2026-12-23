import { Slider } from "@nemolize/frame-ui";

import { formatExposure } from "@/components/format";
import { clamp } from "@/gi/math";
import { EXPOSURE_RANGE } from "@/gi/settings";

type ExposureSliderProps = {
  readonly exposure: number;
  readonly disabled: boolean;
  readonly onChange: (exposure: number) => void;
};

export const ExposureSlider = ({
  exposure,
  disabled,
  onChange,
}: ExposureSliderProps) => (
  <Slider
    label="Exposure"
    value={Math.log10(clamp(exposure, EXPOSURE_RANGE.min, EXPOSURE_RANGE.max))}
    shown={Math.log10(exposure)}
    disabled={disabled}
    min={Math.log10(EXPOSURE_RANGE.min)}
    max={Math.log10(EXPOSURE_RANGE.max)}
    step={0.02}
    format={(decades) => formatExposure(10 ** decades)}
    onChange={(decades) => {
      onChange(10 ** decades);
    }}
  />
);
