/**
 * Vista general de sistemas (estilo EVE): una fila por sistema con lo que ya
 * sabes de él. Puro: sin React ni three, sale del motor y se prueba con vitest.
 *
 * Lo que solo se conoce tras explorar (planetas, lunas, habitabilidad,
 * bonificaciones, terreno) vale null en un sistema sin explorar. Los cúmulos de
 * asteroides, las señales y los mundos NPC se ven sin explorar, igual que en el
 * panel del sistema.
 */
import {
  distance, habitability, isExplored, nestVisible, npcWorldAt, ownerOf, seenNest, seenWorld, systemClusters,
  type Coords, type GameState, type PowerSeen, type StarSystem,
} from "@nova/engine";
import { regionMarks } from "./model";

export type ExploreState = "explorado" | "sonda" | "sin_explorar";
export type BonusRes = "ferrita" | "silicio" | "helio3";

export interface OverviewRow {
  galaxy: number;
  system: number;
  name: string;
  starName: string;
  starColor: string;
  state: ExploreState;
  dist: number;
  /** Lo tuyo en el sistema: natal, colonias o puestos. */
  own: "natal" | "colonia" | "puesto" | null;
  planets: number | null;
  moons: number | null;
  /** Planetas sin dueño ni mundo NPC. */
  free: number | null;
  /** Mejor habitabilidad de un planeta libre (null si no hay o sin explorar). */
  bestHab: number | null;
  /** Mayor bonificación (en %) de cada recurso entre los cuerpos libres. */
  bonus: Partial<Record<BonusRes, number>> | null;
  terrainId: string | null;
  clusters: number;
  clustersScanned: number;
  nest: boolean;
  signal: boolean;
  world: boolean;
  event: boolean;
  /** Poder del nido y del mundo NPC más fuertes del sistema (como los ves). */
  nestPower: PowerSeen | null;
  worldPower: PowerSeen | null;
}

const strongest = (xs: PowerSeen[]) => xs.reduce<PowerSeen | null>((a, x) => (!a || x.value > a.value ? x : a), null);

const BONUS: BonusRes[] = ["ferrita", "silicio", "helio3"];

function probing(game: GameState, s: StarSystem): boolean {
  return game.missions.some((m) => m.kind === "exploracion" && m.phase === "ida" && m.target.type === "sistema" && m.target.coords.galaxy === s.galaxy && m.target.coords.system === s.system);
}

/** Filas de la vista general para esos sistemas, con la distancia desde `from`. */
export function overviewRows(game: GameState, systems: StarSystem[], from: Coords): OverviewRow[] {
  const marks = regionMarks(game, systems);
  return systems.map((s) => {
    const c = { galaxy: s.galaxy, system: s.system };
    const explored = isExplored(game, c);
    const mine = game.planets.filter((p) => p.coords.galaxy === s.galaxy && p.coords.system === s.system);
    const own = mine.some((p) => p.id === game.homeId) ? "natal" : mine.some((p) => p.kind === "planeta") ? "colonia" : mine.length > 0 ? "puesto" : null;
    const clusters = systemClusters(game, c).filter((x) => !x.empty);
    const m = marks.get(s.system);
    let planets: number | null = null;
    let moons: number | null = null;
    let free: number | null = null;
    let bestHab: number | null = null;
    let bonus: OverviewRow["bonus"] = null;
    if (explored) {
      planets = 0;
      moons = 0;
      free = 0;
      bonus = {};
      for (const b of s.bodies) {
        if (b.kind === "planeta") planets++;
        if (b.kind === "luna") moons++;
        const coords = { ...c, position: b.position };
        const taken = !!ownerOf(game, coords, b.id) || !!npcWorldAt(game, c, b.position);
        if (taken) continue;
        if (b.kind === "planeta") {
          free++;
          const h = habitability(game, coords, b);
          if (bestHab === null || h > bestHab) bestHab = h;
        }
        for (const r of BONUS) {
          const pct = Math.round((b.bonus[r] ?? 0) * 100);
          if (pct > (bonus[r] ?? 0)) bonus[r] = pct;
        }
      }
    }
    return {
      galaxy: s.galaxy, system: s.system, name: s.name, starName: s.star.name, starColor: s.star.color,
      state: explored ? "explorado" : probing(game, s) ? "sonda" : "sin_explorar",
      dist: distance(from, { ...c, position: 1 }),
      own, planets, moons, free, bestHab, bonus,
      terrainId: explored ? s.terrainId : null,
      clusters: clusters.length,
      clustersScanned: clusters.filter((x) => x.scanned).length,
      nest: !!m?.nest, signal: !!m?.signal, world: !!m?.world, event: !!m?.event,
      nestPower: m?.nest ? strongest(game.nests.filter((n) => n.coords.galaxy === s.galaxy && n.coords.system === s.system && !n.gone && n.destroyedAt === null && nestVisible(game, n)).map((n) => seenNest(game, n))) : null,
      worldPower: m?.world ? strongest((game.world?.worlds ?? []).filter((w) => w.coords.galaxy === s.galaxy && w.coords.system === s.system).map((w) => seenWorld(game, w))) : null,
    };
  });
}

/* ───────────── Pestañas y orden ───────────── */

export type OverviewTab = "todos" | "sin_explorar" | "explorados" | "colonizables" | "asteroides" | "amenazas" | "mios";
export const OVERVIEW_TABS: { id: OverviewTab; label: string; hint: string }[] = [
  { id: "todos", label: "Todos", hint: "Todos los sistemas" },
  { id: "sin_explorar", label: "Sin explorar", hint: "Sistemas a los que aún no mandaste una sonda" },
  { id: "explorados", label: "Explorados", hint: "Sistemas que ya exploraste" },
  { id: "colonizables", label: "Colonizables", hint: "Explorados y con algún planeta libre" },
  { id: "asteroides", label: "Asteroides", hint: "Con cúmulos de asteroides para minar" },
  { id: "amenazas", label: "Piratas y sucesos", hint: "Nidos, señales piratas, mundos NPC y sucesos" },
  { id: "mios", label: "Míos", hint: "Tu planeta natal, colonias y puestos" },
];

export function inTab(r: OverviewRow, tab: OverviewTab): boolean {
  switch (tab) {
    case "todos": return true;
    case "sin_explorar": return r.state !== "explorado";
    case "explorados": return r.state === "explorado";
    case "colonizables": return (r.free ?? 0) > 0;
    case "asteroides": return r.clusters > 0;
    case "amenazas": return r.nest || r.signal || r.world || r.event;
    case "mios": return r.own !== null;
  }
}

export type OverviewSort = "dist" | "name" | "system" | "state" | "hab" | "planets" | "clusters";
const STATE_ORDER: Record<ExploreState, number> = { sin_explorar: 0, sonda: 1, explorado: 2 };

/** Ordena (copia). Los valores desconocidos (null) van siempre al final. */
export function sortRows(rows: OverviewRow[], by: OverviewSort, dir: 1 | -1): OverviewRow[] {
  const val = (r: OverviewRow): number | string | null => {
    switch (by) {
      case "dist": return r.dist;
      case "name": return r.name;
      case "system": return r.system;
      case "state": return STATE_ORDER[r.state];
      case "hab": return r.bestHab;
      case "planets": return r.planets;
      case "clusters": return r.clusters;
    }
  };
  return [...rows].sort((a, b) => {
    const va = val(a);
    const vb = val(b);
    if (va === null && vb === null) return a.dist - b.dist;
    if (va === null) return 1;
    if (vb === null) return -1;
    const d = typeof va === "string" ? va.localeCompare(vb as string, "es") : va - (vb as number);
    return d !== 0 ? d * dir : a.dist - b.dist || a.system - b.system;
  });
}

/* ───────────── Preferencias ───────────── */

const OPEN_KEY = "nova-command/galaxia-lista";

export function readListOpen(): boolean {
  try {
    const v = localStorage.getItem(OPEN_KEY);
    return v === null ? true : v === "1";
  } catch {
    return true;
  }
}

export function saveListOpen(open: boolean) {
  try {
    localStorage.setItem(OPEN_KEY, open ? "1" : "0");
  } catch {
    /* sin almacenamiento: no pasa nada */
  }
}
