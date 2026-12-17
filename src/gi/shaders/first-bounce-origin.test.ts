import { describe, expect, it } from "vitest";

import restirGiWgsl from "@/gi/shaders/restir-gi.wgsl?raw";
import shadeWgsl from "@/gi/shaders/shade.wgsl?raw";

describe("ReSTIR first-bounce rays", () => {
  // The GI reservoir takes the hits and `shade` the misses of one hemisphere:
  // from two origins, light near an occluder's edge is counted twice or not at all.
  it("all leave from one origin", () => {
    const rays = [
      ...(restirGiWgsl + shadeWgsl).matchAll(
        /trace(?:Scene|EnvironmentOccluded)\((.*), dir\)/g,
      ),
    ].map((match) => match[1]);
    expect(rays).toHaveLength(4);
    for (const ray of rays) {
      expect(ray).toMatch(/^firstBounceOrigin\(x, \w+, dir\)$/);
    }
  });
});
