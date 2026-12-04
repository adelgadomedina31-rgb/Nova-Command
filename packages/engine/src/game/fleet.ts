/**
 * Flotas de la fase 2: fabricación de naves y defensas, reparación, límites
 * de flota, misiones con tiempo de viaje (ataque, espionaje y reciclaje),
 * nidos piratas que crecen, reaparecen y lanzan incursiones, e informes de
 * batalla. `advance` (economy.ts) llama a `fleetNextEvent` y
 * `processFleetEventsAt`, así que todo funciona igual sin conexión.
 */
import { RESOURCES, type Resources } from "../data/buildings";
import {
  DEFENSE_REBUILD, FACILITY_NAMES, MAX_PRODUCTION_QUEUE, PRODUCTION_BY_ID, REPAIR_COST_FRACTION, SATELLITE_LOSSES, UNIT_TIME_DIVISOR,
  type FacilityId, FACILITIES, isAmmoLot, unitBaseCost,
} from "../data/production";
import { AMMO_BY_LOT, AMMO_BY_TYPE, AMMO_LOT } from "../data/ammo";
import type { Doctrine } from "../data/terrain";
import {
  ammoNeed, ammoStored, armyNextEvent, battleXp, crewOf, defenseAmmoFor, diluteCrew, garrisonOfficer, giveCrewXp, giveOfficerXp,
  magazineCapacity, officerBusy, officerNc, processArmyAt, releaseOfficer,
} from "./army";
import { PIRATE_TIERS, PIRATES } from "../data/pirates";
import { TECHS, TECH_BONUS, type TechId } from "../data/research";
import { SHIP_CLASSES } from "../data/ships";
import { COMBAT, resolveBattle } from "../combat/battle";
import type { BattleResult, FleetInput, ShipGroupInput, SideInput } from "../combat/types";
import { createRng } from "../rng";
import { advance, energyBalance } from "./economy";
import {
  COLONIES, SETTLEMENT_NAMES, colonyCheck, foundSettlement, habitability, isExplored, outpostCheck, ownerOf, payTerraformTick,
  systemAt, terraformCheck, terraformTickMs,
} from "./colonies";
import { bodyKey, findBody, systemKey } from "../data/universe";
import {
  MAX_REPORTS, getPlanet, pushLog,
  type BattleReport, type Coords, type DamagedShip, type GameState, type Mission, type MissionKind, type MissionTarget,
  type PirateNest, type Planet, type ProductionItem,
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

/** Requisitos de una unidad (instalación y tecnologías). null si se cumplen. */
export function productionLock(p: Planet, unitId: string, research: Record<TechId, number>): string | null {
  const d = PRODUCTION_BY_ID[unitId];
  if (!d) return `Unidad desconocida: ${unitId}`;
  const lvl = p.buildings[d.facility];
  if (lvl < d.level) return lvl === 0 && d.level === 1 ? `Requiere ${FACILITY_NAMES[d.facility]}` : `Requiere ${FACILITY_NAMES[d.facility]} ${d.level}`;
  for (const [t, n] of Object.entries(d.tech) as [TechId, number][]) {
    if ((research[t] ?? 0) < n) return `Requiere ${TECHS[t].name} ${n}`;
  }
  return null;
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

/** ¿Se pueden encargar `n` unidades? Devuelve el coste total. */
export function canProduce(state: GameState, planetId: string, unitId: string, n: number): FleetCheck<Resources> {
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
  const m = missing(p, cost);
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

function stepMs(state: GameState, p: Planet, f: FacilityId, item: ProductionItem): number {
  const ratio = energyBalance(p, state.research).ratio;
  if (item.kind === "reparacion") return repairTimeMs(item.unitId, item.hulls?.[item.done] ?? 0, p.buildings[f], state.speed, ratio);
  return unitTimeMs(item.unitId, p.buildings[f], state.speed, ratio);
}

function startProductionHead(state: GameState, p: Planet, f: FacilityId, at: number) {
  const head = p.production[f][0];
  if (!head || head.startedAt !== null) return;
  head.startedAt = at;
  head.unitMs = stepMs(state, p, f, head);
  head.nextAt = at + head.unitMs;
}

/** Encarga `n` naves o defensas (se paga al encargar). */
export function enqueueProduction(state: GameState, planetId: string, unitId: string, n: number, nowMs: number): FleetCheck<Resources> {
  advance(state, nowMs);
  const check = canProduce(state, planetId, unitId, n);
  if (!check.ok) return check;
  const p = getPlanet(state, planetId);
  for (const r of RESOURCES) p.resources[r] -= check.value[r];
  const f = facilityOf(unitId);
  p.production[f].push({ kind: "unidad", unitId, count: n, done: 0, paid: check.value, unitMs: null, startedAt: null, nextAt: null });
  startProductionHead(state, p, f, state.now);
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

/** Manda al astillero todas las naves dañadas de una clase (no pueden volar mientras se reparan). */
export function enqueueRepair(state: GameState, planetId: string, unitId: string, nowMs: number): FleetCheck<Resources> {
  advance(state, nowMs);
  const p = getPlanet(state, planetId);
  const f = PRODUCTION_BY_ID[unitId]?.facility;
  if (!f || f === "centro_defensa") return { ok: false, reason: "Esa unidad no se repara en un astillero" };
  if (p.buildings[f] < 1) return { ok: false, reason: `Requiere ${FACILITY_NAMES[f]}` };
  if (p.production[f].length >= MAX_PRODUCTION_QUEUE) return { ok: false, reason: "La cola de la instalación está llena" };
  const q = repairQuote(p, unitId);
  if (q.count === 0) return { ok: false, reason: "No hay naves dañadas de esa clase" };
  const m = missing(p, q.cost);
  if (m) return { ok: false, reason: m };
  for (const r of RESOURCES) p.resources[r] -= q.cost[r];
  const hulls = p.damaged.filter((d) => d.id === unitId).map((d) => d.hull).sort((a, b) => b - a);
  p.damaged = p.damaged.filter((d) => d.id !== unitId);
  p.production[f].push({ kind: "reparacion", unitId, count: hulls.length, done: 0, hulls, paid: q.cost, unitMs: null, startedAt: null, nextAt: null });
  startProductionHead(state, p, f, state.now);
  return { ok: true, value: q.cost };
}

/** Cancela la última orden de una instalación: devuelve lo que falta por hacer. */
export function cancelLastProduction(state: GameState, planetId: string, f: FacilityId, nowMs: number): boolean {
  advance(state, nowMs);
  const p = getPlanet(state, planetId);
  const item = p.production[f].pop();
  if (!item) return false;
  const left = (item.count - item.done) / item.count;
  for (const r of RESOURCES) p.resources[r] += Math.floor(item.paid[r] * left);
  if (item.kind === "reparacion") {
    for (const hull of item.hulls?.slice(item.done) ?? []) p.damaged.push({ id: item.unitId, hull });
  }
  return true;
}

function processProduction(state: GameState, p: Planet, t: number): boolean {
  let changed = false;
  for (const f of FACILITIES) {
    startProductionHead(state, p, f, t);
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
    }
    changed = true;
    if (head.done >= head.count) {
      pushLog(state, { at, type: "produccion_terminada", planetId: p.id, unitId: head.unitId, count: head.count, repair: head.kind === "reparacion" });
      p.production[f].shift();
      startProductionHead(state, p, f, at);
    } else {
      head.unitMs = stepMs(state, p, f, head);
      head.nextAt = at + head.unitMs;
    }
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
const isSupport = (id: string) => !SHIP_CLASSES[id]!.combatant && !SHIP_CLASSES[id]!.immobile && id !== "sonda";

/** Puestos que ocuparía un grupo de naves. */
export function fleetPositions(p: Planet, ships: Record<string, number>): { military: number; support: number } {
  const sq = fleetLimits(p).squadron;
  let military = 0;
  let support = 0;
  for (const [id, n] of Object.entries(ships)) {
    if (n <= 0) continue;
    if (isFighter(id)) military += Math.ceil(n / sq);
    else if (SHIP_CLASSES[id]!.combatant) military += n;
    else if (isSupport(id)) support += n;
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

/** Tiempo de ida en ms (OGame: 10 + 3500 · √(10 · distancia / velocidad) segundos). */
export function travelTimeMs(dist: number, speed: number, gameSpeed: number): number {
  if (speed <= 0) return Infinity;
  return Math.round(((10 + 3500 * Math.sqrt((10 * dist) / speed)) * 1000) / gameSpeed);
}

/** Helio-3 del viaje de ida y vuelta. */
export function fuelCost(ships: Record<string, number>, dist: number): number {
  let f = 0;
  for (const [id, n] of Object.entries(ships)) f += n * (SHIP_CLASSES[id]!.fuel ?? 0) * (dist / 1000);
  return Math.max(1, Math.ceil(f));
}

export function cargoCapacity(ships: Record<string, number>, damaged: DamagedShip[] = []): number {
  let c = 0;
  for (const [id, n] of Object.entries(ships)) c += n * (SHIP_CLASSES[id]!.cargo ?? 0);
  for (const d of damaged) c += SHIP_CLASSES[d.id]!.cargo ?? 0;
  return c;
}

export function targetCoords(state: GameState, target: MissionTarget): Coords {
  if (target.type === "nido") return state.nests.find((n) => n.id === target.nestId)!.coords;
  if (target.type === "orbita") return getPlanet(state, target.planetId).coords;
  if (target.type === "sistema") return { ...target.coords, position: 8 };
  const body = findBody(systemAt(state, target.coords), target.body);
  return { galaxy: target.coords.galaxy, system: target.coords.system, position: body?.position ?? target.coords.position };
}

export function targetName(state: GameState, target: MissionTarget): string {
  if (target.type === "nido") return state.nests.find((n) => n.id === target.nestId)?.name ?? "Nido";
  if (target.type === "orbita") return `Órbita de ${getPlanet(state, target.planetId).name}`;
  const sys = systemAt(state, target.coords);
  if (target.type === "sistema") return `Sistema ${sys.name} [${sys.galaxy}:${sys.system}]`;
  return findBody(sys, target.body)?.name ?? target.body;
}

const MISSION_NAMES: Record<MissionKind, string> = {
  ataque: "Ataque", espionaje: "Espionaje", reciclaje: "Reciclaje", exploracion: "Exploración",
  colonizacion: "Colonización", puesto: "Puesto avanzado", terraformacion: "Terraformación",
};

/** Cuándo ocurre lo próximo de una misión. */
const missionTime = (m: Mission) => (m.phase === "ida" ? m.arriveAt : m.phase === "vuelta" ? m.returnAt : m.tickAt ?? Infinity);

/** Órdenes de combate de una flota (fase 4). */
export interface FleetOrders {
  officerId?: number | null;
  doctrine?: Doctrine;
  /** Munición especial para las armas cinéticas ("estandar" por defecto). */
  ammo?: string;
}

export interface MissionPlan {
  /** Cargas de munición especial que se cargan (0 con la estándar). */
  ammoCharges: number;
  ships: Record<string, number>;
  /** Cuántas de las naves elegidas van dañadas. */
  damaged: DamagedShip[];
  distance: number;
  travelMs: number;
  fuel: number;
  cargo: number;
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
  if (kind === "ataque" && !Object.keys(chosen).some((id) => SHIP_CLASSES[id]!.combatant))
    return { ok: false, reason: "Un ataque necesita naves de combate" };

  if (kind === "exploracion") {
    if (target.type !== "sistema") return { ok: false, reason: "Se explora un sistema" };
    if (Object.keys(chosen).some((id) => id !== "sonda")) return { ok: false, reason: "A explorar solo van sondas" };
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
  } else if (target.type === "sistema" || target.type === "cuerpo") {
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

  let ammoCharges = 0;
  if (orders.officerId != null) {
    const o = state.officers.find((x) => x.id === orders.officerId);
    if (!o) return { ok: false, reason: "Ese oficial no existe" };
    if (o.planetId !== planetId) return { ok: false, reason: `${o.name} tiene su base en otro planeta` };
    if (officerBusy(state, o)) return { ok: false, reason: `${o.name} está ocupado` };
  }
  if (orders.ammo && orders.ammo !== "estandar") {
    if (!AMMO_BY_TYPE[orders.ammo]) return { ok: false, reason: "Munición desconocida" };
    ammoCharges = ammoNeed(chosen);
    const have = p.ammo?.[orders.ammo] ?? 0;
    if (ammoCharges > have) return { ok: false, reason: `Faltan ${ammoCharges - have} cargas de esa munición en el polvorín` };
  }

  if (kind === "ataque") {
    const lim = fleetLimits(p, state.research);
    const pos = fleetPositions(p, chosen);
    if (pos.military > lim.military)
      return { ok: false, reason: `Demasiadas naves de combate: ${pos.military} puestos de ${lim.military} (escuadrones de ${lim.squadron} cazas)` };
    if (pos.support > lim.support)
      return { ok: false, reason: lim.support === 0 ? "Hace falta el astillero pequeño para llevar cargueros" : `Demasiadas naves de apoyo: ${pos.support} de ${lim.support}` };
    const active = state.missions.filter((m) => m.kind === "ataque" && m.planetId === planetId).length;
    if (active >= lim.attackMissions) return { ok: false, reason: "Ya hay una misión de ataque en marcha" };
  }

  const dist = distance(p.coords, targetCoords(state, target));
  const speed = fleetSpeed(chosen, state.research);
  const travelMs = travelTimeMs(dist, speed, state.speed);
  const fuel = fuelCost(chosen, dist);
  if (p.resources.helio3 + 1e-9 < fuel) return { ok: false, reason: `Faltan ${Math.ceil(fuel - p.resources.helio3)} de helio-3 para el viaje` };
  const healthy: Record<string, number> = {};
  for (const [id, n] of Object.entries(chosen)) {
    const h = n - damaged.filter((d) => d.id === id).length;
    if (h > 0) healthy[id] = h;
  }
  return { ok: true, value: { ships: healthy, damaged, distance: dist, travelMs, fuel, cargo: cargoCapacity(healthy, damaged), ammoCharges } };
}

/** Envía una flota. Las naves salen del planeta y el helio-3 se paga al salir. */
export function sendMission(
  state: GameState, planetId: string, kind: MissionKind, target: MissionTarget, ships: Record<string, number>, nowMs: number,
  orders: FleetOrders = {},
): FleetCheck<Mission> {
  advance(state, nowMs);
  const plan = planMission(state, planetId, kind, target, ships, orders);
  if (!plan.ok) return plan;
  const p = getPlanet(state, planetId);
  const v = plan.value;
  for (const [id, n] of Object.entries(v.ships)) add(p.ships, id, -n);
  for (const d of v.damaged) p.damaged.splice(p.damaged.indexOf(d), 1);
  p.resources.helio3 -= v.fuel;
  const m: Mission = {
    id: state.nextId++, kind, planetId, target, ships: { ...v.ships }, damaged: v.damaged.map((d) => ({ ...d })), cargo: ZERO(),
    departAt: state.now, arriveAt: state.now + v.travelMs, returnAt: state.now + 2 * v.travelMs, phase: "ida",
  };
  if (kind === "ataque") {
    m.doctrine = orders.doctrine ?? "asalto";
    m.officerId = orders.officerId ?? null;
    if (v.ammoCharges > 0 && orders.ammo) {
      m.ammo = orders.ammo;
      m.ammoLoaded = v.ammoCharges;
      add(p.ammo, orders.ammo, -v.ammoCharges);
    }
  }
  if (m.officerId != null) state.officers.find((o) => o.id === m.officerId)!.missionId = m.id;
  state.missions.push(m);
  return { ok: true, value: m };
}

/** Hace volver una flota que todavía va de camino (tarda lo mismo que lleva volado). */
export function recallMission(state: GameState, missionId: number, nowMs: number): boolean {
  advance(state, nowMs);
  const m = state.missions.find((x) => x.id === missionId);
  if (!m || m.phase === "vuelta") return false;
  m.returnAt = m.phase === "ida" ? state.now + (state.now - m.departAt) : state.now + (m.arriveAt - m.departAt);
  m.phase = "vuelta";
  m.tickAt = null;
  return true;
}

// ───────────────────────────── Batallas ─────────────────────────────

export function playerBonus(research: Record<TechId, number>): NonNullable<SideInput["bonus"]> {
  const w = TECH_BONUS.weaponPerLevel;
  const r = (t: TechId) => research[t] ?? 0;
  return {
    damage: {
      cinetico: w * (r("balistica") + r("canones_riel")),
      explosivo: w * (r("coheteria") + r("torpedos")),
      termico: w * (r("laseres") + r("plasma")),
      em: w * r("ionica"),
    },
    shield: TECH_BONUS.shieldPerLevel * r("escudos"),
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
  if (state.reports.length > MAX_REPORTS) state.reports.splice(0, state.reports.length - MAX_REPORTS);
  if (r.battle) pushLog(state, { at: r.at, type: "batalla", reportId: report.id, title: r.title, outcome: r.outcome });
  else pushLog(state, { at: r.at, type: "informe", reportId: report.id, title: r.title });
  return report;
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
    fleets: [{
      name: officer ? `Flota de ${officer.name}` : `Flota de ${p.name}`, commander: { level: Math.floor(nc), stars: Math.round((nc % 1) * 6) },
      doctrine: m.doctrine ?? "asalto", groups: groups(m.ships, m.damaged, crewFn(p), m.ammoLoaded ? m.ammo : undefined),
    }],
    bonus: playerBonus(state.research),
  };
  m.ammoLoaded = 0; // la munición especial se gasta en la batalla
  const defender = nestFleet(nest, "defensa", nest.ships, true);
  const battle = resolveBattle({ attacker, defender, terrainId: nest.terrainId, seed: battleSeed(state, m.id * 7 + t % 997) });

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
    at: t, kind: "ataque", title: `Ataque a ${nest.name}`, playerSide: "atacante", battle, outcome, loot, bounty,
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
    m.returnAt = t + (m.arriveAt - m.departAt);
    m.tickAt = null;
  } else m.tickAt = t + terraformTickMs(state);
}

function arrive(state: GameState, m: Mission) {
  const t = m.arriveAt;
  if (m.kind === "exploracion" && m.target.type === "sistema") explore(state, m, m.target.coords, t);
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

function returnHome(state: GameState, m: Mission) {
  const p = getPlanet(state, m.planetId);
  releaseOfficer(state, m.officerId, false, m.returnAt, m.id);
  if (m.ammo && m.ammoLoaded) add(p.ammo, m.ammo, m.ammoLoaded); // vuelve la munición que no se usó
  for (const [id, n] of Object.entries(m.ships)) add(p.ships, id, n);
  p.damaged.push(...m.damaged);
  for (const r of RESOURCES) p.resources[r] += m.cargo[r];
  pushLog(state, { at: m.returnAt, type: "flota_regresa", planetId: p.id, missionId: m.id });
  state.missions.splice(state.missions.indexOf(m), 1);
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
  const ammo = defenseAmmoFor(p, armed);
  if (ammo.charges > 0) add(p.ammo, ammo.type, -ammo.charges);
  const ammoType = ammo.type === "estandar" ? undefined : ammo.type;
  const g = groups(combat, p.damaged.filter((d) => SHIP_CLASSES[d.id]!.combatant), crewFn(p), ammoType);
  if (g.length > 0) fleets.push({ name: officer ? `Guarnición de ${officer.name}` : `Guarnición de ${p.name}`, commander: cmd, doctrine: "defensa", groups: g });
  if (count(p.defenses) > 0)
    fleets.push({
      name: "Defensas planetarias", commander: cmd, doctrine: "defensa", groups: groups(p.defenses, [], 0, ammoType),
      efficiency: Math.max(0.25, energyBalance(p, state.research).ratio),
    });

  let won = false;
  let battle: BattleResult | undefined;
  let rebuilt: Record<string, number> | undefined;
  let pirateSurvivors = raid.ships;
  if (fleets.length > 0) {
    const defender: SideInput = { name: p.name, fleets, bonus: playerBonus(state.research) };
    battle = resolveBattle({ attacker, defender, terrainId: "abierto", seed: battleSeed(state, raid.id * 11) });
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
    at: t, kind: "defensa", title, playerSide: "defensor", battle, outcome, loot, defensesRebuilt: rebuilt,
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
    if (m.phase === "orbita" && m.tickAt != null && m.tickAt <= t) {
      terraformTick(state, m);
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
