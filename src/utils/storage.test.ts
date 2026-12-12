import { afterEach, describe, expect, it, vi } from "vitest";

import { readStored, writeStored } from "@/utils/storage";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a browser with storage turned off", () => {
  it("reads nothing and writes nothing", () => {
    vi.stubGlobal("localStorage", null);

    expect(readStored("key")).toBeNull();
    expect(() => {
      writeStored("key", "value");
    }).not.toThrow();
  });
});
