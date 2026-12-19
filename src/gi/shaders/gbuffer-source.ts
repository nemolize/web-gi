import gbufferWgsl from "@/gi/shaders/gbuffer.wgsl?raw";

const PRIMARY_CALL = "traceScenePrimary(uni.cam.pos.xyz, primaryDir)";

export const composeRasterGbuffer = (): string => {
  if (gbufferWgsl.split(PRIMARY_CALL).length !== 2) {
    throw new Error("gbuffer.wgsl must trace its primary ray exactly once");
  }
  return `@group(1) @binding(4) var texRasterTriangle: texture_2d<u32>;
${gbufferWgsl.replace(
  PRIMARY_CALL,
  "traceScenePrimaryRastered(uni.cam.pos.xyz, primaryDir, textureLoad(texRasterTriangle, pixel, 0).x, textureLoad(texRasterTriangle, pixel, 0).y)",
)}`;
};
