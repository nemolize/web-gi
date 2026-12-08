import type { OrbitCamera } from "@web-gi/camera";
import {
  bindCameraInput,
  NAVIGATION_MODES,
  type NavigationMode,
} from "@web-gi/camera/input";
import { vec3 } from "@web-gi/camera/math";
import { type CityMesh, generateCity } from "@web-gi/city-gen";

import { viewProjection } from "./camera";

const required = <T>(value: T | null | undefined, what: string): T => {
  if (value === null || value === undefined) throw new Error(`Missing ${what}`);
  return value;
};

const canvas = required(
  document.querySelector<HTMLCanvasElement>("#view"),
  "canvas",
);
const form = required(
  document.querySelector<HTMLFormElement>("#controls"),
  "form",
);
const seedInput = required(
  document.querySelector<HTMLInputElement>("#seed"),
  "seed input",
);
const modeSelect = required(
  document.querySelector<HTMLSelectElement>("#mode"),
  "navigation mode select",
);
const stats = required(
  document.querySelector<HTMLOutputElement>("#stats"),
  "stats",
);
const gl = required(canvas.getContext("webgl2"), "WebGL2");

const compile = (type: number, source: string): WebGLShader => {
  const shader = required(gl.createShader(type), "shader");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS) !== true) {
    throw new Error(gl.getShaderInfoLog(shader) ?? "shader compile failed");
  }
  return shader;
};

const program = required(gl.createProgram(), "program");
gl.attachShader(
  program,
  compile(
    gl.VERTEX_SHADER,
    `#version 300 es
in vec3 position;
in vec3 normal;
in vec3 albedo;
uniform mat4 viewProjection;
out vec3 vNormal;
out vec3 vAlbedo;
void main() {
  vNormal = normal;
  vAlbedo = albedo;
  gl_Position = viewProjection * vec4(position, 1.0);
}`,
  ),
);
gl.attachShader(
  program,
  compile(
    gl.FRAGMENT_SHADER,
    `#version 300 es
precision highp float;
in vec3 vNormal;
in vec3 vAlbedo;
out vec4 color;
void main() {
  vec3 n = normalize(vNormal);
  float sun = max(dot(n, normalize(vec3(0.5, 0.8, 0.35))), 0.0);
  float sky = 0.5 + 0.5 * n.y;
  vec3 lit = vAlbedo * (0.25 * sky + 0.85 * sun);
  color = vec4(pow(lit, vec3(1.0 / 2.2)), 1.0);
}`,
  ),
);
gl.linkProgram(program);
if (gl.getProgramParameter(program, gl.LINK_STATUS) !== true) {
  throw new Error(gl.getProgramInfoLog(program) ?? "program link failed");
}
gl.useProgram(program);
const viewProjectionLocation = required(
  gl.getUniformLocation(program, "viewProjection"),
  "viewProjection uniform",
);

const vao = required(gl.createVertexArray(), "vertex array");
gl.bindVertexArray(vao);
const buffers = new Map<string, WebGLBuffer>();
const upload = (name: string, data: Float32Array): void => {
  let buffer = buffers.get(name);
  if (buffer === undefined) {
    buffer = required(gl.createBuffer(), "buffer");
    buffers.set(name, buffer);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    const location = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 0, 0);
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
};

let vertexCount = 0;
const show = (mesh: CityMesh): void => {
  const albedo = new Float32Array(mesh.positions.length);
  mesh.materialIds.forEach((id, triangle) => {
    const { x, y, z } = required(mesh.materials[id], "material").albedo;
    for (let corner = 0; corner < 3; corner++) {
      albedo.set([x, y, z], triangle * 9 + corner * 3);
    }
  });
  upload("position", mesh.positions);
  upload("normal", required(mesh.normals, "normals"));
  upload("albedo", albedo);
  vertexCount = mesh.positions.length / 3;
};

const regenerate = (): void => {
  const started = performance.now();
  let mesh: CityMesh;
  try {
    mesh = generateCity({ seed: seedInput.valueAsNumber });
  } catch (error) {
    stats.value = error instanceof Error ? error.message : String(error);
    return;
  }
  const elapsed = performance.now() - started;
  show(mesh);
  stats.value = `${String(mesh.materialIds.length)} triangles, generated in ${elapsed.toFixed(1)} ms`;
};

let camera: OrbitCamera = {
  target: vec3(0, 0.2, 0),
  radius: 30,
  yaw: 0.35,
  pitch: 0.55,
  fovY: (40 * Math.PI) / 180,
};
let mode: NavigationMode = "orbit";
modeSelect.addEventListener("change", () => {
  const next = NAVIGATION_MODES.find((name) => name === modeSelect.value);
  if (next !== undefined) mode = next;
});
bindCameraInput(
  canvas,
  (transform) => {
    camera = transform(camera);
  },
  () => mode,
  { dollyRange: { min: 4, max: 80 } },
);

const draw = (): void => {
  const scale = window.devicePixelRatio;
  const width = Math.round(canvas.clientWidth * scale);
  const height = Math.round(canvas.clientHeight * scale);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  gl.viewport(0, 0, width, height);
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0.78, 0.86, 0.95, 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.uniformMatrix4fv(
    viewProjectionLocation,
    false,
    viewProjection(camera, width / height),
  );
  gl.drawArrays(gl.TRIANGLES, 0, vertexCount);
  requestAnimationFrame(draw);
};

form.addEventListener("submit", (event) => {
  event.preventDefault();
  regenerate();
});
regenerate();
draw();
