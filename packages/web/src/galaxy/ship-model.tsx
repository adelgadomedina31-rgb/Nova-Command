/** Las naves, la estación y los restos en 3D del mapa. Si un modelo no se puede cargar, queda el dibujo sencillo. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { createRng } from "@nova/engine";
import acorazado from "../modelos/acorazado.glb?url";
import arion from "../modelos/arion.glb?url";
import caza from "../modelos/caza.glb?url";
import crucero from "../modelos/crucero.glb?url";
import destructor from "../modelos/destructor.glb?url";
import estacion from "../modelos/estacion.glb?url";
import fragata from "../modelos/fragata.glb?url";
import hyperion from "../modelos/hyperion.glb?url";
import pirata from "../modelos/pirata.glb?url";
import { HULL_SIZE, type ModelId } from "./ships";

const URLS: Record<ModelId, string> = { acorazado, arion, caza, crucero, destructor, estacion, fragata, hyperion, pirata };
const ready = new Map<ModelId, THREE.BufferGeometry>();
const loading = new Map<ModelId, Promise<THREE.BufferGeometry | null>>();

/** La malla de un modelo: morro hacia +Z, 2 de largo. Se descarga una sola vez y solo si hace falta. */
function load(id: ModelId): Promise<THREE.BufferGeometry | null> {
  let p = loading.get(id);
  if (!p) {
    p = new GLTFLoader().loadAsync(URLS[id]).then((g) => {
      let geo: THREE.BufferGeometry | null = null;
      g.scene.traverse((o) => { if (o instanceof THREE.Mesh) geo ??= o.geometry as THREE.BufferGeometry; });
      if (geo) ready.set(id, geo);
      return geo;
    }).catch(() => {
      loading.delete(id); // sin conexión: se reintenta la próxima vez que haga falta
      return null;
    });
    loading.set(id, p);
  }
  return p;
}

/** Las mallas ya cargadas de esos modelos; vuelve a dibujar cuando llega cada una. */
function useModels(ids: ModelId[]): (THREE.BufferGeometry | null)[] {
  const [, seen] = useState(0);
  const key = [...new Set(ids)].join();
  useEffect(() => {
    let on = true;
    for (const id of key.split(",") as ModelId[]) if (id && !ready.has(id)) void load(id).then((g) => { if (on && g) seen((n) => n + 1); });
    return () => { on = false; };
  }, [key]);
  return ids.map((id) => ready.get(id) ?? null);
}

const HULL = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: "#1d2532", flatShading: true, metalness: 0.15, roughness: 0.6, side: THREE.DoubleSide });

/** Un modelo suelto, con `size` de largo. */
export function Model({ id, size, fallback = null }: { id: ModelId; size: number; fallback?: ReactNode }) {
  const [geo] = useModels([id]);
  return geo ? <mesh geometry={geo} material={HULL} scale={size / 2} /> : fallback;
}

const V_FORMATION: [number, number][] = [[0, 0.35], [-0.6, -0.25], [0.6, -0.25], [-1.1, -0.8], [1.1, -0.8]];

/** Una escuadra en cuña, con el morro hacia +Z: la primera manda y las demás van a los lados. */
export function Squad({ hulls, size, fallback }: { hulls: ModelId[]; size: number; fallback?: ReactNode }) {
  const geos = useModels(hulls);
  if (!geos.every(Boolean)) return fallback;
  // Varias naves van algo más pequeñas, para que la escuadra no tape el mapa.
  const s = size * (hulls.length === 1 ? 1 : hulls.length === 3 ? 0.8 : 0.68);
  return hulls.map((id, i) => {
    const [x, z] = hulls.length === 1 ? [0, 0] : V_FORMATION[i]!;
    return <mesh key={i} geometry={geos[i]!} material={HULL} position={[x * s, 0, z * s]} scale={(s * HULL_SIZE[id]) / HULL_SIZE[hulls[0]!] / 2} />;
  });
}

/** Gira despacio sobre sí mismo. */
export function Turn({ children, speed = 0.25 }: { children: ReactNode; speed?: number }) {
  const ref = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (ref.current) ref.current.rotation.y += dt * speed;
  });
  return <group ref={ref}>{children}</group>;
}

/* ───────────── Restos de una batalla ───────────── */

const CHARRED = new THREE.MeshStandardMaterial({ vertexColors: true, color: "#a7a3a0", flatShading: true, metalness: 0.1, roughness: 0.9, side: THREE.DoubleSide });
const G_SCRAP = new THREE.TetrahedronGeometry(1, 0);

/** Parte una nave en trozos: cada cara va al trozo en el que cae su centro, con el corte irregular. */
function breakUp(geo: THREE.BufferGeometry, parts: number): THREE.BufferGeometry[] {
  const pos = geo.getAttribute("position");
  const idx = geo.getIndex()!;
  const lists: number[][] = Array.from({ length: parts }, () => []);
  for (let i = 0; i < idx.count; i += 3) {
    const v = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
    const x = v.reduce((a, k) => a + pos.getX(k), 0) / 3, y = v.reduce((a, k) => a + pos.getY(k), 0) / 3, z = v.reduce((a, k) => a + pos.getZ(k), 0) / 3;
    const cut = z + 0.09 * Math.sin(x * 31) + 0.07 * Math.sin(y * 43);
    lists[Math.max(0, Math.min(parts - 1, Math.floor(((cut + 1) / 2) * parts)))]!.push(...v);
  }
  return lists.map((l, i) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", pos);
    g.setAttribute("color", geo.getAttribute("color"));
    g.setIndex(l);
    // Gira sobre su propio centro.
    return g.clone().translate(0, 0, 1 - (2 * i + 1) / parts);
  });
}

/** Naves partidas flotando entre chatarra, con algún rescoldo encendido. */
export function Wreck({ seed, size }: { seed: number; size: number }) {
  const [a, b] = useModels(["pirata", "arion"]);
  const chunks = useMemo(() => [...(a ? breakUp(a, 3) : []), ...(b ? breakUp(b, 3).slice(1) : [])], [a, b]);
  useEffect(() => () => chunks.forEach((c) => c.dispose()), [chunks]);
  const { hulls, scrap } = useMemo(() => {
    const rng = createRng(seed);
    const at = (d: number): [number, number, number] => [(rng.next() - 0.5) * d, (rng.next() - 0.5) * d * 0.5, (rng.next() - 0.5) * d];
    return {
      hulls: Array.from({ length: 5 }, (_, i) => ({ p: [Math.cos(i * 1.26 + 0.4) * 0.5, (rng.next() - 0.5) * 0.4, Math.sin(i * 1.26 + 0.4) * 0.5] as const, r: at(6), turn: 0.1 + rng.next() * 0.15 })),
      scrap: Array.from({ length: 16 }, (_, i) => ({ p: at(2.2), r: at(6), s: 0.02 + rng.next() * 0.05, hot: i % 5 === 0 })),
    };
  }, [seed]);
  const group = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    group.current?.children.forEach((c, i) => {
      c.rotation.x += dt * (hulls[i]?.turn ?? 0);
      c.rotation.y += dt * (hulls[i]?.turn ?? 0) * 0.6;
    });
  });
  return (
    <group scale={size}>
      <group ref={group}>
        {chunks.map((g, i) => <group key={i} position={hulls[i]!.p} rotation={hulls[i]!.r}><mesh geometry={g} material={CHARRED} scale={0.55} /></group>)}
      </group>
      {scrap.map((k, i) => (
        <mesh key={i} geometry={G_SCRAP} position={k.p} rotation={k.r} scale={k.s}>
          {k.hot ? <meshBasicMaterial color="#ff9a4a" toneMapped={false} /> : <meshStandardMaterial color="#8b8f98" roughness={0.9} flatShading />}
        </mesh>
      ))}
    </group>
  );
}
