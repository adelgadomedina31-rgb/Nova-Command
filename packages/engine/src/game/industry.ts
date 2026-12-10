/**
 * Fase 5: producción de bienes (extractor de raros y refinería), impuestos y
 * mantenimiento. Lo llama `advance` en cada tramo, después de las minas.
 */
import { BUILDINGS, type ResourceId } from "../data/buildings";
import { GOODS, ITEM_NAMES, MUNITION_LINE, RARE_FACTOR, RECIPES, TRADE, isGood, rareYieldOf, type GoodId, type Goods, type ItemId, type RecipeId } from "../data/goods";
import { TECH_BONUS, TECHS, type TechId } from "../data/research";
import { population, type GameState, type Planet } from "./state";
import { advance, goodsCapacity } from "./economy";
import { depotOf, storeSupply } from "./army";

const HOUR = 3_600_000;
const curve = (n: number) => n * 1.1 ** n;

/** Primer material que falta para pagar `g` (texto), o null. */
export function goodsShort(p: Planet, g: Goods | undefined, n = 1): string | null {
  for (const [id, need] of Object.entries(g ?? {}) as [GoodId, number][]) {
    const have = Math.floor(p.goods?.[id] ?? 0);
    if (have < need * n) return `Faltan ${Math.ceil(need * n - have).toLocaleString("es")} de ${ITEM_NAMES[id].toLowerCase()}`;
  }
  return null;
}

/** Paga materiales del asentamiento y los apunta en `into`. */
export function payGoods(p: Planet, g: Goods | undefined, into: { paidGoods?: Goods }) {
  for (const [id, n] of Object.entries(g ?? {}) as [GoodId, number][]) {
    if (!n) continue;
    addStock(p, id, -n);
    (into.paidGoods ??= {})[id] = (into.paidGoods[id] ?? 0) + n;
  }
}

/** Devuelve una parte (0-1) de los materiales pagados. */
export function refundGoods(p: Planet, from: { paidGoods?: Goods }, frac = 1) {
  if (!from.paidGoods) return;
  for (const [id, n] of Object.entries(from.paidGoods) as [GoodId, number][]) {
    const x = Math.floor((n ?? 0) * frac);
    if (x > 0) addStock(p, id, x);
    from.paidGoods[id] = (n ?? 0) - x;
  }
  if (frac >= 1) delete from.paidGoods;
}

/** Lo que hay de un recurso o un bien en un asentamiento. */
export function stockOf(p: Planet, item: ItemId): number {
  const line = MUNITION_LINE[item as GoodId];
  if (line) return depotOf(p)[line];
  return isGood(item) ? p.goods?.[item] ?? 0 : p.resources[item as ResourceId];
}

/** Suma (o resta, con n negativo) un recurso o un bien a un asentamiento. */
export function addStock(p: Planet, item: ItemId, n: number) {
  const line = MUNITION_LINE[item as GoodId];
  if (line) {
    if (n > 0) storeSupply(p, line, n);
    else depotOf(p)[line] = Math.max(0, depotOf(p)[line] + n);
    return;
  }
  if (isGood(item)) {
    p.goods ??= {};
    const v = (p.goods[item] ?? 0) + n;
    if (v <= 1e-9) delete p.goods[item];
    else p.goods[item] = v;
  } else p.resources[item as ResourceId] += n;
}

export function addGoods(to: Goods, from: Goods | undefined, k = 1) {
  for (const g of GOODS) {
    const n = (from?.[g] ?? 0) * k;
    if (n) to[g] = (to[g] ?? 0) + n;
  }
}

export const goodsTotal = (g: Goods | undefined) => GOODS.reduce((a, id) => a + (g?.[id] ?? 0), 0);

/** Este asentamiento no cobra mantenimiento pagado: los puestos rinden la mitad. */
export const upkeepPenalty = (state: GameState, p: Planet) => (p.kind === "puesto" && unpaid(state) ? 0.5 : 1);

/** Créditos por hora de reloj real: impuestos de planetas y colonias, y mantenimiento de puestos avanzados. */
export function creditRates(state: GameState): { taxes: number; upkeep: number; net: number } {
  let taxes = 0;
  let upkeep = 0;
  for (const p of state.planets) {
    if (p.kind === "planeta") taxes += population(p) * TRADE.taxPerPop * state.speed;
    else if (p.kind === "puesto") upkeep += TRADE.outpostUpkeep * state.speed;
  }
  return { taxes, upkeep, net: taxes - upkeep };
}

/** Sin créditos y gastando más de lo que entra: el mantenimiento no se paga. */
export function unpaid(state: GameState): boolean {
  return state.credits <= 1e-6 && creditRates(state).net < 0;
}

/** Raros por hora de reloj real que saca el extractor del asentamiento. */
export function rareRates(state: GameState, p: Planet, energyRatio: number): Goods {
  const lvl = p.buildings.extractor_raros ?? 0;
  const out: Goods = {};
  if (lvl <= 0) return out;
  const k = RARE_FACTOR * curve(lvl) * energyRatio * state.speed * (1 + TECH_BONUS.miningPerLevel * (state.research.mineria_profunda ?? 0)) * upkeepPenalty(state, p);
  for (const [g, w] of Object.entries(rareYieldOf(p.bodyType)) as [GoodId, number][]) out[g] = k * w;
  return out;
}

/** Unidades por hora de reloj real que puede producir la refinería con su receta (si hay materia prima). */
export function refineryRate(state: GameState, p: Planet, energyRatio: number): number {
  const lvl = p.buildings.refineria ?? 0;
  if (lvl <= 0 || !p.refinery) return 0;
  const r = RECIPES[p.refinery];
  return r.rate * curve(lvl) * energyRatio * state.speed * (1 + TECH_BONUS.refineryPerLevel * (state.research.refinado ?? 0));
}

/** Avanza la extracción de raros y la refinería `dtMs` (después de las minas). */
export function industryStep(state: GameState, p: Planet, energyRatio: number, dtMs: number) {
  const h = dtMs / HOUR;
  if (h <= 0) return;
  // Con el tope del Almacén de bienes lleno, ese bien deja de producirse.
  const room = (g: GoodId) => Math.max(0, goodsCapacity(p, g) - (p.goods?.[g] ?? 0));
  for (const [g, rate] of Object.entries(rareRates(state, p, energyRatio)) as [GoodId, number][]) {
    const n = Math.min(rate * h, room(g));
    if (n > 0) addStock(p, g, n);
  }
  const rate = refineryRate(state, p, energyRatio);
  if (rate <= 0) return;
  const recipe = RECIPES[p.refinery!];
  let out = Math.min(rate * h, room(recipe.id));
  for (const [item, need] of Object.entries(recipe.inputs) as [ItemId, number][]) out = Math.min(out, Math.max(0, stockOf(p, item)) / need);
  if (out <= 0) return;
  for (const [item, need] of Object.entries(recipe.inputs) as [ItemId, number][]) addStock(p, item, -out * need);
  addStock(p, recipe.id, out);
}

/** Requisitos que faltan para una receta (null si se puede usar). */
export function recipeLock(state: GameState, recipe: RecipeId): string | null {
  for (const [t, lvl] of Object.entries(RECIPES[recipe].tech) as [TechId, number][]) {
    if ((state.research[t] ?? 0) < lvl) return `Requiere ${TECHS[t].name} ${lvl}`;
  }
  return null;
}

/** Cambia la receta de la refinería (o la para con null). Se reconfigura al momento. */
export function setRecipe(state: GameState, planetId: string, recipe: RecipeId | null, nowMs: number): { ok: true } | { ok: false; reason: string } {
  advance(state, nowMs);
  const p = state.planets.find((x) => x.id === planetId);
  if (!p) return { ok: false, reason: "Ese asentamiento no existe" };
  if ((p.buildings.refineria ?? 0) <= 0) return { ok: false, reason: `Hace falta una ${BUILDINGS.refineria.name.toLowerCase()}` };
  if (recipe) {
    if (!RECIPES[recipe]) return { ok: false, reason: "Receta desconocida" };
    const lock = recipeLock(state, recipe);
    if (lock) return { ok: false, reason: lock };
  }
  p.refinery = recipe;
  return { ok: true };
}

