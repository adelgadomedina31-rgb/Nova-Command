/**
 * Galaxia 3D táctica (estilo EVE/Stellaris): la región repartida en cúmulos
 * estelares (galaxy/layout.ts), cada estrella con núcleo de su color y halo
 * suave, y un anillo táctico que dice su estado (sin explorar, explorada, con
 * asteroides, tuya, de otro jugador, con peligro). Encima, lo que vive en el
 * mapa: incursiones, nidos, señales, mundos NPC y sucesos (galaxy/objects.ts),
 * y arcos para los vuelos. Todo se puede tocar. Tus flotas atracadas se ven al
 * entrar en su sistema (doble clic), que dibuja system-scene.tsx.
 *
 * Este archivo se carga aparte (React.lazy) y solo al abrir la Galaxia.
 * La lógica sale del motor a través de ./model, ./layout y ./objects: aquí solo se dibuja.
 */
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Billboard, type CameraControlsImpl, PerformanceMonitor } from "@react-three/drei";
import { Bloom, EffectComposer } from "@react-three/postprocessing";
import { homePlanet, isExplored, type GameState, type StarSystem } from "@nova/engine";
import {
  matchesFilters, ownedSystems, regionMarks,
  type CameraMode, type FilterId, type Flight, type Quality, type Vec3,
} from "./model";
import { clusterLinks, type RegionLayout } from "./layout";
import { dangerSystems, refKey, regionIcons, type MapObject, type MapRef } from "./objects";
import { Backdrop, FlightArc, Glow, ModelLights, PICK_COLOR, PickFrame, Pulse, SIDE_COLORS, apparent, entryPoint, halo } from "./scene-kit";
import { Rig, overviewFor } from "./scene-rig";
import { Model, Squad, Turn } from "./ship-model";
import { SystemWorld } from "./system-scene";
import type { SystemView } from "./system-view";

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
  /** Sistema abierto por dentro (null: se ve la región). */
  inside: { sys: StarSystem; view: SystemView } | null;
  /** Etiquetas del interior (data-node), que también coloca la escena. */
  sysLabels: React.RefObject<HTMLDivElement | null>;
  /** Cuerpo o flota del interior bajo el puntero (clave del nodo). */
  onHoverNode: (key: string | null) => void;
  /** Dentro del sistema: tocar algo, o el vacío de la estrella. */
  onPickNode: (ref: MapRef) => void;
  onStar: () => void;
  /** La vista general está desplegada a la izquierda (solo en escritorio). */
  listOpen: boolean;
}

const ACCENT = "#35d0e6";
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
      {props.inside ? <SystemWorld {...props} inside={props.inside} /> : <World {...props} />}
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
    for (const o of regionIcons(objects)) {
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
      <ModelLights />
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
                  <meshBasicMaterial color={danger === "rojo" ? SIDE_COLORS.pirata : "#ffd27a"} toneMapped={false} transparent opacity={0.9} depthWrite={false} />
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
            <meshBasicMaterial color={PICK_COLOR} toneMapped={false} />
          </mesh>
        ))}
      </group>
    </Billboard>
  );
}

/* ───────────── Iconos de lo que hay en cada sistema (se pueden tocar) ───────────── */

const G_ICON_HIT = new THREE.CircleGeometry(1.5, 12);
const ORDER: MapObject["kind"][] = ["puesto", "batalla", "nido", "senal", "mundo", "suceso"];

const G_HOVER = new THREE.RingGeometry(1.5, 1.58, 32);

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
        // En fila bajo la estrella, por fuera del marco de selección.
        const x = (i - (sorted.length - 1) / 2) * 4.6;
        const y = -7.4;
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
            {o.kind === "nido" && (
              <mesh rotation-z={Math.PI}>
                <circleGeometry args={[1, 3]} />
                <meshBasicMaterial color={SIDE_COLORS.pirata} toneMapped={false} />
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
            {o.kind === "puesto" && (
              <>
                <Glow color="#ffd35a" size={4.4} />
                <group rotation-x={0.5}><Turn><Model id="estacion" size={4.2} fallback={<Pulse color="#ffd35a" />} /></Turn></group>
              </>
            )}
            {o.kind === "suceso" && o.hulls && (
              <>
                <Glow color={color} size={4.6} />
                <group rotation={[0.55, 0.9, 0]}><Squad hulls={o.hulls} size={3.8} fallback={<Pulse color={color} />} /></group>
              </>
            )}
            {o.kind === "suceso" && !o.hulls && (
              <>
                <mesh>
                  <circleGeometry args={[0.48, 16]} />
                  <meshBasicMaterial color={color} toneMapped={false} />
                </mesh>
                <Pulse color={color} />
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
const LW = new THREE.Vector3();
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/**
 * Coloca cada etiqueta de la capa HTML sobre su estrella, sin re-renderizar React.
 * - data-always="1": siempre visible (natal, colonias, elegido, con flotas o incursiones).
 * - Las demás aparecen al acercar la cámara, solo cerca del foco, y se desvanecen al alejarla.
 * - .g3-sub (cuántos planetas y lunas): solo muy cerca.
 * Si dos se pisan, se queda la más importante (lo tuyo y lo elegido) o la más cercana.
 * - data-cl: nombre del cúmulo, en la vista lejana.
 */
function Labels({ pos, layout, layer, extent }: { pos: Map<number, Vec3>; layout: RegionLayout; layer: React.RefObject<HTMLDivElement | null>; extent: number }) {
  const controls = useThree((s) => s.controls) as CameraControlsImpl | null;
  const sizes = useRef(new WeakMap<HTMLElement, { w: number; h: number }>());
  const frame = useRef(0);
  const near = extent * 0.95; // por debajo de esta distancia de cámara empiezan los nombres automáticos
  const close = extent * 0.42; // y por debajo de esta, el resumen
  useFrame(({ camera, size }) => {
    const root = layer.current;
    if (!root) return;
    if (controls) controls.getTarget(TV);
    else TV.set(0, 0, 0);
    const camDist = camera.position.distanceTo(TV);
    // El resumen de cada sistema solo sale de cerca (y así no ocupa sitio de lejos).
    const isNear = camDist < close;
    const measure = frame.current++ % 20 === 0 || isNear !== root.classList.contains("near");
    root.classList.toggle("near", isNear);
    const wanted: { el: HTMLElement; x: number; y: number; w: number; h: number; opacity: number; rank: number }[] = [];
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
      let s = sizes.current.get(el);
      if (!s || measure) sizes.current.set(el, (s = { w: el.offsetWidth, h: el.offsetHeight }));
      const cl = el.dataset.cl !== undefined;
      // Menor puesto, antes elige sitio.
      wanted.push({ el, x: x - s.w / 2, y: cl ? y + 4 : y - s.h, ...s, opacity, rank: cl ? -1 : (el.dataset.always === "1" ? 0 : 1e6) + camera.position.distanceTo(LW.set(...p)) });
    }
    wanted.sort((a, b) => a.rank - b.rank);
    const placed: typeof wanted = [];
    for (const q of wanted) {
      const clash = placed.some((o) => q.x < o.x + o.w && o.x < q.x + q.w && q.y < o.y + o.h && o.y < q.y + q.h);
      q.el.style.visibility = clash ? "hidden" : "visible";
      if (clash) continue;
      placed.push(q);
      q.el.style.transform = `translate3d(${q.x.toFixed(1)}px, ${q.y.toFixed(1)}px, 0)`;
      q.el.style.opacity = q.opacity.toFixed(2);
    }
  });
  return null;
}

/* ───────────── Textura del plano (sin archivos) ───────────── */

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
