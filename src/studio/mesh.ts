import * as THREE from "three";
import type { BuiltMesh } from "../engine/types";

export interface PartDraw {
  partId: string;
  partName: string;
  color: string;
  face: THREE.BufferGeometry;
  edge: THREE.BufferGeometry | null;
}

function faceNormal(a: number[], b: number[], c: number[]): [number, number, number] {
  const abx = b[0] - a[0];
  const aby = b[1] - a[1];
  const abz = b[2] - a[2];
  const acx = c[0] - a[0];
  const acy = c[1] - a[1];
  const acz = c[2] - a[2];
  const nx = aby * acz - abz * acy;
  const ny = abz * acx - abx * acz;
  const nz = abx * acy - aby * acx;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

function keyOf(p: number[]): string {
  return p[0].toFixed(3) + "," + p[1].toFixed(3) + "," + p[2].toFixed(3);
}

function projectUv(p: number[], n: [number, number, number]): [number, number] {
  const ax = Math.abs(n[0]);
  const ay = Math.abs(n[1]);
  const az = Math.abs(n[2]);
  if (az >= ax && az >= ay) return [p[0] / 180, p[1] / 180];
  if (ax >= ay) return [p[1] / 180, p[2] / 180];
  return [p[0] / 180, p[2] / 180];
}

function geometryFrom(tris: { a: number[]; b: number[]; c: number[]; n: [number, number, number] }[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const buckets = new Map<string, [number, number, number][]>();
  for (const tri of tris) {
    for (const p of [tri.a, tri.b, tri.c]) {
      const key = keyOf(p);
      const list = buckets.get(key) ?? [];
      list.push(tri.n);
      buckets.set(key, list);
    }
  }
  const crease = Math.cos((42 * Math.PI) / 180);
  for (const tri of tris) {
    for (const p of [tri.a, tri.b, tri.c]) {
      const nearby = buckets.get(keyOf(p)) ?? [tri.n];
      let nx = 0;
      let ny = 0;
      let nz = 0;
      for (const other of nearby) {
        if (other[0] * tri.n[0] + other[1] * tri.n[1] + other[2] * tri.n[2] >= crease) {
          nx += other[0];
          ny += other[1];
          nz += other[2];
        }
      }
      const len = Math.hypot(nx, ny, nz) || 1;
      positions.push(p[0], p[1], p[2]);
      normals.push(nx / len, ny / len, nz / len);
      const uv = projectUv(p, tri.n);
      uvs.push(uv[0], uv[1]);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  const index = Array.from({ length: positions.length / 3 }, (_, i) => i);
  geometry.setIndex(index);
  geometry.computeTangents();
  return geometry;
}

export function partsFromMesh(mesh: BuiltMesh, splitEdges: boolean): PartDraw[] {
  const groups = new Map<string, BuiltMesh["triangles"]>();
  for (const tri of mesh.triangles) {
    if (typeof tri.partId !== "string") continue;
    const list = groups.get(tri.partId) ?? [];
    list.push(tri);
    groups.set(tri.partId, list);
  }
  const parts: PartDraw[] = [];
  for (const [partId, tris] of groups) {
    const faces: { a: number[]; b: number[]; c: number[]; n: [number, number, number] }[] = [];
    const edges: { a: number[]; b: number[]; c: number[]; n: [number, number, number] }[] = [];
    for (const tri of tris) {
      const n = faceNormal(tri.a, tri.b, tri.c);
      const item = { a: tri.a, b: tri.b, c: tri.c, n };
      if (splitEdges && Math.abs(n[2]) < 0.55) edges.push(item);
      else faces.push(item);
    }
    parts.push({
      partId,
      partName: tris[0]?.partName ?? partId,
      color: tris[0]?.colorHex ?? "#cccccc",
      face: geometryFrom(faces.length ? faces : edges),
      edge: splitEdges && faces.length && edges.length ? geometryFrom(edges) : null,
    });
  }
  return parts;
}
