/**
 * U2 · Galaxia 3D: datos que la escena dibuja, sacados del motor.
 * Aquí no hay React ni three: solo cálculos puros (se prueban con vitest).
 * La escena no decide nada del juego: qué ves, de quién es cada cosa y
 * dónde va cada flota sale de aquí, y esto sale del motor.
 */
import { raidHulls, raidSide, sideOf, type MapRef, type Side } from "./objects";
import { countShips } from "./fleet-view";
import { UNKNOWN_FLEET, eventHulls, missionHulls, type ModelId } from "./ships";
import {
  GALAXIES, OBJECTIVES, RAID_SIZE_NAMES, SYSTEMS_PER_GALAXY, WORLD_EVENTS, distance, generateSystem, getPlanet, homePlanet, nestSignal, nestVisible,
  eventReachable, eventShipsKnown, raidIntel, raidSize, regionOf, targetCoords, visibleRaids, worldById,
  type GameState, type Mission, type Raid, type WorldEvent, type StarSystem,
} from "@nova/engine";

export type Vec3 = [number, number, number];

/** Marcas del universo vivo sobre cada sistema. */
export interface SysMarks { nest?: boolean; signal?: boolean; world?: boolean; event?: boolean }

/** Un vuelo que se dibuja como arco entre dos sistemas de la región. */
export interface Flight {
  key: string;
  from: number;
  to: number;
  /** 0..1: cuánto lleva recorrido. */
  progress: number;
  kind: "propia" | "jugador" | "incursion" | "aliada" | "enemiga" | "neutral";
  /** De quién es: da el color. */
  side: Side;
  /** Naves que van, si se sabe. */
  ships?: number;
  /** Naves 3D con las que se dibuja. */
  hulls?: ModelId[];
  /** Qué es, para abrir su ficha al tocarlo. */
  ref: MapRef;
  /**
   * Llega desde fuera de lo que se dibuja (origen desconocido o en otra
   * región): `from` vale -1 y el arco entra desde este ángulo (radianes).
   */
  entry?: number;
}

/** Ángulo de entrada fijo para una incursión sin origen visible: no delata de dónde viene. */
export const entryAngle = (id: number) => ((id * 2654435761) % 360) * (Math.PI / 180);

export type FilterId = "sin_explorar" | "asteroides" | "piratas" | "colonias";
export const FILTERS: { id: FilterId; label: string; hint: string }[] = [
  { id: "sin_explorar", label: "Sin explorar", hint: "Sistemas a los que aún no mandaste una sonda" },
  { id: "asteroides", label: "Asteroides", hint: "Sistemas con cinturón y asteroides grandes" },
  { id: "piratas", label: "Piratas", hint: "Nidos que conoces y señales piratas" },
  { id: "colonias", label: "Mis colonias", hint: "Tu planeta natal, colonias y puestos avanzados" },
];

export type CameraMode = "libre" | "cenital";
export type Quality = "alta" | "ligera";

/** Centro de la región en el plano: la escena coloca este punto en el origen. */
export function regionCenter(systems: StarSystem[]): Vec3 {
  const c: Vec3 = [0, 0, 0];
  if (systems.length === 0) return c;
  for (const s of systems) for (let i = 0; i < 3; i++) c[i] = c[i]! + s.xyz[i]! / systems.length;
  return c;
}

/** Posición de un sistema en la escena (la región centrada en el origen). */
export function scenePos(s: StarSystem, center: Vec3): Vec3 {
  return [s.xyz[0] - center[0], s.xyz[1] - center[1], s.xyz[2] - center[2]];
}

/** Sistemas de la región donde tienes un planeta (natal, colonia o puesto). */
export function ownedSystems(game: GameState, galaxy: number): Set<number> {
  return new Set(game.planets.filter((p) => p.coords.galaxy === galaxy).map((p) => p.coords.system));
}

/** Nidos, señales, mundos NPC y sucesos de la región. */
export function regionMarks(game: GameState, systems: StarSystem[]): Map<number, SysMarks> {
  const gal = systems[0]?.galaxy ?? 0;
  const inRegion = new Set(systems.map((s) => s.system));
  const marks = new Map<number, SysMarks>();
  const at = (sys: number) => {
    let m = marks.get(sys);
    if (!m) marks.set(sys, (m = {}));
    return m;
  };
  for (const n of game.nests) {
    if (n.coords.galaxy !== gal || !inRegion.has(n.coords.system) || n.destroyedAt !== null || n.gone) continue;
    if (nestVisible(game, n)) at(n.coords.system).nest = true;
    else if (nestSignal(game, n)) at(n.coords.system).signal = true;
  }
  for (const w of game.world?.worlds ?? []) if (w.coords.galaxy === gal && inRegion.has(w.coords.system)) at(w.coords.system).world = true;
  for (const e of game.world?.events ?? []) {
    if (e.done || e.coords.galaxy !== gal || !inRegion.has(e.coords.system) || e.kind === "senales" || !eventReachable(game, e)) continue;
    at(e.coords.system).event = true;
  }
  return marks;
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/* Cómo se dibuja un vuelo: su bando (color), cuántas naves y con qué modelo. */
type FlightLook = Pick<Flight, "side" | "ships" | "hulls">;
export const missionLook = (game: GameState, m: Mission): FlightLook => ({ side: sideOf(game, m.owner), ships: countShips(m.ships), hulls: sideOf(game, m.owner) === "propio" ? missionHulls(m.kind, m.ships) : UNKNOWN_FLEET });
export const raidLook = (r: Raid): FlightLook => {
  const side = raidSide(r);
  const known = (r.intelLevel ?? 0) >= 4;
  return { side, ships: known ? countShips(r.ships) : undefined, hulls: raidHulls(r) };
};
export const eventLook = (game: GameState, e: WorldEvent): FlightLook => {
  const side = WORLD_EVENTS[e.kind].side;
  return { side: side === "enemiga" ? "pirata" : side === "amiga" ? "aliado" : "neutral", ships: countShips(eventShipsKnown(e, game)), hulls: eventHulls(e.kind, eventShipsKnown(e, game)) };
};

/**
 * Vuelos visibles dentro de la región: tus misiones, las incursiones que tus
 * Sensores ya detectaron y el tráfico de los sucesos. Si un extremo cae fuera
 * de la región, ese vuelo no se dibuja (o el mismo sistema: no hay arco).
 */
export function regionFlights(game: GameState, systems: StarSystem[]): Flight[] {
  const gal = systems[0]?.galaxy ?? 0;
  const inRegion = new Set(systems.map((s) => s.system));
  const out: Flight[] = [];
  const push = (f: Flight, galA: number, galB: number) => {
    if (galA !== gal || galB !== gal || f.from === f.to) return;
    if (!inRegion.has(f.from) || !inRegion.has(f.to)) return;
    out.push(f);
  };
  const now = game.now;

  for (const m of game.missions) {
    if (m.phase === "orbita") continue;
    const home = game.planets.find((p) => p.id === m.planetId);
    if (!home) continue;
    let dest;
    try {
      dest = targetCoords(game, m.target);
    } catch {
      continue;
    }
    const leg = Math.max(1, m.arriveAt - m.departAt);
    const kind = !m.owner || m.owner === game.player.id ? "propia" : "jugador";
    const ref: MapRef = { type: "mision", id: m.id };
    const look = missionLook(game, m);
    if (m.phase === "ida") {
      push({ key: `m${m.id}`, from: home.coords.system, to: dest.system, progress: clamp01((now - m.departAt) / leg), kind, ref, ...look }, home.coords.galaxy, dest.galaxy);
    } else {
      const start = m.returnAt - leg;
      push({ key: `m${m.id}`, from: dest.system, to: home.coords.system, progress: clamp01((now - start) / leg), kind, ref, ...look }, dest.galaxy, home.coords.galaxy);
    }
  }

  // Incursiones detectadas: siempre se ven llegar a su objetivo. El origen solo
  // se dibuja si tus Sensores ya saben quién ataca (nivel 6) y está a la vista;
  // si no, el arco entra desde fuera del mapa sin delatar de dónde viene.
  for (const r of visibleRaids(game)) {
    let dst;
    try {
      dst = getPlanet(game, r.planetId).coords;
    } catch {
      continue;
    }
    if (dst.galaxy !== gal || !inRegion.has(dst.system)) continue;
    const progress = clamp01((now - r.launchAt) / Math.max(1, r.arriveAt - r.launchAt));
    const base = { key: `r${r.id}`, to: dst.system, progress, kind: "incursion" as const, ref: { type: "incursion", id: r.id } as MapRef, ...raidLook(r) };
    const known = raidIntel(r).source !== undefined;
    const src = known ? (r.worldId ? worldById(game, r.worldId)?.coords : game.nests.find((n) => n.id === r.nestId)?.coords) : undefined;
    if (src && src.galaxy === gal && inRegion.has(src.system) && src.system !== dst.system) out.push({ ...base, from: src.system });
    else out.push({ ...base, from: -1, entry: entryAngle(r.id) });
  }

  for (const e of game.world?.events ?? []) {
    if (e.done || !e.from || e.departAt == null || e.arriveAt == null || e.departAt > now || !eventReachable(game, e)) continue;
    const side = WORLD_EVENTS[e.kind].side;
    const kind = side === "enemiga" ? "enemiga" : side === "amiga" ? "aliada" : "neutral";
    push({ key: `e${e.id}`, from: e.from.system, to: e.coords.system, progress: clamp01((now - e.departAt) / Math.max(1, e.arriveAt - e.departAt)), kind, ref: { type: "suceso", id: e.id }, ...eventLook(game, e) }, e.from.galaxy, e.coords.galaxy);
  }
  return out;
}

/* ───────────── Ficha de una incursión según tus Sensores ───────────── */

/** Lo que el mapa dice de una incursión detectada: más nivel de Sensores, más detalle. */
export interface RaidReadout {
  level: number;
  /** Cuándo llega (se sabe siempre). */
  arriveAt: number;
  /** Parte del viaje recorrida, 0–100 (Sensores 2+). */
  percent?: number;
  /** Distancia que le queda: aproximada con Sensores 2–3, exacta con 4+. */
  distanceLeft?: number;
  distanceExact?: boolean;
  /** Tamaño aproximado (2–3) o número exacto de naves (4+). */
  size?: string;
  ships?: number;
  /** Quién ataca, desde dónde y qué busca (6+). */
  source?: string;
  origin?: string;
  objective?: string;
  /** Lo que verías con un nivel más. */
  next: string | null;
}

const raidOrigin = (game: GameState, r: Raid) =>
  r.worldId ? worldById(game, r.worldId)?.coords : game.nests.find((n) => n.id === r.nestId)?.coords;

/** Lo que sabes de una incursión ya detectada, tal como lo enseña el mapa. Puro. */
export function raidReadout(game: GameState, r: Raid): RaidReadout {
  const level = r.intelLevel ?? 0;
  const out: RaidReadout = { level, arriveAt: r.arriveAt, next: null };
  const progress = clamp01((game.now - r.launchAt) / Math.max(1, r.arriveAt - r.launchAt));
  let target;
  try {
    target = getPlanet(game, r.planetId).coords;
  } catch {
    target = undefined;
  }
  const from = raidOrigin(game, r);
  const total = from && target ? distance(from, target) : undefined;
  if (level >= 2) {
    out.percent = Math.round(progress * 100);
    if (total !== undefined) {
      const left = total * (1 - progress);
      out.distanceExact = level >= 4;
      out.distanceLeft = level >= 4 ? Math.round(left) : Math.max(500, Math.round(left / 500) * 500);
    }
  }
  if (level >= 2 && level < 4) out.size = RAID_SIZE_NAMES[raidSize(r.ships)];
  if (level >= 4) out.ships = Object.values(r.ships).reduce((a, n) => a + (n > 0 ? n : 0), 0);
  if (level >= 6) {
    out.source = r.source;
    if (from) out.origin = `[${from.galaxy}:${from.system}:${from.position}]`;
    if (r.objective) out.objective = OBJECTIVES[r.objective]?.name;
  }
  out.next =
    level < 2 ? "Con Sensores 2 verías su tamaño, cuánto le queda y la distancia aproximada."
    : level < 4 ? "Con Sensores 4 verías cuántas naves trae, de qué clases y la distancia exacta."
    : level < 6 ? "Con Sensores 6 sabrías quién ataca, desde dónde y qué busca."
    : null;
  return out;
}

/** ¿Cumple el sistema los filtros activos? Sin filtros, todos cumplen. */
export function matchesFilters(s: StarSystem, filters: ReadonlySet<FilterId>, owned: ReadonlySet<number>, marks: ReadonlyMap<number, SysMarks>, explored = true): boolean {
  if (filters.size === 0) return true;
  for (const f of filters) {
    if (f === "sin_explorar" && !explored) return true;
    if (f === "asteroides" && s.bodies.some((b) => b.kind === "asteroide")) return true;
    if (f === "piratas") {
      const m = marks.get(s.system);
      if (m?.nest || m?.signal) return true;
    }
    if (f === "colonias" && owned.has(s.system)) return true;
  }
  return false;
}

/* ───────────── Buscador ───────────── */

export interface SearchHit { galaxy: number; system: number; name: string; label: string }

const fold = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/**
 * Busca por coordenadas ("4:274", "[4:274:8]", "274" en la galaxia actual)
 * o por nombre de sistema dentro de la galaxia actual. Como mucho 8 resultados.
 */
export function searchSystems(game: GameState, galaxy: number, query: string): SearchHit[] {
  const q = query.trim().replace(/^\[|\]$/g, "");
  if (!q) return [];
  const home = homePlanet(game).coords;
  const hit = (g: number, s: number): SearchHit => {
    const sys = generateSystem(game.seed, g, s, home);
    return { galaxy: g, system: s, name: sys.name, label: `${sys.name} [${g}:${s}]` };
  };
  const nums = q.split(/[:\s.,/]+/).filter(Boolean);
  if (nums.length > 0 && nums.every((n) => /^\d+$/.test(n))) {
    const [a, b] = nums.map(Number) as [number, number | undefined];
    const g = b === undefined ? galaxy : a;
    const s = b === undefined ? a : b;
    if (g >= 1 && g <= GALAXIES && s >= 1 && s <= SYSTEMS_PER_GALAXY) return [hit(g, s)];
    return [];
  }
  const f = fold(q);
  const starts: SearchHit[] = [];
  const contains: SearchHit[] = [];
  for (let s = 1; s <= SYSTEMS_PER_GALAXY; s++) {
    const sys = generateSystem(game.seed, galaxy, s, home);
    const n = fold(sys.name);
    if (n.startsWith(f)) starts.push(hit(galaxy, s));
    else if (n.includes(f)) contains.push(hit(galaxy, s));
    if (starts.length >= 8) break;
  }
  return [...starts, ...contains].slice(0, 8);
}

/** Región de un sistema (para saltar a ella desde el buscador). */
export const regionOfSystem = regionOf;

/* ───────────── Calidad ───────────── */

const QUALITY_KEY = "nova-command/galaxia-calidad";

/** Calidad automática: ligera en móviles y equipos modestos; o la que eligió el jugador. */
export function initialQuality(env: { stored: string | null; coarse: boolean; width: number; cores: number }): Quality {
  if (env.stored === "alta" || env.stored === "ligera") return env.stored;
  if (env.coarse || env.width < 860 || env.cores <= 4) return "ligera";
  return "alta";
}

export function readQuality(): Quality {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(QUALITY_KEY);
  } catch {
    /* sin almacenamiento */
  }
  return initialQuality({
    stored,
    coarse: typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches,
    width: typeof innerWidth === "number" ? innerWidth : 1280,
    cores: typeof navigator !== "undefined" ? navigator.hardwareConcurrency ?? 8 : 8,
  });
}

export function saveQuality(q: Quality): void {
  try {
    localStorage.setItem(QUALITY_KEY, q);
  } catch {
    /* sin almacenamiento */
  }
}

/** ¿Puede este navegador dibujar en 3D? Si no, la galaxia usa el mapa 2D de siempre. */
export function hasWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") ?? c.getContext("webgl"));
  } catch {
    return false;
  }
}
