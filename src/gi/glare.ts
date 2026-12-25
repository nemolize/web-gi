// Display-only passes: nothing here reaches the capture or the reference accumulation.

import extractWgsl from "@/gi/shaders/glare-extract.wgsl?raw";
import flareWgsl from "@/gi/shaders/glare-flare.wgsl?raw";
import pyramidWgsl from "@/gi/shaders/glare-pyramid.wgsl?raw";

/** The eye's scatter as Gaussians an octave apart from this sigma up; the weights are the narrow
 * part of a fit to the CIE disability glare equation (ADR 0025). */
export const GLARE_FIRST_SIGMA_DEG = 0.1;
export const GLARE_WEIGHTS = [0.11107, 0.05989, 0.03349] as const;
/** Levels allocated; level `l` is the render size over `2^l`. */
const LEVELS = 4;
const HALO_FORMAT: GPUTextureFormat = "rgba16float";
export const FLARE_STATE_BYTES = 32;
const WORKGROUP = 8;
const UNIFORM_BYTES = 16;

/**
 * The one level every Gaussian is blurred at, and the sigma each pass adds there: pass `i` widens
 * the result of pass `i - 1` to Gaussian `i`.
 */
export const glarePlan = (renderHeight: number, tanHalfFov: number) => {
  const pixels =
    (renderHeight / (2 * tanHalfFov)) *
    Math.tan((GLARE_FIRST_SIGMA_DEG * Math.PI) / 180);
  const level = Math.min(Math.max(Math.floor(Math.log2(pixels)), 1), LEVELS);
  const first = pixels / 2 ** level;
  // Halving and reading back bilinearly already spread a texel by about half a texel.
  const sigmas = GLARE_WEIGHTS.map((_, i) =>
    i === 0
      ? Math.sqrt(Math.max(first * first - 0.25, 0.01))
      : first * 2 ** (i - 1) * Math.sqrt(3),
  );
  return { level, sigmas };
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
        sampled(2, compute),
        {
          binding: 3,
          visibility: compute,
          storageTexture: { access: "write-only", format: HALO_FORMAT },
        },
        {
          binding: 4,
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
      `const GLARE_MODE: u32 = ${String(mode)}u;\nconst GLARE_WEIGHTS = vec3f(${GLARE_WEIGHTS.join(", ")});\n${pyramidWgsl}`,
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

type GlareLevel = {
  readonly downsample: GPUBindGroup | null;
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
  /** Index `l - 1` holds level `l`. */
  readonly levels: readonly GlareLevel[];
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
  const perLevel = <T>(make: (level: number) => T): T[] =>
    Array.from({ length: LEVELS }, (_, i) => make(i + 1));
  const source = perLevel((l) => texture("source", l));
  const temp = perLevel((l) => texture("temp", l));
  const blurred = perLevel((l) =>
    GLARE_WEIGHTS.map((_, i) => texture(`blurred${String(i)}`, l)),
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
  const downUniforms = perLevel((level) => {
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
    from: readonly [GPUTexture, GPUTexture, GPUTexture],
    into: GPUTexture,
    uniform: GPUBuffer,
  ): GPUBindGroup =>
    group(layouts.pyramid, [
      view(from[0]),
      view(from[1]),
      view(from[2]),
      view(into),
      { buffer: uniform },
    ]);
  const single = (from: GPUTexture, into: GPUTexture, uniform: GPUBuffer) =>
    pass([from, from, from], into, uniform);
  const levels = source.map((own, i): GlareLevel => {
    const scratch = at(temp, i);
    const results = at(blurred, i);
    return {
      downsample:
        i === 0 ? null : single(at(source, i - 1), own, at(downUniforms, i)),
      blurs: results.map((into, step) => ({
        horizontal: single(
          step === 0 ? own : at(results, step - 1),
          scratch,
          at(uniforms, step),
        ),
        vertical: single(scratch, into, at(uniforms, step)),
      })),
      combine: pass(
        [at(results, 0), at(results, 1), at(results, 2)],
        halo,
        at(uniforms, GLARE_WEIGHTS.length),
      ),
    };
  });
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
    levels,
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
    const { level, sigmas } = glarePlan(view.height, view.tanHalfFov);
    const write = (index: number, at: number, sigma: number): void => {
      const uniform = targets.uniforms[index];
      if (uniform === undefined) throw new Error("No glare uniform");
      const data = new ArrayBuffer(UNIFORM_BYTES);
      new Uint32Array(data, 0, 2).set([at, level]);
      new Float32Array(data, 8, 1).set([sigma]);
      device.queue.writeBuffer(uniform, 0, data);
    };
    for (const [i, sigma] of sigmas.entries()) write(i, level, sigma);
    write(sigmas.length, 1, 0);
    const chain = targets.levels.slice(0, level);
    const own = chain[level - 1];
    if (own === undefined) throw new Error("No glare level");
    run(pipelines.extract, targets.extract(source), 1);
    for (const [i, lower] of chain.entries())
      if (lower.downsample !== null)
        run(pipelines.downsample, lower.downsample, i + 1);
    for (const blur of own.blurs) {
      run(pipelines.horizontal, blur.horizontal, level);
      run(pipelines.vertical, blur.vertical, level);
    }
    run(pipelines.combine, own.combine, 1);
  }
  if (settings.lensFlare) {
    pass.setPipeline(pipelines.flare);
    pass.setBindGroup(1, targets.flare);
    pass.dispatchWorkgroups(1);
  }
};
