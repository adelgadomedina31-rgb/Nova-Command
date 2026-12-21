/** La cámara del mapa: orbitar, desplazar, zoom, volar a un sitio y teclado. La comparten la región y el interior de un sistema. */
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { CameraControls, CameraControlsImpl } from "@react-three/drei";
import type { CameraMode, Vec3 } from "./model";
import type { RegionLayout } from "./layout";
import type { SceneProps } from "./scene";

const { ACTION } = CameraControlsImpl;

/** Vista general según el tamaño de lo que se dibuja. */
export const overviewFor = (extent: number): Vec3 => [0, extent * 1.0, extent * 1.5];

export interface RigProps {
  layout: Pick<RegionLayout, "pos" | "extent" | "clusters">;
  mode: CameraMode;
  fly: SceneProps["fly"];
  zoom: SceneProps["zoom"];
  drawerOpen: boolean;
  cardOpen: boolean;
  listOpen: boolean;
  regionKey: string;
  /** A qué distancia se queda al volar hasta algo. */
  near?: [number, number];
  /** Cuánto se puede alejar, en tamaños de lo que se dibuja. */
  far?: number;
  /** Entra desde lejos y se acerca (al abrir un sistema). */
  arrive?: boolean;
  /** Cuánto se aleja la vista general: en horizontal y en vertical (móvil). */
  fit?: [number, number];
}

export function Rig({ layout, mode, fly, zoom, drawerOpen, cardOpen, listOpen, regionKey, near = [40, 80], far = 4.5, arrive, fit = [1, 2.3] }: RigProps) {
  const pos = layout.pos;
  const OVERVIEW = overviewFor(layout.extent);
  const ref = useRef<CameraControlsImpl>(null);
  const keys = useRef(new Set<string>());
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const aspect = size.width / Math.max(1, size.height);
  // En pantallas verticales (móvil) la vista general se aleja para que quepa la región.
  const ov = (): Vec3 => {
    const k = fit[aspect < 1 ? 1 : 0];
    return [OVERVIEW[0] * k, OVERVIEW[1] * k, OVERVIEW[2] * k];
  };

  // Ratón: izquierdo orbita, derecho desplaza, rueda acerca. Táctil: un dedo orbita, dos desplazan y acercan.
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const cenital = mode === "cenital";
    c.mouseButtons.left = cenital ? ACTION.TRUCK : ACTION.ROTATE;
    c.mouseButtons.right = ACTION.TRUCK;
    c.mouseButtons.wheel = ACTION.DOLLY;
    c.mouseButtons.middle = ACTION.DOLLY;
    c.touches.one = cenital ? ACTION.TOUCH_TRUCK : ACTION.TOUCH_ROTATE;
    c.touches.two = ACTION.TOUCH_DOLLY_TRUCK;
    c.touches.three = ACTION.TOUCH_TRUCK;
    c.minPolarAngle = cenital ? 0 : 0.02;
    c.maxPolarAngle = cenital ? 0.03 : Math.PI * 0.85;
    if (cenital) void c.rotatePolarTo(0, true);
    else void c.rotatePolarTo(0.95, true);
  }, [mode]);

  // Al cambiar de región, vista general.
  useEffect(() => {
    const [x, y, z] = ov();
    if (arrive) void ref.current?.setLookAt(x * 1.9, y * 2.6, z * 1.9, 0, 0, 0, false);
    void ref.current?.setLookAt(x, y, z, 0, 0, 0, true);
  }, [regionKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Volar hasta un sistema (doble clic, buscador, «centrar en casa»).
  useEffect(() => {
    const c = ref.current;
    if (!c || !fly) return;
    if (fly.system < 0) {
      const cl = fly.cluster != null ? layout.clusters.find((x) => x.id === fly.cluster) : undefined;
      if (!cl) {
        void c.setLookAt(...ov(), 0, 0, 0, true);
        return;
      }
      // Encuadra el cúmulo entero, desde arriba y un poco de lado.
      const d = Math.max(70, cl.radius * (aspect < 1 ? 4.6 : 3.1));
      const [x, , z] = cl.center;
      void c.setLookAt(x, d * 0.62, z + d * 0.78, x, 0, z, true);
      return;
    }
    const p = pos.get(fly.system);
    if (!p) return;
    const camPos = c.getPosition(new THREE.Vector3(), true);
    const target = c.getTarget(new THREE.Vector3(), true);
    const dir = camPos.sub(target);
    if (dir.lengthSq() < 1e-6) dir.set(0, 1, 1);
    dir.normalize().multiplyScalar(Math.min(near[1], Math.max(near[0], c.distance)));
    void c.setLookAt(p[0] + dir.x, p[1] + dir.y, p[2] + dir.z, p[0], p[1], p[2], true);
  }, [fly?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  // Con el panel abierto, desplaza el encuadre para que el sistema no quede debajo:
  // en horizontal queda en el hueco entre la vista general y el panel; en vertical (móvil) el panel es un cajón abajo.
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    // La distancia a la que quedará, no la de ahora: puede estar volando.
    const d = Math.min(c.getPosition(new THREE.Vector3(), true).distanceTo(c.getTarget(new THREE.Vector3(), true)), 80);
    if (!drawerOpen) void c.setFocalOffset(0, 0, 0, true);
    else if (aspect < 1) void c.setFocalOffset(0, d * (cardOpen ? 0.2 : 0.09), 0, true);
    else {
      // Los mismos anchos que .g3-drawer y .g3-ov; a media altura, `d` de distancia son 0,93·d de alto (campo de 50°).
      const right = Math.min(400, size.width * 0.42);
      const left = listOpen ? Math.min(480, size.width * 0.4) : 0;
      void c.setFocalOffset((((right - left) / 2 + 60) * 0.93 * d) / size.height, 0, 0, true);
    }
  }, [drawerOpen, cardOpen, listOpen, aspect, fly?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (zoom) void ref.current?.dolly(zoom.dir * Math.max(12, (ref.current?.distance ?? 100) * 0.3), true);
  }, [zoom?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  // Teclado: WASD o flechas desplazan, Q/E giran.
  useEffect(() => {
    const typing = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
    };
    const down = (e: KeyboardEvent) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (["w", "a", "s", "d", "q", "e", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) {
        keys.current.add(k);
        if (k.startsWith("arrow")) e.preventDefault();
      }
    };
    const up = (e: KeyboardEvent) => keys.current.delete(e.key.toLowerCase());
    const blur = () => keys.current.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);

  useFrame((_, dt) => {
    const c = ref.current;
    const k = keys.current;
    if (!c || k.size === 0) return;
    const speed = Math.max(30, c.distance * 0.9) * Math.min(dt, 0.05);
    const x = (k.has("d") || k.has("arrowright") ? 1 : 0) - (k.has("a") || k.has("arrowleft") ? 1 : 0);
    const z = (k.has("w") || k.has("arrowup") ? 1 : 0) - (k.has("s") || k.has("arrowdown") ? 1 : 0);
    const r = (k.has("e") ? 1 : 0) - (k.has("q") ? 1 : 0);
    if (x) void c.truck(x * speed, 0, false);
    if (z) {
      if (mode === "cenital") void c.truck(0, -z * speed, false);
      else void c.forward(z * speed, false);
    }
    if (r) void c.rotate(r * 1.4 * Math.min(dt, 0.05), 0, false);
  });

  // Sin menú contextual del navegador al desplazar con el botón derecho.
  useEffect(() => {
    const el = gl.domElement;
    const stop = (e: Event) => e.preventDefault();
    el.addEventListener("contextmenu", stop);
    return () => el.removeEventListener("contextmenu", stop);
  }, [gl]);

  return <CameraControls ref={ref} makeDefault minDistance={12} maxDistance={layout.extent * far} smoothTime={0.28} draggingSmoothTime={0.08} dollyToCursor />;
}
