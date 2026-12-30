import { DisplayAntiAliasing } from "@/gi/antialias";
import type { AtrousVariant } from "@/gi/atrous";
import {
  ATROUS_ITERATIONS,
  DEFAULT_WORKGROUP_SIZE,
  selectTiledAtrous,
  TILED_ATROUS_STORAGE_BYTES,
  TILED_ATROUS_WORKGROUP_SIZE,
} from "@/gi/atrous";
import type { BdptFrameSubmission } from "@/gi/bdpt/frame-submissions";
import {
  bdptDispatchPixelLimit,
  bdptSubmissionBatch,
  submitBdptFrame,
} from "@/gi/bdpt/frame-submissions";
import {
  type BdptFrameTiming,
  createBdptFrameTiming,
} from "@/gi/bdpt/frame-timing";
import {
  bdptVertexLimitForScene,
  configureBdptWorkgroups,
  markTracedSceneLayout,
  reportBdptCompileDeviceLoss,
} from "@/gi/bdpt/pipeline";
import {
  type BdptRenderRuntime,
  createBdptRuntime,
  createBdptSkyRuntime,
} from "@/gi/bdpt/runtime";
import { type BufferSize, summarizeBuffers } from "@/gi/buffer-sizes";
import { type BvhVisitCensus, runBvhVisitCensus } from "@/gi/bvh-visit-census";
import type { CameraBasis, OrbitCamera } from "@/gi/camera";
import { cameraBasis } from "@/gi/camera";
import type { LinearImage } from "@/gi/compare";
import type {
  ComparisonContext,
  ComparisonSession,
  CompletionWindowCapture,
  LinearComparisonReport,
} from "@/gi/comparison-session";
import { createComparisonSession } from "@/gi/comparison-session";
import { installDevHooks } from "@/gi/dev-hooks";
import {
  createExposureReadback,
  EXPOSURE_STATE_BYTES,
  PEAK_SLOT,
} from "@/gi/exposure-readback";
import { readFlareStrength } from "@/gi/flare-readback";
import {
  createGlareLayouts,
  createGlarePipelines,
  createGlareTargets,
  type GlareLayouts,
  type GlarePipelines,
  type GlareTargets,
  recordGlare,
  writeGlarePlan,
} from "@/gi/glare";
import { glarePlan } from "@/gi/glare-plan";
import { presentWhenMetered } from "@/gi/held-presentation";
import {
  createReducedLightingTargets,
  type LightingSurfaces,
  recordUpsample,
  type ReducedLightingTargets,
} from "@/gi/lighting-targets";
import {
  describeMeshLoad,
  loadMeshModel,
  MeshLoadError,
} from "@/gi/mesh-loader";
import {
  meshSceneSource,
  sceneBuildKey,
  sceneRebuildAction,
} from "@/gi/mesh-models";
import {
  createMeshRasterPipeline,
  type MeshRasterViews,
  recordMeshRaster,
} from "@/gi/mesh-raster";
import {
  type MeshProbe,
  type ProbeRay,
  runMeshProbe,
} from "@/gi/mesh-trace-probe";
import type { MeshRasterDraw } from "@/gi/mesh-world-pack";
import type { GpuFrameSample } from "@/gi/performance";
import type { RenderSize } from "@/gi/render-size";
import {
  allocatedLightingDivisor,
  bdptPixelLimitFromSearch,
  FINEST_REDUCED_DIVISOR,
  MAX_RENDER_PIXELS,
  reservoirPixelLimit,
  resolveInteractionSize,
  resolveLightingSize,
  resolveRenderSize,
} from "@/gi/render-size";
import type { MeshSceneVariant, Scene, SelectableScene } from "@/gi/scene";
import {
  buildMeshScene,
  buildScene,
  isInstancedScene,
  isMeshScene,
  MESH_SCENE_BACKDROP,
  meshSceneFitsDevice,
  packSceneBuffers,
  SCENE_LABELS,
  shapeCount,
  storedTriangleCount,
  sunMatters,
} from "@/gi/scene";
import { createSceneBufferLedger } from "@/gi/scene-buffer-ledger";
import type { RenderSettings } from "@/gi/settings";
import {
  activeAntiAliasing,
  activeLightingDivisor,
  displayOnlyChange,
  FLAG_COMPOSITED,
  FLAG_HAS_MIRROR,
  FLAG_HAS_WATER,
  harmlessChange,
  packFlags,
  requiresAccumulationReset,
  taaHistoryInvalidated,
} from "@/gi/settings";
import captureWgsl from "@/gi/shaders/capture.wgsl?raw";
import commonWgsl from "@/gi/shaders/common.wgsl?raw";
import atrousWgsl from "@/gi/shaders/denoise-atrous.wgsl?raw";
import atrousCommonWgsl from "@/gi/shaders/denoise-atrous-common.wgsl?raw";
import atrousFallbackWgsl from "@/gi/shaders/denoise-atrous-fallback.wgsl?raw";
import temporalWgsl from "@/gi/shaders/denoise-temporal.wgsl?raw";
import gbufferWgsl from "@/gi/shaders/gbuffer.wgsl?raw";
import { composeRasterGbuffer } from "@/gi/shaders/gbuffer-source";
import illuminationFallbackWgsl from "@/gi/shaders/illumination-fallback.wgsl?raw";
import lensFlareWgsl from "@/gi/shaders/lens-flare.wgsl?raw";
import upsampleFallbackWgsl from "@/gi/shaders/lighting-fallback.wgsl?raw";
import lightingGbufferWgsl from "@/gi/shaders/lighting-gbuffer.wgsl?raw";
import upsampleWgsl from "@/gi/shaders/lighting-upsample.wgsl?raw";
import meshRasterWgsl from "@/gi/shaders/mesh-raster.wgsl?raw";
import meterWgsl from "@/gi/shaders/meter.wgsl?raw";
import pathTraceWgsl from "@/gi/shaders/path-trace.wgsl?raw";
import presentWgsl from "@/gi/shaders/present.wgsl?raw";
import referenceWgsl from "@/gi/shaders/reference.wgsl?raw";
import diWgsl from "@/gi/shaders/restir-di.wgsl?raw";
import diSpatialWgsl from "@/gi/shaders/restir-di-spatial.wgsl?raw";
import giWgsl from "@/gi/shaders/restir-gi.wgsl?raw";
import giSpatialWgsl from "@/gi/shaders/restir-gi-spatial.wgsl?raw";
import { composeScene } from "@/gi/shaders/scene-source";
import sunPixelWgsl from "@/gi/shaders/scene-sun-pixel.wgsl?raw";
import waterWgsl from "@/gi/shaders/scene-water.wgsl?raw";
import shadeWgsl from "@/gi/shaders/shade.wgsl?raw";
import snapshotWgsl from "@/gi/shaders/snapshot.wgsl?raw";
import taaWgsl from "@/gi/shaders/taa.wgsl?raw";
import toneCommonWgsl from "@/gi/shaders/tone-common.wgsl?raw";
import toneMapWgsl from "@/gi/shaders/tone-map.wgsl?raw";
import { usesSphereBvh } from "@/gi/sphere-bvh";
import {
  cameraBasesEqual,
  createTaaLayout,
  createTaaTargets,
  recordTaa,
  TAA_FRESH,
  type TaaMode,
  taaMode,
  type TaaTargets,
  writeTaaMode,
} from "@/gi/taa";
import { AUTO_EXPOSURE_TAU_BRIGHTEN } from "@/gi/tone";
import {
  createUniformData,
  RESERVOIR_STRIDE_OFFSET,
  sceneFlags,
  TONE_CURVE_OFFSET,
  UNIFORM_BYTES,
  WATER_PHASE_OFFSET,
  writeSkyAndBodies,
  writeToneCurve,
} from "@/gi/uniforms";

export class WebGpuUnsupportedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WebGpuUnsupportedError";
  }
}

export interface RendererActivity {
  readonly kind: "preparing" | "rendering" | "loading";
  readonly detail: string;
  readonly startedAt: number;
  readonly step?:
    { readonly current: number; readonly total: number } | undefined;
}

export type RendererStats = {
  readonly width: number;
  readonly height: number;
  readonly lightingWidth: number;
  readonly lightingHeight: number;
  readonly buffers: readonly BufferSize[];
  readonly accumFrames: number;
  readonly frameMs: number;
  readonly atrousVariant: AtrousVariant | null;
  readonly shownScene: SelectableScene;
  readonly presentedScene: SelectableScene | null;
  readonly meshTriangles: number;
  readonly meshBuildMs: number | null;
  readonly sceneLoadFailure: {
    readonly scene: MeshSceneVariant;
    readonly message: string;
  } | null;
  readonly meteredExposure: number;
};

export type DeviceLossInfo = Pick<GPUDeviceLostInfo, "message" | "reason">;

const bdptPreparationStage = (
  label: string,
): Pick<RendererActivity, "detail" | "step"> => {
  if (label === "bdpt-sky-resolve")
    return { detail: "Preparing output", step: { current: 1, total: 1 } };
  const stages = [
    ["bdpt-initial-camera", "Preparing camera paths"],
    ["bdpt-initial-light", "Preparing light paths"],
    ["bdpt-initial-gather", "Preparing light collection"],
    ["bdpt-temporal", "Preparing temporal reuse"],
    ["bdpt-spatial", "Preparing spatial reuse"],
    ["bdpt-caustic-reproject", "Preparing caustic reuse"],
    ["bdpt-resolve", "Preparing output"],
  ] as const;
  const index = stages.findIndex(([pipeline]) => pipeline === label);
  return {
    detail: stages[index]?.[1] ?? "Preparing rendering resources",
    step: index < 0 ? undefined : { current: index + 1, total: stages.length },
  };
};

const WORKGROUP_SIZE = DEFAULT_WORKGROUP_SIZE;
const DI_RESERVOIR_BYTES = 32;
const GI_RESERVOIR_BYTES = 48;

/** Widest per-pixel reservoir stride; bounds the storage-buffer allocations. */
const MAX_RESERVOIR_BYTES = Math.max(DI_RESERVOIR_BYTES, GI_RESERVOIR_BYTES);

/** Below this, shrinking further buys nothing worth looking at. */
const MIN_PIXEL_BUDGET = 256 * 256;

/** Compute passes, the mesh raster pass and the resolve; `ATROUS_ITERATIONS` rides inside it. */
const MAX_TIMED_PASSES = 20;

/**
 * Frames whose timings can be in flight at once. Depth grows with how far the
 * GPU trails the callback rate — four covered 96% on a desktop but under half
 * on a phone rendering at five times its display period.
 */
const PROBE_RING_SIZE = 12;
/** Amortizes queue drains while bounding cancellation lag to four reference frames. */
const REFERENCE_COMPLETION_BATCH_SIZE = 4;
const REFERENCE_CAPTURE_TIMEOUT_MS = 5 * 60_000;
const COMPLETION_WINDOW_TIMEOUT_PADDING_MS = 30_000;
export const WATER_CYCLE_MS = 52_000;

type CompletionBatchOperations = {
  readonly getFrameCount: () => number;
  readonly renderFrame: () => void;
  readonly waitForSubmittedWork: () => Promise<void>;
  readonly validateAfterWait: () => void;
};

export const runCompletionBatches = async (
  requestedFrames: number,
  batchSize: number,
  operations: CompletionBatchOperations,
): Promise<boolean> => {
  if (
    !Number.isInteger(requestedFrames) ||
    requestedFrames <= 0 ||
    !Number.isInteger(batchSize) ||
    batchSize <= 0
  ) {
    throw new RangeError("Completion batches require positive frame counts.");
  }
  while (operations.getFrameCount() < requestedFrames) {
    const batchStart = operations.getFrameCount();
    const batchEnd = Math.min(requestedFrames, batchStart + batchSize);
    while (operations.getFrameCount() < batchEnd) {
      const beforeFrame = operations.getFrameCount();
      operations.renderFrame();
      if (operations.getFrameCount() === beforeFrame) {
        if (beforeFrame > batchStart) {
          await operations.waitForSubmittedWork();
          operations.validateAfterWait();
        }
        return false;
      }
    }
    await operations.waitForSubmittedWork();
    operations.validateAfterWait();
  }
  return true;
};

type ProbeSlot = {
  readonly resolve: GPUBuffer;
  readonly staging: GPUBuffer;
  busy: boolean;
};

type PassProbe = {
  readonly querySet: GPUQuerySet;
  readonly slots: readonly ProbeSlot[];
  next: number;
  /** Labels of the passes written this frame, in query-index order. */
  readonly labels: string[];
  capturing: boolean;
  readonly samples: GpuFrameSample[];
};

type Binding =
  | { readonly kind: "uniform" }
  | { readonly kind: "readOnlyStorage" }
  | { readonly kind: "storage" }
  | { readonly kind: "texture"; readonly sampleType: GPUTextureSampleType }
  | { readonly kind: "storageTexture"; readonly format: GPUTextureFormat };

const uniformBinding: Binding = { kind: "uniform" };
const EXPOSURE_UNIFORM_OFFSET = 176;
const EXPOSURE_DT_OFFSET = 8;
const EXPOSURE_PEAK_OFFSET = PEAK_SLOT * Float32Array.BYTES_PER_ELEMENT;

const readOnlyStorage: Binding = { kind: "readOnlyStorage" };
const storageBinding: Binding = { kind: "storage" };
const floatTexture: Binding = { kind: "texture", sampleType: "float" };
const rawTexture: Binding = {
  kind: "texture",
  sampleType: "unfilterable-float",
};
const uintTexture: Binding = { kind: "texture", sampleType: "uint" };
const storageTexture = (format: GPUTextureFormat): Binding => ({
  kind: "storageTexture",
  format,
});

const toEntry = (
  binding: Binding,
  index: number,
  visibility: number,
): GPUBindGroupLayoutEntry => {
  const base = { binding: index, visibility };
  switch (binding.kind) {
    case "uniform":
      return { ...base, buffer: { type: "uniform" } };
    case "readOnlyStorage":
      return { ...base, buffer: { type: "read-only-storage" } };
    case "storage":
      return { ...base, buffer: { type: "storage" } };
    case "texture":
      return { ...base, texture: { sampleType: binding.sampleType } };
    case "storageTexture":
      return {
        ...base,
        storageTexture: { access: "write-only", format: binding.format },
      };
  }
};

const createLayout = (
  device: GPUDevice,
  label: string,
  visibility: number,
  bindings: readonly Binding[],
): GPUBindGroupLayout =>
  device.createBindGroupLayout({
    label,
    entries: bindings.map((binding, index) =>
      toEntry(binding, index, visibility),
    ),
  });

const createBindGroup = (
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  resources: readonly GPUBindingResource[],
): GPUBindGroup =>
  device.createBindGroup({
    layout,
    entries: resources.map((resource, binding) => ({ binding, resource })),
  });

const SCENE_ENTRIES = [
  uniformBinding,
  readOnlyStorage,
  readOnlyStorage,
  readOnlyStorage,
  readOnlyStorage,
] as const;

type Layouts = {
  readonly glare: GlareLayouts;
  readonly scene: GPUBindGroupLayout;
  readonly sceneMesh: GPUBindGroupLayout;
  readonly sceneBvh: GPUBindGroupLayout;
  readonly sceneMeshBvh: GPUBindGroupLayout;
  readonly sceneMeshInstanced: GPUBindGroupLayout;
  readonly sceneMeshBvhInstanced: GPUBindGroupLayout;
  readonly gbuffer: GPUBindGroupLayout;
  readonly gbufferRaster: GPUBindGroupLayout;
  readonly meshRaster: GPUBindGroupLayout;
  readonly resample: GPUBindGroupLayout;
  readonly spatial: GPUBindGroupLayout;
  readonly shade: GPUBindGroupLayout;
  readonly pathTrace: GPUBindGroupLayout;
  readonly reference: GPUBindGroupLayout;
  readonly temporal: GPUBindGroupLayout;
  readonly atrous: GPUBindGroupLayout;
  readonly lightingGbuffer: GPUBindGroupLayout;
  readonly upsample: GPUBindGroupLayout;
  readonly upsampleFallback: GPUBindGroupLayout;
  readonly taa: GPUBindGroupLayout;
  readonly presentUniform: GPUBindGroupLayout;
  readonly presentRestir: GPUBindGroupLayout;
  readonly presentReference: GPUBindGroupLayout;
  readonly capture: GPUBindGroupLayout;
  readonly meter: GPUBindGroupLayout;
};

type TraversalPipelines<TCompute extends object> = {
  readonly gbuffer: TCompute;
  readonly getGbufferRasterPipeline: () => TCompute;
  readonly gi: TCompute;
  readonly getGiSpatialPipeline: (samples: number) => TCompute;
  readonly shade: TCompute;
  readonly getPathTracePipeline: () => TCompute;
  readonly getReferencePipeline: () => TCompute;
  readonly getUpsamplePipeline: () => TCompute;
  readonly getUpsampleFallbackPipeline: () => TCompute;
  readonly getTaaPipeline: () => TCompute;
};

type RendererPipelines<
  TCompute extends object,
  TRender extends object,
> = TraversalPipelines<TCompute> & {
  readonly snapshot: TCompute;
  readonly meter: TCompute;
  readonly di: TCompute;
  readonly getDiSpatialPipeline: (samples: number) => TCompute;
  readonly temporal: TCompute;
  readonly atrous: TCompute;
  readonly getLightingGbufferPipeline: () => TCompute;
  readonly presentRestir: TRender;
  readonly presentReference: TRender;
};

type Pipelines = RendererPipelines<GPUComputePipeline, GPURenderPipeline>;

type LightingGroups = {
  readonly di: readonly GPUBindGroup[];
  readonly diSpatial: readonly GPUBindGroup[];
  readonly gi: readonly GPUBindGroup[];
  readonly giSpatial: readonly GPUBindGroup[];
  readonly shade: readonly GPUBindGroup[];
  readonly pathTrace: readonly GPUBindGroup[];
  readonly temporal: readonly GPUBindGroup[];
  readonly atrous: readonly (readonly GPUBindGroup[])[];
};

type ResolveGroups = {
  readonly snapshot: GPUBindGroup;
  readonly meter: GPUBindGroup;
  readonly present: GPUBindGroup;
  readonly illumination: GPUTextureView;
  readonly glareSource: number;
};

/** Everything whose size depends on the render resolution. */
type Targets = {
  readonly glare: GlareTargets;
  readonly lighting: {
    readonly full: LightingGroups;
    readonly reduced: LightingGroups | null;
  };
  readonly resolve: {
    readonly full: ResolveGroups;
    readonly reduced: ResolveGroups | null;
    readonly taa: readonly ResolveGroups[];
  };
  readonly taa: TaaTargets;
  readonly reducedLighting: ReducedLightingTargets | null;
  readonly reservoirStride: number;
  readonly resourceSizes: readonly BufferSize[];
  readonly meterReference: readonly GPUBindGroup[];
  readonly width: number;
  readonly height: number;
  readonly textures: readonly GPUTexture[];
  readonly buffers: readonly GPUBuffer[];
  readonly gbuffer: readonly GPUBindGroup[];
  readonly gbufferRaster: readonly GPUBindGroup[];
  readonly meshRasterViews: MeshRasterViews;
  readonly reference: readonly GPUBindGroup[];
  readonly presentReference: readonly GPUBindGroup[];
  readonly illuminationView: GPUTextureView;
  readonly albedoView: GPUTextureView;
  readonly emissionView: GPUTextureView;
  readonly referenceViews: readonly GPUTextureView[];
};

/** Row pitch a `copyTextureToBuffer` destination must be a multiple of. */
const COPY_ALIGNMENT = 256;

/** Allocated only when a measurement asks for it; see `captureLinearImage`. */
type CaptureResources = {
  readonly width: number;
  readonly height: number;
  readonly bytesPerRow: number;
  readonly texture: GPUTexture;
  readonly staging: GPUBuffer;
  readonly denoised: {
    readonly full: GPUBindGroup;
    readonly reduced: GPUBindGroup | null;
  };
  readonly reference: readonly GPUBindGroup[];
  readonly composited: readonly GPUBindGroup[];
};

type CapturePipelines = {
  readonly denoised: GPUComputePipeline;
  readonly reference: GPUComputePipeline;
  readonly composited: GPUComputePipeline;
};

const requireReduced = <T>(item: T | null): T => {
  if (item === null) throw new Error("Reduced lighting targets are missing.");
  return item;
};

const at = <T>(items: readonly T[], index: number): T => {
  const value = items[index];
  if (value === undefined) {
    throw new Error(`Missing resource at index ${String(index)}`);
  }
  return value;
};

type PipelineAssemblyLayouts<TLayout extends object> = {
  readonly capture: TLayout;
  readonly meter: TLayout;
  readonly gbuffer: TLayout;
  readonly gbufferRaster: TLayout;
  readonly resample: TLayout;
  readonly spatial: TLayout;
  readonly shade: TLayout;
  readonly pathTrace: TLayout;
  readonly reference: TLayout;
  readonly temporal: TLayout;
  readonly atrous: TLayout;
  readonly lightingGbuffer: TLayout;
  readonly upsample: TLayout;
  readonly upsampleFallback: TLayout;
  readonly taa: TLayout;
  readonly presentRestir: TLayout;
  readonly presentReference: TLayout;
};

type ComputePipelineFactory<
  TLayout extends object,
  TPipeline extends object,
> = (label: string, body: string, passLayout: TLayout) => TPipeline;

type PresentPipelineFactory<
  TLayout extends object,
  TPipeline extends object,
> = (label: string, entryPoint: string, passLayout: TLayout) => TPipeline;

const assembleSpatialPipeline = <
  TLayout extends object,
  TCompute extends object,
>(
  label: string,
  body: string,
  layout: TLayout,
  compute: ComputePipelineFactory<TLayout, TCompute>,
): ((samples: number) => TCompute) => {
  const create = (capacity: number) =>
    compute(
      `${label}-${String(capacity)}`,
      `const MAX_NEIGHBORS: u32 = ${String(capacity)}u;\n${body}`,
      layout,
    );
  // Larger per-pixel arrays slow the existing eight-neighbour budget too.
  const standard = create(8);
  let extended: TCompute | null = null;
  return (samples) => {
    if (samples <= 8) return standard;
    extended ??= create(32);
    return extended;
  };
};

const assembleTraversalPipelines = <
  TLayout extends object,
  TCompute extends object,
>(
  layouts: PipelineAssemblyLayouts<TLayout>,
  compute: ComputePipelineFactory<TLayout, TCompute>,
): TraversalPipelines<TCompute> => {
  let pathTracePipeline: TCompute | null = null;
  let referencePipeline: TCompute | null = null;
  let upsamplePipeline: TCompute | null = null;
  let upsampleFallbackPipeline: TCompute | null = null;
  let taaPipeline: TCompute | null = null;
  let gbufferRasterPipeline: TCompute | null = null;
  return {
    gbuffer: compute(
      "gbuffer",
      `${sunPixelWgsl}\n${waterWgsl}\n${gbufferWgsl}`,
      layouts.gbuffer,
    ),
    getGbufferRasterPipeline: () => {
      gbufferRasterPipeline ??= compute(
        "gbuffer-raster",
        `${sunPixelWgsl}\n${waterWgsl}\n${composeRasterGbuffer()}`,
        layouts.gbufferRaster,
      );
      return gbufferRasterPipeline;
    },
    gi: compute("restir-gi", giWgsl, layouts.resample),
    getGiSpatialPipeline: assembleSpatialPipeline(
      "restir-gi-spatial",
      giSpatialWgsl,
      layouts.spatial,
      compute,
    ),
    shade: compute("shade", shadeWgsl, layouts.shade),
    getPathTracePipeline: () => {
      pathTracePipeline ??= compute(
        "path-trace",
        pathTraceWgsl,
        layouts.pathTrace,
      );
      return pathTracePipeline;
    },
    getReferencePipeline: () => {
      referencePipeline ??= compute(
        "reference",
        `${waterWgsl}\n${referenceWgsl}`,
        layouts.reference,
      );
      return referencePipeline;
    },
    getUpsamplePipeline: () => {
      upsamplePipeline ??= compute(
        "lighting-upsample",
        upsampleWgsl,
        layouts.upsample,
      );
      return upsamplePipeline;
    },
    getUpsampleFallbackPipeline: () => {
      upsampleFallbackPipeline ??= compute(
        "lighting-fallback",
        `${illuminationFallbackWgsl}\n${upsampleFallbackWgsl}`,
        layouts.upsampleFallback,
      );
      return upsampleFallbackPipeline;
    },
    getTaaPipeline: () => {
      taaPipeline ??= compute(
        "taa",
        `${illuminationFallbackWgsl}\n${sunPixelWgsl}\n${waterWgsl}\n${taaWgsl}`,
        layouts.taa,
      );
      return taaPipeline;
    },
  };
};

export const assembleRendererPipelines = <
  TLayout extends object,
  TCompute extends object,
  TRender extends object,
>(
  layouts: PipelineAssemblyLayouts<TLayout>,
  tiledAtrous: boolean,
  compute: ComputePipelineFactory<TLayout, TCompute>,
  present: PresentPipelineFactory<TLayout, TRender>,
): RendererPipelines<TCompute, TRender> => {
  let lightingGbufferPipeline: TCompute | null = null;
  return {
    ...assembleTraversalPipelines(layouts, compute),
    getLightingGbufferPipeline: () => {
      lightingGbufferPipeline ??= compute(
        "lighting-gbuffer",
        lightingGbufferWgsl,
        layouts.lightingGbuffer,
      );
      return lightingGbufferPipeline;
    },
    snapshot: compute("snapshot", snapshotWgsl, layouts.capture),
    meter: compute("meter", `${toneCommonWgsl}\n${meterWgsl}`, layouts.meter),
    di: compute("restir-di", diWgsl, layouts.resample),
    getDiSpatialPipeline: assembleSpatialPipeline(
      "restir-di-spatial",
      diSpatialWgsl,
      layouts.spatial,
      compute,
    ),
    temporal: compute("denoise-temporal", temporalWgsl, layouts.temporal),
    atrous: compute(
      `denoise-atrous-${tiledAtrous ? "tiled" : "fallback"}`,
      `${atrousCommonWgsl}\n${tiledAtrous ? atrousWgsl : atrousFallbackWgsl}`,
      layouts.atrous,
    ),
    presentRestir: present("present", "fsRestir", layouts.presentRestir),
    presentReference: present(
      "present-reference",
      "fsReference",
      layouts.presentReference,
    ),
  };
};

/**
 * Compiles that fail are left out so the constructor compiles them itself and
 * reports the error; a lost device ends the wait, since its promises may never settle.
 */
export const collectPrecompiled = async (
  compiling: ReadonlyMap<string, Promise<GPUComputePipeline>>,
  lost: Promise<unknown>,
): Promise<PrecompiledPipelines> => {
  const precompiled = new Map<string, GPUComputePipeline>();
  const settled = Promise.all(
    [...compiling].map(async ([label, pipeline]) => {
      try {
        precompiled.set(label, await pipeline);
      } catch {
        // left for the constructor's synchronous call to report
      }
    }),
  );
  await Promise.race([settled, lost]);
  return new Map(precompiled);
};

export const requestStartupPipelines = <
  TCompute extends object,
  TRender extends object,
>(
  pipelines: RendererPipelines<TCompute, TRender>,
  settings: RenderSettings,
): void => {
  if (settings.mode === "reference") {
    pipelines.getReferencePipeline();
    return;
  }
  if (activeLightingDivisor(settings) > 1) {
    pipelines.getLightingGbufferPipeline();
    pipelines.getUpsamplePipeline();
    pipelines.getUpsampleFallbackPipeline();
  }
  if (settings.mode === "path-traced") pipelines.getPathTracePipeline();
  if (activeAntiAliasing(settings) === "taa") pipelines.getTaaPipeline();
  if (
    settings.mode === "restir" &&
    settings.restirMethod !== "bdpt" &&
    settings.spatialSamples > 8
  ) {
    pipelines.getGiSpatialPipeline(settings.spatialSamples);
    pipelines.getDiSpatialPipeline(settings.spatialSamples);
  }
};

const camerasEqual = (a: OrbitCamera, b: OrbitCamera): boolean =>
  a.target.x === b.target.x &&
  a.target.y === b.target.y &&
  a.target.z === b.target.z &&
  a.radius === b.radius &&
  a.yaw === b.yaw &&
  a.pitch === b.pitch &&
  a.fovY === b.fovY;

/**
 * WGSL compile failures otherwise surface only as "invalid pipeline" noise at
 * dispatch time, with no file, line or message.
 */
const reportShaderDiagnostics = (
  module: GPUShaderModule,
  label: string,
): void => {
  void module.getCompilationInfo().then((info) => {
    for (const message of info.messages) {
      if (message.type === "info") continue;
      const where = `${label}:${String(message.lineNum)}:${String(message.linePos)}`;
      const line = `[wgsl] ${where} ${message.message}`;
      if (message.type === "error") console.error(line);
      else console.warn(line);
    }
  });
};

const writeCamera = (
  view: DataView,
  offset: number,
  basis: CameraBasis,
): void => {
  view.setFloat32(offset, basis.pos.x, true);
  view.setFloat32(offset + 4, basis.pos.y, true);
  view.setFloat32(offset + 8, basis.pos.z, true);
  view.setFloat32(offset + 12, basis.tanHalfFov, true);
  view.setFloat32(offset + 16, basis.right.x, true);
  view.setFloat32(offset + 20, basis.right.y, true);
  view.setFloat32(offset + 24, basis.right.z, true);
  view.setFloat32(offset + 28, basis.aspect, true);
  view.setFloat32(offset + 32, basis.up.x, true);
  view.setFloat32(offset + 36, basis.up.y, true);
  view.setFloat32(offset + 40, basis.up.z, true);
  view.setFloat32(offset + 48, basis.forward.x, true);
  view.setFloat32(offset + 52, basis.forward.y, true);
  view.setFloat32(offset + 56, basis.forward.z, true);
};

const createReportedModule = (
  device: GPUDevice,
  label: string,
  code: string,
): GPUShaderModule => {
  const module = device.createShaderModule({ label, code });
  reportShaderDiagnostics(module, label);
  return module;
};

const createTracedModule = (
  device: GPUDevice,
  label: string,
  body: string,
  withSphereBvh = false,
  instanced = false,
): GPUShaderModule =>
  createReportedModule(
    device,
    label,
    `${commonWgsl}\n${composeScene(true, withSphereBvh, false, false, instanced)}\n${body}`,
  );

const sceneComputeDescriptor = (
  device: GPUDevice,
  sceneLayout: GPUBindGroupLayout,
  withSphereBvh: boolean,
  instanced: boolean,
  label: string,
  body: string,
  passLayout: GPUBindGroupLayout,
): GPUComputePipelineDescriptor => ({
  label,
  layout: device.createPipelineLayout({
    bindGroupLayouts: [sceneLayout, passLayout],
  }),
  compute: {
    module: createTracedModule(device, label, body, withSphereBvh, instanced),
    entryPoint: "main",
  },
});

type PrecompiledPipelines = ReadonlyMap<string, GPUComputePipeline>;

export const createSceneCompute =
  (
    device: GPUDevice,
    sceneLayout: GPUBindGroupLayout,
    withSphereBvh = false,
    instanced = false,
    precompiled?: PrecompiledPipelines,
  ): ComputePipelineFactory<GPUBindGroupLayout, GPUComputePipeline> =>
  (label, body, passLayout) =>
    precompiled?.get(label) ??
    device.createComputePipeline(
      sceneComputeDescriptor(
        device,
        sceneLayout,
        withSphereBvh,
        instanced,
        label,
        body,
        passLayout,
      ),
    );

type ShaderVariant = {
  readonly pipelines: Pipelines;
  readonly glare: GlarePipelines;
  bvh: TraversalPipelines<GPUComputePipeline> | null;
};

export class GiRenderer {
  /**
   * Shared across instances: a device that cannot allocate at a given budget
   * fails the same way after "Retry renderer", so what one instance learned has
   * to outlive it. Reset it between tests or after the constraint is gone.
   */
  private static learnedPixelBudget = MAX_RENDER_PIXELS;

  static resetLearnedPixelBudget(): void {
    GiRenderer.learnedPixelBudget = MAX_RENDER_PIXELS;
  }

  private readonly device: GPUDevice;
  private readonly context: GPUCanvasContext;
  private readonly canvas: HTMLCanvasElement;
  private readonly layouts: Layouts;
  private readonly format: GPUTextureFormat;
  private readonly tiledAtrous: boolean;
  private readonly shaderVariants = new Map<boolean, ShaderVariant>();
  private variant: ShaderVariant;
  private readonly precompiled: PrecompiledPipelines;
  private readonly antiAliasing: DisplayAntiAliasing;
  private readonly atrousVariant: AtrousVariant;
  private readonly atrousWorkgroupSize: number;
  private readonly uniformBuffer: GPUBuffer;
  private readonly exposureBuffer: GPUBuffer;
  private exposureArmed = false;
  private readonly exposureReadback: ReturnType<typeof createExposureReadback>;
  private readonly presentUniformBindGroup: GPUBindGroup;
  private readonly atrousBuffers: readonly GPUBuffer[];
  private readonly uniformData = createUniformData();

  private readonly bdptPixelLimit = bdptPixelLimitFromSearch(
    window.location.search,
  );
  private bdpt: BdptRenderRuntime | null = null;
  private bdptInitialization: Promise<void> | null = null;
  private bdptPresentation: Promise<void> | null = null;
  private heldPresentation: Promise<void> | null = null;
  private bdptFrameActive = false;
  private bdptFrameInvalidated = false;
  private bdptCompletedFrame = false;
  private bdptDeferredSettings: RenderSettings | null = null;
  private bdptDeferredSceneSelection = false;
  private bdptDeferredReset = false;
  private bdptDeferredCameraReset = false;
  private bdptDeferredTargetRelease = false;
  private readonly bdptDispatchPixels: number;
  private bdptPreparationActivity: RendererActivity | null = null;
  private bdptRenderActivity: RendererActivity | null = null;
  private bdptSubmittedFrames = 0;
  private bdptGeneration = 0;
  private bdptPending = false;
  private capture: CaptureResources | null = null;
  private readonly sceneLedger = createSceneBufferLedger();
  private sceneBufferIds: readonly number[] = [];
  private readonly capturePipelines = new Map<string, CapturePipelines>();
  private captureInProgress = false;
  private smallBuffer: GPUBuffer;
  private clusterBuffer: GPUBuffer;
  private meshPositionBuffer: GPUBuffer;
  private meshShadingBuffer: GPUBuffer;
  private meshRasterInstances: GPUBuffer;
  private meshRasterDraws: readonly MeshRasterDraw[];
  private sceneBindGroup: GPUBindGroup;
  private meshRaster: {
    readonly pipeline: GPURenderPipeline;
    readonly instanced: boolean;
    group: GPUBindGroup;
    groupFor: GPUBuffer;
  } | null = null;
  private scene: Scene;
  private sceneFeatureFlags: number;
  private targets: Targets | null = null;
  private targetCapacity: RenderSize | null = null;
  private motionUntil = 0;
  private measuringPerformance = false;
  private presentationTransition: {
    readonly size: RenderSize;
    updatedAt: number;
    blend: number;
    pending: boolean;
  } | null = null;

  private settings: RenderSettings;
  private pixelBudget: number;
  private allocationFailure: string | null = null;
  private deviceIsLost = false;
  private frame = 0;
  private accumFrames = 0;
  private historyFrames = 0;
  private previousResolution: RenderSize | null = null;
  private parity = 0;
  private previousBasis: CameraBasis | null = null;
  private taaPreviousRecorded = false;
  private lastCamera: OrbitCamera | null = null;
  private testCamera: OrbitCamera | null = null;
  private comparisonInProgress = false;
  private comparisonAbortController: AbortController | null = null;
  private comparisonReadinessController: AbortController | null = null;
  private comparisonGeneration = 0;
  private readonly comparisonSession: ComparisonSession;
  private lastFrameAt = 0;
  private lastFrameMs = 0;
  private destroyed = false;
  private readonly report: ((line: string) => void) | undefined;
  private passProbe: PassProbe | null = null;
  private sceneLoad: {
    readonly controller: AbortController;
    readonly variant: MeshSceneVariant;
    readonly key: string | undefined;
    activity: RendererActivity;
  } | null = null;
  private sceneLoadFailure: RendererStats["sceneLoadFailure"] = null;
  private shownScene: SelectableScene = "classic";
  /** The backdrop stands in for a startup mesh scene: drawn only if that load fails. */
  private backdropOnly = false;
  private lastPresentedScene: SelectableScene | null = null;
  private shownBuildKey: string | undefined;

  private constructor(
    device: GPUDevice,
    context: GPUCanvasContext,
    canvas: HTMLCanvasElement,
    format: GPUTextureFormat,
    settings: RenderSettings,
    tiledAtrous: boolean,
    layouts: Layouts,
    precompiled: PrecompiledPipelines,
    report?: (line: string) => void,
    bdptDispatchPixels = 0,
  ) {
    this.report = report;
    this.device = device;
    this.context = context;
    this.canvas = canvas;
    this.settings = settings;
    this.bdptDispatchPixels = bdptDispatchPixels;
    this.atrousVariant = tiledAtrous ? "tiled-16" : "fallback";
    this.pixelBudget = GiRenderer.learnedPixelBudget;
    this.layouts = layouts;
    this.precompiled = precompiled;
    this.format = format;
    this.tiledAtrous = tiledAtrous;
    this.variant = this.shaderVariant(false);
    this.antiAliasing = new DisplayAntiAliasing(device, format, (label, code) =>
      createReportedModule(device, label, code),
    );
    this.atrousWorkgroupSize = tiledAtrous
      ? TILED_ATROUS_WORKGROUP_SIZE
      : WORKGROUP_SIZE;
    this.uniformBuffer = device.createBuffer({
      label: "uniforms",
      size: UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.exposureBuffer = device.createBuffer({
      label: "exposure",
      size: EXPOSURE_STATE_BYTES,
      usage:
        GPUBufferUsage.STORAGE |
        GPUBufferUsage.COPY_SRC |
        GPUBufferUsage.COPY_DST,
    });
    this.exposureReadback = createExposureReadback(
      device,
      settings.exposure,
      (error) => {
        if (!this.destroyed && !this.deviceIsLost)
          this.report?.(`METER READBACK FAILED: ${String(error)}`);
      },
    );
    this.presentUniformBindGroup = createBindGroup(
      device,
      this.layouts.presentUniform,
      [{ buffer: this.uniformBuffer }, { buffer: this.exposureBuffer }],
    );
    this.atrousBuffers = Array.from({ length: ATROUS_ITERATIONS }, (_, i) => {
      const buffer = device.createBuffer({
        label: `atrous-step-${String(i)}`,
        size: 16,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(buffer, 0, new Int32Array([1 << i, 0, 0, 0]));
      return buffer;
    });

    void device.lost.then(() => {
      this.deviceIsLost = true;
    });

    if (device.features.has("timestamp-query")) {
      this.passProbe = {
        querySet: device.createQuerySet({
          type: "timestamp",
          count: MAX_TIMED_PASSES * 2,
        }),
        slots: Array.from({ length: PROBE_RING_SIZE }, (_, i) => ({
          resolve: device.createBuffer({
            label: `probe-resolve-${String(i)}`,
            size: MAX_TIMED_PASSES * 2 * 8,
            usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
          }),
          staging: device.createBuffer({
            label: `probe-staging-${String(i)}`,
            size: MAX_TIMED_PASSES * 2 * 8,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
          }),
          busy: false,
        })),
        next: 0,
        labels: [],
        capturing: false,
        samples: [],
      };
    }

    this.comparisonSession = createComparisonSession(
      async () => {
        if (!this.hasLiveWater()) return this.captureLinearImage();
        const count = Math.max(
          1,
          Math.min(this.accumFrames, this.settings.maxHistory),
        );
        return (await this.captureAfterCompletionFrames(count))?.image ?? null;
      },
      (durationMs) => this.captureAfterCompletionWindow(durationMs),
      (frames) => this.captureAfterCompletionFrames(frames),
      () => this.getComparisonContext(),
    );
    installDevHooks(() => this.captureLinearImage(), this.comparisonSession, {
      useScene: (scene) => {
        this.installScene(scene);
      },
      configure: (patch) => {
        this.configureForTest(patch);
      },
      accumFrames: () => this.accumFrames,
      captureComposited: () => this.captureLinearImage(true),
      setCamera: (camera) => {
        this.testCamera = camera;
      },
      flareStrength: async () =>
        this.targets === null
          ? null
          : readFlareStrength(this.device, this.targets.glare.flareState),
      sceneStats: () => ({
        shownScene: this.shownScene,
        loading: this.sceneLoad !== null || this.backdropOnly,
        failure: this.sceneLoadFailure?.message ?? null,
        width: this.targets?.width ?? 0,
        height: this.targets?.height ?? 0,
        storedTriangles: storedTriangleCount(this.scene),
        ...this.sceneLedger.stats(),
      }),
      bvhVisitCensus: () => this.measureBvhVisits(),
      meshProbe: (rays, pixels) => this.probeMesh(rays, pixels),
    });
    const startsOnMeshScene = isMeshScene(settings.scene);
    this.backdropOnly = startsOnMeshScene;
    this.shownScene = startsOnMeshScene ? MESH_SCENE_BACKDROP : settings.scene;
    this.scene = buildScene(this.shownScene);
    this.sceneFeatureFlags = sceneFlags(this.scene);
    const uploaded = this.uploadScene(this.scene);
    this.smallBuffer = uploaded.smallBuffer;
    this.clusterBuffer = uploaded.clusterBuffer;
    this.meshPositionBuffer = uploaded.meshPositionBuffer;
    this.meshShadingBuffer = uploaded.meshShadingBuffer;
    this.meshRasterInstances = uploaded.meshRasterInstances;
    this.meshRasterDraws = uploaded.meshRasterDraws;
    this.sceneBindGroup = uploaded.bindGroup;
    this.sceneBufferIds = uploaded.ledgerIds;
    if (startsOnMeshScene) void this.loadMeshScene(settings.scene);
  }

  static async create(
    canvas: HTMLCanvasElement,
    settings: RenderSettings,
    report?: (line: string) => void,
  ): Promise<GiRenderer> {
    const gpu: GPU | undefined = navigator.gpu;
    if (gpu === undefined) {
      throw new WebGpuUnsupportedError(
        "This browser does not expose the WebGPU API.",
      );
    }
    const adapter = await gpu.requestAdapter({
      powerPreference: "high-performance",
    });
    if (adapter === null) {
      throw new WebGpuUnsupportedError("No suitable GPU adapter was found.");
    }
    const {
      vendor,
      architecture,
      device: adapterDevice,
      description,
    } = adapter.info;
    report?.(
      `Adapter: ${JSON.stringify({ vendor, architecture, device: adapterDevice, description })}`,
    );
    const tiledAtrous = selectTiledAtrous(
      adapter.limits,
      window.location.search,
    );
    // Requested up front because a device cannot gain a feature later; the
    // per-pass writes stay off until a capture asks for them.
    const timestamps: GPUFeatureName = "timestamp-query";
    const device = await adapter.requestDevice({
      ...(tiledAtrous
        ? {
            requiredLimits: {
              maxComputeWorkgroupStorageSize: TILED_ATROUS_STORAGE_BYTES,
            },
          }
        : {}),
      ...(adapter.features.has(timestamps)
        ? { requiredFeatures: [timestamps] }
        : {}),
    });
    const bdptWorkgroupLimit = configureBdptWorkgroups(
      device,
      window.location.search,
      adapter.info,
    );
    report?.(`BDPT workgroup size limit: ${bdptWorkgroupLimit}`);
    // Errors outside an error scope are invisible on browsers that don't log
    // them, and a silent GPU error renders as a black canvas.
    device.addEventListener("uncapturederror", (event) => {
      report?.(`GPU ERROR: ${event.error.message}`);
      console.error(`[web-gi] uncaptured WebGPU error: ${event.error.message}`);
    });
    const context = canvas.getContext("webgpu");
    if (context === null) {
      throw new WebGpuUnsupportedError(
        "Could not acquire a WebGPU canvas context.",
      );
    }
    const format = gpu.getPreferredCanvasFormat();
    context.configure({ device, format, alphaMode: "opaque" });
    console.info(
      `[web-gi] a-trous: ${tiledAtrous ? "16x16 tiled (24 KiB workgroup storage)" : "8x8 texture fallback"}`,
    );
    const layouts = GiRenderer.createLayouts(device);
    const precompiled = await GiRenderer.compilePipelinesInParallel(
      device,
      layouts,
      tiledAtrous,
      settings,
    );
    return new GiRenderer(
      device,
      context,
      canvas,
      format,
      settings,
      tiledAtrous,
      layouts,
      precompiled,
      report,
      bdptDispatchPixelLimit(window.location.search, adapter.info),
    );
  }

  /**
   * Synchronous creation compiles one pipeline at a time; the async API runs in
   * parallel and its results are handed to the constructor.
   */
  private static async compilePipelinesInParallel(
    device: GPUDevice,
    layouts: Layouts,
    tiledAtrous: boolean,
    settings: RenderSettings,
  ): Promise<PrecompiledPipelines> {
    const compiling = new Map<string, Promise<GPUComputePipeline>>();
    const compute: ComputePipelineFactory<
      GPUBindGroupLayout,
      Promise<GPUComputePipeline>
    > = (label, body, passLayout) => {
      const pipeline = device.createComputePipelineAsync(
        sceneComputeDescriptor(
          device,
          layouts.scene,
          false,
          false,
          label,
          body,
          passLayout,
        ),
      );
      compiling.set(label, pipeline);
      return pipeline;
    };
    requestStartupPipelines(
      assembleRendererPipelines(layouts, tiledAtrous, compute, () => ({})),
      settings,
    );
    return collectPrecompiled(compiling, device.lost);
  }

  private static createLayouts(device: GPUDevice): Layouts {
    const compute = GPUShaderStage.COMPUTE;
    const fragment = GPUShaderStage.FRAGMENT;
    return {
      glare: createGlareLayouts(device),
      scene: createLayout(device, "scene", compute, SCENE_ENTRIES),
      sceneMesh: markTracedSceneLayout(
        createLayout(device, "scene-mesh", compute, SCENE_ENTRIES),
        true,
        false,
      ),
      sceneBvh: markTracedSceneLayout(
        createLayout(device, "scene-bvh", compute, SCENE_ENTRIES),
        false,
        true,
      ),
      sceneMeshBvh: markTracedSceneLayout(
        createLayout(device, "scene-mesh-bvh", compute, SCENE_ENTRIES),
        true,
        true,
      ),
      sceneMeshInstanced: markTracedSceneLayout(
        createLayout(device, "scene-mesh-instanced", compute, SCENE_ENTRIES),
        true,
        false,
        true,
      ),
      sceneMeshBvhInstanced: markTracedSceneLayout(
        createLayout(
          device,
          "scene-mesh-bvh-instanced",
          compute,
          SCENE_ENTRIES,
        ),
        true,
        true,
        true,
      ),
      gbuffer: createLayout(device, "gbuffer", compute, [
        storageTexture("r32float"),
        storageTexture("rgba16float"),
        storageTexture("rgba8unorm"),
        storageTexture("rgba32float"),
      ]),
      meshRaster: createLayout(
        device,
        "mesh-raster",
        GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
        SCENE_ENTRIES,
      ),
      gbufferRaster: createLayout(device, "gbuffer-raster", compute, [
        storageTexture("r32float"),
        storageTexture("rgba16float"),
        storageTexture("rgba8unorm"),
        storageTexture("rgba32float"),
        uintTexture,
      ]),
      resample: createLayout(device, "resample", compute, [
        rawTexture,
        floatTexture,
        floatTexture,
        rawTexture,
        floatTexture,
        readOnlyStorage,
        storageBinding,
      ]),
      spatial: createLayout(device, "spatial", compute, [
        rawTexture,
        floatTexture,
        floatTexture,
        readOnlyStorage,
        storageBinding,
      ]),
      shade: createLayout(device, "shade", compute, [
        rawTexture,
        floatTexture,
        readOnlyStorage,
        readOnlyStorage,
        storageTexture("rgba32float"),
      ]),
      pathTrace: createLayout(device, "path-trace", compute, [
        rawTexture,
        floatTexture,
        storageTexture("rgba32float"),
      ]),
      reference: createLayout(device, "reference", compute, [
        rawTexture,
        storageTexture("rgba32float"),
      ]),
      temporal: createLayout(device, "temporal", compute, [
        rawTexture,
        rawTexture,
        floatTexture,
        rawTexture,
        floatTexture,
        rawTexture,
        storageTexture("rgba32float"),
        rawTexture,
        rawTexture,
      ]),
      atrous: createLayout(device, "atrous", compute, [
        rawTexture,
        rawTexture,
        floatTexture,
        storageTexture("rgba32float"),
        uniformBinding,
      ]),
      lightingGbuffer: createLayout(device, "lighting-gbuffer", compute, [
        rawTexture,
        floatTexture,
        floatTexture,
        storageTexture("r32float"),
        storageTexture("rgba16float"),
        storageTexture("rgba8unorm"),
      ]),
      upsample: createLayout(device, "lighting-upsample", compute, [
        rawTexture,
        rawTexture,
        floatTexture,
        storageTexture("rgba32float"),
        storageBinding,
      ]),
      upsampleFallback: createLayout(device, "lighting-fallback", compute, [
        rawTexture,
        floatTexture,
        storageTexture("rgba32float"),
        readOnlyStorage,
      ]),
      taa: createTaaLayout(device),
      presentUniform: createLayout(device, "present-uniform", fragment, [
        uniformBinding,
        readOnlyStorage,
      ]),
      presentRestir: createLayout(device, "present-restir", fragment, [
        rawTexture,
        floatTexture,
        rawTexture,
        rawTexture,
      ]),
      presentReference: createLayout(device, "present-reference", fragment, [
        rawTexture,
      ]),
      capture: createLayout(device, "capture", compute, [
        rawTexture,
        rawTexture,
        rawTexture,
        storageTexture("rgba32float"),
      ]),
      meter: createLayout(device, "meter", compute, [
        rawTexture,
        rawTexture,
        rawTexture,
        storageBinding,
      ]),
    };
  }

  private shaderVariant(instanced: boolean): ShaderVariant {
    const existing = this.shaderVariants.get(instanced);
    if (existing !== undefined) return existing;
    const created: ShaderVariant = {
      pipelines: GiRenderer.createPipelines(
        this.device,
        this.layouts,
        this.format,
        this.tiledAtrous,
        instanced,
        instanced ? undefined : this.precompiled,
      ),
      glare: createGlarePipelines(
        this.device,
        this.layouts.scene,
        this.layouts.glare,
        (label, body) =>
          createTracedModule(this.device, label, body, false, instanced),
      ),
      bvh: null,
    };
    this.shaderVariants.set(instanced, created);
    return created;
  }

  private static createPipelines(
    device: GPUDevice,
    layouts: Layouts,
    format: GPUTextureFormat,
    tiledAtrous: boolean,
    instanced: boolean,
    precompiled: PrecompiledPipelines | undefined,
  ): Pipelines {
    const compute = createSceneCompute(
      device,
      layouts.scene,
      false,
      instanced,
      precompiled,
    );
    const presentModule = createReportedModule(
      device,
      "present",
      `${commonWgsl}\n${lensFlareWgsl}\n${toneCommonWgsl}\n${toneMapWgsl}\n${presentWgsl}`,
    );
    const present = (
      label: string,
      entryPoint: string,
      passLayout: GPUBindGroupLayout,
    ): GPURenderPipeline =>
      device.createRenderPipeline({
        label,
        layout: device.createPipelineLayout({
          bindGroupLayouts: [
            layouts.presentUniform,
            passLayout,
            layouts.glare.present,
          ],
        }),
        vertex: { module: presentModule, entryPoint: "vs" },
        fragment: {
          module: presentModule,
          entryPoint,
          targets: [{ format }],
        },
        primitive: { topology: "triangle-list" },
      });

    return assembleRendererPipelines(layouts, tiledAtrous, compute, present);
  }

  private sceneLayoutFor(scene: Scene): GPUBindGroupLayout {
    const bvh = usesSphereBvh(scene.diffuseSpheres.length);
    if (scene.mesh === undefined)
      return bvh ? this.layouts.sceneBvh : this.layouts.scene;
    if (isInstancedScene(scene)) {
      return bvh
        ? this.layouts.sceneMeshBvhInstanced
        : this.layouts.sceneMeshInstanced;
    }
    return bvh ? this.layouts.sceneMeshBvh : this.layouts.sceneMesh;
  }

  private traversalPipelines(): TraversalPipelines<GPUComputePipeline> {
    if (!usesSphereBvh(this.scene.diffuseSpheres.length)) {
      return this.variant.pipelines;
    }
    this.variant.bvh ??= assembleTraversalPipelines(
      this.layouts,
      createSceneCompute(
        this.device,
        this.layouts.scene,
        true,
        isInstancedScene(this.scene),
      ),
    );
    return this.variant.bvh;
  }

  private meshRasterResources(): {
    readonly pipeline: GPURenderPipeline;
    readonly group: GPUBindGroup;
  } | null {
    if (this.scene.mesh === undefined) return null;
    const device = this.device;
    const instanced = isInstancedScene(this.scene);
    const pipeline =
      this.meshRaster?.instanced === instanced
        ? this.meshRaster.pipeline
        : createMeshRasterPipeline(
            device,
            this.layouts.meshRaster,
            createTracedModule(
              device,
              "mesh-raster",
              meshRasterWgsl,
              false,
              instanced,
            ),
          );
    if (
      this.meshRaster?.groupFor !== this.clusterBuffer ||
      this.meshRaster.instanced !== instanced
    ) {
      this.meshRaster = {
        pipeline,
        instanced,
        groupFor: this.clusterBuffer,
        group: createBindGroup(device, this.layouts.meshRaster, [
          { buffer: this.uniformBuffer },
          { buffer: this.smallBuffer },
          { buffer: this.clusterBuffer },
          { buffer: this.meshPositionBuffer },
          { buffer: this.meshShadingBuffer },
        ]),
      };
    }
    return this.meshRaster;
  }

  private uploadScene(scene: Scene): {
    smallBuffer: GPUBuffer;
    clusterBuffer: GPUBuffer;
    meshPositionBuffer: GPUBuffer;
    meshShadingBuffer: GPUBuffer;
    meshRasterInstances: GPUBuffer;
    meshRasterDraws: readonly MeshRasterDraw[];
    bindGroup: GPUBindGroup;
    ledgerIds: readonly number[];
  } {
    const data = packSceneBuffers(scene);
    const upload = (label: string, contents: ArrayBuffer): GPUBuffer => {
      const buffer = this.device.createBuffer({
        label,
        size: contents.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      this.device.queue.writeBuffer(buffer, 0, contents);
      return buffer;
    };
    const smallBuffer = upload("scene-small", data.small);
    const clusterBuffer = upload("occluder-clusters", data.clusters);
    const meshPositionBuffer = upload("mesh-positions", data.positions);
    const meshShadingBuffer = upload("mesh-shading", data.shading);
    const meshRasterInstances = this.device.createBuffer({
      label: "mesh-raster-instances",
      size: data.rasterInstanceIds.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    this.device.queue.writeBuffer(
      meshRasterInstances,
      0,
      data.rasterInstanceIds,
    );
    const bindGroup = createBindGroup(this.device, this.sceneLayoutFor(scene), [
      { buffer: this.uniformBuffer },
      { buffer: smallBuffer },
      { buffer: clusterBuffer },
      { buffer: meshPositionBuffer },
      { buffer: meshShadingBuffer },
    ]);
    return {
      smallBuffer,
      clusterBuffer,
      meshPositionBuffer,
      meshShadingBuffer,
      meshRasterInstances,
      meshRasterDraws: data.rasterDraws,
      bindGroup,
      ledgerIds: [
        smallBuffer,
        clusterBuffer,
        meshPositionBuffer,
        meshShadingBuffer,
      ].map((buffer) => this.sceneLedger.allocate(buffer.size)),
    };
  }

  setSettings(next: RenderSettings): void {
    if (this.bdptFrameActive) {
      const requested = this.bdptDeferredSettings ?? this.settings;
      if (JSON.stringify(requested) !== JSON.stringify(next)) {
        const harmless = harmlessChange(
          this.settings,
          next,
          sunMatters(this.scene),
        );
        this.bdptDeferredSettings = next;
        if (requested.scene !== next.scene) {
          this.bdptDeferredSceneSelection = true;
          this.supersedeSceneLoad(next.scene);
        }
        if (!harmless) {
          this.bdptFrameInvalidated = true;
          this.comparisonGeneration++;
          this.abortComparison(
            "Render settings changed during the comparison.",
          );
        }
      }
      return;
    }
    const previous = this.settings;
    if (
      JSON.stringify(previous) !== JSON.stringify(next) &&
      !displayOnlyChange(previous, next)
    ) {
      this.presentationTransition = null;
      this.comparisonGeneration += 1;
      this.abortComparison("Render settings changed during the comparison.");
    }
    this.settings = next;
    if (taaHistoryInvalidated(previous, next)) this.taaPreviousRecorded = false;
    if (
      (previous.scene !== next.scene ||
        previous.maxBounces !== next.maxBounces) &&
      (this.bdpt || this.bdptPending)
    )
      this.releaseBdpt();
    if (previous.scene !== next.scene || this.bdptDeferredSceneSelection) {
      this.bdptDeferredSceneSelection = false;
      this.selectScene(next.scene);
    }
    this.rebuildShownScene(next);
    if (requiresAccumulationReset(previous, next, sunMatters(this.scene))) {
      this.resetAccumulation();
    }
  }

  private rebuildShownScene(next: RenderSettings): void {
    const variant = next.scene;
    if (!isMeshScene(variant)) return;
    const load = this.sceneLoad?.variant === variant ? this.sceneLoad : null;
    const action = sceneRebuildAction(
      {
        shown: variant === this.shownScene,
        shownKey: this.shownBuildKey,
        loading: load !== null,
        loadingKey: load?.key,
      },
      sceneBuildKey(variant, next),
    );
    if (action === "none") return;
    this.supersedeSceneLoad(variant);
    if (action === "reload") void this.loadMeshScene(variant);
  }

  private supersedeSceneLoad(variant: SelectableScene): void {
    this.sceneLoad?.controller.abort();
    this.sceneLoad = null;
    if (variant !== this.shownScene) this.sceneLoadFailure = null;
  }

  private selectScene(variant: SelectableScene): void {
    this.supersedeSceneLoad(variant);
    if (variant === this.shownScene) {
      this.backdropOnly = false;
      return;
    }
    if (isMeshScene(variant)) {
      void this.loadMeshScene(variant);
      return;
    }
    this.shownScene = variant;
    this.shownBuildKey = undefined;
    this.replaceScene(buildScene(variant));
  }

  private async loadMeshScene(variant: MeshSceneVariant): Promise<void> {
    const source = meshSceneSource(variant);
    if (source === undefined) {
      this.sceneLoadFailure = {
        scene: variant,
        message: `${SCENE_LABELS[variant]} is not published yet, so it cannot be loaded.`,
      };
      this.backdropOnly = false;
      return;
    }
    const controller = new AbortController();
    const buildSettings = this.settings;
    const activity = (
      detail: string,
      step?: RendererActivity["step"],
    ): RendererActivity => ({
      kind: "loading",
      detail,
      startedAt: this.sceneLoad?.activity.startedAt ?? performance.now(),
      step,
    });
    const load = {
      controller,
      variant,
      key: sceneBuildKey(variant, buildSettings),
      activity: activity(
        "manifest" in source
          ? describeMeshLoad(source.manifest)
          : `Building ${SCENE_LABELS[variant]}`,
      ),
    };
    this.sceneLoad = load;
    try {
      let scene: Scene;
      if ("build" in source) {
        scene = await source.build(controller.signal, buildSettings);
      } else {
        const { manifest } = source;
        const mesh = await loadMeshModel(manifest, {
          signal: controller.signal,
          onProgress: (progress) => {
            if (this.sceneLoad !== load) return;
            load.activity = activity(
              progress.stage === "fetching"
                ? `${describeMeshLoad(manifest)} (${String(Math.floor((100 * progress.loaded) / progress.total))}%)`
                : progress.stage === "verifying"
                  ? `Checking ${manifest.name}`
                  : `Preparing ${manifest.name}`,
            );
          },
        });
        scene = buildMeshScene(mesh, [], undefined, source.scale);
      }
      if (this.sceneLoad !== load || this.destroyed) return;
      const tooBig = meshSceneFitsDevice(scene, this.device.limits);
      if (tooBig !== null) throw new MeshLoadError(tooBig);
      this.requireMeshIsFirstPrototype(scene);
      this.sceneLoad = null;
      this.shownScene = variant;
      this.shownBuildKey = load.key;
      this.sceneLoadFailure = null;
      this.installScene(scene);
    } catch (error) {
      if (this.sceneLoad !== load || this.destroyed) return;
      this.sceneLoad = null;
      const message = error instanceof Error ? error.message : String(error);
      this.sceneLoadFailure = { scene: variant, message };
      this.backdropOnly = false;
      this.report?.(`SCENE LOAD FAILED: ${message}`);
    }
  }

  private requireMeshIsFirstPrototype({ world, mesh }: Scene): void {
    if (world !== undefined && world.prototypes[0] !== mesh) {
      throw new RangeError(
        "The scene's mesh is not its world's first prototype",
      );
    }
  }

  private replaceScene(scene: Scene): void {
    this.requireMeshIsFirstPrototype(scene);
    const tooBig = meshSceneFitsDevice(scene, this.device.limits);
    if (tooBig !== null) throw new MeshLoadError(tooBig);
    this.backdropOnly = false;
    const retired = [
      this.smallBuffer,
      this.clusterBuffer,
      this.meshPositionBuffer,
      this.meshShadingBuffer,
      this.meshRasterInstances,
    ];
    const retiredIds = this.sceneBufferIds;
    void this.device.queue.onSubmittedWorkDone().then(() => {
      for (const buffer of retired) buffer.destroy();
      for (const id of retiredIds) this.sceneLedger.release(id);
    });
    this.exposureReadback.resetToneCurve();
    // The meter would otherwise ease down from the white of the scene being left.
    this.device.queue.writeBuffer(
      this.exposureBuffer,
      EXPOSURE_PEAK_OFFSET,
      new Float32Array([0]),
    );
    this.scene = scene;
    this.variant = this.shaderVariant(isInstancedScene(scene));
    this.sceneFeatureFlags = sceneFlags(scene);
    const uploaded = this.uploadScene(this.scene);
    this.smallBuffer = uploaded.smallBuffer;
    this.clusterBuffer = uploaded.clusterBuffer;
    this.meshPositionBuffer = uploaded.meshPositionBuffer;
    this.meshShadingBuffer = uploaded.meshShadingBuffer;
    this.meshRasterInstances = uploaded.meshRasterInstances;
    this.meshRasterDraws = uploaded.meshRasterDraws;
    this.sceneBindGroup = uploaded.bindGroup;
    this.sceneBufferIds = uploaded.ledgerIds;
  }

  private installScene(scene: Scene): void {
    this.comparisonGeneration += 1;
    this.abortComparison("The scene changed during the comparison.");
    if (this.bdpt || this.bdptPending) this.releaseBdpt();
    this.replaceScene(scene);
    this.resetAccumulation();
  }

  private configureForTest(patch: Partial<RenderSettings>): void {
    this.setSettings({
      ...(this.bdptDeferredSettings ?? this.settings),
      ...patch,
    });
  }

  notifyCameraChanged(): void {
    if (this.bdptFrameActive) {
      this.bdptDeferredCameraReset = true;
    }
    this.presentationTransition = null;
    this.motionUntil = performance.now() + this.settings.motionRestoreDelayMs;
    this.comparisonGeneration += 1;
    this.abortComparison("The camera moved during the comparison.");
    if (this.usesBdpt()) {
      this.historyFrames = 0;
    } else if (
      this.settings.mode === "reference" ||
      this.scene.glassShapes.length > 0 ||
      (this.sceneFeatureFlags & FLAG_HAS_MIRROR) !== 0
    ) {
      this.resetAccumulation();
    }
  }

  resetAccumulation(): void {
    if (this.bdptFrameActive) {
      this.bdptFrameInvalidated = true;
      this.bdptDeferredReset = true;
      return;
    }
    this.bdpt?.resetHistory();
    this.presentationTransition = null;
    this.accumFrames = 0;
    this.historyFrames = 0;
  }

  get deviceLost(): Promise<DeviceLossInfo> {
    return this.device.lost.then((info) => {
      reportBdptCompileDeviceLoss(this.device, info, this.report);
      return info;
    });
  }

  /** Non-null once the targets cannot be allocated at any usable size. */
  get allocationError(): string | null {
    return this.allocationFailure;
  }

  get activity(): RendererActivity | null {
    if (this.destroyed || this.allocationFailure !== null) return null;
    if (this.sceneLoad !== null) return this.sceneLoad.activity;
    if (this.bdptPresentation !== null) return this.bdptRenderActivity;
    if (!this.usesBdpt()) return null;
    return this.bdptInitialization !== null
      ? this.bdptPreparationActivity
      : null;
  }

  get stats(): RendererStats {
    const lighting = resolveLightingSize(
      this.targets ?? { width: 0, height: 0 },
      activeLightingDivisor(this.settings),
    );
    return {
      width: this.targets?.width ?? 0,
      height: this.targets?.height ?? 0,
      lightingWidth: lighting.width,
      lightingHeight: lighting.height,
      buffers: this.targets?.resourceSizes ?? [],
      accumFrames: this.accumFrames,
      frameMs: this.lastFrameMs,
      atrousVariant: this.atrousVariant,
      shownScene: this.shownScene,
      presentedScene: this.presentedScene,
      meshTriangles: storedTriangleCount(this.scene),
      meshBuildMs: this.scene.mesh?.buildMs ?? null,
      sceneLoadFailure: this.sceneLoadFailure,
      meteredExposure: this.exposureReadback.latest,
    };
  }

  private async probeMesh(
    rays: readonly ProbeRay[],
    pixels: readonly (readonly [number, number])[],
  ): Promise<MeshProbe> {
    const targets = this.targets;
    const raster = this.meshRasterResources();
    if (targets === null || raster === null) {
      throw new Error("Render a mesh scene frame before probing.");
    }
    return runMeshProbe(this.device, {
      sceneLayout: this.sceneLayoutFor(this.scene),
      sceneBindGroup: this.sceneBindGroup,
      rasterPipeline: raster.pipeline,
      rasterGroup: raster.group,
      rasterDraws: this.meshRasterDraws,
      rasterInstances: this.meshRasterInstances,
      size: targets,
      withSphereBvh: usesSphereBvh(this.scene.diffuseSpheres.length),
      instanced: isInstancedScene(this.scene),
      rays,
      pixels,
    });
  }

  private async measureBvhVisits(): Promise<BvhVisitCensus> {
    const targets = this.targets;
    if (targets === null) throw new Error("Render a frame before counting.");
    return runBvhVisitCensus(
      this.device,
      this.sceneLayoutFor(this.scene),
      this.sceneBindGroup,
      targets,
      usesSphereBvh(this.scene.diffuseSpheres.length),
      isInstancedScene(this.scene),
    );
  }

  async saveComparisonReference(): Promise<boolean> {
    return this.withComparisonReadiness(() =>
      this.comparisonSession.saveReference(),
    );
  }

  async saveComparisonReferenceAfterFrames(frames: number): Promise<boolean> {
    return this.withComparisonReadiness(() =>
      this.comparisonSession.saveReferenceAfterFrames(frames),
    );
  }

  async compareReferenceAfter(
    label: string,
    durationMs: number,
  ): Promise<LinearComparisonReport | null> {
    return this.withComparisonReadiness(() =>
      this.comparisonSession.compareReferenceAfter(label, durationMs),
    );
  }

  private async withComparisonReadiness<T>(
    operation: () => Promise<T>,
  ): Promise<T> {
    if (this.comparisonReadinessController !== null)
      throw new Error("A comparison operation is already running.");
    const controller = new AbortController();
    this.comparisonReadinessController = controller;
    try {
      const pending = this.pendingPresentation;
      if (pending !== null) {
        await this.waitForComparisonOperation(
          pending,
          controller.signal,
          performance.now() + REFERENCE_CAPTURE_TIMEOUT_MS,
          "The GPU could not finish the pending frame.",
        );
        if (!this.destroyed && this.targets !== null) this.ensureTargets();
      }
      controller.signal.throwIfAborted();
      return operation();
    } finally {
      this.comparisonReadinessController = null;
    }
  }

  releaseComparisonResources(): void {
    this.comparisonSession.clearReference();
    this.releaseCapture();
  }

  cancelComparison(message = "The comparison was cancelled."): void {
    this.comparisonGeneration += 1;
    this.comparisonReadinessController?.abort(new Error(message));
    this.abortComparison(message);
  }

  private usesBdpt(): boolean {
    return (
      this.settings.mode === "restir" && this.settings.restirMethod === "bdpt"
    );
  }

  private usesTiledBdpt(): boolean {
    return this.usesBdpt() && this.bdptDispatchPixels > 0;
  }

  private releaseBdpt(): void {
    this.bdptGeneration++;
    this.bdpt?.destroy();
    this.bdpt = null;
    this.bdptPending = false;
  }

  private prepareBdpt(targets: Targets): boolean {
    if (!this.usesBdpt()) {
      if (this.bdpt || this.bdptPending) this.releaseBdpt();
      return true;
    }
    const maxVertices = bdptVertexLimitForScene(
      this.settings.maxBounces,
      this.scene,
    );
    // Without glass or a mirror, replay needs at most maxBounces + 1 diffuse vertices and two endpoints.
    const reuseMaxVertices =
      this.scene.glassShapes.length === 0 &&
      (this.sceneFeatureFlags & FLAG_HAS_MIRROR) === 0
        ? Math.min(maxVertices, this.settings.maxBounces + 3)
        : maxVertices;
    if (
      this.bdpt?.width === targets.width &&
      this.bdpt.height === targets.height &&
      this.bdpt.maxVertices === maxVertices
    )
      return true;
    if (this.bdptInitialization !== null) return false;
    this.releaseBdpt();
    this.report?.(`BDPT INITIALIZING ${targets.width}x${targets.height}`);
    this.report?.(`BDPT pixel cap: ${this.bdptPixelLimit}`);
    this.report?.(`BDPT dispatch pixel cap: ${this.bdptDispatchPixels}`);
    this.report?.(`BDPT vertex capacity: ${maxVertices}`);
    const generation = this.bdptGeneration;
    this.bdptPreparationActivity = {
      kind: "preparing",
      detail: "Preparing rendering resources",
      startedAt: performance.now(),
    };
    // Dense analytic scenes without emissive surfaces get all BDPT radiance from sky and sun.
    const createRuntime =
      usesSphereBvh(this.scene.diffuseSpheres.length) &&
      this.scene.mesh === undefined &&
      this.scene.lights.length === 0 &&
      this.scene.quads.every(
        ({ material: { emission } }) =>
          Math.max(emission.x, emission.y, emission.z) <= 0,
      )
        ? createBdptSkyRuntime
        : createBdptRuntime;
    const promise = createRuntime(
      this.device,
      this.sceneLayoutFor(this.scene),
      targets.width,
      targets.height,
      targets.illuminationView,
      (line, compiling) => {
        this.report?.(line);
        if (
          compiling !== undefined &&
          !this.destroyed &&
          this.bdptPreparationActivity
        ) {
          this.bdptPreparationActivity = {
            ...this.bdptPreparationActivity,
            ...bdptPreparationStage(compiling.pipeline),
          };
        }
      },
      this.bdptDispatchPixels || undefined,
      maxVertices,
      reuseMaxVertices,
    )
      .then((runtime) => {
        if (this.destroyed || generation !== this.bdptGeneration) {
          runtime.destroy();
          return;
        }
        this.report?.(`BDPT READY ${targets.width}x${targets.height}`);
        this.bdpt = runtime;
        this.bdptPending = false;
        this.accumFrames = 0;
        this.historyFrames = 0;
      })
      .catch((error: unknown) => {
        if (!this.destroyed && generation === this.bdptGeneration) {
          this.bdptPending = false;
          this.allocationFailure = `ReSTIR BDPT could not initialize: ${String(error)}`;
        }
      })
      .finally(() => {
        this.bdptInitialization = null;
      });
    this.bdptInitialization = promise;
    this.bdptPending = true;
    return false;
  }

  private async prepareComparisonRenderer(signal: AbortSignal): Promise<void> {
    signal.throwIfAborted();
    await this.pendingPresentation;
    signal.throwIfAborted();
    const targets = this.ensureTargets();
    while (!this.destroyed && this.allocationFailure === null) {
      signal.throwIfAborted();
      if (this.prepareBdpt(targets)) return;
      await this.bdptInitialization;
    }
    throw new Error(this.allocationFailure ?? "Renderer was destroyed.");
  }

  private resolveSize(): { width: number; height: number } {
    const rect = this.canvas.getBoundingClientRect();
    return resolveRenderSize({
      cssWidth: rect.width,
      cssHeight: rect.height,
      resolutionScale: this.settings.resolutionScale,
      devicePixelRatio: window.devicePixelRatio,
      maxDimension: Math.min(
        this.device.limits.maxTextureDimension2D,
        this.device.limits.maxComputeWorkgroupsPerDimension * WORKGROUP_SIZE,
      ),
      maxPixels:
        this.settings.restirMethod === "bdpt"
          ? Math.min(
              this.pixelBudget,
              this.bdptPixelLimit,
              Math.floor((MAX_RENDER_PIXELS * 364) / (364 + 1032)),
              Math.floor(this.device.limits.maxStorageBufferBindingSize / 192),
              Math.floor(this.device.limits.maxBufferSize / 192),
            )
          : Math.min(
              this.pixelBudget,
              reservoirPixelLimit(
                this.device.limits,
                MAX_RESERVOIR_BYTES,
                allocatedLightingDivisor(activeLightingDivisor(this.settings)),
              ),
            ),
    });
  }

  private createTargets(
    width: number,
    height: number,
    reduced: boolean,
  ): Targets {
    const device = this.device;
    const reservoirGrid = resolveLightingSize(
      { width, height },
      reduced ? FINEST_REDUCED_DIVISOR : 1,
    );
    const reservoirCells = reservoirGrid.width * reservoirGrid.height;
    const texture = (
      label: string,
      format: GPUTextureFormat,
      count: number,
    ): GPUTexture[] =>
      Array.from({ length: count }, (_, i) =>
        device.createTexture({
          label: `${label}-${String(i)}`,
          size: { width, height },
          format,
          usage:
            GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
        }),
      );

    // View-space depth, not a world position: the fourth channel only ever
    // carried a hit flag, and this is the most-read target in the pipeline.
    const depth = texture("depth", "r32float", 2);
    const normal = texture("normal", "rgba16float", 2);
    const albedo = texture("albedo", "rgba8unorm", 1);
    const meshTriangle = device.createTexture({
      label: "mesh-triangle",
      size: { width, height },
      format: "rg32uint",
      usage:
        GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    const meshDepth = device.createTexture({
      label: "mesh-depth",
      size: { width, height },
      format: "depth32float",
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    // f32 because a half float has only a few steps at twilight and moonlit radiance.
    const emission = texture("emission", "rgba32float", 1);
    // f32 because the accumulator is a running mean: at a long history length
    // the per-frame increment falls under half precision's resolution and the
    // average stalls below the converged value. rgba32float is unfilterable, so
    // every layout entry that samples this texture binds it as `rawTexture`.
    const history = texture("history", "rgba32float", 2);
    const atrous = texture("atrous", "rgba32float", 1);
    const reference = texture("reference", "rgba32float", 2);

    const storage = (label: string, stride: number): GPUBuffer =>
      device.createBuffer({
        label,
        size: reservoirCells * stride,
        usage: GPUBufferUsage.STORAGE,
      });
    const diScratch = storage("di-scratch", DI_RESERVOIR_BYTES);
    const diFinal = [
      storage("di-final-0", DI_RESERVOIR_BYTES),
      storage("di-final-1", DI_RESERVOIR_BYTES),
    ];
    const giScratch = storage("gi-scratch", GI_RESERVOIR_BYTES);
    const giFinal = [
      storage("gi-final-0", GI_RESERVOIR_BYTES),
      storage("gi-final-1", GI_RESERVOIR_BYTES),
    ];

    const view = (t: GPUTexture): GPUTextureView => t.createView();
    const parities = [0, 1];
    // Denoised modes leave `reference[1]` idle. It takes the raw illumination, then the
    // middle a-trous step, then the upsample; none of these is read after the next starts.
    const sharedRadiance = at(reference, 1);
    const atrousPair = [at(atrous, 0), sharedRadiance];
    const render = { depth, normal, albedo: at(albedo, 0) };
    const reducedLighting = reduced
      ? createReducedLightingTargets(
          device,
          this.layouts,
          { width, height },
          render,
          at(atrousPair, 0),
          sharedRadiance,
        )
      : null;

    const taa = createTaaTargets(
      device,
      this.layouts.taa,
      { width, height },
      { depth, normal, emission: at(emission, 0) },
      {
        full: view(at(atrousPair, 0)),
        reduced: reducedLighting?.upsampled ?? null,
      },
    );
    const sourceViews = (color: GPUTextureView) => ({
      color,
      albedo: view(at(albedo, 0)),
      emission: view(at(emission, 0)),
    });
    const glare = createGlareTargets(
      device,
      this.layouts.glare,
      width,
      height,
      [
        sourceViews(view(at(atrousPair, 0))),
        ...parities.map((p) => sourceViews(view(at(reference, p)))),
        ...(reducedLighting === null
          ? []
          : [sourceViews(reducedLighting.upsampled)]),
        ...taa.colors.map(sourceViews),
      ],
    );

    const lightingGroups = (surfaces: LightingSurfaces): LightingGroups => {
      const depthAt = (p: number) => view(at(surfaces.depth, p));
      const normalAt = (p: number) => view(at(surfaces.normal, p));
      const albedoView = view(surfaces.albedo);
      const resample = (
        final: readonly GPUBuffer[],
        scratch: GPUBuffer,
      ): GPUBindGroup[] =>
        parities.map((p) =>
          createBindGroup(device, this.layouts.resample, [
            depthAt(p),
            normalAt(p),
            albedoView,
            depthAt(1 - p),
            normalAt(1 - p),
            { buffer: at(final, 1 - p) },
            { buffer: scratch },
          ]),
        );
      const spatial = (
        scratch: GPUBuffer,
        final: readonly GPUBuffer[],
      ): GPUBindGroup[] =>
        parities.map((p) =>
          createBindGroup(device, this.layouts.spatial, [
            depthAt(p),
            normalAt(p),
            albedoView,
            { buffer: scratch },
            { buffer: at(final, p) },
          ]),
        );
      return {
        di: resample(diFinal, diScratch),
        diSpatial: spatial(diScratch, diFinal),
        gi: resample(giFinal, giScratch),
        giSpatial: spatial(giScratch, giFinal),
        shade: parities.map((p) =>
          createBindGroup(device, this.layouts.shade, [
            depthAt(p),
            normalAt(p),
            { buffer: at(diFinal, p) },
            { buffer: at(giFinal, p) },
            view(sharedRadiance),
          ]),
        ),
        pathTrace: parities.map((p) =>
          createBindGroup(device, this.layouts.pathTrace, [
            depthAt(p),
            normalAt(p),
            view(sharedRadiance),
          ]),
        ),
        temporal: parities.map((p) =>
          createBindGroup(device, this.layouts.temporal, [
            view(sharedRadiance),
            depthAt(p),
            normalAt(p),
            depthAt(1 - p),
            normalAt(1 - p),
            view(at(history, 1 - p)),
            view(at(history, p)),
            view(at(atrousPair, 0)),
            view(at(emission, 0)),
          ]),
        ),
        // Iteration 0 filters the accumulated history; the chain then ping-pongs
        // and lands back on atrousPair[0].
        atrous: parities.map((p) => {
          const chain: readonly (readonly [GPUTexture, GPUTexture])[] = [
            [at(history, p), at(atrousPair, 0)],
            [at(atrousPair, 0), at(atrousPair, 1)],
            [at(atrousPair, 1), at(atrousPair, 0)],
          ];
          return chain.map(([source, destination], iteration) =>
            createBindGroup(device, this.layouts.atrous, [
              view(source),
              depthAt(p),
              normalAt(p),
              view(destination),
              { buffer: at(this.atrousBuffers, iteration) },
            ]),
          );
        }),
      };
    };

    // Denoised modes leave `reference[0]` idle, so a transition needs no
    // additional image allocation. Switching modes cancels the transition.
    const resolveGroups = (
      color: GPUTextureView,
      glareSource: number,
      previousColor = color,
    ): ResolveGroups => ({
      snapshot: createBindGroup(device, this.layouts.capture, [
        previousColor,
        view(at(albedo, 0)),
        view(at(emission, 0)),
        view(at(reference, 0)),
      ]),
      meter: createBindGroup(device, this.layouts.meter, [
        color,
        view(at(albedo, 0)),
        view(at(emission, 0)),
        { buffer: this.exposureBuffer },
      ]),
      present: createBindGroup(device, this.layouts.presentRestir, [
        color,
        view(at(albedo, 0)),
        view(at(emission, 0)),
        view(at(reference, 0)),
      ]),
      illumination: color,
      glareSource,
    });

    const allTextures = [
      ...depth,
      ...normal,
      ...albedo,
      meshTriangle,
      meshDepth,
      ...emission,
      ...history,
      ...atrous,
      ...reference,
      ...(reducedLighting?.textures ?? []),
      ...taa.textures,
      ...glare.textures,
    ];
    const allBuffers = [
      diScratch,
      ...diFinal,
      giScratch,
      ...giFinal,
      ...taa.buffers,
      ...glare.buffers,
      ...(reducedLighting === null ? [] : [reducedLighting.fallbackList]),
    ];

    return {
      glare,
      width,
      height,
      reducedLighting,
      reservoirStride: reservoirGrid.width,
      lighting: {
        full: lightingGroups(render),
        reduced:
          reducedLighting === null
            ? null
            : lightingGroups(reducedLighting.surfaces),
      },
      resolve: {
        full: resolveGroups(view(at(atrousPair, 0)), 0),
        reduced:
          reducedLighting === null
            ? null
            : resolveGroups(reducedLighting.upsampled, 3),
        taa: parities.map((p) =>
          resolveGroups(
            at(taa.colors, p),
            (reducedLighting === null ? 3 : 4) + p,
            at(taa.colors, 1 - p),
          ),
        ),
      },
      taa,
      textures: allTextures,
      buffers: allBuffers,
      resourceSizes: summarizeBuffers(allTextures, allBuffers),
      gbuffer: parities.map((p) =>
        createBindGroup(device, this.layouts.gbuffer, [
          view(at(depth, p)),
          view(at(normal, p)),
          view(at(albedo, 0)),
          view(at(emission, 0)),
        ]),
      ),
      gbufferRaster: parities.map((p) =>
        createBindGroup(device, this.layouts.gbufferRaster, [
          view(at(depth, p)),
          view(at(normal, p)),
          view(at(albedo, 0)),
          view(at(emission, 0)),
          view(meshTriangle),
        ]),
      ),
      meshRasterViews: { triangle: view(meshTriangle), depth: view(meshDepth) },
      reference: parities.map((p) =>
        createBindGroup(device, this.layouts.reference, [
          view(at(reference, 1 - p)),
          view(at(reference, p)),
        ]),
      ),
      presentReference: parities.map((p) =>
        createBindGroup(device, this.layouts.presentReference, [
          view(at(reference, p)),
        ]),
      ),
      meterReference: parities.map((p) =>
        createBindGroup(device, this.layouts.meter, [
          view(at(reference, p)),
          view(at(albedo, 0)),
          view(at(emission, 0)),
          { buffer: this.exposureBuffer },
        ]),
      ),
      illuminationView: view(sharedRadiance),
      albedoView: view(at(albedo, 0)),
      emissionView: view(at(emission, 0)),
      referenceViews: parities.map((p) => view(at(reference, p))),
    };
  }

  private releaseTargets(): void {
    if (this.bdptFrameActive && !this.destroyed) {
      this.bdptFrameInvalidated = true;
      this.bdptDeferredTargetRelease = true;
      return;
    }
    this.releaseBdpt();
    const current = this.targets;
    if (current === null) return;
    this.releaseCapture();
    this.targets = null;
    this.presentationTransition = null;
    this.targetCapacity = null;
    for (const t of current.textures) t.destroy();
    for (const b of current.buffers) b.destroy();
  }

  /** BDPT is exempt: its runtime is sized to the render, so a size switch rebuilds it. */
  private reducesDuringMotion(): boolean {
    return (
      this.settings.smoothMotion &&
      this.settings.mode !== "reference" &&
      !this.usesBdpt() &&
      !this.measuringPerformance
    );
  }

  private ensureTargets(): Targets {
    const capacity = this.resolveSize();
    const reduced = activeLightingDivisor(this.settings) > 1;
    const current = this.targets;
    const size = resolveInteractionSize(
      capacity,
      this.reducesDuringMotion() && performance.now() < this.motionUntil
        ? this.settings.motionResolutionScale
        : 1,
    );
    if (
      current !== null &&
      this.targetCapacity?.width === capacity.width &&
      this.targetCapacity.height === capacity.height &&
      (current.reducedLighting !== null) === reduced
    ) {
      if (
        this.comparisonInProgress ||
        (current.width === size.width && current.height === size.height)
      ) {
        return current;
      }
      const resized = { ...current, ...size };
      this.presentationTransition =
        this.reducesDuringMotion() &&
        this.historyFrames > 0 &&
        (size.width > current.width || size.height > current.height)
          ? {
              size: { width: current.width, height: current.height },
              updatedAt: performance.now(),
              blend: 1,
              pending: true,
            }
          : null;
      this.targets = resized;
      this.canvas.width = size.width;
      this.canvas.height = size.height;
      this.comparisonGeneration += 1;
      return resized;
    }
    this.releaseTargets();
    this.canvas.width = size.width;
    this.canvas.height = size.height;
    this.device.pushErrorScope("out-of-memory");
    this.device.pushErrorScope("validation");
    const targets = {
      ...this.createTargets(capacity.width, capacity.height, reduced),
      ...size,
    };
    this.targets = targets;
    this.targetCapacity = capacity;
    this.comparisonGeneration += 1;
    this.resetAccumulation();
    void this.watchAllocation(capacity.width * capacity.height);
    return targets;
  }

  /**
   * A failed allocation is reported asynchronously and yields objects that are
   * merely invalid, so every compute pass silently no-ops and the canvas stays
   * black. Halving the budget and rebuilding is the only way back.
   */
  private async watchAllocation(pixels: number): Promise<void> {
    // Both scopes are popped before the first await: awaiting between them lets
    // a concurrent rebuild's push land in the middle and hand this call the
    // other generation's error. LIFO — validation was pushed last.
    const validation = this.device.popErrorScope();
    const outOfMemory = this.device.popErrorScope();
    let error: GPUError | null;
    try {
      error = (await validation) ?? (await outOfMemory);
    } catch (reason) {
      // Device loss is expected here and already reported through `deviceLost`;
      // anything else would otherwise disable the back-off with no trace.
      if (!this.destroyed && !this.deviceIsLost) {
        console.error(`[web-gi] error scope failed: ${String(reason)}`);
      }
      return;
    }
    if (error === null || this.destroyed) return;

    // Clamped, not compared: halving from just above the floor would otherwise
    // skip the floor itself and give up on a budget that may well have worked.
    const next = Math.max(MIN_PIXEL_BUDGET, Math.floor(pixels / 2));
    if (next >= pixels) {
      this.releaseTargets();
      this.allocationFailure = `The GPU could not allocate the render targets: ${error.message}`;
      return;
    }
    console.warn(
      `[web-gi] render targets failed at ${String(pixels)} px, retrying at ${String(next)} px: ${error.message}`,
    );
    GiRenderer.learnedPixelBudget = Math.min(
      GiRenderer.learnedPixelBudget,
      next,
    );
    this.pixelBudget = next;
    this.releaseTargets();
  }

  private advancePresentationTransition(now: number): void {
    const transition = this.presentationTransition;
    if (transition !== null) {
      if (!transition.pending) {
        const step = (now - transition.updatedAt) / 120;
        transition.blend = Math.max(0, transition.blend - step);
      }
      transition.updatedAt = now;
    }
    if (transition?.blend === 0) this.presentationTransition = null;
  }

  private syncAutoExposure(encoder: GPUCommandEncoder): void {
    if (!this.settings.autoExposure) {
      this.exposureArmed = false;
      this.exposureReadback.reset(this.settings.exposure);
      return;
    }
    if (!this.exposureArmed) {
      this.device.queue.writeBuffer(
        this.exposureBuffer,
        0,
        new Float32Array([this.settings.exposure, 0, 0, 0]),
      );
      this.exposureArmed = true;
      this.exposureReadback.reset(this.settings.exposure);
    }
    this.copyExposureToUniforms(encoder);
  }

  private copyExposureToUniforms(encoder: GPUCommandEncoder): void {
    encoder.copyBufferToBuffer(
      this.exposureBuffer,
      0,
      this.uniformBuffer,
      EXPOSURE_UNIFORM_OFFSET,
      4,
    );
  }

  private hasLiveWater(): boolean {
    const { mode, giEnabled } = this.settings;
    return (
      (this.sceneFeatureFlags & FLAG_HAS_WATER) !== 0 &&
      (mode === "path-traced" || (mode === "restir" && giEnabled))
    );
  }

  private writeUniforms(
    basis: CameraBasis,
    targets: Targets,
    composited: boolean,
    started: number,
  ): void {
    const view = new DataView(this.uniformData);
    writeCamera(view, 0, basis);
    writeCamera(view, 64, this.previousBasis ?? basis);
    view.setUint32(128, targets.width, true);
    view.setUint32(132, targets.height, true);
    view.setUint32(136, this.frame, true);
    view.setUint32(140, this.accumFrames, true);
    view.setUint32(144, this.scene.quads.length, true);
    view.setUint32(148, this.scene.lights.length, true);
    view.setUint32(152, this.settings.diCandidates, true);
    view.setUint32(156, this.settings.spatialSamples, true);
    view.setUint32(160, this.settings.maxBounces, true);
    view.setUint32(164, this.settings.maxHistory, true);
    view.setUint32(
      168,
      packFlags(this.settings) |
        this.sceneFeatureFlags |
        (composited ? FLAG_COMPOSITED : 0),
      true,
    );
    view.setFloat32(172, this.settings.spatialRadius, true);
    view.setFloat32(EXPOSURE_UNIFORM_OFFSET, this.settings.exposure, true);
    view.setUint32(180, this.scene.clusters.length, true);
    view.setUint32(184, this.scene.occluderClusterCount, true);
    view.setUint32(188, shapeCount(this.scene), true);
    view.setFloat32(192, this.settings.atrousTangentSigma, true);
    view.setUint32(196, this.historyFrames, true);
    view.setUint32(200, this.previousResolution?.width ?? targets.width, true);
    view.setUint32(
      204,
      this.previousResolution?.height ?? targets.height,
      true,
    );
    const transition = this.presentationTransition;
    const blend = transition?.blend ?? 0;
    view.setFloat32(208, transition?.size.width ?? 1, true);
    view.setFloat32(212, transition?.size.height ?? 1, true);
    view.setFloat32(216, blend, true);
    writeSkyAndBodies(view, this.scene, this.settings);
    writeToneCurve(
      view,
      TONE_CURVE_OFFSET,
      this.settings.autoExposure
        ? this.exposureReadback.nextToneCurve(
            1 - Math.exp(-this.lastFrameMs / 1000 / AUTO_EXPOSURE_TAU_BRIGHTEN),
          )
        : null,
    );
    view.setUint32(RESERVOIR_STRIDE_OFFSET, targets.reservoirStride, true);
    const waterPhase =
      this.hasLiveWater() && !this.comparisonInProgress
        ? (started % WATER_CYCLE_MS) / WATER_CYCLE_MS
        : -1;
    view.setFloat32(WATER_PHASE_OFFSET, waterPhase, true);
    this.device.queue.writeBuffer(this.uniformBuffer, 0, this.uniformData);
  }

  get installedScene(): SelectableScene {
    return this.shownScene;
  }

  get presentedScene(): SelectableScene | null {
    return this.lastPresentedScene;
  }

  renderFrame(requested: OrbitCamera): boolean {
    const camera = this.testCamera ?? requested;
    if (this.lastCamera !== null && !camerasEqual(this.lastCamera, camera)) {
      this.notifyCameraChanged();
    }
    this.lastCamera = camera;
    const completed = this.bdptCompletedFrame;
    this.bdptCompletedFrame = false;
    if (this.bdptFrameActive) {
      const size = this.resolveSize();
      if (
        size.width !== this.targetCapacity?.width ||
        size.height !== this.targetCapacity.height
      ) {
        this.bdptFrameInvalidated = true;
        this.comparisonGeneration++;
        this.abortComparison(
          "Render resolution changed during the comparison.",
        );
      }
    }
    if (this.comparisonInProgress || this.pendingPresentation !== null)
      return completed;
    if (this.backdropOnly) return completed;
    const previousFrame = this.frame;
    this.renderFrameNow(camera);
    return completed || this.frame !== previousFrame;
  }

  private get pendingPresentation(): Promise<unknown> | null {
    const { heldPresentation, bdptPresentation } = this;
    // Untiled BDPT has both for its first frame.
    if (heldPresentation && bdptPresentation)
      return Promise.all([heldPresentation, bdptPresentation]);
    return heldPresentation ?? bdptPresentation;
  }

  /** Presenting now would show the manual curve under automatic brightness. */
  private lacksMeteredCurve(output: "present" | "headless"): boolean {
    return (
      output === "present" &&
      this.settings.autoExposure &&
      !this.exposureReadback.hasCurve
    );
  }

  private renderFrameNow(
    camera: OrbitCamera,
    output: "present" | "headless" = "present",
  ): void {
    if (
      this.destroyed ||
      this.allocationFailure !== null ||
      this.bdptFrameActive
    )
      return;
    // A mapping in flight would leave this frame's samples uncopied, so it
    // could never be shown.
    if (this.lacksMeteredCurve(output) && this.exposureReadback.mapping) return;
    // Between submissions, so it is the vsync- or GPU-bound frame time rather
    // than the negligible command-encoding cost.
    const started = performance.now();
    if (output === "present") {
      this.lastFrameMs = this.lastFrameAt > 0 ? started - this.lastFrameAt : 0;
    }
    this.lastFrameAt = started;
    const targets = this.ensureTargets();
    if (!this.prepareBdpt(targets)) return;
    const renderedScene = this.shownScene;
    const scene = this.scene;
    const basis = cameraBasis(camera, targets.width / targets.height);
    const taaActive =
      output === "present" && activeAntiAliasing(this.settings) === "taa";
    const taaFrameMode: TaaMode = taaActive
      ? taaMode({
          previousRecorded: this.taaPreviousRecorded,
          sameSize:
            this.previousResolution?.width === targets.width &&
            this.previousResolution.height === targets.height,
          historyFrames: this.historyFrames,
          cameraStill:
            this.previousBasis !== null &&
            cameraBasesEqual(basis, this.previousBasis),
        })
      : TAA_FRESH;
    if (taaActive && !this.taaPreviousRecorded) {
      this.presentationTransition = null;
    }
    this.advancePresentationTransition(performance.now());
    this.writeUniforms(basis, targets, taaActive, started);

    const traversal = this.traversalPipelines();
    const parity = this.parity;
    let encoder = this.device.createCommandEncoder();
    this.syncAutoExposure(encoder);
    const held = this.lacksMeteredCurve(output);
    // A held frame is drawn later, with flags its uniforms took from these.
    const settings = this.settings;
    const tiled = this.usesTiledBdpt();
    const commands: BdptFrameSubmission[] = [];
    const probe = this.passProbe;
    const tiledTiming =
      tiled && probe?.capturing === true && this.bdpt !== null
        ? createBdptFrameTiming(this.device, this.bdpt.submissionCount + 1)
        : undefined;
    const timing = probe !== null && probe.capturing && !tiled;
    if (timing && probe !== null) probe.labels.length = 0;

    const timestampWrites = (
      label: string,
    ): { timestampWrites: GPUComputePassTimestampWrites } | undefined => {
      if (tiledTiming)
        return { timestampWrites: tiledTiming.timestamps(label) };
      if (
        !timing ||
        probe === null ||
        probe.labels.length >= MAX_TIMED_PASSES
      ) {
        return undefined;
      }
      const slot = probe.labels.length;
      probe.labels.push(label);
      return {
        timestampWrites: {
          querySet: probe.querySet,
          beginningOfPassWriteIndex: slot * 2,
          endOfPassWriteIndex: slot * 2 + 1,
        },
      };
    };

    const meshRaster =
      this.settings.mode === "reference" ? null : this.meshRasterResources();
    if (meshRaster !== null && this.scene.mesh !== undefined) {
      recordMeshRaster(
        encoder,
        meshRaster.pipeline,
        meshRaster.group,
        targets.meshRasterViews,
        targets,
        this.meshRasterDraws,
        this.meshRasterInstances,
        timestampWrites("meshRaster"),
      );
    }
    const sharedPass =
      timing || this.usesBdpt() ? null : encoder.beginComputePass();
    const dispatch = (
      pipeline: GPUComputePipeline,
      passBindGroup: GPUBindGroup,
      label: string,
      workgroupSize = WORKGROUP_SIZE,
      size: RenderSize = targets,
    ): void => {
      const pass =
        sharedPass ?? encoder.beginComputePass(timestampWrites(label));
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, this.sceneBindGroup);
      pass.setBindGroup(1, passBindGroup);
      pass.dispatchWorkgroups(
        Math.ceil(size.width / workgroupSize),
        Math.ceil(size.height / workgroupSize),
      );
      if (sharedPass === null) pass.end();
    };

    const reference = this.settings.mode === "reference";
    const divisor = activeLightingDivisor(this.settings);
    const reduced = divisor > 1;
    const lighting = reduced
      ? requireReduced(targets.lighting.reduced)
      : targets.lighting.full;
    const resolve = taaActive
      ? at(targets.resolve.taa, parity)
      : reduced
        ? requireReduced(targets.resolve.reduced)
        : targets.resolve.full;
    const lightingSize = resolveLightingSize(targets, divisor);
    const light = (
      pipeline: GPUComputePipeline,
      passBindGroup: GPUBindGroup,
      label: string,
      workgroupSize = WORKGROUP_SIZE,
    ): void => {
      dispatch(pipeline, passBindGroup, label, workgroupSize, lightingSize);
    };
    if (reference) {
      dispatch(
        traversal.getReferencePipeline(),
        at(targets.reference, parity),
        "reference",
      );
    } else {
      const transition = this.presentationTransition;
      if (transition?.pending === true) {
        dispatch(
          this.variant.pipelines.snapshot,
          resolve.snapshot,
          "snapshot",
          WORKGROUP_SIZE,
          transition.size,
        );
        transition.pending = false;
      }
      if (meshRaster === null) {
        dispatch(traversal.gbuffer, at(targets.gbuffer, parity), "gbuffer");
      } else {
        dispatch(
          traversal.getGbufferRasterPipeline(),
          at(targets.gbufferRaster, parity),
          "gbuffer",
        );
      }
      if (reduced) {
        light(
          this.variant.pipelines.getLightingGbufferPipeline(),
          at(requireReduced(targets.reducedLighting).gbuffer, parity),
          "lightingGbuffer",
        );
      }
      if (this.settings.mode === "path-traced") {
        light(
          traversal.getPathTracePipeline(),
          at(lighting.pathTrace, parity),
          "pathTrace",
        );
      } else if (this.usesBdpt()) {
        const runtime = this.bdpt;
        if (runtime === null) return;
        encoder = runtime.record(
          encoder,
          this.sceneBindGroup,
          (label) => timestampWrites(label)?.timestampWrites,
          tiled
            ? (stageEncoder, label, region) => {
                tiledTiming?.checkpoint(stageEncoder);
                const buffer = stageEncoder.finish();
                commands.push({
                  label,
                  ...(region ? { region } : {}),
                  finish: () => buffer,
                });
                return this.device.createCommandEncoder();
              }
            : undefined,
        );
      } else {
        light(this.variant.pipelines.di, at(lighting.di, parity), "di");
        light(
          this.variant.pipelines.getDiSpatialPipeline(
            this.settings.spatialSamples,
          ),
          at(lighting.diSpatial, parity),
          "diSpatial",
        );
        light(traversal.gi, at(lighting.gi, parity), "gi");
        light(
          traversal.getGiSpatialPipeline(this.settings.spatialSamples),
          at(lighting.giSpatial, parity),
          "giSpatial",
        );
        light(traversal.shade, at(lighting.shade, parity), "shade");
      }
      light(
        this.variant.pipelines.temporal,
        at(lighting.temporal, parity),
        "temporal",
      );
      const chain = at(lighting.atrous, parity);
      for (let i = 0; i < ATROUS_ITERATIONS; i++) {
        light(
          this.variant.pipelines.atrous,
          at(chain, i),
          `atrous${String(i)}`,
          this.atrousWorkgroupSize,
        );
      }
      if (reduced) {
        const pass =
          sharedPass ?? encoder.beginComputePass(timestampWrites("upsample"));
        pass.setBindGroup(0, this.sceneBindGroup);
        recordUpsample(
          this.device,
          pass,
          {
            upsample: traversal.getUpsamplePipeline(),
            fallback: traversal.getUpsampleFallbackPipeline(),
          },
          requireReduced(targets.reducedLighting),
          parity,
          {
            width: Math.ceil(targets.width / WORKGROUP_SIZE),
            height: Math.ceil(targets.height / WORKGROUP_SIZE),
          },
        );
        if (sharedPass === null) pass.end();
      }
    }
    sharedPass?.end();

    const recordDisplay = (
      encoder: GPUCommandEncoder,
      stamps: typeof timestampWrites,
    ) => {
      if (settings.glare || settings.lensFlare) {
        const pass = encoder.beginComputePass(stamps("glare"));
        pass.setBindGroup(0, this.sceneBindGroup);
        const glarePlanned = glarePlan(targets.height, basis.tanHalfFov);
        writeGlarePlan(this.device, targets.glare, glarePlanned);
        recordGlare(
          pass,
          this.variant.glare,
          targets.glare,
          settings,
          reference ? 1 + parity : resolve.glareSource,
          targets,
          glarePlanned,
        );
        pass.end();
      }
      const canvasView = this.context.getCurrentTexture().createView();
      const filter = activeAntiAliasing(settings);
      const filtered =
        filter === "off" || filter === "taa"
          ? null
          : this.antiAliasing.prepare(filter, this.targetCapacity ?? targets);
      // Timed too: without it the per-pass total is not the frame's GPU time.
      const presentTimestamps = stamps("present");
      const renderPass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: filtered?.color ?? canvasView,
            loadOp: "clear",
            storeOp: "store",
            clearValue: { r: 0, g: 0, b: 0, a: 1 },
          },
        ],
        ...(presentTimestamps === undefined
          ? {}
          : { timestampWrites: presentTimestamps.timestampWrites }),
      });
      if (filtered !== null) {
        renderPass.setViewport(0, 0, targets.width, targets.height, 0, 1);
      }
      renderPass.setPipeline(
        reference
          ? this.variant.pipelines.presentReference
          : this.variant.pipelines.presentRestir,
      );
      renderPass.setBindGroup(0, this.presentUniformBindGroup);
      renderPass.setBindGroup(2, targets.glare.present);
      renderPass.setBindGroup(
        1,
        reference ? at(targets.presentReference, parity) : resolve.present,
      );
      renderPass.draw(3);
      renderPass.end();
      if (filtered !== null) {
        this.antiAliasing.record(
          encoder,
          filtered,
          targets,
          canvasView,
          (label) => stamps(label)?.timestampWrites,
        );
      }
    };
    const recordPresentation = () => {
      if (output === "present") {
        if (taaActive) {
          writeTaaMode(this.device, targets.taa, taaFrameMode);
          recordTaa(
            encoder,
            traversal.getTaaPipeline(),
            this.sceneBindGroup,
            at(
              reduced ? requireReduced(targets.taa.reduced) : targets.taa.full,
              parity,
            ),
            targets,
            timestampWrites("taa"),
          );
        }
        if (this.settings.autoExposure) {
          this.device.queue.writeBuffer(
            this.exposureBuffer,
            EXPOSURE_DT_OFFSET,
            new Float32Array([this.lastFrameMs / 1000]),
          );
          const pass = encoder.beginComputePass(timestampWrites("meter"));
          pass.setPipeline(this.variant.pipelines.meter);
          pass.setBindGroup(0, this.sceneBindGroup);
          pass.setBindGroup(
            1,
            reference ? at(targets.meterReference, parity) : resolve.meter,
          );
          pass.dispatchWorkgroups(1);
          pass.end();
          this.copyExposureToUniforms(encoder);
          this.exposureReadback.record(encoder, this.exposureBuffer);
        }
        if (!held) recordDisplay(encoder, timestampWrites);
      }
    };
    if (!tiled) recordPresentation();

    const commitFrame = (): Promise<void> | null => {
      this.previousBasis = basis;
      this.taaPreviousRecorded = taaActive;
      this.previousResolution = {
        width: targets.width,
        height: targets.height,
      };
      this.parity = 1 - parity;
      this.frame += 1;
      this.accumFrames += 1;
      this.historyFrames += 1;
      const metered = this.exposureReadback.flush();
      if (!held) return null;
      return presentWhenMetered(
        {
          device: this.device,
          context: this.context,
          uniformBuffer: this.uniformBuffer,
          uniformData: this.uniformData,
        },
        {
          metered,
          isCurrent: () =>
            !this.destroyed &&
            !this.deviceIsLost &&
            this.allocationFailure === null &&
            this.scene === scene &&
            this.targets === targets &&
            this.settings.autoExposure,
          takeCurve: () => this.exposureReadback.nextToneCurve(1),
          // Its timestamps would land after the frame's were resolved.
          display: (late) => recordDisplay(late, () => undefined),
          onPresented: () => {
            this.lastPresentedScene = renderedScene;
          },
          onFailure: (error) => {
            this.report?.(`FIRST FRAME PRESENTATION FAILED: ${String(error)}`);
          },
        },
      );
    };
    if (tiled && this.bdpt !== null) {
      commands.push({
        label: output === "present" && !held ? "denoise-present" : "denoise",
        ...(output === "present" &&
          !held && {
            onSubmitted: () => {
              this.lastPresentedScene = renderedScene;
            },
          }),
        finish: () => {
          recordPresentation();
          tiledTiming?.checkpoint(encoder);
          return encoder.finish();
        },
      });
      this.submitTiledFrame(
        commands,
        commitFrame,
        output === "present",
        started,
        tiledTiming,
      );
      return;
    }

    const slot =
      timing && probe !== null && probe.labels.length > 0
        ? probe.slots[probe.next]
        : undefined;
    // A full ring means the GPU is further behind than the ring is deep; skip
    // this frame's timings rather than stall waiting for a slot.
    const sampling = slot !== undefined && !slot.busy;
    const labels = sampling && probe !== null ? [...probe.labels] : [];
    if (sampling && slot !== undefined && probe !== null) {
      const count = labels.length * 2;
      slot.busy = true;
      probe.next = (probe.next + 1) % probe.slots.length;
      encoder.resolveQuerySet(probe.querySet, 0, count, slot.resolve, 0);
      encoder.copyBufferToBuffer(slot.resolve, 0, slot.staging, 0, count * 8);
    }

    this.device.queue.submit([encoder.finish()]);
    if (output === "present" && !held) this.lastPresentedScene = renderedScene;
    if (output === "present" && this.usesBdpt()) {
      const sequence = ++this.bdptSubmittedFrames;
      const submittedAt = performance.now();
      this.bdptRenderActivity = {
        kind: "rendering",
        detail:
          sequence === 1
            ? "Rendering the first frame"
            : "Rendering the next frame",
        startedAt: submittedAt,
      };
      this.report?.(
        `BDPT SUBMIT ${sequence} ${targets.width}x${targets.height}`,
      );
      this.bdptPresentation = this.device.queue
        .onSubmittedWorkDone()
        .then(
          () => {
            if (!this.destroyed)
              this.report?.(
                `BDPT COMPLETE ${sequence} (${Math.round(performance.now() - submittedAt)} ms)`,
              );
          },
          (error: unknown) => {
            if (!this.destroyed)
              this.report?.(
                `BDPT COMPLETION FAILED ${sequence}: ${String(error)}`,
              );
          },
        )
        .finally(() => {
          this.bdptPresentation = null;
        });
    }

    if (sampling && slot !== undefined && probe !== null) {
      void slot.staging
        .mapAsync(GPUMapMode.READ)
        .then(() => {
          const times = new BigUint64Array(
            slot.staging.getMappedRange().slice(0),
          );
          slot.staging.unmap();
          const passMs: Record<string, number> = {};
          let begin: bigint | null = null;
          let end: bigint | null = null;
          labels.forEach((label, i) => {
            const from = times[i * 2];
            const to = times[i * 2 + 1];
            if (from === undefined || to === undefined) return;
            passMs[label] = (passMs[label] ?? 0) + Number(to - from) / 1e6;
            if (begin === null || from < begin) begin = from;
            if (end === null || to > end) end = to;
          });
          // Spans the frame's first pass to its last, so it is an elapsed
          // duration rather than a sum of per-pass medians.
          if (begin !== null && end !== null) {
            probe.samples.push({
              frameMs: Number(end - begin) / 1e6,
              passMs,
            });
          }
        })
        .catch(() => {
          // Device lost or buffer destroyed mid-flight; drop the sample.
        })
        .finally(() => {
          slot.busy = false;
        });
    }

    const shown = commitFrame();
    if (shown !== null)
      this.heldPresentation = shown.finally(() => {
        this.heldPresentation = null;
      });
  }

  private abortComparison(message: string): void {
    if (this.comparisonInProgress && this.bdptFrameActive) {
      this.bdptFrameInvalidated = true;
      this.bdptDeferredReset = true;
    }
    this.comparisonAbortController?.abort(new Error(message));
  }

  private submitTiledFrame(
    commands: readonly BdptFrameSubmission[],
    commit: () => Promise<void> | null,
    present: boolean,
    startedAt: number,
    timing?: BdptFrameTiming,
  ): void {
    this.bdptFrameActive = true;
    this.bdptFrameInvalidated = false;
    const sequence = ++this.bdptSubmittedFrames;
    let completed = false;
    let stageStartedAt = startedAt;
    this.bdptRenderActivity = {
      kind: "rendering",
      detail: bdptPreparationStage(at(commands, 0).label).detail.replace(
        "Preparing",
        "Rendering",
      ),
      startedAt,
      step: { current: 1, total: commands.length },
    };
    this.bdptPresentation = submitBdptFrame(
      this.device.queue,
      commands,
      () =>
        !this.destroyed &&
        !this.deviceIsLost &&
        !this.bdptFrameInvalidated &&
        this.allocationFailure === null,
      (index, done) => {
        const command = at(commands, index);
        this.bdptRenderActivity = {
          kind: "rendering",
          detail: command.label.startsWith("denoise")
            ? "Finishing the frame"
            : bdptPreparationStage(command.label).detail.replace(
                "Preparing",
                "Rendering",
              ),
          startedAt,
          step: { current: index + 1, total: commands.length },
        };
        if (!done) {
          if (commands[index - 1]?.label !== command.label)
            stageStartedAt = performance.now();
          this.report?.(
            `BDPT SUBMIT ${sequence} ${command.label} / chunk ${index + 1}/${commands.length}`,
          );
        }
        if (done && commands[index + 1]?.label !== command.label)
          this.report?.(
            `BDPT COMPLETE ${sequence} ${command.label} (${Math.round(performance.now() - stageStartedAt)} ms)`,
          );
      },
      bdptSubmissionBatch(window.location.search),
    )
      .then(async (finished) => {
        if (finished && timing) {
          try {
            const sample = await timing.read();
            if (
              sample &&
              !this.bdptFrameInvalidated &&
              this.passProbe?.capturing === true
            )
              this.passProbe.samples.push(sample);
          } catch {
            // A failed readback drops telemetry without failing a rendered frame.
          }
        }
        completed =
          finished &&
          !this.destroyed &&
          !this.deviceIsLost &&
          !this.bdptFrameInvalidated;
        finished = completed;
        if (finished) {
          const shown = commit();
          if (shown !== null) await shown;
          if (present) {
            this.lastFrameMs = performance.now() - startedAt;
            this.bdptCompletedFrame = true;
          }
        }
      })
      .catch((error: unknown) => {
        if (!this.destroyed && !this.deviceIsLost) {
          this.allocationFailure = `ReSTIR BDPT frame failed: ${String(error)}`;
          this.report?.(this.allocationFailure);
        }
      })
      .finally(() => {
        timing?.destroy();
        this.bdptFrameActive = false;
        if (!this.destroyed) {
          if (!completed || this.bdptDeferredReset) this.resetAccumulation();
          if (this.bdptDeferredCameraReset) this.historyFrames = 0;
          if (this.bdptDeferredSettings !== null) {
            const settings = this.bdptDeferredSettings;
            this.bdptDeferredSettings = null;
            this.setSettings(settings);
          }
          if (this.bdptDeferredTargetRelease) this.releaseTargets();
        }
        this.bdptDeferredReset = false;
        this.bdptDeferredCameraReset = false;
        this.bdptDeferredTargetRelease = false;
        this.bdptPresentation = null;
      });
  }

  private beginComparison(): AbortController {
    if (this.comparisonInProgress) {
      throw new Error("A comparison is already running.");
    }
    const controller = new AbortController();
    this.comparisonInProgress = true;
    this.comparisonAbortController = controller;
    if (this.hasLiveWater()) this.taaPreviousRecorded = false;
    return controller;
  }

  private endComparison(controller: AbortController): void {
    if (this.comparisonAbortController === controller) {
      if (this.bdptFrameActive) {
        this.bdptFrameInvalidated = true;
        this.bdptDeferredReset = true;
      }
      this.comparisonAbortController = null;
      this.comparisonInProgress = false;
      if (this.hasLiveWater()) {
        this.resetAccumulation();
        this.taaPreviousRecorded = false;
      }
    }
  }

  private waitForComparisonOperation<T>(
    operation: Promise<T>,
    signal: AbortSignal,
    deadline: number,
    failureMessage: string,
  ): Promise<T> {
    const remainingMs = deadline - performance.now();
    if (remainingMs <= 0) {
      return Promise.reject(new Error("The comparison timed out."));
    }
    if (signal.aborted) {
      return Promise.reject(
        signal.reason instanceof Error
          ? signal.reason
          : new Error("The comparison was cancelled."),
      );
    }

    return new Promise<T>((resolve, reject) => {
      let settled = false;
      const cleanup = (): boolean => {
        if (settled) return false;
        settled = true;
        window.clearTimeout(timeoutId);
        signal.removeEventListener("abort", onAbort);
        return true;
      };
      const fail = (error: unknown): void => {
        if (!cleanup()) return;
        reject(error instanceof Error ? error : new Error(failureMessage));
      };
      const onAbort = (): void => {
        fail(
          signal.reason instanceof Error
            ? signal.reason
            : new Error("The comparison was cancelled."),
        );
      };
      const timeoutId = window.setTimeout(() => {
        fail(new Error("The comparison timed out."));
      }, remainingMs);
      signal.addEventListener("abort", onAbort, { once: true });
      void operation.then(
        (value) => {
          if (!cleanup()) return;
          resolve(value);
        },
        (error: unknown) => fail(error),
      );
    });
  }

  private async waitForSubmittedWork(
    signal: AbortSignal,
    deadline: number,
  ): Promise<void> {
    const pending = this.pendingPresentation;
    if (pending !== null)
      await this.waitForComparisonOperation(
        pending,
        signal,
        deadline,
        "BDPT completion failed during the comparison.",
      );
    if (this.allocationFailure !== null)
      throw new Error(this.allocationFailure);
    return this.waitForComparisonOperation(
      this.device.queue.onSubmittedWorkDone(),
      signal,
      deadline,
      "GPU completion failed during the comparison.",
    );
  }

  private async captureAfterCompletionWindow(
    durationMs: number,
  ): Promise<CompletionWindowCapture | null> {
    const camera = this.lastCamera;
    if (
      camera === null ||
      this.destroyed ||
      this.deviceIsLost ||
      !Number.isFinite(durationMs) ||
      durationMs <= 0
    ) {
      return null;
    }
    const controller = this.beginComparison();
    const deadline =
      performance.now() + durationMs + COMPLETION_WINDOW_TIMEOUT_PADDING_MS;
    try {
      const preparation = this.prepareComparisonRenderer(controller.signal);
      const generation = this.comparisonGeneration;
      await this.waitForComparisonOperation(
        preparation,
        controller.signal,
        deadline,
        "Renderer preparation failed during the comparison.",
      );
      if (generation !== this.comparisonGeneration)
        throw new Error("Render configuration changed during the comparison.");
      await this.waitForSubmittedWork(controller.signal, deadline);
      this.resetAccumulation();
      const started = performance.now();
      do {
        this.renderFrameNow(camera);
        await this.waitForSubmittedWork(controller.signal, deadline);
        if (this.comparisonGeneration !== generation) {
          throw new Error(
            "Render configuration changed during the comparison.",
          );
        }
      } while (performance.now() - started < durationMs);
      const actualDurationMs = performance.now() - started;
      const frames = this.accumFrames;
      const image = await this.waitForComparisonOperation(
        this.captureLinearImage(),
        controller.signal,
        deadline,
        "Linear readback failed during the comparison.",
      );
      if (this.comparisonGeneration !== generation) {
        throw new Error("Render configuration changed during the comparison.");
      }
      return image === null ? null : { image, actualDurationMs, frames };
    } finally {
      this.endComparison(controller);
    }
  }

  /** Builds an exact-size oracle without display-refresh pacing. */
  private async captureAfterCompletionFrames(
    requestedFrames: number,
  ): Promise<CompletionWindowCapture | null> {
    const camera = this.lastCamera;
    if (
      camera === null ||
      this.destroyed ||
      this.deviceIsLost ||
      !Number.isInteger(requestedFrames) ||
      requestedFrames <= 0
    ) {
      return null;
    }
    const controller = this.beginComparison();
    const deadline = performance.now() + REFERENCE_CAPTURE_TIMEOUT_MS;
    try {
      const preparation = this.prepareComparisonRenderer(controller.signal);
      const generation = this.comparisonGeneration;
      await this.waitForComparisonOperation(
        preparation,
        controller.signal,
        deadline,
        "Renderer preparation failed during the comparison.",
      );
      if (generation !== this.comparisonGeneration)
        throw new Error("Render configuration changed during the comparison.");
      await this.waitForSubmittedWork(controller.signal, deadline);
      this.resetAccumulation();
      const started = performance.now();
      const validate = () => {
        if (this.comparisonGeneration !== generation)
          throw new Error(
            "Render configuration changed during the comparison.",
          );
      };
      let completed: boolean;
      if (this.usesTiledBdpt()) {
        completed = true;
        while (this.accumFrames < requestedFrames) {
          const before = this.accumFrames;
          this.renderFrameNow(camera, "headless");
          await this.waitForSubmittedWork(controller.signal, deadline);
          validate();
          if (this.accumFrames === before) {
            completed = false;
            break;
          }
        }
      } else
        completed = await runCompletionBatches(
          requestedFrames,
          REFERENCE_COMPLETION_BATCH_SIZE,
          {
            getFrameCount: () => this.accumFrames,
            renderFrame: () => this.renderFrameNow(camera, "headless"),
            waitForSubmittedWork: () =>
              this.waitForSubmittedWork(controller.signal, deadline),
            validateAfterWait: () => {
              if (this.comparisonGeneration !== generation) {
                throw new Error(
                  "Render configuration changed during the comparison.",
                );
              }
            },
          },
        );
      if (!completed) return null;
      const actualDurationMs = performance.now() - started;
      const image = await this.waitForComparisonOperation(
        this.captureLinearImage(),
        controller.signal,
        deadline,
        "Linear readback failed during the comparison.",
      );
      if (this.comparisonGeneration !== generation) {
        throw new Error("Render configuration changed during the comparison.");
      }
      return image === null
        ? null
        : { image, actualDurationMs, frames: this.accumFrames };
    } finally {
      this.endComparison(controller);
    }
  }

  private getComparisonContext(): ComparisonContext | null {
    const targets = this.targets;
    const camera = this.lastCamera;
    if (targets === null || camera === null) return null;
    const basis = cameraBasis(camera, targets.width / targets.height);
    const referenceDetails = {
      atrousVariant: this.atrousVariant,
      scene: this.shownScene,
      maxBounces: this.settings.maxBounces,
      width: targets.width,
      height: targets.height,
      camera: basis,
    };
    const referenceKey = JSON.stringify(referenceDetails);
    return {
      mode: this.settings.mode,
      referenceKey,
      runKey: JSON.stringify({
        referenceKey,
        settings: this.settings,
        generation: this.comparisonGeneration,
      }),
      accumFrames: this.accumFrames,
      details: { ...referenceDetails, settings: { ...this.settings } },
    };
  }

  get supportsGpuTiming(): boolean {
    return this.passProbe !== null;
  }

  setGpuTimingEnabled(enabled: boolean): void {
    if (enabled) this.presentationTransition = null;
    this.measuringPerformance = enabled;
    const probe = this.passProbe;
    if (probe === null) return;
    probe.capturing = enabled;
    if (!enabled) probe.samples.length = 0;
  }

  /** Drains the frames sampled since the last call. */
  takeGpuSamples(): GpuFrameSample[] {
    const probe = this.passProbe;
    if (probe === null) return [];
    return probe.samples.splice(0, probe.samples.length);
  }

  /**
   * The linear radiance behind the current frame, before tone mapping — what
   * `compareLinear` needs to check the render against the reference path
   * tracer. Resources are built on first use and released with the targets, so
   * a session that never measures pays nothing for this.
   *
   * Returns null when there is nothing to read yet. The caller drives
   * convergence: switch mode, wait, then capture.
   */
  async captureLinearImage(composited = false): Promise<LinearImage | null> {
    if (this.captureInProgress) {
      throw new Error("A linear capture is already running.");
    }
    this.captureInProgress = true;
    try {
      return await this.captureLinearImageNow(composited);
    } finally {
      this.captureInProgress = false;
    }
  }

  private async captureLinearImageNow(
    composited: boolean,
  ): Promise<LinearImage | null> {
    await this.pendingPresentation;
    const targets = this.targets;
    if (
      this.destroyed ||
      targets === null ||
      this.deviceIsLost ||
      this.accumFrames === 0 ||
      (composited && !this.taaPreviousRecorded)
    ) {
      return null;
    }

    const capture = this.ensureCapture(targets);
    const pipelines = this.ensureCapturePipelines();
    const encoder = this.device.createCommandEncoder({ label: "capture" });
    const reference = this.settings.mode === "reference";
    const pass = encoder.beginComputePass();
    pass.setPipeline(
      composited
        ? pipelines.composited
        : reference
          ? pipelines.reference
          : pipelines.denoised,
    );
    pass.setBindGroup(0, this.sceneBindGroup);
    pass.setBindGroup(
      1,
      composited
        ? at(capture.composited, 1 - this.parity)
        : reference
          ? at(capture.reference, 1 - this.parity)
          : activeLightingDivisor(this.settings) > 1
            ? requireReduced(capture.denoised.reduced)
            : capture.denoised.full,
    );
    pass.dispatchWorkgroups(
      Math.ceil(targets.width / WORKGROUP_SIZE),
      Math.ceil(targets.height / WORKGROUP_SIZE),
    );
    pass.end();
    encoder.copyTextureToBuffer(
      { texture: capture.texture },
      { buffer: capture.staging, bytesPerRow: capture.bytesPerRow },
      { width: targets.width, height: targets.height },
    );
    this.device.queue.submit([encoder.finish()]);

    try {
      await capture.staging.mapAsync(GPUMapMode.READ);
    } catch (error) {
      if (
        this.capture !== capture &&
        error instanceof DOMException &&
        error.name === "AbortError"
      )
        return null;
      throw error;
    }
    if (this.capture !== capture) return null;
    // The copy pads each row to the 256-byte pitch, so the rows are gathered
    // rather than taken as one run.
    const padded = new Float32Array(capture.staging.getMappedRange());
    const stride = capture.bytesPerRow / 4;
    const data = new Float32Array(targets.width * targets.height * 4);
    for (let row = 0; row < targets.height; row++) {
      data.set(
        padded.subarray(row * stride, row * stride + targets.width * 4),
        row * targets.width * 4,
      );
    }
    capture.staging.unmap();
    return { width: targets.width, height: targets.height, data };
  }

  /**
   * Built on demand so normal rendering never compiles the measurement-only
   * capture shader.
   */
  private ensureCapturePipelines(): CapturePipelines {
    const bvh = usesSphereBvh(this.scene.diffuseSpheres.length);
    const instanced = isInstancedScene(this.scene);
    const key = `${String(bvh)}-${String(instanced)}`;
    const existing = this.capturePipelines.get(key);
    if (existing !== undefined) return existing;
    const module = this.device.createShaderModule({
      label: "capture",
      code: `${commonWgsl}\n${composeScene(true, bvh, false, false, instanced)}\n${captureWgsl}`,
    });
    reportShaderDiagnostics(module, "capture");
    const build = (entryPoint: string): GPUComputePipeline =>
      this.device.createComputePipeline({
        label: `capture-${entryPoint}`,
        layout: this.device.createPipelineLayout({
          bindGroupLayouts: [this.layouts.scene, this.layouts.capture],
        }),
        compute: { module, entryPoint },
      });
    const created = {
      denoised: build("denoised"),
      reference: build("reference"),
      composited: build("composited"),
    };
    this.capturePipelines.set(key, created);
    return created;
  }

  private ensureCapture(targets: Targets): CaptureResources {
    const existing = this.capture;
    if (
      existing !== null &&
      existing.width === targets.width &&
      existing.height === targets.height
    ) {
      return existing;
    }
    this.releaseCapture();

    const bytesPerRow =
      Math.ceil((targets.width * 16) / COPY_ALIGNMENT) * COPY_ALIGNMENT;
    const texture = this.device.createTexture({
      label: "capture-linear",
      size: { width: targets.width, height: targets.height },
      format: "rgba32float",
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC,
    });
    const staging = this.device.createBuffer({
      label: "capture-staging",
      size: bytesPerRow * targets.height,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    const view = texture.createView();
    // The reference entry point reads only binding 0; the albedo and emission
    // slots remain bound solely to satisfy the shared layout.
    const created: CaptureResources = {
      width: targets.width,
      height: targets.height,
      bytesPerRow,
      texture,
      staging,
      denoised: {
        full: createBindGroup(this.device, this.layouts.capture, [
          targets.resolve.full.illumination,
          targets.albedoView,
          targets.emissionView,
          view,
        ]),
        reduced:
          targets.resolve.reduced === null
            ? null
            : createBindGroup(this.device, this.layouts.capture, [
                targets.resolve.reduced.illumination,
                targets.albedoView,
                targets.emissionView,
                view,
              ]),
      },
      reference: targets.referenceViews.map((referenceColour) =>
        createBindGroup(this.device, this.layouts.capture, [
          referenceColour,
          targets.albedoView,
          targets.emissionView,
          view,
        ]),
      ),
      composited: targets.taa.colors.map((color) =>
        createBindGroup(this.device, this.layouts.capture, [
          color,
          targets.albedoView,
          targets.emissionView,
          view,
        ]),
      ),
    };
    this.capture = created;
    return created;
  }

  private releaseCapture(): void {
    const current = this.capture;
    if (current === null) return;
    this.capture = null;
    current.texture.destroy();
    current.staging.destroy();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.cancelComparison("The renderer stopped during the comparison.");
    this.destroyed = true;
    this.sceneLoad?.controller.abort();
    this.releaseTargets();
    this.smallBuffer.destroy();
    this.clusterBuffer.destroy();
    this.meshPositionBuffer.destroy();
    this.meshShadingBuffer.destroy();
    this.meshRasterInstances.destroy();
    this.uniformBuffer.destroy();
    this.exposureBuffer.destroy();
    this.exposureReadback.destroy();
    this.antiAliasing.destroy();
    for (const buffer of this.atrousBuffers) buffer.destroy();
    if (this.passProbe !== null) {
      this.passProbe.querySet.destroy();
      for (const slot of this.passProbe.slots) {
        slot.resolve.destroy();
        slot.staging.destroy();
      }
    }
    this.device.destroy();
  }
}
