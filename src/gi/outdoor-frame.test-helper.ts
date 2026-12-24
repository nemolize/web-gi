import { atmosphereModel } from "@/gi/atmosphere";
import { cameraBasis, DEFAULT_CAMERA, primaryRayDirection } from "@/gi/camera";
import type { Vec3 } from "@/gi/math";
import { dot, vec3 } from "@/gi/math";
import { buildScene, sunDirection } from "@/gi/scene";
import { DEFAULT_SETTINGS } from "@/gi/settings";
import { solarAngles } from "@/gi/sky-model";
import { skyRadianceFromTable, skyTable } from "@/gi/sky-table";
import { luminanceOf, type MeterSample } from "@/gi/tone";
import { SOLAR_ILLUMINANCE_LUX, SOLAR_IRRADIANCE_UNITS } from "@/gi/tone-map";
import {
  createUniformData,
  SKY_LANES_OFFSET,
  writeSkyAndBodies,
} from "@/gi/uniforms";

export const UNIT = SOLAR_ILLUMINANCE_LUX / SOLAR_IRRADIANCE_UNITS;

export const GRASS = [0.22, 0.38, 0.14] as const;
export const HOUR_DAY = 172;

export const skyAt = (hour: number) => {
  const angles = solarAngles(HOUR_DAY, hour);
  const toSun = sunDirection(angles.azimuthDeg, angles.elevationDeg);
  const scene = buildScene("outdoor");
  const data = createUniformData();
  const view = new DataView(data);
  writeSkyAndBodies(view, scene, {
    ...DEFAULT_SETTINGS,
    sunAzimuthDeg: angles.azimuthDeg,
    sunElevationDeg: angles.elevationDeg,
    moonAgeDays: 0,
  });
  const lane = SKY_LANES_OFFSET + 3 * 16;
  const irradiance = [
    view.getFloat32(lane, true),
    view.getFloat32(lane + 4, true),
    view.getFloat32(lane + 8, true),
  ];
  const table = skyTable(
    atmosphereModel(),
    angles.elevationDeg,
    scene.sun.irradiance,
  );
  const sky = (dir: Vec3): Vec3 => skyRadianceFromTable(table, dir, toSun);
  return { angles, toSun, irradiance, sky };
};

export const hourAtElevation = (elevation: number): number => {
  let low = 12;
  let high = 22;
  for (let i = 0; i < 40; i++) {
    const mid = (low + high) / 2;
    if (solarAngles(HOUR_DAY, mid).elevationDeg > elevation) low = mid;
    else high = mid;
  }
  return low;
};

export type Frame = {
  readonly ground: readonly number[];
  readonly all: readonly MeterSample[];
};

/** Default-camera luminances of the outdoor scene without its objects; `ground` is the bottom third. */
export const frameAt = (hour: number): Frame => {
  const { angles, irradiance, sky } = skyAt(hour);
  const sin = Math.sin((Math.max(angles.elevationDeg, 0) * Math.PI) / 180);
  let hemisphere = 0;
  let weight = 0;
  for (let i = 0; i < 24; i++) {
    for (let j = 0; j < 24; j++) {
      const elevation = ((i + 0.5) / 24) * (Math.PI / 2);
      const azimuth = ((j + 0.5) / 24) * 2 * Math.PI;
      const dir = vec3(
        Math.cos(elevation) * Math.sin(azimuth),
        Math.sin(elevation),
        Math.cos(elevation) * Math.cos(azimuth),
      );
      const radiance = sky(dir);
      const cosine = Math.sin(elevation);
      hemisphere += luminanceOf(radiance.x, radiance.y, radiance.z) * cosine;
      weight += cosine;
    }
  }
  const skyLight = hemisphere / weight;
  const lit = GRASS.map(
    (albedo, channel) =>
      albedo * ((irradiance[channel] ?? 0) * (sin / Math.PI) + skyLight),
  );
  const groundLuminance = luminanceOf(lit[0] ?? 0, lit[1] ?? 0, lit[2] ?? 0);
  const basis = cameraBasis(DEFAULT_CAMERA, 1);
  const GROUND_REACH = 6;
  const all: MeterSample[] = [];
  const ground: number[] = [];
  const grid = 32;
  for (let row = 0; row < grid; row++) {
    for (let column = 0; column < grid; column++) {
      const ndcX = ((column + 0.5) / grid) * 2 - 1;
      const ndcY = 1 - ((row + 0.5) / grid) * 2;
      const dir = primaryRayDirection(basis, ndcX, ndcY);
      const reach =
        dir.y < 0
          ? (basis.pos.y / -dir.y) * Math.hypot(dir.x, dir.z)
          : Infinity;
      const radiance = sky(dir);
      const luminance =
        reach <= GROUND_REACH
          ? groundLuminance
          : luminanceOf(radiance.x, radiance.y, radiance.z);
      all.push({ luminance, cosine: dot(dir, basis.forward) });
      if (row >= (grid * 2) / 3) ground.push(luminance);
    }
  }
  return { ground, all };
};
