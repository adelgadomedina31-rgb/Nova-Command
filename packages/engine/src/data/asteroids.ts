/**
 * Cúmulos de asteroides: cada sistema tiene de 1 a 3. Desde el planeta solo se
 * ve que están ahí y su tamaño; qué lleva cada asteroide (mena y cantidad) se
 * sabe al escanearlo (una sonda minera, o la propia flota minera al llegar).
 *
 * Son dinámicos: cada asteroide se agota y desaparece, y cuando un cúmulo se
 * queda vacío, al cabo de un tiempo llega otro distinto (otro tamaño, otra
 * mezcla). La mena depende de la región: cada región tiene una veta (la mena
 * que más abunda) y las regiones sin ley tienen más titanita y neodimio.
 */
import { createRng } from "../rng";
import type { ResourceId } from "./buildings";
import { REF_PRICE, type GoodId } from "./goods";
import type { Security } from "./universe";

export type OreId = ResourceId | "cobre" | "titanita" | "neodimio";
export const ORES: readonly OreId[] = ["ferrita", "silicio", "helio3", "cobre", "titanita", "neodimio"];
export const isRawGood = (o: OreId): o is OreId & GoodId => o === "cobre" || o === "titanita" || o === "neodimio";

export const ORE_INFO: Record<OreId, { name: string; hardness: number; color: string }> = {
  ferrita: { name: "Ferrita", hardness: 1, color: "#c9772f" },
  silicio: { name: "Silicio", hardness: 1, color: "#5aa6e8" },
  helio3: { name: "Hielo de helio-3", hardness: 1, color: "#9be7c4" },
  cobre: { name: "Cobre", hardness: 0.8, color: "#e0834f" },
  titanita: { name: "Titanita", hardness: 0.5, color: "#b9c2cf" },
  neodimio: { name: "Neodimio", hardness: 0.35, color: "#c78cf0" },
};
/** Valor de referencia de una unidad de mena (orden por defecto: lo más valioso primero). */
export const oreValue = (o: OreId) => (isRawGood(o) ? REF_PRICE[o] : { ferrita: 1, silicio: 1.5, helio3: 3 }[o as ResourceId]);

export type ClusterSize = "pequeno" | "mediano" | "grande";
export const CLUSTER_SIZE_NAMES: Record<ClusterSize, string> = { pequeno: "Pequeño", mediano: "Mediano", grande: "Grande" };

export const ASTEROIDS = {
  /** Asteroides por cúmulo y su mena (ferrita) según el tamaño. */
  sizes: {
    pequeno: { n: [4, 5], amount: [40_000, 100_000] },
    mediano: { n: [5, 7], amount: [80_000, 200_000] },
    grande: { n: [7, 9], amount: [150_000, 400_000] },
  } as Record<ClusterSize, { n: [number, number]; amount: [number, number] }>,
  /** Los raros vienen en asteroides más pequeños. */
  amountK: { ferrita: 1, silicio: 1, helio3: 0.8, cobre: 0.7, titanita: 0.5, neodimio: 0.3 } as Record<OreId, number>,
  baseWeight: { ferrita: 30, silicio: 24, helio3: 12, cobre: 16, titanita: 10, neodimio: 3 } as Record<OreId, number>,
  /** La veta de la región pesa tanto más. */
  veinK: 3,
  /** Más raros cuanto menos ley. */
  rareBySecurity: { alta: 1, baja: 1.3, sin_ley: 1.8 } as Record<Security, number>,
  /** Horas de juego hasta que llega un cúmulo nuevo a un hueco vacío. */
  respawnH: 36,
  /** Minutos de juego que tarda la flota minera en escanear un cúmulo sin escanear. */
  scanMin: 30,
};

export interface AsteroidSpec {
  /** Nombre corto (K-3). */
  label: string;
  ore: OreId;
  amount: number;
}

export interface ClusterSpec {
  slot: number;
  gen: number;
  name: string;
  size: ClusterSize;
  /** Posición orbital del cúmulo en el sistema (1-15). */
  position: number;
  asteroids: AsteroidSpec[];
}

const GREEK = ["Alfa", "Beta", "Gamma", "Delta", "Épsilon", "Zeta", "Eta", "Theta", "Iota", "Kappa", "Lambda", "Mu", "Nu", "Xi", "Ómicron", "Pi", "Rho", "Sigma", "Tau", "Ípsilon", "Fi", "Ji", "Psi", "Omega"];

const mix = (...xs: number[]) => {
  let h = 0x9e3779b1;
  for (const x of xs) {
    h ^= x >>> 0;
    h = Math.imul(h, 0x01000193) >>> 0;
    h ^= h >>> 15;
  }
  return h >>> 0;
};

/** Veta de una región: la mena que más abunda en sus cúmulos. */
export function regionVein(seed: number, galaxy: number, region: number): OreId {
  const rng = createRng(mix(seed, 0xa57e, galaxy, region));
  const w: [OreId, number][] = [["ferrita", 2], ["silicio", 2], ["helio3", 2], ["cobre", 3], ["titanita", 2], ["neodimio", 1]];
  let r = rng.next() * w.reduce((a, x) => a + x[1], 0);
  for (const [o, k] of w) if ((r -= k) < 0) return o;
  return "cobre";
}

/** Cuántos cúmulos tiene un sistema (1-3). */
export function clusterSlots(seed: number, galaxy: number, system: number): number {
  const r = createRng(mix(seed, 0xc105, galaxy, system)).next();
  return r < 0.45 ? 1 : r < 0.85 ? 2 : 3;
}

/** Pesos de la mena en una región. */
export function oreWeights(vein: OreId, security: Security): Record<OreId, number> {
  const w = { ...ASTEROIDS.baseWeight };
  w[vein] *= ASTEROIDS.veinK;
  const k = ASTEROIDS.rareBySecurity[security];
  w.titanita *= k;
  w.neodimio *= k * k;
  return w;
}

/** Un cúmulo concreto (hueco `slot`, generación `gen`), determinista. `rich`: tierra de nadie, más mena y más rara. */
export function generateCluster(
  seed: number, galaxy: number, system: number, slot: number, gen: number, vein: OreId, security: Security, belts: number[], rich?: { oreK: number; rareK: number },
): ClusterSpec {
  const rng = createRng(mix(seed, 0xa5ae, galaxy, system, slot, gen));
  const roll = rng.next();
  const size: ClusterSize = roll < 0.4 ? "pequeno" : roll < 0.82 ? "mediano" : "grande";
  const spec = ASTEROIDS.sizes[size];
  const n = spec.n[0] + rng.int(spec.n[1] - spec.n[0] + 1);
  const w = oreWeights(vein, security);
  if (rich) for (const o of ["titanita", "neodimio"] as const) w[o] *= rich.rareK;
  const total = ORES.reduce((a, o) => a + w[o], 0);
  const letter = GREEK[rng.int(GREEK.length)]!;
  const position = belts.length > 0 && rng.next() < 0.7 ? belts[rng.int(belts.length)]! : 1 + rng.int(15);
  const asteroids: AsteroidSpec[] = [];
  for (let i = 0; i < n; i++) {
    let r = rng.next() * total;
    let ore: OreId = "ferrita";
    for (const o of ORES) if ((r -= w[o]) < 0) { ore = o; break; }
    const base = spec.amount[0] + rng.next() * (spec.amount[1] - spec.amount[0]);
    asteroids.push({ label: `${letter[0]!.toUpperCase()}-${i + 1}`, ore, amount: Math.round((base * ASTEROIDS.amountK[ore] * (rich?.oreK ?? 1)) / 100) * 100 });
  }
  return { slot, gen, name: `Cúmulo ${letter}`, size, position, asteroids };
}
