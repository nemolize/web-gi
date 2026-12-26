import { expect, test, vi } from "vitest";

import { GiRenderer } from "@/gi/renderer";

test("a held frame does not hide a BDPT frame still on the GPU", async () => {
  const renderer = Object.create(GiRenderer.prototype);
  let finish;
  Object.assign(renderer, {
    heldPresentation: Promise.resolve(),
    bdptPresentation: new Promise((resolve) => {
      finish = resolve;
    }),
  });
  const settled = vi.fn();
  const waiting = renderer.pendingPresentation.then(settled);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(settled).not.toHaveBeenCalled();
  finish();
  await waiting;
  expect(settled).toHaveBeenCalledOnce();
});
