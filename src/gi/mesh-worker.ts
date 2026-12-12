import {
  makeGeneratedTerrainMesh,
  type TerrainParams,
} from "@/gi/generated-terrain";
import { makeSceneMesh, type MeshBvh, type TriangleMesh } from "@/gi/mesh";

export type MeshBuildRequest =
  | { readonly kind: "mesh"; readonly mesh: Omit<TriangleMesh, "texture"> }
  | { readonly kind: "generatedTerrain"; readonly params: TerrainParams };

export type MeshBuildReply =
  | ({
      readonly ok: true;
      readonly bvh: MeshBvh;
      readonly buildMs: number;
    } & (
      | { readonly kind: "mesh" }
      | { readonly kind: "generatedTerrain"; readonly mesh: TriangleMesh }
    ))
  | { readonly ok: false; readonly message: string };

self.addEventListener("message", (event: MessageEvent<MeshBuildRequest>) => {
  try {
    const request = event.data;
    const generated = request.kind === "generatedTerrain";
    const mesh = generated
      ? makeGeneratedTerrainMesh(request.params)
      : request.mesh;
    const { bvh, buildMs } = makeSceneMesh(mesh);
    const transfer: Transferable[] = [bvh.nodes, bvh.order.buffer];
    if (generated) {
      transfer.push(mesh.positions.buffer, mesh.materialIds.buffer);
      if (mesh.normals) transfer.push(mesh.normals.buffer);
    }
    const reply: MeshBuildReply = {
      ok: true,
      bvh,
      buildMs: buildMs ?? 0,
      ...(generated ? { kind: "generatedTerrain", mesh } : { kind: "mesh" }),
    };
    self.postMessage(reply, { transfer });
  } catch (error) {
    const reply: MeshBuildReply = {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    };
    self.postMessage(reply);
  }
});
