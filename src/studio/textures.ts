import * as THREE from "three";

export type LookId =
  | "nylon"
  | "tpu"
  | "brushed"
  | "titanium"
  | "powder"
  | "birch"
  | "birchEdge"
  | "hdpe"
  | "fabric"
  | "xpac"
  | "canvas"
  | "steel";

interface Maps {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

const cache = new Map<string, Maps>();

function hash(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function noise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy);
  const b = hash(ix + 1, iy);
  const c = hash(ix, iy + 1);
  const d = hash(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number): number {
  return noise(x, y) * 0.55 + noise(x * 2.1, y * 2.1) * 0.3 + noise(x * 4.3, y * 4.3) * 0.15;
}

function hexRgb(hex: string): [number, number, number] {
  const raw = hex.replace("#", "");
  const n = parseInt(raw.length === 3 ? raw.split("").map((c) => c + c).join("") : raw, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function canvasTexture(canvas: HTMLCanvasElement, color: boolean): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function paint(
  size: number,
  color: string,
  look: LookId,
): { albedo: HTMLCanvasElement; height: Float32Array; rough: Float32Array } {
  const albedo = document.createElement("canvas");
  albedo.width = size;
  albedo.height = size;
  const ctx = albedo.getContext("2d");
  if (!ctx) throw new Error("The studio could not create material textures.");
  const image = ctx.createImageData(size, size);
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);
  const [br, bg, bb] = hexRgb(color);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      let shade = 1;
      let h = 0.5;
      let r = 0.55;
      if (look === "birch") {
        const warp = fbm(u * 3.2, v * 1.4) * 2.4;
        const grain = Math.sin((u * 18 + warp) * Math.PI * 2) * 0.5 + 0.5;
        const fine = fbm(u * 42, v * 9);
        shade = 0.78 + grain * 0.22 + (fine - 0.5) * 0.1;
        h = 0.45 + grain * 0.18 + fine * 0.08;
        r = 0.48 + (1 - grain) * 0.16;
      } else if (look === "birchEdge") {
        const ply = Math.floor(v * 14);
        const band = ply % 2 === 0 ? 0.94 : 1.02;
        const glue = Math.abs((v * 14) % 1 - 0.5) < 0.05 ? 0.86 : 1;
        shade = band * glue;
        h = 0.42 + (ply % 2) * 0.12;
        r = 0.58;
      } else if (look === "brushed" || look === "titanium" || look === "steel") {
        const streak = fbm(u * 2.2, v * 48);
        const scratch = noise(u * 8, v * 90);
        shade = 0.9 + streak * 0.14 + (scratch - 0.5) * 0.05;
        h = 0.5 + (streak - 0.5) * 0.25;
        r = look === "steel" ? 0.22 + streak * 0.12 : 0.18 + streak * 0.16;
      } else if (look === "powder") {
        const peel = fbm(u * 28, v * 28);
        shade = 0.94 + peel * 0.08;
        h = peel;
        r = 0.42 + peel * 0.12;
      } else if (look === "hdpe" || look === "nylon" || look === "tpu") {
        const pebble = fbm(u * 36, v * 36);
        shade = 0.93 + pebble * 0.1;
        h = pebble;
        r = look === "tpu" ? 0.46 + pebble * 0.1 : 0.58 + pebble * 0.12;
      } else if (look === "xpac") {
        const grid = Math.max(Math.abs(Math.sin(u * Math.PI * 28)), Math.abs(Math.sin(v * Math.PI * 28)));
        const fiber = fbm(u * 50, v * 50);
        shade = 0.88 + grid * 0.1 + fiber * 0.05;
        h = 0.4 + grid * 0.35;
        r = 0.62 + (1 - grid) * 0.12;
      } else if (look === "canvas") {
        const weave = (Math.sin(u * Math.PI * 36) * Math.sin(v * Math.PI * 36) + 1) * 0.5;
        shade = 0.86 + weave * 0.16;
        h = weave;
        r = 0.78;
      } else {
        const weaveU = Math.abs(Math.sin(u * Math.PI * 42));
        const weaveV = Math.abs(Math.sin(v * Math.PI * 42));
        const weave = Math.max(weaveU, weaveV);
        shade = 0.84 + weave * 0.18;
        h = 0.35 + weave * 0.4;
        r = 0.8 + (1 - weave) * 0.08;
      }
      const i = y * size + x;
      height[i] = h;
      rough[i] = r;
      const o = i * 4;
      image.data[o] = Math.max(0, Math.min(255, br * shade));
      image.data[o + 1] = Math.max(0, Math.min(255, bg * shade));
      image.data[o + 2] = Math.max(0, Math.min(255, bb * shade));
      image.data[o + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return { albedo, height, rough };
}

function normalCanvas(height: Float32Array, size: number, strength: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("The studio could not create material textures.");
  const image = ctx.createImageData(size, size);
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1;
      const len = Math.hypot(nx, ny, nz) || 1;
      const o = (y * size + x) * 4;
      image.data[o] = ((nx / len) * 0.5 + 0.5) * 255;
      image.data[o + 1] = ((ny / len) * 0.5 + 0.5) * 255;
      image.data[o + 2] = ((nz / len) * 0.5 + 0.5) * 255;
      image.data[o + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

function roughCanvas(rough: Float32Array, size: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("The studio could not create material textures.");
  const image = ctx.createImageData(size, size);
  for (let i = 0; i < rough.length; i++) {
    const v = Math.max(0, Math.min(255, rough[i] * 255));
    image.data[i * 4] = v;
    image.data[i * 4 + 1] = v;
    image.data[i * 4 + 2] = v;
    image.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

export function mapsFor(look: LookId, color: string, size: number): Maps {
  const key = look + ":" + color + ":" + size;
  const hit = cache.get(key);
  if (hit) return hit;
  const painted = paint(size, color, look);
  const strength = look === "fabric" || look === "xpac" || look === "canvas" ? 4.2 : look === "birch" || look === "birchEdge" ? 2.4 : 1.6;
  const maps = {
    map: canvasTexture(painted.albedo, true),
    normalMap: canvasTexture(normalCanvas(painted.height, size, strength), false),
    roughnessMap: canvasTexture(roughCanvas(painted.rough, size), false),
  };
  cache.set(key, maps);
  return maps;
}
