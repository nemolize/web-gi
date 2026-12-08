import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Joystick } from "@/components/Joystick";
import { NEUTRAL_STICK } from "@/gi/joystick";

afterEach(() => {
  cleanup();
});

const renderStick = () => {
  const onChange = vi.fn();
  render(<Joystick label="Test stick" className="" onChange={onChange} />);
  const stick = screen.getByLabelText("Test stick");
  stick.setPointerCapture = vi.fn();
  stick.getBoundingClientRect = () => new DOMRect(0, 0, 96, 96);
  return { stick, onChange };
};

describe("Joystick", () => {
  it("reports the deflection while held and re-centres on release", () => {
    const { stick, onChange } = renderStick();

    fireEvent.pointerDown(stick, {
      pointerId: 1,
      clientX: 48 + 28,
      clientY: 48,
    });
    expect(onChange).toHaveBeenLastCalledWith({ x: 1, y: 0 });

    fireEvent.pointerMove(stick, {
      pointerId: 1,
      clientX: 48,
      clientY: 48 - 14,
    });
    expect(onChange).toHaveBeenLastCalledWith({ x: 0, y: -0.5 });

    fireEvent.pointerUp(stick, { pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith(NEUTRAL_STICK);
  });

  it("ignores a press of a non-primary mouse button", () => {
    const { stick, onChange } = renderStick();

    fireEvent.pointerDown(stick, {
      pointerId: 1,
      button: 2,
      clientX: 76,
      clientY: 48,
    });

    expect(onChange).not.toHaveBeenCalled();
  });

  it("ignores a second finger and moves of a pointer it does not hold", () => {
    const { stick, onChange } = renderStick();

    fireEvent.pointerDown(stick, {
      pointerId: 1,
      clientX: 48 + 28,
      clientY: 48,
    });
    onChange.mockClear();
    fireEvent.pointerDown(stick, {
      pointerId: 2,
      clientX: 48,
      clientY: 48 + 28,
    });
    fireEvent.pointerMove(stick, {
      pointerId: 2,
      clientX: 48,
      clientY: 48 + 28,
    });
    fireEvent.pointerUp(stick, { pointerId: 2 });

    expect(onChange).not.toHaveBeenCalled();
  });
});
