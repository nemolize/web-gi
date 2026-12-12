import type { TerrainParams } from "@/gi/generated-terrain";
import type { SceneMesh, TriangleMesh } from "@/gi/mesh";
import type { MeshBuildReply, MeshBuildRequest } from "@/gi/mesh-worker";
import MeshWorker from "@/gi/mesh-worker?worker&inline";

const requestMeshBuild = (
  request: MeshBuildRequest,
  signal?: AbortSignal,
): Promise<Extract<MeshBuildReply, { ok: true }>> =>
  new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const worker = new MeshWorker();
    const finish = (): void => {
      signal?.removeEventListener("abort", abort);
      worker.terminate();
    };
    const abort = (): void => {
      finish();
      reject(new DOMException("Mesh build canceled", "AbortError"));
    };
    signal?.addEventListener("abort", abort, { once: true });
    worker.addEventListener(
      "message",
      (event: MessageEvent<MeshBuildReply>) => {
        finish();
        const reply = event.data;
        if (!reply.ok) {
          reject(new Error(reply.message));
          return;
        }
        resolve(reply);
      },
    );
    worker.addEventListener("error", (event) => {
      finish();
      reject(new Error(event.message));
    });
    try {
      worker.postMessage(request);
    } catch (error) {
      finish();
      throw error;
    }
  });

export const buildSceneMeshInWorker = async (
  mesh: TriangleMesh,
  signal?: AbortSignal,
): Promise<SceneMesh> => {
  const { positions, normals, materialIds, materials } = mesh;
  const { bvh, buildMs } = await requestMeshBuild(
    {
      kind: "mesh",
      mesh: {
        positions,
        ...(normals ? { normals } : {}),
        materialIds,
        materials,
      },
    },
    signal,
  );
  return { mesh, bvh, buildMs };
};

export const buildGeneratedTerrainInWorker = async (
  params: TerrainParams,
  signal?: AbortSignal,
): Promise<SceneMesh> => {
  const reply = await requestMeshBuild(
    { kind: "generatedTerrain", params },
    signal,
  );
  if (reply.kind !== "generatedTerrain") {
    throw new Error("Missing generated terrain mesh in worker reply");
  }
  const { mesh, bvh, buildMs } = reply;
  return { mesh, bvh, buildMs };
};
