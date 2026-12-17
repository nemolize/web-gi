import {
  finish,
  groundQuad,
  INSTANCING_FIXTURE_SCALE,
  material,
  UNIT,
} from "@/gi/instancing-fixtures";
import type { Vec3 } from "@/gi/math";
import { vec3 } from "@/gi/math";
import type { SceneScale } from "@/gi/medium";
import type { TriangleMesh } from "@/gi/mesh";
import type { TriangleSink } from "@/gi/mesh-shapes";
import { appendStandingBox } from "@/gi/mesh-shapes";
import { solarAngles, TOKYO } from "@/gi/sky-model";

export const STREET_LOW_OCCLUDERS_TIME = {
  ...TOKYO,
  sunDayOfYear: 172,
  sunHour: 16.5,
} as const;

export const STREET_LOW_OCCLUDERS_SCALE: SceneScale = INSTANCING_FIXTURE_SCALE;

export const STREET_OCCLUDER_HEIGHTS_M = [0.2, 0.5] as const;

const BOX_LENGTH_M = 2;
const BOX_THICKNESS_M = 0.1;
const BOX_SPACING_M = 40;
const LIT_PATCH_OFFSET_M = 2.5;

export type StreetOccluder = {
  readonly heightM: number;
  readonly centre: Vec3;
};

export const streetOccluders = (): readonly StreetOccluder[] =>
  STREET_OCCLUDER_HEIGHTS_M.map((heightM, index) => ({
    heightM,
    centre: vec3(
      0.5 +
        (index - (STREET_OCCLUDER_HEIGHTS_M.length - 1) / 2) *
          BOX_SPACING_M *
          UNIT,
      0,
      0.5,
    ),
  }));

export const makeStreetLowOccludersMesh = (): TriangleMesh => {
  const sink: TriangleSink = { positions: [], materialIds: [] };
  groundQuad(sink);
  for (const { heightM, centre } of streetOccluders()) {
    appendStandingBox(
      sink,
      1,
      [
        centre.x - (BOX_THICKNESS_M / 2) * UNIT,
        0,
        centre.z - (BOX_LENGTH_M / 2) * UNIT,
      ],
      [
        centre.x + (BOX_THICKNESS_M / 2) * UNIT,
        heightM * UNIT,
        centre.z + (BOX_LENGTH_M / 2) * UNIT,
      ],
    );
  }
  return finish(sink, [material([0.5, 0.5, 0.5]), material([0.6, 0.6, 0.6])]);
};

/** Ground points half way down a box's shadow and as far from it where the ground is lit. */
export const shadowAndLitPoints = (
  occluder: StreetOccluder,
): { readonly shadow: Vec3; readonly lit: Vec3 } => {
  const { azimuthDeg, elevationDeg } = solarAngles(
    STREET_LOW_OCCLUDERS_TIME.sunDayOfYear,
    STREET_LOW_OCCLUDERS_TIME.sunHour,
    STREET_LOW_OCCLUDERS_TIME,
  );
  const azimuth = (azimuthDeg * Math.PI) / 180;
  const awayX = -Math.sin(azimuth);
  const awayZ = -Math.cos(azimuth);
  const horizontal = Math.hypot(awayX, awayZ);
  const shadowLengthM =
    occluder.heightM / Math.tan((elevationDeg * Math.PI) / 180);
  const reachM = BOX_THICKNESS_M / 2 + shadowLengthM / 2;
  const shadow = vec3(
    occluder.centre.x + (awayX / horizontal) * reachM * UNIT,
    0,
    occluder.centre.z + (awayZ / horizontal) * reachM * UNIT,
  );
  return {
    shadow,
    lit: vec3(shadow.x, 0, shadow.z + LIT_PATCH_OFFSET_M * UNIT),
  };
};
