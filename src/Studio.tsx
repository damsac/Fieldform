import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import type { BuiltMesh, GeometryRecipe, MaterialId } from "./engine/types";
import { textOf } from "./text";

interface StudioProps {
  mesh: BuiltMesh | null;
  recipe: GeometryRecipe | null;
  selectedPart: string | null;
  onSelectPart: (partId: string | null) => void;
  designing?: boolean;
  designStep?: number;
}

const DESIGN_STEPS = ["Reading your idea", "Shaping parts", "Checking it can be built"];

function materialParams(id: MaterialId | undefined): { roughness: number; metalness: number; look: number } {
  if (id === "alu_5052") return { roughness: 0.22, metalness: 0.94, look: 2 };
  if (id === "ti_gr5") return { roughness: 0.28, metalness: 0.9, look: 2 };
  if (id === "birch_plywood") return { roughness: 0.62, metalness: 0.02, look: 1 };
  if (id === "hdpe") return { roughness: 0.46, metalness: 0.03, look: 0 };
  if (id === "ultra_200x" || id === "xpac_vx21" || id === "cordura_1000d" || id === "waxed_canvas") {
    return { roughness: 0.88, metalness: 0, look: 3 };
  }
  if (id === "tpu") return { roughness: 0.52, metalness: 0.02, look: 0 };
  return { roughness: 0.64, metalness: 0.04, look: 0 };
}

const PBR_VERT = `
varying vec3 vNormal;
varying vec3 vWorld;
varying vec4 vShadowCoord;
uniform mat4 shadowMatrix;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  vShadowCoord = shadowMatrix * world;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const PBR_FRAG = `
varying vec3 vNormal;
varying vec3 vWorld;
varying vec4 vShadowCoord;
uniform vec3 cameraPos;
uniform vec3 albedo;
uniform float roughness;
uniform float metalness;
uniform float selected;
uniform float look;
uniform vec3 keyDir;
uniform vec3 fillDir;
uniform vec3 rimDir;
uniform sampler2D shadowMap;
uniform float shadowEnabled;

float hash21(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise21(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float distributionGGX(float NdotH, float rough) {
  float a = rough * rough;
  float a2 = a * a;
  float d = NdotH * NdotH * (a2 - 1.0) + 1.0;
  return a2 / max(3.14159265 * d * d, 0.0001);
}

float geometrySchlick(float NdotX, float rough) {
  float r = rough + 1.0;
  float k = (r * r) / 8.0;
  return NdotX / max(NdotX * (1.0 - k) + k, 0.0001);
}

vec3 fresnelSchlick(float cosTheta, vec3 F0) {
  return F0 + (1.0 - F0) * pow(1.0 - cosTheta, 5.0);
}

vec3 brdfLight(vec3 N, vec3 V, vec3 L, vec3 radiance, float shadow, vec3 tint, float rough) {
  vec3 H = normalize(V + L);
  float NdotL = max(dot(N, L), 0.0);
  float NdotV = max(dot(N, V), 0.0);
  float NdotH = max(dot(N, H), 0.0);
  float VdotH = max(dot(V, H), 0.0);
  vec3 F0 = mix(vec3(0.04), tint, metalness);
  vec3 F = fresnelSchlick(VdotH, F0);
  float D = distributionGGX(NdotH, max(rough, 0.04));
  float G = geometrySchlick(NdotV, rough) * geometrySchlick(NdotL, rough);
  vec3 spec = (D * G * F) / max(4.0 * NdotV * NdotL, 0.0001);
  vec3 kd = (1.0 - F) * (1.0 - metalness);
  return (kd * tint / 3.14159265 + spec) * radiance * NdotL * shadow;
}

float sampleShadow(vec4 coord) {
  if (shadowEnabled < 0.5) return 1.0;
  vec3 proj = coord.xyz / coord.w;
  proj = proj * 0.5 + 0.5;
  if (proj.x < 0.0 || proj.x > 1.0 || proj.y < 0.0 || proj.y > 1.0 || proj.z > 1.0) return 1.0;
  float bias = 0.0025;
  float shadow = 0.0;
  vec2 texel = vec2(1.0 / 1024.0);
  for (int x = -1; x <= 1; x++) {
    for (int y = -1; y <= 1; y++) {
      float depth = texture2D(shadowMap, proj.xy + vec2(float(x), float(y)) * texel).r;
      shadow += proj.z - bias > depth ? 0.42 : 1.0;
    }
  }
  return shadow / 9.0;
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPos - vWorld);
  float shadow = sampleShadow(vShadowCoord);
  vec3 shaded = albedo;
  float rough = roughness;
  if (look > 0.5 && look < 1.5) {
    float grain = noise21(vWorld.xy * 18.0) * 0.55 + noise21(vWorld.xz * 42.0) * 0.45;
    float rings = 0.5 + 0.5 * sin(vWorld.x * 28.0 + grain * 6.0);
    shaded *= mix(0.82, 1.08, rings);
    float edge = 1.0 - abs(N.z);
    float plies = 0.5 + 0.5 * sin(vWorld.z * 90.0);
    shaded = mix(shaded, shaded * mix(0.72, 1.05, plies), smoothstep(0.35, 0.85, edge));
    rough = mix(roughness, 0.48, 0.25);
  } else if (look > 1.5 && look < 2.5) {
    vec3 brush = normalize(vec3(1.0, 0.15, 0.0));
    float streak = noise21(vec2(dot(vWorld, brush) * 8.0, dot(vWorld, vec3(-brush.y, brush.x, 0.0)) * 70.0));
    shaded *= mix(0.88, 1.08, streak);
    rough = mix(0.16, 0.34, streak);
  } else if (look > 2.5) {
    float weave = abs(sin(vWorld.x * 70.0)) * abs(sin(vWorld.y * 70.0));
    shaded *= mix(0.9, 1.06, weave);
    rough = mix(roughness, 0.78, weave * 0.35);
  }
  float edge = length(fwidth(N));
  shaded *= 1.0 - smoothstep(0.08, 0.45, edge) * 0.18;
  vec3 color = shaded * mix(0.22, 0.10, metalness);
  color += mix(vec3(0.10), shaded, 0.45) * metalness * 0.42;
  color += brdfLight(N, V, normalize(keyDir), vec3(2.55, 2.50, 2.42), shadow, shaded, rough);
  color += brdfLight(N, V, normalize(fillDir), vec3(0.95, 1.02, 1.12), 1.0, shaded, rough);
  color += brdfLight(N, V, normalize(rimDir), vec3(1.05, 1.08, 1.15), 1.0, shaded, rough);
  color += shaded * pow(1.0 - max(dot(N, V), 0.0), 3.0) * 0.12;
  if (selected > 0.5) color = mix(color, color + vec3(0.16, 0.20, 0.14), 0.55);
  color = color / (color + vec3(1.0));
  color = pow(color, vec3(1.0 / 2.2));
  gl_FragColor = vec4(color, 1.0);
}
`;

const DEPTH_VERT = `
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const DEPTH_FRAG = `
void main() {
  gl_FragColor = vec4(vec3(gl_FragCoord.z), 1.0);
}
`;

const SHADOW_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SHADOW_FRAG = `
varying vec2 vUv;
void main() {
  float d = length(vUv - vec2(0.5)) * 2.0;
  float fade = 1.0 - smoothstep(0.0, 1.0, d);
  gl_FragColor = vec4(0.11, 0.14, 0.19, fade * 0.38);
}
`;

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

export default function Studio({ mesh, recipe, selectedPart, onSelectPart, designing = false, designStep = 0 }: StudioProps) {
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
    idleAt: 0,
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
    shadowTarget: THREE.WebGLRenderTarget;
    shadowCamera: THREE.OrthographicCamera;
    depthMaterial: THREE.ShaderMaterial;
    shadowMatrix: THREE.Matrix4;
    ground: THREE.Mesh;
  } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    } catch {
      setViewError("The 3D studio view could not start in this browser.");
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
    camera.up.set(0, 0, 1);

    const shadowTarget = new THREE.WebGLRenderTarget(1024, 1024);
    const shadowCamera = new THREE.OrthographicCamera(-3.2, 3.2, 3.2, -3.2, 0.4, 16);
    shadowCamera.position.set(-2.6, -3.1, 4.8);
    shadowCamera.up.set(0, 0, 1);
    shadowCamera.lookAt(0, 0, 0.6);
    const depthMaterial = new THREE.ShaderMaterial({
      vertexShader: DEPTH_VERT,
      fragmentShader: DEPTH_FRAG,
    });

    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(1.15, 64),
      new THREE.ShaderMaterial({
        vertexShader: SHADOW_VERT,
        fragmentShader: SHADOW_FRAG,
        transparent: true,
        depthWrite: false,
      }),
    );
    ground.rotation.x = 0;
    ground.position.z = 0.002;
    ground.visible = false;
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
      shadowTarget,
      shadowCamera,
      depthMaterial,
      shadowMatrix: new THREE.Matrix4(),
      ground,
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
      if (!state.dragging && performance.now() - state.idleAt > 900) state.yaw += 0.0024;
      const dist = (ctxNow?.fitDist ?? 4.8) / state.zoom;
      const target = ctxNow?.target ?? new THREE.Vector3(0, 0, 0.8);
      camera.position.set(
        target.x + Math.cos(state.yaw) * Math.cos(state.pitch) * dist,
        target.y + Math.sin(state.yaw) * Math.cos(state.pitch) * dist,
        target.z + Math.sin(state.pitch) * dist,
      );
      camera.lookAt(target);
      try {
        if (ctxNow) {
          ctxNow.shadowCamera.updateMatrixWorld();
          ctxNow.shadowMatrix.multiplyMatrices(ctxNow.shadowCamera.projectionMatrix, ctxNow.shadowCamera.matrixWorldInverse);
          const previous = ctxNow.scene.overrideMaterial;
          const groundVisible = ctxNow.ground.visible;
          ctxNow.ground.visible = false;
          ctxNow.scene.overrideMaterial = ctxNow.depthMaterial;
          ctxNow.renderer.setRenderTarget(ctxNow.shadowTarget);
          ctxNow.renderer.render(ctxNow.scene, ctxNow.shadowCamera);
          ctxNow.renderer.setRenderTarget(null);
          ctxNow.scene.overrideMaterial = previous;
          ctxNow.ground.visible = groundVisible;
          for (const child of ctxNow.root.children) {
            const material = (child as THREE.Mesh).material as THREE.ShaderMaterial;
            if (material.uniforms?.shadowMap) {
              material.uniforms.shadowMap.value = ctxNow.shadowTarget.texture;
              material.uniforms.shadowMatrix.value.copy(ctxNow.shadowMatrix);
              material.uniforms.cameraPos.value.copy(camera.position);
            }
          }
        }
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
      shadowTarget.dispose();
      depthMaterial.dispose();
      renderer.dispose();
      threeRef.current = null;
    };
  }, []);

  useEffect(() => {
    const ctx = threeRef.current;
    if (!ctx) return;
    ctx.ground.visible = Boolean(mesh && recipe);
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
      const look = materialParams(recipe.material);
      for (const group of groups) {
        const geom = geometry.clone();
        geom.setDrawRange(group.start, group.count);
        const material = new THREE.ShaderMaterial({
          vertexShader: PBR_VERT,
          fragmentShader: PBR_FRAG,
          uniforms: {
            cameraPos: { value: new THREE.Vector3() },
            albedo: { value: new THREE.Color(group.color) },
            roughness: { value: look.roughness },
            metalness: { value: look.metalness },
            look: { value: look.look },
            selected: { value: selectedPart === group.partId ? 1 : 0 },
            keyDir: { value: new THREE.Vector3(-2.6, -3.1, 4.8) },
            fillDir: { value: new THREE.Vector3(3.2, 1.6, 2.1) },
            rimDir: { value: new THREE.Vector3(0.4, 3.4, 2.6) },
            shadowMap: { value: ctx.shadowTarget.texture },
            shadowMatrix: { value: new THREE.Matrix4() },
            shadowEnabled: { value: 1 },
          },
        });
        const partMesh = new THREE.Mesh(geom, material);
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
          state.idleAt = performance.now();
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
          state.idleAt = performance.now();
        }}
        onPointerUp={(event) => {
          const state = stateRef.current;
          const moved = Math.hypot(event.clientX - state.downX, event.clientY - state.downY);
          state.dragging = false;
          state.idleAt = performance.now();
          if (moved < 6) pick(event.clientX, event.clientY);
        }}
      />
      {textOf(viewError) && <div className="ff-stage-error">{textOf(viewError)}</div>}
      {!mesh && !designing && (
        <div className="ff-empty-stage">
          <p>
            Describe the gear you want made.
            <span>Fieldform designs that piece and shows it here as a studio shot.</span>
          </p>
        </div>
      )}
      {designing && (
        <div className="ff-progress">
          <div className="ff-progress-card">
            <strong>Designing your piece</strong>
            <ol>
              {DESIGN_STEPS.map((step, index) => (
                <li key={step} className={index < designStep ? "done" : index === designStep ? "current" : ""}>
                  {step}
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
      {mesh && !designing && <div className="ff-stage-hint">Drag to rotate · Click a part to edit</div>}
      {mesh && (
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
      )}
    </div>
  );
}
