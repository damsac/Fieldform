import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import type { BuiltMesh, GeometryRecipe, MaterialId } from "./engine/types";
import { textOf } from "./text";

interface StudioProps {
  mesh: BuiltMesh | null;
  recipe: GeometryRecipe | null;
  selectedPart: string | null;
  onSelectPart: (partId: string | null) => void;
}

function materialLook(id: MaterialId | undefined, hex: string): THREE.MeshStandardMaterial {
  const color = new THREE.Color(hex);
  if (id === "birch_plywood") {
    return new THREE.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0.02 });
  }
  if (id === "alu_5052" || id === "ti_gr5") {
    return new THREE.MeshStandardMaterial({ color, roughness: 0.32, metalness: 0.82 });
  }
  if (id === "hdpe") {
    return new THREE.MeshStandardMaterial({ color, roughness: 0.48, metalness: 0.04 });
  }
  if (id === "ultra_200x" || id === "xpac_vx21" || id === "cordura_1000d" || id === "waxed_canvas") {
    return new THREE.MeshStandardMaterial({ color, roughness: 0.88, metalness: 0.0 });
  }
  if (id === "tpu") {
    return new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.02 });
  }
  return new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.04 });
}

function meshToGeometry(mesh: BuiltMesh): { geometry: THREE.BufferGeometry; groups: { partId: string; start: number; count: number; color: string }[] } {
  const positions: number[] = [];
  const groups: { partId: string; start: number; count: number; color: string }[] = [];
  let current: string | null = null;
  let start = 0;
  const usable = mesh.triangles.filter((tri) => typeof tri.partId === "string" && Array.isArray(tri.a) && Array.isArray(tri.b) && Array.isArray(tri.c));
  const sorted = [...usable].sort((a, b) => a.partId.localeCompare(b.partId));
  for (const tri of sorted) {
    if (tri.partId !== current) {
      if (current) groups.push({ partId: current, start, count: positions.length / 3 - start, color: groupsColor(sorted, current) });
      current = tri.partId;
      start = positions.length / 3;
    }
    positions.push(...tri.a, ...tri.b, ...tri.c);
  }
  if (current) groups.push({ partId: current, start, count: positions.length / 3 - start, color: groupsColor(sorted, current) });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return { geometry, groups };
}

function groupsColor(tris: BuiltMesh["triangles"], partId: string): string {
  return tris.find((tri) => tri.partId === partId)?.colorHex ?? "#cccccc";
}

export default function Studio({ mesh, recipe, selectedPart, onSelectPart }: StudioProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [viewError, setViewError] = useState("");
  const stateRef = useRef({
    yaw: 0.72,
    pitch: 0.48,
    zoom: 1,
    dragging: false,
    lastX: 0,
    lastY: 0,
    downX: 0,
    downY: 0,
  });
  const threeRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    root: THREE.Group;
    raycaster: THREE.Raycaster;
    pointer: THREE.Vector2;
    target: THREE.Vector3;
    fitDist: number;
  } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    } catch {
      setViewError("The 3D studio view could not start in this browser.");
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#eef1f5");

    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
    camera.up.set(0, 0, 1);

    const hemi = new THREE.HemisphereLight("#ffffff", "#c5c0b6", 1.25);
    scene.add(hemi);
    const key = new THREE.DirectionalLight("#fff7ea", 1.55);
    key.position.set(-2.4, -3.2, 4.6);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 20;
    scene.add(key);
    const fill = new THREE.DirectionalLight("#dbe7ff", 0.35);
    fill.position.set(3, 2, 2);
    scene.add(fill);

    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(8, 48),
      new THREE.ShadowMaterial({ opacity: 0.18 }),
    );
    ground.receiveShadow = true;
    scene.add(ground);

    const root = new THREE.Group();
    scene.add(root);

    threeRef.current = {
      renderer,
      scene,
      camera,
      root,
      raycaster: new THREE.Raycaster(),
      pointer: new THREE.Vector2(),
      target: new THREE.Vector3(0, 0, 0.8),
      fitDist: 4.8,
    };

    const resize = () => {
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(wrap);

    let raf = 0;
    const tick = () => {
      const state = stateRef.current;
      const ctxNow = threeRef.current;
      const dist = (ctxNow?.fitDist ?? 4.8) / state.zoom;
      const target = ctxNow?.target ?? new THREE.Vector3(0, 0, 0.8);
      camera.position.set(
        target.x + Math.cos(state.yaw) * Math.cos(state.pitch) * dist,
        target.y + Math.sin(state.yaw) * Math.cos(state.pitch) * dist,
        target.z + Math.sin(state.pitch) * dist,
      );
      camera.lookAt(target);
      try {
        renderer.render(scene, camera);
      } catch {
        setViewError("The 3D studio view could not draw this design.");
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    tick();

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      renderer.dispose();
      threeRef.current = null;
    };
  }, []);

  useEffect(() => {
    const ctx = threeRef.current;
    if (!ctx) return;
    while (ctx.root.children.length) {
      const child = ctx.root.children.pop();
      if (child) {
        ctx.root.remove(child);
        child.traverse((obj) => {
          const meshObj = obj as THREE.Mesh;
          meshObj.geometry?.dispose();
          const mat = meshObj.material;
          if (Array.isArray(mat)) mat.forEach((item) => item.dispose());
          else mat?.dispose();
        });
      }
    }
    if (!mesh || !recipe) return;
    try {
      const { geometry, groups } = meshToGeometry(mesh);
      const center = new THREE.Vector3(
        (mesh.bounds.min[0] + mesh.bounds.max[0]) / 2,
        (mesh.bounds.min[1] + mesh.bounds.max[1]) / 2,
        (mesh.bounds.min[2] + mesh.bounds.max[2]) / 2,
      );
      const size = Math.max(
        mesh.bounds.max[0] - mesh.bounds.min[0],
        mesh.bounds.max[1] - mesh.bounds.min[1],
        mesh.bounds.max[2] - mesh.bounds.min[2],
        1,
      );
      const scale = 2.15 / size;
      for (const group of groups) {
        const geom = geometry.clone();
        geom.setDrawRange(group.start, group.count);
        const selected = selectedPart === group.partId;
        const material = materialLook(recipe.material, group.color);
        if (selected) {
          material.emissive = new THREE.Color(group.color);
          material.emissiveIntensity = 0.22;
        }
        const partMesh = new THREE.Mesh(geom, material);
        partMesh.castShadow = true;
        partMesh.receiveShadow = true;
        partMesh.userData.partId = group.partId;
        ctx.root.add(partMesh);
      }
      ctx.root.scale.setScalar(scale);
      ctx.root.position.set(-center.x * scale, -center.y * scale, -mesh.bounds.min[2] * scale);
      const fitted = new THREE.Box3().setFromObject(ctx.root);
      const fittedSize = fitted.getSize(new THREE.Vector3());
      ctx.target.copy(fitted.getCenter(new THREE.Vector3()));
      const radius = Math.max(fittedSize.length() / 2, 0.6);
      ctx.fitDist = (radius / Math.sin((ctx.camera.fov * Math.PI) / 360)) * 1.35;
      geometry.dispose();
      setViewError("");
    } catch (error) {
      setViewError(error instanceof Error ? error.message : "The 3D studio view could not draw this design.");
    }
  }, [mesh, recipe, selectedPart]);

  const pick = (clientX: number, clientY: number) => {
    const ctx = threeRef.current;
    const canvas = canvasRef.current;
    if (!ctx || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    ctx.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ctx.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    ctx.raycaster.setFromCamera(ctx.pointer, ctx.camera);
    const hits = ctx.raycaster.intersectObjects(ctx.root.children, false);
    const partId = hits[0]?.object.userData.partId as string | undefined;
    onSelectPart(partId ?? null);
  };

  return (
    <div className="ff-stage" ref={wrapRef}>
      <canvas
        ref={canvasRef}
        onPointerDown={(event) => {
          const state = stateRef.current;
          state.dragging = true;
          state.lastX = event.clientX;
          state.lastY = event.clientY;
          state.downX = event.clientX;
          state.downY = event.clientY;
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const state = stateRef.current;
          if (!state.dragging) return;
          state.yaw += (event.clientX - state.lastX) * 0.008;
          state.pitch = Math.max(0.12, Math.min(1.2, state.pitch + (event.clientY - state.lastY) * 0.006));
          state.lastX = event.clientX;
          state.lastY = event.clientY;
        }}
        onPointerUp={(event) => {
          const state = stateRef.current;
          const moved = Math.hypot(event.clientX - state.downX, event.clientY - state.downY);
          state.dragging = false;
          if (moved < 6) pick(event.clientX, event.clientY);
        }}
      />
      {textOf(viewError) && <div className="ff-stage-error">{textOf(viewError)}</div>}
      <div className="ff-stage-hint">{mesh ? "Drag to rotate · Click a part to edit" : "Describe a piece and press Design"}</div>
      <div className="ff-stage-ctrls">
        <button type="button" onClick={() => { stateRef.current.zoom = Math.max(0.7, stateRef.current.zoom - 0.12); }}>-</button>
        <button type="button" onClick={() => { stateRef.current.zoom = Math.min(1.8, stateRef.current.zoom + 0.12); }}>+</button>
        <button
          type="button"
          onClick={() => {
            stateRef.current.yaw = 0.72;
            stateRef.current.pitch = 0.48;
            stateRef.current.zoom = 1;
          }}
        >
          Reset
        </button>
      </div>
    </div>
  );
}
