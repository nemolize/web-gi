// Display-only passes: nothing here reaches the capture or the reference accumulation.

import extractWgsl from "@/gi/shaders/glare-extract.wgsl?raw";
import flareWgsl from "@/gi/shaders/glare-flare.wgsl?raw";
import pyramidWgsl from "@/gi/shaders/glare-pyramid.wgsl?raw";

/** Narrowest of the Gaussians, an octave apart, whose shares of scattered light fit the eye's
 * CIE disability glare over 0.2 to 10 degrees (ADR 0025). */
export const GLARE_FIRST_SIGMA_DEG = 0.1;
export const GLARE_WEIGHTS = [
  0.11107, 0.05989, 0.03349, 0.01964, 0.01437, 0.00808, 0.01567,
] as const;
const MAX_BASE_LEVEL = 4;
/** Pyramid levels allocated; level `l` is the render size over `2^l`. */
const LEVELS = MAX_BASE_LEVEL + GLARE_WEIGHTS.length - 1;
const HALO_FORMAT: GPUTextureFormat = "rgba16float";
export const FLARE_STATE_BYTES = 32;
const WORKGROUP = 8;
const LEVEL_BYTES = 16;

/**
 * The level that takes the narrowest Gaussian, and its sigma in that level's texels. Level `base + i`
 * then takes Gaussian `i` with the same sigma in texels.
 */
export const glarePlan = (renderHeight: number, tanHalfFov: number) => {
  const pixels =
    (renderHeight / (2 * tanHalfFov)) *
    Math.tan((GLARE_FIRST_SIGMA_DEG * Math.PI) / 180);
  const base = Math.min(
    Math.max(Math.floor(Math.log2(pixels)), 1),
    MAX_BASE_LEVEL,
  );
  return { base, sigma: pixels / 2 ** base };
};

export type GlareLayouts = {
  readonly extract: GPUBindGroupLayout;
  readonly pyramid: GPUBindGroupLayout;
  readonly flare: GPUBindGroupLayout;
  readonly present: GPUBindGroupLayout;
};

const sampled = (
  binding: number,
  visibility: number,
): GPUBindGroupLayoutEntry => ({
  binding,
  visibility,
  texture: { sampleType: "unfilterable-float" },
});

export const createGlareLayouts = (device: GPUDevice): GlareLayouts => {
  const compute = GPUShaderStage.COMPUTE;
  const fragment = GPUShaderStage.FRAGMENT;
  return {
    extract: device.createBindGroupLayout({
      label: "glare-extract",
      entries: [
        sampled(0, compute),
        sampled(1, compute),
        sampled(2, compute),
        {
          binding: 3,
          visibility: compute,
          storageTexture: { access: "write-only", format: HALO_FORMAT },
        },
      ],
    }),
    pyramid: device.createBindGroupLayout({
      label: "glare-pyramid",
      entries: [
        sampled(0, compute),
        sampled(1, compute),
        {
          binding: 2,
          visibility: compute,
          storageTexture: { access: "write-only", format: HALO_FORMAT },
        },
        {
          binding: 3,
          visibility: compute,
          buffer: { type: "uniform" },
        },
      ],
    }),
    flare: device.createBindGroupLayout({
      label: "glare-flare",
      entries: [
        { binding: 0, visibility: compute, buffer: { type: "storage" } },
      ],
    }),
    present: device.createBindGroupLayout({
      label: "glare-present",
      entries: [
        sampled(0, fragment),
        {
          binding: 1,
          visibility: fragment,
          buffer: { type: "read-only-storage" },
        },
      ],
    }),
  };
};

export type GlareSettings = {
  readonly glare: boolean;
  readonly lensFlare: boolean;
};

export type GlarePipelines = {
  readonly extract: GPUComputePipeline;
  readonly flare: GPUComputePipeline;
  readonly downsample: GPUComputePipeline;
  readonly horizontal: GPUComputePipeline;
  readonly vertical: GPUComputePipeline;
  readonly accumulate: GPUComputePipeline;
};

export const createGlarePipelines = (
  device: GPUDevice,
  sceneLayout: GPUBindGroupLayout,
  layouts: GlareLayouts,
  traced: (label: string, body: string) => GPUShaderModule,
): GlarePipelines => {
  const pipeline = (
    label: string,
    body: string,
    passLayout: GPUBindGroupLayout,
  ): GPUComputePipeline =>
    device.createComputePipeline({
      label,
      layout: device.createPipelineLayout({
        bindGroupLayouts: [sceneLayout, passLayout],
      }),
      compute: { module: traced(label, body), entryPoint: "main" },
    });
  const pyramid = (label: string, mode: number): GPUComputePipeline =>
    pipeline(
      label,
      `const GLARE_MODE: u32 = ${String(mode)}u;\nconst GLARE_COMPONENTS: u32 = ${String(GLARE_WEIGHTS.length)}u;\nconst GLARE_WEIGHTS = array(${GLARE_WEIGHTS.join(", ")});\n${pyramidWgsl}`,
      layouts.pyramid,
    );
  return {
    extract: pipeline("glare-extract", extractWgsl, layouts.extract),
    flare: pipeline("glare-flare", flareWgsl, layouts.flare),
    downsample: pyramid("glare-down", 0),
    horizontal: pyramid("glare-blur-h", 1),
    vertical: pyramid("glare-blur-v", 2),
    accumulate: pyramid("glare-accumulate", 3),
  };
};

export type GlareSource = {
  readonly color: GPUTextureView;
  readonly albedo: GPUTextureView;
  readonly emission: GPUTextureView;
};

type GlareLevel = {
  readonly uniform: GPUBuffer;
  readonly downsample: GPUBindGroup | null;
  readonly horizontal: GPUBindGroup;
  readonly vertical: GPUBindGroup;
  readonly accumulate: GPUBindGroup;
};

export type GlareTargets = {
  readonly textures: readonly GPUTexture[];
  readonly buffers: readonly GPUBuffer[];
  readonly flareState: GPUBuffer;
  readonly present: GPUBindGroup;
  readonly extract: (source: number) => GPUBindGroup;
  readonly flare: GPUBindGroup;
  /** Index `l - 1` holds level `l`. */
  readonly levels: readonly GlareLevel[];
};

export const createGlareTargets = (
  device: GPUDevice,
  layouts: GlareLayouts,
  width: number,
  height: number,
  sources: readonly GlareSource[],
): GlareTargets => {
  const chain = (name: string) =>
    Array.from({ length: LEVELS }, (_, i) =>
      device.createTexture({
        label: `glare-${name}-${String(i + 1)}`,
        size: {
          width: Math.ceil(width / 2 ** (i + 1)),
          height: Math.ceil(height / 2 ** (i + 1)),
        },
        format: HALO_FORMAT,
        usage:
          GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
      }),
    );
  const source = chain("source");
  const temp = chain("temp");
  const blurred = chain("blurred");
  const halo = chain("halo");
  const uniforms = source.map((_, i) =>
    device.createBuffer({
      label: `glare-level-${String(i + 1)}`,
      size: LEVEL_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    }),
  );
  const state = device.createBuffer({
    label: "flare-state",
    size: FLARE_STATE_BYTES,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  });
  const group = (
    layout: GPUBindGroupLayout,
    resources: readonly GPUBindingResource[],
  ): GPUBindGroup =>
    device.createBindGroup({
      layout,
      entries: resources.map((resource, binding) => ({ binding, resource })),
    });
  const view = (texture: GPUTexture): GPUTextureView => texture.createView();
  const at = <T>(list: readonly T[], index: number): T => {
    const found = list[index];
    if (found === undefined) throw new Error("No glare level");
    return found;
  };
  const extract = sources.map((from) =>
    group(layouts.extract, [
      from.color,
      from.albedo,
      from.emission,
      view(at(source, 0)),
    ]),
  );
  const levels = uniforms.map((buffer, i): GlareLevel => {
    const pass = (
      from: GPUTexture,
      coarse: GPUTexture,
      into: GPUTexture,
    ): GPUBindGroup =>
      group(layouts.pyramid, [
        view(from),
        view(coarse),
        view(into),
        { buffer },
      ]);
    const own = at(source, i);
    return {
      uniform: buffer,
      downsample:
        i === 0 ? null : pass(at(source, i - 1), at(source, i - 1), own),
      horizontal: pass(own, own, at(temp, i)),
      vertical: pass(at(temp, i), own, at(blurred, i)),
      accumulate: pass(
        at(blurred, i),
        halo[i + 1] ?? at(blurred, i),
        at(halo, i),
      ),
    };
  });
  return {
    textures: [...source, ...temp, ...blurred, ...halo],
    buffers: [state, ...uniforms],
    flareState: state,
    present: group(layouts.present, [view(at(halo, 0)), { buffer: state }]),
    extract: (index) => {
      const found = extract[index];
      if (found === undefined) throw new Error("No glare extract group");
      return found;
    },
    flare: group(layouts.flare, [{ buffer: state }]),
    levels,
  };
};

export const recordGlare = (
  device: GPUDevice,
  pass: GPUComputePassEncoder,
  pipelines: GlarePipelines,
  targets: GlareTargets,
  settings: GlareSettings,
  source: number,
  view: {
    readonly width: number;
    readonly height: number;
    readonly tanHalfFov: number;
  },
): void => {
  const run = (
    pipeline: GPUComputePipeline,
    bindGroup: GPUBindGroup,
    level: number,
  ): void => {
    pass.setPipeline(pipeline);
    pass.setBindGroup(1, bindGroup);
    pass.dispatchWorkgroups(
      Math.ceil(Math.ceil(view.width / 2 ** level) / WORKGROUP),
      Math.ceil(Math.ceil(view.height / 2 ** level) / WORKGROUP),
    );
  };
  if (settings.glare) {
    const { base, sigma } = glarePlan(view.height, view.tanHalfFov);
    const top = base + GLARE_WEIGHTS.length - 1;
    const used = targets.levels.slice(0, top);
    for (const [i, level] of used.entries()) {
      const data = new ArrayBuffer(LEVEL_BYTES);
      new Uint32Array(data, 0, 2).set([i + 1, base]);
      new Float32Array(data, 8, 1).set([sigma]);
      device.queue.writeBuffer(level.uniform, 0, data);
    }
    run(pipelines.extract, targets.extract(source), 1);
    for (const [i, level] of used.entries())
      if (level.downsample !== null)
        run(pipelines.downsample, level.downsample, i + 1);
    for (const [i, level] of used.entries()) {
      if (i + 1 < base) continue;
      run(pipelines.horizontal, level.horizontal, i + 1);
      run(pipelines.vertical, level.vertical, i + 1);
    }
    for (let l = top; l >= 1; l--) {
      const level = used[l - 1];
      if (level !== undefined) run(pipelines.accumulate, level.accumulate, l);
    }
  }
  if (settings.lensFlare) {
    pass.setPipeline(pipelines.flare);
    pass.setBindGroup(1, targets.flare);
    pass.dispatchWorkgroups(1);
  }
};
