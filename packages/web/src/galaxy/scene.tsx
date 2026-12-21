/**
 * Galaxia 3D táctica (estilo EVE/Stellaris): la región repartida en cúmulos
 * estelares (galaxy/layout.ts), cada estrella con núcleo de su color y halo
 * suave, y un anillo táctico que dice su estado (sin explorar, explorada, con
 * asteroides, tuya, de otro jugador, con peligro). Encima, lo que vive en el
 * mapa: tus flotas atracadas y trabajando, nidos, señales, mundos NPC y
 * sucesos (galaxy/objects.ts), y arcos para los vuelos. Todo se puede tocar.
 *
 * Este archivo se carga aparte (React.lazy) y solo al abrir la Galaxia.
 * La lógica sale del motor a través de ./model, ./layout y ./objects: aquí solo se dibuja.
 */
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Billboard, CameraControls, CameraControlsImpl, PerformanceMonitor, QuadraticBezierLine, Stars } from "@react-three/drei";
import { Bloom, EffectComposer } from "@react-three/postprocessing";
import { createRng, homePlanet, isExplored, type GameState, type StarSystem } from "@nova/engine";
import {
  matchesFilters, ownedSystems, regionMarks,
  type CameraMode, type FilterId, type Flight, type Quality, type Vec3,
} from "./model";
import { clusterLinks, type RegionLayout } from "./layout";
import { dangerSystems, refKey, type MapObject, type MapRef, type Side } from "./objects";

const { ACTION } = CameraControlsImpl;

export interface SceneProps {
  game: GameState;
  /** Sistemas que se dibujan (la región, o solo el cúmulo elegido). */
  systems: StarSystem[];
  layout: RegionLayout;
  /** Cúmulo enfocado (null: toda la región). */
  cluster: number | null;
  objects: MapObject[];
  /** Lo que tiene la ficha abierta (refKey), para marcarlo. */
  picked: string | null;
  flights: Flight[];
  selected: number;
  onSelect: (system: number) => void;
  /** Doble clic: elegir y volar hasta el sistema. */
  onFly: (system: number) => void;
  /** Tocar una flota, un nido, un mundo o un suceso. */
  onPick: (ref: MapRef, system: number) => void;
  filters: ReadonlySet<FilterId>;
  mode: CameraMode;
  quality: Quality;
  /** El equipo va justo: la escena pide bajar a calidad ligera. */
  onSlow: () => void;
  /** Pide volar a un sistema (system -1: vista general o el cúmulo `cluster`). Cambia `n` para repetir. */
  fly: { system: number; n: number; cluster?: number | null } | null;
  /** Botones de zoom de la barra: +1 acerca, -1 aleja. */
  zoom: { dir: 1 | -1; n: number } | null;
  /** Sistema bajo el puntero (-1: ninguno), para las etiquetas. */
  onHover: (system: number) => void;
  /** Capa HTML con las etiquetas (data-sys y data-cl): la escena las coloca en cada fotograma. */
  labels: React.RefObject<HTMLDivElement | null>;
  /** El panel del sistema está abierto: la cámara deja el sistema a la vista (a la izquierda o arriba). */
  drawerOpen: boolean;
  /** La vista general está desplegada a la izquierda (solo en escritorio). */
  listOpen: boolean;
}

const ACCENT = "#35d0e6";
const FLIGHT_COLORS: Record<Flight["kind"], string> = {
  propia: "#35d0e6",
  jugador: "#b07cff",
  incursion: "#ff4d5e",
  enemiga: "#ff6b6b",
  aliada: "#4fd18b",
  neutral: "#ffc457",
};
export const SIDE_COLORS: Record<Side, string> = {
  propio: "#35d0e6",
  jugador: "#b07cff",
  aliado: "#4fd18b",
  enemigo: "#ff5a5a",
  pirata: "#ff5a5a",
  neutral: "#ffc457",
};

/** Vista general según el tamaño de la región. */
const overviewFor = (extent: number): Vec3 => [0, extent * 1.0, extent * 1.5];

export default function GalaxyScene(props: SceneProps) {
  const { quality, layout } = props;
  const ov = overviewFor(layout.extent);
  return (
    <Canvas
      className="g3-canvas"
      dpr={quality === "alta" ? [1, 2] : [1, 1.25]}
      gl={{ antialias: quality === "alta", powerPreference: "high-performance" }}
      camera={{ position: ov, fov: 50, near: 0.5, far: 6000 }}
      frameloop="always"
    >
      <color attach="background" args={["#03060d"]} />
      <fog attach="fog" args={["#03060d", layout.extent * 3, layout.extent * 8]} />
      <PerformanceMonitor onDecline={() => quality === "alta" && props.onSlow()} />
      <World {...props} />
      {quality === "alta" && (
        <EffectComposer multisampling={0}>
          {/* Halo atmosférico sutil: solo el núcleo de las estrellas supera el umbral. */}
          <Bloom mipmapBlur luminanceThreshold={0.92} luminanceSmoothing={0.12} intensity={0.42} radius={0.5} />
        </EffectComposer>
      )}
    </Canvas>
  );
}

/* ───────────── Contenido de la escena ───────────── */

function World(props: SceneProps) {
  const { game, systems, layout, cluster, objects, picked, flights, selected, onSelect, onFly, onPick, onHover, labels, drawerOpen, listOpen, filters, mode, quality, fly, zoom } = props;
  const pos = layout.pos;
  const gal = systems[0]?.galaxy ?? 0;
  const owned = useMemo(() => ownedSystems(game, gal), [game, game.planets.length, gal]);
  const marks = regionMarks(game, systems);
  const home = homePlanet(game).coords;
  const homeHere = home.galaxy === gal && systems.some((s) => s.system === home.system) ? home.system : -1;
  const ringCenter: Vec3 = homeHere > 0 ? pos.get(homeHere)! : [0, 0, 0];
  const [hover, setHover] = useState(-1);
  const visibleIds = useMemo(() => new Set(systems.map((s) => s.system)), [systems]);
  const clusters = cluster === null ? layout.clusters : layout.clusters.filter((c) => c.id === cluster);
  const danger = dangerSystems(objects, flights.filter((f) => f.kind === "incursion").map((f) => f.to));
  const bySystem = useMemo(() => {
    const m = new Map<number, MapObject[]>();
    for (const o of objects) {
      const l = m.get(o.system);
      if (l) l.push(o);
      else m.set(o.system, [o]);
    }
    return m;
  }, [objects]);
  const flightPicked = picked !== null && flights.some((f) => refKey(f.ref) === picked);
  const otherPlayer = useMemo(() => new Set(game.planets.filter((p) => p.coords.galaxy === gal && p.owner && p.owner !== game.player.id).map((p) => p.coords.system)), [game, game.planets.length, gal]);

  useEffect(() => () => void (document.body.style.cursor = ""), []);
  useEffect(() => onHover(hover), [hover]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <Backdrop seed={game.seed + gal * 7919} quality={quality} />
      <Ecliptic center={ringCenter} extent={layout.extent} />
      <ClusterDiscs clusters={clusters} />
      <Stems systems={systems} pos={pos} />
      <Links layout={layout} visible={visibleIds} />
      {systems.map((s) => {
        const explored = isExplored(game, s);
        const match = matchesFilters(s, filters, owned, marks, explored);
        return (
          <StarNode
            key={s.system}
            s={s}
            p={pos.get(s.system)!}
            explored={explored}
            asteroids={s.bodies.some((b) => b.kind === "asteroide")}
            dim={!match}
            highlight={filters.size > 0 && match}
            selected={s.system === selected}
            own={s.system === homeHere ? "natal" : owned.has(s.system) && !otherPlayer.has(s.system) ? "colonia" : otherPlayer.has(s.system) ? "jugador" : null}
            danger={danger.get(s.system) ?? null}
            hovered={s.system === hover}
            objects={bySystem.get(s.system)}
            picked={picked}
            quality={quality}
            onSelect={onSelect}
            onFly={onFly}
            onPick={onPick}
            onHover={(on) => {
              setHover((h) => (on ? s.system : h === s.system ? -1 : h));
              document.body.style.cursor = on ? "pointer" : "";
            }}
          />
        );
      })}
      {flights.map((f) => (
        <FlightArc key={f.key} f={f} a={f.from < 0 ? entryPoint(pos.get(f.to)!, f.entry ?? 0) : pos.get(f.from)!} b={pos.get(f.to)!} on={refKey(f.ref) === picked} faded={flightPicked && refKey(f.ref) !== picked} onPick={() => onPick(f.ref, f.to)} />
      ))}
      <Labels pos={pos} layout={layout} layer={labels} extent={layout.extent} />
      <Rig layout={layout} mode={mode} fly={fly} zoom={zoom} drawerOpen={drawerOpen} cardOpen={picked !== null} listOpen={listOpen} regionKey={`${gal}:${layout.clusters[0]?.systems[0] ?? 0}`} />
    </>
  );
}

/* ───────────── Plano eclíptico, discos de cúmulo y líneas ───────────── */

function Ecliptic({ center, extent }: { center: Vec3; extent: number }) {
  const tex = useMemo(eclipticTexture, []);
  useEffect(() => () => tex.dispose(), [tex]);
  const step = extent > 160 ? 50 : 40;
  const rings = Array.from({ length: Math.ceil((extent * 1.25) / step) }, (_, i) => (i + 1) * step);
  return (
    <group position={[center[0], 0, center[2]]}>
      <mesh rotation-x={-Math.PI / 2}>
        <circleGeometry args={[extent * 1.3, 96]} />
        <meshBasicMaterial map={tex} transparent opacity={0.12} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      {rings.map((r, i) => (
        <mesh key={r} rotation-x={-Math.PI / 2}>
          <ringGeometry args={[r - 0.22, r + 0.22, 160]} />
          <meshBasicMaterial color={ACCENT} transparent opacity={Math.max(0.05, 0.26 - i * 0.035)} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </group>
  );
}

/** Disco tenue bajo cada cúmulo, para leer el grupo de un vistazo. */
function ClusterDiscs({ clusters }: { clusters: RegionLayout["clusters"] }) {
  return (
    <>
      {clusters.map((c) => (
        <group key={c.id} position={[c.center[0], 0.05, c.center[2]]} rotation-x={-Math.PI / 2}>
          <mesh>
            <circleGeometry args={[c.radius, 64]} />
            <meshBasicMaterial color="#4ea1ff" transparent opacity={0.035} depthWrite={false} side={THREE.DoubleSide} />
          </mesh>
          <mesh>
            <ringGeometry args={[c.radius - 0.3, c.radius, 96]} />
            <meshBasicMaterial color="#4ea1ff" transparent opacity={0.22} depthWrite={false} side={THREE.DoubleSide} />
          </mesh>
        </group>
      ))}
    </>
  );
}

function Stems({ systems, pos }: { systems: StarSystem[]; pos: Map<number, Vec3> }) {
  const { lines, feet } = useMemo(() => {
    const l: number[] = [];
    const f: number[] = [];
    for (const s of systems) {
      const p = pos.get(s.system)!;
      l.push(p[0], p[1], p[2], p[0], 0, p[2]);
      f.push(p[0], 0, p[2]);
    }
    return { lines: new Float32Array(l), feet: new Float32Array(f) };
  }, [systems, pos]);
  const key = `${systems[0]?.system}:${systems.length}`;
  return (
    <>
      <lineSegments key={`l${key}`}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[lines, 3]} />
        </bufferGeometry>
        <lineBasicMaterial color={ACCENT} transparent opacity={0.14} depthWrite={false} />
      </lineSegments>
      <points key={`p${key}`}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[feet, 3]} />
        </bufferGeometry>
        <pointsMaterial color={ACCENT} size={1.1} transparent opacity={0.4} depthWrite={false} />
      </points>
    </>
  );
}

function Links({ layout, visible }: { layout: RegionLayout; visible: Set<number> }) {
  const arr = useMemo(() => {
    const out: number[] = [];
    for (const [a, b] of clusterLinks(layout)) {
      if (!visible.has(a) || !visible.has(b)) continue;
      out.push(...layout.pos.get(a)!, ...layout.pos.get(b)!);
    }
    return new Float32Array(out);
  }, [layout, visible]);
  return (
    <lineSegments key={`c${arr.length}:${arr[0] ?? 0}`}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[arr, 3]} />
      </bufferGeometry>
      <lineBasicMaterial color="#4ea1ff" transparent opacity={0.2} depthWrite={false} />
    </lineSegments>
  );
}

/* ───────────── Estrellas ───────────── */

const G_CORE = new THREE.SphereGeometry(0.85, 18, 14);
const G_HIT = new THREE.SphereGeometry(3.4, 8, 6);
const G_EXPLORED = new THREE.RingGeometry(2.2, 2.34, 56);
const G_ASTEROIDS = new THREE.RingGeometry(2.05, 2.55, 14, 1, 0.35, 0.95);
const G_OWN_IN = new THREE.RingGeometry(2.75, 3.0, 56);
const G_OWN_OUT = new THREE.RingGeometry(3.45, 3.58, 56);
const G_DANGER = Array.from({ length: 6 }, (_, i) => new THREE.RingGeometry(4.15, 4.5, 10, 1, i * (Math.PI / 3) + 0.14, Math.PI / 3 - 0.28));
const OWN_COLORS = { natal: ACCENT, colonia: "#4fd18b", jugador: "#b07cff" } as const;
const SP = new THREE.Vector3();

/** Tamaño aparente acotado: lejos, la estrella no desaparece; cerca, no tapa a sus vecinas. */
const apparent = (d: number) => Math.min(2.6, Math.max(0.8, d / 75));

function StarNode(props: {
  s: StarSystem; p: Vec3; explored: boolean; asteroids: boolean; dim: boolean; highlight: boolean; selected: boolean;
  own: keyof typeof OWN_COLORS | null; danger: "rojo" | "ambar" | null; hovered: boolean; objects: MapObject[] | undefined; picked: string | null; quality: Quality;
  onSelect: (s: number) => void; onFly: (s: number) => void; onPick: (ref: MapRef, system: number) => void; onHover: (on: boolean) => void;
}) {
  const { s, p, explored, dim, selected, own, danger, hovered, quality } = props;
  const group = useRef<THREE.Group>(null);
  const dangerRef = useRef<THREE.Group>(null);
  const alpha = dim ? 0.14 : explored || own ? 1 : 0.55;
  const core = useMemo(() => new THREE.Color(s.star.color).multiplyScalar(quality === "alta" && (explored || own) ? 1.4 : 1), [s.star.color, quality, explored, own]);
  const glow = useMemo(() => new THREE.Color(s.star.color), [s.star.color]);
  const bump = selected || hovered ? 1.25 : props.highlight ? 1.12 : 1;
  const small = explored || own ? 1 : 0.75;
  useFrame(({ camera }, dt) => {
    const g = group.current;
    if (!g) return;
    SP.set(p[0], p[1], p[2]);
    g.scale.setScalar(apparent(camera.position.distanceTo(SP)) * bump);
    if (dangerRef.current) dangerRef.current.rotation.z += dt * 0.35;
  });
  const click = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (e.delta > 6) return; // fue un arrastre de cámara, no un toque
    props.onSelect(s.system);
  };
  const showRings = !dim;
  return (
    <group position={p} ref={group}>
      <mesh geometry={G_CORE} scale={small}>
        <meshBasicMaterial color={core} toneMapped={false} transparent opacity={alpha} />
      </mesh>
      <sprite scale={[explored || own ? 5.6 : 3.6, explored || own ? 5.6 : 3.6, 1]}>
        <spriteMaterial map={halo()} color={glow} transparent opacity={alpha * (quality === "alta" ? 0.42 : 0.55)} depthWrite={false} blending={THREE.AdditiveBlending} />
      </sprite>
      <mesh
        geometry={G_HIT}
        onClick={click}
        onDoubleClick={(e) => { e.stopPropagation(); props.onFly(s.system); }}
        onPointerOver={(e) => { e.stopPropagation(); props.onHover(true); }}
        onPointerOut={() => props.onHover(false)}
      >
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      {showRings && (
        <Billboard>
          {explored && !own && (
            <mesh geometry={G_EXPLORED}>
              <meshBasicMaterial color="#a9c2e6" transparent opacity={0.45} toneMapped={false} depthWrite={false} />
            </mesh>
          )}
          {explored && props.asteroids && (
            <mesh geometry={G_ASTEROIDS}>
              <meshBasicMaterial color="#ffc457" transparent opacity={0.95} toneMapped={false} depthWrite={false} />
            </mesh>
          )}
          {own && (
            <>
              <mesh geometry={G_OWN_IN}>
                <meshBasicMaterial color={OWN_COLORS[own]} toneMapped={false} transparent opacity={0.95} depthWrite={false} />
              </mesh>
              <mesh geometry={G_OWN_OUT}>
                <meshBasicMaterial color={OWN_COLORS[own]} toneMapped={false} transparent opacity={0.6} depthWrite={false} />
              </mesh>
            </>
          )}
          {danger && (
            <group ref={dangerRef}>
              {G_DANGER.map((g, i) => (
                <mesh key={i} geometry={g}>
                  <meshBasicMaterial color={danger === "rojo" ? (i % 2 ? "#ffb347" : "#ff5a5a") : "#ffb347"} toneMapped={false} transparent opacity={0.9} depthWrite={false} />
                </mesh>
              ))}
            </group>
          )}
          {props.objects && <Icons list={props.objects} picked={props.picked} onPick={props.onPick} />}
        </Billboard>
      )}
      {selected && <SelectRing />}
    </group>
  );
}

function SelectRing() {
  const ref = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (ref.current) ref.current.rotation.z += dt * 0.8;
  });
  return (
    <Billboard>
      <group ref={ref}>
        {[0, 1, 2, 3].map((i) => (
          <mesh key={i}>
            <ringGeometry args={[5.1, 5.6, 16, 1, i * (Math.PI / 2) + 0.18, Math.PI / 2 - 0.36]} />
            <meshBasicMaterial color="#ff9a3c" toneMapped={false} />
          </mesh>
        ))}
      </group>
    </Billboard>
  );
}

/* ───────────── Iconos de lo que hay en cada sistema (se pueden tocar) ───────────── */

const G_ICON_HIT = new THREE.CircleGeometry(1.5, 12);
const ORDER: MapObject["kind"][] = ["incursion", "bloqueo", "atracada", "mineria", "orbita", "batalla", "escombros", "nido", "senal", "mundo", "suceso"];

/** Anillo que late (sucesos e incursiones). */
function Pulse({ color, r = 0.75 }: { color: string; r?: number }) {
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

function Fleet({ ships, color, down }: { ships: number; color: string; down?: boolean }) {
  return (
    <mesh geometry={wedgeFor(ships)} rotation-z={down ? Math.PI : 0}>
      <meshBasicMaterial color={color} toneMapped={false} side={THREE.DoubleSide} />
    </mesh>
  );
}

/* Marco de lo elegido: cuatro esquinas que giran y un aro que late, como el de los sistemas. */
const G_FRAME = [0, 1, 2, 3].map((i) => new THREE.RingGeometry(1.62, 1.86, 12, 1, i * (Math.PI / 2) + 0.24, Math.PI / 2 - 0.48));
const G_HOVER = new THREE.RingGeometry(1.5, 1.58, 32);
const PICK_COLOR = "#ff9a3c";

function PickFrame() {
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

function Icons({ list, picked, onPick }: { list: MapObject[]; picked: string | null; onPick: (ref: MapRef, system: number) => void }) {
  const [over, setOver] = useState<string | null>(null);
  const all = [...list].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  const sorted = all.slice(0, 5);
  // Lo elegido se ve siempre, aunque en el sistema haya más de lo que cabe.
  const chosen = all.find((o) => refKey(o.ref) === picked);
  if (chosen && !sorted.includes(chosen)) sorted[4] = chosen;
  return (
    <>
      {sorted.map((o, i) => {
        const color = SIDE_COLORS[o.side];
        const on = o === chosen;
        const x = 4.6 + i * 3.2;
        const y = -2.2;
        const hit = (e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation();
          if (e.delta > 6) return;
          onPick(o.ref, o.system);
        };
        return (
          <group key={o.key} position={[x, y, 0.01]} scale={on ? 1.2 : 1}>
            {on ? <PickFrame /> : over === o.key && (
              <mesh geometry={G_HOVER}>
                <meshBasicMaterial color="#ffffff" transparent opacity={0.7} toneMapped={false} />
              </mesh>
            )}
            {(o.kind === "atracada" || o.kind === "orbita") && <Fleet ships={o.ships} color={color} />}
            {o.kind === "batalla" && (
              <>
                {[1, -1].map((d) => (
                  <mesh key={d} rotation-z={(d * Math.PI) / 4}>
                    <planeGeometry args={[0.3, 2]} />
                    <meshBasicMaterial color={d > 0 ? "#ffc457" : "#ff5a5a"} toneMapped={false} />
                  </mesh>
                ))}
                <Pulse color="#ffc457" />
              </>
            )}
            {o.kind === "bloqueo" && (
              <>
                <mesh>
                  <ringGeometry args={[0.78, 1.05, 28]} />
                  <meshBasicMaterial color="#ff3b4e" toneMapped={false} />
                </mesh>
                <mesh rotation-z={Math.PI / 4}>
                  <planeGeometry args={[0.27, 1.8]} />
                  <meshBasicMaterial color="#ff3b4e" toneMapped={false} />
                </mesh>
              </>
            )}
            {o.kind === "mineria" && (
              <>
                <mesh rotation-z={Math.PI / 4}>
                  <ringGeometry args={[0.55, 0.95, 4]} />
                  <meshBasicMaterial color="#ffc457" toneMapped={false} />
                </mesh>
                <mesh>
                  <circleGeometry args={[0.3, 10]} />
                  <meshBasicMaterial color={color} toneMapped={false} />
                </mesh>
              </>
            )}
            {o.kind === "nido" && (
              <mesh rotation-z={Math.PI}>
                <circleGeometry args={[1, 3]} />
                <meshBasicMaterial color="#ff5a5a" toneMapped={false} />
              </mesh>
            )}
            {o.kind === "senal" && (
              <mesh>
                <ringGeometry args={[0.5, 0.9, 16]} />
                <meshBasicMaterial color="#ff9b6b" toneMapped={false} />
              </mesh>
            )}
            {o.kind === "mundo" && (
              <mesh>
                <circleGeometry args={[1, 4]} />
                <meshBasicMaterial color={o.side === "neutral" ? "#8fb3d9" : color} toneMapped={false} />
              </mesh>
            )}
            {o.kind === "suceso" && (
              <>
                <mesh>
                  <circleGeometry args={[0.48, 16]} />
                  <meshBasicMaterial color={color} toneMapped={false} />
                </mesh>
                <Pulse color={color} />
              </>
            )}
            {o.kind === "escombros" && (
              <>
                {[[-0.45, 0.3, 0.42], [0.4, 0.38, 0.34], [0.05, -0.4, 0.46]].map(([dx, dy, r], j) => (
                  <mesh key={j} position={[dx!, dy!, 0]} rotation-z={j * 0.9}>
                    <circleGeometry args={[r!, 5]} />
                    <meshBasicMaterial color="#b9c4d2" toneMapped={false} />
                  </mesh>
                ))}
              </>
            )}
            {o.kind === "incursion" && (
              <>
                <Fleet ships={o.ships} color="#ff3b4e" down />
                {!on && <Pulse color="#ff3b4e" r={1.2} />}
              </>
            )}
            <mesh
              geometry={G_ICON_HIT}
              onClick={hit}
              onPointerOver={(e) => { e.stopPropagation(); setOver(o.key); document.body.style.cursor = "pointer"; }}
              onPointerOut={() => { setOver((k) => (k === o.key ? null : k)); document.body.style.cursor = ""; }}
            >
              <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            </mesh>
          </group>
        );
      })}
    </>
  );
}

/* ───────────── Etiquetas (DOM encima del lienzo), con nivel de detalle por zoom ───────────── */

const LV = new THREE.Vector3();
const TV = new THREE.Vector3();
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/**
 * Coloca cada etiqueta de la capa HTML sobre su estrella, sin re-renderizar React.
 * - data-always="1": siempre visible (natal, colonias, elegido, con flotas o incursiones).
 * - Las demás aparecen al acercar la cámara, solo cerca del foco, y se desvanecen al alejarla.
 * - .g3-sub (resumen «5p · 9l»): solo muy cerca.
 * - data-cl: nombre del cúmulo, en la vista lejana.
 */
function Labels({ pos, layout, layer, extent }: { pos: Map<number, Vec3>; layout: RegionLayout; layer: React.RefObject<HTMLDivElement | null>; extent: number }) {
  const controls = useThree((s) => s.controls) as CameraControlsImpl | null;
  const near = extent * 0.95; // por debajo de esta distancia de cámara empiezan los nombres automáticos
  const close = extent * 0.42; // y por debajo de esta, el resumen
  useFrame(({ camera, size }) => {
    const root = layer.current;
    if (!root) return;
    if (controls) controls.getTarget(TV);
    else TV.set(0, 0, 0);
    const camDist = camera.position.distanceTo(TV);
    for (const el of Array.from(root.children) as HTMLElement[]) {
      let p: Vec3 | undefined;
      let opacity = 1;
      let lift = 4.2;
      if (el.dataset.cl) {
        const c = layout.clusters.find((x) => x.id === Number(el.dataset.cl));
        // Bajo el borde delantero del disco del cúmulo, para no tapar sus estrellas.
        p = c ? [c.center[0], 0, c.center[2] + c.radius] : undefined;
        opacity = clamp01((camDist - near * 0.8) / (near * 0.5));
        lift = 0;
      } else {
        p = pos.get(Number(el.dataset.sys));
        if (p && el.dataset.always !== "1") {
          const d = Math.hypot(p[0] - TV.x, p[1] - TV.y, p[2] - TV.z);
          opacity = clamp01((near - camDist) / (near * 0.35)) * clamp01((near * 0.55 - d) / (near * 0.2));
        }
        const sub = el.lastElementChild as HTMLElement | null;
        if (sub && sub.classList.contains("g3-sub")) sub.style.opacity = String(clamp01((close - camDist) / (close * 0.3)));
      }
      if (!p || opacity < 0.04) {
        el.style.visibility = "hidden";
        continue;
      }
      LV.set(p[0], p[1], p[2]);
      const scale = apparent(camera.position.distanceTo(LV));
      LV.y += lift * scale;
      LV.project(camera);
      if (LV.z > 1 || LV.z < -1) {
        el.style.visibility = "hidden";
        continue;
      }
      const x = ((LV.x + 1) / 2) * size.width;
      const y = ((1 - LV.y) / 2) * size.height;
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, ${el.dataset.cl ? "4px" : "-100%"})`;
      el.style.opacity = opacity.toFixed(2);
      el.style.visibility = "visible";
    }
  });
  return null;
}

/* ───────────── Arcos de vuelo ───────────── */

const FV = new THREE.Vector3();
const FW = new THREE.Vector3();

/** Punto lejano desde el que entra una flota cuyo origen no ves. */
const entryPoint = (to: Vec3, angle: number): Vec3 => [to[0] + Math.cos(angle) * 95, to[1] + 30, to[2] + Math.sin(angle) * 95];

function FlightArc({ f, a, b, on, faded, onPick }: { f: Flight; a: Vec3; b: Vec3; on: boolean; faded: boolean; onPick: () => void }) {
  const line = useRef<{ material: { dashOffset: number } } | null>(null);
  const dotRef = useRef<THREE.Group>(null);
  const noseRef = useRef<THREE.Group>(null);
  const color = FLIGHT_COLORS[f.kind];
  const { mid, dot, ahead } = useMemo(() => {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
    const M = A.clone().lerp(B, 0.5);
    M.y += 6 + A.distanceTo(B) * 0.28;
    const curve = new THREE.QuadraticBezierCurve3(A, M, B);
    return { mid: M.toArray() as Vec3, dot: curve.getPoint(f.progress).toArray() as Vec3, ahead: curve.getTangent(f.progress) };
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
          <group ref={noseRef}><Fleet ships={1} color={color} /></group>
          {on && <PickFrame />}
        </Billboard>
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
function halo(): THREE.Texture {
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

function eclipticTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, "rgba(53,208,230,0.55)");
  grad.addColorStop(0.6, "rgba(53,208,230,0.18)");
  grad.addColorStop(1, "rgba(53,208,230,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ───────────── Fondo: estrellas lejanas y nebulosa con paralaje ───────────── */

const NEBULA_COLORS = ["#1d4e89", "#5b2a86", "#0f6e7a", "#7a2e4a", "#284a9e"];

function Backdrop({ seed, quality }: { seed: number; quality: Quality }) {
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

/* ───────────── Cámara: orbitar, desplazar, zoom, volar, teclado ───────────── */

function Rig({ layout, mode, fly, zoom, drawerOpen, cardOpen, listOpen, regionKey }: { layout: RegionLayout; mode: CameraMode; fly: SceneProps["fly"]; zoom: SceneProps["zoom"]; drawerOpen: boolean; cardOpen: boolean; listOpen: boolean; regionKey: string }) {
  const pos = layout.pos;
  const OVERVIEW = overviewFor(layout.extent);
  const ref = useRef<CameraControlsImpl>(null);
  const keys = useRef(new Set<string>());
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const aspect = size.width / Math.max(1, size.height);
  // En pantallas verticales (móvil) la vista general se aleja para que quepa la región.
  const ov = (): Vec3 => (aspect < 1 ? [OVERVIEW[0], OVERVIEW[1] * 2.3, OVERVIEW[2] * 2.3] : OVERVIEW);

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
    void ref.current?.setLookAt(...ov(), 0, 0, 0, true);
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
    dir.normalize().multiplyScalar(Math.min(80, Math.max(40, c.distance)));
    void c.setLookAt(p[0] + dir.x, p[1] + dir.y, p[2] + dir.z, p[0], p[1], p[2], true);
  }, [fly?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  // Con el panel abierto, desplaza el encuadre para que el sistema no quede debajo:
  // en horizontal queda en el hueco entre la vista general y el panel; en vertical (móvil) el panel es un cajón abajo.
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const d = Math.min(c.distance, 80);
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

  return <CameraControls ref={ref} makeDefault minDistance={12} maxDistance={layout.extent * 4.5} smoothTime={0.28} draggingSmoothTime={0.08} dollyToCursor />;
}
