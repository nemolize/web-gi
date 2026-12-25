import { makeFestivalShrineMesh } from "@/gi/festival-shrine";
import { terrainParamsOf } from "@/gi/generated-terrain";
import {
  makeStreetTreesMesh,
  makeVendingMachinesMesh,
} from "@/gi/instancing-fixtures";
import type { SceneScale } from "@/gi/medium";
import {
  buildGeneratedTerrainInWorker,
  buildSceneMeshInWorker,
} from "@/gi/mesh-build";
import type { MeshModelManifest } from "@/gi/mesh-loader";
import { makeCornellKnotMesh } from "@/gi/mesh-shapes";
import { makeRooftopCityMesh } from "@/gi/rooftop-city";
import {
  buildCornellKnotScene,
  buildFestivalShrineScene,
  buildGeneratedTerrainScene,
  buildInstancingFixtureScene,
  buildMengerSpongeScene,
  buildRooftopCityScene,
  buildStreetLowOccludersScene,
  buildSunsetDunesScene,
  CORNELL_KNOT_PEDESTAL_TOP,
  isMeshScene,
  makeMengerSpongeMesh,
  MESH_SCENE_VARIANTS,
  type MeshSceneVariant,
  type Scene,
  SCENE_VARIANTS,
  type SelectableScene,
} from "@/gi/scene";
import type { RenderSettings } from "@/gi/settings";
import { makeStreetLowOccludersMesh } from "@/gi/street-low-occluders";
import { makeSunsetDunesMesh } from "@/gi/sunset-dunes";

type DownloadableMeshScene = Exclude<
  MeshSceneVariant,
  | "cornellKnot"
  | "festivalShrine"
  | "generatedTerrain"
  | "instancingTrees"
  | "instancingVending"
  | "mengerSponge"
  | "rooftopCity"
  | "streetLowOccluders"
  | "sunsetDunes"
>;
type MeshSceneSource =
  | {
      readonly build: (
        signal: AbortSignal,
        settings: RenderSettings,
      ) => Promise<Scene>;
      /** Equal keys mean the same built scene; a scene whose build reads settings supplies one. */
      readonly buildKey?: (settings: RenderSettings) => string;
    }
  | { readonly manifest: MeshModelManifest; readonly scale: SceneScale };

export const MESH_SCENE_CREDITS: Partial<
  Record<
    MeshSceneVariant,
    {
      readonly text: string;
      readonly source?: { readonly name: string; readonly url: string };
      readonly licence?: { readonly name: string; readonly url: string };
    }
  >
> = {
  bistro: {
    text: "Amazon Lumberyard Bistro, by Amazon Lumberyard via the McGuire Computer Graphics Archive, CC BY 4.0. Simplified: fewer triangles, flat shading, base colour and transparency textures at reduced resolution.",
  },
  sponza: {
    text: "Crytek Sponza, © 2010 Frank Meinl, Crytek, based on Marko Dabrovic’s original, via the McGuire Computer Graphics Archive (CC BY 3.0). Reoriented and rescaled with flat shading, approximate colours and no textures.",
  },
  tokyoStation: {
    text: "3D city model of Tokyo 23 wards (Project PLATEAU), Ministry of Land, Infrastructure, Transport and Tourism, Japan, used under its site policy (compatible with CC BY 4.0). Cropped to about 1 km around Tokyo Station, recoloured with flat colours and no textures.",
  },
  shibuya: {
    text: "3D city model of Tokyo 23 wards (Project PLATEAU), Ministry of Land, Infrastructure, Transport and Tourism, Japan, used under its site policy (compatible with CC BY 4.0). Cropped to about 1 km around the Shibuya Scramble Crossing, recoloured with flat colours and no textures.",
  },
  shinjuku: {
    text: "3D city model of Tokyo 23 wards (Project PLATEAU, 2020 edition), Ministry of Land, Infrastructure, Transport and Tourism, Japan, used under its site policy (compatible with CC BY 4.0). Cropped to a 2 km square around Shinjuku Station, including Kabukicho and the NTT Docomo Yoyogi Building, recoloured with flat colours and no textures.",
  },
  london: {
    text: "TQ3280 Level 3 by 3D London | AccuCities. Rescaled and simplified with smooth shading on trees and reflective water. Original and adapted model licensed under",
    licence: {
      name: "CC BY-SA 4.0",
      url: "https://creativecommons.org/licenses/by-sa/4.0/",
    },
    source: {
      name: "Source model",
      url: "https://accucities.com/product/tq3280-free-3d-london-samples/",
    },
  },
  whiteRoom: {
    text: "The White Room by Jay-Artist, via Benedikt Bitterli’s Rendering Resources (CC BY 3.0, creativecommons.org/licenses/by/3.0/). Simplified geometry, flat diffuse colours and sun and sky lighting.",
  },
  newYork: {
    text: "NYC Open Data Building Footprints (2026-12-06) and Hydrography (2024-04-24), Office of Technology and Innovation. Cropped to 3.85 km around Grand Central Terminal, reprojected, and rendered with extruded footprints, flat building colours, flat land, and reflective water. Missing and selected tower roof heights were adjusted.",
    source: {
      name: "Building Footprints",
      url: "https://data.cityofnewyork.us/d/5zhs-2jue",
    },
  },
  sanFrancisco: {
    text: "DataSF Building Footprints (City and County of San Francisco, PDDL, 2010 lidar) and USGS 3DEP elevation. Data available from U.S. Geological Survey, National Geospatial Program. A stylised diorama: the coast, hills, bridge, landmarks and trees are drawn or modelled, and places and sizes are not real",
    source: {
      name: "Building Footprints",
      url: "https://data.sf.gov/d/ynuv-fyni",
    },
  },
  chicago: {
    text: "USGS 3D Elevation Program lidar (Cook County, 2017) and National Hydrography Dataset, U.S. Geological Survey. Cropped to 4.25 km of downtown Chicago; buildings extruded from the point cloud with invented window textures and roof colours from aerial imagery, flat land, simple trees and reflective water. Roads drawn from U.S. Census Bureau road centrelines from The National Map, with widths, lane lines and crosswalks that are approximate. Lawns from, and park landmarks traced on, USDA National Agriculture Imagery Program imagery from The National Map (U.S. Geological Survey, National Geospatial Program)",
    source: {
      name: "Lidar survey",
      url: "https://www.fisheries.noaa.gov/inport/item/59012",
    },
  },
  berlin: {
    text: "3D building models (LoD2), water map and tree register, Geoportal Berlin. Cropped to 2 km from Museum Island to Alexanderplatz, with flat land and reflective water. A stylised view: colours, windows and roof tiles are invented. The TV Tower and the dome of Berlin Cathedral are modelled by hand.",
    licence: {
      name: "dl-de/zero-2.0",
      url: "https://www.govdata.de/dl-de/zero-2-0",
    },
    source: {
      name: "Source data",
      url: "https://gdi.berlin.de/data/a_lod2/atom/",
    },
  },
};

const CITY_FLAT_GROUND = 0.2;

const kilometreCity = (metresPerUnit: number): SceneScale => ({
  metresPerUnit,
  referenceHeight: CITY_FLAT_GROUND,
});

const downloadedScales: Record<DownloadableMeshScene, SceneScale> = {
  bistro: { metresPerUnit: 50, referenceHeight: 0 },
  sponza: { metresPerUnit: 11, referenceHeight: 0.5 - 180 / 1100 },
  whiteRoom: { metresPerUnit: 3.4, referenceHeight: 0.18 },
  tokyoStation: kilometreCity(500),
  shibuya: kilometreCity(500),
  shinjuku: kilometreCity(1000),
  london: kilometreCity(500),
  newYork: kilometreCity(1000),
  sanFrancisco: kilometreCity(1000),
  chicago: kilometreCity(1000),
  berlin: kilometreCity(1000),
};

const manifests = new Map<DownloadableMeshScene, MeshModelManifest>([
  [
    "bistro",
    {
      name: "Bistro",
      url: "https://pub-3e30243a03ca485f81f18e8cb992f214.r2.dev/bistro-78947f21.wgmb",
      bytes: 66325040,
      sha256:
        "78947f215284afad724ec482fd9fb244a50c9bc839aaa5ca454fa6022ce20fc1",
    },
  ],
  [
    "sponza",
    {
      name: "Sponza",
      url: "https://pub-3e30243a03ca485f81f18e8cb992f214.r2.dev/sponza-83521077.wgmb",
      bytes: 15843024,
      sha256:
        "835210779fdc1ab1ed0f3a42f58569fceac3ea46d1cea5cb7ce52574b3cf7efe",
    },
  ],
  [
    "tokyoStation",
    {
      name: "Tokyo Station",
      url: "https://pub-3e30243a03ca485f81f18e8cb992f214.r2.dev/tokyo-station-edd080cc.wgmb",
      bytes: 9399912,
      sha256:
        "edd080cc5da9707ff0cefc259e85837c54e6a6886e47c49611d8d935c2a1f686",
    },
  ],
  [
    "shibuya",
    {
      name: "Shibuya",
      url: "https://pub-3e30243a03ca485f81f18e8cb992f214.r2.dev/shibuya-e750883e.wgmb",
      bytes: 22146848,
      sha256:
        "e750883e30ce8853cb3b00508aad9215ece1db328cdf91e25f90b66bd8c86bfd",
    },
  ],
  [
    "shinjuku",
    {
      name: "Shinjuku",
      url: "https://pub-3e30243a03ca485f81f18e8cb992f214.r2.dev/shinjuku-9b5f7070.wgmb",
      bytes: 73837912,
      sha256:
        "9b5f707013dffa252d2cac183d7873407e3a18a9f1ba8265571d1b6e60c59e40",
    },
  ],
  [
    "london",
    {
      name: "London",
      url: "https://pub-3e30243a03ca485f81f18e8cb992f214.r2.dev/london-30a99f21.wgmb",
      bytes: 33065936,
      sha256:
        "30a99f215540c4bd61c9afcb62453fef867d813c63379e6bf916d2b5d2c3d7d9",
    },
  ],
  [
    "newYork",
    {
      name: "New York",
      url: "https://pub-3e30243a03ca485f81f18e8cb992f214.r2.dev/new-york-20f4e094.wgmb",
      bytes: 21730336,
      sha256:
        "20f4e094505df5f4a8008b521a7f4076238fcc865ee605d985deae7623132463",
    },
  ],
  [
    "sanFrancisco",
    {
      name: "San Francisco",
      url: "https://pub-3e30243a03ca485f81f18e8cb992f214.r2.dev/san-francisco-c5300c40.wgmb",
      bytes: 18948368,
      sha256:
        "c5300c40ed27c104cff42b47b913e7b60446af1a332a12040912ee0c054669d6",
    },
  ],
  [
    "chicago",
    {
      name: "Chicago",
      url: "https://pub-3e30243a03ca485f81f18e8cb992f214.r2.dev/chicago-9078f8bb.wgmb",
      bytes: 78922904,
      sha256:
        "9078f8bbfa7d874009b9e6df3c41568863fe03cbc0d08c803138f1886dfea9bd",
    },
  ],
  [
    "berlin",
    {
      name: "Berlin",
      url: "https://pub-3e30243a03ca485f81f18e8cb992f214.r2.dev/berlin-c70adf64.wgmb",
      bytes: 36248968,
      sha256:
        "c70adf649d5fbd09e4beb0b55c15ddf009e93f0eb5608403e949e92ddce08ff9",
    },
  ],
  [
    "whiteRoom",
    {
      name: "The White Room",
      url: "https://pub-3e30243a03ca485f81f18e8cb992f214.r2.dev/white-room-5a6889c4.wgmb",
      bytes: 18903520,
      sha256:
        "5a6889c46a4e5fff583550085a494a780913ce65f8c34f081538735691a9844d",
    },
  ],
]);

const mengerSpongeSource: MeshSceneSource = {
  build: async (signal) =>
    buildMengerSpongeScene(
      await buildSceneMeshInWorker(makeMengerSpongeMesh(), signal),
    ),
};

const cornellKnotSource: MeshSceneSource = {
  build: async (signal) =>
    buildCornellKnotScene(
      await buildSceneMeshInWorker(
        makeCornellKnotMesh(CORNELL_KNOT_PEDESTAL_TOP),
        signal,
      ),
    ),
};

const sunsetDunesSource: MeshSceneSource = {
  build: async (signal) =>
    buildSunsetDunesScene(
      await buildSceneMeshInWorker(makeSunsetDunesMesh(), signal),
    ),
};

const rooftopCitySource: MeshSceneSource = {
  build: async (signal) =>
    buildRooftopCityScene(
      await buildSceneMeshInWorker(makeRooftopCityMesh(), signal),
    ),
};

const festivalShrineSource: MeshSceneSource = {
  build: async (signal) =>
    buildFestivalShrineScene(
      await buildSceneMeshInWorker(makeFestivalShrineMesh(), signal),
    ),
};

const instancingTreesSource: MeshSceneSource = {
  build: async (signal) =>
    buildInstancingFixtureScene(
      await buildSceneMeshInWorker(makeStreetTreesMesh(), signal),
    ),
};

const instancingVendingSource: MeshSceneSource = {
  build: async (signal) =>
    buildInstancingFixtureScene(
      await buildSceneMeshInWorker(makeVendingMachinesMesh(), signal),
    ),
};

const streetLowOccludersSource: MeshSceneSource = {
  build: async (signal) =>
    buildStreetLowOccludersScene(
      await buildSceneMeshInWorker(makeStreetLowOccludersMesh(), signal),
    ),
};

const generatedTerrainSource: MeshSceneSource = {
  build: async (signal, settings) =>
    buildGeneratedTerrainScene(
      await buildGeneratedTerrainInWorker(terrainParamsOf(settings), signal),
    ),
  buildKey: (settings) => JSON.stringify(terrainParamsOf(settings)),
};

export const meshSceneSource = (
  variant: MeshSceneVariant,
): MeshSceneSource | undefined => {
  if (variant === "cornellKnot") return cornellKnotSource;
  if (variant === "mengerSponge") return mengerSpongeSource;
  if (variant === "sunsetDunes") return sunsetDunesSource;
  if (variant === "rooftopCity") return rooftopCitySource;
  if (variant === "generatedTerrain") return generatedTerrainSource;
  if (variant === "festivalShrine") return festivalShrineSource;
  if (variant === "instancingTrees") return instancingTreesSource;
  if (variant === "instancingVending") return instancingVendingSource;
  if (variant === "streetLowOccluders") return streetLowOccludersSource;
  const manifest = manifests.get(variant);
  return manifest === undefined
    ? undefined
    : { manifest, scale: downloadedScales[variant] };
};

export const availableScene = (name: unknown): SelectableScene | undefined => {
  const scene = [...SCENE_VARIANTS, ...MESH_SCENE_VARIANTS].find(
    (variant) => variant === name,
  );
  if (scene === undefined) return undefined;
  return isMeshScene(scene) && meshSceneSource(scene) === undefined
    ? undefined
    : scene;
};

export const sceneBuildKey = (
  variant: MeshSceneVariant,
  settings: RenderSettings,
): string | undefined => {
  const source = meshSceneSource(variant);
  return source !== undefined && "build" in source
    ? source.buildKey?.(settings)
    : undefined;
};

export type SceneBuildState = {
  readonly shown: boolean;
  readonly shownKey: string | undefined;
  readonly loading: boolean;
  readonly loadingKey: string | undefined;
};

export const sceneRebuildAction = (
  state: SceneBuildState,
  key: string | undefined,
): "none" | "cancel" | "reload" => {
  if (key === undefined || (!state.shown && !state.loading)) return "none";
  if (key === (state.loading ? state.loadingKey : state.shownKey))
    return "none";
  return state.shown && key === state.shownKey ? "cancel" : "reload";
};

export const registerMeshManifest = (
  variant: DownloadableMeshScene,
  manifest: MeshModelManifest,
): void => {
  manifests.set(variant, manifest);
};
