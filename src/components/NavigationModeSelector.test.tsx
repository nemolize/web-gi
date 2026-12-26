import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { NavigationModeSelector } from "@/components/NavigationModeSelector";

describe("NavigationModeSelector", () => {
  it("marks the active mode as pressed and reports a change", () => {
    const onChange = vi.fn();
    const onPinchModeChange = vi.fn();
    render(
      <NavigationModeSelector
        mode="orbit"
        onChange={onChange}
        pinchMode="move"
        onPinchModeChange={onPinchModeChange}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Zoom" }));
    expect(onPinchModeChange).toHaveBeenCalledWith("zoom");

    expect(screen.getByRole("button", { name: "Orbit" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const look = screen.getByRole("button", { name: "Look around" });
    expect(look).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(look);
    expect(onChange).toHaveBeenCalledWith("look-around");
  });
});
