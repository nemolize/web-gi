import { materialId } from "@/gi/festival-shrine-materials";
import type { Builder } from "@/gi/festival-shrine-shapes";
import { appendFrustum, jitter } from "@/gi/festival-shrine-shapes";
import { appendBoulder, terrainHeight } from "@/gi/festival-shrine-terrain";

const TRUNK_SEGMENTS = 4;
const CANOPY_TIERS = 3;

export const appendPine = (
  { sink, random }: Builder,
  x: number,
  z: number,
  height: number,
): void => {
  const ground = terrainHeight(x, z);
  const lean = (random() < 0.5 ? -1 : 1) * (0.25 + random() * 0.35);
  const heading = random() * Math.PI * 2;
  const at = (t: number): [number, number, number] => [
    x + Math.cos(heading) * lean * height * t * t * 0.5,
    ground + height * t,
    z + Math.sin(heading) * lean * height * t * t * 0.5,
  ];
  for (let i = 0; i < TRUNK_SEGMENTS; i++) {
    const [ax, ay, az] = at((i / TRUNK_SEGMENTS) * 0.85);
    const [, by] = at(((i + 1) / TRUNK_SEGMENTS) * 0.85);
    appendFrustum(sink, materialId("trunk"), {
      cx: ax,
      cz: az,
      y0: ay,
      y1: by + 0.05,
      r0: 0.3 - i * 0.04,
      r1: 0.26 - i * 0.04,
      sides: 6,
    });
  }
  for (let tier = 0; tier < CANOPY_TIERS; tier++) {
    const t = 0.5 + tier * 0.2;
    const [px, py, pz] = at(t);
    const reach = height * (0.3 - tier * 0.07);
    const angle = heading + tier * 2.1;
    const cx = px + Math.cos(angle) * reach * 0.5 + jitter(random, 0.2);
    const cz = pz + Math.sin(angle) * reach * 0.5 + jitter(random, 0.2);
    appendFrustum(sink, materialId("cedar"), {
      cx,
      cz,
      y0: py,
      y1: py + height * 0.07,
      r0: reach,
      r1: reach * 0.55,
      sides: 8,
      smooth: true,
      topCap: true,
    });
    appendFrustum(sink, materialId("cedar"), {
      cx,
      cz,
      y0: py + height * 0.07,
      y1: py + height * 0.12,
      r0: reach * 0.55,
      r1: reach * 0.2,
      sides: 8,
      smooth: true,
      topCap: true,
    });
  }
};

export const appendRockGroup = (
  builder: Builder,
  x: number,
  z: number,
  scale: number,
): void => {
  const { random } = builder;
  appendBoulder(builder, x, z, 1.8 * scale);
  const companions = 2 + Math.floor(random() * 3);
  for (let i = 0; i < companions; i++) {
    const angle = random() * Math.PI * 2;
    const distance = (1.6 + random() * 1.4) * scale;
    appendBoulder(
      builder,
      x + Math.cos(angle) * distance,
      z + Math.sin(angle) * distance,
      (0.5 + random() * 0.9) * scale,
    );
  }
  appendBoulder(
    builder,
    x + jitter(random, 0.4),
    z + jitter(random, 0.4),
    1.1 * scale,
  );
};
