// Display-only anti-aliasing: FXAA or SMAA 1x filter the presented frame into the canvas.

import type { AntiAliasing, AntiAliasingRange } from "@/gi/settings";
import aaCommonWgsl from "@/gi/shaders/aa-common.wgsl?raw";
import fxaaWgsl from "@/gi/shaders/fxaa.wgsl?raw";
import smaaBlendWgsl from "@/gi/shaders/smaa-blend.wgsl?raw";
import smaaEdgesWgsl from "@/gi/shaders/smaa-edges.wgsl?raw";
import {
  createSmaaLookupTextures,
  type SmaaLookups,
} from "@/gi/shaders/smaa-lookup";
import smaaWeightsWgsl from "@/gi/shaders/smaa-weights.wgsl?raw";

export type FilterMode = Exclude<AntiAliasing, "off">;

type Size = { readonly width: number; readonly height: number };

type Timing = (label: string) => GPURenderPassTimestampWrites | undefined;

type Pipelines = {
  readonly fxaa: GPURenderPipeline;
  readonly edges: GPURenderPipeline;
  readonly weights: GPURenderPipeline;
  readonly blend: GPURenderPipeline;
};

type Targets = {
  readonly capacity: Size;
  readonly color: GPUTexture;
  readonly edges: GPUTexture;
  readonly weights: GPUTexture;
  readonly edgesView: GPUTextureView;
  readonly fxaaGroup: GPUBindGroup;
  readonly edgesGroup: GPUBindGroup;
  weightsGroup: GPUBindGroup | null;
  readonly blendGroup: GPUBindGroup;
};

const UNIFORM_BYTES = 32;

/** Field order of `AaUniform` in `aa-common.wgsl`. */
export const filterUniform = (
  active: Size,
  capacity: Size,
  searchScale: AntiAliasingRange,
): Uint32Array<ArrayBuffer> =>
  new Uint32Array([
    active.width,
    active.height,
    capacity.width,
    capacity.height,
    searchScale,
  ]);

export type PreparedAntiAliasing = {
  readonly mode: FilterMode;
  readonly color: GPUTextureView;
  readonly targets: Targets;
  readonly pipelines: Pipelines;
};

export class DisplayAntiAliasing {
  private readonly device: GPUDevice;
  private readonly format: GPUTextureFormat;
  private readonly createModule: (
    label: string,
    code: string,
  ) => GPUShaderModule;
  private readonly uniform: GPUBuffer;
  private readonly linear: GPUSampler;
  private readonly point: GPUSampler;
  private pipelines: Pipelines | null = null;
  private lookups: SmaaLookups | null = null;
  private lookupLoad: Promise<void> | null = null;
  private targets: Targets | null = null;
  private destroyed = false;

  constructor(
    device: GPUDevice,
    format: GPUTextureFormat,
    createModule: (label: string, code: string) => GPUShaderModule,
  ) {
    this.device = device;
    this.format = format;
    this.createModule = createModule;
    this.uniform = device.createBuffer({
      label: "aa-uniform",
      size: UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.linear = device.createSampler({
      label: "aa-linear",
      magFilter: "linear",
      minFilter: "linear",
    });
    this.point = device.createSampler({ label: "aa-point" });
  }

  /**
   * SMAA's lookup tables arrive asynchronously, so until they have FXAA stands
   * in; the first frames after switching are the only ones affected.
   */
  prepare(requested: FilterMode, capacity: Size): PreparedAntiAliasing {
    const pipelines = this.ensurePipelines();
    if (requested === "smaa" && this.lookups === null) this.loadLookups();
    const targets = this.ensureTargets(pipelines, capacity);
    if (targets.weightsGroup === null && this.lookups !== null) {
      targets.weightsGroup = this.bindGroup(pipelines.weights, {
        0: { buffer: this.uniform },
        1: this.linear,
        2: this.point,
        3: targets.edgesView,
        4: this.lookups.area.createView(),
        5: this.lookups.search.createView(),
      });
    }
    const mode =
      requested === "smaa" && targets.weightsGroup !== null ? "smaa" : "fxaa";
    return { mode, color: targets.color.createView(), targets, pipelines };
  }

  record(
    encoder: GPUCommandEncoder,
    prepared: PreparedAntiAliasing,
    active: Size,
    canvas: GPUTextureView,
    timing: Timing,
    searchScale: AntiAliasingRange,
  ): void {
    const { targets, pipelines } = prepared;
    this.device.queue.writeBuffer(
      this.uniform,
      0,
      filterUniform(active, targets.capacity, searchScale),
    );

    const draw = (
      label: string,
      pipeline: GPURenderPipeline,
      group: GPUBindGroup,
      view: GPUTextureView,
    ) => {
      const timestamps = timing(label);
      const pass = encoder.beginRenderPass({
        label,
        colorAttachments: [
          {
            view,
            loadOp: "clear",
            storeOp: "store",
            clearValue: { r: 0, g: 0, b: 0, a: 0 },
          },
        ],
        ...(timestamps === undefined ? {} : { timestampWrites: timestamps }),
      });
      pass.setViewport(0, 0, active.width, active.height, 0, 1);
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.draw(3);
      pass.end();
    };

    if (prepared.mode === "fxaa" || targets.weightsGroup === null) {
      draw("fxaa", pipelines.fxaa, targets.fxaaGroup, canvas);
      return;
    }
    draw("smaa-edges", pipelines.edges, targets.edgesGroup, targets.edgesView);
    draw(
      "smaa-weights",
      pipelines.weights,
      targets.weightsGroup,
      targets.weights.createView(),
    );
    draw("smaa-blend", pipelines.blend, targets.blendGroup, canvas);
  }

  destroy(): void {
    this.destroyed = true;
    this.releaseTargets();
    this.lookups?.area.destroy();
    this.lookups?.search.destroy();
    this.lookups = null;
    this.uniform.destroy();
  }

  private ensurePipelines(): Pipelines {
    if (this.pipelines !== null) return this.pipelines;
    const make = (label: string, body: string, format: GPUTextureFormat) => {
      const module = this.createModule(label, `${aaCommonWgsl}\n${body}`);
      return this.device.createRenderPipeline({
        label,
        layout: "auto",
        vertex: { module, entryPoint: "vs" },
        fragment: { module, entryPoint: "fs", targets: [{ format }] },
        primitive: { topology: "triangle-list" },
      });
    };
    this.pipelines = {
      fxaa: make("fxaa", fxaaWgsl, this.format),
      edges: make("smaa-edges", smaaEdgesWgsl, "rg8unorm"),
      weights: make("smaa-weights", smaaWeightsWgsl, "rgba8unorm"),
      blend: make("smaa-blend", smaaBlendWgsl, this.format),
    };
    return this.pipelines;
  }

  private loadLookups(): void {
    if (this.lookupLoad !== null) return;
    this.lookupLoad = createSmaaLookupTextures(this.device).then(
      (lookups) => {
        if (this.destroyed) {
          lookups.area.destroy();
          lookups.search.destroy();
          return;
        }
        this.lookups = lookups;
      },
      (error: unknown) => {
        console.error(
          `[web-gi] SMAA lookup tables unavailable: ${String(error)}`,
        );
      },
    );
  }

  private bindGroup(
    pipeline: GPURenderPipeline,
    resources: Readonly<Record<number, GPUBindingResource>>,
  ): GPUBindGroup {
    return this.device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: Object.entries(resources).map(([binding, resource]) => ({
        binding: Number(binding),
        resource,
      })),
    });
  }

  private releaseTargets(): void {
    const targets = this.targets;
    if (targets === null) return;
    targets.color.destroy();
    targets.edges.destroy();
    targets.weights.destroy();
    this.targets = null;
  }

  private ensureTargets(pipelines: Pipelines, capacity: Size): Targets {
    const current = this.targets;
    if (
      current !== null &&
      current.capacity.width === capacity.width &&
      current.capacity.height === capacity.height
    ) {
      return current;
    }
    this.releaseTargets();
    const texture = (label: string, format: GPUTextureFormat) =>
      this.device.createTexture({
        label,
        size: capacity,
        format,
        usage:
          GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
    const color = texture("aa-color", this.format);
    const edges = texture("aa-edges", "rg8unorm");
    const weights = texture("aa-weights", "rgba8unorm");
    const uniform = { buffer: this.uniform };
    const colorView = color.createView();
    const edgesView = edges.createView();
    this.targets = {
      capacity,
      color,
      edges,
      weights,
      edgesView,
      fxaaGroup: this.bindGroup(pipelines.fxaa, {
        0: uniform,
        1: this.linear,
        3: colorView,
      }),
      edgesGroup: this.bindGroup(pipelines.edges, {
        0: uniform,
        2: this.point,
        3: colorView,
      }),
      weightsGroup: null,
      blendGroup: this.bindGroup(pipelines.blend, {
        0: uniform,
        1: this.linear,
        2: this.point,
        3: colorView,
        4: weights.createView(),
      }),
    };
    return this.targets;
  }
}
