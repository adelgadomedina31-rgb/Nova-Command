/**
 * El sistema por dentro: la estrella, sus órbitas y cada planeta, luna,
 * asteroide y cúmulo en su sitio (system-view.ts), con las flotas junto al
 * mundo que las tiene. Los nombres y las etiquetas de flota son HTML
 * (system-ui.tsx); aquí se colocan en cada fotograma sin que se pisen.
 */
import type React from "react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Billboard } from "@react-three/drei";
import { createRng, type StarSystem } from "@nova/engine";
import type { Quality } from "./model";
import { refKey, type MapObject, type MapRef } from "./objects";
import { Backdrop, Fleet, FlightArc, Glow, PickFrame, Pulse, SIDE_COLORS, halo } from "./scene-kit";
import { Rig } from "./scene-rig";
import { Model, Squad, Turn, Wreck } from "./ship-model";
import type { SceneProps } from "./scene";
import type { NodeTone, SysNode, SystemView } from "./system-view";

export const TONE_COLORS: Record<NodeTone, string> = {
  natal: "#35d0e6", colonia: "#4fd18b", puesto: "#ffc457", luna: "#9db8ff", jugador: "#b07cff", mundo: "#8fb3d9", pirata: "#ff8a2b", libre: "#6f7f9c",
};

const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

export function SystemWorld(props: SceneProps & { inside: { sys: StarSystem; view: SystemView } }) {
  const { game, inside, picked, quality, mode, zoom, drawerOpen, sysLabels, onPickNode, onHoverNode, onStar } = props;
  const { sys, view } = inside;
  const [focus, setFocus] = useState<{ system: number; n: number } | null>(null);
  const layout = useMemo(() => ({ pos: new Map(view.nodes.map((n, i) => [i, n.pos] as const)), extent: view.extent, clusters: [] }), [view]);
  // En vertical la ficha tapa más de medio mapa: la cámara va a lo elegido.
  const upright = useThree((s) => s.size.width < s.size.height);
  useEffect(() => {
    if (!upright || picked === null) return;
    const i = view.nodes.findIndex((n) => refKey(n.ref) === picked || n.objects.some((o) => refKey(o.ref) === picked));
    if (i >= 0) setFocus((f) => ({ system: i, n: (f?.n ?? 0) + 1 }));
  }, [picked, upright]); // eslint-disable-line react-hooks/exhaustive-deps
  const flightPicked = picked !== null && view.flights.some((f) => refKey(f.ref) === picked);
  const hover = (key: string | null) => {
    document.body.style.cursor = key ? "pointer" : "";
    onHoverNode(key);
  };
  useEffect(() => () => void (document.body.style.cursor = ""), []);
  return (
    <>
      <Backdrop seed={game.seed + sys.galaxy * 7919} quality={quality} />
      <ambientLight intensity={0.55} />
      {/* Desde arriba: sin ella, las naves y la estación se verían a contraluz. */}
      <directionalLight position={[20, 60, 30]} intensity={1.6} />
      <pointLight position={[0, 0, 0]} intensity={3.2} decay={0} color={sys.star.color} />
      <Star color={sys.star.color} quality={quality} onPick={onStar} />
      {view.orbits.map((o) => <Orbit key={o.position} r={o.r} belt={o.belt} seed={hash(`${sys.galaxy}:${sys.system}:${o.position}`)} />)}
      {view.nodes.map((n, i) => (
        <Node key={n.key} n={n} seed={hash(`${sys.galaxy}:${sys.system}:${n.key}`)} on={refKey(n.ref) === picked} picked={picked} onPick={onPickNode} onHover={(on) => hover(on ? n.key : null)} onFly={() => setFocus((f) => ({ system: i, n: (f?.n ?? 0) + 1 }))} />
      ))}
      {view.flights.map((f) => (
        <FlightArc key={f.key} f={f} a={f.a} b={f.b} on={refKey(f.ref) === picked} faded={flightPicked && refKey(f.ref) !== picked} onPick={() => onPickNode(f.ref)} size={4} />
      ))}
      <SystemLabelPlacer view={view} layer={sysLabels} />
      <Rig layout={layout} mode={mode} fly={focus} zoom={zoom} drawerOpen={drawerOpen} cardOpen={picked !== null} listOpen={false} regionKey={`${sys.galaxy}:${sys.system}`} near={[26, 40]} far={3.6} fit={[1.38, 2.1]} arrive />
    </>
  );
}

function Star({ color, quality, onPick }: { color: string; quality: Quality; onPick: () => void }) {
  const core = useMemo(() => new THREE.Color(color).multiplyScalar(quality === "alta" ? 1.35 : 1), [color, quality]);
  return (
    <group>
      <mesh onClick={(e) => { e.stopPropagation(); if (e.delta <= 6) onPick(); }}>
        <sphereGeometry args={[3.6, 40, 28]} />
        <meshBasicMaterial color={core} toneMapped={false} />
      </mesh>
      {[[15, 0.55], [32, 0.18]].map(([s, o]) => (
        <sprite key={s} scale={[s!, s!, 1]}>
          <spriteMaterial map={halo()} color={color} transparent opacity={o} depthWrite={false} blending={THREE.AdditiveBlending} />
        </sprite>
      ))}
    </group>
  );
}

/** Una órbita: un aro fino y, si es el cinturón, un reguero de rocas. */
function Orbit({ r, belt, seed }: { r: number; belt: boolean; seed: number }) {
  const rocks = useMemo(() => {
    if (!belt) return null;
    const rng = createRng(seed);
    const n = 420;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = rng.next() * Math.PI * 2;
      const d = r + (rng.next() + rng.next() - 1) * 2.6;
      arr[i * 3] = Math.cos(a) * d;
      arr[i * 3 + 1] = (rng.next() - 0.5) * 0.9;
      arr[i * 3 + 2] = Math.sin(a) * d;
    }
    return arr;
  }, [belt, r, seed]);
  return (
    <>
      <mesh rotation-x={-Math.PI / 2}>
        <ringGeometry args={[r - 0.05, r + 0.05, 180]} />
        <meshBasicMaterial color="#6fa8dc" transparent opacity={0.34} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      {rocks && (
        <points>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[rocks, 3]} />
          </bufferGeometry>
          <pointsMaterial color="#b39a7c" size={0.34} transparent opacity={0.75} depthWrite={false} />
        </points>
      )}
    </>
  );
}

/* ───────────── Cuerpos ───────────── */

const G_PLANET = new THREE.SphereGeometry(1, 40, 28);
const G_ROCK = new THREE.DodecahedronGeometry(1, 0);
const G_NEST = new THREE.OctahedronGeometry(1, 0);

function Node({ n, seed, on, picked, onPick, onHover, onFly }: { n: SysNode; seed: number; on: boolean; picked: string | null; onPick: (r: MapRef) => void; onHover: (on: boolean) => void; onFly: () => void }) {
  const spin = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (spin.current) spin.current.rotation.y += dt * 0.12;
  });
  const color = TONE_COLORS[n.tone];
  // En un asteroide, la estación es más grande que la roca.
  const reach = n.tone === "puesto" && n.look === "asteroide" ? 1.9 : n.r;
  // Cada flota da vueltas en su propia órbita: la atracada más cerca, el bloqueo por fuera y al revés.
  const around = n.objects.filter((o) => o.kind === "atracada" || o.kind === "orbita" || o.kind === "mineria" || o.kind === "bloqueo" || (o.kind === "suceso" && o.hulls)).slice(0, 4);
  const debris = n.objects.find((o) => o.kind === "escombros");
  // Los restos, por el lado de la estrella: hacia fuera están las lunas.
  const far = Math.hypot(n.pos[0], n.pos[2]) || 1;
  const wreckAt: [number, number, number] = [(-n.pos[0] / far) * (n.r + 3.2), 0.5, (-n.pos[2] / far) * (n.r + 3.2)];
  const click = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (e.delta <= 6) onPick(n.ref);
  };
  return (
    <group position={n.pos}>
      <group ref={spin} rotation-z={0.25}>
        <Look n={n} seed={seed} />
      </group>
      {n.tone !== "libre" && n.kind === "cuerpo" && (
        <mesh rotation-x={-Math.PI / 2}>
          <ringGeometry args={[n.r + 0.55, n.r + (n.tone === "natal" ? 0.85 : 0.72), 64]} />
          <meshBasicMaterial color={color} transparent opacity={0.95} toneMapped={false} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
      )}
      {n.tone === "puesto" && <group position-y={n.look === "asteroide" ? 1.5 : n.r + 0.8}><Turn><Model id="estacion" size={n.look === "asteroide" ? 4.8 : 3.4} /></Turn></group>}
      {n.look === "nido" && n.chip && <Orbiter r={3.2} speed={0.18}><Model id="pirata" size={2.8} /></Orbiter>}
      {around.map((o, i) => <Patrol key={o.key} o={o} r={n.r + 2.2 + i * 1.4} back={o.kind === "bloqueo"} on={refKey(o.ref) === picked} onPick={onPick} />)}
      {debris && (
        <group position={wreckAt}>
          <Glow color="#ff9a4a" size={3.8} />
          <Wreck seed={seed} size={2} />
          {refKey(debris.ref) === picked && <Billboard scale={1.1}><PickFrame /></Billboard>}
          <Hit r={1.8} onPick={() => onPick(debris.ref)} />
        </group>
      )}
      {on && <Billboard scale={(reach + 0.8) / 1.5} position-y={reach - n.r}><PickFrame /></Billboard>}
      <mesh onClick={click} onDoubleClick={(e) => { e.stopPropagation(); onFly(); }} onPointerOver={(e) => { e.stopPropagation(); onHover(true); }} onPointerOut={() => onHover(false)}>
        <sphereGeometry args={[Math.max(1.5, reach + 0.4), 12, 8]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
    </group>
  );
}

/** Zona invisible que se puede tocar. */
function Hit({ r, onPick }: { r: number; onPick: () => void }) {
  return (
    <mesh onClick={(e) => { e.stopPropagation(); if (e.delta <= 6) onPick(); }} onPointerOver={(e) => { e.stopPropagation(); document.body.style.cursor = "pointer"; }} onPointerOut={() => (document.body.style.cursor = "")}>
      <sphereGeometry args={[r, 8, 6]} />
      <meshBasicMaterial transparent opacity={0} depthWrite={false} />
    </mesh>
  );
}

/** Da vueltas a su mundo con el morro (+Z) hacia donde va. */
function Orbiter({ r, back, speed = 0.3, children }: { r: number; back?: boolean; speed?: number; children: ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  const ship = useRef<THREE.Group>(null);
  useFrame(({ clock, camera }) => {
    if (ref.current) ref.current.rotation.y = clock.elapsedTime * (back ? -speed : speed) + (back ? 2 : 0);
    // De lejos se agrandan, para que se distingan desde la vista general del sistema.
    if (ship.current) ship.current.scale.setScalar(Math.max(1, Math.min(1.8, camera.position.distanceTo(ship.current.getWorldPosition(V)) / 45)));
  });
  return (
    <group ref={ref}>
      <group ref={ship} position={[r, 0, 0]} rotation-y={back ? 0 : Math.PI}>{children}</group>
    </group>
  );
}

/** Una flota junto a su mundo: con su modelo si lo tiene o, si no, en formación. */
function Patrol({ o, r, back, on, onPick }: { o: MapObject; r: number; back?: boolean; on: boolean; onPick: (r: MapRef) => void }) {
  const color = SIDE_COLORS[o.side];
  const wedge = <group rotation-x={Math.PI / 2} scale={0.62}><Fleet ships={o.ships} color={color} /></group>;
  return (
    <Orbiter r={r} back={back} speed={o.kind === "mineria" ? 0.14 : back ? 0.22 : 0.3}>
      {o.hulls ? <><Glow color={color} size={3.4} /><Squad hulls={o.hulls} size={2.6} fallback={wedge} /></> : wedge}
      {on && <Billboard scale={0.9}><PickFrame /></Billboard>}
      <Hit r={1.2} onPick={() => onPick(o.ref)} />
    </Orbiter>
  );
}

function Look({ n, seed }: { n: SysNode; seed: number }) {
  const rocks = useMemo(() => {
    const rng = createRng(seed);
    return Array.from({ length: 9 }, () => {
      const a = rng.next() * Math.PI * 2, d = Math.sqrt(rng.next()) * 1.9;
      return { p: [Math.cos(a) * d, (rng.next() - 0.5) * 1.1, Math.sin(a) * d] as const, s: 0.2 + rng.next() * 0.38, turn: rng.next() * 6 };
    });
  }, [seed]);
  if (n.look === "cumulo") {
    return (
      <>
        {rocks.map((k, i) => (
          <mesh key={i} geometry={G_ROCK} position={k.p} scale={k.s} rotation={[k.turn, k.turn * 2, 0]}>
            <meshStandardMaterial color={i % 3 ? "#a48b6d" : "#d9a55a"} roughness={0.95} flatShading />
          </mesh>
        ))}
      </>
    );
  }
  if (n.look === "nido") {
    return (
      <>
        <mesh geometry={G_NEST} scale={[0.8, 1.35, 0.8]}><meshStandardMaterial color="#7a3a1c" emissive="#ff7a1a" emissiveIntensity={0.45} flatShading /></mesh>
        <mesh rotation-x={Math.PI / 2}><torusGeometry args={[1.35, 0.1, 6, 24]} /><meshStandardMaterial color="#8a6550" emissive="#ff7a1a" emissiveIntensity={0.25} /></mesh>
      </>
    );
  }
  if (n.look === "suceso" && n.hulls) {
    const color = SIDE_COLORS[n.side ?? "neutral"];
    return <><Glow color={color} size={4.4} /><Squad hulls={n.hulls} size={3} fallback={<Billboard><Pulse color={color} /></Billboard>} /></>;
  }
  if (n.look === "suceso") return <Billboard><mesh><circleGeometry args={[0.5, 20]} /><meshBasicMaterial color="#ffc457" toneMapped={false} /></mesh><Pulse color="#ffc457" /></Billboard>;
  if (n.look === "asteroide") {
    return <mesh geometry={G_ROCK} scale={[n.r * 1.2, n.r * 0.85, n.r]}><meshStandardMaterial color="#9a8a78" roughness={0.95} flatShading /></mesh>;
  }
  return <Planet look={n.look} r={n.r} seed={seed} />;
}

const AIR: Record<string, string> = { templado: "#6fc3ff", oceanico: "#5fb8ff", arido: "#ffcf96", helado: "#d8f1ff", volcanico: "#ff7b4a", gaseoso: "#ffd9a0" };

function Planet({ look, r, seed }: { look: string; r: number; seed: number }) {
  const tex = useMemo(() => planetTexture(look, seed), [look, seed]);
  useEffect(() => () => tex.dispose(), [tex]);
  const air = AIR[look];
  return (
    <>
      <mesh geometry={G_PLANET} scale={r}>
        <meshStandardMaterial map={tex} roughness={0.9} metalness={0} emissive="#ffffff" emissiveMap={tex} emissiveIntensity={look === "volcanico" ? 0.5 : 0.16} />
      </mesh>
      {air && (
        <sprite scale={[r * 3.5, r * 3.5, 1]}>
          <spriteMaterial map={halo()} color={air} transparent opacity={0.3} depthWrite={false} blending={THREE.AdditiveBlending} />
        </sprite>
      )}
      {look === "gaseoso" && seed % 2 === 0 && (
        <mesh rotation-x={-Math.PI / 2 + 0.35}>
          <ringGeometry args={[r * 1.35, r * 1.95, 72]} />
          <meshBasicMaterial color="#d8c19a" transparent opacity={0.4} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
      )}
    </>
  );
}

/** Colores de cada mundo: fondo, manchas (tierra, lava, cráteres) y casquetes. */
const SKIN: Record<string, { base: string; spots: string[]; cap?: string; bands?: boolean; clouds?: boolean }> = {
  templado: { base: "#1f5fa8", spots: ["#3f9a5c", "#5bb06a", "#8a8a4e"], cap: "#eaf6ff", clouds: true },
  oceanico: { base: "#1a6fc0", spots: ["#2f8ad6", "#1558a0", "#3fa7a0"], cap: "#dff2ff", clouds: true },
  arido: { base: "#c08a52", spots: ["#a06a38", "#d9ab74", "#7e5230"] },
  helado: { base: "#cfe6f4", spots: ["#a9cbe2", "#eef9ff", "#8db4d2"], cap: "#ffffff" },
  volcanico: { base: "#3a1712", spots: ["#ff6a2e", "#5a221a", "#ffa04a", "#24100d"] },
  sin_atmosfera: { base: "#8d8d92", spots: ["#6f6f76", "#a7a7ab", "#5b5b62"] },
  gaseoso: { base: "#d2ac7c", spots: ["#b07c4c", "#e6cda2", "#96673e", "#f1dfbd"], bands: true },
  rocosa: { base: "#a3a3a8", spots: ["#7c7c84", "#bcbcc0"] },
  helada: { base: "#d3e4f0", spots: ["#a5c0d4", "#f1f8fc"] },
  volcanica: { base: "#5a2a20", spots: ["#ff8a52", "#3c1a14"] },
  metalica: { base: "#b3a68e", spots: ["#8c7f69", "#d4c8b1"] },
};

function planetTexture(look: string, seed: number): THREE.Texture {
  const skin = SKIN[look] ?? SKIN.sin_atmosfera!;
  const rng = createRng(seed);
  const W = 512, H = 256;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  g.fillStyle = skin.base;
  g.fillRect(0, 0, W, H);
  // Se pinta también a un lado y a otro para que la costura no se note.
  const blob = (x: number, y: number, rx: number, ry: number, color: string, alpha: number) => {
    g.fillStyle = color;
    g.globalAlpha = alpha;
    for (const dx of [-W, 0, W]) {
      g.beginPath();
      g.ellipse(x + dx, y, rx, ry, 0, 0, Math.PI * 2);
      g.fill();
    }
  };
  if (skin.bands) {
    for (let y = 0; y < H; ) {
      const h = 6 + rng.next() * 22;
      g.globalAlpha = 0.35 + rng.next() * 0.5;
      g.fillStyle = skin.spots[rng.int(skin.spots.length)]!;
      g.fillRect(0, y, W, h);
      y += h;
    }
    blob(W * rng.next(), H * 0.62, 34, 14, "#b4552e", 0.75);
  } else {
    for (let i = 0; i < 16; i++) {
      // Cada mancha es un racimo de óvalos: así sale una costa y no un círculo.
      const x = rng.next() * W, y = H * (0.12 + rng.next() * 0.76), color = skin.spots[rng.int(skin.spots.length)]!;
      for (let k = 0; k < 7; k++) blob(x + (rng.next() - 0.5) * 80, y + (rng.next() - 0.5) * 40, 6 + rng.next() * 26, 4 + rng.next() * 14, color, 0.75);
    }
  }
  if (skin.cap) for (const y of [0, H]) for (let i = 0; i < 26; i++) blob(rng.next() * W, y, 26, 8 + rng.next() * 12, skin.cap, 0.85);
  if (skin.clouds) for (let i = 0; i < 26; i++) blob(rng.next() * W, rng.next() * H, 18 + rng.next() * 40, 2 + rng.next() * 4, "#ffffff", 0.28);
  g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

/* ───────────── Etiquetas ───────────── */

const V = new THREE.Vector3();
interface Box { x: number; y: number; w: number; h: number }
/** Quién elige sitio antes: la capital, tus planetas, tus lunas y puestos, y luego el resto. */
const TONE_ORDER: NodeTone[] = ["natal", "colonia", "luna", "puesto", "jugador", "mundo", "pirata", "libre"];
const rank = (n: SysNode | undefined) => (n ? TONE_ORDER.indexOf(n.tone) : 99);
const hits = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Coloca cada etiqueta (data-node) junto a su cuerpo: debajo o, si ahí tapa a
 * otro, a un lado o encima. Van por importancia (data-pri): lo tuyo y lo que
 * pasa (2) sale siempre; un planeta libre (1) se calla si no cabe; una luna o un asteroide libre (0) solo dice su
 * nombre de cerca, al señalarlo o al elegirlo (3).
 */
function SystemLabelPlacer({ view, layer }: { view: SystemView; layer: React.RefObject<HTMLDivElement | null> }) {
  const byKey = useMemo(() => new Map(view.nodes.map((n) => [n.key, n])), [view]);
  const sizes = useRef(new Map<string, { w: number; h: number }>());
  const controls = useRef<Box[]>([]);
  const frame = useRef(0);
  const fov = useThree((s) => (s.camera as THREE.PerspectiveCamera).fov);
  useFrame(({ camera, size }) => {
    const root = layer.current;
    if (!root) return;
    const measure = frame.current++ % 20 === 0;
    const k = size.height / 2 / Math.tan((fov * Math.PI) / 360);
    const els = (Array.from(root.children) as HTMLElement[]).sort((a, b) => Number(b.dataset.pri) - Number(a.dataset.pri) || rank(byKey.get(a.dataset.node!)) - rank(byKey.get(b.dataset.node!)));
    if (measure) {
      // Los controles que flotan sobre el mapa: ahí tampoco se pone nada.
      const o = root.getBoundingClientRect();
      controls.current = Array.from(root.parentElement?.querySelectorAll(".g3-hud > *, .g3-zoom, .g3-legend") ?? []).map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0).map((r) => ({ x: r.x - o.x, y: r.y - o.y, w: r.width, h: r.height }));
    }
    // Los cuerpos también ocupan sitio: una etiqueta puede rozar a otro, no taparlo.
    const discs = view.nodes.map((n) => {
      const dist = V.set(...n.pos).distanceTo(camera.position);
      V.project(camera);
      const r = (n.r * k) / dist;
      return { key: n.key, dist, z: V.z, r, x: ((V.x + 1) / 2) * size.width, y: ((1 - V.y) / 2) * size.height };
    });
    const placed: Box[] = [...controls.current];
    for (const el of els) {
      const key = el.dataset.node!;
      const n = byKey.get(key);
      const pri = Number(el.dataset.pri);
      if (!n) continue;
      if (measure || !sizes.current.has(key)) sizes.current.set(key, { w: el.offsetWidth, h: el.offsetHeight });
      const { w, h } = sizes.current.get(key)!;
      const d = discs.find((q) => q.key === key)!;
      let show = d.z < 1 && d.x > -d.r && d.x < size.width + d.r && d.y > -d.r && d.y < size.height + d.r && (pri > 0 || d.dist < 48);
      const others: Box[] = discs.filter((q) => q.key !== key && q.r > 3).map((q) => ({ x: q.x - q.r / 2, y: q.y - q.r / 2, w: q.r, h: q.r }));
      const gap = d.r + 6;
      const spots: Box[] = [
        { x: d.x - w / 2, y: d.y + gap, w, h },
        { x: d.x - w * 0.25, y: d.y + gap, w, h },
        { x: d.x - w * 0.75, y: d.y + gap, w, h },
        { x: d.x + gap, y: d.y - 10, w, h },
        { x: d.x - gap - w, y: d.y - 10, w, h },
        { x: d.x - w / 2, y: d.y - gap - h, w, h },
      ];
      // Siempre entera dentro de la pantalla.
      for (const b of spots) {
        b.x = Math.max(4, Math.min(size.width - w - 4, b.x));
        b.y = Math.max(4, Math.min(size.height - h - 4, b.y));
      }
      const free = (b: Box) => !placed.some((p) => hits(p, b));
      let box = show ? (spots.find((b) => free(b) && !others.some((p) => hits(p, b))) ?? spots.find(free)) : spots[0];
      if (!box) {
        if (pri < 2) show = false;
        box = { ...spots[0]! };
        // Sin hueco al lado: el más cercano alrededor, unido a su cuerpo con una línea.
        search: for (let ring = 1; ring < 12; ring++) {
          for (let i = 0; i < 12; i++) {
            const a = (i * Math.PI) / 6 + Math.PI / 2, far = gap + ring * 16;
            const b = { x: d.x + Math.cos(a) * (far + w / 2) - w / 2, y: d.y + Math.sin(a) * (far + h / 2) - h / 2, w, h };
            if (b.x < 4 || b.y < 4 || b.x + w > size.width - 4 || b.y + h > size.height - 4 || !free(b)) continue;
            box = b;
            break search;
          }
        }
      }
      if (show) placed.push(box);
      el.style.visibility = show ? "visible" : "hidden";
      if (!show) continue;
      el.style.transform = `translate3d(${box.x.toFixed(1)}px, ${box.y.toFixed(1)}px, 0)`;
      const lead = el.querySelector<HTMLElement>(".sy-lead");
      if (!lead) continue;
      // Del borde de la etiqueta al cuerpo, solo si quedó lejos.
      const px = Math.max(box.x, Math.min(box.x + w, d.x)), py = Math.max(box.y, Math.min(box.y + h, d.y));
      const len = Math.hypot(d.x - px, d.y - py) - d.r;
      lead.style.display = len > 12 ? "block" : "none";
      if (len > 12) lead.style.cssText = `display:block;left:${(px - box.x).toFixed(1)}px;top:${(py - box.y).toFixed(1)}px;width:${len.toFixed(1)}px;transform:rotate(${Math.atan2(d.y - py, d.x - px).toFixed(3)}rad)`;
    }
  });
  return null;
}
