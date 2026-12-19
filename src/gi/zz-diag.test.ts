import { it } from "vitest";

import { makeFestivalShrine } from "@/gi/festival-shrine";
import { STALLS } from "@/gi/festival-shrine-props";
const hex = async (a: Float32Array | Uint32Array): Promise<string> =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new Uint8Array(a.buffer)),
    ),
    (b) => b.toString(16).padStart(2, "0"),
  )
    .join("")
    .slice(0, 12);
it("diag", async () => {
  const { mesh } = makeFestivalShrine();
  console.log(
    "SECT materialIds",
    await hex(mesh.materialIds),
    "positions",
    await hex(mesh.positions),
    "stalls",
    STALLS.length,
    "tri",
    mesh.materialIds.length,
    "sum",
    mesh.positions.reduce((a, b) => a + b, 0),
  );
  console.log(
    "SIN",
    Math.sin(12345.678),
    Math.cos(0.7),
    Math.atan(0.3),
    Math.hypot(3.3, 4.7),
    Math.pow(1.7, 0.3),
  );
});
