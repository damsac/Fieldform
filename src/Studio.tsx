import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { SMAAPass } from "three/addons/postprocessing/SMAAPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import type { BuiltMesh, GeometryRecipe } from "./engine/types";
import { lookFor, makeMaterial } from "./studio/look";
import { partsFromMesh } from "./studio/mesh";
import { SoftAOPass } from "./studio/ssao";
import { textOf } from "./text";

interface StudioProps {
  mesh: BuiltMesh | null;
  recipe: GeometryRecipe | null;
  selectedPart: string | null;
  onSelectPart: (partId: string | null) => void;
  designing?: boolean;
  designStep?: number;
  designProgress?: string;
}

const DESIGN_STEPS = ["Reading your idea", "Shaping parts", "Checking it can be built"];

function isMobile(): boolean {
  return window.matchMedia("(max-width: 720px), (pointer: coarse)").matches;
}

function attachDepth(target: THREE.WebGLRenderTarget): void {
  if (target.depthTexture) return;
  const depth = new THREE.DepthTexture(target.width, target.height);
  depth.format = THREE.DepthFormat;
  depth.type = THREE.UnsignedIntType;
  target.depthTexture = depth;
}

function makeSweep(): THREE.Group {
  const group = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({
    color: "#e7e2d8",
    roughness: 0.94,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), material);
  floor.receiveShadow = true;
  group.add(floor);
  return group;
}

export default function Studio({ mesh, recipe, selectedPart, onSelectPart, designing = false, designStep = 0, designProgress = "" }: StudioProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [viewError, setViewError] = useState("");
  const stateRef = useRef({
    yaw: 0.72,
    pitch: 0.42,
    zoom: 1,
    yawView: 0.72,
    pitchView: 0.42,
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
    composer: EffectComposer | null;
    ao: SoftAOPass | null;
    sweep: THREE.Group;
    ground: THREE.Mesh;
    mobile: boolean;
  } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    const mobile = isMobile();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    } catch {
      setViewError("The 3D studio view could not start in this browser.");
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, mobile ? 1.5 : 2));
    renderer.setClearColor(0xe7e2d8, 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.86;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#e7e2d8");
    const camera = new THREE.PerspectiveCamera(40, 1, 0.08, 80);
    camera.up.set(0, 0, 1);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    const env = pmrem.fromScene(room, 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.72;
    room.traverse((obj) => {
      const meshObj = obj as THREE.Mesh;
      meshObj.geometry?.dispose();
    });
    pmrem.dispose();

    const key = new THREE.DirectionalLight(0xfff6ea, 1.55);
    key.position.set(-2.8, -3.4, 5.6);
    key.castShadow = true;
    key.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 18;
    key.shadow.camera.left = -4;
    key.shadow.camera.right = 4;
    key.shadow.camera.top = 4;
    key.shadow.camera.bottom = -4;
    key.shadow.bias = -0.00025;
    key.shadow.radius = 3.5;
    key.shadow.camera.up.set(0, 0, 1);
    scene.add(key);
    scene.add(new THREE.HemisphereLight(0xf4f1ea, 0xb7b1a6, 0.28));

    const sweep = makeSweep();
    sweep.visible = false;
    scene.add(sweep);

    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(1.35, 64),
      new THREE.ShadowMaterial({ color: 0x2a261f, opacity: 0.28 }),
    );
    ground.position.z = 0.004;
    ground.receiveShadow = true;
    ground.visible = false;
    scene.add(ground);

    const root = new THREE.Group();
    scene.add(root);

    let composer: EffectComposer | null = null;
    let ao: SoftAOPass | null = null;
    if (!mobile) {
      composer = new EffectComposer(renderer);
      attachDepth(composer.renderTarget1);
      attachDepth(composer.renderTarget2);
      composer.addPass(new RenderPass(scene, camera));
      ao = new SoftAOPass(camera, wrap.clientWidth, wrap.clientHeight);
      composer.addPass(ao);
      const bloom = new UnrealBloomPass(new THREE.Vector2(wrap.clientWidth, wrap.clientHeight), 0.06, 0.25, 0.96);
      composer.addPass(bloom);
      composer.addPass(new OutputPass());
      composer.addPass(new SMAAPass());
    }

    threeRef.current = {
      renderer,
      scene,
      camera,
      root,
      raycaster: new THREE.Raycaster(),
      pointer: new THREE.Vector2(),
      target: new THREE.Vector3(0, 0, 0.7),
      fitDist: 4.6,
      composer,
      ao,
      sweep,
      ground,
      mobile,
    };

    const resize = () => {
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
      if (composer) {
        composer.setSize(w, h);
        attachDepth(composer.renderTarget1);
        attachDepth(composer.renderTarget2);
        ao?.setSize(w * renderer.getPixelRatio(), h * renderer.getPixelRatio());
      }
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(wrap);

    let raf = 0;
    const tick = () => {
      const state = stateRef.current;
      const ctxNow = threeRef.current;
      if (!state.dragging && performance.now() - state.idleAt > 1100) state.yaw += 0.0018;
      state.yawView += (state.yaw - state.yawView) * 0.12;
      state.pitchView += (state.pitch - state.pitchView) * 0.12;
      const dist = (ctxNow?.fitDist ?? 4.6) / state.zoom;
      const target = ctxNow?.target ?? new THREE.Vector3(0, 0, 0.7);
      camera.position.set(
        target.x + Math.cos(state.yawView) * Math.cos(state.pitchView) * dist,
        target.y + Math.sin(state.yawView) * Math.cos(state.pitchView) * dist,
        target.z + Math.sin(state.pitchView) * dist,
      );
      camera.lookAt(target);
      try {
        if (composer) composer.render();
        else renderer.render(scene, camera);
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
      composer?.dispose();
      ao?.dispose();
      env.dispose();
      renderer.dispose();
      threeRef.current = null;
    };
  }, []);

  useEffect(() => {
    const ctx = threeRef.current;
    if (!ctx) return;
    const show = Boolean(mesh && recipe);
    ctx.ground.visible = show;
    ctx.sweep.visible = show;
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
      const textureSize = ctx.mobile ? 256 : 512;
      const parts = partsFromMesh(mesh, recipe.material === "birch_plywood");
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
      const scale = 2.05 / size;
      for (const part of parts) {
        const selected = selectedPart === part.partId;
        const look = lookFor(recipe.material, part.color, part.partId, part.partName);
        const face = new THREE.Mesh(part.face, makeMaterial(look, part.color, selected, textureSize));
        face.castShadow = true;
        face.receiveShadow = true;
        face.userData.partId = part.partId;
        ctx.root.add(face);
        if (part.edge) {
          const edge = new THREE.Mesh(part.edge, makeMaterial("birchEdge", part.color, selected, textureSize));
          edge.castShadow = true;
          edge.receiveShadow = true;
          edge.userData.partId = part.partId;
          ctx.root.add(edge);
        }
      }
      ctx.root.scale.setScalar(scale);
      ctx.root.position.set(-center.x * scale, -center.y * scale, -mesh.bounds.min[2] * scale);
      const fitted = new THREE.Box3().setFromObject(ctx.root);
      const fittedSize = fitted.getSize(new THREE.Vector3());
      ctx.target.copy(fitted.getCenter(new THREE.Vector3()));
      const radius = Math.max(fittedSize.length() / 2, 0.55);
      ctx.fitDist = (radius / Math.sin((ctx.camera.fov * Math.PI) / 360)) * 1.18;
      const span = Math.max(fittedSize.x, fittedSize.y, 1.2);
      ctx.ground.scale.setScalar(Math.max(0.7, span * 0.72));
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
          state.yaw += (event.clientX - state.lastX) * 0.007;
          state.pitch = Math.max(0.1, Math.min(1.15, state.pitch + (event.clientY - state.lastY) * 0.0055));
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
            {textOf(designProgress) && <p className="ff-progress-note">{textOf(designProgress)}</p>}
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
              stateRef.current.pitch = 0.42;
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
