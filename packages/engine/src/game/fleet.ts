/**
 * Flotas de la fase 2: fabricación de naves y defensas, reparación, límites
 * de flota, misiones con tiempo de viaje (ataque, espionaje y reciclaje),
 * nidos piratas que crecen, reaparecen y lanzan incursiones, e informes de
 * batalla. `advance` (economy.ts) llama a `fleetNextEvent` y
 * `processFleetEventsAt`, así que todo funciona igual sin conexión.
 */
import { RESOURCES, type Resources } from "../data/buildings";
import { GOODS, MUNITION_LINE, TRADE, rareYieldOf, type GoodId, type Goods } from "../data/goods";
import { addGoods, addStock, goodsTotal, stockOf } from "./industry";
import { aboardOf, depotOf, dockSupply, fitNewShip, fleetSupplyCapacity, spendAboard, spendDepot, storeSupply, supplyForDeparture } from "./army";
import { SUPPLY_IDS, emptySupplies, type Supplies } from "../data/weapons";
import { routeLanded, stationById, stationCoords, tradeAtStation, missionLoad } from "./market";
import {
  DEFENSE_REBUILD, FACILITY_NAMES, MAX_PRODUCTION_QUEUE, PRODUCTION_BY_ID, REPAIR_COST_FRACTION, SATELLITE_LOSSES, UNIT_TIME_DIVISOR,
  type FacilityId, FACILITIES, isAmmoLot, unitBaseCost,
} from "../data/production";
import { AMMO_BY_LOT, AMMO_BY_TYPE, AMMO_LOT } from "../data/ammo";
import type { Doctrine } from "../data/terrain";
import {
  ammoStored, armyNextEvent, battleXp, classCount, crewOf, diluteCrew, fleetAmmoCapacity, garrisonOfficer, giveCrewXp,
  giveOfficerXp, magazineCapacity, officerBusy, officerNc, processArmyAt, releaseOfficer, usesAmmoType,
} from "./army";
import { PIRATE_TIERS, PIRATES } from "../data/pirates";
import { TECHS, TECH_BONUS, type TechId } from "../data/research";
import { SHIP_CLASSES } from "../data/ships";
import { COMBAT, resolveBattle } from "../combat/battle";
import type { BattleResult, FleetInput, ShipGroupInput, SideInput, SideResult } from "../combat/types";
import { createRng } from "../rng";
import { advance, energyBalance, moveInQueue, type QueueOptions, type QueueResult } from "./economy";
import { allocate, nextPrio, reprioritize } from "./orders";
import {
  COLONIES, SETTLEMENT_NAMES, canHostFleet, colonyCheck, dockCanRepair, foundSettlement, habitability, isExplored, outpostCheck, ownerOf,
  payTerraformTick, systemAt, terraformCheck, terraformTickMs,
} from "./colonies";
import { bodyKey, findBody, region, regionOf, systemKey, type Security } from "../data/universe";
import type { Requirement } from "./economy";
import {
  MAX_REPORTS, getPlanet, pushLog,
  type BattleReport, type Coords, type DamagedShip, type GameState, type MiningStance, type Mission, type MissionKind, type MissionTarget,
  type PirateNest, type Planet, type ProductionItem, type TradeOrders,
} from "./state";

const HOUR = 3_600_000;
const ZERO = (): Resources => ({ ferrita: 0, silicio: 0, helio3: 0 });
const add = (a: Record<string, number>, id: string, n: number) => {
  a[id] = (a[id] ?? 0) + n;
  if (a[id] <= 0) delete a[id];
};
const count = (r: Record<string, number>) => Object.values(r).reduce((a, n) => a + n, 0);

export type FleetCheck<T = undefined> = ({ ok: true } & (T extends undefined ? object : { value: T })) | { ok: false; reason: string };

// ───────────────────────────── Fabricación ─────────────────────────────

/** Horas por unidad: (Fe + Si) / (2500 · (1 + nivel)), con la velocidad y la energía. */
export function unitTimeMs(unitId: string, facilityLevel: number, speed: number, energyRatio = 1): number {
  const c = unitBaseCost(unitId);
  const hours = (c.ferrita + c.silicio) / (UNIT_TIME_DIVISOR * (1 + facilityLevel));
  return Math.max(1000, Math.round((hours * HOUR) / speed / Math.max(0.05, energyRatio)));
}

/** Reparar tarda la mitad que fabricar, en proporción al casco perdido. */
export function repairTimeMs(unitId: string, hull: number, facilityLevel: number, speed: number, energyRatio = 1): number {
  return Math.max(1000, Math.round(unitTimeMs(unitId, facilityLevel, speed, energyRatio) * 0.5 * (1 - hull)));
}

export function repairCost(unitId: string, hull: number): Resources {
  const c = SHIP_CLASSES[unitId]!.cost;
  const k = REPAIR_COST_FRACTION * (1 - hull);
  return { ferrita: Math.ceil(c.ferrita * k), silicio: Math.ceil(c.silicio * k), helio3: Math.ceil(c.helio3 * k) };
}

const facilityOf = (unitId: string): FacilityId => PRODUCTION_BY_ID[unitId]!.facility;
const isDefense = (unitId: string) => facilityOf(unitId) === "centro_defensa";

/** Todos los requisitos de una unidad (instalación y tecnologías), cumplidos o no. */
export function productionRequirements(p: Planet, unitId: string, research: Record<TechId, number>): Requirement[] {
  const d = PRODUCTION_BY_ID[unitId];
  if (!d) return [{ kind: "lugar", label: `Unidad desconocida: ${unitId}`, ok: false }];
  const lvl = p.buildings[d.facility] ?? 0;
  const out: Requirement[] = [{ kind: "edificio", label: `${FACILITY_NAMES[d.facility]} ${d.level}`, ok: lvl >= d.level, have: lvl, need: d.level }];
  for (const [t, n] of Object.entries(d.tech) as [TechId, number][]) {
    const have = research[t] ?? 0;
    out.push({ kind: "tecnologia", label: `${TECHS[t].name} ${n}`, ok: have >= n, have, need: n });
  }
  return out;
}

/** Requisitos de una unidad (instalación y tecnologías). null si se cumplen. */
export function productionLock(p: Planet, unitId: string, research: Record<TechId, number>): string | null {
  const d = PRODUCTION_BY_ID[unitId];
  if (!d) return `Unidad desconocida: ${unitId}`;
  const lvl = p.buildings[d.facility];
  if (lvl < d.level) return lvl === 0 && d.level === 1 ? `Requiere ${FACILITY_NAMES[d.facility]}` : `Requiere ${FACILITY_NAMES[d.facility]} ${d.level}`;
  const miss = productionRequirements(p, unitId, research).find((r) => !r.ok);
  return miss ? `Requiere ${miss.label}` : null;
}

function missing(p: Planet, cost: Resources): string | null {
  const names = { ferrita: "ferrita", silicio: "silicio", helio3: "helio-3" } as const;
  for (const r of RESOURCES) {
    if (p.resources[r] + 1e-9 < cost[r]) return `Faltan ${Math.ceil(cost[r] - p.resources[r]).toLocaleString("es")} de ${names[r]}`;
  }
  return null;
}

export function unitCost(unitId: string, n = 1): Resources {
  const c = unitBaseCost(unitId);
  return { ferrita: c.ferrita * n, silicio: c.silicio * n, helio3: c.helio3 * n };
}

/** ¿Se pueden encargar `n` unidades? Devuelve el coste total. Con `wait`, aunque ahora falten recursos. */
export function canProduce(state: GameState, planetId: string, unitId: string, n: number, opts: QueueOptions = {}): FleetCheck<Resources> {
  const p = getPlanet(state, planetId);
  if (!Number.isInteger(n) || n < 1) return { ok: false, reason: "Cantidad no válida" };
  const lock = productionLock(p, unitId, state.research);
  if (lock) return { ok: false, reason: lock };
  if (p.production[facilityOf(unitId)].length >= MAX_PRODUCTION_QUEUE) return { ok: false, reason: "La cola de la instalación está llena" };
  const max = PRODUCTION_BY_ID[unitId]!.maxPerPlanet;
  if (max != null) {
    const queued = p.production[facilityOf(unitId)].filter((q) => q.unitId === unitId).reduce((a, q) => a + q.count - q.done, 0);
    if ((p.defenses[unitId] ?? 0) + queued + n > max) return { ok: false, reason: `Solo puede haber ${max} por planeta` };
  }
  if (isAmmoLot(unitId)) {
    const room = magazineCapacity(p) - ammoStored(p, true);
    if (n * AMMO_LOT > room) return { ok: false, reason: `El polvorín está lleno: caben ${Math.max(0, Math.floor(room / AMMO_LOT))} lotes más` };
  }
  const cost = unitCost(unitId, n);
  const m = opts.wait ? null : missing(p, cost);
  if (m) return { ok: false, reason: m };
  return { ok: true, value: cost };
}

/** Cuántas unidades se pueden pagar ahora mismo. */
export function maxAffordable(p: Planet, unitId: string): number {
  const c = unitBaseCost(unitId);
  let n = Infinity;
  for (const r of RESOURCES) if (c[r] > 0) n = Math.min(n, Math.floor(p.resources[r] / c[r]));
  return Number.isFinite(n) ? n : 0;
}

/** Lo que tarda la unidad en curso de una orden. */
export function productionStepMs(state: GameState, p: Planet, f: FacilityId, item: ProductionItem): number {
  const ratio = energyBalance(p, state.research).ratio;
  if (item.kind === "reparacion") return repairTimeMs(item.unitId, item.hulls?.[item.done] ?? 0, p.buildings[f], state.speed, ratio);
  return unitTimeMs(item.unitId, p.buildings[f], state.speed, ratio);
}

/** Lo que cuesta la próxima unidad de una orden (una nave nueva o una reparación). */
export function nextUnitCost(item: ProductionItem): Resources {
  if (item.kind === "reparacion") return repairCost(item.unitId, item.hulls?.[item.done] ?? 0);
  return unitCost(item.unitId, 1);
}

/** Unidades ya pagadas de una orden (las partidas antiguas pagaban todo al encargar). */
export const fundedUnits = (item: ProductionItem) => item.funded ?? item.count;

/** Lo que queda por pagar de una orden. */
export function unpaidCost(item: ProductionItem): Resources {
  const out = ZERO();
  if (item.kind === "reparacion") {
    for (const hull of item.hulls?.slice(fundedUnits(item)) ?? []) {
      const c = repairCost(item.unitId, hull);
      for (const r of RESOURCES) out[r] += c[r];
    }
    return out;
  }
  return unitCost(item.unitId, Math.max(0, item.count - fundedUnits(item)));
}

/** Encarga `n` naves o defensas. Cada unidad se paga al empezar a fabricarla. */
export function enqueueProduction(state: GameState, planetId: string, unitId: string, n: number, nowMs: number, opts: QueueOptions = {}): FleetCheck<Resources> {
  advance(state, nowMs);
  const check = canProduce(state, planetId, unitId, n, opts);
  if (!check.ok) return check;
  const p = getPlanet(state, planetId);
  const f = facilityOf(unitId);
  p.production[f].push({ kind: "unidad", unitId, count: n, done: 0, funded: 0, paid: ZERO(), unitMs: null, startedAt: null, nextAt: null, prio: nextPrio(state) });
  allocate(state, p, state.now);
  return check;
}

/** Coste de reparar todas las naves dañadas de una clase. */
export function repairQuote(p: Planet, unitId: string): { count: number; cost: Resources } {
  const cost = ZERO();
  let n = 0;
  for (const d of p.damaged) {
    if (d.id !== unitId) continue;
    n++;
    const c = repairCost(unitId, d.hull);
    for (const r of RESOURCES) cost[r] += c[r];
  }
  return { count: n, cost };
}

/** Dónde se repara una nave en ese asentamiento: su astillero, o el dique lunar si es una luna que puede. */
export function repairFacility(p: Planet, unitId: string): FacilityId | undefined {
  if (p.kind === "luna") return dockCanRepair(p, unitId) || (p.buildings.dique_lunar ?? 0) > 0 ? "dique_lunar" : undefined;
  return PRODUCTION_BY_ID[unitId]?.facility;
}

/**
 * Manda al astillero todas las naves dañadas de una clase (no pueden volar
 * mientras esperan o se reparan). Cada reparación se paga al empezarla.
 */
export function enqueueRepair(state: GameState, planetId: string, unitId: string, nowMs: number, opts: QueueOptions = {}): FleetCheck<Resources> {
  advance(state, nowMs);
  const p = getPlanet(state, planetId);
  const f = repairFacility(p, unitId);
  if (!f || f === "centro_defensa") return { ok: false, reason: "Esa unidad no se repara en un astillero" };
  if (p.buildings[f] < 1) return { ok: false, reason: `Requiere ${FACILITY_NAMES[f]}` };
  if (f === "dique_lunar" && !dockCanRepair(p, unitId))
    return { ok: false, reason: "El dique lunar repara cazas y fragatas desde el nivel 2, y destructores y cruceros desde el 4 en lunas medianas o grandes" };
  if (p.production[f].length >= MAX_PRODUCTION_QUEUE) return { ok: false, reason: "La cola de la instalación está llena" };
  const q = repairQuote(p, unitId);
  if (q.count === 0) return { ok: false, reason: "No hay naves dañadas de esa clase" };
  const m = opts.wait ? null : missing(p, q.cost);
  if (m) return { ok: false, reason: m };
  const hulls = p.damaged.filter((d) => d.id === unitId).map((d) => d.hull).sort((a, b) => b - a);
  p.damaged = p.damaged.filter((d) => d.id !== unitId);
  p.production[f].push({
    kind: "reparacion", unitId, count: hulls.length, done: 0, funded: 0, hulls, paid: ZERO(), unitMs: null, startedAt: null, nextAt: null, prio: nextPrio(state),
  });
  allocate(state, p, state.now);
  return { ok: true, value: q.cost };
}

/** Cambia la prioridad de una orden en la cola de una instalación. */
export function moveProduction(state: GameState, planetId: string, f: FacilityId, from: number, to: number, nowMs: number): QueueResult {
  advance(state, nowMs);
  const p = getPlanet(state, planetId);
  const r = moveInQueue(p.production[f], from, to, (q) => q.nextAt !== null);
  if (r.ok) {
    reprioritize(p.production[f]);
    allocate(state, p, state.now);
  }
  return r;
}

/**
 * Quita cualquier orden de una instalación: devuelve lo pagado de las
 * unidades que no se llegaron a terminar, y las naves por reparar vuelven dañadas.
 */
export function cancelProduction(state: GameState, planetId: string, f: FacilityId, index: number, nowMs: number): boolean {
  advance(state, nowMs);
  const p = getPlanet(state, planetId);
  const [item] = p.production[f].splice(index, 1);
  if (!item) return false;
  const funded = fundedUnits(item);
  if (funded > 0) {
    const left = Math.max(0, funded - item.done) / funded;
    for (const r of RESOURCES) p.resources[r] += Math.floor(item.paid[r] * left);
  }
  if (item.kind === "reparacion") {
    for (const hull of item.hulls?.slice(item.done) ?? []) p.damaged.push({ id: item.unitId, hull });
  }
  allocate(state, p, state.now);
  return true;
}

/** Cancela la última orden de una instalación: devuelve lo que falta por hacer. */
export function cancelLastProduction(state: GameState, planetId: string, f: FacilityId, nowMs: number): boolean {
  return cancelProduction(state, planetId, f, getPlanet(state, planetId).production[f].length - 1, nowMs);
}

function processProduction(state: GameState, p: Planet, t: number): boolean {
  let changed = false;
  for (const f of FACILITIES) {
    allocate(state, p, t);
    const head = p.production[f][0];
    if (!head || head.nextAt == null || head.nextAt > t) continue;
    const at = head.nextAt;
    head.done++;
    if (isAmmoLot(head.unitId)) add(p.ammo, AMMO_BY_LOT[head.unitId]!.type, AMMO_LOT);
    else if (isDefense(head.unitId)) add(p.defenses, head.unitId, 1);
    else {
      // Una nave nueva entra con reclutas: diluye la experiencia del grupo (las reparadas no).
      if (head.kind === "unidad") diluteCrew(state, p, head.unitId, 1);
      add(p.ships, head.unitId, 1);
      if (head.kind === "unidad") fitNewShip(p, head.unitId); // sale armada con lo que haya en el depósito
    }
    changed = true;
    head.nextAt = null;
    if (head.done >= head.count) {
      pushLog(state, { at, type: "produccion_terminada", planetId: p.id, unitId: head.unitId, count: head.count, repair: head.kind === "reparacion" });
      p.production[f].shift();
    }
    allocate(state, p, at);
  }
  return changed;
}

// ───────────────────────────── Límites de flota ─────────────────────────────

export interface FleetLimits {
  /** Cazas por escuadrón (cada escuadrón ocupa un puesto militar). */
  squadron: number;
  /** Puestos militares: una fragata o un escuadrón de cazas. */
  military: number;
  /** Puestos de apoyo: cargueros y recicladores (las sondas no cuentan). */
  support: number;
  /** Misiones de ataque a la vez. */
  attackMissions: number;
}

/**
 * Límites por hitos (documento: "Crecer de escuadrón a armada"). Los hitos de
 * los astilleros grandes piden Logística de flota (pequeño 5: 1, mediano: 2,
 * orbital: 3); sin ella, 2 puestos militares menos por nivel que falte.
 */
export function fleetLimits(p: Planet, research?: Record<TechId, number>): FleetLimits {
  const h = p.buildings.hangar;
  const a = p.buildings.astillero_pequeno;
  const m = p.buildings.astillero_mediano ?? 0;
  const o = p.buildings.astillero_orbital ?? 0;
  let military = 2 + (h >= 3 ? 1 : 0) + (a >= 1 ? 1 : 0) + (h >= 5 && a >= 3 ? 2 : 0);
  let support = (a >= 1 ? 1 : 0) + (a >= 3 ? 1 : 0);
  let attackMissions = 1;
  let logisticsNeeded = 0;
  if (a >= 5) [military, support, attackMissions, logisticsNeeded] = [Math.max(military, 10), Math.max(support, 3), 2, 1];
  if (m >= 1) [military, support, attackMissions, logisticsNeeded] = [15, 4, 3, 2];
  if (o >= 1) [military, support, attackMissions, logisticsNeeded] = [20, 6, 4, 3];
  const logistics = research?.logistica_flota ?? 0;
  if (research && logisticsNeeded > logistics) military = Math.max(6, military - 2 * (logisticsNeeded - logistics));
  return { squadron: Math.min(12, 5 + h), military, support, attackMissions };
}

const isFighter = (id: string) => SHIP_CLASSES[id]!.tags.includes("caza");
/** Nave minera: lleva torretas, pero cuenta como apoyo y no sirve para atacar. */
export const isMiner = (id: string) => !!SHIP_CLASSES[id]?.mining;
/** Nave de guerra: combate en la línea y no es minera. */
export const isWarship = (id: string) => !!SHIP_CLASSES[id]?.combatant && !SHIP_CLASSES[id]?.immobile && !isMiner(id) && !SHIP_CLASSES[id]?.civil;
const isSupport = (id: string) => (isMiner(id) || !SHIP_CLASSES[id]!.combatant || !!SHIP_CLASSES[id]!.civil) && !SHIP_CLASSES[id]!.immobile && id !== "sonda";
/** Nave logística (suministros de munición, combustible y víveres). */
export const isLogistics = (id: string) => !!SHIP_CLASSES[id]?.logistics;

/** Puestos que ocuparía un grupo de naves. */
export function fleetPositions(p: Planet, ships: Record<string, number>): { military: number; support: number } {
  const sq = fleetLimits(p).squadron;
  let military = 0;
  let support = 0;
  for (const [id, n] of Object.entries(ships)) {
    if (n <= 0) continue;
    if (isSupport(id)) support += n;
    else if (isFighter(id)) military += Math.ceil(n / sq);
    else if (SHIP_CLASSES[id]!.combatant) military += n;
  }
  return { military, support };
}

// ───────────────────────────── Viajes ─────────────────────────────

/** Distancia como en OGame. */
export function distance(a: Coords, b: Coords): number {
  if (a.galaxy !== b.galaxy) return 20_000 * Math.abs(a.galaxy - b.galaxy);
  if (a.system !== b.system) return 2700 + 95 * Math.abs(a.system - b.system);
  if (a.position !== b.position) return 1000 + 5 * Math.abs(a.position - b.position);
  return 5;
}

const DRIVE_TECH = { combustion: "propulsion_combustion", fusion: "motor_fusion", plasma: "impulso_plasma" } as const;

/** Velocidad de una nave con la tecnología de su motor. */
export function shipSpeed(id: string, research?: Record<TechId, number>): number {
  const c = SHIP_CLASSES[id]!;
  return c.speed * (1 + TECH_BONUS.speedPerLevel * (research?.[DRIVE_TECH[c.drive ?? "combustion"]] ?? 0));
}

/** Velocidad de la flota: la de la nave más lenta, con la propulsión investigada. */
export function fleetSpeed(ships: Record<string, number>, research?: Record<TechId, number>): number {
  const ids = Object.keys(ships).filter((id) => (ships[id] ?? 0) > 0);
  if (ids.length === 0) return 0;
  return Math.min(...ids.map((id) => shipSpeed(id, research)));
}

/**
 * Distancia que cuenta para el viaje: el Salto hiperespacial acorta la que hay
 * entre galaxias (un 10 % por nivel, hasta un 60 %).
 */
export function travelDistance(a: Coords, b: Coords, research?: Record<TechId, number>): number {
  const d = distance(a, b);
  if (a.galaxy === b.galaxy) return d;
  const cut = Math.min(TECH_BONUS.hyperjumpMax, TECH_BONUS.hyperjumpPerLevel * (research?.salto_hiperespacial ?? 0));
  return Math.round(d * (1 - cut));
}

/** Velocidad del viaje: la de la flota, y la Navegación warp la sube fuera del sistema. */
export function travelSpeed(ships: Record<string, number>, a: Coords, b: Coords, research?: Record<TechId, number>): number {
  const v = fleetSpeed(ships, research);
  const outside = a.galaxy !== b.galaxy || a.system !== b.system;
  return outside ? v * (1 + TECH_BONUS.warpPerLevel * (research?.navegacion_warp ?? 0)) : v;
}

/** Viaje de ida entre dos puntos: distancia, tiempo y velocidad, con la tecnología del jugador. */
export function legOf(state: GameState, ships: Record<string, number>, a: Coords, b: Coords): { distance: number; ms: number } {
  const d = travelDistance(a, b, state.research);
  return { distance: d, ms: travelTimeMs(d, travelSpeed(ships, a, b, state.research), state.speed) };
}

/** Tiempo de ida en ms (OGame: 10 + 3500 · √(10 · distancia / velocidad) segundos). */
export function travelTimeMs(dist: number, speed: number, gameSpeed: number): number {
  if (speed <= 0) return Infinity;
  return Math.round(((10 + 3500 * Math.sqrt((10 * dist) / speed)) * 1000) / gameSpeed);
}

/** Helio-3 del viaje de ida y vuelta (la Eficiencia de combustible lo rebaja). */
export function fuelCost(ships: Record<string, number>, dist: number, research?: Record<TechId, number>): number {
  let f = 0;
  for (const [id, n] of Object.entries(ships)) f += n * (SHIP_CLASSES[id]!.fuel ?? 0) * (dist / 1000);
  const saving = Math.min(TECH_BONUS.fuelSavingMax, TECH_BONUS.fuelSavingPerLevel * (research?.eficiencia_combustible ?? 0));
  return Math.max(1, Math.ceil(f * (1 - saving)));
}

export function cargoCapacity(ships: Record<string, number>, damaged: DamagedShip[] = []): number {
  let c = 0;
  for (const [id, n] of Object.entries(ships)) c += n * (SHIP_CLASSES[id]!.cargo ?? 0);
  for (const d of damaged) c += SHIP_CLASSES[d.id]!.cargo ?? 0;
  return c;
}

export function targetCoords(state: GameState, target: MissionTarget): Coords {
  if (target.type === "estacion") {
    const st = stationById(state, target.stationId);
    return st ? stationCoords(st) : { ...state.planets[0]!.coords };
  }
  if (target.type === "nido") return state.nests.find((n) => n.id === target.nestId)!.coords;
  if (target.type === "orbita") return getPlanet(state, target.planetId).coords;
  if (target.type === "sistema") return { ...target.coords, position: 8 };
  const body = findBody(systemAt(state, target.coords), target.body);
  return { galaxy: target.coords.galaxy, system: target.coords.system, position: body?.position ?? target.coords.position };
}

export function targetName(state: GameState, target: MissionTarget): string {
  if (target.type === "estacion") return stationById(state, target.stationId)?.name ?? "Mercado";
  if (target.type === "nido") return state.nests.find((n) => n.id === target.nestId)?.name ?? "Nido";
  if (target.type === "orbita") return `Órbita de ${getPlanet(state, target.planetId).name}`;
  const sys = systemAt(state, target.coords);
  if (target.type === "sistema") return `Sistema ${sys.name} [${sys.galaxy}:${sys.system}]`;
  return findBody(sys, target.body)?.name ?? target.body;
}

const MISSION_NAMES: Record<MissionKind, string> = {
  ataque: "Ataque", espionaje: "Espionaje", reciclaje: "Reciclaje", exploracion: "Exploración",
  colonizacion: "Colonización", puesto: "Puesto avanzado", terraformacion: "Terraformación",
  mineria: "Minería", despliegue: "Despliegue", transporte: "Transporte", comercio: "Comercio",
};

/** Cuándo ocurre lo próximo de una misión. */
const missionTime = (m: Mission) => (m.phase === "ida" ? m.arriveAt : m.phase === "vuelta" ? m.returnAt : m.tickAt ?? Infinity);

/** Órdenes de una flota. */
export interface FleetOrders {
  officerId?: number | null;
  doctrine?: Doctrine;
  /** Munición especial para las armas cinéticas ("estandar" por defecto). */
  ammo?: string;
  /** Cargas de munición especial que se cargan (por defecto, todas las que caben y haya). */
  ammoCharges?: number;
  /** Helio-3 que se carga en los tanques (por defecto, justo lo del viaje de ida y vuelta). */
  fuel?: number;
  /** Asentamiento propio al que vuelve la flota (planeta, o luna con dique). */
  returnTo?: string;
  /** Minería: qué hacer si aparecen piratas. */
  stance?: MiningStance;
  /** Transporte, despliegue y comercio: recursos que lleva. */
  cargo?: Resources;
  /** Transporte, despliegue y comercio: bienes (raros y refinados) que lleva. */
  goods?: Goods;
  /** Comercio: qué vender y qué comprar al llegar. */
  trade?: TradeOrders;
}

export interface MissionPlan {
  /** Cargas de munición especial que se cargan. */
  ammoCharges: number;
  /** Munición a bordo de las naves elegidas, por línea, y lo que cabe. */
  supply: Supplies;
  supplyCap: Supplies;
  /** Alguna línea va por debajo de la mitad. */
  supplyLow: boolean;
  /** Cargas que caben en las naves (todas las líneas). */
  ammoCapacity: number;
  ships: Record<string, number>;
  /** Cuántas de las naves elegidas van dañadas. */
  damaged: DamagedShip[];
  distance: number;
  travelMs: number;
  /** Viaje de vuelta (al planeta de salida o a `returnTo`). */
  backMs: number;
  /** Helio-3 que se carga (se paga al salir; lo que sobre vuelve al atracar). */
  fuel: number;
  /** Lo que gasta el viaje de ida y vuelta, solo la ida, y lo que cabe en los tanques. */
  fuelNeed: number;
  fuelOneWay: number;
  tank: number;
  /** Con lo cargado no llega para volver: la vuelta irá a la deriva. */
  drift: boolean;
  /** Cuánto aguanta la flota lejos de casa (víveres y repuestos), en ms de reloj real. */
  autonomyMs: number;
  cargo: number;
  /** Minería: extracción por hora, bodega de mena y tiempo hasta llenarla. */
  mining?: { perHour: number; hold: number; fillMs: number; security: Security; pirateChance: number; escorts: number };
}

/** Naves que puede llevar cada misión (las demás no se ofrecen). */
export function missionAllows(kind: MissionKind, id: string): boolean {
  const c = SHIP_CLASSES[id];
  if (!c || c.immobile) return false;
  switch (kind) {
    case "ataque":
      return isWarship(id) || id === "carguero_ligero" || isLogistics(id);
    case "espionaje":
    case "exploracion":
      return id === "sonda";
    case "reciclaje":
      return id === "reciclador" || id === "carguero_ligero";
    case "colonizacion":
    case "puesto":
      return id === "colonizadora";
    case "terraformacion":
      return id === "terraformadora";
    case "mineria":
      return isMiner(id) || isWarship(id) || id === "carguero_ligero" || isLogistics(id);
    case "transporte":
      return (!c.combatant || !!c.civil) && (c.cargo ?? 0) > 0 && id !== "colonizadora";
    case "despliegue":
      return true;
    case "comercio":
      return !isMiner(id) && id !== "sonda" && id !== "colonizadora" && id !== "terraformadora" && ((c.cargo ?? 0) > 0 || isWarship(id));
  }
}

/** Cómo de peligrosas son las regiones para una flota minera: probabilidad de que aparezcan piratas. */
export const MINING = {
  pirateChance: { alta: 0.12, baja: 0.4, sin_ley: 0.7 } as Record<Security, number>,
  /** Si se pierde la batalla, los piratas se llevan esta parte de la mena. */
  lootOnDefeat: 0.5,
  /** Reparto base de la mena (asteroides y el resto de cuerpos). */
  mixAsteroid: { ferrita: 0.6, silicio: 0.35, helio3: 0.05 } as Resources,
  mixBody: { ferrita: 0.5, silicio: 0.35, helio3: 0.15 } as Resources,
};

const securityAt = (state: GameState, c: Coords): Security =>
  region(state.seed, c.galaxy, regionOf(c.system), state.planets[0]!.coords).security;

/** Extracción y bodega de mena de un grupo de naves. */
export function miningCapacity(state: GameState, ships: Record<string, number>, damaged: DamagedShip[] = []): { perHour: number; hold: number } {
  const rate = 1 + TECH_BONUS.miningRatePerLevel * (state.research.laseres_extraccion ?? 0);
  const holdK = 1 + TECH_BONUS.miningHoldPerLevel * (state.research.bodegas_mineras ?? 0);
  let perHour = 0;
  let hold = 0;
  const one = (id: string, n: number) => {
    const c = SHIP_CLASSES[id]!;
    if (c.mining) {
      perHour += n * c.mining.rate * rate * state.speed;
      hold += n * c.mining.hold * holdK;
    } else if (!c.combatant) hold += n * (c.cargo ?? 0); // cargueros: más bodega, más tiempo minando
  };
  for (const [id, n] of Object.entries(ships)) one(id, n);
  for (const d of damaged) one(d.id, 1);
  return { perHour, hold: Math.floor(hold) };
}

/** Reparto de la mena de un cuerpo según su tipo y sus bonos. */
export function miningMix(state: GameState, c: Coords, bodyId: string): Resources {
  const body = findBody(systemAt(state, c), bodyId);
  const base = body?.kind === "asteroide" ? MINING.mixAsteroid : MINING.mixBody;
  const w = ZERO();
  let total = 0;
  for (const r of RESOURCES) {
    w[r] = base[r] * (1 + 3 * (body?.bonus?.[r] ?? 0));
    total += w[r];
  }
  for (const r of RESOURCES) w[r] = total > 0 ? w[r] / total : 0;
  return w;
}

/** Comprueba una misión sin enviarla (para la interfaz). */
export function planMission(
  state: GameState, planetId: string, kind: MissionKind, target: MissionTarget, ships: Record<string, number>, orders: FleetOrders = {},
): FleetCheck<MissionPlan> {
  const p = getPlanet(state, planetId);
  const chosen: Record<string, number> = {};
  for (const [id, n] of Object.entries(ships)) if (n > 0) chosen[id] = Math.floor(n);
  if (count(chosen) === 0) return { ok: false, reason: "Elige al menos una nave" };

  // Disponibles: primero las sanas, después las dañadas con más casco.
  const damaged: DamagedShip[] = [];
  for (const [id, n] of Object.entries(chosen)) {
    const cls = SHIP_CLASSES[id];
    if (!cls || cls.immobile) return { ok: false, reason: "Esa unidad no puede salir del planeta" };
    const healthy = p.ships[id] ?? 0;
    const hurt = p.damaged.filter((d) => d.id === id).sort((a, b) => b.hull - a.hull);
    if (n > healthy + hurt.length) return { ok: false, reason: `No tienes ${n} ${cls.name.toLowerCase()}` };
    damaged.push(...hurt.slice(0, Math.max(0, n - healthy)));
  }

  if (kind === "espionaje" && Object.keys(chosen).some((id) => id !== "sonda")) return { ok: false, reason: "En espionaje solo van sondas" };
  if (kind === "reciclaje" && (!chosen.reciclador || Object.keys(chosen).some((id) => SHIP_CLASSES[id]!.combatant)))
    return { ok: false, reason: "Para reciclar hacen falta recicladores (y ninguna nave de combate)" };
  if (kind === "ataque" && !Object.keys(chosen).some(isWarship)) return { ok: false, reason: "Un ataque necesita naves de combate" };
  if (kind === "ataque" && Object.keys(chosen).some(isMiner)) return { ok: false, reason: "Las naves mineras no van a atacar: mándalas a minar" };
  for (const id of Object.keys(chosen)) {
    if (!missionAllows(kind, id)) return { ok: false, reason: `${SHIP_CLASSES[id]!.name} no puede ir en esta misión` };
  }

  let dest: Planet | undefined;
  let mining: MissionPlan["mining"];
  if (kind === "exploracion") {
    if (target.type !== "sistema") return { ok: false, reason: "Se explora un sistema" };
    if (isExplored(state, target.coords)) return { ok: false, reason: "Ese sistema ya está explorado" };
  } else if (kind === "colonizacion" || kind === "puesto" || kind === "terraformacion") {
    if (target.type !== "cuerpo") return { ok: false, reason: "Elige un planeta, una luna o un asteroide" };
    const need = kind === "terraformacion" ? "terraformadora" : "colonizadora";
    if (!chosen[need]) return { ok: false, reason: `Hace falta una ${SHIP_CLASSES[need]!.name.toLowerCase()}` };
    if (!isExplored(state, target.coords)) return { ok: false, reason: "Explora antes el sistema con una sonda" };
    const check = kind === "colonizacion" ? colonyCheck(state, target.coords, target.body) : kind === "puesto" ? outpostCheck(state, target.coords, target.body) : terraformCheck(state, target.coords, target.body);
    if (!check.ok) return check;
    const busy = state.missions.some((m) => m.kind === kind && m.target.type === "cuerpo" && m.target.body === target.body && m.target.coords.galaxy === target.coords.galaxy && m.target.coords.system === target.coords.system);
    if (busy) return { ok: false, reason: "Ya hay una nave tuya de camino a ese cuerpo" };
  } else if (kind === "mineria") {
    if (target.type !== "cuerpo") return { ok: false, reason: "Elige un asteroide, una luna o un planeta" };
    if (!Object.keys(chosen).some(isMiner)) return { ok: false, reason: "Hace falta al menos una nave minera" };
    if (!isExplored(state, target.coords)) return { ok: false, reason: "Explora antes el sistema con una sonda" };
    const body = findBody(systemAt(state, target.coords), target.body);
    if (!body) return { ok: false, reason: "Ese cuerpo no existe" };
    if (ownerOf(state, target.coords, target.body)) return { ok: false, reason: "Ya es tuyo: sus minas lo explotan" };
  } else if (kind === "despliegue" || kind === "transporte") {
    if (target.type !== "orbita") return { ok: false, reason: "Elige uno de tus asentamientos" };
    dest = state.planets.find((x) => x.id === target.planetId);
    if (!dest) return { ok: false, reason: "Ese asentamiento no existe" };
    if (dest.id === p.id) return { ok: false, reason: "La flota ya está ahí" };
    if (kind === "despliegue" && !canHostFleet(dest))
      return { ok: false, reason: dest.kind === "luna" ? "La luna necesita un dique lunar para recibir flotas" : "Un puesto avanzado no puede recibir flotas" };
  } else if (kind === "comercio") {
    if (target.type !== "estacion") return { ok: false, reason: "Elige un mercado o un centro de Vanguardia" };
    if (!stationById(state, target.stationId)) return { ok: false, reason: "Ese mercado no existe" };
    if ((state.research.comercio ?? 0) < 1) return { ok: false, reason: "Investiga Comercio interestelar 1" };
  } else if (target.type === "sistema" || target.type === "cuerpo" || target.type === "estacion") {
    return { ok: false, reason: "Misión no válida para ese destino" };
  } else if (target.type === "nido") {
    const nest = state.nests.find((n) => n.id === target.nestId);
    if (!nest) return { ok: false, reason: "Ese nido no existe" };
    if (kind !== "reciclaje" && nest.destroyedAt !== null) return { ok: false, reason: "El nido está destruido" };
    if (kind === "reciclaje" && nest.debris.ferrita + nest.debris.silicio <= 0) return { ok: false, reason: "No hay escombros allí" };
  } else {
    if (kind !== "reciclaje") return { ok: false, reason: "Solo se puede reciclar la órbita de un planeta" };
    const tp = state.planets.find((x) => x.id === (target as { planetId: string }).planetId);
    if (!tp || tp.debris.ferrita + tp.debris.silicio <= 0) return { ok: false, reason: "No hay escombros en esa órbita" };
  }

  if (orders.officerId != null) {
    const o = state.officers.find((x) => x.id === orders.officerId);
    if (!o) return { ok: false, reason: "Ese oficial no existe" };
    if (o.planetId !== planetId) return { ok: false, reason: `${o.name} tiene su base en otro planeta` };
    if (officerBusy(state, o)) return { ok: false, reason: `${o.name} está ocupado` };
  }

  // Munición: la que llevan a bordo las naves elegidas y, si se elige, la especial del polvorín.
  const armed = kind === "ataque" || kind === "mineria" || kind === "despliegue";
  const supplyCap = fleetSupplyCapacity(chosen, damaged);
  const supply = supplyForDeparture(p, chosen, damaged);
  const supplyLow = SUPPLY_IDS.some((l) => supplyCap[l] > 0 && supply[l] < supplyCap[l] / 2);
  const ammoCapacity = SUPPLY_IDS.reduce((a, l) => a + supplyCap[l], 0);
  let ammoCharges = 0;
  if (armed && orders.ammo && orders.ammo !== "estandar") {
    if (!AMMO_BY_TYPE[orders.ammo]) return { ok: false, reason: "Munición desconocida" };
    const have = Math.floor(p.ammo?.[orders.ammo] ?? 0);
    const room = fleetAmmoCapacity(chosen, [], orders.ammo); // solo las armas de su familia
    ammoCharges = Math.floor(orders.ammoCharges ?? Math.min(room, have));
    if (ammoCharges < 0) return { ok: false, reason: "Cantidad de munición no válida" };
    if (ammoCapacity > 0 && have === 0) return { ok: false, reason: "No hay munición de ese tipo en el polvorín" };
    if (!Object.keys(chosen).some((id) => usesAmmoType(id, orders.ammo!))) return { ok: false, reason: "Ninguna nave de la flota usa esa munición" };
    if (ammoCharges > have) return { ok: false, reason: `Faltan ${ammoCharges - have} cargas de esa munición en el polvorín` };
    if (ammoCharges > room) return { ok: false, reason: `En las armas que la usan caben ${room} cargas` };
  }

  if (kind === "ataque" || kind === "mineria") {
    const lim = fleetLimits(p, state.research);
    const pos = fleetPositions(p, chosen);
    if (pos.military > lim.military)
      return { ok: false, reason: `Demasiadas naves de combate: ${pos.military} puestos de ${lim.military} (escuadrones de ${lim.squadron} cazas)` };
    if (kind === "ataque" && pos.support > lim.support)
      return { ok: false, reason: lim.support === 0 ? "Hace falta el astillero pequeño para llevar cargueros" : `Demasiadas naves de apoyo: ${pos.support} de ${lim.support}` };
  }
  if (kind === "ataque") {
    const lim = fleetLimits(p, state.research);
    const active = state.missions.filter((m) => m.kind === "ataque" && m.planetId === planetId).length;
    if (active >= lim.attackMissions) return { ok: false, reason: "Ya hay una misión de ataque en marcha" };
  }

  // Vuelta: al planeta de salida o a otro asentamiento propio que pueda recibir la flota.
  let home: Planet = p;
  if (orders.returnTo && orders.returnTo !== p.id && kind !== "despliegue" && kind !== "colonizacion" && kind !== "puesto") {
    const r = state.planets.find((x) => x.id === orders.returnTo);
    if (!r) return { ok: false, reason: "Ese asentamiento no existe" };
    if (!canHostFleet(r)) return { ok: false, reason: r.kind === "luna" ? "Para volver a una luna hace falta un dique lunar" : "Un puesto avanzado no puede recibir flotas" };
    home = r;
  }

  const to = targetCoords(state, target);
  const leg = legOf(state, chosen, p.coords, to);
  const back = legOf(state, chosen, to, home.coords);
  // Combustible: lo justo para ida y vuelta, o lo que se elija entre la ida y lo que cabe en los tanques.
  const fuelNeed = fuelCost(chosen, (leg.distance + (kind === "despliegue" ? 0 : back.distance)) / 2, state.research);
  const fuelOneWay = kind === "despliegue" ? fuelNeed : fuelCost(chosen, leg.distance / 2, state.research);
  const tank = fuelTank(chosen, damaged);
  const fuel = Math.floor(orders.fuel ?? Math.min(tank, fuelNeed));
  if (!(fuel >= 0)) return { ok: false, reason: "Combustible no válido" };
  if (fuelOneWay > tank) return { ok: false, reason: `Demasiado lejos: la ida gasta ${fuelOneWay.toLocaleString("es")} de helio-3 y en los tanques caben ${tank.toLocaleString("es")}` };
  if (fuel < fuelOneWay) return { ok: false, reason: `No llega: la ida necesita ${fuelOneWay.toLocaleString("es")} de helio-3` };
  if (fuel > tank) return { ok: false, reason: `En los tanques caben ${tank.toLocaleString("es")} de helio-3` };
  const drift = fuel < fuelNeed;
  const healthy: Record<string, number> = {};
  for (const [id, n] of Object.entries(chosen)) {
    const h = n - damaged.filter((d) => d.id === id).length;
    if (h > 0) healthy[id] = h;
  }
  const cargo = cargoCapacity(healthy, damaged);

  const load = orders.cargo ?? ZERO();
  const goodsLoad = orders.goods ?? {};
  const loadTotal = load.ferrita + load.silicio + load.helio3 + goodsTotal(goodsLoad);
  if (loadTotal > 0) {
    if (kind !== "transporte" && kind !== "despliegue" && kind !== "comercio") return { ok: false, reason: "Esta misión no lleva carga" };
    if (RESOURCES.some((r) => load[r] < 0) || GOODS.some((g) => (goodsLoad[g] ?? 0) < 0)) return { ok: false, reason: "Carga no válida" };
    if (loadTotal > cargo) return { ok: false, reason: `La bodega es de ${cargo.toLocaleString("es")}` };
    for (const r of RESOURCES) {
      const need = load[r] + (r === "helio3" ? fuel : 0);
      if (p.resources[r] + 1e-9 < need) return { ok: false, reason: `No hay tanto ${r === "helio3" ? "helio-3" : r} (con el combustible)` };
    }
    for (const g of GOODS) {
      if ((goodsLoad[g] ?? 0) > stockOf(p, g) + 1e-9) return { ok: false, reason: g === "municion" ? "No hay tanta munición en el depósito" : "No hay tantos bienes en el asentamiento" };
    }
  }
  if (kind === "transporte" && loadTotal <= 0) return { ok: false, reason: "Elige qué llevar" };
  if (kind === "comercio" && cargo <= 0) return { ok: false, reason: "Un convoy necesita bodega: lleva cargueros" };
  if (p.resources.helio3 + 1e-9 < fuel) return { ok: false, reason: `Faltan ${Math.ceil(fuel - p.resources.helio3)} de helio-3 para el viaje` };

  if (kind === "mineria" && target.type === "cuerpo") {
    const cap = miningCapacity(state, healthy, damaged);
    const security = securityAt(state, target.coords);
    mining = {
      ...cap, fillMs: cap.perHour > 0 ? Math.round((cap.hold / cap.perHour) * HOUR) : Infinity, security,
      pirateChance: MINING.pirateChance[security], escorts: Object.keys(chosen).filter(isWarship).reduce((a, id) => a + chosen[id]!, 0),
    };
    if (mining.hold <= 0) return { ok: false, reason: "Sin bodega de mena" };
  }

  return {
    ok: true,
    value: {
      ships: healthy, damaged, distance: leg.distance, travelMs: leg.ms,
      backMs: kind === "despliegue" ? 0 : drift ? driftMs(back.ms, fuel, fuelOneWay, fuelNeed) : back.ms,
      fuel, fuelNeed, fuelOneWay, tank, drift, cargo, autonomyMs: fleetAutonomyMs(state, chosen, damaged), ammoCharges, supply, supplyCap, supplyLow, ammoCapacity, mining,
    },
  };
}

/** Envía una flota. Las naves salen del planeta y el helio-3 se paga al salir. */
export function sendMission(
  state: GameState, planetId: string, kind: MissionKind, target: MissionTarget, ships: Record<string, number>, nowMs: number,
  orders: FleetOrders = {},
): FleetCheck<Mission> {
  advance(state, nowMs);
  return launchMission(state, planetId, kind, target, ships, orders);
}

/** Envía una flota en el instante actual de la partida (sin mover el reloj: rutas automáticas). */
export function launchMission(
  state: GameState, planetId: string, kind: MissionKind, target: MissionTarget, ships: Record<string, number>, orders: FleetOrders = {},
): FleetCheck<Mission> {
  const plan = planMission(state, planetId, kind, target, ships, orders);
  if (!plan.ok) return plan;
  const p = getPlanet(state, planetId);
  const v = plan.value;
  for (const [id, n] of Object.entries(v.ships)) add(p.ships, id, -n);
  for (const d of v.damaged) p.damaged.splice(p.damaged.indexOf(d), 1);
  p.resources.helio3 -= v.fuel;
  const cargo = ZERO();
  const carries = kind === "transporte" || kind === "despliegue" || kind === "comercio";
  if (orders.cargo && carries) {
    for (const r of RESOURCES) {
      cargo[r] = Math.floor(orders.cargo[r]);
      p.resources[r] -= cargo[r];
    }
  }
  let goods: Goods | undefined;
  if (orders.goods && carries) {
    for (const g of GOODS) {
      const n = Math.floor(orders.goods[g] ?? 0);
      if (n <= 0) continue;
      goods ??= {};
      goods[g] = n;
      addStock(p, g, -n);
    }
  }
  const m: Mission = {
    id: state.nextId++, kind, planetId, target, ships: { ...v.ships }, damaged: v.damaged.map((d) => ({ ...d })), cargo,
    departAt: state.now, arriveAt: state.now + v.travelMs, returnAt: state.now + v.travelMs + v.backMs, phase: "ida",
  };
  if (orders.returnTo && orders.returnTo !== planetId && kind !== "despliegue") m.returnTo = orders.returnTo;
  if (goods) m.goods = goods;
  if (kind === "comercio") m.trade = { sellAll: orders.trade?.sellAll ?? true, buy: { ...(orders.trade?.buy ?? {}) } };
  if (kind === "ataque") {
    m.doctrine = orders.doctrine ?? "asalto";
    m.officerId = orders.officerId ?? null;
  }
  if (kind === "despliegue" && orders.officerId != null) m.officerId = orders.officerId;
  if (kind === "mineria") m.mining = {
    perHour: v.mining!.perHour, hold: v.mining!.hold, since: m.arriveAt, banked: 0, mix: ZERO(), pirateAt: null,
    stance: orders.stance ?? "huir", fullAt: Infinity,
  };
  if (v.ammoCharges > 0 && orders.ammo) {
    m.ammo = orders.ammo;
    m.ammoLoaded = v.ammoCharges;
    add(p.ammo, orders.ammo, -v.ammoCharges);
  }
  // La munición de las naves sale con ellas.
  const aboard = aboardOf(p);
  for (const l of SUPPLY_IDS) aboard[l] = Math.max(0, aboard[l] - v.supply[l]);
  m.loaded = { ...v.supply };
  m.fuelLoaded = v.fuel;
  if (Number.isFinite(v.autonomyMs)) m.suppliedUntil = state.now + v.autonomyMs;
  m.fuelNeed = v.fuelNeed;
  if (v.drift && v.backMs > 0) m.drift = driftMs(1e6, v.fuel, v.fuelOneWay, v.fuelNeed) / 1e6;
  if (m.officerId != null) state.officers.find((o) => o.id === m.officerId)!.missionId = m.id;
  state.missions.push(m);
  return { ok: true, value: m };
}

/** Mena que lleva extraída una flota minera en el instante `t`. */
export function minedSoFar(m: Mission, t: number): number {
  const x = m.mining;
  if (!x || m.phase !== "orbita") return x?.banked ?? 0;
  return Math.min(x.hold, x.banked + (x.perHour * Math.max(0, t - x.since)) / HOUR);
}

/** Guarda en la bodega la mena extraída hasta `t` (repartida por recursos). */
function bankOre(m: Mission, t: number) {
  const x = m.mining!;
  const total = Math.floor(minedSoFar(m, t));
  for (const r of RESOURCES) m.cargo[r] = Math.floor(total * x.mix[r]);
  if (x.rare) {
    const g: Goods = {};
    for (const [id, f] of Object.entries(x.rare) as [GoodId, number][]) {
      const n = Math.floor(total * f);
      if (n > 0) g[id] = n;
    }
    m.goods = g;
  }
  x.banked = total;
  x.since = t;
}

/** Hace volver una flota que todavía va de camino (tarda lo mismo que lleva volado). */
export function recallMission(state: GameState, missionId: number, nowMs: number): boolean {
  advance(state, nowMs);
  const m = state.missions.find((x) => x.id === missionId);
  if (!m || m.phase === "vuelta") return false;
  if (m.phase === "ida") {
    m.returnAt = state.now + (state.now - m.departAt);
    delete m.returnTo; // vuelve por donde vino
  } else {
    if (m.kind === "mineria") bankOre(m, state.now);
    m.returnAt = state.now + backLegMs(state, m);
  }
  m.phase = "vuelta";
  m.legStart = state.now;
  m.tickAt = null;
  return true;
}

/** Duración del viaje de vuelta desde el destino (a la deriva, más lenta). */
function backLegMs(state: GameState, m: Mission): number {
  const home = getPlanet(state, m.returnTo ?? m.planetId);
  const all: Record<string, number> = { ...m.ships };
  for (const d of m.damaged) all[d.id] = (all[d.id] ?? 0) + 1;
  if (count(all) === 0) return 0;
  const ms = legOf(state, all, targetCoords(state, m.target), home.coords).ms;
  return m.drift ? Math.round(ms * m.drift) : ms;
}

/** Factor de lentitud del tramo que se hace a la deriva (sin helio-3). */
export const DRIFT_SLOWDOWN = 4;

/**
 * Vuelta con poco combustible: el tramo que cubre el helio-3 que queda va a
 * velocidad normal y el resto, a la deriva, `DRIFT_SLOWDOWN` veces más lento.
 */
export function driftMs(backMs: number, fuel: number, oneWay: number, need: number): number {
  const backNeed = need - oneWay;
  if (backNeed <= 0 || fuel >= need) return backMs;
  const covered = Math.max(0, Math.min(1, (fuel - oneWay) / backNeed));
  return Math.round(backMs * (covered + (1 - covered) * DRIFT_SLOWDOWN));
}

/** Helio-3 que cabe en los tanques de una flota. */
export function fuelTank(ships: Record<string, number>, damaged: { id: string }[] = []): number {
  let f = 0;
  let extra = 0;
  for (const [id, n] of Object.entries(ships)) {
    f += n * (SHIP_CLASSES[id]?.fuel ?? 0);
    extra += n * (SHIP_CLASSES[id]?.logistics?.fuel ?? 0);
  }
  for (const d of damaged) {
    f += SHIP_CLASSES[d.id]?.fuel ?? 0;
    extra += SHIP_CLASSES[d.id]?.logistics?.fuel ?? 0;
  }
  return Math.ceil(f * FUEL_TANK_KM + extra);
}

/** Lo que rinden las naves cuando la flota se queda sin víveres ni repuestos. */
export const OUT_OF_SUPPLY_EFFICIENCY = 0.7;

/**
 * Autonomía de una flota en días de juego: los días de suministro que lleva
 * cada nave más los víveres de las naves logísticas, repartidos entre todas.
 */
export function fleetAutonomyDays(ships: Record<string, number>, damaged: { id: string }[] = []): number {
  let stock = 0;
  let n = 0;
  const one = (id: string, k: number) => {
    const c = SHIP_CLASSES[id];
    if (!c) return;
    stock += k * (c.supplyDays + (c.logistics?.provisions ?? 0));
    n += k;
  };
  for (const [id, k] of Object.entries(ships)) if (k > 0) one(id, k);
  for (const d of damaged) one(d.id, 1);
  return n > 0 ? stock / n : Infinity;
}

/** Autonomía en ms de reloj real (los días de juego van a la velocidad del universo). */
export const fleetAutonomyMs = (state: GameState, ships: Record<string, number>, damaged: { id: string }[] = []) =>
  Math.round((fleetAutonomyDays(ships, damaged) * 24 * HOUR) / state.speed);

/** ¿Se quedó la flota sin suministros en el instante `t`? */
export const outOfSupply = (m: Mission, t: number) => m.suppliedUntil !== undefined && t > m.suppliedUntil;

/** Los tanques llevan el helio-3 de unos 60 000 km de viaje (ida y vuelta a unas tres galaxias). */
export const FUEL_TANK_KM = 60;

// ───────────────────────────── Batallas ─────────────────────────────

/** Munición especial con la que disparan las armas de su familia en la próxima batalla. */
export function missionAmmoType(m: Mission): string | undefined {
  return m.ammo && m.ammo !== "estandar" && (m.ammoLoaded ?? 0) > 0 ? m.ammo : undefined;
}

/** La flota de una misión para el combate, con su munición a bordo (y sin víveres, rinde menos). */
function missionFleet(m: Mission, p: Planet, name: string, commander: { level: number; stars: number }, doctrine: Doctrine, t: number): FleetInput {
  return {
    name: outOfSupply(m, t) ? `${name} (sin suministros)` : name, commander, doctrine, groups: groups(m.ships, m.damaged, crewFn(p), missionAmmoType(m)),
    supply: m.loaded ?? emptySupplies(), specialCharges: m.ammoLoaded ?? 0,
    efficiency: outOfSupply(m, t) ? OUT_OF_SUPPLY_EFFICIENCY : undefined,
  };
}

/** Gasta la munición que disparó la flota de una misión (la primera de su bando) y dice cuánta. */
function burnAmmo(m: Mission, side: SideResult, index = 0): NonNullable<BattleReport["ammoUsed"]> | undefined {
  const u = side.fleetUsed?.[index];
  if (!u) return undefined;
  const loaded = (m.loaded ??= emptySupplies());
  for (const l of SUPPLY_IDS) loaded[l] = Math.max(0, loaded[l] - u.supply[l]);
  m.ammoLoaded = Math.max(0, (m.ammoLoaded ?? 0) - u.special);
  const basic = SUPPLY_IDS.reduce((a, l) => a + u.supply[l], 0);
  return {
    shots: side.kineticShots ?? 0, basic, special: u.special, type: u.special > 0 ? m.ammo : undefined,
    lines: { ...u.supply }, left: { ...loaded }, planetId: m.planetId,
  };
}

export function playerBonus(research: Record<TechId, number>): NonNullable<SideInput["bonus"]> {
  const w = TECH_BONUS.weaponPerLevel;
  const r = (t: TechId) => research[t] ?? 0;
  const st = TECH_BONUS.shieldTypePerLevel;
  const ion = TECH_BONUS.ionicAllPerLevel * r("escudos_ionicos");
  return {
    damage: {
      cinetico: w * (r("balistica") + r("canones_riel")),
      explosivo: w * (r("coheteria") + r("torpedos")),
      termico: w * (r("laseres") + r("plasma")),
      em: w * r("ionica"),
    },
    shield: TECH_BONUS.shieldPerLevel * r("escudos") + ion,
    shieldByType: { reactivo: st * r("escudos_reactivos"), disipador: st * r("escudos_disipadores"), ionico: st * r("escudos_ionicos") },
    defenseShield: TECH_BONUS.planetaryShieldPerLevel * r("escudos_planetarios"),
    hull: TECH_BONUS.compositeHullPerLevel * r("materiales_compuestos") + TECH_BONUS.alloyHullPerLevel * r("aleaciones_avanzadas"),
    vsDefense: TECH_BONUS.bombardPerLevel * r("bombardeo_orbital"),
  };
}

/** Grupos para el combate. `crew` da la tripulación de cada clase; `ammo`, la munición de las armas cinéticas. */
function groups(
  ships: Record<string, number>, damaged: DamagedShip[], crew: number | ((id: string) => { level: number; stars: number }), ammo?: string,
): ShipGroupInput[] {
  const pilots = (id: string) => (typeof crew === "number" ? { level: crew, stars: 0 } : crew(id));
  const out: ShipGroupInput[] = [];
  for (const [id, n] of Object.entries(ships)) if (n > 0) out.push({ classId: id, count: n, pilots: pilots(id), ammo });
  for (const d of damaged) out.push({ classId: d.id, count: 1, pilots: pilots(d.id), hullFraction: d.hull, ammo });
  return out;
}

const crewFn = (p: Planet) => (id: string) => {
  const e = crewOf(p, id);
  return { level: e.level, stars: e.stars };
};

/** Experiencia para las tripulaciones que sobreviven y para el oficial. */
function awardXp(state: GameState, p: Planet, side: BattleResult["atacante"], enemy: BattleResult["atacante"], outcome: "victoria" | "empate" | "derrota", t: number, officerId?: number | null) {
  const xp = battleXp(side.startPoints, enemy.startPoints, outcome);
  if (xp <= 0) return;
  for (const [id, c] of Object.entries(side.byClass)) if (c.survived + c.disabled > 0) giveCrewXp(state, p, id, xp, t);
  const o = officerId != null ? state.officers.find((x) => x.id === officerId) : undefined;
  if (o) {
    o.battles++;
    if (outcome === "victoria") o.victories++;
    giveOfficerXp(state, o, xp, t);
  }
}

/** Supervivientes de un lado: sanas por clase y lista de dañadas. */
function survivors(side: BattleResult["atacante"]): { ships: Record<string, number>; damaged: DamagedShip[] } {
  const ships: Record<string, number> = {};
  for (const [id, c] of Object.entries(side.byClass)) {
    const alive = c.survived + c.disabled;
    if (alive > 0) ships[id] = alive;
  }
  const damaged: DamagedShip[] = [];
  for (const d of side.damaged) {
    add(ships, d.classId, -1);
    damaged.push({ id: d.classId, hull: d.hullFraction });
  }
  return { ships, damaged };
}

function battleSeed(state: GameState, salt: number): number {
  return (state.seed ^ Math.imul(salt + 1, 0x9e3779b1) ^ 0x2545f491) >>> 0;
}

function addReport(state: GameState, r: Omit<BattleReport, "id" | "read">): BattleReport {
  const report: BattleReport = { ...r, id: state.nextId++, read: false };
  state.reports.push(report);
  const au = r.ammoUsed;
  if (au?.lines && au.planetId) {
    const home = state.planets.find((x) => x.id === au.planetId);
    if (home) home.lastSupply = { at: r.at, reportId: report.id, used: { ...au.lines }, special: au.special, specialType: au.type };
  }
  if (state.reports.length > MAX_REPORTS) state.reports.splice(0, state.reports.length - MAX_REPORTS);
  if (r.battle) pushLog(state, { at: r.at, type: "batalla", reportId: report.id, title: r.title, outcome: r.outcome });
  else pushLog(state, { at: r.at, type: "informe", reportId: report.id, title: r.title });
  return report;
}

/** Borra un informe. */
export function deleteReport(state: GameState, reportId: number): boolean {
  const i = state.reports.findIndex((r) => r.id === reportId);
  if (i < 0) return false;
  state.reports.splice(i, 1);
  return true;
}

/** Borra todos los informes leídos (o todos). Devuelve cuántos. */
export function deleteReports(state: GameState, which: "leidos" | "todos"): number {
  const before = state.reports.length;
  state.reports = which === "todos" ? [] : state.reports.filter((r) => !r.read);
  return before - state.reports.length;
}

const tierOf = (nest: PirateNest) => PIRATE_TIERS[nest.tier - 1]!;

function nestFleet(nest: PirateNest, doctrine: FleetInput["doctrine"], ships: Record<string, number>, withDefenses: boolean): SideInput {
  const t = tierOf(nest);
  const fleets: FleetInput[] = [
    { name: `Piratas de ${nest.name}`, commander: { level: t.commander, stars: 0 }, doctrine, groups: groups(ships, [], t.pilots) },
  ];
  if (withDefenses && count(nest.defenses) > 0)
    fleets.push({ name: "Defensas del nido", commander: { level: t.commander, stars: 0 }, doctrine, groups: groups(nest.defenses, [], t.pilots) });
  return { name: nest.name, fleets: fleets.filter((f) => f.groups.length > 0) };
}

/** Defensas destruidas que se reconstruyen solas (70 %). */
function rebuildDefenses(rng: ReturnType<typeof createRng>, side: BattleResult["defensor"], before: Record<string, number>) {
  const after: Record<string, number> = {};
  const rebuilt: Record<string, number> = {};
  for (const id of Object.keys(before)) {
    const c = side.byClass[id];
    if (!c) continue;
    after[id] = c.survived + c.disabled;
    let r = 0;
    for (let i = 0; i < c.destroyed + c.lostInRetreat; i++) if (rng.chance(DEFENSE_REBUILD)) r++;
    if (r > 0) {
      rebuilt[id] = r;
      after[id] += r;
    }
    if (after[id] === 0) delete after[id];
  }
  return { after, rebuilt };
}

function takeLoot(from: Resources, fraction: number, capacity: number): Resources {
  const want = { ferrita: Math.floor(from.ferrita * fraction), silicio: Math.floor(from.silicio * fraction), helio3: Math.floor(from.helio3 * fraction) };
  const total = want.ferrita + want.silicio + want.helio3;
  if (total <= capacity) return want;
  const k = capacity / total;
  return { ferrita: Math.floor(want.ferrita * k), silicio: Math.floor(want.silicio * k), helio3: Math.floor(want.helio3 * k) };
}

function attackNest(state: GameState, m: Mission, nest: PirateNest, t: number) {
  const p = getPlanet(state, m.planetId);
  if (nest.destroyedAt !== null) {
    addReport(state, { at: t, kind: "ataque", title: `${nest.name}: ya no estaba`, outcome: "informe" });
    return;
  }
  const officer = m.officerId != null ? state.officers.find((o) => o.id === m.officerId) : undefined;
  const nc = officerNc(officer);
  const attacker: SideInput = {
    name: p.name,
    fleets: [missionFleet(m, p, officer ? `Flota de ${officer.name}` : `Flota de ${p.name}`, { level: Math.floor(nc), stars: Math.round((nc % 1) * 6) }, m.doctrine ?? "asalto", t)],
    bonus: playerBonus(state.research),
  };
  const defender = nestFleet(nest, "defensa", nest.ships, true);
  const battle = resolveBattle({ attacker, defender, terrainId: nest.terrainId, seed: battleSeed(state, m.id * 7 + t % 997) });
  const ammoUsed = burnAmmo(m, battle.atacante);

  const mine = survivors(battle.atacante);
  m.ships = mine.ships;
  m.damaged = mine.damaged;

  const rng = createRng(battleSeed(state, m.id * 13));
  const pirateShips: Record<string, number> = {};
  for (const id of Object.keys(nest.ships)) {
    const c = battle.defensor.byClass[id];
    if (c && c.survived + c.disabled > 0) pirateShips[id] = c.survived + c.disabled;
  }
  const won = battle.winner === "atacante";
  const outcome: BattleReport["outcome"] = won ? "victoria" : battle.winner === "defensor" ? "derrota" : "empate";
  awardXp(state, p, battle.atacante, battle.defensor, outcome, t, m.officerId);
  nest.debris.ferrita += battle.debris.ferrita;
  nest.debris.silicio += battle.debris.silicio;

  let loot: Resources | undefined;
  let bounty: number | undefined;
  if (won) {
    loot = takeLoot(nest.loot, 1, cargoCapacity(m.ships, m.damaged));
    for (const r of RESOURCES) m.cargo[r] += loot[r];
    bounty = tierOf(nest).bounty;
    state.credits += bounty;
    nest.ships = {};
    nest.defenses = {};
    nest.loot = ZERO();
    nest.destroyedAt = t;
    nest.respawnAt = t + (PIRATES.respawnH * HOUR) / state.speed;
    nest.intel = null;
  } else {
    nest.ships = pirateShips;
    nest.defenses = rebuildDefenses(rng, battle.defensor, nest.defenses).after;
  }
  addReport(state, {
    at: t, kind: "ataque", title: `Ataque a ${nest.name}`, playerSide: "atacante", battle, outcome, loot, bounty, ammoUsed,
  });
}

function espionage(state: GameState, nest: PirateNest, t: number) {
  if (nest.destroyedAt !== null) {
    addReport(state, { at: t, kind: "espionaje", title: `${nest.name}: destruido`, outcome: "informe" });
    return;
  }
  nest.intel = { at: t, ships: { ...nest.ships }, defenses: { ...nest.defenses }, loot: { ...nest.loot } };
  addReport(state, { at: t, kind: "espionaje", title: `Espionaje de ${nest.name}`, outcome: "informe", intel: nest.intel });
}

function recycle(state: GameState, m: Mission, t: number) {
  const target = m.target;
  const debris = target.type === "nido" ? state.nests.find((n) => n.id === target.nestId)!.debris : getPlanet(state, (target as { planetId: string }).planetId).debris;
  const cap = cargoCapacity(m.ships, m.damaged) - (m.cargo.ferrita + m.cargo.silicio + m.cargo.helio3);
  const total = debris.ferrita + debris.silicio;
  const k = total <= cap ? 1 : cap / total;
  const fe = Math.floor(debris.ferrita * k);
  const got = { ferrita: fe, silicio: Math.min(debris.silicio, Math.max(0, Math.floor(cap) - fe)) };
  debris.ferrita -= got.ferrita;
  debris.silicio -= got.silicio;
  m.cargo.ferrita += got.ferrita;
  m.cargo.silicio += got.silicio;
  addReport(state, { at: t, kind: "reciclaje", title: `Reciclaje en ${targetName(state, m.target)}`, outcome: "informe", collected: got });
}

function explore(state: GameState, m: Mission, c: Coords, t: number) {
  const key = systemKey(c.galaxy, c.system);
  if (!state.explored.includes(key)) state.explored.push(key);
  const sys = systemAt(state, c);
  addReport(state, { at: t, kind: "exploracion", title: `Exploración de ${sys.name} [${c.galaxy}:${c.system}]`, outcome: "informe", system: { galaxy: c.galaxy, system: c.system } });
  void m;
}

/** La colonizadora llega: funda la colonia o el puesto (y se queda), o vuelve si ya no se puede. */
function settle(state: GameState, m: Mission, t: number) {
  const target = m.target as { type: "cuerpo"; coords: Coords; body: string };
  const check = m.kind === "colonizacion" ? colonyCheck(state, target.coords, target.body) : outpostCheck(state, target.coords, target.body);
  const sys = systemAt(state, target.coords);
  const name = findBody(sys, target.body)?.name ?? target.body;
  if (!check.ok) {
    addReport(state, { at: t, kind: "colonizacion", title: `No se pudo fundar en ${name}`, outcome: "informe", note: check.reason, body: { coords: target.coords, body: target.body, name } });
    return;
  }
  const p = foundSettlement(state, target.coords, check.body, check.kind, t);
  add(m.ships, "colonizadora", -1);
  addReport(state, {
    at: t, kind: "colonizacion", title: check.kind === "luna" ? `Luna ocupada: ${p.name}` : `${SETTLEMENT_NAMES[check.kind]} fundado${check.kind === "planeta" ? "a" : ""}: ${p.name}`, outcome: "informe",
    body: { coords: target.coords, body: target.body, name: p.name, habitability: habitability(state, target.coords, check.body) },
  });
}

/** La terraformadora se queda en órbita y empieza a trabajar. */
function startTerraform(state: GameState, m: Mission, t: number) {
  const target = m.target as { type: "cuerpo"; coords: Coords; body: string };
  const check = terraformCheck(state, target.coords, target.body);
  if (!check.ok) {
    addReport(state, { at: t, kind: "terraformacion", title: "Terraformación cancelada", outcome: "informe", note: check.reason });
    return false;
  }
  m.phase = "orbita";
  m.tickAt = t + terraformTickMs(state);
  return true;
}

function terraformTick(state: GameState, m: Mission) {
  const t = m.tickAt!;
  const target = m.target as { type: "cuerpo"; coords: Coords; body: string };
  const body = findBody(systemAt(state, target.coords), target.body)!;
  const key = bodyKey(target.coords.galaxy, target.coords.system, target.body);
  if (ownerOf(state, target.coords, target.body)) {
    m.phase = "vuelta";
    m.legStart = t;
    m.returnAt = t + (m.arriveAt - m.departAt);
    m.tickAt = null;
    return;
  }
  if (payTerraformTick(state, m.planetId)) state.terraform[key] = Math.min(100, habitability(state, target.coords, body) + 1);
  const hab = habitability(state, target.coords, body);
  if (hab >= 100 || (hab >= COLONIES.minHabitability && hab % 10 === 0)) {
    addReport(state, {
      at: t, kind: "terraformacion", title: `${body.name}: habitabilidad ${hab}`, outcome: "informe",
      note: hab >= 100 ? "Terraformación completa: la nave vuelve a casa." : hab === COLONIES.minHabitability ? "Ya se puede colonizar." : undefined,
      body: { coords: target.coords, body: target.body, name: body.name, habitability: hab },
    });
  }
  if (hab >= 100) {
    m.phase = "vuelta";
    m.legStart = t;
    m.returnAt = t + (m.arriveAt - m.departAt);
    m.tickAt = null;
  } else m.tickAt = t + terraformTickMs(state);
}

// ───────────────────────────── Minería ─────────────────────────────

/** Piratas que aparecen junto a una flota minera, según la seguridad de la región. */
export function miningRaiders(security: Security, rng: ReturnType<typeof createRng>): { ships: Record<string, number>; pilots: number } {
  if (security === "alta") return { ships: { caza_ligero: 3 + rng.int(4) }, pilots: 1 };
  if (security === "baja") return { ships: { caza_ligero: 6 + rng.int(6), fragata: 1 + rng.int(2) }, pilots: 2 };
  const ships: Record<string, number> = { caza_ligero: 10 + rng.int(8), fragata: 2 + rng.int(3) };
  const d = rng.int(2);
  if (d > 0) ships.destructor = d;
  return { ships, pilots: 3 };
}

/** Raros que sacan los mineros de profundidad: parte de la mena total por bien, según el cuerpo. */
export function miningRare(state: GameState, m: Pick<Mission, "ships" | "damaged">, c: Coords, bodyId: string): Goods | undefined {
  const body = findBody(systemAt(state, c), bodyId);
  if (!body) return undefined;
  const w = rareYieldOf(body.kind === "asteroide" ? "asteroide" : body.type);
  let rate = 0;
  let rare = 0;
  const one = (id: string, n: number) => {
    const k = SHIP_CLASSES[id]?.mining;
    if (!k) return;
    rate += n * k.rate;
    rare += n * k.rate * (k.rare ?? 0);
  };
  for (const [id, n] of Object.entries(m.ships)) one(id, n);
  for (const d of m.damaged) one(d.id, 1);
  if (rate <= 0 || rare <= 0) return undefined;
  const out: Goods = {};
  for (const [g, f] of Object.entries(w) as [GoodId, number][]) out[g] = (rare / rate) * f;
  return Object.keys(out).length ? out : undefined;
}

/** La flota minera llega: empieza a extraer hasta llenar la bodega (o hasta que aparezcan piratas). */
function startMining(state: GameState, m: Mission, t: number) {
  const target = m.target as { type: "cuerpo"; coords: Coords; body: string };
  const x = m.mining!;
  x.mix = focusMix(miningMix(state, target.coords, target.body), m.ships);
  x.rare = miningRare(state, m, target.coords, target.body);
  x.since = t;
  x.banked = 0;
  x.fullAt = x.perHour > 0 ? t + Math.round((x.hold / x.perHour) * HOUR) : t;
  capBySupply(m, t);
  const rng = createRng(battleSeed(state, m.id * 41 + 5));
  const chance = MINING.pirateChance[securityAt(state, target.coords)];
  x.pirateAt = rng.chance(chance) ? Math.round(t + rng.next() * (x.fullAt - t)) : null;
  m.phase = "orbita";
  m.tickAt = Math.min(x.fullAt, x.pirateAt ?? Infinity);
}

/** La extracción no dura más que los víveres de la flota. */
function capBySupply(m: Mission, t: number) {
  const x = m.mining!;
  x.supplyEnds = false;
  if (m.suppliedUntil !== undefined && m.suppliedUntil < x.fullAt) {
    x.fullAt = Math.max(t, m.suppliedUntil);
    x.supplyEnds = true;
  }
}

/** Las mineras especializadas (draga de gas) sacan sobre todo su recurso: un 70 % de lo que extraen. */
export function focusMix(mix: Resources, ships: Record<string, number>): Resources {
  let total = 0;
  const focused = ZERO();
  for (const [id, n] of Object.entries(ships)) {
    const mm = SHIP_CLASSES[id]?.mining;
    if (!mm || n <= 0) continue;
    total += n * mm.rate;
    if (mm.focus) focused[mm.focus] += n * mm.rate;
  }
  if (total <= 0) return mix;
  const share = RESOURCES.reduce((a, r) => a + focused[r], 0) / total;
  if (share <= 0) return mix;
  const out = ZERO();
  for (const r of RESOURCES) out[r] = mix[r] * (1 - 0.7 * share) + (0.7 * focused[r]) / total;
  return out;
}

function goHome(state: GameState, m: Mission, t: number) {
  m.phase = "vuelta";
  m.legStart = t;
  m.tickAt = null;
  m.returnAt = t + backLegMs(state, m);
}

function miningTick(state: GameState, m: Mission) {
  const x = m.mining!;
  const t = m.tickAt!;
  if (x.pirateAt != null && x.pirateAt <= x.fullAt) return miningPirates(state, m, x.pirateAt);
  bankOre(m, x.fullAt);
  addReport(state, {
    at: t, kind: "mineria", title: `Minería en ${targetName(state, m.target)}: ${x.supplyEnds ? "sin suministros" : "bodega llena"}`, outcome: "informe",
    mined: { ...m.cargo }, goods: m.goods ? { ...m.goods } : undefined,
    note: x.supplyEnds
      ? "Se acabaron los víveres y repuestos: la flota corta la extracción y vuelve con lo que lleva. Lleva naves de suministro para quedarte más tiempo."
      : "La flota vuelve a la base con la mena.",
  });
  goHome(state, m, t);
}

function miningPirates(state: GameState, m: Mission, t: number) {
  const x = m.mining!;
  x.pirateAt = null;
  bankOre(m, t);
  const target = m.target as { type: "cuerpo"; coords: Coords; body: string };
  const name = targetName(state, m.target);
  const security = securityAt(state, target.coords);
  const raiders = miningRaiders(security, createRng(battleSeed(state, m.id * 43 + 7)));
  const seen = Object.entries(raiders.ships).map(([id, n]) => `${n} ${SHIP_CLASSES[id]!.name.toLowerCase()}`).join(", ");
  if (x.stance === "huir") {
    addReport(state, {
      at: t, kind: "mineria", title: `Piratas en ${name}: la flota huyó`, outcome: "informe", mined: { ...m.cargo },
      note: `Se detectaron piratas acercándose (${seen}). Se cortó la extracción al momento y la flota volvió sin combatir con lo que llevaba.`,
    });
    return goHome(state, m, t);
  }

  const p = getPlanet(state, m.planetId);
  const officer = m.officerId != null ? state.officers.find((o) => o.id === m.officerId) : undefined;
  const nc = officerNc(officer);
  const body = findBody(systemAt(state, target.coords), target.body);
  const battle = resolveBattle({
    attacker: { name: "Piratas", fleets: [{ name: "Piratas errantes", commander: { level: raiders.pilots, stars: 0 }, doctrine: "asalto", groups: groups(raiders.ships, [], raiders.pilots) }] },
    defender: {
      name: "Flota minera",
      fleets: [missionFleet(m, p, "Flota minera", { level: Math.floor(nc), stars: Math.round((nc % 1) * 6) }, "defensa", t)],
      bonus: playerBonus(state.research),
    },
    terrainId: body?.kind === "asteroide" ? "asteroides" : "abierto",
    seed: battleSeed(state, m.id * 47 + 11),
  });
  const ammoUsed = burnAmmo(m, battle.defensor);
  const mine = survivors(battle.defensor);
  m.ships = mine.ships;
  m.damaged = mine.damaged;
  const outcome: BattleReport["outcome"] = battle.winner === "defensor" ? "victoria" : battle.winner === "atacante" ? "derrota" : "empate";
  awardXp(state, p, battle.defensor, battle.atacante, outcome, t, m.officerId);

  const before = { ...m.cargo };
  const cap = miningCapacity(state, m.ships, m.damaged);
  const total = m.cargo.ferrita + m.cargo.silicio + m.cargo.helio3;
  // Si pierde el campo, los piratas se llevan parte; lo que no cabe en las bodegas que quedan, se pierde.
  let k = outcome === "derrota" ? 1 - MINING.lootOnDefeat : 1;
  if (total * k > cap.hold) k = total > 0 ? cap.hold / total : 0;
  for (const r of RESOURCES) m.cargo[r] = Math.floor(m.cargo[r] * k);
  if (m.goods) for (const g of GOODS) if (m.goods[g]) m.goods[g] = Math.floor(m.goods[g]! * k);
  const lost: Resources = { ferrita: before.ferrita - m.cargo.ferrita, silicio: before.silicio - m.cargo.silicio, helio3: before.helio3 - m.cargo.helio3 };
  x.hold = cap.hold;
  x.perHour = cap.perHour;
  x.banked = m.cargo.ferrita + m.cargo.silicio + m.cargo.helio3;
  const alive = count(m.ships) + m.damaged.length > 0;
  const keepMining = alive && outcome === "victoria" && x.perHour > 0 && x.banked < x.hold;
  addReport(state, {
    at: t, kind: "mineria", title: `Piratas en ${name}`, playerSide: "defensor", battle, outcome, ammoUsed, mined: { ...m.cargo },
    note: !alive
      ? "La flota minera fue destruida con toda la mena."
      : keepMining
        ? "Piratas rechazados: la flota sigue extrayendo."
        : `La flota vuelve a la base${lost.ferrita + lost.silicio + lost.helio3 > 0 ? " y se perdió parte de la mena" : ""}.`,
  });
  if (!alive) {
    releaseOfficer(state, m.officerId, true, t, m.id);
    state.missions.splice(state.missions.indexOf(m), 1);
    return;
  }
  if (keepMining) {
    x.since = t;
    x.fullAt = t + Math.round(((x.hold - x.banked) / x.perHour) * HOUR);
    capBySupply(m, t);
    m.tickAt = x.fullAt;
    return;
  }
  goHome(state, m, t);
}

// ───────────────────────────── Comercio ─────────────────────────────

/**
 * Un convoy llega a un mercado. Fuera de los centros de Vanguardia puede caer
 * en una emboscada pirata (menos probable con escolta); si la pierde, los
 * piratas se llevan parte de la carga. Después vende, entrega contratos y
 * compra.
 */
function tradeArrive(state: GameState, m: Mission, t: number) {
  const st = stationById(state, (m.target as { stationId: string }).stationId);
  if (!st) return;
  const name = st.name;
  const escorts = Object.entries(m.ships).filter(([id]) => isWarship(id)).reduce((a, [id, n]) => a + n * Math.max(0.1, SHIP_CLASSES[id]!.sizePoints), 0);
  const rng = createRng(battleSeed(state, m.id * 53 + 13));
  const chance = st.vanguard ? 0 : TRADE.ambushChance[st.security] * (escorts >= 2 ? 0.5 : 1);
  let battle: BattleResult | undefined;
  let outcome: BattleReport["outcome"] = "informe";
  let ammoUsed: BattleReport["ammoUsed"];
  let lostNote = "";
  if (rng.chance(chance)) {
    const p = getPlanet(state, m.planetId);
    const raiders = miningRaiders(st.security, createRng(battleSeed(state, m.id * 59 + 17)));
    const officer = m.officerId != null ? state.officers.find((o) => o.id === m.officerId) : undefined;
    const nc = officerNc(officer);
    battle = resolveBattle({
      attacker: { name: "Piratas", fleets: [{ name: "Piratas de ruta", commander: { level: raiders.pilots, stars: 0 }, doctrine: "asalto", groups: groups(raiders.ships, [], raiders.pilots) }] },
      defender: {
        name: "Convoy",
        fleets: [missionFleet(m, p, "Convoy", { level: Math.floor(nc), stars: Math.round((nc % 1) * 6) }, "defensa", t)],
        bonus: playerBonus(state.research),
      },
      terrainId: "abierto",
      seed: battleSeed(state, m.id * 61 + 19),
    });
    ammoUsed = burnAmmo(m, battle.defensor);
    const mine = survivors(battle.defensor);
    m.ships = mine.ships;
    m.damaged = mine.damaged;
    outcome = battle.winner === "defensor" ? "victoria" : battle.winner === "atacante" ? "derrota" : "empate";
    awardXp(state, p, battle.defensor, battle.atacante, outcome, t, m.officerId);
    const alive = count(m.ships) + m.damaged.length > 0;
    if (!alive) {
      addReport(state, {
        at: t, kind: "comercio", title: `Emboscada camino de ${name}`, playerSide: "defensor", battle, outcome, ammoUsed,
        note: "Los piratas destruyeron el convoy con toda su carga.",
      });
      m.cargo = ZERO();
      delete m.goods;
      return;
    }
    // Si pierde (o empata), los piratas se llevan parte; lo que no cabe en las bodegas que quedan, se pierde.
    let k = outcome === "victoria" ? 1 : 1 - TRADE.ambushLoot;
    const cap = cargoCapacity(m.ships, m.damaged);
    const load = missionLoad(m);
    if (load * k > cap) k = load > 0 ? cap / load : 0;
    if (k < 1) {
      for (const r of RESOURCES) m.cargo[r] = Math.floor(m.cargo[r] * k);
      if (m.goods) for (const g of GOODS) if (m.goods[g]) m.goods[g] = Math.floor(m.goods[g]! * k);
      lostNote = " Los piratas se llevaron parte de la carga.";
    }
  }
  const done = tradeAtStation(state, m, t);
  const soldN = Object.keys(done.sold).length;
  const boughtN = Object.keys(done.bought).length;
  addReport(state, {
    at: t, kind: "comercio", title: battle ? `Emboscada en ${name}` : `Comercio en ${name}`, outcome, battle, ammoUsed,
    playerSide: battle ? "defensor" : undefined,
    trade: { sold: done.sold, bought: done.bought, credits: Math.round(done.credits), contracts: done.contracts },
    mined: boughtN ? { ...m.cargo } : undefined,
    goods: m.goods && goodsTotal(m.goods) > 0 ? { ...m.goods } : undefined,
    note: `${soldN || boughtN || done.contracts ? "Operaciones hechas." : "No había nada que vender ni comprar."}${lostNote} El convoy vuelve a la base.`,
  });
}

// ───────────────────────────── Llegadas y regresos ─────────────────────────────

function arrive(state: GameState, m: Mission) {
  const t = m.arriveAt;
  if (m.kind === "mineria") return startMining(state, m, t);
  if (m.kind === "despliegue") return deploy(state, m, t);
  if (m.kind === "transporte") deliver(state, m, t);
  else if (m.kind === "comercio") tradeArrive(state, m, t);
  else if (m.kind === "exploracion" && m.target.type === "sistema") explore(state, m, m.target.coords, t);
  else if (m.kind === "colonizacion" || m.kind === "puesto") settle(state, m, t);
  else if (m.kind === "terraformacion") {
    if (startTerraform(state, m, t)) return;
  } else if (m.target.type === "nido") {
    const nestId = m.target.nestId;
    const nest = state.nests.find((n) => n.id === nestId)!;
    if (m.kind === "ataque") attackNest(state, m, nest, t);
    else if (m.kind === "espionaje") espionage(state, nest, t);
    else recycle(state, m, t);
  } else recycle(state, m, t);
  m.phase = "vuelta";
  if (count(m.ships) + m.damaged.length === 0) {
    releaseOfficer(state, m.officerId, true, t, m.id);
    state.missions.splice(state.missions.indexOf(m), 1);
  }
}

/** Descarga bienes en un asentamiento: la munición básica va a su depósito. */
function unloadGoods(dest: Planet, goods: Goods | undefined) {
  const rest: Goods = {};
  for (const [g, n] of Object.entries(goods ?? {}) as [GoodId, number][]) {
    if (!n) continue;
    if (MUNITION_LINE[g]) storeSupply(dest, MUNITION_LINE[g]!, n);
    else rest[g] = n;
  }
  addGoods((dest.goods ??= {}), rest);
}

/** Transporte: descarga en el asentamiento de destino (aunque supere sus almacenes) y vuelve. */
function deliver(state: GameState, m: Mission, t: number) {
  const dest = state.planets.find((x) => x.id === (m.target as { planetId: string }).planetId);
  if (!dest) return;
  for (const r of RESOURCES) dest.resources[r] += m.cargo[r];
  unloadGoods(dest, m.goods);
  pushLog(state, { at: t, type: "transporte_entregado", planetId: dest.id, cargo: { ...m.cargo } });
  m.cargo = ZERO();
  delete m.goods;
}

/** Despliegue: la flota se queda en el destino (o vuelve si ya no puede recibirla). */
function deploy(state: GameState, m: Mission, t: number) {
  const dest = state.planets.find((x) => x.id === (m.target as { planetId: string }).planetId);
  if (!dest || !canHostFleet(dest)) {
    m.phase = "vuelta";
    m.legStart = t;
    m.returnAt = t + (t - m.departAt);
    return;
  }
  land(state, m, dest, t);
  pushLog(state, { at: t, type: "flota_desplegada", planetId: dest.id, missionId: m.id });
}

/** La flota aterriza en un asentamiento: naves, carga, munición sobrante y tripulaciones. */
function land(state: GameState, m: Mission, dest: Planet, at: number) {
  releaseOfficer(state, m.officerId, false, at, m.id);
  const o = m.officerId != null ? state.officers.find((x) => x.id === m.officerId) : undefined;
  if (o) o.planetId = dest.id;
  state.missions.splice(state.missions.indexOf(m), 1);
  // Las tripulaciones llevan su experiencia: se mezcla con la del grupo que ya hay allí.
  if (dest.id !== m.planetId) {
    const origin = state.planets.find((x) => x.id === m.planetId);
    const moving: Record<string, number> = { ...m.ships };
    for (const d of m.damaged) moving[d.id] = (moving[d.id] ?? 0) + 1;
    for (const [id, n] of Object.entries(moving)) {
      const xp = origin?.crews?.[id] ?? 0;
      const have = classCount(state, dest, id);
      const mixed = (((dest.crews[id] ?? 0) * have) + xp * n) / Math.max(1, have + n);
      if (mixed > 0) dest.crews[id] = mixed;
    }
  }
  if (m.ammo && m.ammoLoaded) add(dest.ammo, m.ammo, m.ammoLoaded); // vuelve la munición especial que no se usó
  for (const [id, n] of Object.entries(m.ships)) add(dest.ships, id, n);
  dest.damaged.push(...m.damaged);
  // La munición de las naves se queda a bordo (sin reponer: eso se hace a mano, como reparar).
  dockSupply(dest, m.loaded);
  if (m.basicLoaded) storeSupply(dest, "proyectil", m.basicLoaded); // partidas antiguas
  // El helio-3 que sobró en los tanques se descarga.
  if (m.fuelLoaded !== undefined && m.fuelNeed !== undefined) dest.resources.helio3 += Math.max(0, m.fuelLoaded - m.fuelNeed);
  for (const r of RESOURCES) dest.resources[r] += m.cargo[r];
  unloadGoods(dest, m.goods);
}

function returnHome(state: GameState, m: Mission) {
  const back = m.returnTo ? state.planets.find((x) => x.id === m.returnTo) : undefined;
  const p = back && canHostFleet(back) ? back : getPlanet(state, m.planetId);
  land(state, m, p, m.returnAt);
  pushLog(state, { at: m.returnAt, type: "flota_regresa", planetId: p.id, missionId: m.id });
  routeLanded(state, m, m.returnAt);
}

// ───────────────────────────── Piratas ─────────────────────────────

/** Desde cuándo lanza incursiones un nido de ese nivel. */
const raidsFrom = (state: GameState, tier: number) =>
  state.createdAt + (Math.max(PIRATES.protectionDays, PIRATE_TIERS[tier - 1]!.raidsFromDay) * 24 * HOUR) / state.speed;
const growthAt = (state: GameState, n: PirateNest) => n.lastGrowthAt + (PIRATES.growthEveryH * HOUR) / state.speed;

function grow(state: GameState, nest: PirateNest) {
  const at = growthAt(state, nest);
  nest.lastGrowthAt = at;
  const base = tierOf(nest);
  nest.growth = Math.min(PIRATES.maxGrowth, nest.growth * PIRATES.growthFactor);
  for (const [id, n] of Object.entries(base.ships)) nest.ships[id] = Math.max(nest.ships[id] ?? 0, Math.ceil(n * nest.growth));
  for (const [id, n] of Object.entries(base.defenses)) nest.defenses[id] = Math.max(nest.defenses[id] ?? 0, n);
  for (const r of RESOURCES) nest.loot[r] = Math.max(nest.loot[r], Math.round(base.loot[r] * nest.growth));
}

function respawn(state: GameState, nest: PirateNest) {
  const at = nest.respawnAt!;
  const tier = Math.min(PIRATE_TIERS.length, nest.tier + 1);
  const t = PIRATE_TIERS[tier - 1]!;
  const boss = nest.name.split(" de ").slice(1).join(" de ");
  nest.tier = tier;
  nest.name = `${t.name} de ${boss}`;
  nest.ships = { ...t.ships };
  nest.defenses = { ...t.defenses };
  nest.loot = { ...t.loot };
  nest.growth = 1;
  nest.lastGrowthAt = at;
  nest.destroyedAt = null;
  nest.respawnAt = null;
  nest.intel = null;
  nest.nextRaidAt = Math.max(nest.nextRaidAt, at + (PIRATES.raidEveryH * HOUR) / state.speed, raidsFrom(state, tier));
  pushLog(state, { at, type: "nido_reaparece", nestName: nest.name, tier });
}

function launchRaid(state: GameState, nest: PirateNest) {
  const at = nest.nextRaidAt;
  const rng = createRng(battleSeed(state, state.nextId * 31 + nest.tier));
  nest.nextRaidAt = at + ((PIRATES.raidEveryH * (0.75 + 0.5 * rng.next())) * HOUR) / state.speed;
  const ships: Record<string, number> = {};
  for (const [id, n] of Object.entries(nest.ships)) {
    const k = Math.floor(n * PIRATES.raidFraction);
    if (k > 0) ships[id] = k;
  }
  if (count(ships) === 0) return;
  const p = state.planets[0]!;
  for (const [id, n] of Object.entries(ships)) add(nest.ships, id, -n);
  const travel = travelTimeMs(distance(nest.coords, p.coords), fleetSpeed(ships), state.speed);
  const raid = { id: state.nextId++, nestId: nest.id, planetId: p.id, ships, launchAt: at, arriveAt: at + travel };
  state.raids.push(raid);
  pushLog(state, { at, type: "incursion_detectada", raidId: raid.id, nestName: nest.name, arriveAt: raid.arriveAt });
}

/** Una incursión pirata llega al planeta: combaten las naves atracadas y las defensas. */
function raidArrives(state: GameState, raidIdx: number) {
  const raid = state.raids[raidIdx]!;
  state.raids.splice(raidIdx, 1);
  const t = raid.arriveAt;
  const p = getPlanet(state, raid.planetId);
  const nest = state.nests.find((n) => n.id === raid.nestId)!;
  const nestAlive = nest.destroyedAt === null;
  const title = `Incursión de ${nest.name}`;
  const attacker = nestFleet(nest, "asalto", raid.ships, false);

  // Las naves civiles atracadas (sondas, cargueros, recicladores) no combaten: se esconden.
  // Los satélites solares tampoco combaten, pero no pueden esconderse (ver más abajo).
  const civil: Record<string, number> = {};
  const combat: Record<string, number> = {};
  const satellites = p.ships.satelite_solar ?? 0;
  for (const [id, n] of Object.entries(p.ships)) if (id !== "satelite_solar") (SHIP_CLASSES[id]!.combatant ? combat : civil)[id] = n;
  const civilDamaged = p.damaged.filter((d) => !SHIP_CLASSES[d.id]!.combatant);
  const fleets: FleetInput[] = [];
  // La guarnición la manda el mejor oficial libre del planeta; la munición elegida para el planeta se gasta si hay bastante.
  const officer = garrisonOfficer(state, p.id);
  const nc = officerNc(officer);
  const cmd = { level: Math.floor(nc), stars: Math.round((nc % 1) * 6) };
  const armed = { ...combat };
  for (const [id, n] of Object.entries(p.defenses)) armed[id] = (armed[id] ?? 0) + n;
  // Munición: las naves atracadas disparan la que llevan a bordo; las defensas, la del depósito.
  // La especial elegida para el planeta se reparte entre las dos.
  const ammoType = p.defenseAmmo && p.defenseAmmo !== "estandar" && (p.ammo?.[p.defenseAmmo] ?? 0) > 0 ? p.defenseAmmo : undefined;
  const specialHave = ammoType ? Math.floor(p.ammo[ammoType] ?? 0) : 0;
  const g = groups(combat, p.damaged.filter((d) => SHIP_CLASSES[d.id]!.combatant), crewFn(p), ammoType);
  const hasDefenses = count(p.defenses) > 0;
  const garrisonSpecial = hasDefenses ? Math.floor(specialHave / 2) : specialHave;
  if (g.length > 0)
    fleets.push({
      name: officer ? `Guarnición de ${officer.name}` : `Guarnición de ${p.name}`, commander: cmd, doctrine: "defensa", groups: g,
      supply: { ...aboardOf(p) }, specialCharges: garrisonSpecial,
    });
  if (hasDefenses)
    fleets.push({
      name: "Defensas planetarias", commander: cmd, doctrine: "defensa", groups: groups(p.defenses, [], 0, ammoType),
      efficiency: Math.max(0.25, energyBalance(p, state.research).ratio),
      supply: { ...depotOf(p) }, specialCharges: specialHave - (g.length > 0 ? garrisonSpecial : 0),
    });

  let won = false;
  let battle: BattleResult | undefined;
  let defenseAmmo: BattleReport["ammoUsed"];
  let rebuilt: Record<string, number> | undefined;
  let pirateSurvivors = raid.ships;
  if (fleets.length > 0) {
    const defender: SideInput = { name: p.name, fleets, bonus: playerBonus(state.research) };
    battle = resolveBattle({ attacker, defender, terrainId: "abierto", seed: battleSeed(state, raid.id * 11) });
    // Gastar la munición disparada: la de a bordo, la del depósito y la especial.
    const used = battle.defensor.fleetUsed ?? [];
    const gUsed = g.length > 0 ? used[0] : undefined;
    const dUsed = hasDefenses ? used[g.length > 0 ? 1 : 0] : undefined;
    spendAboard(p, gUsed?.supply);
    spendDepot(p, dUsed?.supply);
    const specialUsed = (gUsed?.special ?? 0) + (dUsed?.special ?? 0);
    if (ammoType && specialUsed > 0) add(p.ammo, ammoType, -Math.min(specialUsed, specialHave));
    const lines = emptySupplies();
    for (const u of [gUsed, dUsed]) if (u) for (const l of SUPPLY_IDS) lines[l] += u.supply[l];
    defenseAmmo = {
      shots: battle.defensor.kineticShots ?? 0, basic: SUPPLY_IDS.reduce((a, l) => a + lines[l], 0), special: specialUsed,
      type: specialUsed > 0 ? ammoType : undefined, lines, left: { ...aboardOf(p) }, planetId: p.id,
    };
    const mine = survivors(battle.defensor);
    const shipsAfter: Record<string, number> = { ...civil };
    const damagedAfter: DamagedShip[] = [...civilDamaged];
    for (const [id, n] of Object.entries(mine.ships)) if (!SHIP_CLASSES[id]!.immobile) shipsAfter[id] = n;
    for (const d of mine.damaged) if (!SHIP_CLASSES[d.id]!.immobile) damagedAfter.push(d);
    // Las defensas dañadas se reparan solas; las destruidas se reconstruyen con un 70 %.
    const rng = createRng(battleSeed(state, raid.id * 17));
    const rb = rebuildDefenses(rng, battle.defensor, p.defenses);
    p.ships = shipsAfter;
    p.damaged = damagedAfter;
    p.defenses = rb.after;
    rebuilt = Object.keys(rb.rebuilt).length > 0 ? rb.rebuilt : undefined;
    p.debris.ferrita += battle.debris.ferrita;
    p.debris.silicio += battle.debris.silicio;
    won = battle.winner === "defensor";
    awardXp(state, p, battle.defensor, battle.atacante, won ? "victoria" : battle.winner === "empate" ? "empate" : "derrota", t, officer?.id);
    pirateSurvivors = survivors(battle.atacante).ships;
    for (const d of battle.atacante.damaged) add(pirateSurvivors, d.classId, 1);
  }

  let loot: Resources | undefined;
  const lost = battle ? battle.winner === "atacante" : true;
  if (lost) {
    loot = takeLoot(p.resources, PIRATES.raidLootFraction, cargoCapacity(pirateSurvivors));
    for (const r of RESOURCES) p.resources[r] -= loot[r];
    if (nestAlive) for (const r of RESOURCES) nest.loot[r] += loot[r];
  }
  // Los piratas que quedan vuelven a su nido.
  if (nestAlive) for (const [id, n] of Object.entries(pirateSurvivors)) add(nest.ships, id, n);

  const outcome: BattleReport["outcome"] = won ? "victoria" : lost ? "derrota" : "empate";
  const satellitesLost = satelliteLosses(createRng(battleSeed(state, raid.id * 23)), satellites, outcome);
  if (satellites > 0) {
    p.ships.satelite_solar = satellites - satellitesLost;
    const c = SHIP_CLASSES.satelite_solar!.cost;
    p.debris.ferrita += c.ferrita * COMBAT.debrisFraction * satellitesLost;
    p.debris.silicio += c.silicio * COMBAT.debrisFraction * satellitesLost;
  }
  addReport(state, {
    at: t, kind: "defensa", title, playerSide: "defensor", battle, outcome, loot, defensesRebuilt: rebuilt, ammoUsed: defenseAmmo,
    satellitesLost: satellitesLost > 0 ? satellitesLost : undefined,
  });
}

/** Satélites solares que caen en un ataque al planeta: siempre alguno, aunque ganes. */
export function satelliteLosses(rng: { next(): number }, have: number, outcome: BattleReport["outcome"]): number {
  if (have <= 0) return 0;
  const k = SATELLITE_LOSSES[outcome === "victoria" ? "victoria" : outcome === "derrota" ? "derrota" : "empate"];
  const frac = k.min + (k.max - k.min) * rng.next();
  return Math.min(have, Math.max(1, Math.round(have * frac)));
}

// ───────────────────────────── Reloj ─────────────────────────────

/** Próximo suceso de flotas, fabricación o piratas (Infinity si no hay). */
export function fleetNextEvent(state: GameState): number {
  let next = armyNextEvent(state);
  for (const p of state.planets) {
    for (const f of FACILITIES) {
      const n = p.production?.[f]?.[0]?.nextAt;
      if (n != null && n < next) next = n;
    }
  }
  for (const m of state.missions ?? []) {
    const at = missionTime(m);
    if (at < next) next = at;
  }
  for (const r of state.raids ?? []) if (r.arriveAt < next) next = r.arriveAt;
  for (const n of state.nests ?? []) {
    if (n.destroyedAt !== null) {
      if (n.respawnAt != null && n.respawnAt < next) next = n.respawnAt;
      continue;
    }
    if (n.nextRaidAt < next) next = n.nextRaidAt;
    const g = growthAt(state, n);
    if (g < next) next = g;
  }
  return next;
}

/** Aplica todos los sucesos de flotas que ocurren hasta el instante `t`. Devuelve si cambió algo. */
export function processFleetEventsAt(state: GameState, t: number): boolean {
  if (!state.nests) return false;
  let changed = processArmyAt(state, t);
  for (const p of state.planets) if (processProduction(state, p, t)) changed = true;

  for (const m of [...state.missions].sort((a, b) => missionTime(a) - missionTime(b))) {
    if (m.phase === "ida" && m.arriveAt <= t) {
      arrive(state, m);
      changed = true;
    }
    if (m.phase === "orbita" && m.tickAt != null && m.tickAt <= t && state.missions.includes(m)) {
      if (m.kind === "mineria") miningTick(state, m);
      else terraformTick(state, m);
      changed = true;
    }
    if (m.phase === "vuelta" && m.returnAt <= t && state.missions.includes(m)) {
      returnHome(state, m);
      changed = true;
    }
  }

  for (let i = state.raids.length - 1; i >= 0; i--) {
    if (state.raids[i]!.arriveAt <= t) {
      raidArrives(state, i);
      changed = true;
    }
  }

  for (const n of state.nests) {
    if (n.destroyedAt !== null) {
      if (n.respawnAt != null && n.respawnAt <= t) {
        respawn(state, n);
        changed = true;
      }
      continue;
    }
    if (growthAt(state, n) <= t) {
      grow(state, n);
      changed = true;
    }
    if (n.nextRaidAt <= t) {
      launchRaid(state, n);
      changed = true;
    }
  }
  return changed;
}

/** Incursiones que vienen hacia un planeta, la más cercana primero. */
export function incomingRaids(state: GameState, planetId: string) {
  return state.raids.filter((r) => r.planetId === planetId).sort((a, b) => a.arriveAt - b.arriveAt);
}

export { MISSION_NAMES };
