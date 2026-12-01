import type { SceneMesh, TriangleMesh } from "@/gi/mesh";
import type { MeshBuildReply } from "@/gi/mesh-worker";
import MeshWorker from "@/gi/mesh-worker?worker&inline";

export const buildSceneMeshInWorker = (
  mesh: TriangleMesh,
  signal?: AbortSignal,
): Promise<SceneMesh> =>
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
        resolve({
          mesh,
          bvh: {
            nodes: reply.nodes,
            nodeCount: reply.nodeCount,
            order: reply.order,
            maxDepth: reply.maxDepth,
          },
          buildMs: reply.buildMs,
        });
      },
    );
    worker.addEventListener("error", (event) => {
      finish();
      reject(new Error(event.message));
    });
    try {
      worker.postMessage({
        positions: mesh.positions,
        ...(mesh.normals ? { normals: mesh.normals } : {}),
        materialIds: mesh.materialIds,
        materials: mesh.materials,
      });
    } catch (error) {
      finish();
      throw error;
    }
  });
