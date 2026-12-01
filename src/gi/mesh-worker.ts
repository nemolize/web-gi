import type { TriangleMesh } from "@/gi/mesh";
import { makeSceneMesh } from "@/gi/mesh";

export type MeshBuildRequest = TriangleMesh;

export type MeshBuildReply =
  | {
      readonly ok: true;
      readonly nodes: ArrayBuffer;
      readonly nodeCount: number;
      readonly order: Uint32Array;
      readonly maxDepth: number;
      readonly buildMs: number;
    }
  | { readonly ok: false; readonly message: string };

self.addEventListener("message", (event: MessageEvent<MeshBuildRequest>) => {
  try {
    const { bvh, buildMs } = makeSceneMesh(event.data);
    const reply: MeshBuildReply = {
      ok: true,
      nodes: bvh.nodes,
      nodeCount: bvh.nodeCount,
      order: bvh.order,
      maxDepth: bvh.maxDepth,
      buildMs: buildMs ?? 0,
    };
    self.postMessage(reply, { transfer: [bvh.nodes, bvh.order.buffer] });
  } catch (error) {
    const reply: MeshBuildReply = {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    };
    self.postMessage(reply);
  }
});
