/**
 * Producción de bienes: extractor de raros, Refinería (hélix del tanque) y,
 * desde la Fase 3, las cadenas de producción de la industria (Fundición,
 * Planta electromagnética, Laminadora y Fábrica de componentes). También
 * impuestos y mantenimiento.
 *
 * Las cadenas se calculan como flujos: en cada tramo de `advance`, cada línea
 * produce a un ritmo constante. Si un bien intermedio se acaba, las líneas que
 * lo consumen bajan al ritmo al que llega; si un almacén se llena, las que lo
 * producen bajan al ritmo al que se gasta. Que un bien se agote o se llene es
 * un suceso de `advance`, así que avanzar de golpe o a pasos da lo mismo.
 */
import { refineYieldOn } from "./moons";
import { BUILDINGS, type ResourceId, type Resources } from "../data/buildings";
import { GOODS, ITEM_NAMES, MUNITION_LINE, RARE_FACTOR, RECIPES, STORE_CATS, STORE_CAT_GOODS, TRADE, isGood, rareYieldOf, storeCatOf, type GoodId, type Goods, type ItemId, type RecipeId, type StoreCat } from "../data/goods";
import { CHAIN, CHAIN_LINES, LINE_IDS, OVERLOAD, PLANTS, linesOf, type LineId, type PlantId } from "../data/chains";
import { TECH_BONUS, TECHS, type TechId } from "../data/research";
import { population, type GameState, type Planet } from "./state";
import { advance, intact, productionRates, storeCapacity, storeUsed } from "./economy";
import { depotFree, depotOf, storeSupply } from "./army";
import { biomeHasOre, biomeSpeed, commandPenalty } from "./capital";
import { BIOMES, ORE_FACTOR } from "../data/capital";

const HOUR = 3_600_000;
const curve = (n: number) => n * 1.1 ** n;

/** Primer material que falta para pagar `g` (texto), o null. */
export function goodsShort(p: Planet, g: Goods | undefined, n = 1): string | null {
  for (const [id, need] of Object.entries(g ?? {}) as [GoodId, number][]) {
    // La munición básica sale del depósito (sin la reserva defensiva de la Bóveda).
    const have = Math.floor(MUNITION_LINE[id] ? freeStock(p, id) : p.goods?.[id] ?? 0);
    if (have < need * n) return `Faltan ${Math.ceil(need * n - have).toLocaleString("es")} de ${ITEM_NAMES[id].toLowerCase()}${MUNITION_LINE[id] ? " en el depósito" : ""}`;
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

/**
 * Lo que se puede sacar de un asentamiento (mercado, transportes): todo menos
 * la reserva de munición defensiva de la Bóveda, que solo gastan las defensas.
 */
export function freeStock(p: Planet, item: ItemId): number {
  const line = MUNITION_LINE[item as GoodId];
  return line ? depotFree(p, line) : stockOf(p, item);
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

/**
 * Créditos por hora de reloj real: impuestos de planetas y colonias,
 * mantenimiento de puestos avanzados y lo que gastan las líneas de
 * Nano-fabricación (cuentan como mantenimiento).
 */
export function creditRates(state: GameState): { taxes: number; upkeep: number; net: number; industry: number } {
  let taxes = 0;
  let upkeep = 0;
  let industry = 0;
  for (const p of state.planets) {
    if (p.kind === "planeta") taxes += population(p) * TRADE.taxPerPop * state.speed;
    else if (p.kind === "puesto") upkeep += TRADE.outpostUpkeep * state.speed;
    if (state.credits > 1e-6 && usesCredits(state, p)) industry += industryFlowsOf(state, p).credits;
  }
  return { taxes, upkeep: upkeep + industry, net: taxes - upkeep - industry, industry };
}

/** ¿Tiene el asentamiento alguna línea de Nano-fabricación encendida? */
const usesCredits = (state: GameState, p: Planet) =>
  !!p.industry?.lines && (Object.entries(p.industry.lines) as [LineId, number][]).some(([id, pct]) => pct > 0 && CHAIN_LINES[id]?.credits && !lineLock(state, id));

/** Sin créditos y gastando más de lo que entra: el mantenimiento no se paga. */
export function unpaid(state: GameState): boolean {
  return state.credits <= 1e-6 && creditRates(state).net < 0;
}

/** Raros por hora de reloj real que saca el extractor del asentamiento. */
export function rareRates(state: GameState, p: Planet, energyRatio: number): Goods {
  const lvl = p.buildings.extractor_raros ?? 0;
  const out: Goods = {};
  if (lvl <= 0) return out;
  const k = RARE_FACTOR * curve(lvl) * energyRatio * state.speed * (1 + TECH_BONUS.miningPerLevel * (state.research.mineria_profunda ?? 0)) * upkeepPenalty(state, p) * commandPenalty(state, p);
  for (const [g, w] of Object.entries(rareYieldOf(p.bodyType)) as [GoodId, number][]) out[g] = k * w;
  return out;
}

/** Fase 5: menas por hora de reloj real que saca el Extractor de menas según el bioma (ritmo bajo). */
export function oreRates(state: GameState, p: Planet, energyRatio: number): Goods {
  const lvl = p.buildings.extractor_menas ?? 0;
  const out: Goods = {};
  if (lvl <= 0 || !biomeHasOre(p)) return out;
  const k = ORE_FACTOR * curve(lvl) * energyRatio * state.speed * intact(p, "extractor_menas") * (1 + TECH_BONUS.miningPerLevel * (state.research.mineria_profunda ?? 0)) * commandPenalty(state, p);
  for (const [g, w] of Object.entries(BIOMES[p.biome!].ore) as [GoodId, number][]) out[g] = k * w;
  return out;
}

/** Unidades por hora de reloj real que puede producir la Refinería con su receta (si hay materia prima). */
export function refineryRate(state: GameState, p: Planet, energyRatio: number): number {
  const lvl = p.buildings.refineria ?? 0;
  if (lvl <= 0 || !p.refinery) return 0;
  const r = RECIPES[p.refinery];
  return r.rate * curve(lvl) * energyRatio * state.speed * (1 + TECH_BONUS.refineryPerLevel * (state.research.refinado ?? 0)) * biomeSpeed(p, "refineria") * commandPenalty(state, p);
}

// ───────────────────────────── Cadenas de producción ─────────────────────────────

const EPS = 1e-6;

/** Merma de una línea con las tecnologías actuales (nunca baja del mínimo). */
export function lineLoss(research: Partial<Record<TechId, number>>, id: LineId): number {
  const l = CHAIN_LINES[id];
  const levels = l.lossTechs.reduce((a, t) => a + (research[t] ?? 0), 0);
  return Math.max(CHAIN.minLoss, Math.min(l.loss, l.loss - CHAIN.lossPerLevel * levels));
}

/** Requisitos de tecnología que faltan para encender una línea (null si se puede). */
export function lineLock(state: GameState, id: LineId): string | null {
  for (const [t, lvl] of Object.entries(CHAIN_LINES[id].tech) as [TechId, number][]) {
    if ((state.research[t] ?? 0) < lvl) return `Requiere ${TECHS[t].name} ${lvl}`;
  }
  return null;
}

/** Ritmo configurado de una línea (0..1). */
export const linePct = (p: Planet, id: LineId) => Math.max(0, Math.min(100, p.industry?.lines?.[id] ?? 0)) / 100;

/** La Sobrecarga industrial está encendida (y la tecnología lo permite). */
export const overloadOn = (state: GameState | undefined, p: Planet) =>
  !!p.industry?.overload && (!state || (Object.entries(OVERLOAD.tech) as [TechId, number][]).every(([t, l]) => (state.research[t] ?? 0) >= l));

/** Plantas con alguna línea encendida (las que gastan energía y cuentan para la Sobrecarga). */
export function activePlants(p: Planet): PlantId[] {
  return PLANTS.filter((pl) => (p.buildings[pl] ?? 0) > 0 && linesOf(pl).some((id) => linePct(p, id) > 0));
}

/**
 * Parte de la energía nominal de una planta que gasta según sus líneas: la
 * suma de los ritmos (Nano-fabricación cuenta triple), y un 25 % más con la
 * Sobrecarga.
 */
export function plantEnergyShare(p: Planet, plant: PlantId): number {
  let k = 0;
  for (const id of linesOf(plant)) k += linePct(p, id) * (CHAIN_LINES[id].energy ?? 1);
  return k * (p.industry?.overload ? 1 + OVERLOAD.bonus : 1);
}

/** Tandas por hora de reloj real de una línea al ritmo configurado, sin mirar materias primas. */
export function lineRate(state: GameState, p: Planet, id: LineId, energyRatio: number): number {
  const l = CHAIN_LINES[id];
  const lvl = p.buildings[l.plant] ?? 0;
  if (lvl <= 0) return 0;
  return l.rate * curve(lvl) * linePct(p, id) * energyRatio * state.speed * intact(p, l.plant) * (1 + CHAIN.outputPerRefinado * (state.research.refinado ?? 0)) * biomeSpeed(p, l.plant) * commandPenalty(state, p);
}

/** Consumo por hora de reloj real de la Sobrecarga a pleno (hélix y componentes). */
export function overloadCost(state: GameState, p: Planet): Goods {
  const s = activePlants(p).reduce((a, pl) => a + curve(p.buildings[pl] ?? 0), 0) * state.speed;
  return s > 0 ? { helix: OVERLOAD.helix * s, componentes: OVERLOAD.componentes * s } : {};
}

/** Flujos de la industria de un asentamiento durante un tramo (ritmos constantes, por hora de reloj real). */
export interface IndustryFlows {
  /** Tandas por hora de cada línea, ya con lo que falta, lo que no cabe y la Sobrecarga. */
  lines: Partial<Record<LineId, number>>;
  /** Raros que saca de verdad el extractor (se para con el almacén lleno). */
  rare: Goods;
  /** Hélix por hora de la Refinería. */
  refinery: number;
  /** Parte (0..1) del ritmo de la Planta de hélix que se usa (se frena con el almacén lleno). */
  helixPlant: number;
  /** Parte (0..1) de la Sobrecarga que se puede pagar. */
  overload: number;
  /** Unidades por hora que se fabrican y que se gastan de cada cosa. */
  made: Partial<Record<ItemId, number>>;
  used: Partial<Record<ItemId, number>>;
  /** Bienes: fabricado menos gastado (incluye la Planta de hélix). */
  net: Goods;
  /** Créditos por hora de la Nano-fabricación. */
  credits: number;
}

interface Flow {
  kind: "linea" | "raro" | "refineria" | "planta_helix" | "sobrecarga";
  id?: LineId;
  good?: GoodId;
  inputs: Partial<Record<ItemId, number>>;
  output?: GoodId;
  /** Ritmo a pleno (tandas por hora). */
  rate: number;
  /** Rendimiento de cada tanda (1 − merma). */
  yield: number;
  /** Lo acelera la Sobrecarga. */
  boosted: boolean;
}

/**
 * Calcula los flujos de un tramo. `perHour` son los recursos por hora que
 * entran por las minas (ya sin lo que gasta la Planta de hélix) y `helix` el
 * hélix por hora de la Planta de hélix a pleno.
 *
 * Empieza con todas las líneas a su ritmo y las va frenando: si un bien no
 * queda en el almacén, sus consumidores se reparten lo que llega; si su
 * almacén está lleno, sus productores bajan a lo que se gasta. Como solo
 * frena, siempre termina, y el resultado no depende del orden de las líneas.
 */
export function industryFlows(state: GameState, p: Planet, energyRatio: number, perHour: Resources, helix: number): IndustryFlows {
  const flows: Flow[] = [];
  const research = state.research;
  for (const id of LINE_IDS) {
    if (linePct(p, id) <= 0 || lineLock(state, id)) continue;
    const l = CHAIN_LINES[id];
    if (l.credits && state.credits <= EPS) continue;
    const rate = lineRate(state, p, id, energyRatio);
    if (rate > 0) flows.push({ kind: "linea", id, inputs: l.inputs, output: l.output, rate, yield: 1 - lineLoss(research, id), boosted: true });
  }
  for (const [g, r] of Object.entries(rareRates(state, p, energyRatio)) as [GoodId, number][]) {
    if (r > 0) flows.push({ kind: "raro", good: g, inputs: {}, output: g, rate: r, yield: 1, boosted: false });
  }
  for (const [g, r] of Object.entries(oreRates(state, p, energyRatio)) as [GoodId, number][]) {
    if (r > 0) flows.push({ kind: "raro", good: g, inputs: {}, output: g, rate: r, yield: 1, boosted: false });
  }
  const ref = p.refinery ? refineryRate(state, p, energyRatio) : 0;
  if (ref > 0) {
    const r = RECIPES[p.refinery!];
    // Fase 6: en una luna la Refinería saca más hélix del mismo helio-3.
    flows.push({ kind: "refineria", inputs: r.inputs, output: r.id, rate: ref, yield: r.id === "helix" ? refineYieldOn(p) : 1, boosted: false });
  }
  if (helix > 0) flows.push({ kind: "planta_helix", inputs: {}, output: "helix", rate: helix, yield: 1, boosted: false });
  const boostable = flows.some((f) => f.boosted);
  if (boostable && overloadOn(state, p)) {
    const c = overloadCost(state, p);
    if ((c.helix ?? 0) > 0) flows.push({ kind: "sobrecarga", inputs: c, rate: 1, yield: 0, boosted: false });
  }

  // Cada línea tiene un freno por cada bien que toca (sus materias primas y lo
  // que fabrica); su ritmo es el menor de ellos. Los frenos se recalculan a
  // partir de los ritmos de la vuelta anterior hasta que no cambian: un bien
  // vacío reparte lo que llega entre quienes lo piden (según lo que pedirían
  // sin ese freno) y un almacén lleno frena a quienes lo fabrican.
  const items = new Set<ItemId>();
  for (const x of flows) {
    for (const it of Object.keys(x.inputs) as ItemId[]) items.add(it);
    if (x.output) items.add(x.output);
  }
  // Frenos por bien (materia prima agotada) y por categoría de almacén llena ("cat:menas"…).
  type Key = ItemId | `cat:${StoreCat}`;
  const brakes: Map<Key, number>[] = flows.map(() => new Map());
  const sIdx = flows.findIndex((x) => x.kind === "sobrecarga");
  const fOf = (i: number, skip?: Key) => {
    let v = 1;
    for (const [it, b] of brakes[i]!) if (it !== skip && b < v) v = b;
    return v;
  };
  const boost = () => (sIdx >= 0 ? 1 + OVERLOAD.bonus * fOf(sIdx) : 1);
  const eff = (i: number, skip?: Key) => flows[i]!.rate * fOf(i, skip) * (flows[i]!.boosted ? boost() : 1);
  const stock = new Map<ItemId, number>();
  for (const it of items) stock.set(it, stockOf(p, it));
  const cats = STORE_CATS.filter((c) => flows.some((x) => x.output && isGood(x.output) && storeCatOf(x.output) === c));
  let made: Partial<Record<ItemId, number>> = {};
  let used: Partial<Record<ItemId, number>> = {};
  const tally = () => {
    made = {};
    used = {};
    flows.forEach((x, i) => {
      const e = eff(i);
      if (x.output) made[x.output] = (made[x.output] ?? 0) + e * x.yield;
      for (const [it, n] of Object.entries(x.inputs) as [ItemId, number][]) used[it] = (used[it] ?? 0) + e * n;
    });
  };
  for (let iter = 0; iter < 300; iter++) {
    tally();
    const next: Map<Key, number>[] = flows.map(() => new Map());
    for (const it of items) {
      const have = stock.get(it)!;
      if (have <= EPS) {
        const inflow = (made[it] ?? 0) + (isGood(it) ? 0 : Math.max(0, perHour[it as ResourceId]));
        let demand = 0;
        flows.forEach((x, i) => {
          const n = x.inputs[it];
          if (n) demand += eff(i, it) * n;
        });
        if (demand > inflow * (1 + 1e-12) + 1e-12) {
          const r = Math.max(0, inflow / demand);
          flows.forEach((x, i) => { if (x.inputs[it]) next[i]!.set(it, r); });
        }
      }
    }
    // Fase 4: una categoría de almacén llena frena a todos los que fabrican algo
    // de esa categoría, hasta lo que la cadena gasta de ella.
    for (const cat of cats) {
      if (storeUsed(p, cat, (g) => stock.get(g) ?? p.goods?.[g] ?? 0) < storeCapacity(p, cat) - EPS) continue;
      const key: Key = `cat:${cat}`;
      const inCat = (x: Flow) => !!x.output && isGood(x.output) && storeCatOf(x.output) === cat;
      let prod = 0;
      flows.forEach((x, i) => { if (inCat(x)) prod += eff(i, key) * x.yield; });
      let out = 0;
      for (const g of STORE_CAT_GOODS[cat]) out += used[g] ?? 0;
      if (prod > out * (1 + 1e-12) + 1e-12) {
        const r = Math.max(0, out / prod);
        flows.forEach((x, i) => { if (inCat(x)) next[i]!.set(key, r); });
      }
    }
    let delta = 0;
    flows.forEach((_, i) => {
      for (const it of new Set([...brakes[i]!.keys(), ...next[i]!.keys()])) delta = Math.max(delta, Math.abs((brakes[i]!.get(it) ?? 1) - (next[i]!.get(it) ?? 1)));
    });
    brakes.splice(0, brakes.length, ...next);
    if (delta < 1e-13) break;
  }
  tally();
  const f = flows.map((_, i) => fOf(i));

  const out: IndustryFlows = { lines: {}, rare: {}, refinery: 0, helixPlant: 1, overload: sIdx >= 0 ? f[sIdx]! : 0, made, used, net: {}, credits: 0 };
  flows.forEach((x, i) => {
    const e = eff(i);
    if (x.kind === "linea") {
      out.lines[x.id!] = (out.lines[x.id!] ?? 0) + e;
      out.credits += e * (CHAIN_LINES[x.id!].credits ?? 0);
    } else if (x.kind === "raro") out.rare[x.good!] = (out.rare[x.good!] ?? 0) + e;
    else if (x.kind === "refineria") out.refinery = e;
    else if (x.kind === "planta_helix") out.helixPlant = f[i]!;
  });
  for (const it of items) {
    if (!isGood(it)) continue;
    const n = (made[it] ?? 0) - (used[it] ?? 0);
    if (Math.abs(n) > 1e-12) out.net[it] = n;
  }
  return out;
}

/** Flujos de la industria con la producción actual del asentamiento. */
export function industryFlowsOf(state: GameState, p: Planet): IndustryFlows {
  return productionRatesOf(state, p).industry ?? industryFlows(state, p, 1, { ferrita: 0, silicio: 0, helio3: 0 }, 0);
}

/**
 * Aplica `hours` de los flujos de la industria a los bienes del asentamiento.
 * Ninguna categoría de almacén pasa de su tope por lo que fabrica la
 * industria (si ya estaba por encima, no crece).
 */
export function applyIndustry(p: Planet, flows: IndustryFlows, hours: number) {
  if (hours <= 0) return;
  const added = new Map<StoreCat, { before: number; plus: [GoodId, number][]; net: number }>();
  for (const [g, n] of Object.entries(flows.net) as [GoodId, number][]) {
    const have = p.goods?.[g] ?? 0;
    let v = have + n * hours;
    if (v < EPS) v = 0;
    const cat = storeCatOf(g);
    if (cat) {
      const a = added.get(cat) ?? { before: storeUsed(p, cat), plus: [], net: 0 };
      a.net += v - have;
      if (v > have) a.plus.push([g, v - have]);
      added.set(cat, a);
    }
    addStock(p, g, v - have);
  }
  for (const [cat, a] of added) {
    const limit = Math.max(a.before, storeCapacity(p, cat));
    const excess = a.before + a.net - limit;
    if (excess <= EPS) continue;
    const plus = a.plus.reduce((x, [, n]) => x + n, 0);
    if (plus <= 0) continue;
    for (const [g, n] of a.plus) addStock(p, g, -Math.min(n, (excess * n) / plus));
  }
}

/** Cuándo se agota algún bien o se llena alguna categoría de almacén con los flujos actuales (Infinity si nunca). */
export function industryNextEvent(p: Planet, flows: IndustryFlows, t: number): number {
  let next = Infinity;
  const catNet = new Map<StoreCat, number>();
  for (const [g, n] of Object.entries(flows.net) as [GoodId, number][]) {
    const have = p.goods?.[g] ?? 0;
    if (n < 0 && have > EPS) next = Math.min(next, t + Math.ceil((have / -n) * HOUR) + 1);
    const cat = storeCatOf(g);
    if (cat) catNet.set(cat, (catNet.get(cat) ?? 0) + n);
  }
  for (const [cat, n] of catNet) {
    if (n <= 0) continue;
    const cap = storeCapacity(p, cat);
    const have = storeUsed(p, cat);
    if (Number.isFinite(cap) && have < cap - EPS) next = Math.min(next, t + Math.ceil(((cap - have) / n) * HOUR) + 1);
  }
  return next;
}

/** Cambia el ritmo de una línea de producción (0 a 100 %). */
export function setLinePct(state: GameState, planetId: string, id: LineId, pct: number, nowMs: number): { ok: true } | { ok: false; reason: string } {
  advance(state, nowMs);
  const p = state.planets.find((x) => x.id === planetId);
  if (!p) return { ok: false, reason: "Ese asentamiento no existe" };
  const l = CHAIN_LINES[id];
  if (!l) return { ok: false, reason: "Línea desconocida" };
  if ((p.buildings[l.plant] ?? 0) <= 0) return { ok: false, reason: `Hace falta una ${BUILDINGS[l.plant].name}` };
  const v = Math.max(0, Math.min(100, Math.round(pct)));
  if (v > 0) {
    const lock = lineLock(state, id);
    if (lock) return { ok: false, reason: lock };
  }
  p.industry ??= {};
  p.industry.lines ??= {};
  if (v > 0) p.industry.lines[id] = v;
  else delete p.industry.lines[id];
  return { ok: true };
}

/** Enciende o apaga la Sobrecarga industrial del asentamiento. */
export function setOverload(state: GameState, planetId: string, on: boolean, nowMs: number): { ok: true } | { ok: false; reason: string } {
  advance(state, nowMs);
  const p = state.planets.find((x) => x.id === planetId);
  if (!p) return { ok: false, reason: "Ese asentamiento no existe" };
  if (on) {
    for (const [t, l] of Object.entries(OVERLOAD.tech) as [TechId, number][]) {
      if ((state.research[t] ?? 0) < l) return { ok: false, reason: `Requiere ${TECHS[t].name} ${l}` };
    }
  }
  p.industry ??= {};
  p.industry.overload = on;
  return { ok: true };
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
    if (!RECIPES[recipe]) return { ok: false, reason: "Esa receta ya no está en la Refinería: búscala en las plantas de la industria" };
    const lock = recipeLock(state, recipe);
    if (lock) return { ok: false, reason: lock };
  }
  p.refinery = recipe;
  return { ok: true };
}


/** Producción del asentamiento con los datos de la partida (incluye la industria). */
function productionRatesOf(state: GameState, p: Planet) {
  return productionRates(p, { speed: state.speed, research: state.research, state });
}
