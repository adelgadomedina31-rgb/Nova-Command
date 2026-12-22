/**
 * Economía: producción, energía, almacenes, casillas, colas de construcción
 * e investigación, con el reloj real. `advance` integra por tramos entre
 * sucesos (fin de una obra, investigación o misión), así
 * que da el mismo resultado si se llama cada segundo o una sola vez tras
 * días sin conectarse.
 */
import {
  BASE_STORAGE, BUILD_TIME_DIVISOR, BUILDINGS, MAX_QUEUE, MINE_BONUS, PASSIVE_PRODUCTION, RESOURCES,
  emptyResources, type BuildingId, type ResourceId, type Resources,
} from "../data/buildings";
import { MAX_RESEARCH_QUEUE, RESEARCH_DIVISOR, TECHS, TECH_BONUS, type TechId } from "../data/research";
import { SHIP_CLASSES } from "../data/ships";
import { getPlanet, pushLog, type GameSpeed, type GameState, type Planet } from "./state";
import { fleetNextEvent, processFleetEventsAt } from "./fleet";
import { allocate, allocateAll, blockingNeed, nextPrio, reprioritize } from "./orders";
import { COLONIES, maxLevelOn, moonSizeOf, placementLock, refreshFields } from "./colonies";
import { depotCapacity, depotOf, refillDepot } from "./army";
import { CELL_CHARGER, SUPPLY_DEPOT } from "../data/ammo";
import { MOON_SIZE_NAMES } from "../data/universe";
import { batteryInputOn, refineYieldOn } from "./moons";
import { BATTERY, GOODS_STORE, HELIX, STORE_BUILDING, STORE_CAT_GOODS, rareYieldOf, storeCatOf, type GoodId, type Goods, type StoreCat } from "../data/goods";
import { CENTER_IDS, isCenter } from "../data/centers";
import { centerRequirements } from "./centers";
import { updatePower } from "./power";
import { biomeEnergy, biomeHasOre, biomeSpeed, buildingEraRequirements, commandPenalty, eraCost, techEraRequirements } from "./capital";
import { addStock, applyIndustry, creditRates, goodsShort, industryFlows, industryNextEvent, plantEnergyShare, refundGoods, upkeepPenalty, type IndustryFlows } from "./industry";
import { PLANTS, type PlantId } from "../data/chains";
import { researchGoodsCost } from "../data/materials";
import { marketNextEvent, processMarketAt } from "./market";
import { processWorldAt, worldNextEvent } from "./world";
import { applyDeals } from "./diplomacy";

const HOUR = 3_600_000;
const curve = (n: number) => n * 1.1 ** n;

/** Lo que la economía de un planeta necesita saber de la partida. */
export interface EconomyContext {
  speed: GameSpeed;
  research: Record<TechId, number>;
  /** Fase 5: sin créditos para el mantenimiento, los puestos avanzados rinden la mitad. */
  state?: GameState;
}

const ctxOf = (s: GameState): EconomyContext => ({ speed: s.speed, research: s.research, state: s });

function scaled(base: Resources, growth: number, level: number): Resources {
  const k = growth ** (level - 1);
  return {
    ferrita: Math.floor(base.ferrita * k),
    silicio: Math.floor(base.silicio * k),
    helio3: Math.floor(base.helio3 * k),
  };
}

export function buildCost(building: BuildingId, level: number): Resources {
  if (building === "alto_mando") return eraCost(level).cost;
  const d = BUILDINGS[building];
  return scaled(d.baseCost, d.costGrowth, level);
}

/** Fase 5b: materiales y créditos de una obra (solo el Alto Mando los pide). */
export const buildGoods = (building: BuildingId, level: number): Goods => (building === "alto_mando" ? eraCost(level).goods : {});
export const buildCredits = (building: BuildingId, level: number): number => (building === "alto_mando" ? eraCost(level).credits : 0);

export function researchCost(tech: TechId, level: number): Resources {
  const d = TECHS[tech];
  return scaled(d.baseCost, d.costGrowth, level);
}

/** Materiales (placas, componentes, imanes) que pide la investigación avanzada. */
export const researchGoods = (tech: TechId, level: number): Goods => researchGoodsCost(tech, level, researchCost(tech, level));

/**
 * Tiempo de construcción en ms, con la fórmula de OGame:
 * (Fe + Si) / (2500 · max(4 − N/2, 1) · (1 + robots)) horas, entre la velocidad del universo.
 * La automatización suma un 5 % por nivel. Mínimo 1 segundo.
 */
export function buildTimeMs(building: BuildingId, level: number, robotics: number, speed: GameSpeed, automation = 0): number {
  // Fase 5b: subir de era tarda lo que tarda, en tiempo real (ni robots ni velocidad del universo).
  if (building === "alto_mando") return Math.round(eraCost(level).hours * HOUR);
  const c = buildCost(building, level);
  const early = Math.max(4 - level / 2, 1);
  const speedup = (1 + robotics) * (1 + TECH_BONUS.automationPerLevel * automation);
  const hours = (c.ferrita + c.silicio) / (BUILD_TIME_DIVISOR * early * speedup);
  return Math.max(1000, Math.round((hours * HOUR) / speed));
}

/** Tiempo de investigación en ms: (Fe + Si) / (1000 · (1 + laboratorio)) horas, dividido por la energía disponible. */
export function researchTimeMs(tech: TechId, level: number, labLevel: number, speed: GameSpeed, energyRatio = 1): number {
  const c = researchCost(tech, level);
  const hours = (c.ferrita + c.silicio) / (RESEARCH_DIVISOR * (1 + labLevel));
  return Math.max(1000, Math.round((hours * HOUR) / speed / Math.max(0.05, energyRatio)));
}

export function storageCapacity(level: number): number {
  return (BASE_STORAGE / 2) * Math.floor(2.5 * Math.exp((20 * level) / 33));
}

export function capacities(p: Planet): Resources {
  return {
    ferrita: storageCapacity(p.buildings.almacen_ferrita),
    silicio: storageCapacity(p.buildings.almacen_silicio),
    helio3: storageCapacity(p.buildings.tanque_helio3),
  };
}

/**
 * Casillas ocupadas (contando lo que ya está en cola). Cada edificio ocupa su
 * sitio una sola vez, sea del nivel que sea: mejorarlo no gasta casillas.
 */
export function usedFields(p: Planet): number {
  const placed = new Set<BuildingId>();
  for (const [id, lvl] of Object.entries(p.buildings) as [BuildingId, number][]) if (lvl > 0) placed.add(id);
  for (const q of p.queue) placed.add(q.building);
  // El centro principal tiene su propio sitio: siempre se puede construir.
  for (const c of CENTER_IDS) placed.delete(c);
  let used = 0;
  const groups = new Set<number>();
  for (const id of placed) {
    // Los edificios de un mismo complejo comparten casilla.
    const gi = PLOT_GROUPS.findIndex((g) => g.includes(id));
    if (gi >= 0) {
      if (groups.has(gi)) continue;
      groups.add(gi);
    }
    used += BUILDINGS[id]?.fields ?? 1;
  }
  return used;
}

/** Fase 4: los almacenes de menas, intermedios y refinados son naves de un mismo complejo y ocupan una sola casilla. */
export const GOODS_STORES: readonly BuildingId[] = ["almacen_menas", "almacen_intermedios", "almacen_refinados"];
/** Complejos que ocupan una sola casilla: los almacenes de bienes, y el Arsenal con su Cargador de celdas. */
export const PLOT_GROUPS: readonly (readonly BuildingId[])[] = [GOODS_STORES, ["fabrica_municion", "cargador_celdas"]];

const placedOne = (p: Planet, id: BuildingId) => (p.buildings[id] ?? 0) > 0 || p.queue.some((q) => q.building === id);

/** ¿Ya ocupa casilla ese edificio (construido o en cola)? Entonces mejorarlo no pide sitio. */
export const hasPlot = (p: Planet, id: BuildingId) => {
  const g = PLOT_GROUPS.find((x) => x.includes(id));
  return g ? g.some((b) => placedOne(p, b)) : placedOne(p, id);
};

/** Lo que funciona de un edificio según el daño del bombardeo (1 = intacto). */
export const intact = (p: Planet, id: BuildingId) => 1 - Math.min(1, Math.max(0, p.buildingDamage?.[id] ?? 0));

/** Recursos a salvo de saqueos en los búnkeres del asentamiento. */
export function bunkerCapacity(p: Planet): Resources {
  const out = emptyResources();
  for (const [id, lvl] of Object.entries(p.buildings) as [BuildingId, number][]) {
    const pr = BUILDINGS[id]?.protects;
    if (pr && lvl > 0) out[pr.resource] += Math.floor(pr.factor * curve(lvl) * intact(p, id));
  }
  return out;
}

/** Reparar un edificio bombardeado cuesta esta parte de su último nivel por cada 100 % de daño. */
export const BUILDING_REPAIR_FRACTION = 0.25;

export function buildingRepairCost(p: Planet, id: BuildingId): Resources {
  const d = Math.min(1, p.buildingDamage?.[id] ?? 0);
  const lvl = p.buildings[id] ?? 0;
  if (d <= 0 || lvl <= 0) return emptyResources();
  const c = buildCost(id, lvl);
  const k = BUILDING_REPAIR_FRACTION * d;
  return { ferrita: Math.ceil(c.ferrita * k), silicio: Math.ceil(c.silicio * k), helio3: Math.ceil(c.helio3 * k) };
}

/**
 * Repara un edificio bombardeado (ningún edificio se pierde del todo): se paga
 * al momento una parte de su coste y vuelve a rendir al 100 %.
 */
export function repairBuilding(state: GameState, planetId: string, id: BuildingId, nowMs: number): BuildCheck {
  advance(state, nowMs);
  const p = state.planets.find((x) => x.id === planetId);
  if (!p) return { ok: false, reason: "Asentamiento desconocido" };
  if (!(p.buildingDamage?.[id] ?? 0)) return { ok: false, reason: "Ese edificio no está dañado" };
  const cost = buildingRepairCost(p, id);
  const m = missingResources(p, cost);
  if (m) return { ok: false, reason: m };
  payCost(p, cost);
  delete p.buildingDamage![id];
  return { ok: true, cost, level: p.buildings[id] };
}

export interface EnergyBalance {
  produced: number;
  consumed: number;
  /** Fracción que funciona de todo lo que consume energía (0..1). */
  ratio: number;
  /** Déficit que cubren las baterías mientras tengan carga (por hora de juego). */
  fromBattery?: number;
  /** Energía que se lleva la carga de celdas de munición (solo de la que sobra). */
  cells?: number;
}

/** Baterías: la red de un planeta guarda unas pocas; el Banco de baterías, muchas más. */

/** Baterías que hay en un asentamiento. */
export const batteriesOf = (p: Planet) => p.goods?.bateria ?? 0;

/** Baterías que caben en un asentamiento (tope del Banco de baterías). */
export function batteryCapacity(p: Planet): number {
  let cap = (p.kind ?? "planeta") === "planeta" ? BATTERY.planetBase : 0;
  const lvl = p.buildings.banco_baterias ?? 0;
  if (lvl > 0) cap += (BUILDINGS.banco_baterias.battery ?? 0) * curve(lvl) * intact(p, "banco_baterias");
  return Math.floor(cap);
}

/** Ritmo de la Planta de baterías (0..1). */
export const batteryShare = (p: Planet) => Math.max(0, Math.min(100, p.batteryPct ?? 100)) / 100;

/** Cambia el ritmo de la Planta de baterías (0 a 100 %). */
export function setBatteryPct(state: GameState, planetId: string, pct: number, nowMs: number): boolean {
  advance(state, nowMs);
  const p = getPlanet(state, planetId);
  p.batteryPct = Math.max(0, Math.min(100, Math.round(pct)));
  return true;
}

/** Lo más que puede cargar la Planta de baterías por hora de reloj real (con su ritmo, sin mirar la energía). */
export function batteryPlantMax(p: Planet, speed: number): number {
  const lvl = p.buildings.planta_baterias ?? 0;
  if (lvl <= 0) return 0;
  return BATTERY.plantFactor * curve(lvl) * batteryShare(p) * speed * intact(p, "planta_baterias") * biomeSpeed(p, "planta_baterias");
}

/**
 * Baterías que carga la planta por hora de reloj real: lo que permite su nivel
 * y su ritmo, y solo con la energía que sobra. Con el banco lleno, nada.
 * (Las celdas de munición ya no compiten por esta energía: las carga el
 * Cargador de celdas con su propio consumo.)
 */
export function batteryChargeRate(p: Planet, energy: EnergyBalance, speed: number): number {
  if (energy.fromBattery || batteriesOf(p) >= batteryCapacity(p)) return 0;
  const surplus = Math.max(0, energy.produced - energy.consumed);
  return Math.min(batteryPlantMax(p, speed), (surplus * speed) / BATTERY.energy);
}

/** Ritmo del Cargador de celdas (0..1). */
export const cellShare = (p: Planet) => Math.max(0, Math.min(100, p.cellPct ?? 100)) / 100;

/**
 * Celdas por hora de reloj real que se cargan a pleno, sin mirar la energía:
 * la armería de un planeta carga unas pocas por su cuenta (como antes) y el
 * Cargador de celdas, muchas más, a su ritmo.
 */
export function cellChargerMax(p: Planet, speed: number): number {
  const lvl = p.buildings.cargador_celdas ?? 0;
  const armory = (p.kind ?? "planeta") === "planeta" ? SUPPLY_DEPOT.celda.refillArmory : 0;
  const charger = lvl > 0 ? CELL_CHARGER.rate * curve(lvl) * intact(p, "cargador_celdas") * biomeSpeed(p, "cargador_celdas") : 0;
  return (armory + charger) * cellShare(p) * speed;
}

/** ¿Se están cargando celdas? (reposición activa, depósito sin llenar, con silicio y algo que cargue). */
export function cellCharging(p: Planet): boolean {
  if (p.ammoAuto === false || p.resources.silicio <= 1e-9) return false;
  if (cellChargerMax(p, 1) <= 0) return false;
  return depotOf(p).celda < depotCapacity(p, "celda") - 1e-9;
}

/** Energía (por hora de juego) que gasta la carga de celdas ahora: 2 por celda, solo mientras carga. */
export const cellEnergyUse = (p: Planet) => (cellCharging(p) ? cellChargerMax(p, 1) * SUPPLY_DEPOT.celda.energy * biomeEnergy(p, "cargador_celdas") : 0);

/**
 * Celdas de energía que se cargan por hora de reloj real: lo que da su parte
 * de la energía que sobra (ver energyBalance), sin tocar las baterías.
 */
export function cellChargeRate(p: Planet, energy: EnergyBalance, speed: number): number {
  if (!cellCharging(p)) return 0;
  return ((energy.cells ?? 0) * speed) / (SUPPLY_DEPOT.celda.energy * biomeEnergy(p, "cargador_celdas"));
}

/** Cambia el ritmo del Cargador de celdas (0 a 100 %). */
export function setCellPct(state: GameState, planetId: string, pct: number, nowMs: number): boolean {
  advance(state, nowMs);
  const p = getPlanet(state, planetId);
  p.cellPct = Math.max(0, Math.min(100, Math.round(pct)));
  return true;
}

/** Cuándo se llena el depósito de celdas con la carga actual (cambia el reparto de la energía), Infinity si no. */
export function cellFullAt(p: Planet, energy: EnergyBalance, t: number, speed: number): number {
  const rate = cellChargeRate(p, energy, speed);
  if (rate <= 0) return Infinity;
  return t + Math.ceil(((depotCapacity(p, "celda") - depotOf(p).celda) / rate) * HOUR) + 1;
}

/** Baterías que se gastan por hora de reloj real cubriendo un déficit de energía. */
export const batteryDrainRate = (energy: EnergyBalance, speed: number) => ((energy.fromBattery ?? 0) * speed) / BATTERY.energy;

/**
 * Carga o descarga las baterías durante `hours` de reloj real: la planta
 * fabrica baterías con la energía que sobra (pagando su silicio) hasta el
 * tope del banco; si falta energía, el planeta las gasta hasta vaciarlas.
 */
export function stepBattery(p: Planet, energy: EnergyBalance, hours: number, speed: number) {
  if (hours <= 0) return;
  const stored = batteriesOf(p);
  if (energy.fromBattery) {
    const left = stored - batteryDrainRate(energy, speed) * hours;
    addStock(p, "bateria", (left < BATTERY.emptyBelow ? 0 : left) - stored);
    return;
  }
  const room = batteryCapacity(p) - stored;
  // Primero gasta celdas brutas de la Planta electromagnética; sin ellas, silicio.
  // Fase 6: en una luna cada batería gasta menos (refinado lunar).
  const cells = p.goods?.celda_bruta ?? 0;
  const { celdas, silicio } = batteryInputs(p);
  const n = Math.min(room, batteryChargeRate(p, energy, speed) * hours, cells / celdas + p.resources.silicio / silicio);
  if (n <= 0) return;
  const fromCells = Math.min(n, cells / celdas);
  if (fromCells > 0) addStock(p, "celda_bruta", -fromCells * celdas);
  p.resources.silicio = Math.max(0, p.resources.silicio - (n - fromCells) * silicio);
  addStock(p, "bateria", n);
}

/** Celdas brutas (o silicio, sin celdas) que gasta cada batería en ese asentamiento (menos en una luna). */
export function batteryInputs(p: Pick<Planet, "kind">): { celdas: number; silicio: number } {
  const f = batteryInputOn(p);
  return { celdas: BATTERY.celdas * f, silicio: BATTERY.silicio * f };
}

/** Cuándo se vacían las baterías que cubren un déficit, o se llena el banco (Infinity si no). */
export function batteryEmptyAt(p: Planet, energy: EnergyBalance, t: number, speed: number): number {
  if (energy.fromBattery) return t + Math.ceil((batteriesOf(p) / batteryDrainRate(energy, speed)) * HOUR) + 1;
  const rate = batteryChargeRate(p, energy, speed);
  if (rate <= 0) return Infinity;
  return t + Math.ceil(((batteryCapacity(p) - batteriesOf(p)) / rate) * HOUR) + 1;
}

/** Hélix que cabe en un asentamiento (Almacén de hélix). */
export const helixCapacity = (p: Planet) => storageCapacity(p.buildings.deposito_helix ?? 0);

/** Tope de una categoría de bienes en un asentamiento (Fase 4: para toda la categoría, no por bien). */
export function storeCapacity(p: Planet, cat: StoreCat): number {
  if (cat === "combustible") return helixCapacity(p);
  const lvl = p.buildings[STORE_BUILDING[cat]] ?? 0;
  const s = GOODS_STORE[cat];
  return lvl <= 0 ? s.base : Math.max(s.base, Math.floor(storageCapacity(lvl) * s.share));
}

/** Lo que hay guardado de una categoría (con `stock` se puede contar sobre otra cosa, como en la industria). */
export function storeUsed(p: Planet, cat: StoreCat, stock: (g: GoodId) => number = (g) => p.goods?.[g] ?? 0): number {
  let n = 0;
  for (const g of STORE_CAT_GOODS[cat]) n += stock(g);
  return n;
}

/** Sitio libre en la categoría de un bien (Infinity para baterías y munición, que tienen su propio sitio). */
export function storeRoom(p: Planet, g: GoodId): number {
  const cat = storeCatOf(g);
  return cat ? Math.max(0, storeCapacity(p, cat) - storeUsed(p, cat)) : Infinity;
}

/** ¿Está llena la categoría de almacén de ese bien? */
export const storeFull = (p: Planet, g: GoodId) => storeRoom(p, g) <= 1e-6;

/** Tope de la categoría en la que se guarda un bien. Infinity para los que no tienen tope aquí. */
export function goodsCapacity(p: Planet, g: GoodId): number {
  const cat = storeCatOf(g);
  return cat ? storeCapacity(p, cat) : Infinity;
}

/** Helio-3 por unidad de hélix en la Planta (Catálisis de hélix lo baja). */
export const helixRatio = (research?: Record<TechId, number>) =>
  Math.max(HELIX.minRatio, HELIX.ratio - HELIX.catalysisRatio * (research?.catalisis_helix ?? 0));

/** Helio-3 por unidad de hélix en ese asentamiento (Fase 6: menos en una luna). */
export const helixRatioOn = (p: Pick<Planet, "kind">, research?: Record<TechId, number>) => helixRatio(research) / refineYieldOn(p);

/** Helio-3 por hora que puede consumir la Planta de hélix a pleno (sin contar el ritmo ni la energía). */
export function helixPlantCap(p: Planet, ctx: EconomyContext | GameSpeed): number {
  const c: EconomyContext = typeof ctx === "number" ? { speed: ctx, research: {} as Record<TechId, number> } : ctx;
  const pl = p.buildings.planta_helix ?? 0;
  if (pl <= 0) return 0;
  return HELIX.factor * curve(pl) * c.speed * (1 + HELIX.catalysisRate * (c.research?.catalisis_helix ?? 0)) * intact(p, "planta_helix") * biomeSpeed(p, "planta_helix");
}

/** Activa o quita que la Planta de hélix refine también el helio-3 guardado. */
export function setHelixFromStock(state: GameState, planetId: string, on: boolean, nowMs: number): boolean {
  advance(state, nowMs);
  const p = getPlanet(state, planetId);
  p.helixFromStock = on;
  return true;
}

export function energyBalance(p: Planet, research?: Record<TechId, number>): EnergyBalance {
  let produced = 0;
  let consumed = 0;
  const bonus = 1 + TECH_BONUS.energyPerLevel * (research?.ingenieria_energetica ?? 0);
  for (const [id, lvl] of Object.entries(p.buildings) as [BuildingId, number][]) {
    if (lvl <= 0) continue;
    const d = BUILDINGS[id];
    if (d.energyOut) produced += d.energyOut * curve(lvl) * bonus * intact(p, id);
    if (d.energyUse) consumed += d.energyUse * curve(lvl) * energyShare(p, id) * biomeEnergy(p, id);
  }
  // Las defensas instaladas también consumen (poco) energía.
  for (const [id, n] of Object.entries(p.defenses ?? {})) consumed += (SHIP_CLASSES[id]?.energyUse ?? 0) * n;
  // Satélites solares: energía por unidad, sin tope.
  for (const [id, n] of Object.entries(p.ships ?? {})) produced += (SHIP_CLASSES[id]?.energyOut ?? 0) * n * bonus;
  // La carga de celdas de munición gasta energía de la red mientras carga, pero
  // solo de la que sobra: nunca deja el planeta en déficit ni gasta baterías.
  const cells = Math.min(cellEnergyUse(p), Math.max(0, produced - consumed));
  consumed += cells;
  if (consumed > produced && batteriesOf(p) >= BATTERY.emptyBelow) return { produced, consumed, ratio: 1, fromBattery: consumed - produced, cells };
  return { produced, consumed, ratio: consumed <= 0 ? 1 : Math.min(1, produced / consumed), cells };
}

/** De dónde sale y a dónde va la energía de un asentamiento (para la vista de Energía). */
export function energyBreakdown(p: Planet, research?: Record<TechId, number>): { sources: { id: string; value: number }[]; consumers: { id: string; value: number }[] } {
  const bonus = 1 + TECH_BONUS.energyPerLevel * (research?.ingenieria_energetica ?? 0);
  const sources: { id: string; value: number }[] = [];
  const consumers: { id: string; value: number }[] = [];
  for (const [id, lvl] of Object.entries(p.buildings) as [BuildingId, number][]) {
    if (lvl <= 0) continue;
    const d = BUILDINGS[id];
    if (d.energyOut) sources.push({ id, value: d.energyOut * curve(lvl) * bonus * intact(p, id) });
    if (d.energyUse) {
      const v = d.energyUse * curve(lvl) * energyShare(p, id) * biomeEnergy(p, id);
      if (v > 0) consumers.push({ id, value: v });
    }
  }
  let def = 0;
  for (const [id, n] of Object.entries(p.defenses ?? {})) def += (SHIP_CLASSES[id]?.energyUse ?? 0) * n;
  if (def > 0) consumers.push({ id: "defensas", value: def });
  for (const [id, n] of Object.entries(p.ships ?? {})) {
    const out = (SHIP_CLASSES[id]?.energyOut ?? 0) * n * bonus;
    if (out > 0) sources.push({ id, value: out });
  }
  const cells = energyBalance(p, research).cells ?? 0;
  if (cells > 0) consumers.push({ id: "cargador_celdas", value: cells });
  sources.sort((a, b) => b.value - a.value);
  consumers.sort((a, b) => b.value - a.value);
  return { sources, consumers };
}

/** Parte del consumo nominal de energía de un edificio que gasta según su ritmo (Planta de hélix y plantas de la industria). */
function energyShare(p: Planet, id: BuildingId): number {
  if (id === "planta_helix") return helixShare(p);
  if ((PLANTS as readonly string[]).includes(id)) return plantEnergyShare(p, id as PlantId);
  return 1;
}

/** Ritmo de la Planta de hélix (0..1). */
export const helixShare = (p: Planet) => Math.max(0, Math.min(100, p.helixPct ?? 100)) / 100;

/** Cambia el ritmo de la Planta de hélix (0 a 100 %). */
export function setHelixPct(state: GameState, planetId: string, pct: number, nowMs: number): boolean {
  advance(state, nowMs);
  const p = getPlanet(state, planetId);
  p.helixPct = Math.max(0, Math.min(100, Math.round(pct)));
  return true;
}

export interface Rates {
  /** Producción por hora de reloj real (ya incluye la velocidad de la partida). */
  perHour: Resources;
  /** Hélix refinado por hora (la Planta consume el helio-3 recién extraído: perHour.helio3 ya va neto). */
  helix: number;
  /** Baterías por hora: lo que carga la planta (positivo) o lo que se gasta en un déficit (negativo). */
  batteries: number;
  energy: EnergyBalance;
  /**
   * Fase 3: flujos de la industria (raros, Refinería y cadenas de producción).
   * Solo con la partida en el contexto; `perHour` ya descuenta lo que gastan.
   */
  industry?: IndustryFlows;
}

export function productionRates(p: Planet, ctx: EconomyContext | GameSpeed): Rates {
  const c: EconomyContext = typeof ctx === "number" ? { speed: ctx, research: {} as Record<TechId, number> } : ctx;
  const energy = energyBalance(p, c.research);
  const mining = 1 + TECH_BONUS.miningPerLevel * (c.research.mineria_profunda ?? 0);
  const kind = p.kind ?? "planeta";
  // Solo los planetas tienen producción pasiva; un puesto con el yacimiento agotado deja de extraer.
  const perHour = kind === "planeta" ? { ...PASSIVE_PRODUCTION } : emptyResources();
  const exhausted = p.deposit != null && p.deposit <= 0;
  const site = COLONIES.mineFactor[kind];
  for (const [id, lvl] of Object.entries(p.buildings) as [BuildingId, number][]) {
    if (lvl <= 0 || exhausted) continue;
    const d = BUILDINGS[id];
    if (d.produces) {
      const r = d.produces.resource;
      perHour[r] += d.produces.factor * curve(lvl) * energy.ratio * mining * MINE_BONUS * site * (1 + (p.bonus?.[r] ?? 0)) * intact(p, id) * biomeSpeed(p, id);
    }
  }
  // Mantenimiento sin pagar (puestos) y Fase 5: pasarse de la capacidad de mando.
  const penalty = c.state ? upkeepPenalty(c.state, p) * commandPenalty(c.state, p) : 1;
  for (const r of RESOURCES) perHour[r] *= c.speed * penalty;
  // Trueques con civilizaciones vecinas: das un recurso y recibes otro cada hora.
  applyDeals(c.state, p, perHour);
  // Planta de hélix: refina el helio-3 que sale del extractor y, si se activa, también el del tanque.
  // Con la partida en el contexto, la industria frena la planta si el almacén de hélix está lleno.
  let helix = 0;
  let use = 0;
  const pl = p.buildings.planta_helix ?? 0;
  if (pl > 0 && !exhausted && (c.state || (p.goods?.helix ?? 0) < helixCapacity(p))) {
    const cap = helixPlantCap(p, c) * energy.ratio * helixShare(p) * (c.state ? commandPenalty(c.state, p) : 1);
    const fresh = Math.max(0, perHour.helio3);
    use = Math.max(0, p.helixFromStock && p.resources.helio3 > 1e-6 ? cap : Math.min(cap, fresh));
    perHour.helio3 -= use;
    helix = use / helixRatioOn(p, c.research);
  }
  const batteries = energy.fromBattery ? -batteryDrainRate(energy, c.speed) : batteryChargeRate(p, energy, c.speed);
  if (!c.state) return { perHour, energy, helix, batteries };
  const industry = industryFlows(c.state, p, energy.ratio, perHour, helix);
  if (industry.helixPlant < 1) {
    perHour.helio3 += use * (1 - industry.helixPlant);
    helix *= industry.helixPlant;
  }
  for (const r of RESOURCES) perHour[r] -= industry.used[r] ?? 0;
  return { perHour, energy, helix, batteries, industry };
}

// ───────────────────────────── Pagar al empezar ─────────────────────────────
//
// Las colas son órdenes: se puede encolar sin tener los recursos. Cada cosa se
// paga cuando le llega el turno y hay con qué; si no, la cola espera (en orden
// de prioridad) y arranca sola en cuanto se juntan los recursos.

const EPS = 1e-6;

/** ¿Hay recursos para pagar `cost` ahora? */
export function canAfford(p: Planet, cost: Resources): boolean {
  return RESOURCES.every((r) => p.resources[r] + EPS >= cost[r]);
}

/** Lo que falta de cada recurso para pagar `cost` (vacío si alcanza). */
export function shortfall(p: Planet, cost: Resources): Partial<Resources> {
  const out: Partial<Resources> = {};
  for (const r of RESOURCES) if (p.resources[r] + EPS < cost[r]) out[r] = Math.ceil(cost[r] - p.resources[r]);
  return out;
}

export function payCost(p: Planet, cost: Resources) {
  for (const r of RESOURCES) p.resources[r] = Math.max(0, p.resources[r] - cost[r]);
}

/**
 * Cuándo se podrá pagar `cost` con la producción actual: `t` si ya alcanza,
 * Infinity si no llega nunca (no cabe en el almacén o no se produce).
 */
export function affordableAt(p: Planet, cost: Resources, ctx: EconomyContext, t: number): number {
  if (canAfford(p, cost)) return t;
  const h = hoursUntilAffordable(p, cost, ctx);
  return Number.isFinite(h) ? t + Math.max(1000, Math.ceil(h * HOUR)) : Infinity;
}

/**
 * Por qué una orden en espera no puede empezar todavía, para la interfaz.
 * null si ya se puede pagar.
 */
export interface Shortage {
  missing: Partial<Resources>;
  /** Milisegundos de reloj real hasta reunirlo con la producción actual (Infinity si nunca). */
  etaMs: number;
  /** Si no llega nunca: el recurso que no cabe en el almacén o que no se produce. */
  blocked?: { resource: ResourceId; why: "almacen" | "produccion" };
}

export function shortageOf(state: GameState, p: Planet, cost: Resources): Shortage | null {
  if (canAfford(p, cost)) return null;
  const missing = shortfall(p, cost);
  const ctx = ctxOf(state);
  const h = hoursUntilAffordable(p, cost, ctx);
  const out: Shortage = { missing, etaMs: Number.isFinite(h) ? Math.ceil(h * HOUR) : Infinity };
  if (!Number.isFinite(h)) {
    const cap = capacities(p);
    const rates = productionRates(p, ctx).perHour;
    const r = (Object.keys(missing) as ResourceId[]).find((x) => cost[x] > cap[x]);
    if (r) out.blocked = { resource: r, why: "almacen" };
    else {
      const z = (Object.keys(missing) as ResourceId[]).find((x) => rates[x] <= 0);
      if (z) out.blocked = { resource: z, why: "produccion" };
    }
  }
  return out;
}

/** Recalcula los niveles de destino de la cola de obras tras mover o quitar algo. */
export function renumberBuilds(p: Planet) {
  const seen: Partial<Record<BuildingId, number>> = {};
  for (const q of p.queue) {
    seen[q.building] = (seen[q.building] ?? 0) + 1;
    q.targetLevel = p.buildings[q.building] + seen[q.building]!;
  }
}

export function renumberResearch(state: GameState) {
  const seen: Partial<Record<TechId, number>> = {};
  for (const q of state.researchQueue) {
    seen[q.tech] = (seen[q.tech] ?? 0) + 1;
    q.targetLevel = state.research[q.tech] + seen[q.tech]!;
  }
}

/** Aplica todo lo que termina en el instante `t` y arranca lo siguiente de cada cola. */
function processEventsAt(state: GameState, t: number) {
  for (let guard = 0; guard < 1000; guard++) {
    let changed = false;
    for (const p of state.planets) {
      allocate(state, p, t);
      const head = p.queue[0];
      if (head?.finishAt != null && head.finishAt <= t) {
        p.buildings[head.building] = head.targetLevel;
        refreshFields(state, p);
        pushLog(state, { at: head.finishAt, type: "edificio_terminado", planetId: p.id, building: head.building, level: head.targetLevel });
        p.queue.shift();
        allocate(state, p, head.finishAt);
        changed = true;
      }
    }
    const r = state.researchQueue[0];
    if (r?.finishAt != null && r.finishAt <= t) {
      state.research[r.tech] = r.targetLevel;
      pushLog(state, { at: r.finishAt, type: "investigacion_terminada", tech: r.tech, level: r.targetLevel });
      state.researchQueue.shift();
      allocateAll(state, r.finishAt);
      changed = true;
    }
    if (processFleetEventsAt(state, t)) changed = true;
    if (processMarketAt(state, t)) changed = true;
    if (processWorldAt(state, t)) changed = true;
    if (!changed) return;
  }
}

function integrate(p: Planet, rates: Rates, dtMs: number) {
  const h = dtMs / HOUR;
  const cap = capacities(p);
  let mined = 0;
  for (const r of RESOURCES) {
    const cur = p.resources[r];
    // Gasto neto (la Planta de hélix tirando del tanque): baja aunque se pase del tope.
    if (rates.perHour[r] < 0) {
      p.resources[r] = Math.max(0, cur + rates.perHour[r] * h);
      continue;
    }
    // Si ya se superó la capacidad (botín, devoluciones) no se pierde nada, pero no se produce más.
    if (cur < cap[r]) {
      p.resources[r] = Math.min(cap[r], cur + rates.perHour[r] * h);
      mined += p.resources[r] - cur;
    }
  }
  if (p.deposit != null && p.deposit > 0) p.deposit = Math.max(0, p.deposit - mined);
}

/** Cuándo se agota el yacimiento de un puesto avanzado al ritmo actual (Infinity si no se agota). */
function depletionAt(p: Planet, rates: Rates, t: number): number {
  if (p.deposit == null || p.deposit <= 0) return Infinity;
  const perHour = rates.perHour.ferrita + rates.perHour.silicio + rates.perHour.helio3;
  return perHour > 0 ? t + (p.deposit / perHour) * HOUR : Infinity;
}

/**
 * Avanza la partida hasta `nowMs` (reloj real). Todo sigue funcionando sin
 * conexión: al volver basta con llamar a `advance` con la hora actual.
 */
export function advance(state: GameState, nowMs: number): GameState {
  const ctx = ctxOf(state);
  for (let guard = 0; guard < 1_000_000; guard++) {
    const t = state.now;
    processEventsAt(state, t);
    if (t >= nowMs) {
      // Fase 5b: memoria del nivel de poder (sube al momento, baja despacio).
      updatePower(state, t);
      return state;
    }

    let next = nowMs;
    for (const p of state.planets) {
      const f = p.queue[0]?.finishAt;
      if (f != null && f < next) next = f;
    }
    const rf = state.researchQueue[0]?.finishAt;
    if (rf != null && rf < next) next = rf;
    const ff = fleetNextEvent(state);
    if (ff < next) next = Math.max(t, ff);
    const mk = marketNextEvent(state);
    if (mk < next) next = Math.max(t, mk);
    const wd = worldNextEvent(state);
    if (wd < next) next = Math.max(t, wd);
    // Créditos: impuestos menos mantenimiento. Quedarse sin ellos cambia la producción de los puestos.
    const cr = creditRates(state);
    if (cr.net < 0 && state.credits > 0) {
      const zero = t + Math.ceil((state.credits / -cr.net) * HOUR);
      if (zero < next) next = Math.max(t + 1, zero);
    }
    // Una orden en espera arranca en cuanto se reúnen sus recursos: también es un suceso.
    for (const p of state.planets) {
      const w = blockingNeed(state, p);
      if (!w) continue;
      const at = affordableAt(p, w.cost, ctx, t);
      if (at > t && at < next) next = at;
    }

    const rates = state.planets.map((p) => productionRates(p, ctx));
    // Un yacimiento que se agota cambia la producción: es un suceso más.
    const depletion = state.planets.map((p, i) => depletionAt(p, rates[i]!, t));
    for (const d of depletion) if (d < next) next = Math.max(t, Math.ceil(d));
    // Unas baterías que se vacían (o un banco que se llena) cambian la energía: también es un suceso.
    state.planets.forEach((p, i) => {
      const e = batteryEmptyAt(p, rates[i]!.energy, t, state.speed);
      if (e < next) next = Math.max(t + 1, e);
      // Un depósito de celdas que se llena apaga el Cargador de celdas (deja de gastar energía).
      const cf = cellFullAt(p, rates[i]!.energy, t, state.speed);
      if (cf < next) next = Math.max(t + 1, cf);
      // Un tanque de helio-3 que se vacía (la planta tirando de lo guardado) cambia la producción.
      for (const r of RESOURCES) {
        const v = rates[i]!.perHour[r];
        if (v < 0 && p.resources[r] > 0) {
          const empty = t + Math.ceil((p.resources[r] / -v) * HOUR) + 1;
          if (empty < next) next = Math.max(t + 1, empty);
        }
      }
      // Un bien de la industria que se agota o se llena (también el hélix) cambia los flujos.
      const ind = rates[i]!.industry;
      if (ind) {
        const at = industryNextEvent(p, ind, t);
        if (at < next) next = Math.max(t + 1, at);
      }
    });
    state.planets.forEach((p, i) => {
      const before = p.deposit;
      integrate(p, rates[i]!, next - t);
      if (rates[i]!.industry) applyIndustry(p, rates[i]!.industry!, (next - t) / HOUR);
      stepBattery(p, rates[i]!.energy, (next - t) / HOUR, state.speed);
      refillDepot(p, (next - t) / HOUR, state.speed, cellChargeRate(p, rates[i]!.energy, state.speed));
      if (depletion[i]! <= next) p.deposit = 0;
      if (before != null && before > 0 && p.deposit === 0) pushLog(state, { at: next, type: "yacimiento_agotado", planetId: p.id });
    });
    if (cr.net !== 0) {
      const had = state.credits;
      state.credits = Math.max(0, state.credits + (cr.net * (next - t)) / HOUR);
      if (had > 0 && state.credits <= 1e-6) {
        state.credits = 0;
        pushLog(state, { at: next, type: "creditos_agotados" });
      }
    }
    state.now = next;
  }
  throw new Error("advance: demasiados sucesos en un solo avance");
}

export type BuildCheck = { ok: true; cost: Resources; level: number } | { ok: false; reason: string };

/** Nivel que alcanzaría el edificio con la próxima obra (cuenta lo que ya está en cola). */
export function nextLevel(p: Planet, building: BuildingId): number {
  return p.buildings[building] + p.queue.filter((q) => q.building === building).length + 1;
}

export function nextResearchLevel(state: GameState, tech: TechId): number {
  return state.research[tech] + state.researchQueue.filter((q) => q.tech === tech).length + 1;
}

function missingResources(p: Planet, cost: Resources): string | null {
  const names: Record<ResourceId, string> = { ferrita: "ferrita", silicio: "silicio", helio3: "helio-3" };
  for (const r of RESOURCES) {
    if (p.resources[r] + 1e-9 < cost[r]) return `Faltan ${Math.ceil(cost[r] - p.resources[r]).toLocaleString("es")} de ${names[r]}`;
  }
  return null;
}

/**
 * Un requisito para la interfaz: se muestran todos a la vez (cumplidos y no),
 * no solo el primero que falta.
 */
export interface Requirement {
  kind: "edificio" | "tecnologia" | "lugar" | "rasgo";
  /** Texto listo para mostrar ("Laboratorio 2", "Balística 3", "Atmósfera"). */
  label: string;
  ok: boolean;
  /** Edificio o tecnología al que se refiere (para ir a su tarjeta). */
  id?: string;
  /** Nivel que tienes y el que hace falta (edificios y tecnologías). */
  have?: number;
  need?: number;
}

const TRAIT_TEXT = { atmosfera: "atmósfera", agua: "agua líquida" } as const;

/** Todos los requisitos de un edificio, cumplidos o no (sin mirar recursos ni cola). */
export function buildingRequirements(p: Planet, building: BuildingId, research: Record<TechId, number>, state?: GameState): Requirement[] {
  const d = BUILDINGS[building];
  const out: Requirement[] = [];
  const place = placementLock(p, building, state);
  if (place) out.push({ kind: "lugar", label: place, ok: false });
  if (d.requiresTrait) {
    out.push({ kind: "rasgo", label: `Planeta con ${TRAIT_TEXT[d.requiresTrait]}`, ok: p.traits.includes(d.requiresTrait) });
  }
  for (const [req, lvl] of Object.entries(d.requires ?? {}) as [BuildingId, number][]) {
    // Lunas y puestos no tienen laboratorio: la investigación es de todo el imperio.
    if (req === "laboratorio" && (p.kind ?? "planeta") !== "planeta") continue;
    // En una luna o un puesto no se piden edificios que allí no se pueden construir
    // (su Fundición no necesita Fábrica de robots).
    if ((p.kind ?? "planeta") !== "planeta" && placementLock(p, req, state)) continue;
    const have = p.buildings[req] ?? 0;
    out.push({ kind: "edificio", id: req, label: `${BUILDINGS[req].name} ${lvl}`, ok: have >= lvl, have, need: lvl });
  }
  for (const [req, lvl] of Object.entries(d.requiresTech ?? {}) as [TechId, number][]) {
    const have = research[req] ?? 0;
    out.push({ kind: "tecnologia", id: req, label: `${TECHS[req].name} ${lvl}`, ok: have >= lvl, have, need: lvl });
  }
  if (building === "extractor_raros" && Object.keys(rareYieldOf(p.bodyType)).length === 0) {
    out.push({ kind: "lugar", label: "Este cuerpo no tiene recursos raros", ok: false });
  }
  if (building === "extractor_menas" && !biomeHasOre(p)) {
    out.push({ kind: "lugar", label: "Solo en planetas de bioma férrico, silíceo o equilibrado", ok: false });
  }
  out.push(...centerRequirements(p, building, state));
  const max = maxLevelOn(p, building);
  if (Number.isFinite(max)) {
    out.push({ kind: "lugar", label: `Hasta nivel ${max} en una luna ${MOON_SIZE_NAMES[moonSizeOf(p)]}`, ok: nextLevel(p, building) <= max });
  }
  // Fase 5b: el Alto Mando que abre el edificio, el tope de la era y, para el propio Alto Mando, sus hitos.
  out.push(...buildingEraRequirements(state, p, building, nextLevel(p, building)));
  return out;
}

/** El primer requisito que falta, como texto. */
function firstMissing(reqs: Requirement[]): string | null {
  const r = reqs.find((x) => !x.ok);
  if (!r) return null;
  if (r.kind === "edificio" || r.kind === "tecnologia") return `Requiere ${r.label}`;
  if (r.kind === "rasgo") return `El planeta necesita ${r.label.replace("Planeta con ", "")}`;
  return r.label;
}

/** Requisitos de un edificio (sin mirar recursos ni cola). null si se cumplen. */
export function buildingLock(p: Planet, building: BuildingId, research: Record<TechId, number>, state?: GameState): string | null {
  return firstMissing(buildingRequirements(p, building, research, state));
}

/** Opciones al encolar: `wait` deja encolar aunque falten recursos (se paga al empezar). */
export interface QueueOptions {
  wait?: boolean;
}

export function canBuild(
  p: Planet, building: BuildingId, research: Record<TechId, number> = {} as Record<TechId, number>, opts: QueueOptions = {}, state?: GameState,
): BuildCheck {
  const d = BUILDINGS[building];
  if (!d) return { ok: false, reason: `Edificio desconocido: ${building}` };
  if (p.queue.length >= MAX_QUEUE) return { ok: false, reason: "La cola de construcción está llena" };
  const lock = buildingLock(p, building, research, state);
  if (lock) return { ok: false, reason: lock };
  if (!isCenter(building) && !hasPlot(p, building) && usedFields(p) + (d.fields ?? 1) > p.fields) return { ok: false, reason: "No quedan casillas libres para un edificio nuevo (mejorar los que tienes no gasta casillas)" };
  const level = nextLevel(p, building);
  const cost = buildCost(building, level);
  const missing = opts.wait ? null : missingResources(p, cost) ?? goodsShort(p, buildGoods(building, level));
  if (missing) return { ok: false, reason: missing };
  const credits = buildCredits(building, level);
  if (!opts.wait && state && state.credits + 1e-6 < credits) return { ok: false, reason: `Faltan ${Math.ceil(credits - state.credits).toLocaleString("es")} créditos` };
  return { ok: true, cost, level };
}

/**
 * Encola una obra. Se paga cuando le toca empezar; con `wait` se puede
 * encolar aunque ahora falten recursos. Avanza primero el reloj hasta `nowMs`.
 */
export function enqueueBuild(state: GameState, planetId: string, building: BuildingId, nowMs: number, opts: QueueOptions = {}): BuildCheck {
  advance(state, nowMs);
  const p = getPlanet(state, planetId);
  const check = canBuild(p, building, state.research, opts, state);
  if (!check.ok) return check;
  p.queue.push({ building, targetLevel: check.level, paid: emptyResources(), startedAt: null, finishAt: null, prio: nextPrio(state) });
  allocate(state, p, state.now);
  return check;
}

export type QueueResult = { ok: true } | { ok: false; reason: string };

/**
 * Mueve un elemento de una cola de `from` a `to`. Lo que ya está en marcha no
 * se mueve ni se adelanta (cancelarlo sí se puede).
 */
export function moveInQueue<T>(list: T[], from: number, to: number, running: (x: T) => boolean): QueueResult {
  if (from < 0 || from >= list.length || to < 0 || to >= list.length) return { ok: false, reason: "Posición no válida" };
  if (from === to) return { ok: true };
  if (running(list[from]!)) return { ok: false, reason: "Ya está en marcha: no se puede mover" };
  if (to === 0 && running(list[0]!)) return { ok: false, reason: "No puede adelantar a lo que ya está en marcha" };
  const [item] = list.splice(from, 1);
  list.splice(to, 0, item!);
  return { ok: true };
}

/** Cambia la prioridad de una obra de la cola. */
export function moveBuild(state: GameState, planetId: string, from: number, to: number, nowMs: number): QueueResult {
  advance(state, nowMs);
  const p = getPlanet(state, planetId);
  const r = moveInQueue(p.queue, from, to, (q) => q.startedAt !== null);
  if (!r.ok) return r;
  reprioritize(p.queue);
  renumberBuilds(p);
  allocate(state, p, state.now);
  return r;
}

/** Quita cualquier obra de la cola. Si estaba en marcha se devuelve todo lo pagado. */
export function cancelBuild(state: GameState, planetId: string, index: number, nowMs: number): boolean {
  advance(state, nowMs);
  const p = getPlanet(state, planetId);
  const [item] = p.queue.splice(index, 1);
  if (!item) return false;
  for (const r of RESOURCES) p.resources[r] += item.paid[r];
  refundGoods(p, item);
  if (item.paidCredits) state.credits += item.paidCredits;
  renumberBuilds(p);
  allocate(state, p, state.now);
  return true;
}

/** Cancela la última obra de la cola y devuelve lo pagado. */
export function cancelLastBuild(state: GameState, planetId: string, nowMs: number): boolean {
  return cancelBuild(state, planetId, getPlanet(state, planetId).queue.length - 1, nowMs);
}

/** Todos los requisitos de una tecnología: laboratorio del planeta y tecnologías previas. */
export function techRequirements(state: GameState, planetId: string, tech: TechId): Requirement[] {
  const d = TECHS[tech];
  const p = getPlanet(state, planetId);
  const lab = p.buildings.laboratorio ?? 0;
  const out: Requirement[] = [{ kind: "edificio", id: "laboratorio", label: `${BUILDINGS.laboratorio.name} ${d.lab}`, ok: lab >= d.lab, have: lab, need: d.lab }];
  for (const [req, lvl] of Object.entries(d.requires ?? {}) as [TechId, number][]) {
    const have = state.research[req] ?? 0;
    out.push({ kind: "tecnologia", id: req, label: `${TECHS[req].name} ${lvl}`, ok: have >= lvl, have, need: lvl });
  }
  out.push(...techEraRequirements(state, tech, nextResearchLevel(state, tech)));
  return out;
}

/** Requisitos de una tecnología (laboratorio y tecnologías previas). null si se cumplen. */
export function techLock(state: GameState, planetId: string, tech: TechId): string | null {
  const d = TECHS[tech];
  const p = getPlanet(state, planetId);
  if (p.buildings.laboratorio < d.lab) return d.lab === 1 ? "Requiere un laboratorio" : `Requiere Laboratorio ${d.lab}`;
  return firstMissing(techRequirements(state, planetId, tech));
}

export function canResearch(state: GameState, planetId: string, tech: TechId, opts: QueueOptions = {}): BuildCheck {
  if (!TECHS[tech]) return { ok: false, reason: `Tecnología desconocida: ${tech}` };
  if (state.researchQueue.length >= MAX_RESEARCH_QUEUE) return { ok: false, reason: "La cola de investigación está llena" };
  const lock = techLock(state, planetId, tech);
  if (lock) return { ok: false, reason: lock };
  const level = nextResearchLevel(state, tech);
  const cost = researchCost(tech, level);
  const missing = opts.wait ? null : missingResources(getPlanet(state, planetId), cost) ?? goodsShort(getPlanet(state, planetId), researchGoods(tech, level));
  if (missing) return { ok: false, reason: missing };
  return { ok: true, cost, level };
}

/** Encola una investigación que pagará el planeta `planetId` cuando le toque empezar. */
export function enqueueResearch(state: GameState, planetId: string, tech: TechId, nowMs: number, opts: QueueOptions = {}): BuildCheck {
  advance(state, nowMs);
  const check = canResearch(state, planetId, tech, opts);
  if (!check.ok) return check;
  state.researchQueue.push({ tech, targetLevel: check.level, planetId, paid: emptyResources(), startedAt: null, finishAt: null, prio: nextPrio(state) });
  allocateAll(state, state.now);
  return check;
}

/** Cambia la prioridad de una investigación de la cola. */
export function moveResearch(state: GameState, from: number, to: number, nowMs: number): QueueResult {
  advance(state, nowMs);
  const r = moveInQueue(state.researchQueue, from, to, (q) => q.startedAt !== null);
  if (!r.ok) return r;
  reprioritize(state.researchQueue);
  renumberResearch(state);
  allocateAll(state, state.now);
  return r;
}

/** Quita cualquier investigación de la cola. Si estaba en marcha se devuelve todo lo pagado. */
export function cancelResearch(state: GameState, index: number, nowMs: number): boolean {
  advance(state, nowMs);
  const [item] = state.researchQueue.splice(index, 1);
  if (!item) return false;
  const p = getPlanet(state, item.planetId);
  for (const r of RESOURCES) p.resources[r] += item.paid[r];
  refundGoods(p, item);
  renumberResearch(state);
  allocateAll(state, state.now);
  return true;
}

/** Cancela la última investigación de la cola y devuelve lo pagado. */
export function cancelLastResearch(state: GameState, nowMs: number): boolean {
  return cancelResearch(state, state.researchQueue.length - 1, nowMs);
}

/** Horas que faltan para poder pagar `cost` con la producción actual (Infinity si nunca). */
export function hoursUntilAffordable(p: Planet, cost: Resources, ctx: EconomyContext | GameSpeed): number {
  const { perHour } = productionRates(p, ctx);
  const cap = capacities(p);
  let worst = 0;
  for (const r of RESOURCES as ResourceId[]) {
    const missing = cost[r] - p.resources[r];
    if (missing <= 0) continue;
    if (cost[r] > cap[r] || perHour[r] <= 0) return Infinity;
    worst = Math.max(worst, missing / perHour[r]);
  }
  return worst;
}

export { emptyResources };
