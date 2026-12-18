// 3D-Ansicht des Grundrisses (Three.js). Teilt sich die Daten mit der 2D-Ansicht → immer synchron.
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, RotateCw } from "lucide-react";
import type { FloorPlan, PlanObject } from "../../lib/types";

export type View3DMode = "orbit" | "walk" | "pano";

export interface Scene3DHandle {
  exportGLB: () => Promise<Blob>;
  exportUSDZ: () => Promise<Blob>;
  screenshot: () => Promise<Blob>;
}

const S = 0.01; // cm → m

function mat(color: string, opts: Partial<THREE.MeshStandardMaterialParameters> = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.1, ...opts });
}

function box(w: number, h: number, d: number, m: THREE.Material, y = h / 2) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.y = y;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function cyl(r: number, h: number, m: THREE.Material, y = h / 2, seg = 20) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), m);
  mesh.position.y = y;
  mesh.castShadow = true;
  return mesh;
}

/** Baut ein vereinfachtes 3D-Modell für einen Objekttyp (Maße in Metern, Ursprung = Bodenmitte). */
function buildObject(o: PlanObject): THREE.Group {
  const g = new THREE.Group();
  const w = o.w * S;
  const d = o.d * S;
  const h = o.h * S;
  const m = mat(o.color);
  const dark = mat("#111827");
  switch (o.shape) {
    case "stage": {
      g.add(box(w, h * 0.92, d, mat("#0f172a"), (h * 0.92) / 2));
      g.add(box(w, h * 0.08, d, m, h * 0.96));
      break;
    }
    case "speaker": {
      g.add(box(w, h, d, m));
      const cone = new THREE.Mesh(new THREE.CircleGeometry(Math.min(w, h) * 0.32, 24), mat("#374151"));
      cone.position.set(0, h * 0.4, d / 2 + 0.002);
      g.add(cone);
      const tw = new THREE.Mesh(new THREE.CircleGeometry(Math.min(w, h) * 0.12, 16), mat("#4b5563"));
      tw.position.set(0, h * 0.82, d / 2 + 0.002);
      g.add(tw);
      break;
    }
    case "truss": {
      const long = Math.max(w, d, h);
      const tube = mat(o.color, { metalness: 0.8, roughness: 0.3 });
      const r = 0.025;
      const vertical = h >= w && h >= d;
      const sx = vertical ? w : Math.min(w, d);
      for (const [a, b] of [
        [-1, -1],
        [-1, 1],
        [1, -1],
        [1, 1],
      ]) {
        const t = cyl(r, long, tube, 0, 8);
        if (vertical) t.position.set((a * sx) / 2.4, h / 2, (b * d) / 2.4);
        else {
          t.rotation.z = Math.PI / 2;
          if (d > w) t.rotation.set(Math.PI / 2, 0, 0);
          t.position.set(w > d ? 0 : (a * w) / 2.4, h / 2 + (b * h) / 2.4, w > d ? (a * d) / 2.4 : 0);
        }
        g.add(t);
      }
      // Querstreben
      const n = Math.max(2, Math.round(long / 0.5));
      for (let i = 0; i <= n; i++) {
        const p = -long / 2 + (long / n) * i;
        const strut = box(vertical ? sx : w > d ? 0.02 : sx, 0.02, vertical ? 0.02 : w > d ? d : 0.02, tube, 0);
        if (vertical) strut.position.set(0, h / 2 + p, 0);
        else if (w > d) strut.position.set(p, h / 2, 0);
        else strut.position.set(0, h / 2, p);
        g.add(strut);
      }
      break;
    }
    case "light": {
      g.add(box(w * 0.9, h * 0.15, d * 0.9, dark, h * 0.075));
      const head = cyl(Math.min(w, d) * 0.35, h * 0.6, m, h * 0.55, 16);
      head.rotation.x = Math.PI / 6;
      g.add(head);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(Math.min(w, d) * 0.3, 16), mat("#fde68a", { emissive: "#fde68a", emissiveIntensity: 0.6 }));
      lens.position.set(0, h * 0.82, Math.min(w, d) * 0.18);
      lens.rotation.x = -Math.PI / 3;
      g.add(lens);
      break;
    }
    case "chair": {
      const seatH = Math.min(0.46, h * 0.55);
      g.add(box(w, 0.05, d * 0.9, m, seatH));
      g.add(box(w, h - seatH, 0.05, m, seatH + (h - seatH) / 2).translateZ(-d * 0.42));
      for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) g.add(box(0.03, seatH, 0.03, dark).translateX((a * w) / 2.3).translateZ((b * d) / 2.3));
      break;
    }
    case "table": {
      g.add(box(w, 0.04, d, m, h - 0.02));
      for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) g.add(box(0.05, h - 0.04, 0.05, dark, (h - 0.04) / 2).translateX((a * w) / 2.2).translateZ((b * d) / 2.2));
      break;
    }
    case "roundtable": {
      g.add(cyl(Math.min(w, d) / 2, 0.04, m, h - 0.02, 32));
      g.add(cyl(0.04, h - 0.04, dark, (h - 0.04) / 2, 12));
      g.add(cyl(Math.min(w, d) / 4, 0.03, dark, 0.015, 24));
      break;
    }
    case "screen": {
      g.add(box(w, h, Math.max(0.02, d * 0.3), mat(o.color, { emissive: o.color === "#020617" ? "#1e1b4b" : "#000000" })));
      g.add(box(w + 0.06, 0.04, Math.max(0.03, d * 0.4), dark, h + 0.02));
      g.add(box(w + 0.06, 0.04, Math.max(0.03, d * 0.4), dark, 0.0));
      break;
    }
    case "door": {
      g.add(box(w, h, d, mat(o.color)));
      const frame = mat("#f5f5f4");
      g.add(box(0.05, h, d * 1.2, frame).translateX(-w / 2));
      g.add(box(0.05, h, d * 1.2, frame).translateX(w / 2));
      break;
    }
    case "window": {
      g.add(box(w, h, d, mat(o.color, { transparent: true, opacity: 0.45, metalness: 0.2, roughness: 0.05 })));
      break;
    }
    case "person": {
      g.add(cyl(Math.min(w, d) / 2.2, h * 0.8, m, h * 0.4, 16));
      const head = new THREE.Mesh(new THREE.SphereGeometry(Math.min(w, d) / 2.5, 16, 12), m);
      head.position.y = h * 0.9;
      g.add(head);
      break;
    }
    case "plant": {
      g.add(cyl(Math.min(w, d) / 3, h * 0.25, mat("#78350f"), h * 0.125, 16));
      const leaves = new THREE.Mesh(new THREE.SphereGeometry(Math.min(w, d) / 2, 16, 12), m);
      leaves.scale.y = (h * 0.75) / Math.min(w, d);
      leaves.position.y = h * 0.6;
      g.add(leaves);
      break;
    }
    case "stand": {
      g.add(cyl(0.02, h, dark, h / 2, 8));
      for (let i = 0; i < 3; i++) {
        const leg = box(Math.max(w, d) / 2, 0.02, 0.02, dark, 0.05);
        leg.rotation.y = (i * Math.PI * 2) / 3;
        leg.translateX(Math.max(w, d) / 4);
        g.add(leg);
      }
      g.add(box(Math.min(w, 0.4), 0.06, 0.06, m, h));
      break;
    }
    case "cylinder":
      g.add(cyl(Math.min(w, d) / 2, h, m, h / 2, 24));
      break;
    default:
      g.add(box(w, h, d, m));
  }
  return g;
}

function buildScene(plan: FloorPlan): THREE.Group {
  const root = new THREE.Group();
  root.name = "Grundriss";
  const visible = new Set(plan.layers.filter((l) => l.visible).map((l) => l.id));
  // Boden
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(plan.width * S, plan.depth * S), mat("#cbd5e1", { roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set((plan.width * S) / 2, 0, (plan.depth * S) / 2);
  floor.receiveShadow = true;
  floor.name = "Boden";
  root.add(floor);
  for (const r of plan.rooms) {
    if (!visible.has(r.layerId)) continue;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(r.w * S, r.d * S), mat(r.color, { transparent: true, opacity: 0.45 }));
    m.rotation.x = -Math.PI / 2;
    m.position.set((r.x + r.w / 2) * S, 0.003, (r.y + r.d / 2) * S);
    m.name = r.name;
    root.add(m);
  }
  for (const w of plan.walls) {
    if (!visible.has(w.layerId)) continue;
    const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) * S;
    if (len < 0.01) continue;
    const mesh = box(len, w.height * S, w.thickness * S, mat(w.color, { transparent: true, opacity: 0.92 }));
    const g = new THREE.Group();
    g.add(mesh);
    g.position.set(((w.x1 + w.x2) / 2) * S, 0, ((w.y1 + w.y2) / 2) * S);
    g.rotation.y = -Math.atan2(w.y2 - w.y1, w.x2 - w.x1);
    g.userData = { wallId: w.id };
    g.name = "Wand";
    root.add(g);
  }
  for (const o of plan.objects) {
    if (!visible.has(o.layerId)) continue;
    const g = buildObject(o);
    g.position.set(o.x * S, o.z * S, o.y * S);
    g.rotation.y = (-o.rotation * Math.PI) / 180;
    g.userData = { id: o.id };
    g.name = o.name;
    root.add(g);
  }
  return root;
}

export const Scene3D = forwardRef<
  Scene3DHandle,
  {
    plan: FloorPlan;
    selected: string[];
    onSelect: (ids: string[]) => void;
    onObjectChange: (id: string, patch: Partial<PlanObject>) => void;
    mode: View3DMode;
    transformMode: "translate" | "rotate";
    panoPoint?: { x: number; y: number };
    autoRotate?: boolean;
  }
>(function Scene3D({ plan, selected, onSelect, onObjectChange, mode, transformMode, panoPoint, autoRotate }, ref) {
  const mountRef = useRef<HTMLDivElement>(null);
  const st = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    orbit: OrbitControls;
    tc: TransformControls;
    content: THREE.Group | null;
    keys: Set<string>;
    yaw: number;
    pitch: number;
    dragging: boolean;
    raf: number;
  } | null>(null);
  const cb = useRef({ onSelect, onObjectChange, mode, autoRotate });
  cb.current = { onSelect, onObjectChange, mode, autoRotate };
  const [webgl, setWebgl] = useState(true);

  // Einmalig: Szene aufbauen
  useEffect(() => {
    const el = mountRef.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    } catch {
      setWebgl(false);
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.shadowMap.enabled = true;
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#0f163b");
    scene.add(new THREE.HemisphereLight("#ffffff", "#334155", 1.4));
    const sun = new THREE.DirectionalLight("#ffffff", 1.6);
    sun.position.set(10, 20, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -40;
    sun.shadow.camera.right = 40;
    sun.shadow.camera.top = 40;
    sun.shadow.camera.bottom = -40;
    scene.add(sun);
    const camera = new THREE.PerspectiveCamera(55, el.clientWidth / el.clientHeight, 0.05, 500);
    const orbit = new OrbitControls(camera, renderer.domElement);
    orbit.enableDamping = true;
    orbit.maxPolarAngle = Math.PI / 2.02;
    const tc = new TransformControls(camera, renderer.domElement);
    tc.showY = false;
    tc.setTranslationSnap(0.05);
    tc.setRotationSnap(THREE.MathUtils.degToRad(5));
    scene.add(tc.getHelper());
    tc.addEventListener("dragging-changed", (e) => {
      orbit.enabled = !(e as unknown as { value: boolean }).value && cb.current.mode === "orbit";
      s.dragging = (e as unknown as { value: boolean }).value;
      if (!s.dragging && tc.object) {
        const o = tc.object;
        cb.current.onObjectChange(o.userData.id, {
          x: Math.round((o.position.x / S) * 10) / 10,
          y: Math.round((o.position.z / S) * 10) / 10,
          rotation: Math.round(((-o.rotation.y * 180) / Math.PI) * 10) / 10,
        });
      }
    });
    const s = { renderer, scene, camera, orbit, tc, content: null as THREE.Group | null, keys: new Set<string>(), yaw: 0, pitch: 0, dragging: false, raf: 0 };
    st.current = s;

    // Auswahl per Tippen/Klicken
    const ray = new THREE.Raycaster();
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
    const onUp = (e: PointerEvent) => {
      if (!down || s.dragging || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
      const r = renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      const hits = s.content ? ray.intersectObjects(s.content.children, true) : [];
      for (const h of hits) {
        let o: THREE.Object3D | null = h.object;
        while (o && !o.userData.id) o = o.parent;
        if (o) {
          cb.current.onSelect([o.userData.id]);
          return;
        }
      }
      cb.current.onSelect([]);
    };
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);

    // Begehung / Rundumblick: Ziehen zum Umsehen
    let look: { x: number; y: number } | null = null;
    const lookDown = (e: PointerEvent) => {
      if (cb.current.mode !== "orbit") look = { x: e.clientX, y: e.clientY };
    };
    const lookMove = (e: PointerEvent) => {
      if (!look) return;
      s.yaw -= (e.clientX - look.x) * 0.004;
      s.pitch = Math.max(-1.4, Math.min(1.4, s.pitch - (e.clientY - look.y) * 0.004));
      look = { x: e.clientX, y: e.clientY };
    };
    const lookUp = () => (look = null);
    renderer.domElement.addEventListener("pointerdown", lookDown);
    window.addEventListener("pointermove", lookMove);
    window.addEventListener("pointerup", lookUp);
    const onWheel = (e: WheelEvent) => {
      if (cb.current.mode === "orbit") return;
      camera.fov = Math.max(25, Math.min(100, camera.fov + e.deltaY * 0.03));
      camera.updateProjectionMatrix();
    };
    renderer.domElement.addEventListener("wheel", onWheel, { passive: true });
    const kd = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === "INPUT") return;
      s.keys.add(e.key.toLowerCase());
    };
    const ku = (e: KeyboardEvent) => s.keys.delete(e.key.toLowerCase());
    window.addEventListener("keydown", kd);
    window.addEventListener("keyup", ku);

    const ro = new ResizeObserver(() => {
      renderer.setSize(el.clientWidth, el.clientHeight);
      camera.aspect = el.clientWidth / Math.max(1, el.clientHeight);
      camera.updateProjectionMatrix();
    });
    ro.observe(el);

    const clock = new THREE.Clock();
    const loop = () => {
      const dt = Math.min(0.05, clock.getDelta());
      const mode = cb.current.mode;
      if (mode === "orbit") orbit.update();
      else {
        if (mode === "pano" && cb.current.autoRotate) s.yaw -= dt * 0.15;
        if (mode === "walk") {
          const speed = (s.keys.has("shift") ? 3 : 1.4) * dt;
          const fwd = new THREE.Vector3(-Math.sin(s.yaw), 0, -Math.cos(s.yaw));
          const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
          if (s.keys.has("w") || s.keys.has("arrowup")) camera.position.addScaledVector(fwd, speed);
          if (s.keys.has("s") || s.keys.has("arrowdown")) camera.position.addScaledVector(fwd, -speed);
          if (s.keys.has("a") || s.keys.has("arrowleft")) camera.position.addScaledVector(right, -speed);
          if (s.keys.has("d") || s.keys.has("arrowright")) camera.position.addScaledVector(right, speed);
        }
        camera.rotation.set(s.pitch, s.yaw, 0, "YXZ");
      }
      renderer.render(scene, camera);
      s.raf = requestAnimationFrame(loop);
    };
    loop();

    return () => {
      cancelAnimationFrame(s.raf);
      ro.disconnect();
      window.removeEventListener("pointermove", lookMove);
      window.removeEventListener("pointerup", lookUp);
      window.removeEventListener("keydown", kd);
      window.removeEventListener("keyup", ku);
      tc.dispose();
      orbit.dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
      st.current = null;
    };
  }, []);

  // Inhalt neu aufbauen, wenn sich der Plan ändert
  useEffect(() => {
    const s = st.current;
    if (!s || s.dragging) return;
    if (s.content) {
      s.tc.detach();
      s.scene.remove(s.content);
      s.content.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
    }
    s.content = buildScene(plan);
    s.scene.add(s.content);
  }, [plan]);

  // Kamera beim ersten Mal und beim Moduswechsel setzen
  const lastMode = useRef<View3DMode | null>(null);
  useEffect(() => {
    const s = st.current;
    if (!s) return;
    const cx = (plan.width * S) / 2;
    const cz = (plan.depth * S) / 2;
    if (mode === "orbit") {
      if (lastMode.current !== "orbit") {
        s.camera.fov = 55;
        s.camera.position.set(cx, Math.max(plan.width, plan.depth) * S * 0.9, cz + Math.max(plan.width, plan.depth) * S * 0.8);
        s.orbit.target.set(cx, 0, cz);
      }
      s.orbit.enabled = true;
    } else {
      s.orbit.enabled = false;
      const p = panoPoint ?? { x: plan.width / 2, y: plan.depth / 2 };
      if (lastMode.current !== mode || mode === "pano") {
        s.camera.position.set(p.x * S, 1.65, p.y * S + (mode === "walk" ? (plan.depth * S) / 3 : 0));
        s.yaw = 0;
        s.pitch = 0;
        s.camera.fov = mode === "pano" ? 75 : 65;
      }
    }
    s.camera.updateProjectionMatrix();
    lastMode.current = mode;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, panoPoint?.x, panoPoint?.y]);

  // Ausgewähltes Objekt mit Verschiebe-/Dreh-Werkzeug versehen
  useEffect(() => {
    const s = st.current;
    if (!s || !s.content) return;
    const id = selected.length === 1 ? selected[0] : null;
    const obj = id ? s.content.children.find((c) => c.userData.id === id) : undefined;
    const locked = plan.objects.find((o) => o.id === id)?.locked;
    if (obj && mode === "orbit" && !locked) {
      s.tc.attach(obj);
      s.tc.setMode(transformMode);
      s.tc.showX = transformMode === "translate";
      s.tc.showZ = transformMode === "translate";
      s.tc.showY = transformMode === "rotate";
    } else s.tc.detach();
  }, [selected, plan, mode, transformMode]);

  useImperativeHandle(ref, () => ({
    async exportGLB() {
      const { GLTFExporter } = await import("three/examples/jsm/exporters/GLTFExporter.js");
      const s = st.current;
      if (!s?.content) throw new Error("3D-Szene nicht bereit.");
      const res = await new GLTFExporter().parseAsync(s.content, { binary: true });
      return new Blob([res as ArrayBuffer], { type: "model/gltf-binary" });
    },
    async exportUSDZ() {
      const { USDZExporter } = await import("three/examples/jsm/exporters/USDZExporter.js");
      const s = st.current;
      if (!s?.content) throw new Error("3D-Szene nicht bereit.");
      const data = await new USDZExporter().parseAsync(s.content);
      return new Blob([data as BlobPart], { type: "model/vnd.usdz+zip" });
    },
    async screenshot() {
      const s = st.current;
      if (!s) throw new Error("3D-Szene nicht bereit.");
      s.tc.getHelper().visible = false;
      s.renderer.render(s.scene, s.camera);
      const blob = await new Promise<Blob>((res, rej) => s.renderer.domElement.toBlob((b) => (b ? res(b) : rej(new Error("Bild fehlgeschlagen"))), "image/png"));
      s.tc.getHelper().visible = true;
      return blob;
    },
  }));

  const press = (k: string, on: boolean) => {
    const s = st.current;
    if (!s) return;
    if (on) s.keys.add(k);
    else s.keys.delete(k);
  };

  if (!webgl) return <div className="flex h-full items-center justify-center p-6 text-center text-sm text-slate-400">3D-Darstellung wird von diesem Browser/Gerät nicht unterstützt (WebGL fehlt).</div>;

  return (
    <div className="relative h-full w-full">
      <div ref={mountRef} className="h-full w-full touch-none" />
      {mode === "walk" && (
        <div className="absolute bottom-4 left-4 grid grid-cols-3 gap-1 select-none">
          <span />
          <PadBtn k="w" press={press}><ArrowUp size={20} /></PadBtn>
          <span />
          <PadBtn k="a" press={press}><ArrowLeft size={20} /></PadBtn>
          <PadBtn k="s" press={press}><ArrowDown size={20} /></PadBtn>
          <PadBtn k="d" press={press}><ArrowRight size={20} /></PadBtn>
        </div>
      )}
      <div className="pointer-events-none absolute top-3 left-3 rounded-lg bg-black/40 px-2 py-1 text-xs text-white">
        {mode === "orbit" && "Ziehen: drehen · Zwei Finger/Rechtsklick: verschieben · Zoomen: Pinch/Mausrad · Objekt antippen zum Bearbeiten"}
        {mode === "walk" && "Begehung: Ziehen zum Umsehen · W/A/S/D oder Pfeiltasten bzw. Steuerkreuz zum Gehen · Umschalt = schneller"}
        {mode === "pano" && (
          <span className="inline-flex items-center gap-1">
            <RotateCw size={12} /> 360°-Rundumblick: Ziehen zum Umsehen, Mausrad für Blickwinkel
          </span>
        )}
      </div>
    </div>
  );
});

function PadBtn({ k, press, children }: { k: string; press: (k: string, on: boolean) => void; children: React.ReactNode }) {
  return (
    <button
      className="flex size-12 items-center justify-center rounded-xl bg-white/80 text-navy-900 shadow active:bg-white"
      onPointerDown={() => press(k, true)}
      onPointerUp={() => press(k, false)}
      onPointerLeave={() => press(k, false)}
    >
      {children}
    </button>
  );
}
