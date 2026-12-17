import { describe, expect, it } from "vitest";

import { createSceneBufferLedger } from "@/gi/scene-buffer-ledger";

describe("scene buffer ledger", () => {
  it("sums live buffers as resident bytes", () => {
    const ledger = createSceneBufferLedger();
    ledger.allocate(100);
    ledger.allocate(50);
    expect(ledger.stats()).toEqual({ residentBytes: 150, peakBytes: 150 });
  });

  it("counts a replaced scene until its buffers are released", () => {
    const ledger = createSceneBufferLedger();
    const old = ledger.allocate(100);
    ledger.allocate(300);
    expect(ledger.stats().peakBytes).toBe(400);
    ledger.release(old);
    expect(ledger.stats()).toEqual({ residentBytes: 300, peakBytes: 400 });
  });

  it("ignores a second release of the same buffer", () => {
    const ledger = createSceneBufferLedger();
    const id = ledger.allocate(10);
    ledger.release(id);
    ledger.release(id);
    expect(ledger.stats().residentBytes).toBe(0);
  });
});
