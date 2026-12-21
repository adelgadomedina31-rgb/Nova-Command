/**
 * Piezas que comparten la vista de la región (scene.tsx) y la del interior de
 * un sistema (system-scene.tsx): colores de cada bando, formaciones de naves,
 * el marco de lo elegido, los arcos de vuelo y el fondo de estrellas.
 */
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { Billboard, QuadraticBezierLine, Stars } from "@react-three/drei";
import { createRng } from "@nova/engine";
import type { Flight, Quality, Vec3 } from "./model";
import type { Side } from "./objects";
import { Squad } from "./ship-model";

/** Azul lo tuyo, verde los aliados, naranja los piratas y rojo los enemigos (otros jugadores y civilizaciones en guerra). */
export const SIDE_COLORS: Record<Side, string> = {
  propio: "#35d0e6",
  aliado: "#4fd18b",
  pirata: "#ff8a2b",
  jugador: "#ff4d5e",
  enemigo: "#ff4d5e",
  neutral: "#ffd98a",
};

/** Tamaño aparente acotado: lejos, la estrella no desaparece; cerca, no tapa a sus vecinas. */
export const apparent = (d: number) => Math.min(2.6, Math.max(0.8, d / 75));

/** Anillo que late (sucesos e incursiones). */
export function Pulse({ color, r = 0.75 }: { color: string; r?: number }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    const k = (clock.elapsedTime % 1.6) / 1.6;
    ref.current.scale.setScalar(0.6 + k * 1.4);
    (ref.current.material as THREE.MeshBasicMaterial).opacity = 1 - k;
  });
  return (
    <mesh ref={ref}>
      <ringGeometry args={[r, r + 0.22, 24]} />
      <meshBasicMaterial color={color} transparent toneMapped={false} />
    </mesh>
  );
}

/* Formación en cuña: de tres navecitas (pocas naves) a siete (cien o más). */
const WEDGE: [number, number][] = [[0, 0.55], [-0.55, -0.15], [0.55, -0.15], [-1.1, -0.85], [1.1, -0.85], [0, -0.75], [0, -1.6]];
const shipShape = (x: number, y: number, k: number) => {
  const s = new THREE.Shape();
  s.moveTo(x, y + 0.5 * k);
  s.lineTo(x + 0.3 * k, y - 0.4 * k);
  s.lineTo(x, y - 0.18 * k);
  s.lineTo(x - 0.3 * k, y - 0.4 * k);
  s.closePath();
  return s;
};
const wedge = (n: number) => new THREE.ShapeGeometry(WEDGE.slice(0, n).map(([x, y]) => shipShape(x, y + (n > 3 ? 0.35 : 0), 1)));
const G_WEDGE = { 3: wedge(3), 5: wedge(5), 7: wedge(7) };
const wedgeFor = (ships: number) => (ships >= 100 ? G_WEDGE[7] : ships >= 10 ? G_WEDGE[5] : G_WEDGE[3]);

export function Fleet({ ships, color, down }: { ships: number; color: string; down?: boolean }) {
  return (
    <mesh geometry={wedgeFor(ships)} rotation-z={down ? Math.PI : 0}>
      <meshBasicMaterial color={color} toneMapped={false} side={THREE.DoubleSide} />
    </mesh>
  );
}

/** Resplandor del color del bando, detrás de una nave: se sabe de quién es de lejos. */
export function Glow({ color, size }: { color: string; size: number }) {
  return (
    <sprite scale={[size, size, 1]}>
      <spriteMaterial map={halo()} color={color} transparent opacity={0.55} depthWrite={false} blending={THREE.AdditiveBlending} />
    </sprite>
  );
}

/** Luces para los modelos 3D donde no hay una estrella que alumbre. */
export const ModelLights = () => (
  <>
    <hemisphereLight args={["#dfeaff", "#34405c", 2.4]} />
    <directionalLight position={[60, 120, 80]} intensity={2.4} />
  </>
);

/* Marco de lo elegido: cuatro esquinas que giran y un aro que late, como el de los sistemas. */
const G_FRAME = [0, 1, 2, 3].map((i) => new THREE.RingGeometry(1.62, 1.86, 12, 1, i * (Math.PI / 2) + 0.24, Math.PI / 2 - 0.48));
/** Blanco: el naranja es de los piratas. */
export const PICK_COLOR = "#ffffff";

export function PickFrame() {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }, dt) => {
    if (!ref.current) return;
    ref.current.rotation.z += dt * 0.9;
    ref.current.scale.setScalar(1 + Math.sin(clock.elapsedTime * 4) * 0.05);
  });
  return (
    <>
      <group ref={ref}>
        {G_FRAME.map((g, i) => (
          <mesh key={i} geometry={g}>
            <meshBasicMaterial color={PICK_COLOR} toneMapped={false} depthTest={false} transparent />
          </mesh>
        ))}
      </group>
      <Pulse color={PICK_COLOR} r={1.3} />
    </>
  );
}

/* ───────────── Arcos de vuelo ───────────── */

const FV = new THREE.Vector3();
const FW = new THREE.Vector3();

/** Punto lejano desde el que entra una flota cuyo origen no ves. */
export const entryPoint = (to: Vec3, angle: number): Vec3 => [to[0] + Math.cos(angle) * 95, to[1] + 30, to[2] + Math.sin(angle) * 95];

export function FlightArc({ f, a, b, on, faded, onPick, size = 5.4 }: { f: Flight; a: Vec3; b: Vec3; on: boolean; faded: boolean; onPick: () => void; size?: number }) {
  const line = useRef<{ material: { dashOffset: number } } | null>(null);
  const dotRef = useRef<THREE.Group>(null);
  const noseRef = useRef<THREE.Group>(null);
  const color = SIDE_COLORS[f.side];
  const { mid, dot, ahead, heading } = useMemo(() => {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
    const M = A.clone().lerp(B, 0.5);
    M.y += 6 + A.distanceTo(B) * 0.28;
    const curve = new THREE.QuadraticBezierCurve3(A, M, B);
    const ahead = curve.getTangent(f.progress);
    // El morro de los modelos mira a +Z.
    const heading = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(ahead, new THREE.Vector3(), new THREE.Vector3(0, 1, 0)));
    return { mid: M.toArray() as Vec3, dot: curve.getPoint(f.progress).toArray() as Vec3, ahead, heading };
  }, [a, b, f.progress]);
  useFrame(({ camera, size }, dt) => {
    if (line.current) line.current.material.dashOffset -= dt * (f.kind === "incursion" ? 6 : 3.5);
    if (dotRef.current) dotRef.current.scale.setScalar(apparent(camera.position.distanceTo(dotRef.current.position)) * (on ? 1.25 : 1));
    // La formación apunta hacia donde vuela, vista desde la cámara.
    if (noseRef.current) {
      const p = FV.set(...dot).project(camera);
      const q = FW.set(...dot).add(ahead).project(camera);
      noseRef.current.rotation.z = Math.atan2(q.y - p.y, (q.x - p.x) * (size.width / size.height)) - Math.PI / 2;
    }
  });
  return (
    <>
      <QuadraticBezierLine
        ref={line as never}
        start={a}
        end={b}
        mid={mid}
        color={color}
        lineWidth={on ? 3.2 : f.kind === "incursion" ? 2 : 1.4}
        dashed
        dashSize={2.2}
        gapSize={1.6}
        transparent
        opacity={on ? 1 : faded ? 0.3 : 0.85}
        toneMapped={false}
      />
      <group position={dot} ref={dotRef}>
        <Billboard>
          {f.hulls ? <Glow color={color} size={size * 1.5} /> : <group ref={noseRef}><Fleet ships={f.ships ?? 1} color={color} /></group>}
          {on && <group scale={f.hulls ? size / 3.2 : 1}><PickFrame /></group>}
        </Billboard>
        {f.hulls && <group quaternion={heading}><Squad hulls={f.hulls} size={size} fallback={<group rotation-x={Math.PI / 2}><Fleet ships={f.ships ?? 1} color={color} /></group>} /></group>}
        <mesh
          onClick={(e) => { e.stopPropagation(); if (e.delta <= 6) onPick(); }}
          onPointerOver={(e) => { e.stopPropagation(); document.body.style.cursor = "pointer"; }}
          onPointerOut={() => (document.body.style.cursor = "")}
        >
          <sphereGeometry args={[2.6, 8, 6]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      </group>
    </>
  );
}

/* ───────────── Texturas generadas (sin archivos) ───────────── */

let haloTex: THREE.Texture | null = null;
export function halo(): THREE.Texture {
  if (haloTex) return haloTex;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.18, "rgba(255,255,255,0.55)");
  grad.addColorStop(0.5, "rgba(255,255,255,0.12)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  haloTex = new THREE.CanvasTexture(c);
  haloTex.colorSpace = THREE.SRGBColorSpace;
  return haloTex;
}

function nebulaTexture(seed: number): THREE.Texture {
  const rng = createRng(seed);
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  for (let i = 0; i < 14; i++) {
    const x = 60 + rng.next() * 136, y = 60 + rng.next() * 136, r = 30 + rng.next() * 70;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, `rgba(255,255,255,${0.10 + rng.next() * 0.12})`);
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ───────────── Fondo: estrellas lejanas y nebulosa con paralaje ───────────── */

const NEBULA_COLORS = ["#1d4e89", "#5b2a86", "#0f6e7a", "#7a2e4a", "#284a9e"];

export function Backdrop({ seed, quality }: { seed: number; quality: Quality }) {
  const clouds = useMemo(() => {
    const rng = createRng(seed);
    return Array.from({ length: quality === "alta" ? 7 : 4 }, (_, i) => {
      const a = rng.next() * Math.PI * 2;
      const d = 520 + rng.next() * 420;
      return {
        p: [Math.cos(a) * d, -120 + rng.next() * 300, Math.sin(a) * d] as Vec3,
        s: 520 + rng.next() * 520,
        color: NEBULA_COLORS[i % NEBULA_COLORS.length]!,
        opacity: 0.2 + rng.next() * 0.18,
        tex: nebulaTexture(seed + i * 131),
      };
    });
  }, [seed, quality]);
  useEffect(() => () => clouds.forEach((c) => c.tex.dispose()), [clouds]);
  return (
    <>
      <Stars radius={700} depth={260} count={quality === "alta" ? 5000 : 1800} factor={5} saturation={0.15} fade speed={0.35} />
      {clouds.map((c, i) => (
        <sprite key={i} position={c.p} scale={[c.s, c.s, 1]}>
          <spriteMaterial map={c.tex} color={c.color} transparent opacity={c.opacity} depthWrite={false} fog={false} blending={THREE.AdditiveBlending} />
        </sprite>
      ))}
    </>
  );
}
