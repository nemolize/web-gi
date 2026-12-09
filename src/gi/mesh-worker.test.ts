import { expect, it, vi } from "vitest";

import { makeGeneratedTerrainMesh } from "@/gi/generated-terrain";
import type { MeshBuildReply, MeshBuildRequest } from "@/gi/mesh-worker";

it("transfers the generated terrain mesh and BVH in the same worker reply", async () => {
  const params = { seed: 7, cells: 32, riverWidth: 2 };
  const expected = makeGeneratedTerrainMesh(params);
  let receive: ((event: MessageEvent<MeshBuildRequest>) => void) | undefined;
  const postMessage = vi.fn(
    (reply: MeshBuildReply, options: StructuredSerializeOptions) =>
      structuredClone(reply, options),
  );
  vi.stubGlobal("self", {
    addEventListener: (
      _type: "message",
      listener: (event: MessageEvent<MeshBuildRequest>) => void,
    ) => {
      receive = listener;
    },
    postMessage,
  });

  try {
    await import("@/gi/mesh-worker");
    expect(receive).toBeDefined();
    receive?.(
      new MessageEvent("message", {
        data: { kind: "generatedTerrain", params },
      }),
    );

    expect(postMessage).toHaveBeenCalledTimes(1);
    const posted = postMessage.mock.calls[0]?.[0];
    const result = postMessage.mock.results[0];
    if (
      posted?.ok !== true ||
      posted.kind !== "generatedTerrain" ||
      result?.type !== "return"
    ) {
      throw new Error("Expected a generated terrain mesh");
    }
    expect(posted.mesh.positions.byteLength).toBe(0);
    expect(posted.mesh.normals?.byteLength).toBe(0);
    expect(posted.mesh.materialIds.byteLength).toBe(0);
    expect(posted.bvh.nodes.byteLength).toBe(0);
    expect(posted.bvh.order.byteLength).toBe(0);
    const reply: MeshBuildReply = result.value;
    if (!reply.ok || reply.kind !== "generatedTerrain") {
      throw new Error("Expected the transferred terrain mesh");
    }
    expect(reply.mesh).toEqual(expected);
    expect(reply.bvh.nodes.byteLength).toBeGreaterThan(0);
    expect(reply.bvh.order.length).toBe(expected.materialIds.length);
  } finally {
    vi.unstubAllGlobals();
  }
});
