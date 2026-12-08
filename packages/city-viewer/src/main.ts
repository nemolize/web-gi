import { type CityMesh, generateCity } from "@web-gi/city-gen";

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
const upload = (name: string, data: Float32Array): void => {
  const buffer = required(gl.createBuffer(), "buffer");
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  const location = gl.getAttribLocation(program, name);
  gl.enableVertexAttribArray(location);
  gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 0, 0);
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
  const mesh = generateCity({ seed: seedInput.valueAsNumber });
  const elapsed = performance.now() - started;
  show(mesh);
  stats.value = `${String(mesh.materialIds.length)} triangles, generated in ${elapsed.toFixed(1)} ms`;
};

const view = { yaw: 0.35, pitch: 0.55, radius: 30 };
canvas.addEventListener("pointermove", (event) => {
  if (event.buttons === 0) return;
  view.yaw -= event.movementX * 0.005;
  view.pitch = Math.min(
    1.5,
    Math.max(0.05, view.pitch + event.movementY * 0.005),
  );
});
canvas.addEventListener(
  "wheel",
  (event) => {
    event.preventDefault();
    view.radius = Math.min(
      80,
      Math.max(4, view.radius * Math.exp(event.deltaY * 0.001)),
    );
  },
  { passive: false },
);

const normalise = (v: readonly number[]): number[] => {
  const length = Math.hypot(...v);
  return v.map((c) => c / length);
};

const viewProjection = (aspect: number): Float32Array => {
  const cosPitch = Math.cos(view.pitch);
  const eye = [
    Math.sin(view.yaw) * cosPitch * view.radius,
    Math.sin(view.pitch) * view.radius,
    Math.cos(view.yaw) * cosPitch * view.radius,
  ];
  const [fx = 0, fy = 0, fz = 0] = normalise(eye.map((c) => -c));
  const [sx = 0, sy = 0, sz = 0] = normalise([-fz, 0, fx]);
  const ux = sy * fz - sz * fy;
  const uy = sz * fx - sx * fz;
  const uz = sx * fy - sy * fx;
  const [ex = 0, ey = 0, ez = 0] = eye;
  const near = 0.1;
  const far = 200;
  const f = 1 / Math.tan(0.4);
  const depth = (far + near) / (near - far);
  const m = new Float32Array(16);
  m.set([
    (f / aspect) * sx,
    f * ux,
    depth * -fx,
    fx,
    (f / aspect) * sy,
    f * uy,
    depth * -fy,
    fy,
    (f / aspect) * sz,
    f * uz,
    depth * -fz,
    fz,
    -(f / aspect) * (sx * ex + sy * ey + sz * ez),
    -f * (ux * ex + uy * ey + uz * ez),
    depth * (fx * ex + fy * ey + fz * ez) + (2 * far * near) / (near - far),
    -(fx * ex + fy * ey + fz * ez),
  ]);
  return m;
};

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
    viewProjection(width / height),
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
