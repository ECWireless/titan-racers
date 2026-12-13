// Bakes the orchard's apple-tree cards from its apple tree
// (apple-tree-geometry.ts): two trees,
// grown from different seeds, each seen from one side, side by side into a
// colour image and a shape image (view-space normal x and y, and leaf
// coverage) that the orchard's cards draw from.
//
//   pnpm exec tsx scripts/bake-apple-tree.ts
//
// Writes apple-tree-colour.jpg, apple-tree-shape.png, and apple-tree.json
// into src/game/course/tree-textures/.
import { createReadStream } from "node:fs";
import { constants, deflateSync } from "node:zlib";
import { writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createRequire } from "node:module";
import path from "node:path";

import { chromium } from "@playwright/test";

import { buildAppleTree } from "./apple-tree-geometry";

const SEEDS = [7, 12];
// Each tree's square in the images, in pixels.
const SIZE = 512;
// Rendered larger, then scaled down, so leaves blend into soft coverage.
const RENDER = 1536;
// Empty margin below the tree's foot, as a share of the image.
const FOOT = 0.02;
const OUTPUT = path.resolve(__dirname, "../src/game/course/tree-textures");

const PAGE = /* html */ `<!doctype html><html><body><script type="module">
import * as pc from "/pc/playcanvas.mjs";

const VS = \`
attribute vec3 aPosition;
attribute vec3 aNormal;
attribute vec2 aUv;
attribute vec4 aColor;
uniform mat4 matrix_model;
uniform mat4 matrix_viewProjection;
uniform mat3 matrix_normal;
varying vec3 vNormal;
varying vec3 vPosition;
varying vec2 vUv;
varying vec3 vColor;
void main(void) {
  vNormal = matrix_normal * aNormal;
  vUv = aUv;
  vColor = aColor.rgb;
  vPosition = aPosition;
  gl_Position = matrix_viewProjection * matrix_model * vec4(aPosition, 1.0);
}\`;
// Colour in sRGB, or the view-space normal facing the camera, both opaque.
// Bark is brown-grey, furrowed lengthwise in lighter and darker tones; a
// leaf seen from below shows its paler, downy underside.
const FS = \`
uniform float uBark;
uniform float uLeaves;
uniform float uNormals;
varying vec3 vNormal;
varying vec2 vUv;
varying vec3 vColor;
varying vec3 vPosition;
float hash(vec3 p) {
  return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453);
}
float noise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
void main(void) {
  vec3 normal = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  if (normal.z < 0.0) normal = -normal;
  vec3 albedo = vColor;
  if (uBark > 0.5) {
    vec3 p = vPosition * vec3(36.0, 6.0, 36.0);
    float tone = 0.45 + 0.7 * noise(p) * noise(p * 0.5 + 3.0) + 0.35 * noise(vPosition * 9.0);
    albedo = vec3(0.085, 0.07, 0.054) * tone * mix(vec3(1.0), vec3(0.9, 0.97, 1.08), noise(vPosition * 3.0 + 7.0));
  }
  if (uLeaves > 0.5 && !gl_FrontFacing) albedo = mix(albedo * 1.5, vec3(dot(albedo, vec3(0.3, 0.6, 0.1))) * 1.6, 0.35);
  gl_FragColor = uNormals > 0.5
    ? vec4(normal * 0.5 + 0.5, 1.0)
    : vec4(pow(albedo, vec3(1.0 / 2.2)), 1.0);
}\`;

const canvas = document.createElement("canvas");
canvas.width = canvas.height = ${RENDER};
document.body.appendChild(canvas);
const app = new pc.Application(canvas, {
  graphicsDeviceOptions: { alpha: true, antialias: true, preserveDrawingBuffer: true },
});
app.setCanvasResolution(pc.RESOLUTION_FIXED, ${RENDER}, ${RENDER});
app.start();
const material = new pc.ShaderMaterial({
  attributes: { aColor: pc.SEMANTIC_COLOR, aNormal: pc.SEMANTIC_NORMAL, aPosition: pc.SEMANTIC_POSITION, aUv: pc.SEMANTIC_TEXCOORD0 },
  fragmentGLSL: FS,
  uniqueName: "bake",
  vertexGLSL: VS,
});
material.cull = pc.CULLFACE_NONE;
const camera = new pc.Entity();
camera.addComponent("camera", {
  clearColor: new pc.Color(0, 0, 0, 0),
  farClip: 100,
  nearClip: 0.1,
  projection: pc.PROJECTION_ORTHOGRAPHIC,
});
app.root.addChild(camera);

function dilate(pixels, covered, width, height, rest, passes) {
  let filled = covered.slice();
  for (let pass = 0; pass < passes; pass++) {
    const next = filled.slice();
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const t = y * width + x;
      if (filled[t]) continue;
      let r = 0, g = 0, b = 0, n = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height || !filled[ny * width + nx]) continue;
        const j = (ny * width + nx) * 4;
        r += pixels[j]; g += pixels[j + 1]; b += pixels[j + 2]; n++;
      }
      if (!n) continue;
      pixels[t * 4] = r / n; pixels[t * 4 + 1] = g / n; pixels[t * 4 + 2] = b / n;
      next[t] = 1;
    }
    filled = next;
  }
  for (let t = 0; t < filled.length; t++) {
    if (filled[t]) continue;
    for (let k = 0; k < 3; k++) pixels[t * 4 + k] = rest[k];
  }
}

// Each tree in turn, at one scale, into its square of the images.
window.bake = async (trees, size) => {
  let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const tree of trees) for (const data of Object.values(tree.meshes)) {
    for (let i = 0; i < data.positions.length; i += 3) for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], data.positions[i + k]); max[k] = Math.max(max[k], data.positions[i + k]);
    }
  }
  const height = max[1];
  const reach = Math.max(-min[0], max[0], -min[2], max[2]);
  const span = Math.max(height, 2 * reach) * 1.04;
  camera.camera.orthoHeight = span / 2;
  camera.setLocalPosition(0, span / 2 - ${FOOT} * span, 50);
  const width = size * trees.length;
  const sheets = [0, 1].map(() => {
    const out = document.createElement("canvas");
    out.width = width;
    out.height = size;
    const context = out.getContext("2d", { willReadFrequently: true });
    context.imageSmoothingQuality = "high";
    return context;
  });
  trees.forEach((tree, index) => {
    const root = new pc.Entity();
    app.root.addChild(root);
    const instances = Object.entries(tree.meshes).filter(([, data]) => data.indices.length).map(([finish, data]) => {
    const mesh = new pc.Mesh(app.graphicsDevice);
    mesh.setPositions(data.positions);
    mesh.setNormals(data.normals);
    mesh.setUvs(0, data.uvs);
    mesh.setColors(data.colors);
    mesh.setIndices(data.indices);
      mesh.update();
      const instance = new pc.MeshInstance(mesh, material);
      // Leaves and apples carry their colour per vertex; bark's is drawn.
      instance.setParameter("uBark", finish === "bark" ? 1 : 0);
      instance.setParameter("uLeaves", finish === "leaves" ? 1 : 0);
      return instance;
    });
    const entity = new pc.Entity();
    entity.addComponent("render", { meshInstances: instances });
    root.addChild(entity);
    [0, 1].forEach((pass) => {
      instances.forEach((instance) => instance.setParameter("uNormals", pass));
      app.render();
      sheets[pass].drawImage(canvas, index * size, 0, size, size);
    });
    root.destroy();
  });
  const passes = sheets.map((context) => context.getImageData(0, 0, width, size));
  const [c, s] = passes.map((pass) => pass.data);
  const covered = new Uint8Array(width * size);
  let sum = [0, 0, 0], weight = 0;
  for (let t = 0; t < covered.length; t++) {
    const a = c[t * 4 + 3] / 255;
    // Dilate from well-covered texels: faint edges' colours are noisy.
    covered[t] = a > 0.25 ? 1 : 0;
    for (let k = 0; k < 3; k++) sum[k] += a * Math.pow(c[t * 4 + k] / 255, 2.2);
    weight += a;
  }
  const mean = sum.map((value) => 255 * Math.pow(value / weight, 1 / 2.2));
  // Colour bleeds far, for mipmaps; normals only a little, as flat normals
  // beyond keep the image small.
  dilate(c, covered, width, size, mean, 8);
  dilate(s, covered, width, size, [128, 128, 255], 2);
  // Normals in 32 steps light a card as well as in 256, and compress far
  // smaller.
  for (let t = 0; t < covered.length; t++) {
    for (let k = 0; k < 2; k++) s[t * 4 + k] = Math.min(255, Math.round(s[t * 4 + k] / 8) * 8);
    s[t * 4 + 2] = c[t * 4 + 3];
    c[t * 4 + 3] = s[t * 4 + 3] = 255;
  }
  const encode = (pixels, type) => {
    const out = document.createElement("canvas");
    out.width = width;
    out.height = size;
    out.getContext("2d").putImageData(pixels, 0, 0);
    return out.toDataURL(type, 0.92);
  };
  // The highest row any leaf covers, as a share of the image from its top:
  // the cards stop there.
  let top = 0;
  while (top < size && !covered.subarray(top * width, (top + 1) * width).some(Boolean)) top++;
  // The shape image goes back as raw RGB, for a smaller PNG than a canvas
  // writes (it always keeps alpha).
  const rgb = new Uint8Array(width * size * 3);
  for (let t = 0; t < width * size; t++) for (let k = 0; k < 3; k++) rgb[t * 3 + k] = s[t * 4 + k];
  let binary = "";
  for (let k = 0; k < rgb.length; k += 0x8000) binary += String.fromCharCode(...rgb.subarray(k, k + 0x8000));
  return {
    colour: encode(passes[0], "image/jpeg"),
    height,
    shape: btoa(binary),
    span,
    // Two texels' margin, for filtering.
    top: Math.max(0, top - 2) / size,
    width,
  };
};
window.ready = true;
</script></body></html>`;

/**
 * An RGB PNG, every row Paeth-filtered and deflated at level 9 as filtered
 * data: the smallest of the plain choices for these images.
 */
function encodePng(rgb: Uint8Array, width: number, height: number) {
  const stride = width * 3;
  const rows: Buffer[] = [];
  for (let y = 0; y < height; y++) {
    const out = Buffer.alloc(stride + 1);
    out[0] = 4;
    for (let x = 0; x < stride; x++) {
      const at = y * stride + x;
      const a = x >= 3 ? rgb[at - 3]! : 0;
      const b = y ? rgb[at - stride]! : 0;
      const c = x >= 3 && y ? rgb[at - stride - 3]! : 0;
      const p = a + b - c;
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
      out[x + 1] = (rgb[at]! - (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 0xff;
    }
    rows.push(out);
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    let crc = 0xffffffff;
    for (const byte of body) crc = crcTable[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.concat(rows), { level: 9, memLevel: 9, strategy: constants.Z_FILTERED })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

async function main() {
  const engine = path.join(
    path.dirname(createRequire(__filename).resolve("playcanvas")),
    "playcanvas.mjs",
  );
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (url.pathname === "/") {
      response.setHeader("content-type", "text/html");
      return response.end(PAGE);
    }
    const file = url.pathname === "/pc/playcanvas.mjs" ? engine : null;
    if (!file) {
      response.statusCode = 404;
      return response.end();
    }
    if (file.endsWith(".mjs")) response.setHeader("content-type", "text/javascript");
    createReadStream(file)
      .on("error", () => {
        response.statusCode = 404;
        response.end();
      })
      .pipe(response);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const browser = await chromium.launch({
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage();
    page.on("console", (message) => console.error(message.text()));
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.waitForFunction("window.ready === true");
    const trees = SEEDS.map((seed) => ({ meshes: buildAppleTree(seed).meshes }));
    const result = (await page.evaluate(
      `window.bake(${JSON.stringify(trees)}, ${SIZE})`,
    )) as { colour: string; height: number; shape: string; span: number; top: number; width: number };
    await writeFile(path.join(OUTPUT, "apple-tree-colour.jpg"), Buffer.from(result.colour.split(",")[1]!, "base64"));
    await writeFile(
      path.join(OUTPUT, "apple-tree-shape.png"),
      encodePng(new Uint8Array(Buffer.from(result.shape, "base64")), result.width, SIZE),
    );
    await writeFile(
      path.join(OUTPUT, "apple-tree.json"),
      `${JSON.stringify(
        {
          // The foot's height in the image, as a share of it.
          foot: FOOT,
          seeds: SEEDS,
          // Each tree's square's side, in metres; the trees stand side by side.
          span: Number(result.span.toFixed(3)),
          // The highest leaf's row, as a share of the image from its top.
          top: Number(result.top.toFixed(4)),
        },
        null,
        2,
      )}\n`,
    );
    console.error(`baked: ${result.height.toFixed(2)} m high, ${result.span.toFixed(2)} m span`);
  } finally {
    await browser.close();
    server.close();
  }
}

void main();
