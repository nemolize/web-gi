import { triangleCountFor } from "@web-gi/city-gen";

import {
  DEFAULT_TERRAIN_PARAMS,
  TERRAIN_CELLS_RANGE,
  TERRAIN_RIVER_WIDTH_RANGE,
  TERRAIN_SEED_RANGE,
} from "@/gi/generated-terrain";
import type { SelectableScene } from "@/gi/scene";

export type SceneControl = {
  readonly label: string;
  readonly defaultValue: number;
  readonly min: number;
  readonly max: number;
  readonly integer?: boolean;
} & (
  | ({ readonly kind: "number" } & (
      | { readonly random?: false }
      | { readonly integer: true; readonly random: true }
    ))
  | {
      readonly kind: "slider";
      readonly step: number;
      readonly format: (
        value: number,
        settings: Readonly<Record<string, number>>,
      ) => string;
    }
);

type ControlSection<Key extends string = string> = {
  readonly scene: SelectableScene;
  readonly title: string;
  readonly controls: readonly (SceneControl & { readonly key: Key })[];
};

const SCENE_CONTROLS = [
  {
    scene: "generatedTerrain",
    title: "Terrain generation",
    controls: [
      {
        key: "terrainSeed",
        kind: "number",
        label: "Seed",
        defaultValue: DEFAULT_TERRAIN_PARAMS.seed,
        ...TERRAIN_SEED_RANGE,
        integer: true,
        random: true,
      },
      {
        key: "terrainCells",
        kind: "slider",
        label: "Grid cells",
        defaultValue: DEFAULT_TERRAIN_PARAMS.cells,
        ...TERRAIN_CELLS_RANGE,
        integer: true,
        step: 1,
        format: (cells, { terrainRiverWidth }) => {
          const triangles = triangleCountFor({
            cells,
            riverWidth: terrainRiverWidth ?? DEFAULT_TERRAIN_PARAMS.riverWidth,
          });
          return `${String(cells)} (${String(triangles)} triangles)`;
        },
      },
      {
        key: "terrainRiverWidth",
        kind: "slider",
        label: "River width",
        defaultValue: DEFAULT_TERRAIN_PARAMS.riverWidth,
        ...TERRAIN_RIVER_WIDTH_RANGE,
        step: 0.05,
        format: (value) => {
          const fixed = value.toFixed(2);
          return Number(fixed) === value ? fixed : String(value);
        },
      },
    ],
  },
] as const satisfies readonly ControlSection[];

type SectionDefinition = (typeof SCENE_CONTROLS)[number];
type ControlledScene = SectionDefinition["scene"];
type ControlKey = SectionDefinition["controls"][number]["key"];

export type SceneControlSection = ControlSection<ControlKey>;
export type SceneControlSettings = Readonly<Record<ControlKey, number>>;

export const CONTROLLED_SCENES = SCENE_CONTROLS.map(({ scene }) => scene);

export const sceneControlSection = (
  scene: SelectableScene,
): SceneControlSection | undefined =>
  SCENE_CONTROLS.find((section) => section.scene === scene);

const defaultEntries = SCENE_CONTROLS.flatMap(({ controls }) =>
  controls.map(({ key, defaultValue }) => [key, defaultValue]),
);

// Object.fromEntries erases keys. The entries cover every key in ControlKey.
// eslint-disable-next-line @typescript-eslint/consistent-type-assertions
export const DEFAULT_SCENE_CONTROLS = Object.fromEntries(
  defaultEntries,
) as SceneControlSettings;

export const validSceneControlValue = (
  control: SceneControl,
  value: number,
): boolean =>
  Number.isFinite(value) &&
  (control.integer !== true || Number.isInteger(value)) &&
  value >= control.min &&
  value <= control.max;

export const sceneControlOverrides = (
  scene: ControlledScene,
  params: URLSearchParams,
): Partial<SceneControlSettings> => {
  const values: Partial<Record<ControlKey, number>> = {};
  for (const control of sceneControlSection(scene)?.controls ?? []) {
    const raw = params.get(control.key);
    if (raw === null || !/^-?(?:\d+|\d*\.\d+)(?:e[+-]?\d+)?$/i.test(raw))
      continue;
    const value = Number(raw);
    if (validSceneControlValue(control, value)) values[control.key] = value;
  }
  return values;
};
