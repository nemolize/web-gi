import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ExposureSlider } from "@/components/ExposureSlider";
import { EXPOSURE_RANGE } from "@/gi/settings";

afterEach(cleanup);

describe("ExposureSlider", () => {
  it.each(["min", "max"] as const)(
    "reports a value inside the exposure range at its %s end",
    (end) => {
      const onChange = vi.fn<(exposure: number) => void>();
      render(
        <ExposureSlider exposure={1} disabled={false} onChange={onChange} />,
      );
      const slider = screen.getByRole("slider");

      fireEvent.change(slider, { target: { value: slider.getAttribute(end) } });

      const [exposure] = onChange.mock.lastCall ?? [];
      expect(exposure).toBeGreaterThanOrEqual(EXPOSURE_RANGE.min);
      expect(exposure).toBeLessThanOrEqual(EXPOSURE_RANGE.max);
    },
  );
});
