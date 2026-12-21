/**
 * Fase 9: IA adaptativa (decisión 21).
 *
 * Los nidos piratas y las civilizaciones recuerdan qué naves te ven en cada
 * batalla (incursiones a tus mundos, tus ataques a sus nidos o mundos, las
 * intercepciones) y, cuando se rearman, dedican parte de su flota a lo que
 * mejor contrarresta lo que más usas:
 * - muchos cazas → fragatas de escolta (fuego rápido contra cazas);
 * - muchas fragatas → destructores (cazan fragatas y destructores);
 * - muchos destructores y cruceros → cruceros (o destructores en nidos pequeños);
 * - muchas naves grandes y capitales → cazas-bombarderos con torpedos.
 *
 * La memoria se va renovando: cada batalla pesa la mitad y lo viejo se olvida.
 * No cambia su poder total de golpe: lo que gastan en contramedidas sale de su
 * flota de siempre (las civilizaciones) o del crecimiento normal (los nidos).
 */
import { SHIP_CLASSES } from "../data/ships";
import type { AdaptMemory } from "./state";

export type AdaptCat = keyof AdaptMemory["mix"];
export const ADAPT_CATS: AdaptCat[] = ["caza", "ligera", "media", "pesada"];

export const ADAPT = {
  /** Peso de la última batalla en la memoria (el resto es lo que ya recordaba). */
  learn: 0.5,
  /** Una familia cuenta si es al menos esta parte de lo que te vieron. */
  minShare: 0.2,
  /** Parte del valor de su flota que dedican a contramedidas (repartida según lo que más usas). */
  share: 0.3,
  /** Días de partida (a x1) tras los que olvidan lo que vieron si no vuelven a verte. */
  forgetDays: 10,
};

export const ADAPT_CAT_NAMES: Record<AdaptCat, string> = {
  caza: "cazas", ligera: "fragatas", media: "destructores y cruceros", pesada: "naves grandes y capitales",
};

/** Familia de una nave de combate (las de apoyo y las defensas no cuentan). */
export function adaptCat(id: string): AdaptCat | null {
  const c = SHIP_CLASSES[id];
  if (!c || !c.combatant || c.immobile || c.civil || c.tags.includes("apoyo") || c.tags.includes("defensa")) return null;
  if (c.tags.includes("caza")) return "caza";
  if (c.tags.includes("capital") || c.tags.includes("grande")) return "pesada";
  if (c.tags.includes("media")) return "media";
  if (c.tags.includes("ligera")) return "ligera";
  return null;
}

const costOf = (id: string) => {
  const k = SHIP_CLASSES[id]?.cost;
  return k ? k.ferrita + k.silicio + k.helio3 : 0;
};

/** Valor (coste) de unas naves. */
export const shipsValue = (ships: Record<string, number>) => Object.entries(ships).reduce((a, [id, n]) => a + n * costOf(id), 0);

/** Reparto por familia del valor de unas naves (suma 1), o null si no hay naves de combate. */
export function mixOf(ships: Record<string, number>): AdaptMemory["mix"] | null {
  const v: AdaptMemory["mix"] = { caza: 0, ligera: 0, media: 0, pesada: 0 };
  let total = 0;
  for (const [id, n] of Object.entries(ships)) {
    const cat = adaptCat(id);
    if (!cat || n <= 0) continue;
    const x = n * costOf(id);
    v[cat] += x;
    total += x;
  }
  if (total <= 0) return null;
  for (const c of ADAPT_CATS) v[c] /= total;
  return v;
}

/** Añade a la memoria lo que vieron en una batalla. Devuelve la memoria nueva (o la misma si no vieron naves de combate). */
export function observe(mem: AdaptMemory | undefined, ships: Record<string, number>, at: number): AdaptMemory | undefined {
  const seen = mixOf(ships);
  if (!seen) return mem;
  if (!mem) return { mix: seen, at, battles: 1 };
  const mix = { ...mem.mix };
  for (const c of ADAPT_CATS) mix[c] = mix[c] * (1 - ADAPT.learn) + seen[c] * ADAPT.learn;
  return { mix, at, battles: mem.battles + 1 };
}

/** Si la memoria ya caducó (no te ven desde hace mucho). */
export const adaptStale = (mem: AdaptMemory | undefined, now: number, speed: number) =>
  !mem || now - mem.at > (ADAPT.forgetDays * 86_400_000) / Math.max(1, speed);

/** La nave que contrarresta una familia, según el nivel del nido o del mundo (1 a 5). */
export function counterFor(cat: AdaptCat, tier: number): string {
  if (cat === "caza") return "fragata_escolta";
  if (cat === "ligera") return tier >= 2 ? "destructor" : "fragata_escolta";
  if (cat === "media") return tier >= 3 ? "crucero" : "destructor";
  return "caza_bombardero";
}

/**
 * Contramedidas para un valor de flota: naves (y cuántas) que añaden según lo
 * que recuerdan de ti. `value` es el valor de su flota de siempre.
 */
export function counterShips(mem: AdaptMemory | undefined, value: number, tier: number): Record<string, number> {
  const out: Record<string, number> = {};
  if (!mem || value <= 0) return out;
  const cats = ADAPT_CATS.filter((c) => mem.mix[c] >= ADAPT.minShare);
  const sum = cats.reduce((a, c) => a + mem.mix[c], 0);
  for (const c of cats) {
    const id = counterFor(c, tier);
    const n = Math.floor((value * ADAPT.share * (mem.mix[c] / sum)) / Math.max(1, costOf(id)));
    if (n > 0) out[id] = (out[id] ?? 0) + n;
  }
  return out;
}

/**
 * Una flota adaptada: quita de la flota de siempre el valor que va a
 * contramedidas (mismas proporciones) y añade las contramedidas.
 */
export function adaptFleet(ships: Record<string, number>, mem: AdaptMemory | undefined, tier: number): Record<string, number> {
  const value = shipsValue(ships);
  const extra = counterShips(mem, value, tier);
  if (Object.keys(extra).length === 0) return { ...ships };
  const k = Math.max(0, 1 - shipsValue(extra) / Math.max(1, value));
  const out: Record<string, number> = {};
  for (const [id, n] of Object.entries(ships)) {
    const m = SHIP_CLASSES[id]?.combatant ? Math.round(n * k) : n;
    if (m > 0) out[id] = m;
  }
  for (const [id, n] of Object.entries(extra)) out[id] = (out[id] ?? 0) + n;
  return out;
}

/** Lo que más te vieron (para la interfaz): la familia dominante y su contramedida. */
export function adaptSummary(mem: AdaptMemory | undefined, tier: number): { cat: AdaptCat; share: number; counter: string }[] {
  if (!mem) return [];
  return ADAPT_CATS.filter((c) => mem.mix[c] >= ADAPT.minShare)
    .sort((a, b) => mem.mix[b] - mem.mix[a])
    .map((c) => ({ cat: c, share: mem.mix[c], counter: counterFor(c, tier) }));
}
