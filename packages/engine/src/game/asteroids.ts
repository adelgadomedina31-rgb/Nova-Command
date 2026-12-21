/**
 * Cúmulos de asteroides en la partida: estado de cada hueco (generación, mena
 * sacada, cuándo se vació, qué escaneaste) y la extracción por prioridades.
 *
 * Una flota minera en un cúmulo extrae los asteroides en el orden que le
 * marques (lo más valioso primero si no dices nada): agota uno y pasa al
 * siguiente. La mena dura tarda más (titanita, neodimio), salvo para los
 * mineros de profundidad.
 */
import {
  ASTEROIDS, ORE_INFO, clusterSlots, generateCluster, isRawGood, oreValue, regionVein, type ClusterSpec, type OreId,
} from "../data/asteroids";
import { isNatalHome, oldSecurity, region, regionOf, type Security } from "../data/universe";
import { SHIP_CLASSES } from "../data/ships";
import type { Goods } from "../data/goods";
import { systemAt } from "./colonies";
import { homePlanet, type Coords, type DamagedShip, type GameState, type Mission } from "./state";

const HOUR = 3_600_000;

/** Estado guardado de un hueco de cúmulo ("galaxia:sistema:hueco"). */
export interface ClusterRecord {
  gen: number;
  /** Mena sacada de cada asteroide (índice). */
  taken: number[];
  /** Se quedó vacío en este instante: llega otro cúmulo tras `ASTEROIDS.respawnH`. */
  emptyAt?: number;
  /** Generación que tienes escaneada (si coincide con `gen`, conoces sus asteroides). */
  scannedGen?: number;
  scannedAt?: number;
}

export const clusterKey = (c: { galaxy: number; system: number }, slot: number) => `${c.galaxy}:${c.system}:${slot}`;
export const respawnMs = (state: GameState) => (ASTEROIDS.respawnH * HOUR) / state.speed;
export const scanMs = (state: GameState) => (ASTEROIDS.scanMin * 60_000) / state.speed;

const securityOf = (state: GameState, c: { galaxy: number; system: number }): Security => {
  const home = homePlanet(state).coords;
  // Las partidas de antes conservan los cúmulos que ya habían escaneado o empezado a minar.
  if (!isNatalHome(state.seed, home)) return oldSecurity(state.seed, c.galaxy, regionOf(c.system), home);
  return region(state.seed, c.galaxy, regionOf(c.system), home).security;
};

/** Estado de un hueco en el instante `t` (sin tocar la partida). */
export function clusterRecordAt(state: GameState, key: string, t: number): ClusterRecord {
  const rec = state.asteroids?.[key];
  if (!rec) return { gen: 0, taken: [] };
  if (rec.emptyAt != null && t >= rec.emptyAt + respawnMs(state)) {
    const passed = Math.floor((t - rec.emptyAt) / respawnMs(state));
    return { gen: rec.gen + Math.max(1, passed), taken: [] };
  }
  return rec;
}

/** Igual, pero guarda en la partida el cúmulo nuevo si ya llegó (para extraer de él). */
export function touchCluster(state: GameState, key: string, t: number): ClusterRecord {
  const now = clusterRecordAt(state, key, t);
  const map = (state.asteroids ??= {});
  if (map[key] !== now) {
    const old = map[key];
    map[key] = { ...now, taken: [...now.taken], ...(old && old.scannedGen === now.gen ? { scannedGen: old.scannedGen, scannedAt: old.scannedAt } : {}) };
  }
  return map[key]!;
}

export interface AsteroidView {
  index: number;
  label: string;
  ore: OreId;
  amount: number;
  left: number;
}

export interface ClusterView extends Omit<ClusterSpec, "asteroids"> {
  key: string;
  coords: Coords;
  vein: OreId;
  security: Security;
  /** Conoces lo que lleva (lo escaneaste en esta generación). */
  scanned: boolean;
  scannedAt?: number;
  /** Vacío: espera un cúmulo nuevo. */
  empty: boolean;
  respawnAt?: number;
  asteroids: AsteroidView[];
  /** Mena que queda en total. */
  left: number;
}

/** El cúmulo del hueco `slot` de un sistema, tal como está en `t`. */
export function clusterAt(state: GameState, c: { galaxy: number; system: number }, slot: number, t = state.now): ClusterView {
  const key = clusterKey(c, slot);
  const rec = clusterRecordAt(state, key, t);
  const sys = systemAt(state, c);
  const vein = regionVein(state.seed, c.galaxy, regionOf(c.system));
  const security = securityOf(state, c);
  const belts = [...new Set(sys.bodies.filter((b) => b.kind === "asteroide").map((b) => b.position))];
  const spec = generateCluster(state.seed, c.galaxy, c.system, slot, rec.gen, vein, security, belts);
  const asteroids = spec.asteroids.map((a, i) => ({ index: i, label: a.label, ore: a.ore, amount: a.amount, left: Math.max(0, a.amount - (rec.taken[i] ?? 0)) }));
  const left = asteroids.reduce((a, x) => a + x.left, 0);
  const empty = rec.emptyAt != null && left <= 0;
  return {
    ...spec, key, coords: { galaxy: c.galaxy, system: c.system, position: spec.position }, vein, security,
    scanned: rec.scannedGen === rec.gen, scannedAt: rec.scannedAt, empty, respawnAt: empty ? rec.emptyAt! + respawnMs(state) : undefined, asteroids, left,
  };
}

/** Los cúmulos de un sistema. */
export function systemClusters(state: GameState, c: { galaxy: number; system: number }, t = state.now): ClusterView[] {
  const n = clusterSlots(state.seed, c.galaxy, c.system);
  return Array.from({ length: n }, (_, slot) => clusterAt(state, c, slot, t));
}

/** Apunta que escaneaste el cúmulo (ves sus asteroides y su mena). */
export function markScanned(state: GameState, key: string, t: number) {
  const rec = touchCluster(state, key, t);
  rec.scannedGen = rec.gen;
  rec.scannedAt = t;
}

/** Orden por defecto: lo más valioso que quede primero (valor por hora, contando lo dura que es la mena). */
export function defaultOrder(v: Pick<ClusterView, "asteroids">): number[] {
  return v.asteroids
    .filter((a) => a.left > 0)
    .sort((a, b) => oreValue(b.ore) * ORE_INFO[b.ore].hardness - oreValue(a.ore) * ORE_INFO[a.ore].hardness || b.left - a.left)
    .map((a) => a.index);
}

/** Parte de la extracción que hacen los mineros de profundidad (ignoran la dureza de la mena). */
export function deepShare(ships: Record<string, number>, damaged: DamagedShip[] = []): number {
  let all = 0;
  let deep = 0;
  const one = (id: string, n: number) => {
    const k = SHIP_CLASSES[id]?.mining;
    if (!k) return;
    all += n * k.rate;
    if ((k.rare ?? 0) > 0) deep += n * k.rate;
  };
  for (const [id, n] of Object.entries(ships)) one(id, n);
  for (const d of damaged) one(d.id, 1);
  return all > 0 ? deep / all : 0;
}

/** Ritmo de extracción de una mena: la dura va más lenta, salvo para los mineros de profundidad. */
export const oreRate = (perHour: number, ore: OreId, deep: number) => perHour * (deep + (1 - deep) * ORE_INFO[ore].hardness);

export interface ClusterRun {
  /** Mena sacada de cada asteroide (índice → cantidad). */
  take: Record<number, number>;
  total: number;
  /** Cuándo se llena la bodega o se acaba lo que hay en la lista. */
  endAt: number;
  /** Se acabó la lista antes de llenar la bodega. */
  exhausted: boolean;
}

/** Simula la extracción de `from` a `to` por el orden de prioridad (sin tocar nada). */
export function runCluster(state: GameState, m: Mission, from: number, to: number): ClusterRun {
  const x = m.mining!;
  const cl = x.cluster!;
  const target = m.target as { type: "cumulo"; coords: Coords; slot: number };
  const view = clusterAt(state, target.coords, target.slot, from);
  const take: Record<number, number> = {};
  let t = Math.max(from, x.since);
  let room = Math.max(0, x.hold - x.banked);
  let total = 0;
  let endAt = t;
  let exhausted = true;
  for (const i of cl.order) {
    if (room <= 0) { exhausted = false; break; }
    const a = view.asteroids[i];
    if (!a || a.left <= 0) continue;
    const rate = oreRate(x.perHour, a.ore, cl.deep);
    if (rate <= 0) continue;
    const want = Math.min(a.left, room);
    const dur = (want / rate) * HOUR;
    if (t + dur > to) {
      const got = Math.max(0, Math.floor((rate * (to - t)) / HOUR));
      take[i] = got;
      total += got;
      endAt = t + dur; // para saber si queda trabajo
      exhausted = false;
      t = to;
      room -= got;
      break;
    }
    take[i] = Math.floor(want);
    total += Math.floor(want);
    room -= want;
    t += dur;
    endAt = t;
  }
  if (room <= 0) exhausted = false;
  return { take, total, endAt: Math.round(endAt), exhausted };
}

/** Cuándo termina la extracción con el orden actual (bodega llena o lista agotada). */
export function clusterEnd(state: GameState, m: Mission, from: number): { at: number; exhausted: boolean } {
  const r = runCluster(state, m, from, Infinity);
  return { at: r.endAt, exhausted: r.exhausted };
}

/** Guarda en la bodega lo extraído hasta `t` y lo descuenta del cúmulo. Devuelve los asteroides que se agotaron. */
export function bankCluster(state: GameState, m: Mission, t: number): string[] {
  const x = m.mining!;
  const target = m.target as { type: "cumulo"; coords: Coords; slot: number };
  const key = clusterKey(target.coords, target.slot);
  if (t <= x.since) return [];
  const run = runCluster(state, m, x.since, t);
  const rec = touchCluster(state, key, x.since);
  const view = clusterAt(state, target.coords, target.slot, x.since);
  const gone: string[] = [];
  for (const [k, n] of Object.entries(run.take)) {
    const i = Number(k);
    const a = view.asteroids[i]!;
    const got = Math.min(n, a.left);
    if (got <= 0) continue;
    rec.taken[i] = (rec.taken[i] ?? 0) + got;
    if (isRawGood(a.ore)) {
      const g = (m.goods ??= {}) as Goods;
      g[a.ore] = (g[a.ore] ?? 0) + got;
    } else m.cargo[a.ore] += got;
    x.banked += got;
    if (a.left - got <= 0) gone.push(`${a.label} (${ORE_INFO[a.ore].name.toLowerCase()})`);
  }
  const after = clusterAt(state, target.coords, target.slot, t);
  if (after.left <= 0 && rec.emptyAt == null) rec.emptyAt = t;
  x.since = t;
  return gone;
}

/** Mena que llevaría la flota en `t` (para la interfaz). */
export function clusterMinedAt(state: GameState, m: Mission, t: number): number {
  const x = m.mining!;
  if (m.phase !== "orbita") return x.banked;
  return x.banked + runCluster(state, m, x.since, t).total;
}

/** El cúmulo como se ve ahora mismo, descontando lo que llevan extraído las flotas que minan en él. */
export function liveClusterAt(state: GameState, c: { galaxy: number; system: number }, slot: number, t = state.now): ClusterView {
  const v = clusterAt(state, c, slot, t);
  const take: Record<number, number> = {};
  for (const m of state.missions) {
    if (m.kind !== "mineria" || m.phase !== "orbita" || !m.mining?.cluster || m.target.type !== "cumulo") continue;
    if (m.target.slot !== slot || m.target.coords.galaxy !== c.galaxy || m.target.coords.system !== c.system) continue;
    for (const [i, n] of Object.entries(runCluster(state, m, m.mining.since, t).take)) take[Number(i)] = (take[Number(i)] ?? 0) + n;
  }
  const asteroids = v.asteroids.map((a) => ({ ...a, left: Math.max(0, a.left - (take[a.index] ?? 0)) }));
  return { ...v, asteroids, left: asteroids.reduce((a, x) => a + x.left, 0) };
}
