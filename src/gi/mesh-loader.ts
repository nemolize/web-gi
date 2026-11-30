import type { SceneMesh } from "@/gi/mesh";
import { decodeMesh, MeshFileError } from "@/gi/mesh-file";

export type MeshModelManifest = {
  readonly name: string;
  readonly url: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly credit: string;
};

export type MeshLoadProgress =
  | {
      readonly stage: "fetching";
      readonly loaded: number;
      readonly total: number;
    }
  | { readonly stage: "verifying" }
  | { readonly stage: "building" };

export class MeshLoadError extends Error {}

const hex = (digest: ArrayBuffer): string =>
  Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");

export const describeMeshLoad = (manifest: MeshModelManifest): string => {
  const origin = new URL(
    manifest.url,
    globalThis.location?.href ?? "http://localhost",
  ).host;
  return `Fetching ${manifest.name} from ${origin}, ${(manifest.bytes / 1048576).toFixed(1)} MiB`;
};

export const loadMeshModel = async (
  manifest: MeshModelManifest,
  options: {
    readonly fetch?: typeof fetch;
    readonly signal?: AbortSignal;
    readonly onProgress?: (progress: MeshLoadProgress) => void;
  } = {},
): Promise<SceneMesh> => {
  const doFetch = options.fetch ?? fetch;
  const { onProgress } = options;
  let response: Response;
  try {
    response = await doFetch(manifest.url, {
      ...(options.signal ? { signal: options.signal } : {}),
    });
  } catch (error) {
    if (options.signal?.aborted === true) throw error;
    throw new MeshLoadError(
      `Could not reach ${manifest.url}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!response.ok) {
    throw new MeshLoadError(
      `${manifest.url} answered ${String(response.status)}`,
    );
  }
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  const report = (): void =>
    onProgress?.({ stage: "fetching", loaded, total: manifest.bytes });
  report();
  try {
    const reader = response.body?.getReader();
    if (reader === undefined) {
      const whole = new Uint8Array(await response.arrayBuffer());
      chunks.push(whole);
      loaded = whole.length;
      report();
    } else {
      for (
        let part = await reader.read();
        !part.done;
        part = await reader.read()
      ) {
        chunks.push(part.value);
        loaded += part.value.length;
        if (loaded > manifest.bytes) {
          await reader.cancel();
          throw new MeshLoadError(
            `${manifest.url} sent more than the ${String(manifest.bytes)} bytes expected`,
          );
        }
        report();
      }
    }
  } catch (error) {
    if (error instanceof MeshLoadError || options.signal?.aborted === true)
      throw error;
    throw new MeshLoadError(
      `The download of ${manifest.name} was interrupted after ${String(loaded)} bytes`,
    );
  }
  if (loaded !== manifest.bytes) {
    throw new MeshLoadError(
      `${manifest.name} is ${String(loaded)} bytes, expected ${String(manifest.bytes)}`,
    );
  }
  const bytes = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  onProgress?.({ stage: "verifying" });
  const digest = hex(await crypto.subtle.digest("SHA-256", bytes));
  if (digest !== manifest.sha256) {
    throw new MeshLoadError(
      `${manifest.name} does not match its recorded hash`,
    );
  }
  onProgress?.({ stage: "building" });
  try {
    return decodeMesh(bytes.buffer);
  } catch (error) {
    if (error instanceof MeshFileError) throw new MeshLoadError(error.message);
    throw error;
  }
};
