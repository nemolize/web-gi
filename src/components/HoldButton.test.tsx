import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ChevronUp } from "lucide-react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HoldButton } from "@/components/HoldButton";

afterEach(() => {
  cleanup();
});

const renderButton = () => {
  const onHoldChange = vi.fn();
  render(
    <HoldButton label="Rise" icon={ChevronUp} onHoldChange={onHoldChange} />,
  );
  const button = screen.getByRole("button", { name: "Rise" });
  button.setPointerCapture = vi.fn();
  return { button, onHoldChange };
};

describe("HoldButton", () => {
  it("reports a hold from press to release", () => {
    const { button, onHoldChange } = renderButton();

    fireEvent.pointerDown(button, { pointerId: 1 });
    expect(onHoldChange).toHaveBeenLastCalledWith(true);
    fireEvent.pointerUp(button, { pointerId: 1 });
    expect(onHoldChange).toHaveBeenLastCalledWith(false);
  });

  it.each(["pointerCancel", "lostPointerCapture"] as const)(
    "releases on %s",
    (event) => {
      const { button, onHoldChange } = renderButton();

      fireEvent.pointerDown(button, { pointerId: 1 });
      fireEvent[event](button, { pointerId: 1 });
      expect(onHoldChange).toHaveBeenLastCalledWith(false);
    },
  );

  it("ignores a press of a non-primary mouse button", () => {
    const { button, onHoldChange } = renderButton();

    fireEvent.pointerDown(button, { pointerId: 1, button: 2 });

    expect(onHoldChange).not.toHaveBeenCalled();
  });

  it("ignores a second finger", () => {
    const { button, onHoldChange } = renderButton();

    fireEvent.pointerDown(button, { pointerId: 1 });
    onHoldChange.mockClear();
    fireEvent.pointerDown(button, { pointerId: 2 });
    fireEvent.pointerUp(button, { pointerId: 2 });

    expect(onHoldChange).not.toHaveBeenCalled();
  });
});
