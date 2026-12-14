/**
 * U2 · Galaxia 3D táctica (estilo EVE): la región en su posición 3D real.
 * Plano eclíptico con anillos desde tu planeta natal, líneas verticales de
 * cada estrella al plano, brillo (Bloom) en calidad alta, nebulosa de fondo
 * con paralaje, constelaciones, y arcos animados para tus flotas, las
 * incursiones que tus Sensores ya ven y el tráfico de los sucesos.
 *
 * Este archivo se carga aparte (React.lazy) y solo al abrir la Galaxia.
 * Toda la lógica sale del motor a través de ./model: aquí solo se dibuja.
 */
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Billboard, CameraControls, CameraControlsImpl, PerformanceMonitor, QuadraticBezierLine, Stars } from "@react-three/drei";
import { Bloom, EffectComposer } from "@react-three/postprocessing";
import { createRng, homePlanet, isExplored, type GameState, type StarSystem } from "@nova/engine";
import {
  matchesFilters, ownedSystems, regionCenter, regionFlights, regionMarks, scenePos,
  type CameraMode, type FilterId, type Flight, type Quality, type SysMarks, type Vec3,
} from "./model";

const { ACTION } = CameraControlsImpl;

export interface SceneProps {
  game: GameState;
  systems: StarSystem[];
  selected: number;
  onSelect: (system: number) => void;
  /** Doble clic: elegir y volar hasta el sistema. */
  onFly: (system: number) => void;
  filters: ReadonlySet<FilterId>;
  mode: CameraMode;
  quality: Quality;
  /** El equipo va justo: la escena pide bajar a calidad ligera. */
  onSlow: () => void;
  /** Pide volar a un sistema (system -1: vista general de la región). Cambia `n` para repetir. */
  fly: { system: number; n: number } | null;
  /** Botones de zoom de la barra: +1 acerca, -1 aleja. */
  zoom: { dir: 1 | -1; n: number } | null;
  /** Sistema bajo el puntero (-1: ninguno), para las etiquetas. */
  onHover: (system: number) => void;
  /** Capa HTML con las etiquetas (data-sys): la escena las coloca en cada fotograma. */
  labels: React.RefObject<HTMLDivElement | null>;
  /** El panel del sistema está abierto: la cámara deja el sistema a la vista (a la izquierda o arriba). */
  drawerOpen: boolean;
}

const ACCENT = "#35d0e6";
const FLIGHT_COLORS: Record<Flight["kind"], string> = {
  propia: "#35d0e6",
  incursion: "#ff4d5e",
  enemiga: "#ff6b6b",
  aliada: "#4fd18b",
  neutral: "#ffc457",
};
const OVERVIEW: Vec3 = [0, 105, 165];

export default function GalaxyScene(props: SceneProps) {
  const { quality } = props;
  return (
    <Canvas
      className="g3-canvas"
      dpr={quality === "alta" ? [1, 2] : [1, 1.25]}
      gl={{ antialias: quality === "alta", powerPreference: "high-performance" }}
      camera={{ position: OVERVIEW, fov: 50, near: 0.5, far: 4000 }}
      frameloop="always"
    >
      <color attach="background" args={["#03060d"]} />
      <fog attach="fog" args={["#03060d", 380, 1300]} />
      <PerformanceMonitor onDecline={() => quality === "alta" && props.onSlow()} />
      <World {...props} />
      {quality === "alta" && (
        <EffectComposer multisampling={0}>
          <Bloom mipmapBlur luminanceThreshold={0.55} luminanceSmoothing={0.2} intensity={1.15} radius={0.72} />
        </EffectComposer>
      )}
    </Canvas>
  );
}

/* ───────────── Contenido de la escena ───────────── */

function World({ game, systems, selected, onSelect, onFly, onHover, labels, drawerOpen, filters, mode, quality, fly, zoom }: SceneProps) {
  const center = useMemo(() => regionCenter(systems), [systems]);
  const pos = useMemo(() => new Map(systems.map((s) => [s.system, scenePos(s, center)] as const)), [systems, center]);
  const gal = systems[0]?.galaxy ?? 0;
  const owned = useMemo(() => ownedSystems(game, gal), [game, game.planets.length, gal]);
  const marks = regionMarks(game, systems);
  const flights = regionFlights(game, systems);
  const home = homePlanet(game).coords;
  const homeHere = home.galaxy === gal && pos.has(home.system) ? home.system : -1;
  const ringCenter: Vec3 = homeHere > 0 ? pos.get(homeHere)! : [0, 0, 0];
  const [hover, setHover] = useState(-1);

  useEffect(() => () => void (document.body.style.cursor = ""), []);
  useEffect(() => onHover(hover), [hover]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <Backdrop seed={game.seed + gal * 7919} quality={quality} />
      <Ecliptic center={ringCenter} />
      <Stems systems={systems} pos={pos} />
      <Constellations systems={systems} pos={pos} />
      {systems.map((s) => (
        <StarNode
          key={s.system}
          s={s}
          p={pos.get(s.system)!}
          explored={isExplored(game, s)}
          dim={!matchesFilters(s, filters, owned, marks, isExplored(game, s))}
          highlight={filters.size > 0 && matchesFilters(s, filters, owned, marks, isExplored(game, s))}
          selected={s.system === selected}
          owned={owned.has(s.system)}
          home={s.system === homeHere}
          hovered={s.system === hover}
          marks={marks.get(s.system)}
          quality={quality}
          onSelect={onSelect}
          onFly={onFly}
          onHover={(on) => {
            setHover((h) => (on ? s.system : h === s.system ? -1 : h));
            document.body.style.cursor = on ? "pointer" : "";
          }}
        />
      ))}
      {flights.map((f) => (
        <FlightArc key={f.key} f={f} a={pos.get(f.from)!} b={pos.get(f.to)!} />
      ))}
      <Labels pos={pos} layer={labels} />
      <Rig pos={pos} mode={mode} fly={fly} zoom={zoom} drawerOpen={drawerOpen} regionKey={`${gal}:${systems[0]?.system ?? 0}`} />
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

/* ───────────── Plano eclíptico, anillos y líneas verticales ───────────── */

const RINGS = [25, 50, 75, 100, 125];

function Ecliptic({ center }: { center: Vec3 }) {
  const tex = useMemo(eclipticTexture, []);
  useEffect(() => () => tex.dispose(), [tex]);
  return (
    <group position={[center[0], 0, center[2]]}>
      <mesh rotation-x={-Math.PI / 2}>
        <circleGeometry args={[150, 72]} />
        <meshBasicMaterial map={tex} transparent opacity={0.16} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      {RINGS.map((r, i) => (
        <mesh key={r} rotation-x={-Math.PI / 2}>
          <ringGeometry args={[r - 0.18, r + 0.18, 128]} />
          <meshBasicMaterial color={ACCENT} transparent opacity={0.32 - i * 0.045} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </group>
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
  return (
    <>
      <lineSegments key={`l${systems[0]?.system}`}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[lines, 3]} />
        </bufferGeometry>
        <lineBasicMaterial color={ACCENT} transparent opacity={0.17} depthWrite={false} />
      </lineSegments>
      <points key={`p${systems[0]?.system}`}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[feet, 3]} />
        </bufferGeometry>
        <pointsMaterial color={ACCENT} size={1.1} transparent opacity={0.45} depthWrite={false} />
      </points>
    </>
  );
}

function Constellations({ systems, pos }: { systems: StarSystem[]; pos: Map<number, Vec3> }) {
  const arr = useMemo(() => {
    const out: number[] = [];
    for (let i = 1; i < systems.length; i++) {
      const a = systems[i - 1]!, b = systems[i]!;
      if (a.constellation !== b.constellation) continue;
      out.push(...pos.get(a.system)!, ...pos.get(b.system)!);
    }
    return new Float32Array(out);
  }, [systems, pos]);
  return (
    <lineSegments key={`c${systems[0]?.system}`}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[arr, 3]} />
      </bufferGeometry>
      <lineBasicMaterial color="#4ea1ff" transparent opacity={0.16} depthWrite={false} />
    </lineSegments>
  );
}

/* ───────────── Estrellas ───────────── */

const STAR_GEO = new THREE.SphereGeometry(1.45, 16, 12);
const HIT_GEO = new THREE.SphereGeometry(4.2, 8, 6);

function StarNode(props: {
  s: StarSystem; p: Vec3; explored: boolean; dim: boolean; highlight: boolean; selected: boolean; owned: boolean; home: boolean; hovered: boolean;
  marks: SysMarks | undefined; quality: Quality; onSelect: (s: number) => void; onFly: (s: number) => void; onHover: (on: boolean) => void;
}) {
  const { s, p, explored, dim, selected, owned, home, hovered, marks, quality } = props;
  const alpha = dim ? 0.14 : explored ? 1 : 0.5;
  const core = useMemo(() => new THREE.Color(s.star.color).multiplyScalar(quality === "alta" && explored ? 2.4 : 1.15), [s.star.color, quality, explored]);
  const glow = useMemo(() => new THREE.Color(s.star.color), [s.star.color]);
  const scale = selected || hovered ? 1.35 : props.highlight ? 1.2 : 1;
  const click = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (e.delta > 6) return; // fue un arrastre de cámara, no un toque
    props.onSelect(s.system);
  };
  return (
    <group position={p}>
      <mesh geometry={STAR_GEO} scale={scale}>
        <meshBasicMaterial color={core} toneMapped={false} transparent opacity={alpha} />
      </mesh>
      <sprite scale={[explored ? 12 : 8, explored ? 12 : 8, 1]}>
        <spriteMaterial map={halo()} color={glow} transparent opacity={alpha * (quality === "alta" ? 0.45 : 0.7)} depthWrite={false} blending={THREE.AdditiveBlending} />
      </sprite>
      <mesh
        geometry={HIT_GEO}
        onClick={click}
        onDoubleClick={(e) => { e.stopPropagation(); props.onFly(s.system); }}
        onPointerOver={(e) => { e.stopPropagation(); props.onHover(true); }}
        onPointerOut={() => props.onHover(false)}
      >
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      {owned && (
        <Billboard>
          <mesh>
            <ringGeometry args={[3.1, 3.5, 40]} />
            <meshBasicMaterial color={home ? ACCENT : "#4fd18b"} toneMapped={false} transparent opacity={dim ? 0.3 : 0.95} />
          </mesh>
        </Billboard>
      )}
      {selected && <SelectRing />}
      {marks && !dim && <Marks m={marks} />}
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
            <ringGeometry args={[5, 5.6, 16, 1, i * (Math.PI / 2) + 0.18, Math.PI / 2 - 0.36]} />
            <meshBasicMaterial color="#ff9a3c" toneMapped={false} />
          </mesh>
        ))}
      </group>
    </Billboard>
  );
}

/** Nido (triángulo rojo), señal (anillo naranja), mundo NPC (rombo verde) y suceso (anillo ámbar que late). */
function Marks({ m }: { m: SysMarks }) {
  const pulse = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (!pulse.current) return;
    const k = (clock.elapsedTime % 2) / 2;
    pulse.current.scale.setScalar(0.6 + k * 1.4);
    (pulse.current.material as THREE.MeshBasicMaterial).opacity = 1 - k;
  });
  const items: React.JSX.Element[] = [];
  let x = 4.2;
  const step = () => (x += 2.6) - 2.6;
  if (m.nest) items.push(
    <mesh key="n" position={[step(), -2.4, 0]} rotation-z={Math.PI}>
      <circleGeometry args={[1, 3]} />
      <meshBasicMaterial color="#ff5a5a" toneMapped={false} />
    </mesh>,
  );
  if (m.signal) items.push(
    <mesh key="s" position={[step(), -2.4, 0]}>
      <ringGeometry args={[0.55, 0.95, 16]} />
      <meshBasicMaterial color="#ff9b6b" toneMapped={false} />
    </mesh>,
  );
  if (m.world) items.push(
    <mesh key="w" position={[step(), -2.4, 0]}>
      <circleGeometry args={[1, 4]} />
      <meshBasicMaterial color="#4fd18b" toneMapped={false} />
    </mesh>,
  );
  if (m.event) {
    const px = step();
    items.push(
      <group key="e" position={[px, -2.4, 0]}>
        <mesh>
          <circleGeometry args={[0.5, 16]} />
          <meshBasicMaterial color="#ffc457" toneMapped={false} />
        </mesh>
        <mesh ref={pulse}>
          <ringGeometry args={[0.8, 1, 24]} />
          <meshBasicMaterial color="#ffc457" transparent toneMapped={false} />
        </mesh>
      </group>,
    );
  }
  return <Billboard>{items}</Billboard>;
}

/* ───────────── Etiquetas (DOM encima del lienzo) ───────────── */

const LV = new THREE.Vector3();

/** Coloca cada etiqueta de la capa HTML sobre su estrella, sin re-renderizar React. */
function Labels({ pos, layer }: { pos: Map<number, Vec3>; layer: React.RefObject<HTMLDivElement | null> }) {
  useFrame(({ camera, size }) => {
    const root = layer.current;
    if (!root) return;
    for (const el of Array.from(root.children) as HTMLElement[]) {
      const p = pos.get(Number(el.dataset.sys));
      if (!p) {
        el.style.visibility = "hidden";
        continue;
      }
      LV.set(p[0], p[1] + 4.6, p[2]).project(camera);
      if (LV.z > 1 || LV.z < -1) {
        el.style.visibility = "hidden";
        continue;
      }
      const x = ((LV.x + 1) / 2) * size.width;
      const y = ((1 - LV.y) / 2) * size.height;
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
      el.style.visibility = "visible";
    }
  });
  return null;
}

/* ───────────── Arcos de vuelo ───────────── */

function FlightArc({ f, a, b }: { f: Flight; a: Vec3; b: Vec3 }) {
  const line = useRef<{ material: { dashOffset: number } } | null>(null);
  const color = FLIGHT_COLORS[f.kind];
  const { mid, dot } = useMemo(() => {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
    const M = A.clone().lerp(B, 0.5);
    M.y += 6 + A.distanceTo(B) * 0.28;
    const curve = new THREE.QuadraticBezierCurve3(A, M, B);
    return { mid: M.toArray() as Vec3, dot: curve.getPoint(f.progress).toArray() as Vec3 };
  }, [a, b, f.progress]);
  useFrame((_, dt) => {
    if (line.current) line.current.material.dashOffset -= dt * (f.kind === "incursion" ? 6 : 3.5);
  });
  return (
    <>
      <QuadraticBezierLine
        ref={line as never}
        start={a}
        end={b}
        mid={mid}
        color={color}
        lineWidth={f.kind === "incursion" ? 2 : 1.4}
        dashed
        dashSize={2.2}
        gapSize={1.6}
        transparent
        opacity={0.85}
        toneMapped={false}
      />
      <mesh position={dot}>
        <sphereGeometry args={[0.9, 10, 8]} />
        <meshBasicMaterial color={new THREE.Color(color).multiplyScalar(2)} toneMapped={false} />
      </mesh>
    </>
  );
}

/* ───────────── Cámara: orbitar, desplazar, zoom, volar, teclado ───────────── */

function Rig({ pos, mode, fly, zoom, drawerOpen, regionKey }: { pos: Map<number, Vec3>; mode: CameraMode; fly: SceneProps["fly"]; zoom: SceneProps["zoom"]; drawerOpen: boolean; regionKey: string }) {
  const ref = useRef<CameraControlsImpl>(null);
  const keys = useRef(new Set<string>());
  const gl = useThree((s) => s.gl);
  const aspect = useThree((s) => s.size.width / Math.max(1, s.size.height));
  // En pantallas verticales (móvil) la vista general se aleja para que quepa la región.
  const ov = (): Vec3 => (aspect < 1 ? [OVERVIEW[0], OVERVIEW[1] * 1.7, OVERVIEW[2] * 1.7] : OVERVIEW);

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
      void c.setLookAt(...ov(), 0, 0, 0, true);
      return;
    }
    const p = pos.get(fly.system);
    if (!p) return;
    const camPos = c.getPosition(new THREE.Vector3(), true);
    const target = c.getTarget(new THREE.Vector3(), true);
    const dir = camPos.sub(target);
    if (dir.lengthSq() < 1e-6) dir.set(0, 1, 1);
    dir.normalize().multiplyScalar(Math.min(70, Math.max(35, c.distance)));
    void c.setLookAt(p[0] + dir.x, p[1] + dir.y, p[2] + dir.z, p[0], p[1], p[2], true);
  }, [fly?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  // Con el panel abierto, desplaza el encuadre para que el sistema no quede debajo:
  // en horizontal el panel está a la derecha; en vertical (móvil) es un cajón abajo.
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const d = Math.min(c.distance, 120);
    if (!drawerOpen) void c.setFocalOffset(0, 0, 0, true);
    else if (aspect < 1) void c.setFocalOffset(0, d * 0.09, 0, true);
    else void c.setFocalOffset(d * 0.22, 0, 0, true);
  }, [drawerOpen, aspect, fly?.n]); // eslint-disable-line react-hooks/exhaustive-deps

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

  return <CameraControls ref={ref} makeDefault minDistance={12} maxDistance={650} smoothTime={0.28} draggingSmoothTime={0.08} dollyToCursor />;
}
