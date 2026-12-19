import { it } from "vitest";

import { makeFestivalShrineMesh } from "@/gi/festival-shrine";
import { makeSceneMesh } from "@/gi/mesh";
import { buildFestivalShrineScene, packSceneBuffers } from "@/gi/scene";

const short = async (buffer: ArrayBuffer): Promise<string> =>
  Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", buffer)),
    (b) => b.toString(16).padStart(2, "0"),
  )
    .join("")
    .slice(0, 12);

it("diag", async () => {
  const scene = buildFestivalShrineScene(
    makeSceneMesh(makeFestivalShrineMesh()),
  );
  const packed = packSceneBuffers(scene);
  console.log(
    "BUF",
    await short(packed.small),
    await short(packed.clusters),
    await short(packed.positions),
    await short(packed.shading),
    "lights",
    scene.lights.length,
    "sizes",
    packed.small.byteLength,
    packed.clusters.byteLength,
    packed.positions.byteLength,
    packed.shading.byteLength,
  );
});
