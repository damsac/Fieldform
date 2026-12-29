import * as THREE from "three";
import type { MaterialId } from "../engine/types";
import { mapsFor, type LookId } from "./textures";

const HARDWARE = /latch|handle|hinge|rail|hook|fastener|screw|bolt|rivet|hasp/i;

function isRawMetal(hex: string): boolean {
  const raw = hex.replace("#", "");
  const n = parseInt(raw.length === 3 ? raw.split("").map((c) => c + c).join("") : raw, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max > 140 && max - min < 36;
}

export function lookFor(material: MaterialId, color: string, partId: string, partName: string): LookId {
  if (HARDWARE.test(partId + " " + partName)) return "steel";
  if (material === "alu_5052") return isRawMetal(color) ? "brushed" : "powder";
  if (material === "ti_gr5") return "titanium";
  if (material === "birch_plywood") return "birch";
  if (material === "hdpe") return "hdpe";
  if (material === "xpac_vx21" || material === "ultra_200x") return "xpac";
  if (material === "waxed_canvas") return "canvas";
  if (material === "cordura_1000d") return "fabric";
  if (material === "tpu") return "tpu";
  return "nylon";
}

export function makeMaterial(look: LookId, color: string, selected: boolean, textureSize: number): THREE.MeshPhysicalMaterial {
  const maps = mapsFor(look, look === "steel" ? "#C5C8CC" : color, textureSize);
  const metal = look === "brushed" || look === "titanium" || look === "steel";
  const material = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: maps.map,
    normalMap: maps.normalMap,
    roughnessMap: maps.roughnessMap,
    metalness: metal ? (look === "titanium" ? 0.86 : 0.94) : 0.02,
    roughness: metal ? 0.28 : look === "powder" ? 0.46 : look === "hdpe" || look === "nylon" ? 0.62 : 0.84,
    normalScale: new THREE.Vector2(look === "fabric" || look === "xpac" || look === "canvas" ? 0.7 : 0.45, look === "fabric" || look === "xpac" || look === "canvas" ? 0.7 : 0.45),
    anisotropy: look === "brushed" || look === "titanium" ? 0.72 : look === "steel" ? 0.35 : 0,
    anisotropyRotation: 0,
    clearcoat: look === "powder" ? 0.18 : look === "hdpe" ? 0.08 : 0,
    clearcoatRoughness: 0.4,
    sheen: look === "fabric" || look === "canvas" || look === "xpac" ? 0.35 : 0,
    sheenRoughness: 0.7,
    sheenColor: new THREE.Color(color),
    envMapIntensity: metal ? 1.15 : 0.85,
  });
  if (selected) {
    material.emissive = new THREE.Color("#1d3a28");
    material.emissiveIntensity = 0.38;
  }
  return material;
}
