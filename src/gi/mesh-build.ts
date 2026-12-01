import type { SceneMesh, TriangleMesh } from "@/gi/mesh";
import type { MeshBuildReply } from "@/gi/mesh-worker";

export const buildSceneMeshInWorker = (
  mesh: TriangleMesh,
): Promise<SceneMesh> =>
  new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./mesh-worker.ts", import.meta.url), {
      type: "module",
    });
    worker.addEventListener(
      "message",
      (event: MessageEvent<MeshBuildReply>) => {
        worker.terminate();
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
      worker.terminate();
      reject(new Error(event.message));
    });
    worker.postMessage({
      positions: mesh.positions,
      ...(mesh.normals ? { normals: mesh.normals } : {}),
      materialIds: mesh.materialIds,
      materials: mesh.materials,
    });
  });
