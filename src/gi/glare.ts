// Display-only passes: nothing here reaches the capture or the reference accumulation.

import extractWgsl from "@/gi/shaders/glare-extract.wgsl?raw";
import flareWgsl from "@/gi/shaders/glare-flare.wgsl?raw";
import pyramidWgsl from "@/gi/shaders/glare-pyramid.wgsl?raw";

/** The share of light scattered. A choice of look, about a good camera lens's (ADR 0025). */
const GLARE_STRENGTH = 0.01;
/** Gaussians an octave apart from this sigma up, in the proportions of a fit to the CIE disability
 * glare equation: the long faint tail keeps the halo from ending in a rim. */
export const GLARE_FIRST_SIGMA_DEG = 0.1;
const GLARE_SHAPE = [0.11107, 0.05989, 0.03349, 0.01964, 0.01437];
const SHAPE_TOTAL = GLARE_SHAPE.reduce((sum, share) => sum + share, 0);
export const GLARE_WEIGHTS: readonly number[] = GLARE_SHAPE.map(
  (share) => (share * GLARE_STRENGTH) / SHAPE_TOTAL,
);
const FINE_PASSES = 2;
/** Level `l` is the render size over `2^l`. */
const MAX_BASE_LEVEL = 4;
const HALO_FORMAT: GPUTextureFormat = "rgba16float";
export const FLARE_STATE_BYTES = 32;
const WORKGROUP = 8;
const UNIFORM_BYTES = 16;

/**
 * Where each Gaussian is blurred and the sigma its pass adds, in that level's texels. The narrow
 * ones run at `level` and the rest one level coarser, each widening the last one at its level.
 */
export const glarePlan = (renderHeight: number, tanHalfFov: number) => {
  const pixels =
    (renderHeight / (2 * tanHalfFov)) *
    Math.tan((GLARE_FIRST_SIGMA_DEG * Math.PI) / 180);
  const level = Math.min(
    Math.max(Math.floor(Math.log2(pixels)), 1),
    MAX_BASE_LEVEL,
  );
  const passes = GLARE_WEIGHTS.map((_, i) => {
    const at = i < FINE_PASSES ? level : level + 1;
    const target = (pixels * 2 ** i) / 2 ** at;
    // Halving and reading back bilinearly already spread a texel by about half a texel.
    const before =
      i === 0 || i === FINE_PASSES ? 0.5 : (pixels * 2 ** (i - 1)) / 2 ** at;
    return {
      level: at,
      sigma: Math.sqrt(Math.max(target * target - before * before, 0.01)),
    };
  });
  return { level, passes };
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
        ...GLARE_WEIGHTS.map((_, i) => sampled(i, compute)),
        {
          binding: GLARE_WEIGHTS.length,
          visibility: compute,
          storageTexture: { access: "write-only", format: HALO_FORMAT },
        },
        {
          binding: GLARE_WEIGHTS.length + 1,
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
  readonly combine: GPUComputePipeline;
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
      `const GLARE_MODE: u32 = ${String(mode)}u;\nconst GLARE_WEIGHTS = array(${GLARE_WEIGHTS.join(", ")});\n${pyramidWgsl}`,
      layouts.pyramid,
    );
  return {
    extract: pipeline("glare-extract", extractWgsl, layouts.extract),
    flare: pipeline("glare-flare", flareWgsl, layouts.flare),
    downsample: pyramid("glare-down", 0),
    horizontal: pyramid("glare-blur-h", 1),
    vertical: pyramid("glare-blur-v", 2),
    combine: pyramid("glare-combine", 3),
  };
};

export type GlareSource = {
  readonly color: GPUTextureView;
  readonly albedo: GPUTextureView;
  readonly emission: GPUTextureView;
};

type GlareChain = {
  readonly blurs: readonly {
    readonly horizontal: GPUBindGroup;
    readonly vertical: GPUBindGroup;
  }[];
  readonly combine: GPUBindGroup;
};

export type GlareTargets = {
  readonly textures: readonly GPUTexture[];
  readonly buffers: readonly GPUBuffer[];
  readonly flareState: GPUBuffer;
  readonly present: GPUBindGroup;
  readonly extract: (source: number) => GPUBindGroup;
  readonly flare: GPUBindGroup;
  /** Index `l - 2` halves level `l - 1` into level `l`. */
  readonly downsamples: readonly GPUBindGroup[];
  /** Index `l - 1` blurs from level `l`. */
  readonly chains: readonly GlareChain[];
  readonly uniforms: readonly GPUBuffer[];
};

export const createGlareTargets = (
  device: GPUDevice,
  layouts: GlareLayouts,
  width: number,
  height: number,
  sources: readonly GlareSource[],
): GlareTargets => {
  const texture = (name: string, level: number): GPUTexture =>
    device.createTexture({
      label: `glare-${name}-${String(level)}`,
      size: {
        width: Math.ceil(width / 2 ** level),
        height: Math.ceil(height / 2 ** level),
      },
      format: HALO_FORMAT,
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });
  const perLevel = <T>(count: number, make: (level: number) => T): T[] =>
    Array.from({ length: count }, (_, i) => make(i + 1));
  const source = perLevel(MAX_BASE_LEVEL + 1, (l) => texture("source", l));
  const temp = perLevel(MAX_BASE_LEVEL + 1, (l) => texture("temp", l));
  // Index `b - 1` holds the results for base level `b`.
  const blurred = perLevel(MAX_BASE_LEVEL, (base) =>
    GLARE_WEIGHTS.map((_, i) =>
      texture(`blurred${String(i)}`, i < FINE_PASSES ? base : base + 1),
    ),
  );
  // Half size whatever level the blurs run at, so that the display reads one texture.
  const halo = texture("halo", 1);
  const buffer = (label: string): GPUBuffer =>
    device.createBuffer({
      label,
      size: UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
  const uniforms = [
    ...GLARE_WEIGHTS.map((_, i) => buffer(`glare-blur-${String(i)}`)),
    buffer("glare-combine"),
  ];
  const downUniforms = perLevel(MAX_BASE_LEVEL + 1, (level) => {
    const made = buffer(`glare-down-${String(level)}`);
    device.queue.writeBuffer(made, 0, new Uint32Array([level, 0, 0, 0]));
    return made;
  });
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
  const pass = (
    from: readonly GPUTexture[],
    into: GPUTexture,
    uniform: GPUBuffer,
  ): GPUBindGroup =>
    group(layouts.pyramid, [
      ...from.map(view),
      view(into),
      { buffer: uniform },
    ]);
  const single = (from: GPUTexture, into: GPUTexture, uniform: GPUBuffer) =>
    pass(
      GLARE_WEIGHTS.map(() => from),
      into,
      uniform,
    );
  const downsamples = source
    .slice(1)
    .map((own, i) => single(at(source, i), own, at(downUniforms, i + 1)));
  const chains = blurred.map((results, b): GlareChain => ({
    blurs: results.map((into, step) => {
      const own = step < FINE_PASSES ? b : b + 1;
      const scratch = at(temp, own);
      const from =
        step === 0 || step === FINE_PASSES
          ? at(source, own)
          : at(results, step - 1);
      return {
        horizontal: single(from, scratch, at(uniforms, step)),
        vertical: single(scratch, into, at(uniforms, step)),
      };
    }),
    combine: pass(results, halo, at(uniforms, GLARE_WEIGHTS.length)),
  }));
  const textures = [...source, ...temp, ...blurred.flat(), halo];
  return {
    textures,
    buffers: [state, ...uniforms, ...downUniforms],
    flareState: state,
    present: group(layouts.present, [view(halo), { buffer: state }]),
    extract: (index) => {
      const found = extract[index];
      if (found === undefined) throw new Error("No glare extract group");
      return found;
    },
    flare: group(layouts.flare, [{ buffer: state }]),
    downsamples,
    chains,
    uniforms,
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
    const { level, passes } = glarePlan(view.height, view.tanHalfFov);
    const write = (index: number, at: number, sigma: number): void => {
      const uniform = targets.uniforms[index];
      if (uniform === undefined) throw new Error("No glare uniform");
      const data = new ArrayBuffer(UNIFORM_BYTES);
      new Uint32Array(data, 0, 2).set([at, level]);
      new Float32Array(data, 8, 1).set([sigma]);
      device.queue.writeBuffer(uniform, 0, data);
    };
    for (const [i, blur] of passes.entries()) write(i, blur.level, blur.sigma);
    write(passes.length, 1, 0);
    const chain = targets.chains[level - 1];
    if (chain === undefined) throw new Error("No glare level");
    run(pipelines.extract, targets.extract(source), 1);
    for (const [i, downsample] of targets.downsamples.slice(0, level).entries())
      run(pipelines.downsample, downsample, i + 2);
    for (const [i, blur] of chain.blurs.entries()) {
      const at = passes[i]?.level ?? level;
      run(pipelines.horizontal, blur.horizontal, at);
      run(pipelines.vertical, blur.vertical, at);
    }
    run(pipelines.combine, chain.combine, 1);
  }
  if (settings.lensFlare) {
    pass.setPipeline(pipelines.flare);
    pass.setBindGroup(1, targets.flare);
    pass.dispatchWorkgroups(1);
  }
};
