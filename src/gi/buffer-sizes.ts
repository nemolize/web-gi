export type BufferSize = {
  readonly label: string;
  readonly count: number;
  readonly dimensions: string | null;
  /** Total across `count`. */
  readonly bytes: number;
};

const TEXEL_BYTES: Partial<Record<GPUTextureFormat, number>> = {
  r32float: 4,
  r32uint: 4,
  rg32uint: 8,
  depth32float: 4,
  rgba8unorm: 4,
  rgba16float: 8,
  rgba32float: 16,
};

type SizedTexture = Pick<GPUTexture, "label" | "width" | "height" | "format">;

const textureBytes = (texture: SizedTexture): number => {
  const texel = TEXEL_BYTES[texture.format];
  if (texel === undefined) {
    throw new Error(`No texel size for ${texture.format}`);
  }
  return texture.width * texture.height * texel;
};

/** A trailing `-N` on a GPU label groups numbered copies into one row. */
const family = (label: string): string => label.replace(/-\d+$/, "");

export const summarizeBuffers = (
  textures: readonly SizedTexture[],
  buffers: readonly Pick<GPUBuffer, "label" | "size">[],
): BufferSize[] => {
  const rows = new Map<string, BufferSize>();
  const add = (label: string, dimensions: string | null, bytes: number) => {
    const key = family(label);
    const previous = rows.get(key);
    rows.set(key, {
      label: key,
      count: (previous?.count ?? 0) + 1,
      dimensions,
      bytes: (previous?.bytes ?? 0) + bytes,
    });
  };
  for (const texture of textures) {
    add(
      texture.label,
      `${String(texture.width)}×${String(texture.height)}`,
      textureBytes(texture),
    );
  }
  for (const buffer of buffers) add(buffer.label, null, buffer.size);
  return [...rows.values()];
};

export const formatBytes = (bytes: number): string => {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${String(bytes)} B`;
};
