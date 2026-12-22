/**
 * Flotas de la fase 2: fabricación de naves y defensas, reparación, límites
 * de flota, misiones con tiempo de viaje (ataque, espionaje y reciclaje),
 * nidos piratas que crecen, reaparecen y lanzan incursiones, e informes de
 * batalla. `advance` (economy.ts) llama a `fleetNextEvent` y
 * `processFleetEventsAt`, así que todo funciona igual sin conexión.
 */
import { BUILDINGS, RESOURCES, type BodyOwnership, type BuildingId, type Resources } from "../data/buildings";
import { FUEL, GOODS, ITEM_VOLUME, MUNITION_LINE, REF_PRICE, TRADE, holdOf, rareYieldOf, type GoodId, type Goods, type HoldId, type ItemId } from "../data/goods";
import { addGoods, addStock, freeStock, goodsShort, goodsTotal, refundGoods, stockOf } from "./industry";
import { bankCluster, clusterAt, clusterEnd, clusterKey, clusterMinedAt, deepShare, defaultOrder, markScanned, scanMs, touchCluster } from "./asteroids";
import { clusterSlots, isRawGood, ORE_INFO } from "../data/asteroids";
import { unitGoodsCost, type MaterialId } from "../data/materials";
import { exposedGood, vaultProtected } from "./vault";
import { aboardOf, depotFree, depotOf, dockSupply, fitNewShip, fleetSupplyCapacity, spendAboard, spendDepot, storeSupply, supplyForDeparture } from "./army";
import { SUPPLY_IDS, emptySupplies, type Supplies } from "../data/weapons";
import { routeLanded } from "./logistics";
import { settleCenterShips } from "./centers";
import { CENTER_EXPORTS } from "../data/centers";
import { stationById, stationCoords, tradeAtStation, missionLoad } from "./market";
import {
  DEFENSE_REBUILD, FACILITY_NAMES, MAX_PRODUCTION_QUEUE, PRODUCTION_BY_ID, REPAIR_COST_FRACTION, REPAIR_DOCK, SATELLITE_LOSSES, UNIT_TIME_DIVISOR,
  type FacilityId, FACILITIES, isAmmoLot, unitBaseCost,
} from "../data/production";
import { AMMO_BY_LOT, AMMO_BY_TYPE, AMMO_LOT, SUPPLY_DEPOT } from "../data/ammo";
import { AMMO_TYPES, ammoFamilies } from "../data/damage";
import { POSTURES, interceptTerrain, type Doctrine } from "../data/terrain";
import { postureAvailable, siegeTerrainFor, spaceTerrain } from "./terrain";
import {
  ammoStored, armyNextEvent, battleXp, classCount, crewOf, diluteCrew, fleetAmmoCapacity, garrisonOfficer, giveCrewXp,
  giveOfficerXp, magazineCapacity, officerBusy, officerNc, processArmyAt, releaseOfficer, usesAmmoType,
  dockSpecial, fitSpecialAboard, specialAboardOf, specialForDeparture,
} from "./army";
import { DEFAULT_FORMATIONS, rowsFor, type Formation } from "../data/formations";
import { scanAdvice } from "./intel";
import {
  convoyRiskParts, eventById, eventMissionArrives, nestVisible, eventMissionCheck, eventTargetName, onNestBattle, onRaidLaunched, onRaidResolved, startPirateCalm, stationBlockade,
} from "./world";
import { attackWorld, civById, civRaidNest, civRaidResolved, onWorldAttackLaunched, raidSourceName, spyWorld, worldById } from "./diplomacy";
import { adaptFleet, adaptStale, observe } from "./adapt";
import { BLOCKADE, blockadeLock, blockadeMs, blockadeOf, blockadeShips, blockadesNextEvent } from "./blockade";
import { NEST_TYPES, OBJECTIVES, PIRATE_NAMES, PIRATE_TIERS, PIRATES, type AttackObjective } from "../data/pirates";
import { TECHS, TECH_BONUS, type TechId } from "../data/research";
import { SHIP_CLASSES, combatBurnOf, hangarOf, hullClassOf, type HullClass } from "../data/ships";
import { COMBAT, SIEGE, resolveBattle } from "../combat/battle";
import { ESCORT_TARGETS, SQUADRON_ORDERS, SQUADRON_TARGETS, type BattleResult, type FireOrder, type FleetInput, type FleetStance, type ShipGroupInput, type SideInput, type SideResult, type SquadronInput } from "../combat/types";
import { createRng } from "../rng";
import { advance, bunkerCapacity, energyBalance, storeFull, moveInQueue, type QueueOptions, type QueueResult } from "./economy";
import { allocate, nextPrio, reprioritize } from "./orders";
import {
  COLONIES, SETTLEMENT_NAMES, canHostFleet, colonyCheck, dockCanRepair, foundSettlement, habitability, isExplored, outpostCheck, ownerOf,
  payTerraformTick, systemAt, terraformCheck, terraformTickMs,
} from "./colonies";
import { bodyKey, findBody, inNeutralZone, systemKey, systemSecurity, type Security } from "../data/universe";
import type { Requirement } from "./economy";
import {
  MAX_REPORTS, PLAYER_ID, defaultGuard, getPlanet, homePlanet, nestBase, pushLog, spreadNest,
  type BattleReport, type DockedOrder, type FleetGroup, type PlanetGuard, type SiegeReport, type Coords, type DamagedShip, type GameState, type MiningStance, type Mission, type MissionKind, type MissionTarget,
  type Blockade, type PirateNest, type Planet, type ProductionItem, type Raid, type TaskForce, type TaskForceFleet, type TradeOrders,
} from "./state";
import { isDetected, processSensorsAt, sensorsNextEvent, stampDetection, visibleRaids } from "./sensors";
import { OUTPOSTS, loseOutpost } from "./outposts";
import { NPC_POWER, capFleet, nestRatio, nestRewardFactor, playerPower } from "./power";
import { biomeSpeed, capitalYardCheck, capitalYardLevels, needsCapitalYard, settleCapLock, unitCostFactor, unitEraRequirements } from "./capital";

const HOUR = 3_600_000;
const ZERO = (): Resources => ({ ferrita: 0, silicio: 0, helio3: 0 });
const add = (a: Record<string, number>, id: string, n: number) => {
  a[id] = (a[id] ?? 0) + n;
  if (a[id] <= 0) delete a[id];
};
export const count = (r: Record<string, number>) => Object.values(r).reduce((a, n) => a + n, 0);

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
export function productionRequirements(p: Planet, unitId: string, research: Record<TechId, number>, state?: GameState): Requirement[] {
  const d = PRODUCTION_BY_ID[unitId];
  if (!d) return [{ kind: "lugar", label: `Unidad desconocida: ${unitId}`, ok: false }];
  const lvl = p.buildings[d.facility] ?? 0;
  const out: Requirement[] = [{ kind: "edificio", id: d.facility, label: `${FACILITY_NAMES[d.facility]} ${d.level}`, ok: lvl >= d.level, have: lvl, need: d.level }];
  // Fase 5b: el Alto Mando que abre la nave (su era).
  out.push(...unitEraRequirements(state, unitId));
  // Fase 5: las naves XL piden el Astillero Capital (o una colonia muy desarrollada, a coste ×4).
  if (needsCapitalYard(unitId)) {
    const yard = capitalYardCheck(state, p, unitId);
    if (state && p.id === state.homeId) {
      const have = p.buildings.astillero_capital ?? 0;
      out.push({ kind: "edificio", id: "astillero_capital", label: "Astillero Capital 1", ok: have >= 1, have, need: 1 });
    } else out.push({ kind: "lugar", label: yard.ok ? `Nave capital en una colonia: coste ×${yard.costFactor}` : yard.reason, ok: yard.ok });
  }
  for (const [t, n] of Object.entries(d.tech) as [TechId, number][]) {
    const have = research[t] ?? 0;
    out.push({ kind: "tecnologia", id: t, label: `${TECHS[t].name} ${n}`, ok: have >= n, have, need: n });
  }
  return out;
}

/** Requisitos de una unidad (instalación y tecnologías). null si se cumplen. */
export function productionLock(p: Planet, unitId: string, research: Record<TechId, number>, state?: GameState): string | null {
  const d = PRODUCTION_BY_ID[unitId];
  if (!d) return `Unidad desconocida: ${unitId}`;
  const lvl = p.buildings[d.facility];
  if (lvl < d.level) return lvl === 0 && d.level === 1 ? `Requiere ${FACILITY_NAMES[d.facility]}` : `Requiere ${FACILITY_NAMES[d.facility]} ${d.level}`;
  const miss = productionRequirements(p, unitId, research, state).find((r) => !r.ok);
  if (!miss) return null;
  return miss.kind === "lugar" ? miss.label : `Requiere ${miss.label}`;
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
  const lock = productionLock(p, unitId, state.research, state);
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
  const k = unitCostFactor(state, p, unitId);
  const cost = unitCost(unitId, n * k);
  const m = opts.wait ? null : missing(p, cost) ?? goodsShort(p, unitGoods(unitId), n * k);
  if (m) return { ok: false, reason: m };
  return { ok: true, value: cost };
}

/** Materiales (placas, componentes, imanes) de una unidad. */
export const unitGoods = (unitId: string): Goods => unitGoodsCost(unitId, unitBaseCost(unitId));

/** Materiales de la próxima unidad de una orden (las reparaciones no piden). */
export function nextUnitGoods(item: ProductionItem): Goods {
  if (item.kind !== "unidad") return {};
  const g = unitGoods(item.unitId);
  const k = item.costFactor ?? 1;
  if (k === 1) return g;
  const out: Goods = {};
  for (const [id, n] of Object.entries(g) as [keyof Goods, number][]) out[id] = n * k;
  return out;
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
  // El dique atiende una tanda a la vez: acaba con la nave que más tarda.
  if (f === "dique_reparacion") {
    const hulls = item.hulls?.slice(item.done, item.done + (item.batch ?? 1)) ?? [];
    return dockWorkMs(item.kind, item.unitId, Math.min(1, ...hulls), p.buildings[f], state.speed, ratio);
  }
  if (item.kind === "reparacion") return repairTimeMs(item.unitId, item.hulls?.[item.done] ?? 0, p.buildings[f], state.speed, ratio);
  // Fase 5: el Astillero Capital suma sus niveles a las naves XL de la capital; el bioma afín acelera el Arsenal.
  const ms = unitTimeMs(item.unitId, p.buildings[f] + capitalYardLevels(state, p, item.unitId), state.speed, ratio);
  return Math.max(1000, Math.round(ms / biomeSpeed(p, f)));
}

/** Lo que cuesta la próxima unidad de una orden (una nave nueva o una reparación). */
export function nextUnitCost(item: ProductionItem, batch = 1): Resources {
  if (item.kind === "desguace") return ZERO();
  if (item.kind === "reparacion" && batch > 1) {
    const out = ZERO();
    for (const hull of item.hulls?.slice(item.done, item.done + batch) ?? []) {
      const c = repairCost(item.unitId, hull);
      for (const r of RESOURCES) out[r] += c[r];
    }
    return out;
  }
  if (item.kind === "reparacion") return repairCost(item.unitId, item.hulls?.[item.done] ?? 0);
  return unitCost(item.unitId, item.costFactor ?? 1);
}

/** Unidades ya pagadas de una orden (las partidas antiguas pagaban todo al encargar). */
export const fundedUnits = (item: ProductionItem) => item.funded ?? item.count;

/** Lo que queda por pagar de una orden. */
export function unpaidCost(item: ProductionItem): Resources {
  const out = ZERO();
  if (item.kind === "desguace") return out;
  if (item.kind === "reparacion") {
    for (const hull of item.hulls?.slice(fundedUnits(item)) ?? []) {
      const c = repairCost(item.unitId, hull);
      for (const r of RESOURCES) out[r] += c[r];
    }
    return out;
  }
  return unitCost(item.unitId, Math.max(0, item.count - fundedUnits(item)) * (item.costFactor ?? 1));
}

/** Encarga `n` naves o defensas. Cada unidad se paga al empezar a fabricarla. */
export function enqueueProduction(state: GameState, planetId: string, unitId: string, n: number, nowMs: number, opts: QueueOptions = {}): FleetCheck<Resources> {
  advance(state, nowMs);
  const check = canProduce(state, planetId, unitId, n, opts);
  if (!check.ok) return check;
  const p = getPlanet(state, planetId);
  const f = facilityOf(unitId);
  const k = unitCostFactor(state, p, unitId);
  p.production[f].push({ kind: "unidad", unitId, count: n, done: 0, funded: 0, paid: ZERO(), unitMs: null, startedAt: null, nextAt: null, prio: nextPrio(state), ...(k !== 1 ? { costFactor: k } : {}) });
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

// ───────────────────────────── Dique de reparaciones ─────────────────────────────

/** Plazas que ocupa una nave en el Dique de reparaciones. */
export function dockBaysOf(unitId: string): number {
  const c = SHIP_CLASSES[unitId]!;
  return c.tags.includes("caza") ? REPAIR_DOCK.bays.caza : REPAIR_DOCK.bays[hullClassOf(c)];
}

/** Plazas del dique a un nivel (0 si no está construido). */
export const dockBays = (level: number): number => (level > 0 ? REPAIR_DOCK.baseBays + REPAIR_DOCK.baysPerLevel * level : 0);

/** Plazas ocupadas ahora por las tandas en marcha. */
export const dockBaysUsed = (p: Planet): number =>
  (p.production.dique_reparacion ?? []).reduce((a, q) => a + (q.nextAt !== null ? (q.batch ?? 1) * dockBaysOf(q.unitId) : 0), 0);

/** ¿Cabe esa nave en el dique del planeta (aunque ahora esté ocupado)? */
export const fitsRepairDock = (p: Planet, unitId: string): boolean =>
  !!SHIP_CLASSES[unitId] && !SHIP_CLASSES[unitId]!.immobile && dockBays(p.buildings.dique_reparacion ?? 0) >= dockBaysOf(unitId);

/** Nivel mínimo del dique para que quepa esa nave. */
export const dockLevelFor = (unitId: string): number => Math.max(1, Math.ceil((dockBaysOf(unitId) - REPAIR_DOCK.baseBays) / REPAIR_DOCK.baysPerLevel));

/** Lo que tarda el dique en reparar o desguazar una nave (las de una tanda van a la vez). */
export function dockWorkMs(kind: ProductionItem["kind"], unitId: string, hull: number, level: number, speed: number, energyRatio = 1): number {
  const k = kind === "desguace" ? REPAIR_DOCK.scrapTime : REPAIR_DOCK.repairTime * (1 - hull);
  return Math.max(1000, Math.round(unitTimeMs(unitId, level, speed, energyRatio) * k));
}

/** Parte del coste que se recupera al desguazar o reprocesar (sube con la investigación Reprocesado). */
export const reprocessYield = (state: GameState) =>
  Math.min(TRADE.reprocessMax, TRADE.reprocessBase + TRADE.reprocessPerLevel * (state.research.reprocesado ?? 0));

/** Lo que devuelve desguazar una nave según su casco (sin los materiales). */
export function scrapValue(state: GameState, unitId: string, hull = 1): Resources {
  const c = SHIP_CLASSES[unitId]!.cost;
  const k = reprocessYield(state) * (REPAIR_DOCK.scrapWreck + (1 - REPAIR_DOCK.scrapWreck) * hull);
  return { ferrita: Math.floor(c.ferrita * k), silicio: Math.floor(c.silicio * k), helio3: Math.floor(c.helio3 * k) };
}

/** Cascos que se desguazarían al pedir `n`: primero las más dañadas, luego las sanas. */
function scrapHulls(p: Planet, unitId: string, n: number): number[] {
  const hurt = p.damaged.filter((d) => d.id === unitId).map((d) => d.hull).sort((a, b) => a - b);
  return [...hurt, ...Array.from({ length: p.ships[unitId] ?? 0 }, () => 1)].slice(0, n);
}

/** Lo que se recupera al desguazar `n` naves de una clase (primero las más dañadas). */
export function scrapQuote(state: GameState, p: Planet, unitId: string, n: number): { count: number; gain: Resources } {
  const hulls = scrapHulls(p, unitId, Math.max(0, Math.floor(n) || 0));
  const gain = ZERO();
  for (const h of hulls) {
    const v = scrapValue(state, unitId, h);
    for (const r of RESOURCES) gain[r] += v[r];
  }
  return { count: hulls.length, gain };
}

/** Manda al Dique de reparaciones `n` naves para desguazarlas. Los recursos llegan al terminar cada tanda. */
export function enqueueScrap(state: GameState, planetId: string, unitId: string, n: number, nowMs: number): FleetCheck<Resources> {
  advance(state, nowMs);
  const p = getPlanet(state, planetId);
  const c = SHIP_CLASSES[unitId];
  if (!c || c.immobile || !PRODUCTION_BY_ID[unitId]) return { ok: false, reason: "Eso no se desguaza en el dique" };
  if (!Number.isInteger(n) || n < 1) return { ok: false, reason: "Elige cuántas" };
  if ((p.buildings.dique_reparacion ?? 0) < 1) return { ok: false, reason: "Requiere Dique de reparaciones" };
  if (!fitsRepairDock(p, unitId)) return { ok: false, reason: `No cabe: requiere Dique de reparaciones ${dockLevelFor(unitId)}` };
  if (p.production.dique_reparacion.length >= MAX_PRODUCTION_QUEUE) return { ok: false, reason: "La cola del dique está llena" };
  const hulls = scrapHulls(p, unitId, n);
  if (hulls.length < n) return { ok: false, reason: `Solo hay ${hulls.length} ${c.name}` };
  const value = scrapQuote(state, p, unitId, n).gain;
  const healthy = Math.max(0, n - p.damaged.filter((d) => d.id === unitId).length);
  // Salen las más dañadas primero (scrapHulls las da en ese orden).
  const worst = p.damaged.filter((d) => d.id === unitId).sort((a, b) => a.hull - b.hull).slice(0, n - healthy);
  p.damaged = p.damaged.filter((d) => !worst.includes(d));
  if (healthy > 0) add(p.ships, unitId, -healthy);
  p.production.dique_reparacion.push({
    kind: "desguace", unitId, count: n, done: 0, funded: 0, hulls, paid: ZERO(), unitMs: null, startedAt: null, nextAt: null, prio: nextPrio(state),
  });
  allocate(state, p, state.now);
  return { ok: true, value };
}

/**
 * Dónde se repara una nave en ese asentamiento: en el Dique de reparaciones si
 * cabe; si no, en su astillero (de una en una). En una luna, en el dique lunar.
 */
export function repairFacility(p: Planet, unitId: string): FacilityId | undefined {
  if (p.kind === "luna") return dockCanRepair(p, unitId) || (p.buildings.dique_lunar ?? 0) > 0 ? "dique_lunar" : undefined;
  if (fitsRepairDock(p, unitId)) return "dique_reparacion";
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
    return { ok: false, reason: "El dique lunar repara cazas y fragatas desde el nivel 2, destructores y cruceros desde el 4 y naves grandes desde el 6 (en lunas medianas o grandes). Las capitales, nunca" };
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
    refundGoods(p, item, left);
  }
  if (item.kind === "reparacion" && isDefense(item.unitId)) {
    const left = item.count - item.done;
    if (left > 0) add((p.wrecked ??= {}), item.unitId, left);
  } else if (item.kind !== "unidad") {
    for (const hull of item.hulls?.slice(item.done) ?? []) {
      if (hull >= 1) add(p.ships, item.unitId, 1);
      else p.damaged.push({ id: item.unitId, hull });
    }
  }
  allocate(state, p, state.now);
  return true;
}

/**
 * Cambia cuántas unidades quedan encargadas en una orden de la cola (sube o
 * baja). No baja de lo hecho más la unidad en marcha (lo pagado de más se
 * devuelve); para quitarla
 * entera, cancelProduction. Las reparaciones no cambian de cantidad.
 */
export function setProductionCount(state: GameState, planetId: string, f: FacilityId, index: number, count: number, nowMs: number): FleetCheck<number> {
  advance(state, nowMs);
  const p = getPlanet(state, planetId);
  const item = p.production[f][index];
  if (!item) return { ok: false, reason: "Esa orden ya no está en la cola" };
  if (item.kind !== "unidad") return { ok: false, reason: "Una reparación o un desguace no cambia de cantidad" };
  if (!Number.isInteger(count)) return { ok: false, reason: "Cantidad no válida" };
  const target = Math.max(productionMinCount(item), count);
  const extra = target - item.count;
  if (extra > 0) {
    const max = PRODUCTION_BY_ID[item.unitId]?.maxPerPlanet;
    if (max != null) {
      const queued = p.production[f].filter((q) => q.unitId === item.unitId).reduce((a, q) => a + q.count - q.done, 0);
      if ((p.defenses[item.unitId] ?? 0) + queued + extra > max) return { ok: false, reason: `Solo puede haber ${max} por planeta` };
    }
    if (isAmmoLot(item.unitId)) {
      const pending = p.production[f].filter((q) => isAmmoLot(q.unitId)).reduce((a, q) => a + q.count - q.done, 0);
      const room = magazineCapacity(p) - ammoStored(p, true) - pending * AMMO_LOT;
      if (extra * AMMO_LOT > room) return { ok: false, reason: `El polvorín está lleno: caben ${Math.max(0, Math.floor(room / AMMO_LOT))} lotes más` };
    }
  }
  // Bajar por debajo de lo ya pagado (partidas antiguas pagaban todo al encargar): se devuelve lo sobrante.
  const funded = fundedUnits(item);
  if (target < funded && funded > 0) {
    const back = (funded - target) / funded;
    for (const r of RESOURCES) {
      const x = Math.floor(item.paid[r] * back);
      p.resources[r] += x;
      item.paid[r] -= x;
    }
    refundGoods(p, item, back);
    item.funded = target;
  }
  item.count = target;
  allocate(state, p, state.now);
  return { ok: true, value: target };
}

/** Lo mínimo a lo que se puede bajar una orden: lo hecho más la unidad que se está fabricando. */
export function productionMinCount(item: ProductionItem): number {
  return Math.max(1, item.done + (item.nextAt !== null ? 1 : 0));
}

/** Cancela la última orden de una instalación: devuelve lo que falta por hacer. */
export function cancelLastProduction(state: GameState, planetId: string, f: FacilityId, nowMs: number): boolean {
  return cancelProduction(state, planetId, f, getPlanet(state, planetId).production[f].length - 1, nowMs);
}

/** Termina la tanda del dique que antes acabe: las reparadas vuelven a la flota y las desguazadas dan sus recursos. */
function processDock(state: GameState, p: Planet, t: number): boolean {
  const list = p.production.dique_reparacion;
  const item = list.filter((q) => q.nextAt !== null && q.nextAt <= t).sort((a, b) => a.nextAt! - b.nextAt!)[0];
  if (!item) return false;
  const at = item.nextAt!;
  const n = item.batch ?? 1;
  if (item.kind === "desguace") {
    for (const hull of item.hulls!.slice(item.done, item.done + n)) {
      const v = scrapValue(state, item.unitId, hull);
      for (const r of RESOURCES) p.resources[r] += v[r];
    }
  } else add(p.ships, item.unitId, n);
  item.done += n;
  item.nextAt = null;
  delete item.batch;
  if (item.done >= item.count) {
    pushLog(state, {
      at, type: "produccion_terminada", planetId: p.id, unitId: item.unitId, count: item.count, repair: item.kind === "reparacion",
      ...(item.kind === "desguace" ? { scrap: true } : {}),
    });
    list.splice(list.indexOf(item), 1);
  }
  allocate(state, p, at);
  return true;
}

function processProduction(state: GameState, p: Planet, t: number): boolean {
  let changed = false;
  for (const f of FACILITIES) {
    allocate(state, p, t);
    if (f === "dique_reparacion") {
      if (processDock(state, p, t)) changed = true;
      continue;
    }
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
  /** Cazas por escuadrón: solo dice cómo se agrupan en pantalla y para la IA (ya no limita nada). */
  squadron: number;
}

/**
 * Las flotas no tienen puestos: llevan las naves que quieras, de cualquier
 * tipo y en cualquier número. Lo que se limita es cuántas flotas de combate
 * (ataque y escolta) tiene el imperio fuera a la vez: FLEET_COMMAND.
 */
export function fleetLimits(p: Planet): FleetLimits {
  return { squadron: Math.min(12, 5 + p.buildings.hangar) };
}

/** Flotas de combate a la vez en todo el imperio: base + 1 por nivel de Estado mayor (que no pasa del Alto Mando). */
export const FLEET_COMMAND = { base: 2, perLevel: 1 };

/** Máximo de flotas de combate (ataque y escolta) fuera a la vez, en todo el imperio. */
export function fleetCap(state: GameState): number {
  return FLEET_COMMAND.base + FLEET_COMMAND.perLevel * (state.research.estado_mayor ?? 0);
}

/** Misiones que gastan una de esas flotas. */
export const usesFleetSlot = (kind: MissionKind) => kind === "ataque" || kind === "escolta";

/** Flotas de combate fuera ahora mismo (de un dueño; por defecto, las tuyas). */
export function combatFleetsOut(state: GameState, owner = PLAYER_ID): number {
  return state.missions.filter((m) => usesFleetSlot(m.kind) && (m.owner ?? PLAYER_ID) === owner).length;
}

const isFighter = (id: string) => SHIP_CLASSES[id]!.tags.includes("caza");
/** Nave minera: lleva torretas, pero cuenta como apoyo y no sirve para atacar. */
export const isMiner = (id: string) => !!SHIP_CLASSES[id]?.mining;
/** Nave de guerra: combate en la línea y no es minera. */
export const isWarship = (id: string) => !!SHIP_CLASSES[id]?.combatant && !SHIP_CLASSES[id]?.immobile && !isMiner(id) && !SHIP_CLASSES[id]?.civil;
const isSupport = (id: string) => (isMiner(id) || !SHIP_CLASSES[id]!.combatant || !!SHIP_CLASSES[id]!.civil) && !SHIP_CLASSES[id]!.immobile && id !== "sonda";
/** Nave logística (suministros de munición y combustible). */
export const isLogistics = (id: string) => !!SHIP_CLASSES[id]?.logistics;
/** Las que no son transportes aunque tengan bodega. */
const NOT_FREIGHTERS = new Set(["sonda", "reciclador", "colonizadora", "nave_avanzada", "terraformadora"]);
/**
 * Transporte: nave civil con bodega de carga general, de cualquier clase
 * (cargueros S a XL, transportes rápido y blindado, granelero, mercante armado).
 */
export function isFreighter(id: string): boolean {
  const c = SHIP_CLASSES[id];
  if (!c || c.immobile || (c.cargo ?? 0) <= 0 || NOT_FREIGHTERS.has(id)) return false;
  return (!c.combatant || !!c.civil) && !c.mining && !c.logistics && !c.repair;
}

// ───────────────────────────── Papeles de las naves ─────────────────────────────

/** Papel de una nave dentro de la flota (solo para agruparlas en pantalla; no limita). */
export type SlotRole = "militar" | "logistico" | "transporte" | "minero";
export const SLOT_ROLES: readonly SlotRole[] = ["militar", "logistico", "transporte", "minero"];
export const SLOT_ROLE_NAMES: Record<SlotRole, { name: string; one: string; text: string }> = {
  militar: { name: "Militares", one: "militar", text: "Naves de guerra: cazas, fragatas y más grandes." },
  logistico: { name: "Logísticos", one: "logístico", text: "Naves de suministro, cisternas y de reparación: munición, hélix y casco lejos de casa." },
  transporte: { name: "Transporte", one: "de transporte", text: "Cargueros y transportes (botín, mena y carga), recicladores y colonizadoras." },
  minero: { name: "Mineros", one: "minero", text: "Naves mineras, dragas y nodrizas mineras." },
};

/** Papel de una nave (null: ninguno, como las sondas). */
export function slotRole(id: string): SlotRole | null {
  const c = SHIP_CLASSES[id];
  if (!c || c.immobile || id === "sonda") return null;
  if (isMiner(id)) return "minero";
  if (isLogistics(id) || c.repair) return "logistico";
  if (isFreighter(id) || !c.combatant || c.civil) return "transporte";
  return "militar";
}

/** Cuántas naves de cada papel lleva un grupo (los cazas, por escuadrones). */
export function fleetPositions(p: Planet, ships: Record<string, number>): { military: number; support: number; roles: Record<SlotRole, number> } {
  const sq = fleetLimits(p).squadron;
  const roles: Record<SlotRole, number> = { militar: 0, logistico: 0, transporte: 0, minero: 0 };
  let support = 0;
  for (const [id, n] of Object.entries(ships)) {
    if (n <= 0) continue;
    const r = slotRole(id);
    if (isSupport(id)) support += n;
    if (!r) continue;
    roles[r] += r === "militar" && isFighter(id) ? Math.ceil(n / sq) : n;
  }
  return { military: roles.militar, support, roles };
}

/** Las mineras no van a atacar ni a escoltar (cualquier otra mezcla vale, sin límite de naves). */
export function slotsCheck(kind: MissionKind, ships: Record<string, number>): FleetCheck {
  if (usesFleetSlot(kind) && Object.entries(ships).some(([id, n]) => n > 0 && isMiner(id))) return { ok: false, reason: "Las naves mineras no van a atacar: mándalas a minar" };
  return { ok: true };
}

// ───────────────────────────── Flotas organizadas ─────────────────────────────

/** Flotas con nombre del asentamiento. */
export function fleetGroupsOf(state: GameState, planetId?: string): FleetGroup[] {
  const all = (state.fleetGroups ??= []);
  return planetId ? all.filter((g) => g.planetId === planetId) : all;
}

/** Misión en curso de una flota organizada (si ha salido). */
export const groupMission = (state: GameState, groupId: number) => state.missions.find((m) => m.groupId === groupId);

/**
 * Reparto de las naves atracadas entre las flotas del asentamiento que están
 * en casa: cada nave pertenece a una sola flota. Se reparte en el orden de las
 * flotas; si faltan naves (perdidas o enviadas sueltas), las últimas se quedan cortas.
 */
export function fleetAllocation(state: GameState, planetId: string): Record<number, Record<string, number>> {
  const p = state.planets.find((x) => x.id === planetId);
  const left = p ? dockedShips(p) : {};
  const out: Record<number, Record<string, number>> = {};
  for (const g of fleetGroupsOf(state, planetId)) {
    if (groupMission(state, g.id)) continue;
    const mine: Record<string, number> = {};
    for (const [id, n] of Object.entries(g.ships)) {
      const k = Math.min(n, left[id] ?? 0);
      if (k > 0) { mine[id] = k; left[id]! -= k; }
    }
    out[g.id] = mine;
  }
  return out;
}

/** Naves de una flota organizada que están atracadas y son suyas ahora (sanas y dañadas), y las que faltan. */
export function groupReady(state: GameState, g: FleetGroup): { ships: Record<string, number>; missing: Record<string, number> } {
  const mine = fleetAllocation(state, g.planetId)[g.id] ?? {};
  const ships: Record<string, number> = {};
  const missing: Record<string, number> = {};
  for (const [id, n] of Object.entries(g.ships)) {
    if (n <= 0) continue;
    const k = mine[id] ?? 0;
    if (k > 0) ships[id] = k;
    if (n > k) missing[id] = n - k;
  }
  return { ships, missing };
}

/** Crea o cambia una flota organizada (nombre, nave insignia, naves y órdenes por defecto). */
export function saveFleetGroup(state: GameState, g: Omit<FleetGroup, "id"> & { id?: number }): FleetCheck<FleetGroup> {
  const p = state.planets.find((x) => x.id === g.planetId);
  if (!p || !canHostFleet(p)) return { ok: false, reason: "Ese asentamiento no puede tener flotas" };
  const name = g.name.trim().slice(0, 40);
  if (!name) return { ok: false, reason: "Ponle nombre a la flota" };
  const ships: Record<string, number> = {};
  for (const [id, n] of Object.entries(g.ships)) {
    const c = SHIP_CLASSES[id];
    const k = Math.floor(n);
    if (!c || c.immobile || !(k > 0)) continue;
    ships[id] = k;
  }
  if (count(ships) === 0) return { ok: false, reason: "Una flota necesita al menos una nave" };
  if (g.flagship && !ships[g.flagship]) return { ok: false, reason: "La nave insignia tiene que ir en la flota" };
  const list = fleetGroupsOf(state);
  if (list.some((x) => x.id !== g.id && x.planetId === g.planetId && x.name.toLowerCase() === name.toLowerCase())) return { ok: false, reason: "Ya hay una flota con ese nombre aquí" };
  const clean: FleetGroup = { id: g.id ?? state.nextId++, planetId: g.planetId, name, ships, flagship: g.flagship || undefined };
  if (g.formation) clean.formation = g.formation;
  if (g.doctrine) clean.doctrine = g.doctrine;
  if (g.officerId != null) clean.officerId = g.officerId;
  if (g.fireOrder && g.fireOrder !== "equilibrado") clean.fireOrder = g.fireOrder;
  if (g.fleetStance && g.fleetStance !== "asaltar") clean.fleetStance = g.fleetStance;
  // Sin escuadrones en el cambio se conservan los que ya tenía (una lista vacía los borra).
  const sq = cleanSquadrons(g.squadrons ?? list.find((x) => x.id === clean.id)?.squadrons, ships);
  if (sq) clean.squadrons = sq;
  const i = list.findIndex((x) => x.id === clean.id);
  if (i >= 0) list[i] = clean;
  else list.push(clean);
  return { ok: true, value: clean };
}

/** Bajas con las que un escuadrón puede retirarse (fracción de sus naves). */
export const SQUADRON_RETREATS = [0.25, 0.5, 0.75] as const;

/**
 * Escuadrones válidos: con nombre, órdenes conocidas y solo clases móviles
 * (con `ships`, solo las que lleva la flota); cada clase en uno solo. Sin
 * ninguno que sirva: undefined.
 */
export function cleanSquadrons(list: SquadronInput[] | undefined, ships?: Record<string, number>): SquadronInput[] | undefined {
  if (!Array.isArray(list)) return undefined;
  const used = new Set<string>();
  const out: SquadronInput[] = [];
  for (const s of list.slice(0, 8)) {
    if (!s || typeof s !== "object") continue;
    const classes = [...new Set(Array.isArray(s.classes) ? s.classes : [])].filter((id) => {
      const c = SHIP_CLASSES[id];
      return !!c && !c.immobile && !used.has(id) && (!ships || (ships[id] ?? 0) > 0);
    });
    if (classes.length === 0) continue;
    for (const id of classes) used.add(id);
    const x: SquadronInput = { name: (String(s.name ?? "").trim() || `Escuadrón ${out.length + 1}`).slice(0, 30), classes };
    if (s.order && SQUADRON_ORDERS.includes(s.order) && s.order !== "atacar") x.order = s.order;
    if (x.order === "escoltar") x.escort = s.escort && ESCORT_TARGETS.includes(s.escort) ? s.escort : "flota";
    if (s.target && SQUADRON_TARGETS.includes(s.target) && s.target !== "auto") x.target = s.target;
    if (s.retreatAt !== undefined && (SQUADRON_RETREATS as readonly number[]).includes(s.retreatAt)) x.retreatAt = s.retreatAt;
    out.push(x);
  }
  return out.length > 0 ? out : undefined;
}

/** Naves atracadas del asentamiento (sanas y dañadas, sin contar las fijas). */
export function dockedShips(p: Planet): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, n] of Object.entries(p.ships)) if (n > 0 && !SHIP_CLASSES[id]?.immobile) out[id] = n;
  for (const d of p.damaged) if (!SHIP_CLASSES[d.id]?.immobile) out[d.id] = (out[d.id] ?? 0) + 1;
  return out;
}

/**
 * Naves atracadas que no están asignadas a ninguna flota organizada. Una nave
 * pertenece a una sola flota: las flotas que están fuera no retienen nada aquí.
 * `except` deja fuera del cálculo las flotas indicadas (las que se están editando).
 */
export function unassignedShips(state: GameState, planetId: string, except: number[] = []): Record<string, number> {
  const p = state.planets.find((x) => x.id === planetId);
  if (!p) return {};
  const free = dockedShips(p);
  for (const [gid, ships] of Object.entries(fleetAllocation(state, planetId))) {
    if (except.includes(Number(gid))) continue;
    for (const [id, n] of Object.entries(ships)) free[id] = (free[id] ?? 0) - n;
  }
  for (const id of Object.keys(free)) if (!(free[id]! > 0)) delete free[id];
  return free;
}

/**
 * Guarda de una vez el reparto de naves entre varias flotas del mismo
 * asentamiento: la que se crea o edita y las que ceden o liberan naves. Una
 * flota que se queda sin naves se disuelve. Todo o nada.
 */
export function saveFleetGroups(state: GameState, planetId: string, groups: (Omit<FleetGroup, "id"> & { id?: number })[]): FleetCheck<FleetGroup[]> {
  const p = state.planets.find((x) => x.id === planetId);
  if (!p) return { ok: false, reason: "Ese asentamiento no existe" };
  const ids = groups.map((g) => g.id).filter((x): x is number => x != null);
  if (ids.some((id) => groupMission(state, id))) return { ok: false, reason: "Una flota que está fuera no se puede repartir hasta que vuelva" };
  const free = unassignedShips(state, planetId, ids);
  const want: Record<string, number> = {};
  for (const g of groups) for (const [id, n] of Object.entries(g.ships)) if (n > 0) want[id] = (want[id] ?? 0) + Math.floor(n);
  for (const [id, n] of Object.entries(want)) {
    if (n > (free[id] ?? 0)) return { ok: false, reason: `No hay tantas naves ${SHIP_CLASSES[id]?.name ?? id} sin flota: ${free[id] ?? 0} libres` };
  }
  const trial = structuredClone(state);
  const saved: FleetGroup[] = [];
  for (const g of groups) {
    if (count(g.ships) === 0) {
      if (g.id != null) deleteFleetGroup(trial, g.id);
      continue;
    }
    const r = saveFleetGroup(trial, { ...g, planetId });
    if (!r.ok) return { ok: false, reason: `${g.name.trim() || "Flota"}: ${r.reason}` };
    saved.push(r.value);
  }
  state.fleetGroups = trial.fleetGroups;
  state.nextId = trial.nextId;
  return { ok: true, value: saved };
}

export function deleteFleetGroup(state: GameState, id: number): boolean {
  const list = fleetGroupsOf(state);
  const i = list.findIndex((x) => x.id === id);
  if (i < 0) return false;
  list.splice(i, 1);
  return true;
}

/** Nombre de una flota en vuelo: el suyo, el de su oficial o el de su planeta. */
export function missionFleetName(state: GameState, m: Mission): string {
  if (m.fleetName) return m.fleetName;
  const o = m.officerId != null ? state.officers.find((x) => x.id === m.officerId) : undefined;
  return o ? `Flota de ${o.name}` : `Flota de ${state.planets.find((p) => p.id === m.planetId)?.name ?? "tu imperio"}`;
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

/** Hélix del viaje de ida y vuelta (la Eficiencia de combustible lo rebaja). */
export function fuelCost(ships: Record<string, number>, dist: number, research?: Record<TechId, number>): number {
  let f = 0;
  // Los cazas que caben en los hangares de la flota viajan a bordo sin gastar.
  let bays = 0;
  for (const [id, n] of Object.entries(ships)) bays += n * hangarOf(id);
  const fighters = Object.entries(ships)
    .filter(([id]) => SHIP_CLASSES[id]!.tags.includes("caza"))
    .sort(([a], [b]) => (SHIP_CLASSES[b]!.fuel ?? 0) - (SHIP_CLASSES[a]!.fuel ?? 0));
  const carried: Record<string, number> = {};
  for (const [id, n] of fighters) { const k = Math.min(n, bays); carried[id] = k; bays -= k; }
  for (const [id, n] of Object.entries(ships)) f += (n - (carried[id] ?? 0)) * (SHIP_CLASSES[id]!.fuel ?? 0) * (dist / 1000) * FUEL_RATE;
  const saving = Math.min(TECH_BONUS.fuelSavingMax, TECH_BONUS.fuelSavingPerLevel * (research?.eficiencia_combustible ?? 0));
  return Math.max(1, Math.ceil(f * (1 - saving)));
}

/** Bodegas de una flota, en volumen (ver `ITEM_VOLUME`). */
export type Holds = Record<HoldId, number>;
const SUPPLY_GOOD = { proyectil: "municion", misil: "misiles", celda: "celda_energia" } as const;

/** Bodegas de una nave: carga general, tanques de carga (hélix) y pañol de munición. */
export function shipHolds(id: string): Holds {
  const c = SHIP_CLASSES[id];
  const out: Holds = { general: 0, combustible: 0, municion: 0 };
  if (!c) return out;
  out.general = shipCargo(id);
  out.combustible = (c.holds?.combustible ?? 0) + (c.logistics?.fuel ?? 0) * ITEM_VOLUME.helix;
  out.municion = (c.holds?.municion ?? 0) + warshipAmmoHold(id);
  for (const l of SUPPLY_IDS) out.municion += (c.logistics?.ammo?.[l] ?? 0) * ITEM_VOLUME[SUPPLY_GOOD[l]];
  return out;
}

export function holdsOf(ships: Record<string, number>, damaged: { id: string }[] = []): Holds {
  const out: Holds = { general: 0, combustible: 0, municion: 0 };
  const add = (id: string, n: number) => {
    const h = shipHolds(id);
    for (const k of ["general", "combustible", "municion"] as HoldId[]) out[k] += n * h[k];
  };
  for (const [id, n] of Object.entries(ships)) if (n > 0) add(id, n);
  for (const d of damaged) add(d.id, 1);
  return out;
}

/** Volumen que ocupa una carga en cada bodega. */
export function loadVolumes(cargo: Resources | undefined, goods: Goods | undefined): Holds {
  const out: Holds = { general: 0, combustible: 0, municion: 0 };
  for (const r of RESOURCES) out.general += (cargo?.[r] ?? 0) * ITEM_VOLUME[r];
  for (const g of GOODS) {
    const n = goods?.[g] ?? 0;
    if (n > 0) out[holdOf(g)] += n * ITEM_VOLUME[g];
  }
  return out;
}

/** Hélix de un asentamiento (el combustible de las naves). */
export const fuelStock = (p: Planet) => stockOf(p, FUEL);

/**
 * Bodega general de una nave del jugador. Las naves de guerra no llevan carga:
 * su bodega es un pañol para la munición que recogen (ver `warshipAmmoHold`).
 */
export function shipCargo(id: string): number {
  const c = SHIP_CLASSES[id];
  if (!c) return 0;
  return isWarship(id) ? 0 : c.cargo ?? 0;
}

/** Pañol de una nave de guerra: solo munición saqueada (la suya va en las armas). */
export const WARSHIP_AMMO_HOLD = 0.5;
export function warshipAmmoHold(id: string): number {
  const c = SHIP_CLASSES[id];
  return c && isWarship(id) ? Math.round((c.cargo ?? 0) * WARSHIP_AMMO_HOLD) : 0;
}

/** Lo que cabe en la bodega de carga general (mena y materiales). */
export function cargoCapacity(ships: Record<string, number>, damaged: DamagedShip[] = []): number {
  let c = 0;
  for (const [id, n] of Object.entries(ships)) c += n * shipCargo(id);
  for (const d of damaged) c += shipCargo(d.id);
  return c;
}

/** Bodega de una flota pirata o enemiga (saquean con todo lo que tienen). */
export function raiderCargo(ships: Record<string, number>): number {
  let c = 0;
  for (const [id, n] of Object.entries(ships)) c += n * (SHIP_CLASSES[id]?.cargo ?? 0);
  return c;
}

export function targetCoords(state: GameState, target: MissionTarget): Coords {
  if (target.type === "estacion") {
    const st = stationById(state, target.stationId);
    return st ? stationCoords(st) : { ...homePlanet(state).coords };
  }
  if (target.type === "nido") return state.nests.find((n) => n.id === target.nestId)!.coords;
  if (target.type === "suceso") return { ...target.coords };
  if (target.type === "orbita" || target.type === "incursion") return getPlanet(state, target.planetId).coords;
  if (target.type === "sistema") return { ...target.coords, position: 8 };
  if (target.type === "mundo") {
    const w = worldById(state, target.worldId);
    return w ? { ...w.coords } : { ...homePlanet(state).coords };
  }
  if (target.type === "cumulo") return { ...clusterAt(state, target.coords, target.slot).coords };
  const body = findBody(systemAt(state, target.coords), target.body);
  return { galaxy: target.coords.galaxy, system: target.coords.system, position: body?.position ?? target.coords.position };
}

export function targetName(state: GameState, target: MissionTarget): string {
  if (target.type === "estacion") return stationById(state, target.stationId)?.name ?? "Mercado";
  if (target.type === "nido") return state.nests.find((n) => n.id === target.nestId)?.name ?? "Nido";
  if (target.type === "suceso") return eventTargetName(state, target);
  if (target.type === "orbita") return `Órbita de ${getPlanet(state, target.planetId).name}`;
  if (target.type === "incursion") {
    const raid = state.raids.find((r) => r.id === target.raidId);
    return raid ? `Incursión de ${raidSourceName(state, raid)} hacia ${getPlanet(state, target.planetId).name}` : "Incursión interceptada";
  }
  if (target.type === "mundo") {
    const w = worldById(state, target.worldId);
    return w ? `${w.name} (${w.group})` : "Mundo arrasado";
  }
  const sys = systemAt(state, target.coords);
  if (target.type === "sistema") return `Sistema ${sys.name} [${sys.galaxy}:${sys.system}]`;
  if (target.type === "cumulo") return `${clusterAt(state, target.coords, target.slot).name} · ${sys.name} [${sys.galaxy}:${sys.system}]`;
  return findBody(sys, target.body)?.name ?? target.body;
}

/** Nombre de la misión (la exploración de un cúmulo es una prospección). */
export const missionName = (kind: MissionKind, target?: MissionTarget) =>
  kind === "exploracion" && target?.type === "cumulo" ? "Prospección" : MISSION_NAMES[kind];

const MISSION_NAMES: Record<MissionKind, string> = {
  ataque: "Ataque", espionaje: "Espionaje", reciclaje: "Reciclaje", exploracion: "Exploración",
  colonizacion: "Colonización", puesto: "Puesto avanzado", terraformacion: "Terraformación",
  mineria: "Minería", despliegue: "Despliegue", transporte: "Transporte", comercio: "Comercio", escolta: "Escolta",
};

/** Cuándo ocurre lo próximo de una misión. */
const missionTime = (m: Mission) => (m.phase === "ida" ? m.arriveAt : m.phase === "vuelta" ? m.returnAt : m.tickAt ?? Infinity);

/** Órdenes de una flota. */
export interface FleetOrders {
  officerId?: number | null;
  /** Minería en un cúmulo: orden de prioridad de los asteroides (índices). Sin él, lo más valioso primero. */
  miningOrder?: number[];
  doctrine?: Doctrine;
  /**
   * Munición especial que se carga: cargas por tipo (como mucho una por
   * familia de armas). Sin cantidad (`undefined`), todas las que caben y haya.
   */
  ammoLoads?: Record<string, number | undefined>;
  /** Antiguo: un solo tipo de munición especial y sus cargas. Ahora `ammoLoads`. */
  ammo?: string;
  ammoCharges?: number;
  /** Helio-3 que se carga en los tanques (por defecto, justo lo del viaje de ida y vuelta). */
  fuel?: number;
  /** Asentamiento propio al que vuelve la flota (planeta, o luna con dique). */
  returnTo?: string;
  /** Minería: qué hacer si aparecen piratas. */
  stance?: MiningStance;
  /** Ataque: qué se busca (por defecto, contra un nido, la destrucción total). */
  objective?: AttackObjective;
  /** Formación en combate (id). */
  formation?: string;
  /** Transporte, despliegue y comercio: recursos que lleva. */
  cargo?: Resources;
  /** Transporte, despliegue y comercio: bienes (raros y refinados) que lleva. */
  goods?: Goods;
  /** Comercio: qué vender y qué comprar al llegar. */
  trade?: TradeOrders;
  /** Flota organizada de la que sale, su nombre y su nave insignia (clase). */
  groupId?: number;
  fleetName?: string;
  flagship?: string;
  /** Llegar a esta hora de la partida (para que varias flotas lleguen juntas). */
  arriveAt?: number;
  /** Ataque conjunto (lo pone `sendTaskForce`). */
  jointId?: number;
  /** Va en convoy con las demás del ataque conjunto (lo pone `sendTaskForce`). */
  convoy?: boolean;
  /** Fase 8: orden de fuego y papel entre flotas. */
  fireOrder?: FireOrder;
  fleetStance?: FleetStance;
  /** Escuadrones (si faltan y sale de una flota organizada, los de esa flota). */
  squadrons?: SquadronInput[];
  /** Con «proteger», en `sendFleets`: índice de la flota (del mismo envío) a la que protege. */
  protects?: number;
  /** Ataque: si tras las rondas hay empate, retirada táctica, reagrupación y otra vez al ataque sin cuartel. */
  noQuarter?: boolean;
}

export interface MissionPlan {
  /** Cargas de munición especial que se cargan (en total y por tipo). */
  ammoCharges: number;
  ammoLoads: Record<string, number>;
  /** Por tipo elegido: cuántas caben en las armas que la usan y cuántas hay en el polvorín. */
  ammoRoom: Record<string, { room: number; have: number; aboard: number }>;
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
  /** Reserva recomendada para maniobrar y huir en combate. */
  combatReserve: number;
  fuelOneWay: number;
  tank: number;
  /** Con lo cargado no llega para volver: la vuelta irá a la deriva. */
  drift: boolean;
  cargo: number;
  /** Bodegas de la flota y lo que queda libre después del hélix y la munición del viaje (volumen). */
  holds: Holds;
  free: Holds;
  /** Minería: extracción por hora, bodega de mena y tiempo hasta llenarla. */
  mining?: { perHour: number; hold: number; fillMs: number; security: Security; pirateChance: number; escorts: number };
}

const hasHold = (id: string) => {
  const h = shipHolds(id);
  return h.general + h.combustible + h.municion > 0;
};

/** Naves que puede llevar cada misión (las demás no se ofrecen). */
export function missionAllows(kind: MissionKind, id: string): boolean {
  const c = SHIP_CLASSES[id];
  if (!c || c.immobile) return false;
  // Las naves de carga (de cualquier clase), las de logística y las de reparación o escudos acompañan cualquier misión.
  const escort = isFreighter(id) || isLogistics(id) || !!c.repair;
  switch (kind) {
    case "ataque":
    case "escolta":
      return isWarship(id) || escort;
    case "espionaje":
      return id === "sonda" || escort;
    case "exploracion":
      return id === "sonda" || id === "sonda_minera" || escort;
    case "reciclaje":
      return id === "reciclador" || escort;
    case "colonizacion":
      return id === "colonizadora" || escort;
    case "puesto":
      // Puesto avanzado: la nave de avanzada; ocupar una luna (base lunar) sigue pidiendo colonizadora.
      return id === "nave_avanzada" || id === "colonizadora" || escort;
    case "terraformacion":
      return id === "terraformadora" || escort;
    case "mineria":
      return isMiner(id) || isWarship(id) || escort;
    case "transporte":
      // Fase 7: las naves de guerra pueden ir de escolta armada (no llevan carga).
      return ((!c.combatant || !!c.civil) && hasHold(id) && id !== "colonizadora") || escort || isWarship(id);
    case "despliegue":
      return true;
    case "comercio":
      return !isMiner(id) && id !== "sonda" && id !== "colonizadora" && id !== "terraformadora" && (hasHold(id) || isWarship(id) || escort);
  }
}

/** Misiones que llevan carga: se entrega en el destino (en una colonización, a la nueva colonia). */
export const CARGO_MISSIONS: readonly MissionKind[] = ["transporte", "despliegue", "comercio", "colonizacion", "puesto"];
export const carriesCargo = (kind: MissionKind) => CARGO_MISSIONS.includes(kind);

/** Cómo de peligrosas son las regiones para una flota minera: probabilidad de que aparezcan piratas. */
export const MINING = {
  pirateChance: { alta: 0.12, baja: 0.4, sin_ley: 0.7 } as Record<Security, number>,
  /** Si se pierde la batalla, los piratas se llevan esta parte de la mena. */
  lootOnDefeat: 0.5,
  /** Reparto base de la mena (asteroides y el resto de cuerpos). */
  mixAsteroid: { ferrita: 0.6, silicio: 0.35, helio3: 0.05 } as Resources,
  mixBody: { ferrita: 0.5, silicio: 0.35, helio3: 0.15 } as Resources,
  /** Gigantes gaseosos: las naves mineras recogen sobre todo helio-3 de su atmósfera. */
  mixGas: { ferrita: 0.04, silicio: 0.06, helio3: 0.9 } as Resources,
};

export const securityAt = (state: GameState, c: Coords): Security =>
  systemSecurity(state.seed, c, homePlanet(state).coords);

/** Extracción y bodega de mena de un grupo de naves. */
export function miningCapacity(state: GameState, ships: Record<string, number>, damaged: DamagedShip[] = []): { perHour: number; hold: number } {
  const rate = 1 + TECH_BONUS.miningRatePerLevel * (state.research.laseres_extraccion ?? 0) + 0.05 * (state.research.coordinacion_minera ?? 0);
  const holdK = 1 + TECH_BONUS.miningHoldPerLevel * (state.research.bodegas_mineras ?? 0);
  let perHour = 0;
  let hold = 0;
  const one = (id: string, n: number) => {
    const c = SHIP_CLASSES[id]!;
    if (c.mining) {
      perHour += n * c.mining.rate * rate * state.speed;
      hold += n * c.mining.hold * holdK;
    } else if (isFreighter(id)) hold += n * (c.cargo ?? 0); // cargueros: más bodega, más tiempo minando
  };
  for (const [id, n] of Object.entries(ships)) one(id, n);
  for (const d of damaged) one(d.id, 1);
  return { perHour, hold: Math.floor(hold) };
}

/** Reparto de la mena de un cuerpo según su tipo y sus bonos. */
export function miningMix(state: GameState, c: Coords, bodyId: string): Resources {
  const body = findBody(systemAt(state, c), bodyId);
  const gas = body?.kind === "planeta" && body.type === "gaseoso";
  const base = body?.kind === "asteroide" ? MINING.mixAsteroid : gas ? MINING.mixGas : MINING.mixBody;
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
  // Fase 9: de un mundo bloqueado solo salen naves de guerra y sondas.
  const locked = blockadeLock(state, planetId, kind);
  if (locked) return { ok: false, reason: locked };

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

  if (kind === "exploracion" && target.type === "cumulo") {
    if (!chosen.sonda_minera) return { ok: false, reason: "Para prospectar un cúmulo hace falta una sonda minera" };
  } else if ((kind === "espionaje" || kind === "exploracion") && !chosen.sonda) return { ok: false, reason: "Hace falta al menos una sonda" };
  if (kind === "reciclaje" && (!chosen.reciclador || Object.keys(chosen).some(isWarship)))
    return { ok: false, reason: "Para reciclar hacen falta recicladores (y ninguna nave de guerra)" };
  if (kind === "ataque" && !Object.keys(chosen).some(isWarship)) return { ok: false, reason: "Un ataque necesita naves de combate" };
  if (kind === "escolta" && !Object.keys(chosen).some(isWarship)) return { ok: false, reason: "Una escolta necesita naves de combate" };
  if (kind === "ataque" && Object.keys(chosen).some(isMiner)) return { ok: false, reason: "Las naves mineras no van a atacar: mándalas a minar" };
  for (const id of Object.keys(chosen)) {
    if (!missionAllows(kind, id)) return { ok: false, reason: `${SHIP_CLASSES[id]!.name} no puede ir en esta misión` };
  }

  let dest: Planet | undefined;
  let mining: MissionPlan["mining"];
  if (kind === "exploracion" && target.type === "cumulo") {
    if (!isExplored(state, target.coords)) return { ok: false, reason: "Explora antes el sistema con una sonda" };
    if (target.slot < 0 || target.slot >= clusterSlots(state.seed, target.coords.galaxy, target.coords.system)) return { ok: false, reason: "Ese cúmulo no existe" };
    if (clusterAt(state, target.coords, target.slot).empty) return { ok: false, reason: "El cúmulo está vacío: espera a que llegue otro" };
  } else if (kind === "exploracion") {
    if (target.type !== "sistema") return { ok: false, reason: "Se explora un sistema" };
    if (isExplored(state, target.coords)) return { ok: false, reason: "Ese sistema ya está explorado" };
  } else if (kind === "colonizacion" || kind === "puesto" || kind === "terraformacion") {
    if (target.type !== "cuerpo") return { ok: false, reason: "Elige un planeta, una luna o un asteroide" };
    if (!isExplored(state, target.coords)) return { ok: false, reason: "Explora antes el sistema con una sonda" };
    const check = kind === "colonizacion" ? colonyCheck(state, target.coords, target.body) : kind === "puesto" ? outpostCheck(state, target.coords, target.body) : terraformCheck(state, target.coords, target.body);
    if (!check.ok) return check;
    const need = settlerFor(kind, kind === "terraformacion" ? undefined : (check as { kind?: BodyOwnership }).kind);
    if (!chosen[need]) return { ok: false, reason: `Hace falta una ${SHIP_CLASSES[need]!.name.toLowerCase()}` };
    // Cupo por era: cuentan también las naves que ya van a fundar.
    if (kind !== "terraformacion") {
      const settles = (check as { kind?: BodyOwnership }).kind;
      const slot = settles === "planeta" ? "colonias" : "puestos";
      const home = homePlanet(state);
      const capitalMoon = settles === "luna" && target.coords.galaxy === home.coords.galaxy && target.coords.system === home.coords.system && target.body.startsWith(`${home.body}l`);
      const flying = state.missions.filter((m) => (slot === "colonias" ? m.kind === "colonizacion" : m.kind === "puesto")).length;
      const cap = capitalMoon ? null : settleCapLock(state, slot, flying);
      if (cap) return { ok: false, reason: cap };
    }
    const busy = state.missions.some((m) => m.kind === kind && m.target.type === "cuerpo" && m.target.body === target.body && m.target.coords.galaxy === target.coords.galaxy && m.target.coords.system === target.coords.system);
    if (busy) return { ok: false, reason: "Ya hay una nave tuya de camino a ese cuerpo" };
  } else if (kind === "mineria" && target.type === "cumulo") {
    if (!Object.keys(chosen).some(isMiner)) return { ok: false, reason: "Hace falta al menos una nave minera" };
    if (!isExplored(state, target.coords)) return { ok: false, reason: "Explora antes el sistema con una sonda" };
    if (target.slot < 0 || target.slot >= clusterSlots(state.seed, target.coords.galaxy, target.coords.system)) return { ok: false, reason: "Ese cúmulo no existe" };
    if (clusterAt(state, target.coords, target.slot).empty) return { ok: false, reason: "El cúmulo está vacío: espera a que llegue otro" };
    // Fase 4: con el Almacén de menas al 100 %, la descarga se para: no salen mineros a por mena.
    if (storeFull(p, "cobre")) return { ok: false, reason: `El Almacén de menas de ${p.name} está lleno: amplíalo, vende o funde mena antes de mandar mineros a un cúmulo` };
  } else if (kind === "mineria") {
    if (target.type !== "cuerpo") return { ok: false, reason: "Se mina un cúmulo de asteroides o un gigante gaseoso" };
    if (!Object.keys(chosen).some(isMiner)) return { ok: false, reason: "Hace falta al menos una nave minera" };
    if (!isExplored(state, target.coords)) return { ok: false, reason: "Explora antes el sistema con una sonda" };
    const body = findBody(systemAt(state, target.coords), target.body);
    if (!body) return { ok: false, reason: "Ese cuerpo no existe" };
    if (!(body.kind === "planeta" && body.type === "gaseoso")) return { ok: false, reason: "La mena se saca de los cúmulos de asteroides; de un planeta solo se recoge el helio-3 de un gigante gaseoso" };
    if (ownerOf(state, target.coords, target.body)) return { ok: false, reason: "Ya es tuyo: sus minas lo explotan" };
  } else if (kind === "despliegue" || kind === "transporte") {
    if (target.type !== "orbita") return { ok: false, reason: "Elige uno de tus asentamientos" };
    dest = state.planets.find((x) => x.id === target.planetId);
    if (!dest) return { ok: false, reason: "Ese asentamiento no existe" };
    if (dest.id === p.id) return { ok: false, reason: "La flota ya está ahí" };
    if (kind === "despliegue" && !canHostFleet(dest))
      return { ok: false, reason: dest.kind === "luna" ? "La luna necesita un dique lunar para recibir flotas" : "El puesto avanzado necesita un Muelle de atraque para recibir naves" };
  } else if (kind === "comercio") {
    if (target.type !== "estacion") return { ok: false, reason: "Elige un mercado o un centro de Vanguardia" };
    if (!stationById(state, target.stationId)) return { ok: false, reason: "Ese mercado no existe" };
    if ((state.research.comercio ?? 0) < 1) return { ok: false, reason: "Investiga Comercio interestelar 1" };
  } else if (target.type === "incursion") {
    if (kind !== "ataque") return { ok: false, reason: "A una incursión se sale a interceptarla" };
    const raid = state.raids.find((r) => r.id === target.raidId);
    if (!raid) return { ok: false, reason: "Esa incursión ya no está en camino" };
    if (!isDetected(state, raid)) return { ok: false, reason: "Tus sensores aún no ven esa incursión" };
    if (!state.planets.some((x) => x.id === raid.planetId)) return { ok: false, reason: "Esa incursión no va contra ti" };
  } else if (target.type === "mundo") {
    if (kind !== "ataque" && kind !== "espionaje") return { ok: false, reason: "A un mundo vecino se va a atacar o a espiar" };
    if (!worldById(state, target.worldId)) return { ok: false, reason: "Ese mundo ya no existe" };
  } else if (kind === "espionaje" && target.type === "suceso") {
    const e = eventById(state, target.eventId);
    if (!e || e.done) return { ok: false, reason: "Esa flota ya no está" };
  } else if (target.type === "suceso") {
    const check = eventMissionCheck(state, p, kind, target, chosen);
    if (!check.ok) return check;
  } else if (kind === "escolta") {
    return { ok: false, reason: "Se escolta un convoy, unos mineros o unos colonos (Sucesos)" };
  } else if (target.type === "sistema" || target.type === "cuerpo" || target.type === "estacion") {
    return { ok: false, reason: "Misión no válida para ese destino" };
  } else if (target.type === "nido") {
    const nest = state.nests.find((n) => n.id === target.nestId);
    if (!nest) return { ok: false, reason: "Ese nido no existe" };
    if (!nestVisible(state, nest)) return { ok: false, reason: "Señal sin confirmar: explora antes su sistema con una sonda" };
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
  const armed = kind === "ataque" || kind === "mineria" || kind === "despliegue" || kind === "escolta";
  const supplyCap = fleetSupplyCapacity(chosen, damaged);
  const supply = supplyForDeparture(p, chosen, damaged);
  const supplyLow = SUPPLY_IDS.some((l) => supplyCap[l] > 0 && supply[l] < supplyCap[l] / 2);
  const ammoCapacity = SUPPLY_IDS.reduce((a, l) => a + supplyCap[l], 0);
  let ammoCharges = 0;
  const ammoLoads: Record<string, number> = {};
  const ammoRoom: Record<string, { room: number; have: number; aboard: number }> = {};
  const wanted: Record<string, number | undefined> = { ...(orders.ammoLoads ?? {}) };
  if (orders.ammo && orders.ammo !== "estandar" && !(orders.ammo in wanted)) wanted[orders.ammo] = orders.ammoCharges;
  if (armed) {
    // Munición mezclada: varios tipos por tipo de arma (p. ej. perforante y explosiva en los cañones),
    // siempre que entre todos quepan en esas armas. En combate cada arma dispara la que más le conviene.
    const bySlot = new Map<string, { room: number; n: number; names: string[] }>();
    for (const [type, want] of Object.entries(wanted)) {
      if (type === "estandar" || want === 0) continue;
      const a = AMMO_TYPES[type];
      if (!AMMO_BY_TYPE[type] || !a) return { ok: false, reason: "Munición desconocida" };
      const name = a.name.toLowerCase();
      const onBoard = specialForDeparture(p, chosen, damaged, type);
      const have = Math.floor(p.ammo?.[type] ?? 0) + onBoard;
      const room = fleetAmmoCapacity(chosen, damaged, type); // solo las armas de su familia
      const slot = bySlot.get(ammoSlot(type)) ?? { room: 0, n: 0, names: [] };
      const n = Math.floor(want ?? Math.min(room - slot.n, have));
      if (!(n >= 0)) return { ok: false, reason: "Cantidad de munición no válida" };
      if (!Object.keys(chosen).some((id) => usesAmmoType(id, type))) return { ok: false, reason: `Ninguna nave de la flota usa ${name}` };
      if (have === 0) return { ok: false, reason: `No hay ${name} a bordo ni en el polvorín` };
      if (n > have) return { ok: false, reason: `Faltan ${n - have} cargas de ${name} en el polvorín` };
      if (n > room) return { ok: false, reason: `De ${name} caben ${room} cargas en las armas que la usan` };
      slot.room = Math.max(slot.room, room);
      slot.n += n;
      slot.names.push(name);
      bySlot.set(ammoSlot(type), slot);
      if (slot.n > slot.room) return { ok: false, reason: `Entre ${slot.names.join(" y ")} caben ${slot.room} cargas en esas armas (llevas ${slot.n})` };
      ammoRoom[type] = { room, have, aboard: onBoard };
      if (n > 0) {
        ammoLoads[type] = n;
        ammoCharges += n;
      }
    }
  }

  // Sin puestos: la flota lleva lo que quieras. El límite es de flotas de combate a la vez en el imperio.
  if (orders.flagship && !chosen[orders.flagship]) return { ok: false, reason: "La nave insignia tiene que ir en la flota" };
  const fit = slotsCheck(kind, chosen);
  if (!fit.ok) return fit;
  if (usesFleetSlot(kind)) {
    const cap = fleetCap(state);
    const active = combatFleetsOut(state, p.owner ?? PLAYER_ID);
    if (active >= cap)
      return { ok: false, reason: `Ya tienes ${active} de ${cap} flotas de combate fuera (Estado mayor sube el límite; su tope lo marca el Alto Mando)` };
  }

  // Vuelta: al planeta de salida o a otro asentamiento propio que pueda recibir la flota.
  let home: Planet = p;
  if (orders.returnTo && orders.returnTo !== p.id && kind !== "despliegue" && kind !== "colonizacion" && kind !== "puesto") {
    const r = state.planets.find((x) => x.id === orders.returnTo);
    if (!r) return { ok: false, reason: "Ese asentamiento no existe" };
    if (!canHostFleet(r)) return { ok: false, reason: r.kind === "luna" ? "Para volver a una luna hace falta un dique lunar" : "Para volver a un puesto avanzado hace falta un Muelle de atraque" };
    home = r;
  }

  const to = targetCoords(state, target);
  const leg = legOf(state, chosen, p.coords, to);
  // Llegar a la vez que otras flotas: las más rápidas aflojan la marcha.
  if (orders.arriveAt !== undefined) {
    if (orders.arriveAt + 1 < state.now + leg.ms) return { ok: false, reason: "No llega a tiempo para ir con las demás" };
    leg.ms = Math.max(leg.ms, Math.round(orders.arriveAt - state.now));
  }
  const back = legOf(state, chosen, to, home.coords);
  // Interceptar: la flota sale al encuentro de la incursión y se cruzan por el camino; luego vuelve.
  if (target.type === "incursion") {
    const ic = interceptLeg(state, target.raidId, chosen, p.coords);
    if (!ic.ok) return ic;
    leg.ms = ic.value.ms;
    leg.distance = ic.value.distance;
    back.ms = ic.value.ms;
    back.distance = ic.value.distance;
  }
  // Combustible: lo justo para ida y vuelta, o lo que se elija entre la ida y lo que cabe en los tanques.
  const fuelNeed = fuelCost(chosen, (leg.distance + (kind === "despliegue" ? 0 : back.distance)) / 2, state.research);
  const fuelOneWay = kind === "despliegue" ? fuelNeed : fuelCost(chosen, leg.distance / 2, state.research);
  const tank = fuelTank(chosen, damaged);
  // Las flotas que pueden combatir llevan además una reserva para maniobrar y huir (si hay helio-3 en el planeta).
  const fights = kind === "ataque" || kind === "mineria" || kind === "comercio" || kind === "escolta";
  const combatReserve = fights ? combatFuelReserve(chosen, state.research) : 0;
  const haveFuel = Math.floor(fuelStock(getPlanet(state, planetId)));
  const fuel = Math.floor(orders.fuel ?? Math.min(tank, Math.max(fuelNeed, Math.min(fuelNeed + combatReserve, haveFuel))));
  if (!(fuel >= 0)) return { ok: false, reason: "Combustible no válido" };
  if (fuelOneWay > tank) return { ok: false, reason: `Demasiado lejos: la ida gasta ${fuelOneWay.toLocaleString("es")} de hélix y en los tanques caben ${tank.toLocaleString("es")}` };
  if (fuel < fuelOneWay) return { ok: false, reason: `No llega: la ida necesita ${fuelOneWay.toLocaleString("es")} de hélix` };
  if (fuel > tank) return { ok: false, reason: `En los tanques caben ${tank.toLocaleString("es")} de hélix` };
  const drift = fuel < fuelNeed;
  const healthy: Record<string, number> = {};
  for (const [id, n] of Object.entries(chosen)) {
    const h = n - damaged.filter((d) => d.id === id).length;
    if (h > 0) healthy[id] = h;
  }
  const cargo = cargoCapacity(healthy, damaged);
  // Bodegas: mena y materiales en la de carga; el hélix y la munición, solo en tanques y pañoles de carga
  // (naves de suministro y transportes L y XL). El hélix del viaje que no cabe en los tanques propios va en los de carga.
  const holds = holdsOf(healthy, damaged);
  const ownTank = Math.ceil(fuelTank(chosen, damaged, false));
  const fuelInHold = Math.max(0, fuel - ownTank);
  const ammoInHold = supplyInHolds(chosen, damaged, supply);
  const free: Holds = {
    general: holds.general,
    combustible: Math.max(0, holds.combustible - fuelInHold * ITEM_VOLUME.helix),
    municion: Math.max(0, holds.municion - ammoInHold),
  };

  const load = orders.cargo ?? ZERO();
  const goodsLoad = orders.goods ?? {};
  const loadTotal = load.ferrita + load.silicio + load.helio3 + goodsTotal(goodsLoad);
  if (loadTotal > 0) {
    if (!carriesCargo(kind)) return { ok: false, reason: "Esta misión no lleva carga" };
    if (RESOURCES.some((r) => load[r] < 0) || GOODS.some((g) => (goodsLoad[g] ?? 0) < 0)) return { ok: false, reason: "Carga no válida" };
    const vol = loadVolumes(load, goodsLoad);
    if (vol.general > free.general) return { ok: false, reason: `La bodega de carga es de ${free.general.toLocaleString("es")} (mena y materiales)` };
    if (vol.combustible > free.combustible)
      return { ok: false, reason: holds.combustible <= 0 ? "El hélix solo viaja en naves de suministro, cisternas o transportes L y XL" : `En los tanques de carga caben ${Math.floor(free.combustible / ITEM_VOLUME.helix).toLocaleString("es")} de hélix` };
    if (vol.municion > free.municion)
      return { ok: false, reason: holds.municion <= 0 ? "La munición solo viaja en naves de suministro o transportes L y XL" : `El pañol de munición es de ${Math.floor(free.municion).toLocaleString("es")} de volumen` };
    for (const r of RESOURCES) {
      if (p.resources[r] + 1e-9 < load[r]) return { ok: false, reason: `No hay tanto ${r === "helio3" ? "helio-3" : r}` };
    }
    for (const g of GOODS) {
      const need = (goodsLoad[g] ?? 0) + (g === FUEL ? fuel : 0);
      if ((goodsLoad[g] ?? 0) > 0 && need > freeStock(p, g) + 1e-9)
        return { ok: false, reason: g === FUEL ? "No hay tanto hélix (con el del viaje)" : MUNITION_LINE[g] ? "No hay tanta munición en el depósito (sin contar la reserva defensiva de la Bóveda)" : "No hay tantos bienes en el asentamiento" };
    }
  }
  if (kind === "transporte" && loadTotal <= 0) return { ok: false, reason: "Elige qué llevar" };
  if (kind === "comercio" && holds.general + holds.combustible + holds.municion <= 0) return { ok: false, reason: "Un convoy necesita bodega: lleva cargueros" };
  const fuelHave = fuelStock(p);
  if (fuelHave + 1e-9 < fuel) return { ok: false, reason: `Faltan ${Math.ceil(fuel - fuelHave).toLocaleString("es")} de hélix para el viaje (refínalo en la Planta de hélix o cómpralo)` };

  if (kind === "mineria" && (target.type === "cuerpo" || target.type === "cumulo")) {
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
      fuel, fuelNeed, fuelOneWay, combatReserve, tank, drift, cargo, holds, free, ammoCharges, ammoLoads, ammoRoom, supply, supplyCap, supplyLow, ammoCapacity, mining,
    },
  };
}

/** Envía una flota. Las naves salen del planeta y el hélix se paga al salir. */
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
  addStock(p, FUEL, -v.fuel);
  const cargo = ZERO();
  const carries = carriesCargo(kind);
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
    id: state.nextId++, owner: getPlanet(state, planetId).owner, kind, planetId, target, ships: { ...v.ships }, damaged: v.damaged.map((d) => ({ ...d })), cargo,
    departAt: state.now, arriveAt: state.now + v.travelMs, returnAt: state.now + v.travelMs + v.backMs, phase: "ida",
  };
  if (orders.returnTo && orders.returnTo !== planetId && kind !== "despliegue") m.returnTo = orders.returnTo;
  if (goods) m.goods = goods;
  if (orders.groupId != null) m.groupId = orders.groupId;
  if (orders.fleetName?.trim()) m.fleetName = orders.fleetName.trim().slice(0, 40);
  if (orders.flagship && ((v.ships[orders.flagship] ?? 0) > 0 || v.damaged.some((d) => d.id === orders.flagship))) m.flagship = orders.flagship;
  if (orders.jointId != null) m.jointId = orders.jointId;
  if (orders.convoy && orders.jointId != null) m.convoy = true;
  if (orders.fireOrder && orders.fireOrder !== "equilibrado") m.fireOrder = orders.fireOrder;
  if (orders.fleetStance && orders.fleetStance !== "asaltar") m.fleetStance = orders.fleetStance;
  {
    const fromGroup = orders.groupId != null ? fleetGroupsOf(state).find((x) => x.id === orders.groupId)?.squadrons : undefined;
    const sq = cleanSquadrons(orders.squadrons ?? fromGroup, { ...v.ships, ...Object.fromEntries(v.damaged.map((d) => [d.id, 1])) });
    if (sq) m.squadrons = sq;
  }
  if (kind === "comercio") m.trade = { sellAll: orders.trade?.sellAll ?? true, buy: { ...(orders.trade?.buy ?? {}) } };
  if (kind === "ataque" || kind === "escolta") {
    m.doctrine = orders.doctrine ?? (kind === "escolta" ? "defensa" : "asalto");
    m.officerId = orders.officerId ?? null;
    m.objective = orders.objective ?? "destruccion_total";
    if (orders.noQuarter) m.noQuarter = true;
  }
  if (kind === "ataque" && target.type === "mundo") onWorldAttackLaunched(state, target.worldId, state.now);
  if (orders.formation && (kind === "ataque" || kind === "mineria" || kind === "comercio" || kind === "escolta")) m.formation = orders.formation;
  if (kind === "despliegue" && orders.officerId != null) m.officerId = orders.officerId;
  if (kind === "mineria") m.mining = {
    perHour: v.mining!.perHour, hold: v.mining!.hold, since: m.arriveAt, banked: 0, mix: ZERO(), pirateAt: null,
    stance: orders.stance ?? "huir", fullAt: Infinity,
    ...(target.type === "cumulo"
      ? { cluster: { gen: clusterAt(state, target.coords, target.slot).gen, order: orders.miningOrder ? [...orders.miningOrder] : [], scanUntil: m.arriveAt, deep: deepShare(v.ships, v.damaged) } }
      : {}),
  };
  if (v.ammoCharges > 0) {
    m.ammoLoads = { ...v.ammoLoads };
    // Primero la que ya llevan a bordo; el resto, del polvorín.
    const aboardSp = specialAboardOf(p);
    for (const [type, n] of Object.entries(v.ammoLoads)) {
      const fromShips = Math.min(n, v.ammoRoom[type]?.aboard ?? 0, aboardSp[type] ?? 0);
      if (fromShips > 0) aboardSp[type] = (aboardSp[type] ?? 0) - fromShips;
      add(p.ammo, type, -(n - fromShips));
    }
  }
  fitSpecialAboard(p); // lo que iba en las naves que salen y no se eligió baja al polvorín
  // La munición de las naves sale con ellas.
  const aboard = aboardOf(p);
  for (const l of SUPPLY_IDS) aboard[l] = Math.max(0, aboard[l] - v.supply[l]);
  m.loaded = { ...v.supply };
  m.fuelLoaded = v.fuel;
  m.fuelNeed = v.fuelNeed;
  m.fuelOneWay = v.fuelOneWay;
  if (v.drift && v.backMs > 0) m.drift = driftMs(1e6, v.fuel, v.fuelOneWay, v.fuelNeed) / 1e6;
  if (m.officerId != null) state.officers.find((o) => o.id === m.officerId)!.missionId = m.id;
  state.missions.push(m);
  return { ok: true, value: m };
}

/** Una de las flotas de un envío múltiple. */
export interface FleetLaunch {
  ships: Record<string, number>;
  orders?: FleetOrders;
}

/**
 * Envía varias flotas del mismo planeta al mismo objetivo. «juntas»: van en
 * convoy (las rápidas aflojan para llegar a la vez) y, si atacan, combaten en
 * la misma batalla, cada una con su oficial, doctrina, munición y hélix.
 * «paralelo»: cada una a su ritmo. Comprueba todas antes de mandar ninguna.
 */
export function sendFleets(
  state: GameState, planetId: string, kind: MissionKind, target: MissionTarget, fleets: FleetLaunch[], nowMs: number, mode: "juntas" | "paralelo" = "juntas",
): FleetCheck<Mission[]> {
  return sendTaskForce(state, kind, target, fleets.map((f) => ({ ...f, planetId })), nowMs, mode === "juntas" ? "convoy" : "paralelo");
}

// ───────────────────────────── Fase 8B: fuerzas de tarea ─────────────────────────────

/** Fuerzas de tarea: ventana de llegada (lo que llega después combate en otra batalla). */
export const TASK_FORCE = { windowMs: 2 * 60_000 };

export type TaskForceMode = "convoy" | "sincronizada" | "paralelo";
export const TASK_FORCE_MODES: Record<TaskForceMode, { name: string; text: string }> = {
  convoy: { name: "Convoy", text: "Salen todas ya y viajan al ritmo de la más lenta. Combaten juntas y, tras la batalla, se reparten el hélix para volver." },
  sincronizada: { name: "Llegada sincronizada", text: "Cada flota sale a su hora para llegar todas a la vez; mientras espera sigue atracada (y defendiendo) en su planeta. Cada una viaja a su velocidad y gasta su hélix." },
  paralelo: { name: "Cada una a su ritmo", text: "Cada flota sale ya y llega a su velocidad: combaten por separado." },
};

/** Una flota de una fuerza de tarea: de cualquier planeta o luna propia. */
export interface TaskForceLaunch extends FleetLaunch {
  planetId: string;
}

const isJoint = (kind: MissionKind) => kind === "ataque";

/**
 * Fase 8B: lanza una fuerza de tarea (una o varias flotas, de uno o varios
 * asentamientos propios) contra un mismo objetivo. Con «convoy» y
 * «sincronizada» todas llegan a la vez y, si atacan, combaten en la misma
 * batalla. Comprueba todas antes de mandar ninguna.
 */
export function sendTaskForce(
  state: GameState, kind: MissionKind, target: MissionTarget, fleets: TaskForceLaunch[], nowMs: number, mode: TaskForceMode = "convoy",
): FleetCheck<Mission[]> {
  advance(state, nowMs);
  if (fleets.length === 0) return { ok: false, reason: "Elige al menos una flota" };
  if (fleets.length === 1) {
    const f = fleets[0]!;
    const one = launchMission(state, f.planetId, kind, target, f.ships, f.orders);
    return one.ok ? { ok: true, value: [one.value] } : one;
  }
  // Primero, en una copia: cada flota se comprueba con las anteriores ya enviadas.
  const trial = structuredClone(state);
  const travel: number[] = [];
  for (const [i, f] of fleets.entries()) {
    const r = launchMission(trial, f.planetId, kind, target, f.ships, { ...f.orders, arriveAt: undefined });
    if (!r.ok) return { ok: false, reason: `${f.orders?.fleetName ?? `Flota ${i + 1}`}: ${r.reason}` };
    travel.push(r.value.arriveAt - trial.now);
  }
  const arriveAt = state.now + Math.max(...travel);
  const joint = mode !== "paralelo" && isJoint(kind) ? state.nextId++ : undefined;
  const ordersOf = (f: TaskForceLaunch): FleetOrders => {
    const o: FleetOrders = { ...f.orders };
    delete o.protects;
    if (mode !== "paralelo") o.arriveAt = arriveAt;
    if (joint !== undefined) o.jointId = joint;
    return o;
  };
  const out: Mission[] = [];
  const tf: TaskForce | undefined = mode === "sincronizada" && joint !== undefined
    ? { id: joint, kind, target: structuredClone(target), arriveAt, fleets: [] }
    : undefined;
  for (const [i, f] of fleets.entries()) {
    const launchAt = arriveAt - travel[i]!;
    // Llegada sincronizada: la que tarda menos espera atracada hasta su hora.
    if (tf && launchAt > state.now + 1000) {
      tf.fleets.push({ planetId: f.planetId, ships: { ...f.ships }, orders: ordersOf(f) as Record<string, unknown>, launchAt, ...(f.orders?.protects !== undefined ? { protects: f.orders.protects } : {}) });
      continue;
    }
    const orders = ordersOf(f);
    if (mode === "convoy" && joint !== undefined) orders.convoy = true;
    const r = launchMission(state, f.planetId, kind, target, f.ships, orders);
    if (!r.ok) return out.length === 0 ? r : { ok: true, value: out };
    out.push(r.value);
    tf?.fleets.push({ planetId: f.planetId, ships: { ...f.ships }, orders: {}, launchAt: state.now, missionId: r.value.id, ...(f.orders?.protects !== undefined ? { protects: f.orders.protects } : {}) });
  }
  if (tf) {
    linkEscorts(state, tf.fleets);
    if (tf.fleets.some((x) => x.missionId === undefined && !x.failed)) (state.taskForces ??= []).push(tf);
  } else {
    // «Proteger a» otra flota del mismo envío.
    fleets.forEach((f, i) => {
      const pi = f.orders?.protects;
      const m = out[i];
      if (!m || pi === undefined || pi === i || !out[pi] || f.orders?.fleetStance !== "proteger") return;
      m.escortOf = out[pi]!.id;
    });
  }
  return { ok: true, value: out };
}

/** «Proteger a» entre las flotas de una fuerza de tarea que ya salieron. */
function linkEscorts(state: GameState, fleets: TaskForceFleet[]) {
  fleets.forEach((f, i) => {
    if (f.protects === undefined || f.protects === i || f.missionId === undefined) return;
    const to = fleets[f.protects]?.missionId;
    const m = state.missions.find((x) => x.id === f.missionId);
    if (m && to !== undefined && m.fleetStance === "proteger") m.escortOf = to;
  });
}

/** Próxima salida de una flota que espera su hora en una fuerza de tarea. */
function taskForceNext(state: GameState): number {
  let next = Infinity;
  for (const tf of state.taskForces ?? []) for (const f of tf.fleets) if (f.missionId === undefined && !f.failed && f.launchAt < next) next = f.launchAt;
  return next;
}

/**
 * Sale a su hora una flota de una fuerza de tarea sincronizada. Si ya no están
 * todas sus naves, sale con las que queden; si no puede salir, avisa.
 */
function launchTaskForceFleets(state: GameState, t: number): boolean {
  let changed = false;
  for (const tf of [...(state.taskForces ?? [])]) {
    for (const f of tf.fleets) {
      if (f.missionId !== undefined || f.failed || f.launchAt > t) continue;
      changed = true;
      const p = state.planets.find((x) => x.id === f.planetId);
      const ships: Record<string, number> = {};
      if (p) {
        const docked = dockedShips(p);
        for (const [id, n] of Object.entries(f.ships)) {
          const k = Math.min(n, docked[id] ?? 0);
          if (k > 0) ships[id] = k;
        }
      }
      const orders = { ...(f.orders as FleetOrders) };
      if (orders.flagship && !ships[orders.flagship]) delete orders.flagship;
      const r = p && count(ships) > 0
        ? launchMission(state, f.planetId, tf.kind, tf.target, ships, orders)
        : { ok: false as const, reason: "no quedaban naves en el planeta" };
      if (r.ok) f.missionId = r.value.id;
      else {
        f.failed = r.reason;
        addReport(state, {
          at: t, kind: "ataque", title: `${orders.fleetName ?? "Una flota"} no salió con la fuerza de tarea`, outcome: "informe",
          note: `Le tocaba salir para llegar a la vez que las demás, pero no pudo: ${r.reason}. Las demás siguen su camino.`,
        });
      }
    }
    linkEscorts(state, tf.fleets);
    if (tf.fleets.every((x) => x.missionId !== undefined || x.failed)) state.taskForces!.splice(state.taskForces!.indexOf(tf), 1);
  }
  return changed;
}

/** Flotas que esperan su hora para salir con una fuerza de tarea (para la interfaz). */
export function pendingTaskForceFleets(state: GameState, planetId?: string): { tf: TaskForce; fleet: TaskForceFleet }[] {
  const out: { tf: TaskForce; fleet: TaskForceFleet }[] = [];
  for (const tf of state.taskForces ?? []) for (const f of tf.fleets) {
    if (f.missionId === undefined && !f.failed && (!planetId || f.planetId === planetId)) out.push({ tf, fleet: f });
  }
  return out;
}

/** Cancela la salida de una flota que esperaba su hora (las demás siguen). */
export function cancelTaskForceFleet(state: GameState, tfId: number, index: number): boolean {
  const tf = state.taskForces?.find((x) => x.id === tfId);
  const f = tf?.fleets[index];
  if (!tf || !f || f.missionId !== undefined || f.failed) return false;
  f.failed = "cancelada";
  if (tf.fleets.every((x) => x.missionId !== undefined || x.failed)) state.taskForces!.splice(state.taskForces!.indexOf(tf), 1);
  return true;
}

/**
 * Fase 8B: refuerzo. Manda flotas a sumarse a un ataque propio que ya va de
 * camino: si llegan antes, aflojan para llegar a la vez; si llegan después pero
 * dentro de la ventana, se unen igual a la batalla. Si no llegan a tiempo, no salen.
 */
export function reinforceAttack(state: GameState, missionId: number, fleets: TaskForceLaunch[], nowMs: number): FleetCheck<Mission[]> {
  advance(state, nowMs);
  const a = state.missions.find((x) => x.id === missionId);
  if (!a || a.kind !== "ataque" || a.phase !== "ida") return { ok: false, reason: "Esa flota ya no va de camino a su ataque" };
  if (fleets.length === 0) return { ok: false, reason: "Elige al menos una flota" };
  const trial = structuredClone(state);
  const natural: number[] = [];
  for (const [i, f] of fleets.entries()) {
    const r = launchMission(trial, f.planetId, "ataque", a.target, f.ships, { ...f.orders, arriveAt: undefined });
    if (!r.ok) return { ok: false, reason: `${f.orders?.fleetName ?? `Flota ${i + 1}`}: ${r.reason}` };
    if (r.value.arriveAt > a.arriveAt + TASK_FORCE.windowMs)
      return { ok: false, reason: `${f.orders?.fleetName ?? `Flota ${i + 1}`}: no llega a tiempo (llegaría ${Math.ceil((r.value.arriveAt - a.arriveAt) / 60_000)} min después de la batalla)` };
    natural.push(r.value.arriveAt);
  }
  const joint = a.jointId ?? state.nextId++;
  a.jointId = joint;
  const out: Mission[] = [];
  for (const [i, f] of fleets.entries()) {
    const orders: FleetOrders = { ...f.orders, jointId: joint, arriveAt: natural[i]! < a.arriveAt ? a.arriveAt : undefined };
    delete orders.protects;
    if (a.convoy) orders.convoy = true;
    const r = launchMission(state, f.planetId, "ataque", a.target, f.ships, orders);
    if (!r.ok) return out.length === 0 ? r : { ok: true, value: out };
    // «Proteger a» la flota reforzada.
    if (r.value.fleetStance === "proteger") r.value.escortOf = a.id;
    out.push(r.value);
  }
  return { ok: true, value: out };
}

/** Clave de un objetivo (para saber si dos misiones van al mismo sitio). */
export function targetKey(t: MissionTarget): string {
  if (t.type === "nido") return `nido:${t.nestId}`;
  if (t.type === "mundo") return `mundo:${t.worldId}`;
  if (t.type === "suceso") return `suceso:${t.eventId}:${"role" in t ? (t as { role?: string }).role ?? "" : ""}`;
  if (t.type === "incursion") return `incursion:${t.raidId}`;
  return JSON.stringify(t);
}

/**
 * Flotas del mismo ataque conjunto que llegan a la vez (dentro de la ventana)
 * al mismo objetivo: combaten en la misma batalla. Vengan del planeta que vengan.
 */
export function jointPartners(state: GameState, m: Mission, t: number): Mission[] {
  if (m.jointId == null) return [];
  const key = targetKey(m.target);
  const out = state.missions.filter((x) => x !== m && x.jointId === m.jointId && x.phase === "ida" && x.kind === "ataque"
    && x.arriveAt <= t + TASK_FORCE.windowMs && targetKey(x.target) === key);
  // Las que llegan un poco después se unen ya: cuentan como llegadas.
  for (const x of out) x.arriveAt = Math.min(x.arriveAt, t);
  return out;
}

/**
 * Cierra un ataque conjunto: en convoy, las flotas se reparten el hélix que les
 * queda para volver (las cisternas de una sirven a todas); las compañeras
 * vuelven a casa (la primera la devuelve quien la llamó).
 */
export function closeTeam(state: GameState, team: Mission[], t: number) {
  if (team.length > 1 && team.some((x) => x.convoy)) shareConvoyFuel(state, team.filter((x) => state.missions.includes(x)), t);
  for (const x of team.slice(1)) if (state.missions.includes(x) && x.phase === "ida") dropDead(state, x, t);
}

/** Reparte el hélix sobrante de un convoy hacia las flotas que no llegan a casa. */
export function shareConvoyFuel(state: GameState, team: Mission[], t: number) {
  const list = team.filter((x) => x.fuelLoaded !== undefined && count(x.ships) + x.damaged.length > 0);
  const spare = list.map((x) => Math.max(0, x.fuelLoaded! - (x.fuelNeed ?? 0)));
  const want = list.map((x) => Math.max(0, Math.min(x.fuelNeed ?? 0, fuelTank(x.ships, x.damaged)) - x.fuelLoaded!));
  const give = spare.reduce((a, b) => a + b, 0);
  const need = want.reduce((a, b) => a + b, 0);
  if (give <= 0 || need <= 0) return;
  const k = Math.min(1, give / need);
  const moved = need * k;
  list.forEach((x, i) => {
    const before = x.drift;
    x.fuelLoaded = x.fuelLoaded! + want[i]! * k - (give > 0 ? (spare[i]! / give) * moved : 0);
    const n = x.fuelNeed ?? 0;
    if (n > 0 && x.fuelLoaded < n - 1e-6) x.drift = driftMs(1e6, x.fuelLoaded, x.fuelOneWay ?? n / 2, n) / 1e6;
    else delete x.drift;
    if (before !== x.drift && x.phase === "ida") {
      // La vuelta se recalcula desde ahora con la nueva deriva.
      x.returnAt = Math.max(t, x.arriveAt) + backLegMs(state, x);
    }
  });
}

/** Mena que lleva extraída una flota minera en el instante `t`. */
export function minedSoFar(m: Mission, t: number, state?: GameState): number {
  const x = m.mining;
  if (x?.cluster && state) return clusterMinedAt(state, m, t);
  if (!x || m.phase !== "orbita") return x?.banked ?? 0;
  if (x.cluster) return Math.min(x.hold, x.banked + (x.perHour * Math.max(0, t - x.since)) / HOUR);
  return Math.min(x.hold, x.banked + (x.perHour * Math.max(0, t - x.since)) / HOUR);
}

/** Guarda en la bodega la mena extraída hasta `t` (repartida por recursos). */
function bankOre(state: GameState, m: Mission, t: number): string[] {
  const x = m.mining!;
  if (x.cluster) return bankCluster(state, m, t);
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
  return [];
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
    if (m.kind === "mineria") bankOre(state, m, state.now);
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
  const ms = legOf(state, all, m.pos ?? targetCoords(state, m.target), home.coords).ms;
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

/** Reserva de hélix para un combate entero (maniobras de todas las rondas de un asedio) y un salto para huir. */
export function combatFuelReserve(ships: Record<string, number>, research?: Record<TechId, number>): number {
  let f = 0;
  for (const [id, n] of Object.entries(ships)) {
    const c = SHIP_CLASSES[id];
    if (c) f += n * (c.fuel ?? 0) * (COMBAT.fuelPerRound * SIEGE.maxRounds * combatBurnOf(c) + COMBAT.fleeKm);
  }
  const saving = Math.min(TECH_BONUS.fuelSavingMax, TECH_BONUS.fuelSavingPerLevel * (research?.eficiencia_combustible ?? 0));
  return Math.ceil(f * (1 - saving));
}

/** Hélix que cabe en los tanques de una flota (con `withHolds`, también en los tanques de carga). */
export function fuelTank(ships: Record<string, number>, damaged: { id: string }[] = [], withHolds = true): number {
  let f = 0;
  for (const [id, n] of Object.entries(ships)) f += n * (SHIP_CLASSES[id]?.fuel ?? 0);
  for (const d of damaged) f += SHIP_CLASSES[d.id]?.fuel ?? 0;
  const extra = withHolds ? holdsOf(ships, damaged).combustible / ITEM_VOLUME.helix : 0;
  return Math.ceil(f * FUEL_TANK_KM + extra);
}

/** Volumen de la munición de la flota que va en pañoles (lo que no cabe en las armas). */
export function supplyInHolds(ships: Record<string, number>, damaged: { id: string }[], loaded: Supplies): number {
  const cap = fleetSupplyCapacity(ships, damaged);
  let vol = 0;
  for (const l of SUPPLY_IDS) {
    let hold = 0;
    for (const [id, n] of Object.entries(ships)) hold += n * (SHIP_CLASSES[id]?.logistics?.ammo?.[l] ?? 0);
    for (const d of damaged) hold += SHIP_CLASSES[d.id]?.logistics?.ammo?.[l] ?? 0;
    const inWeapons = cap[l] - hold;
    vol += Math.min(hold, Math.max(0, loaded[l] - inWeapons)) * ITEM_VOLUME[SUPPLY_GOOD[l]];
  }
  return vol;
}

/**
 * Consumo: cada nave gasta `fuel · FUEL_RATE` de hélix por 1.000 de distancia.
 * Los tanques llevan `fuel · FUEL_TANK_KM`: ida y vuelta a unos 60 sistemas con
 * la reserva de combate (ir a 20 sistemas y pelear usa dos tercios). Más lejos,
 * o a otra galaxia, hacen falta cisternas o naves de suministro con hélix.
 */
export const FUEL_RATE = 0.5;
export const FUEL_TANK_KM = 7;

// ───────────────────────────── Batallas ─────────────────────────────

/** Munición especial a bordo de una misión, cargas por tipo (lee también las partidas antiguas). */
export function missionLoads(m: Mission): Record<string, number> {
  if (!m.ammoLoads && m.ammo && m.ammo !== "estandar" && (m.ammoLoaded ?? 0) > 0) {
    m.ammoLoads = { [m.ammo]: m.ammoLoaded! };
    delete m.ammo;
    delete m.ammoLoaded;
  }
  return (m.ammoLoads ??= {});
}

/** Tipos de munición especial con los que disparan las armas de su familia en la próxima batalla. */
export function missionAmmoTypes(m: Mission): string[] {
  return Object.entries(missionLoads(m)).filter(([, n]) => n > 0).map(([id]) => id);
}

/** Hueco de munición especial al que pertenece un tipo: su primera familia de armas. */
export const ammoSlot = (type: string): string => {
  const a = AMMO_TYPES[type];
  return a ? ammoFamilies(a)[0]! : type;
};

/** La flota de una misión para el combate, con su munición y su hélix a bordo. */
export function missionFleet(state: GameState, m: Mission, p: Planet, name: string, commander: { level: number; stars: number }, doctrine: Doctrine, t: number): FleetInput {
  return {
    name, commander, doctrine, groups: groups(m.ships, m.damaged, crewFn(p), missionAmmoTypes(m)),
    supply: m.loaded ?? emptySupplies(), specialCharges: { ...missionLoads(m) },
    fuel: missionFuelLeft(m),
    rows: rowsFor(formationById(state, m.formation ?? "linea_cerrada"), [...Object.keys(m.ships), ...m.damaged.map((d) => d.id)], SHIP_CLASSES),
    ...(m.fireOrder ? { fireOrder: m.fireOrder } : {}),
    ...(m.fleetStance ? { stance: m.fleetStance } : {}),
    ...(m.flagship ? { flagship: m.flagship } : {}),
    ...(m.squadrons ? { squadrons: m.squadrons } : {}),
  };
}

/** Fase 8: flotas de un ataque conjunto, con «proteger a» traducido al índice de la flota protegida. */
export function teamFleets(state: GameState, team: Mission[], _p: Planet | undefined, t: number): FleetInput[] {
  return team.map((x) => {
    // Fase 8B: cada flota con la tripulación de su propio planeta.
    const f = missionFleet(state, x, getPlanet(state, x.planetId), missionFleetName(state, x), missionCommander(state, x), x.doctrine ?? "asalto", t);
    if (x.fleetStance === "proteger") {
      const i = team.findIndex((y) => y.id === x.escortOf);
      if (i >= 0) f.protects = i;
      else delete f.stance;
    }
    return f;
  });
}

// ───────────────────────────── Formaciones ─────────────────────────────

/** Formaciones de la partida: las de serie (con los cambios del jugador) y las suyas. */
export function formationsOf(state: GameState | undefined): Formation[] {
  return state?.formations ?? DEFAULT_FORMATIONS.map((f) => ({ ...f, rows: { ...f.rows } }));
}

export function formationById(state: GameState | undefined, id: string): Formation | undefined {
  return formationsOf(state).find((f) => f.id === id) ?? DEFAULT_FORMATIONS.find((f) => f.id === id);
}

/** Guarda (crea o cambia) una formación. */
export function saveFormation(state: GameState, f: Formation): Formation {
  const list = (state.formations ??= formationsOf(undefined));
  const id = f.id || `f${state.nextId++}`;
  const clean: Formation = { id, name: f.name.trim() || "Formación", rows: { ...f.rows }, custom: f.custom ?? !DEFAULT_FORMATIONS.some((d) => d.id === id) };
  const i = list.findIndex((x) => x.id === id);
  if (i >= 0) list[i] = clean;
  else list.push(clean);
  return clean;
}

/** Borra una formación propia, o devuelve una de serie a como venía. */
export function deleteFormation(state: GameState, id: string): boolean {
  const list = (state.formations ??= formationsOf(undefined));
  const def = DEFAULT_FORMATIONS.find((d) => d.id === id);
  const i = list.findIndex((x) => x.id === id);
  if (i < 0) return false;
  if (def) list[i] = { ...def, rows: { ...def.rows } };
  else list.splice(i, 1);
  return true;
}

/** Rondas de aproximación en una batalla en el espacio (los piratas te salen al paso a media distancia). */
export const SPACE_APPROACH = 1;

const pirateFormationName = (nest: PirateNest) => formationById(undefined, PIRATE_FORMATION[nest.type ?? "saqueadores"]!)?.name;

/** Formación de cada clase de banda pirata. */
const PIRATE_FORMATION: Record<string, string> = { contrabandistas: "enjambre", saqueadores: "pantalla", corsarios: "artilleria", senor_guerra: "martillo" };

/** Hélix que queda en los tanques al llegar (para maniobrar, huir y volver). Sin dato: sin límite. */
export function missionFuelLeft(m: Mission): number | undefined {
  if (m.fuelLoaded === undefined) return undefined;
  const oneWay = m.fuelOneWay ?? (m.fuelNeed ?? 0) / 2;
  return Math.max(0, m.fuelLoaded - oneWay);
}

/**
 * Gasta el hélix que la flota quemó maniobrando o huyendo. Si ya no llega
 * para volver, la vuelta irá a la deriva (más lenta).
 */
export function burnFuel(state: GameState, m: Mission, side: SideResult, index: number, t: number) {
  const used = side.fleetFuel?.[index] ?? 0;
  if (used <= 0 || m.fuelLoaded === undefined) return;
  m.fuelLoaded = Math.max(0, m.fuelLoaded - used);
  const need = m.fuelNeed ?? 0;
  if (need > 0 && m.fuelLoaded < need) {
    const before = m.drift ?? 1;
    m.drift = driftMs(1e6, m.fuelLoaded, m.fuelOneWay ?? need / 2, need) / 1e6;
    if (m.drift > before + 1e-9 && m.phase !== "orbita") m.returnAt = Math.max(m.returnAt, t + backLegMs(state, m));
  }
}

/** Gasta la munición que disparó la flota de una misión (la primera de su bando) y dice cuánta. */
export function burnAmmo(m: Mission, side: SideResult, index = 0): NonNullable<BattleReport["ammoUsed"]> | undefined {
  const u = side.fleetUsed?.[index];
  if (!u) return undefined;
  const loaded = (m.loaded ??= emptySupplies());
  for (const l of SUPPLY_IDS) loaded[l] = Math.max(0, loaded[l] - u.supply[l]);
  const loads = missionLoads(m);
  const byType = { ...(u.byType ?? {}) };
  for (const [type, n] of Object.entries(byType)) {
    loads[type] = Math.max(0, (loads[type] ?? 0) - n);
    if (loads[type] === 0) delete loads[type];
  }
  const basic = SUPPLY_IDS.reduce((a, l) => a + u.supply[l], 0);
  const main = Object.entries(byType).sort((a, b) => b[1] - a[1])[0]?.[0];
  return {
    shots: side.kineticShots ?? 0, basic, special: u.special, type: u.special > 0 ? main : undefined, byType: u.special > 0 ? byType : undefined,
    lines: { ...u.supply }, left: { ...loaded }, planetId: m.planetId,
  };
}

/** Fase 8: bonos de investigación a la guerra electrónica. */
export const EWAR_TECH = { powerPerLevel: 0.05, eccmPerLevel: 0.04, eccmMax: 0.4 };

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
    armor: TECH_BONUS.compositeHullPerLevel * r("materiales_compuestos") + TECH_BONUS.alloyHullPerLevel * r("aleaciones_avanzadas"),
    // Fase 8: Guerra electrónica (+5 %/nivel de potencia) y Sensores (−4 %/nivel a la interferencia enemiga).
    ewar: EWAR_TECH.powerPerLevel * r("guerra_electronica"),
    eccm: Math.min(EWAR_TECH.eccmMax, EWAR_TECH.eccmPerLevel * r("sensores")),
  };
}

/** Grupos para el combate. `crew` da la tripulación de cada clase; `ammo`, la munición de las armas cinéticas. */
export function groups(
  ships: Record<string, number>, damaged: DamagedShip[], crew: number | ((id: string) => { level: number; stars: number }), ammo?: string | string[],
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
export function awardXp(
  state: GameState, p: Planet, side: BattleResult["atacante"], enemy: BattleResult["atacante"], outcome: "victoria" | "empate" | "derrota", t: number,
  officerId?: number | null | (number | null | undefined)[],
) {
  // La reserva que esperó atracada sin combatir no cuenta ni gana experiencia.
  const idlePts = (x: BattleResult["atacante"]) => Object.entries(x.idle ?? {}).reduce((a, [id, n]) => a + (SHIP_CLASSES[id]?.combatant ? SHIP_CLASSES[id]!.sizePoints * n : 0), 0);
  const xp = battleXp(side.startPoints - idlePts(side), enemy.startPoints - idlePts(enemy), outcome);
  if (xp <= 0) return;
  for (const [id, c] of Object.entries(side.byClass)) if (c.survived + c.disabled > (side.idle?.[id] ?? 0)) giveCrewXp(state, p, id, xp, t);
  for (const oid of Array.isArray(officerId) ? officerId : [officerId]) {
    const o = oid != null ? state.officers.find((x) => x.id === oid) : undefined;
    if (!o) continue;
    o.battles++;
    if (outcome === "victoria") o.victories++;
    giveOfficerXp(state, o, xp, t);
  }
}

/** Supervivientes de un lado: sanas por clase y lista de dañadas. */
export function survivors(side: Pick<SideResult, "byClass" | "damaged">): { ships: Record<string, number>; damaged: DamagedShip[] } {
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

export function battleSeed(state: GameState, salt: number): number {
  return (state.seed ^ Math.imul(salt + 1, 0x9e3779b1) ^ 0x2545f491) >>> 0;
}

export function addReport(state: GameState, r: Omit<BattleReport, "id" | "read">): BattleReport {
  const report: BattleReport = { ...r, id: state.nextId++, read: false };
  state.reports.push(report);
  const au = r.ammoUsed;
  if (au?.lines && au.planetId) {
    const home = state.planets.find((x) => x.id === au.planetId);
    if (home) home.lastSupply = { at: r.at, reportId: report.id, used: { ...au.lines }, special: au.special, specialType: au.type, specialByType: au.byType };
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

export function nestFleet(nest: PirateNest, doctrine: FleetInput["doctrine"], ships: Record<string, number>, withDefenses: boolean): SideInput {
  const t = tierOf(nest);
  const fleets: FleetInput[] = [
    {
      name: nest.id.startsWith("civ:") ? `Flota de ${nest.name}` : `Piratas de ${nest.name}`, commander: { level: t.commander, stars: 0 }, doctrine, groups: groups(ships, [], t.pilots), layer: 0,
      rows: rowsFor(formationById(undefined, PIRATE_FORMATION[nest.type ?? "saqueadores"]!), Object.keys(ships), SHIP_CLASSES),
    },
  ];
  if (withDefenses && count(nest.defenses) > 0)
    fleets.push(...defenseFleets(nest.defenses, { level: t.commander, stars: 0 }, doctrine, t.pilots, undefined, undefined, undefined));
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

// ───────────────────────────── Botín de bienes ─────────────────────────────

/** Bienes que se rescatan de cada punto de tamaño de nave enemiga destruida o inutilizada. */
export const SALVAGE_PER_POINT: Partial<Record<GoodId, number>> = {
  helix: 10, municion: 6, misiles: 1.2, celda_energia: 3, componentes: 2, aleaciones: 3,
};

/** Suma bienes. */
export function mergeGoods(...gs: (Goods | undefined)[]): Goods {
  const out: Goods = {};
  for (const g of gs) for (const [id, n] of Object.entries(g ?? {}) as [GoodId, number][]) if (n > 0) out[id] = (out[id] ?? 0) + n;
  return out;
}

/**
 * Lo que se rescata de los restos de un bando vencido: el hélix de sus tanques,
 * su munición y piezas (componentes y aleaciones). A veces, algo raro.
 */
export function salvageFrom(enemy: SideResult | undefined, seed: number, mult = 1): Goods {
  if (!enemy) return {};
  let pts = 0;
  for (const [id, c] of Object.entries(enemy.byClass)) {
    const cls = SHIP_CLASSES[id];
    if (!cls || cls.immobile) continue;
    pts += (c.destroyed + c.disabled + c.lostInRetreat) * Math.max(0.1, cls.sizePoints);
  }
  if (pts <= 0) return {};
  const rng = createRng(seed);
  const out: Goods = {};
  for (const [g, per] of Object.entries(SALVAGE_PER_POINT) as [GoodId, number][]) {
    const n = Math.floor(pts * per * mult * (0.5 + 0.7 * rng.next()));
    if (n > 0) out[g] = n;
  }
  if (pts >= 6 && rng.chance(0.25)) {
    const rare: GoodId[] = ["iridio", "xenon", "cristal_plasma"];
    out[rare[rng.int(rare.length)]!] = Math.max(1, Math.floor(pts * 0.3 * mult));
  }
  return out;
}

/** Bienes que guarda un nido pirata en sus almacenes, según su nivel. */
export function nestGoods(nest: PirateNest, seed: number): Goods {
  const rng = createRng(seed);
  const t = nest.tier;
  const r = () => 0.6 + 0.8 * rng.next();
  const out: Goods = {
    helix: Math.floor(120 * t * r()), municion: Math.floor(80 * t * r()), misiles: Math.floor(12 * t * r()),
    celda_energia: Math.floor(40 * t * r()), aleaciones: Math.floor(40 * t * r()), componentes: Math.floor(25 * t * r()),
  };
  if (t >= 3 && rng.chance(0.4)) out[(["iridio", "xenon", "cristal_plasma"] as GoodId[])[rng.int(3)]!] = Math.floor(5 * t * r());
  return out;
}

/** Hueco libre en cada bodega de una flota en misión. */
export function freeHolds(m: Mission): Holds {
  const cap = holdsOf(m.ships, m.damaged);
  const used = loadVolumes(m.cargo, m.goods);
  return { general: Math.max(0, cap.general - used.general), combustible: Math.max(0, cap.combustible - used.combustible), municion: Math.max(0, cap.municion - used.municion) };
}

const nonEmpty = <T extends object>(g: T | undefined): T | undefined => (g && Object.values(g).some((n) => (n as number) > 0) ? g : undefined);

/** Botín de un informe: lo que se encontró y lo que subió a bordo (cada cosa en su bodega). */
export function salvageInto(ms: Mission[], found: Goods): { salvage?: Goods; salvageFound?: Goods } {
  const got = stowGoods(ms, found);
  return { salvage: nonEmpty(got), salvageFound: nonEmpty({ ...found }) };
}

/** Diferencia entre dos cargas (lo que se perdió o robaron). */
export function cargoDiff(before: Resources, beforeGoods: Goods | undefined, after: Resources, afterGoods: Goods | undefined): Partial<Record<ItemId, number>> | undefined {
  const out: Partial<Record<ItemId, number>> = {};
  for (const r of RESOURCES) if (before[r] - after[r] >= 1) out[r] = Math.floor(before[r] - after[r]);
  for (const g of GOODS) {
    const d = (beforeGoods?.[g] ?? 0) - (afterGoods?.[g] ?? 0);
    if (d >= 1) out[g] = Math.floor(d);
  }
  return nonEmpty(out);
}

/** Sube bienes a las bodegas de las flotas (cada uno en la suya); lo que no cabe se queda. Devuelve lo que subió. */
export function stowGoods(ms: Mission[], goods: Goods): Goods {
  const got: Goods = {};
  const left = { ...goods };
  for (const m of ms) {
    const free = freeHolds(m);
    for (const g of GOODS) {
      const n = left[g] ?? 0;
      if (n <= 0) continue;
      const h = holdOf(g);
      const fits = Math.min(n, Math.floor(free[h] / ITEM_VOLUME[g]));
      if (fits <= 0) continue;
      (m.goods ??= {})[g] = (m.goods[g] ?? 0) + fits;
      got[g] = (got[g] ?? 0) + fits;
      left[g] = n - fits;
      free[h] -= fits * ITEM_VOLUME[g];
    }
  }
  return got;
}

/**
 * Bienes que los piratas se llevan de un planeta saqueado (además de los
 * recursos), de lo más valioso a lo menos. Desde la Fase 4 buscan en los
 * cuatro almacenes; lo que está en la Bóveda no lo encuentran.
 */
export const RAID_GOODS: GoodId[] = [
  "helix", "bateria", "componentes", "imanes", "placas_titanio", "aleaciones",
  "cristal_plasma", "xenon", "iridio", "neodimio", "titanita", "cobre",
  "polvo_neodimio", "lingote_titanio", "lingote_cobre", "circuito_basico", "celda_bruta", "aleacion_bruta",
];

export function takeLoot(from: Resources, fraction: number, capacity: number): Resources {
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
  // Ataque conjunto: las flotas del mismo envío que llegan ahora combaten juntas.
  const team = [m, ...jointPartners(state, m, t)];
  const attacker: SideInput = {
    name: p.name,
    fleets: teamFleets(state, team, p, t),
    bonus: playerBonus(state.research),
  };
  const defender = nestFleet(nest, "defensa", nest.ships, true);
  const objective = m.objective ?? "destruccion_total";
  nest.adapt = observe(nest.adapt, teamShips(team), t);
  const battle = resolveBattle({
    attacker, defender, terrainId: nest.terrainId, seed: battleSeed(state, m.id * 7 + t % 997),
    siege: true, approach: SIEGE.approach, maxRounds: SIEGE.maxRounds, layerNames: SIEGE_LAYERS,
    noQuarter: team.some((x) => x.noQuarter),
  });
  const ammoUsed = mergeAmmoUsed(team.map((x, i) => burnAmmo(x, battle.atacante, i)));
  team.forEach((x, i) => {
    burnFuel(state, x, battle.atacante, i, t);
    const mine = survivors(battle.atacante.perFleet?.[i] ?? battle.atacante);
    x.ships = mine.ships;
    x.damaged = mine.damaged;
  });

  const rng = createRng(battleSeed(state, m.id * 13));
  const pirateShips: Record<string, number> = {};
  for (const id of Object.keys(nest.ships)) {
    const c = battle.defensor.byClass[id];
    if (c && c.survived + c.disabled > 0) pirateShips[id] = c.survived + c.disabled;
  }
  const won = battle.winner === "atacante";
  const outcome: BattleReport["outcome"] = won ? "victoria" : battle.winner === "defensor" ? "derrota" : "empate";
  awardXp(state, p, battle.atacante, battle.defensor, outcome, t, team.map((x) => x.officerId));
  nest.debris.ferrita += battle.debris.ferrita;
  nest.debris.silicio += battle.debris.silicio;
  addDebrisGoods(nest, battle.debrisGoods);

  let loot: Resources | undefined;
  let bounty: number | undefined;
  let destroyed: Resources | undefined;
  let goodsLoot: Goods | undefined;
  let goodsFound: Goods | undefined;
  const notes: string[] = [];
  const cap = team.reduce((a, x) => a + cargoCapacity(x.ships, x.damaged), 0);
  // Fase 5b: vencer a un nido más fuerte que tú paga más (y a uno mucho más débil, menos).
  // Su poder es solo flotas y defensas, frente a tu fuerza.
  const reward = nestRewardFactor(state, { ships: { ...nest.ships }, defenses: { ...nest.defenses } });
  if (won) {
    nest.ships = {};
    nest.intel = null;
    if (objective === "destruccion_total") {
      loot = takeLoot(nest.loot, 1, cap);
      bounty = Math.round(tierOf(nest).bounty * reward);
      state.credits += bounty;
      nest.defenses = {};
      nest.loot = ZERO();
      nest.destroyedAt = t;
      nest.gone = true;
      // Otra banda se instalará en otro sistema.
      nest.respawnAt = t + (PIRATES.respawnH * HOUR) / state.speed;
      notes.push("El nido queda borrado del mapa para siempre. Otra banda pirata se instalará en otro sistema.");
    } else if (objective === "saqueo") {
      loot = takeLoot(nest.loot, 1, cap);
      for (const r of RESOURCES) nest.loot[r] -= loot[r];
      nest.defenses = rebuildDefenses(rng, battle.defensor, nest.defenses).after;
      notes.push("El nido sigue en pie: reunirá otra flota y volverá a llenar sus almacenes.");
    } else if (objective === "destruir_defensas") {
      nest.defenses = {};
      bounty = Math.round(tierOf(nest).bounty * 0.25 * reward);
      state.credits += bounty;
      notes.push("Sus defensas quedan arrasadas y no se reconstruyen hasta que el nido vuelva a crecer.");
    } else {
      destroyed = ZERO();
      for (const r of RESOURCES) {
        destroyed[r] = Math.floor(nest.loot[r] * 0.5);
        nest.loot[r] -= destroyed[r];
      }
      nest.defenses = rebuildDefenses(rng, battle.defensor, nest.defenses).after;
      nest.growth = 1;
      nest.nextRaidAt = Math.max(nest.nextRaidAt, state.piratesCalmUntil) + (PIRATES.raidEveryH * HOUR) / state.speed;
      notes.push("Instalaciones bombardeadas: pierde la mitad de su botín, su crecimiento vuelve a empezar y sus incursiones se retrasan.");
    }
    if (loot) shareLoot(team, loot);
    // Restos de su flota y, si se saquea o se borra el nido, sus almacenes: hélix, munición y materiales.
    const salvage = mergeGoods(
      salvageFrom(battle.defensor, battleSeed(state, m.id * 13 + 5)),
      objective === "saqueo" || objective === "destruccion_total" ? nestGoods(nest, battleSeed(state, m.id * 17 + 3)) : undefined,
    );
    const got = salvageInto(team, salvage);
    goodsLoot = got.salvage;
    goodsFound = got.salvageFound;
  } else {
    nest.ships = pirateShips;
    nest.defenses = rebuildDefenses(rng, battle.defensor, nest.defenses).after;
  }
  nest.seen = true;
  // Universo vivo: cautivos liberados, jefes de élite, «Se busca», grandes incursiones y nidos en montaje.
  const extra = onNestBattle(state, nest, won, objective, t, m);
  if (extra.bounty > 0) {
    bounty = (bounty ?? 0) + extra.bounty;
    state.credits += extra.bounty;
  }
  notes.push(...extra.notes);
  addReport(state, {
    at: t, kind: "ataque", title: `${OBJECTIVES[objective].name} en ${nest.name}`, playerSide: "atacante", battle, outcome, loot, salvage: goodsLoot, salvageFound: goodsFound, bounty, ammoUsed, nestId: nest.id,
    fuelSpent: team.reduce((a, x) => a + (x.fuelNeed ?? 0), 0) || undefined,
    siege: { objective, layers: SIEGE_LAYERS, breached: won, destroyed, notes: notes.length > 0 ? notes : undefined },
    formations: { atacante: formationById(state, m.formation ?? "linea_cerrada")?.name, defensor: pirateFormationName(nest) },
    fleetNames: team.length > 1 ? team.map((x) => missionFleetName(state, x)) : undefined,
  });
  // Las compañeras vuelven a casa (en convoy, con el hélix repartido).
  closeTeam(state, team, t);
}

/** Mando de una flota en combate: el nivel de su oficial (o 0). */
function missionCommander(state: GameState, m: Mission): { level: number; stars: number } {
  const o = m.officerId != null ? state.officers.find((x) => x.id === m.officerId) : undefined;
  const nc = officerNc(o);
  return { level: Math.floor(nc), stars: Math.round((nc % 1) * 6) };
}

/** Reparte un botín de mena entre varias flotas según su bodega. */
function shareLoot(team: Mission[], loot: Resources) {
  const caps = team.map((x) => cargoCapacity(x.ships, x.damaged));
  const total = caps.reduce((a, c) => a + c, 0);
  if (total <= 0) {
    for (const r of RESOURCES) team[0]!.cargo[r] += loot[r];
    return;
  }
  for (const r of RESOURCES) {
    let left = loot[r];
    team.forEach((x, i) => {
      const k = i === team.length - 1 ? left : Math.floor((loot[r] * caps[i]!) / total);
      x.cargo[r] += k;
      left -= k;
    });
  }
}

/** Suma la munición gastada por varias flotas (un solo informe). */
function mergeAmmoUsed(list: (BattleReport["ammoUsed"] | undefined)[]): BattleReport["ammoUsed"] | undefined {
  const xs = list.filter((x): x is NonNullable<BattleReport["ammoUsed"]> => !!x);
  if (xs.length <= 1) return xs[0];
  const out: NonNullable<BattleReport["ammoUsed"]> = { ...xs[0]!, lines: { ...emptySupplies() }, left: { ...emptySupplies() }, basic: 0, special: 0, byType: {} };
  for (const x of xs) {
    out.basic += x.basic;
    out.special += x.special;
    for (const l of SUPPLY_IDS) {
      out.lines![l] += x.lines?.[l] ?? 0;
      out.left![l] += x.left?.[l] ?? 0;
    }
    for (const [k, n] of Object.entries(x.byType ?? {})) out.byType![k] = (out.byType![k] ?? 0) + n;
  }
  out.type = Object.entries(out.byType!).sort((a, b) => b[1] - a[1])[0]?.[0];
  if (out.special <= 0) {
    out.type = undefined;
    out.byType = undefined;
  }
  return out;
}

/** Una sonda alcanza una flota NPC (convoy, patrulla, élite…): ve qué naves lleva. */
function scoutEvent(state: GameState, m: Mission, t: number) {
  const e = eventById(state, (m.target as Extract<MissionTarget, { type: "suceso" }>).eventId);
  if (!e || e.done) {
    addReport(state, { at: t, kind: "espionaje", title: "La sonda no encontró a nadie", outcome: "informe", note: "La flota ya se había ido." });
    return;
  }
  const ships = { ...(e.ships ?? {}) };
  e.intel = { at: t, ships };
  addReport(state, {
    at: t, kind: "espionaje", title: `Sonda sobre ${e.title}`, outcome: "informe", intel: { at: t, ships, defenses: {}, loot: ZERO() },
    advice: scanAdvice(ships), eventId: e.id,
  });
}

function espionage(state: GameState, nest: PirateNest, t: number) {
  if (nest.destroyedAt !== null) {
    addReport(state, { at: t, kind: "espionaje", title: `${nest.name}: destruido`, outcome: "informe", nestId: nest.id });
    return;
  }
  nest.intel = { at: t, ships: { ...nest.ships }, defenses: { ...nest.defenses }, loot: { ...nest.loot } };
  nest.seen = true;
  addReport(state, { at: t, kind: "espionaje", title: `Espionaje de ${nest.name}`, outcome: "informe", intel: nest.intel, advice: scanAdvice(nest.ships, nest.defenses), nestId: nest.id });
}

/** Fase 8: suma a unos escombros los bienes manufacturados que dejó una batalla. */
export function addDebrisGoods(place: { debrisGoods?: Partial<Record<MaterialId, number>> }, g: Partial<Record<MaterialId, number>> | undefined) {
  if (!g) return;
  for (const [k, n] of Object.entries(g) as [MaterialId, number][]) {
    if (!(n > 0)) continue;
    (place.debrisGoods ??= {})[k] = (place.debrisGoods[k] ?? 0) + n;
  }
}

function recycle(state: GameState, m: Mission, t: number) {
  const target = m.target;
  const place = target.type === "nido" ? state.nests.find((n) => n.id === target.nestId)! : getPlanet(state, (target as { planetId: string }).planetId);
  const debris = place.debris;
  const cap = cargoCapacity(m.ships, m.damaged) - (m.cargo.ferrita + m.cargo.silicio + m.cargo.helio3);
  const total = debris.ferrita + debris.silicio;
  const k = total <= cap ? 1 : cap / total;
  const fe = Math.floor(debris.ferrita * k);
  const got = { ferrita: fe, silicio: Math.min(debris.silicio, Math.max(0, Math.floor(cap) - fe)) };
  debris.ferrita -= got.ferrita;
  debris.silicio -= got.silicio;
  m.cargo.ferrita += got.ferrita;
  m.cargo.silicio += got.silicio;
  // Fase 8: placas, componentes e imanes entre los escombros (a la bodega de carga, si caben).
  let salvage: Goods | undefined;
  if (place.debrisGoods) {
    const took = stowGoods([m], place.debrisGoods as Goods);
    for (const [g, n] of Object.entries(took) as [MaterialId, number][]) place.debrisGoods[g] = Math.max(0, (place.debrisGoods[g] ?? 0) - n);
    if (Object.values(place.debrisGoods).every((n) => !(n! > 0))) delete place.debrisGoods;
    if (Object.keys(took).length > 0) salvage = took;
  }
  addReport(state, { at: t, kind: "reciclaje", title: `Reciclaje en ${targetName(state, m.target)}`, outcome: "informe", collected: got, ...(salvage ? { salvage } : {}), nestId: target.type === "nido" ? target.nestId : undefined });
}

function explore(state: GameState, m: Mission, c: Coords, t: number) {
  const key = systemKey(c.galaxy, c.system);
  if (!state.explored.includes(key)) state.explored.push(key);
  const sys = systemAt(state, c);
  addReport(state, { at: t, kind: "exploracion", title: `Exploración de ${sys.name} [${c.galaxy}:${c.system}]`, outcome: "informe", system: { galaxy: c.galaxy, system: c.system } });
  void m;
}

/**
 * Nave que funda cada misión de asentamiento: la colonizadora para colonias y
 * lunas propias (bases lunares), la nave de avanzada para puestos avanzados y
 * la terraformadora para terraformar.
 */
export function settlerFor(kind: MissionKind, settles?: BodyOwnership): string {
  if (kind === "terraformacion") return "terraformadora";
  if (kind === "puesto" && settles !== "luna") return "nave_avanzada";
  return "colonizadora";
}

/** La colonizadora (o la nave de avanzada) llega: funda la colonia o el puesto (y se queda), o vuelve si ya no se puede. */
function settle(state: GameState, m: Mission, t: number) {
  const target = m.target as { type: "cuerpo"; coords: Coords; body: string };
  const check = m.kind === "colonizacion" ? colonyCheck(state, target.coords, target.body) : outpostCheck(state, target.coords, target.body);
  const sys = systemAt(state, target.coords);
  const name = findBody(sys, target.body)?.name ?? target.body;
  if (!check.ok) {
    addReport(state, { at: t, kind: "colonizacion", title: `No se pudo fundar en ${name}`, outcome: "informe", note: check.reason, body: { coords: target.coords, body: target.body, name } });
    return;
  }
  // Se queda la nave que toca; las misiones de antes de la v27 llevaban colonizadora.
  const need = settlerFor(m.kind, check.kind);
  const used = (m.ships[need] ?? 0) > 0 ? need : (m.ships.nave_avanzada ?? 0) > 0 && check.kind === "puesto" ? "nave_avanzada" : "colonizadora";
  if ((m.ships[used] ?? 0) <= 0) {
    addReport(state, { at: t, kind: "colonizacion", title: `No se pudo fundar en ${name}`, outcome: "informe", note: `Hace falta una ${SHIP_CLASSES[need]!.name.toLowerCase()}` });
    return;
  }
  const p = foundSettlement(state, target.coords, check.body, check.kind, t);
  add(m.ships, used, -1);
  // Lo que traen los cargueros se queda en la nueva colonia.
  for (const r of RESOURCES) p.resources[r] += m.cargo[r];
  unloadGoods(p, m.goods);
  m.cargo = ZERO();
  delete m.goods;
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
  if (security === "baja") return { ships: { caza_ligero: 6 + rng.int(6), fragata_escolta: 1 + rng.int(2) }, pilots: 2 };
  const ships: Record<string, number> = { caza_ligero: 10 + rng.int(8), fragata_escolta: 2 + rng.int(3) };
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
  if (m.target.type === "cumulo") return startClusterMining(state, m, t);
  const target = m.target as { type: "cuerpo"; coords: Coords; body: string };
  const x = m.mining!;
  x.mix = focusMix(miningMix(state, target.coords, target.body), m.ships);
  x.rare = miningRare(state, m, target.coords, target.body);
  x.since = t;
  x.banked = 0;
  x.fullAt = x.perHour > 0 ? t + Math.round((x.hold / x.perHour) * HOUR) : t;
  const rng = createRng(battleSeed(state, m.id * 41 + 5));
  const chance = MINING.pirateChance[securityAt(state, target.coords)];
  x.pirateAt = rng.chance(chance) ? Math.round(t + rng.next() * (x.fullAt - t)) : null;
  m.phase = "orbita";
  m.tickAt = Math.min(x.fullAt, x.pirateAt ?? Infinity);
}

/** Mena cruda (cobre, titanita, neodimio) en unos bienes. */
const rawOre = (g: Goods | undefined) => (g ? (g.cobre ?? 0) + (g.titanita ?? 0) + (g.neodimio ?? 0) : 0);

/** Foto del cúmulo para un informe. */
function clusterSnapshot(state: GameState, target: { coords: Coords; slot: number }, t: number): NonNullable<BattleReport["cluster"]> {
  const v = clusterAt(state, target.coords, target.slot, t);
  return { coords: { ...v.coords }, slot: target.slot, name: v.name, asteroids: v.asteroids.map((a) => ({ label: a.label, ore: a.ore, amount: a.amount, left: a.left })) };
}

/** La sonda minera llega al cúmulo: lo escanea y vuelve con el informe. */
function prospect(state: GameState, m: Mission, t: number) {
  const target = m.target as { type: "cumulo"; coords: Coords; slot: number };
  const v = clusterAt(state, target.coords, target.slot, t);
  if (v.empty) {
    addReport(state, { at: t, kind: "exploracion", title: `Prospección: ${v.name} está vacío`, outcome: "informe", note: "Los asteroides se agotaron. Llegará otro cúmulo a este hueco más adelante." });
  } else {
    markScanned(state, clusterKey(target.coords, target.slot), t);
    const byOre = new Map<string, number>();
    for (const a of v.asteroids) if (a.left > 0) byOre.set(ORE_INFO[a.ore].name, (byOre.get(ORE_INFO[a.ore].name) ?? 0) + a.left);
    addReport(state, {
      at: t, kind: "exploracion", title: `Prospección de ${targetName(state, m.target)}`, outcome: "informe", cluster: clusterSnapshot(state, target, t),
      note: `${v.asteroids.filter((a) => a.left > 0).length} asteroides: ${[...byOre].map(([k, n]) => `${k.toLowerCase()} ${n.toLocaleString("es")}`).join(", ")}.`,
    });
  }
  goHome(state, m, t);
}

/** La flota minera llega al cúmulo: lo escanea si no lo conocías y extrae por orden de prioridad. */
function startClusterMining(state: GameState, m: Mission, t: number) {
  const target = m.target as { type: "cumulo"; coords: Coords; slot: number };
  const key = clusterKey(target.coords, target.slot);
  const x = m.mining!;
  const cl = x.cluster!;
  const rec = touchCluster(state, key, t);
  const v = clusterAt(state, target.coords, target.slot, t);
  const known = rec.scannedGen === rec.gen;
  if (cl.gen !== rec.gen || cl.order.length === 0) {
    cl.gen = rec.gen;
    cl.order = defaultOrder(v);
  } else {
    // Lo que no estuviera en la lista va al final (por si se agotó otro).
    const rest = defaultOrder(v).filter((i) => !cl.order.includes(i));
    cl.order = [...cl.order.filter((i) => v.asteroids[i]), ...rest];
  }
  cl.deep = deepShare(m.ships, m.damaged);
  cl.scanUntil = known ? t : t + Math.round(scanMs(state));
  if (!known) markScanned(state, key, t);
  x.mix = ZERO();
  x.since = cl.scanUntil;
  x.banked = 0;
  m.phase = "orbita";
  if (v.empty || v.left <= 0) {
    addReport(state, { at: t, kind: "mineria", title: `Minería: ${v.name} está vacío`, outcome: "informe", note: "Otros se llevaron lo que quedaba. La flota vuelve." });
    return goHome(state, m, t);
  }
  x.fullAt = clusterEnd(state, m, x.since).at;
  const rng = createRng(battleSeed(state, m.id * 41 + 5));
  const chance = MINING.pirateChance[securityAt(state, target.coords)];
  x.pirateAt = rng.chance(chance) ? Math.round(t + rng.next() * Math.max(1, x.fullAt - t)) : null;
  m.tickAt = Math.min(x.fullAt, x.pirateAt ?? Infinity);
}

/** Termina la extracción en un cúmulo: bodega llena, lista agotada o alguien se llevó parte (recalcula). */
function clusterTick(state: GameState, m: Mission, t: number) {
  const x = m.mining!;
  const gone = bankOre(state, m, t);
  const end = clusterEnd(state, m, t);
  const full = x.banked >= x.hold - 1;
  if (!full && end.at > t + 1000) {
    // Otra flota se llevó mena de la lista: sigue con lo que queda.
    x.fullAt = end.at;
    m.tickAt = Math.min(x.fullAt, x.pirateAt ?? Infinity);
    return;
  }
  const target = m.target as { type: "cumulo"; coords: Coords; slot: number };
  const snap = clusterSnapshot(state, target, t);
  addReport(state, {
    at: t, kind: "mineria", title: `Minería en ${targetName(state, m.target)}: ${full ? "bodega llena" : "lista agotada"}`, outcome: "informe",
    mined: { ...m.cargo }, goods: m.goods ? { ...m.goods } : undefined, cluster: snap,
    note: `${gone.length ? `Se agotaron ${gone.join(", ")}. ` : ""}La flota vuelve a la base con la mena.`,
  });
  goHome(state, m, t);
}

/**
 * Cambia el orden de prioridad de una flota que mina un cúmulo (o que va de
 * camino). Los asteroides que no estén en la lista no se tocan.
 */
export function setMiningPriority(state: GameState, missionId: number, order: number[], nowMs: number): FleetCheck<number[]> {
  advance(state, nowMs);
  const m = state.missions.find((x) => x.id === missionId);
  if (!m || m.kind !== "mineria" || !m.mining?.cluster || m.target.type !== "cumulo") return { ok: false, reason: "Esa flota no está minando un cúmulo" };
  if (m.phase === "vuelta") return { ok: false, reason: "La flota ya vuelve" };
  const v = clusterAt(state, m.target.coords, m.target.slot, state.now);
  const clean = [...new Set(order)].filter((i) => Number.isInteger(i) && v.asteroids[i]);
  if (clean.length === 0) return { ok: false, reason: "Deja al menos un asteroide en la lista" };
  const x = m.mining;
  if (m.phase === "orbita") {
    bankOre(state, m, Math.max(state.now, x.since));
    x.cluster!.order = clean;
    x.fullAt = clusterEnd(state, m, x.since).at;
    m.tickAt = Math.min(x.fullAt, x.pirateAt ?? Infinity);
  } else x.cluster!.order = clean;
  return { ok: true, value: clean };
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

export function goHome(state: GameState, m: Mission, t: number) {
  m.phase = "vuelta";
  m.legStart = t;
  m.tickAt = null;
  m.returnAt = t + backLegMs(state, m);
}

function miningTick(state: GameState, m: Mission) {
  const x = m.mining!;
  const t = m.tickAt!;
  if (x.pirateAt != null && x.pirateAt <= x.fullAt) return miningPirates(state, m, x.pirateAt);
  if (x.cluster) return clusterTick(state, m, t);
  bankOre(state, m, x.fullAt);
  addReport(state, {
    at: t, kind: "mineria", title: `Minería en ${targetName(state, m.target)}: bodega llena`, outcome: "informe",
    mined: { ...m.cargo }, goods: m.goods ? { ...m.goods } : undefined,
    note: "La flota vuelve a la base con la mena.",
  });
  goHome(state, m, t);
}

function miningPirates(state: GameState, m: Mission, t: number) {
  const x = m.mining!;
  x.pirateAt = null;
  bankOre(state, m, t);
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
      fleets: [missionFleet(state, m, p, "Flota minera", { level: Math.floor(nc), stars: Math.round((nc % 1) * 6) }, "defensa", t)],
      bonus: playerBonus(state.research),
    },
    terrainId: body?.kind === "asteroide" || m.target.type === "cumulo" ? "asteroides" : "abierto",
    seed: battleSeed(state, m.id * 47 + 11),
    approach: SPACE_APPROACH,
  });
  const ammoUsed = burnAmmo(m, battle.defensor);
  burnFuel(state, m, battle.defensor, 0, t);
  const mine = survivors(battle.defensor);
  m.ships = mine.ships;
  m.damaged = mine.damaged;
  const outcome: BattleReport["outcome"] = battle.winner === "defensor" ? "victoria" : battle.winner === "atacante" ? "derrota" : "empate";
  awardXp(state, p, battle.defensor, battle.atacante, outcome, t, m.officerId);

  const before = { ...m.cargo };
  const beforeGoods = m.goods ? { ...m.goods } : undefined;
  const cap = miningCapacity(state, m.ships, m.damaged);
  const total = m.cargo.ferrita + m.cargo.silicio + m.cargo.helio3;
  // Si pierde el campo, los piratas se llevan parte; lo que no cabe en las bodegas que quedan, se pierde.
  let k = outcome === "derrota" ? 1 - MINING.lootOnDefeat : 1;
  if (total * k > cap.hold) k = total > 0 ? cap.hold / total : 0;
  for (const r of RESOURCES) m.cargo[r] = Math.floor(m.cargo[r] * k);
  if (m.goods) for (const g of GOODS) if (m.goods[g]) m.goods[g] = Math.floor(m.goods[g]! * k);
  const lost: Resources = { ferrita: before.ferrita - m.cargo.ferrita, silicio: before.silicio - m.cargo.silicio, helio3: before.helio3 - m.cargo.helio3 };
  const stolen = cargoDiff(before, beforeGoods, m.cargo, m.goods);
  const sv = outcome === "victoria" ? salvageInto([m], salvageFrom(battle.atacante, battleSeed(state, m.id * 53 + 7))) : {};
  x.hold = cap.hold;
  x.perHour = cap.perHour;
  x.banked = m.cargo.ferrita + m.cargo.silicio + m.cargo.helio3 + rawOre(m.goods);
  if (x.cluster) x.cluster.deep = deepShare(m.ships, m.damaged);
  const alive = count(m.ships) + m.damaged.length > 0;
  const keepMining = alive && outcome === "victoria" && x.perHour > 0 && x.banked < x.hold
    && (!x.cluster || !clusterEnd(state, m, t).exhausted || clusterEnd(state, m, t).at > t);
  addReport(state, {
    at: t, kind: "mineria", title: `Piratas en ${name}`, playerSide: "defensor", battle, outcome, ammoUsed, mined: { ...m.cargo }, ...sv, stolen,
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
    x.since = Math.max(t, x.cluster?.scanUntil ?? t);
    x.fullAt = x.cluster ? clusterEnd(state, m, x.since).at : t + Math.round(((x.hold - x.banked) / x.perHour) * HOUR);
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
  // Un mercado bloqueado por piratas: el convoy choca seguro con la flota del bloqueo y, si no gana, no comercia.
  const blockade = stationBlockade(state, st.id);
  const chance = blockade ? 1 : st.vanguard ? 0 : TRADE.ambushChance[st.security] * (escorts >= 2 ? 0.5 : 1);
  let battle: BattleResult | undefined;
  let outcome: BattleReport["outcome"] = "informe";
  let ammoUsed: BattleReport["ammoUsed"];
  let lostNote = "";
  let salvage: Goods | undefined;
  if (rng.chance(chance)) {
    const fight = ambushFight(state, m, t, st.security, `Emboscada camino de ${name}`, "comercio",
      blockade ? { ships: { ...blockade.ships! }, pilots: blockade.pilots ?? 2, name: "Flota del bloqueo" } : undefined);
    battle = fight.battle;
    outcome = fight.outcome;
    ammoUsed = fight.ammoUsed;
    lostNote = fight.lostNote;
    salvage = fight.salvage;
    if (!fight.alive) {
      addReport(state, { at: t, kind: "comercio", title: `Emboscada camino de ${name}`, playerSide: "defensor", battle, outcome, ammoUsed, note: lostNote.trim() });
      return;
    }
    if (blockade && outcome !== "victoria") {
      addReport(state, {
        at: t, kind: "comercio", title: `Bloqueo en ${name}`, playerSide: "defensor", battle, outcome, ammoUsed,
        note: `El bloqueo pirata no dejó pasar al convoy: vuelve sin comerciar.${lostNote}`,
      });
      return;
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
  if (m.target.type === "suceso" && m.kind === "espionaje") scoutEvent(state, m, t);
  else if (m.target.type === "suceso") {
    if (eventMissionArrives(state, m, t)) return;
  } else if (m.kind === "despliegue") {
    if (convoyAmbush(state, m, t)) return deploy(state, m, t);
    return dropDead(state, m, t);
  } else if (m.kind === "transporte") {
    if (convoyAmbush(state, m, t)) deliver(state, m, t);
  } else if (m.kind === "comercio") tradeArrive(state, m, t);
  else if (m.kind === "exploracion" && m.target.type === "sistema") explore(state, m, m.target.coords, t);
  else if (m.kind === "exploracion" && m.target.type === "cumulo") prospect(state, m, t);
  else if (m.kind === "colonizacion" || m.kind === "puesto") settle(state, m, t);
  else if (m.kind === "terraformacion") {
    if (startTerraform(state, m, t)) return;
  } else if (m.target.type === "incursion") {
    interceptRaid(state, m, t);
  } else if (m.target.type === "mundo") {
    if (m.kind === "ataque") attackWorld(state, m, t);
    else spyWorld(state, m, t);
  } else if (m.target.type === "nido") {
    const nestId = m.target.nestId;
    const nest = state.nests.find((n) => n.id === nestId)!;
    if (m.kind === "ataque") attackNest(state, m, nest, t);
    else if (m.kind === "espionaje") espionage(state, nest, t);
    else recycle(state, m, t);
  } else recycle(state, m, t);
  dropDead(state, m, t);
}

/** La misión vuelve; si no le quedan naves, desaparece (y su oficial puede perderse). */
function dropDead(state: GameState, m: Mission, t: number) {
  m.phase = "vuelta";
  if (count(m.ships) + m.damaged.length === 0 && state.missions.includes(m)) {
    settleCenterShips(state, m, t);
    // Una ruta automática que pierde sus naves se detiene.
    const r = m.routeId != null ? state.routes.find((x) => x.id === m.routeId) : undefined;
    if (r && r.missionId === m.id) {
      r.missionId = null;
      r.active = false;
      r.nextTryAt = null;
    }
    releaseOfficer(state, m.officerId, true, t, m.id);
    state.missions.splice(state.missions.indexOf(m), 1);
  }
}

/**
 * Transportes, despliegues y rutas automáticas también pueden caer en una
 * emboscada pirata al llegar (más en zonas sin ley; la escolta la hace menos
 * probable). Devuelve si la flota sigue viva y con algo que entregar.
 */
function convoyAmbush(state: GameState, m: Mission, t: number): boolean {
  const to = targetCoords(state, m.target);
  const kind = m.kind === "despliegue" ? "despliegue" : "transporte";
  const route = m.routeId != null ? state.routes.find((r) => r.id === m.routeId) : undefined;
  // Fase 9: un mundo bloqueado. El convoy choca seguro con la flota del bloqueo.
  const b = m.target.type === "orbita" ? blockadeOf(state, m.target.planetId) : undefined;
  if (b) {
    if (route) route.ambushes = (route.ambushes ?? 0) + 1;
    const fight = ambushFight(state, m, t, securityAt(state, to), `Bloqueo de ${targetName(state, m.target)}`, kind, { ships: { ...b.ships }, pilots: b.pilots, name: `Bloqueo de ${b.name}` }, true);
    rememberBlockader(state, b, m.ships, t);
    const broken = blockadeAfterBattle(state, b, fight.battle, fight.outcome, t);
    if (!broken) b.stopped = (b.stopped ?? 0) + 1;
    return fight.alive && broken;
  }
  const from = state.planets.find((x) => x.id === m.planetId)?.coords ?? to;
  const rng = createRng(battleSeed(state, m.id * 71 + 29));
  const risk = convoyRiskParts(state, from, to, escortPoints(m.ships));
  if (!rng.chance(risk.chance)) return true;
  if (route) route.ambushes = (route.ambushes ?? 0) + 1;
  // Quién ataca: piratas o la flota de una civilización en guerra contigo.
  const foe = rng.int(1 + risk.nests + risk.enemies.length);
  const enemy = risk.enemies[foe - 1 - risk.nests];
  const security = securityAt(state, to);
  let raiders: { ships: Record<string, number>; pilots: number; name?: string } | undefined;
  if (enemy || m.center) {
    raiders = { ...miningRaiders(security, createRng(battleSeed(state, m.id * 59 + 17))), ...(enemy ? { name: `Flota de ${enemy}` } : {}) };
    // Los envíos grandes de un centro atraen a más atacantes.
    const k = m.center ? Math.max(1, Math.min(6, Math.sqrt(missionLoad(m) / 50_000))) : 1;
    for (const id of Object.keys(raiders.ships)) raiders.ships[id] = Math.round(raiders.ships[id]! * k);
  }
  const title = `${enemy ? `Asalto de ${enemy}` : "Emboscada"} camino de ${targetName(state, m.target)}`;
  const fight = ambushFight(state, m, t, security, title, kind, raiders, false, enemy ? `Las naves de ${enemy}` : undefined);
  // Si ganan el asalto, además de la carga capturan la mitad de los cargueros del centro (que los repone con el tiempo).
  if (m.center && fight.alive && fight.outcome === "derrota") {
    let taken = 0;
    for (const id of Object.keys(m.center)) {
      const n = Math.floor((m.ships[id] ?? 0) * CENTER_EXPORTS.captured);
      if (n > 0) add(m.ships, id, -n);
      taken += n;
    }
    const rep = state.reports[state.reports.length - 1];
    if (taken > 0 && rep) rep.note = `${rep.note ?? ""} ${taken === 1 ? "Capturaron un carguero" : `Capturaron ${taken} cargueros`} del centro, que los irá reponiendo.`.trim();
  }
  return fight.alive;
}

/** Escolta de un convoy: tamaño de sus naves de guerra (una fragata = 1, un caza = 0,1). */
export const escortPoints = (ships: Record<string, number>) =>
  Object.entries(ships).filter(([id]) => isWarship(id)).reduce((a, [id, n]) => a + n * Math.max(0.1, SHIP_CLASSES[id]!.sizePoints), 0);

/** Piratas de ruta contra una flota en viaje (convoy, transporte, despliegue). */
function ambushFight(
  state: GameState, m: Mission, t: number, security: Security, title: string, kind: BattleReport["kind"], raidersIn?: { ships: Record<string, number>; pilots: number; name?: string },
  blockade = false, who = "Los piratas",
): { alive: boolean; outcome: BattleReport["outcome"]; battle: BattleResult; ammoUsed: BattleReport["ammoUsed"]; lostNote: string; salvage?: Goods } {
  const p = getPlanet(state, m.planetId);
  const raiders = raidersIn ?? miningRaiders(security, createRng(battleSeed(state, m.id * 59 + 17)));
  const officer = m.officerId != null ? state.officers.find((o) => o.id === m.officerId) : undefined;
  const nc = officerNc(officer);
  const battle = resolveBattle({
    attacker: { name: who === "Los piratas" ? "Piratas" : raidersIn?.name ?? "Piratas", fleets: [{ name: raidersIn?.name ?? "Piratas de ruta", commander: { level: raiders.pilots, stars: 0 }, doctrine: "asalto", groups: groups(raiders.ships, [], raiders.pilots) }] },
    defender: {
      name: "Convoy",
      fleets: [missionFleet(state, m, p, "Convoy", { level: Math.floor(nc), stars: Math.round((nc % 1) * 6) }, "defensa", t)],
      bonus: playerBonus(state.research),
    },
    terrainId: interceptTerrain(security, createRng(battleSeed(state, m.id * 61 + 23)).next()),
    seed: battleSeed(state, m.id * 61 + 19),
    approach: SPACE_APPROACH,
  });
  const ammoUsed = burnAmmo(m, battle.defensor);
  burnFuel(state, m, battle.defensor, 0, t);
  const mine = survivors(battle.defensor);
  m.ships = mine.ships;
  m.damaged = mine.damaged;
  const outcome: BattleReport["outcome"] = battle.winner === "defensor" ? "victoria" : battle.winner === "atacante" ? "derrota" : "empate";
  awardXp(state, p, battle.defensor, battle.atacante, outcome, t, m.officerId);
  const alive = count(m.ships) + m.damaged.length > 0;
  let lostNote = "";
  const before = { ...m.cargo };
  const beforeGoods = m.goods ? { ...m.goods } : undefined;
  if (!alive) {
    m.cargo = ZERO();
    delete m.goods;
    lostNote = ` ${who} destruyeron la flota con toda su carga.`;
  } else {
    // Si pierde (o empata), los piratas se llevan parte; lo que no cabe en las bodegas que quedan, se pierde.
    let k = outcome === "victoria" ? 1 : 1 - TRADE.ambushLoot;
    const cap = cargoCapacity(m.ships, m.damaged);
    const load = missionLoad(m);
    if (load * k > cap) k = load > 0 ? cap / load : 0;
    if (k < 1) {
      for (const r of RESOURCES) m.cargo[r] = Math.floor(m.cargo[r] * k);
      if (m.goods) for (const g of GOODS) if (m.goods[g]) m.goods[g] = Math.floor(m.goods[g]! * k);
      lostNote = ` ${who} se llevaron parte de la carga.`;
    }
  }
  // Si gana, rescata de los restos de los piratas lo que quepa en sus bodegas.
  const stolen = alive ? cargoDiff(before, beforeGoods, m.cargo, m.goods) : undefined;
  const sv = alive && outcome === "victoria" ? salvageInto([m], salvageFrom(battle.atacante, battleSeed(state, m.id * 67 + 23))) : {};
  const salvage = sv.salvage;
  if (kind !== "comercio")
    addReport(state, {
      at: t, kind, title, playerSide: "defensor", battle, outcome, ammoUsed, ...sv, stolen,
      note: !alive ? lostNote.trim()
        : blockade ? (outcome === "victoria" ? `Rompiste el bloqueo: la flota entra en órbita.${lostNote}` : `El bloqueo no la deja pasar: vuelve sin descargar.${lostNote}`)
        : `La flota sigue su camino.${lostNote}`,
    });
  return { alive, outcome, battle, ammoUsed, lostNote, salvage };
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
  settleCenterShips(state, m, at);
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
  for (const [id, n] of Object.entries(m.ships)) add(dest.ships, id, n);
  dest.damaged.push(...m.damaged);
  // La munición de las naves se queda a bordo (sin reponer: eso se hace a mano, como reparar).
  dockSupply(dest, m.loaded);
  // La munición especial que no se usó se queda a bordo (o baja al polvorín, si se eligió).
  dockSpecial(dest, missionLoads(m));
  if (m.basicLoaded) storeSupply(dest, "proyectil", m.basicLoaded); // partidas antiguas
  // El hélix que sobró en los tanques se descarga.
  if (m.fuelLoaded !== undefined && m.fuelNeed !== undefined) addStock(dest, FUEL, Math.max(0, m.fuelLoaded - m.fuelNeed));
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
  const base = nestBase(nest.tier, nest.type);
  // Fase 5b: los nidos crecen contigo. Si ya te superan de largo se quedan quietos
  // (salvo la élite, los de nivel máximo); si se quedan atrás, siguen creciendo.
  // Su poder (flotas y defensas) se mide contra tu fuerza (flota y defensas).
  const ratio = nestRatio(state, nest);
  if (nest.tier < PIRATE_TIERS.length && ratio > NPC_POWER.stopAbove) return;
  const cap = ratio < NPC_POWER.catchUp ? PIRATES.maxGrowth * 4 : PIRATES.maxGrowth;
  nest.growth = Math.max(nest.growth, Math.min(cap, nest.growth * PIRATES.growthFactor));
  // Fase 9: parte de lo que crece va a contrarrestar lo que te vio (IA adaptativa).
  const grown: Record<string, number> = {};
  for (const [id, n] of Object.entries(base.ships)) grown[id] = Math.ceil(n * nest.growth);
  const mem = adaptStale(nest.adapt, at, state.speed) ? undefined : nest.adapt;
  for (const [id, n] of Object.entries(adaptFleet(grown, mem, nest.tier))) nest.ships[id] = Math.max(nest.ships[id] ?? 0, n);
  for (const [id, n] of Object.entries(base.defenses)) nest.defenses[id] = Math.max(nest.defenses[id] ?? 0, n);
  for (const r of RESOURCES) nest.loot[r] = Math.max(nest.loot[r], Math.round(base.loot[r] * nest.growth));
}

/** Una banda nueva se instala en otro sistema (tras la destrucción total de un nido). */
function spawnReplacement(state: GameState, old: PirateNest) {
  const at = old.respawnAt!;
  old.respawnAt = null;
  const home = state.planets.find((p) => p.kind === "planeta")?.coords ?? old.coords;
  const rng = createRng(battleSeed(state, state.nextId * 97 + old.tier));
  const used = new Set(state.nests.filter((n) => !n.gone).map((n) => n.boss));
  const free = PIRATE_NAMES.filter((x) => !used.has(x));
  const boss = free.length > 0 ? free[rng.int(free.length)]! : `${PIRATE_NAMES[rng.int(PIRATE_NAMES.length)]} ${state.nextId}`;
  const n = spreadNest(state.seed, rng, `n${state.nextId++}`, home, boss, at, state.speed, Math.min(PIRATE_TIERS.length, old.tier + 1), new Set(state.nests.filter((x) => !x.gone && x.coords.galaxy === home.galaxy).map((x) => x.coords.system)));
  n.nextRaidAt = Math.max(n.nextRaidAt, at + (PIRATES.raidEveryH * HOUR) / state.speed);
  state.nests.push(n);
  // El nido destruido deja de listarse (los contratos ya se cobraron al destruirlo).
  state.nests.splice(state.nests.indexOf(old), 1);
  pushLog(state, { at, type: "nido_nuevo", nestName: n.name, tier: n.tier, coords: n.coords });
}

function respawn(state: GameState, nest: PirateNest) {
  if (nest.gone) return spawnReplacement(state, nest);
  const at = nest.respawnAt!;
  const tier = Math.min(PIRATE_TIERS.length, nest.tier + 1);
  const t = PIRATE_TIERS[tier - 1]!;
  const boss = nest.boss ?? nest.name.split(" de ").slice(1).join(" de ");
  const base = nestBase(tier, nest.type);
  nest.tier = tier;
  nest.name = `${t.name} de ${boss}`;
  // Fase 9: vuelve armada contra lo que le destruyó.
  nest.ships = adaptFleet(base.ships, adaptStale(nest.adapt, at, state.speed) ? undefined : nest.adapt, tier);
  nest.defenses = base.defenses;
  nest.loot = base.loot;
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
  const kind = NEST_TYPES[nest.type ?? "saqueadores"];
  // Tregua entre oleadas: el nido espera, y ataca el primero que esté listo después.
  // Es un sorteo con peso (nivel² y su clase): suelen salir los nidos fuertes, pocas veces los pequeños.
  if (at < state.piratesCalmUntil) {
    const turn = createRng(battleSeed(state, state.nextId * 31 + state.nests.indexOf(nest) * 1009 + 7)).next();
    nest.nextRaidAt = state.piratesCalmUntil + (PIRATES.raidEveryH * kind.raidEvery * (-Math.log(1 - turn) / nest.tier ** 2) * HOUR) / state.speed;
    return;
  }
  nest.nextRaidAt = at + ((PIRATES.raidEveryH * kind.raidEvery * (0.75 + 0.5 * rng.next())) * HOUR) / state.speed;
  const ships: Record<string, number> = {};
  for (const [id, n] of Object.entries(nest.ships)) {
    const k = Math.floor(n * PIRATES.raidFraction);
    if (k > 0) ships[id] = k;
  }
  if (count(ships) === 0) return;
  // Fase 5b: un nido mucho más fuerte que tú no manda todo, sino una patrulla a tu medida.
  const capped = capFleet(ships, NPC_POWER.raidCap * playerPower(state));
  for (const id of Object.keys(ships)) if (!capped[id]) delete ships[id];
  Object.assign(ships, capped);
  if (count(ships) === 0) return;
  // Atacan el planeta o el puesto avanzado (no las lunas) más cercano: los
  // puestos en el espacio profundo suelen ser los primeros en caer.
  const targets = state.planets.filter((x) => x.kind === "planeta" || x.kind === "puesto");
  const p = (targets.length > 0 ? targets : state.planets).reduce((a, b) => (distance(nest.coords, b.coords) < distance(nest.coords, a.coords) ? b : a));
  for (const [id, n] of Object.entries(ships)) add(nest.ships, id, -n);
  const travel = travelTimeMs(distance(nest.coords, p.coords), fleetSpeed(ships), state.speed);
  const raid: Raid = { id: state.nextId++, nestId: nest.id, planetId: p.id, ships, launchAt: at, arriveAt: at + travel, objective: raidObjective(nest, rng.next()), detectedAt: at, intelLevel: 0 };
  state.raids.push(raid);
  startPirateCalm(state, raid.arriveAt, rng.next());
  stampDetection(state, raid, nest.name);
  onRaidLaunched(state, raid);
}

// ───────────────────────────── Balance de una operación ─────────────────────────────

const credits = (r: Partial<Record<ItemId, number>>) => Object.entries(r).reduce((a, [id, n]) => a + (n ?? 0) * (REF_PRICE[id as ItemId] ?? 0), 0);

export interface OperationBalance {
  gained: { label: string; value: number }[];
  spent: { label: string; value: number }[];
  net: number;
}

/**
 * Balance de un ataque en créditos (a precio de referencia): botín, bienes
 * rescatados y recompensa contra munición gastada, hélix del viaje, naves
 * perdidas y reparaciones. Sirve para ver si el PvE sale a cuenta.
 */
export function operationBalance(r: BattleReport): OperationBalance | null {
  if (!r.battle || !r.playerSide || r.kind !== "ataque") return null;
  const mine = r.battle[r.playerSide];
  const gained: OperationBalance["gained"] = [];
  const spent: OperationBalance["spent"] = [];
  if (r.loot) gained.push({ label: "Botín", value: credits(r.loot) });
  if (r.salvage) gained.push({ label: "Bienes rescatados", value: credits(r.salvage) });
  if (r.bounty) gained.push({ label: "Recompensa", value: r.bounty });
  const u = r.ammoUsed;
  if (u) {
    let ammo = 0;
    for (const l of SUPPLY_IDS) {
      const c = SUPPLY_DEPOT[l].cost;
      ammo += (u.lines?.[l] ?? 0) * (c.ferrita * REF_PRICE.ferrita + c.silicio * REF_PRICE.silicio + c.helio3 * REF_PRICE.helio3);
    }
    for (const [type, n] of Object.entries(u.byType ?? {})) {
      const rec = AMMO_BY_TYPE[type];
      if (rec) ammo += (n * credits(rec.cost)) / AMMO_LOT;
    }
    if (ammo > 0) spent.push({ label: "Munición", value: ammo });
  }
  if (r.fuelSpent) spent.push({ label: "Hélix", value: r.fuelSpent * REF_PRICE.helix });
  let lost = 0;
  let repair = 0;
  for (const [id, c] of Object.entries(mine.byClass)) {
    const cls = SHIP_CLASSES[id];
    if (!cls) continue;
    lost += (c.destroyed + c.lostInRetreat) * credits(cls.cost);
  }
  for (const d of mine.damaged) {
    const cls = SHIP_CLASSES[d.classId];
    if (cls) repair += credits(cls.cost) * REPAIR_COST_FRACTION * (1 - d.hullFraction);
  }
  if (lost > 0) spent.push({ label: "Naves perdidas", value: lost });
  if (repair > 0) spent.push({ label: "Reparaciones", value: repair });
  const net = gained.reduce((a, x) => a + x.value, 0) - spent.reduce((a, x) => a + x.value, 0);
  return { gained, spent, net };
}

// ───────────────────────────── Interceptar incursiones ─────────────────────────────

/** Margen mínimo para interceptar: la flota tiene que cruzarse con la incursión antes de que llegue a la órbita. */
export const INTERCEPT = { marginMs: 60_000 };

/**
 * Cuándo y dónde se cruza una flota que sale a interceptar con una incursión:
 * las dos se acercan a la vez, así que se encuentran en el tramo que le queda
 * a la incursión, más cerca de tu planeta cuanto más lenta sea tu flota.
 */
export function interceptLeg(state: GameState, raidId: number, ships: Record<string, number>, from: Coords): FleetCheck<{ ms: number; distance: number; meetAt: number }> {
  const raid = state.raids.find((r) => r.id === raidId);
  if (!raid) return { ok: false, reason: "Esa incursión ya no está en camino" };
  const p = getPlanet(state, raid.planetId);
  const src = raid.civId ? civRaidNest(state, raid).coords : state.nests.find((n) => n.id === raid.nestId)?.coords ?? p.coords;
  const remaining = raid.arriveAt - state.now;
  const total = Math.max(1, raid.arriveAt - raid.launchAt);
  const raidSpeed = Math.max(1, fleetSpeed(raid.ships));
  const own = Math.max(1, fleetSpeed(ships, state.research));
  const reach = legOf(state, ships, from, p.coords);
  const ms = Math.max(reach.ms, Math.round((remaining * raidSpeed) / (raidSpeed + own)));
  if (ms + INTERCEPT.marginMs >= remaining) return { ok: false, reason: "No llega a tiempo: la incursión estará en la órbita antes" };
  const left = distance(src, p.coords) * Math.min(1, remaining / total);
  return { ok: true, value: { ms, distance: Math.max(reach.distance, Math.round((left * own) / (raidSpeed + own))), meetAt: state.now + ms } };
}

/** Una flota se cruza con una incursión antes de que llegue: batalla en el espacio abierto, sin defensas. */
function interceptRaid(state: GameState, m: Mission, t: number) {
  const target = m.target as Extract<MissionTarget, { type: "incursion" }>;
  const idx = state.raids.findIndex((r) => r.id === target.raidId);
  const p = getPlanet(state, m.planetId);
  if (idx < 0) {
    const patrol = state.world?.events.find((e) => e.kind === "patrulla" && e.raidId === target.raidId);
    const why = patrol
      ? "La Vanguardia se te adelantó y cortó la incursión antes de que llegaras: no llegará a tu planeta."
      : "Cuando llegó tu flota la incursión ya no estaba en ruta: llegó antes a su destino o se dio la vuelta. Mira el informe de la defensa del planeta.";
    addReport(state, { at: t, kind: "ataque", title: "Intercepción: la incursión ya no estaba", outcome: "informe", note: why });
    return;
  }
  const raid = state.raids[idx]!;
  const nest = raid.civId ? civRaidNest(state, raid) : state.nests.find((n) => n.id === raid.nestId)!;
  // Fase 8B: las flotas de la misma fuerza de tarea que llegan a la vez interceptan juntas.
  const team = [m, ...jointPartners(state, m, t)];
  const attacker: SideInput = {
    name: p.name,
    fleets: teamFleets(state, team, p, t),
    bonus: playerBonus(state.research),
    ambushReady: canAmbush(state, getPlanet(state, raid.planetId).coords),
  };
  const defender = nestFleet(nest, "asalto", raid.ships, false);
  rememberPlayer(state, raid, teamShips(team), t);
  // Fase 2: el terreno del encuentro depende de la seguridad de la región del planeta defendido.
  const terrainId = spaceTerrain(state, getPlanet(state, raid.planetId).coords, m.id * 41 + raid.id);
  const battle = resolveBattle({ attacker, defender, terrainId, seed: battleSeed(state, m.id * 41 + raid.id), approach: SPACE_APPROACH, noQuarter: team.some((x) => x.noQuarter) });
  const ammoUsed = mergeAmmoUsed(team.map((x, i) => burnAmmo(x, battle.atacante, i)));
  team.forEach((x, i) => {
    burnFuel(state, x, battle.atacante, i, t);
    const mine = survivors(team.length > 1 ? battle.atacante.perFleet?.[i] ?? battle.atacante : battle.atacante);
    x.ships = mine.ships;
    x.damaged = mine.damaged;
  });
  const pirates = survivors(battle.defensor).ships;
  for (const d of battle.defensor.damaged) add(pirates, d.classId, 1);
  const won = battle.winner === "atacante";
  const outcome: BattleReport["outcome"] = won ? "victoria" : battle.winner === "defensor" ? "derrota" : "empate";
  awardXp(state, p, battle.atacante, battle.defensor, outcome, t, team.map((x) => x.officerId));
  const target2 = getPlanet(state, raid.planetId);
  const notes: string[] = [];
  let stopped = false;
  // Interceptar es cortarle el paso: si gana tu flota o los piratas se retiran, la incursión no llega.
  if (won || count(pirates) === 0 || battle.defensor.retreated) {
    // La incursión se deshace: lo que queda vuelve a su base y no llega a tu planeta.
    state.raids.splice(idx, 1);
    stopped = true;
    if (raid.civId) civRaidResolved(state, raid, "victoria", pirates);
    else if (nest.destroyedAt === null) for (const [id, n] of Object.entries(pirates)) add(nest.ships, id, n);
    onRaidResolved(state, raid, "victoria", undefined);
    notes.push(`La incursión no llegará a ${target2.name}: ${count(pirates) > 0 ? "lo que queda de ella se vuelve a su base" : "no queda nada de ella"}.`);
  } else {
    raid.ships = pirates;
    notes.push(`Tu flota no pudo frenarla: lo que queda de la incursión sigue hacia ${target2.name} (${num0(count(pirates))} naves): allí la esperan tu flota defensora y tus defensas.`);
  }
  const got = won ? salvageInto(team, salvageFrom(battle.defensor, battleSeed(state, m.id * 43 + 7))) : {};
  addReport(state, {
    at: t, kind: "ataque", title: `Intercepción · ${raidSourceName(state, raid)}`, playerSide: "atacante", battle, outcome, ammoUsed, fuelSpent: team.reduce((a, x) => a + (x.fuelNeed ?? 0), 0) || undefined,
    fleetNames: team.length > 1 ? team.map((x) => missionFleetName(state, x)) : undefined,
    salvage: got.salvage, salvageFound: got.salvageFound, nestId: raid.civId ? undefined : nest.id,
    siege: { objective: "destruccion_total", layers: [], breached: stopped, notes },
    formations: { atacante: formationById(state, m.formation ?? "linea_cerrada")?.name, defensor: pirateFormationName(nest) },
  });
  closeTeam(state, team, t);
}

// ───────────────────────────── Defensa del planeta ─────────────────────────────

/** Nombres de las capas de un asedio (índice = capa). */
export const SIEGE_LAYERS = ["Flota defensora", "Reserva", "Órbita: minas, escudos y defensas orbitales", "Superficie: defensas terrestres"];
export const ORBITAL_LAYER = 2;
export const GROUND_LAYER = 3;

/** Capa de una defensa fija: las orbitales y las minas en la órbita; el resto en la superficie. */
export const defenseLayer = (id: string) => (SHIP_CLASSES[id]?.section === "orbital" || SHIP_CLASSES[id]?.section === "espacial" ? ORBITAL_LAYER : GROUND_LAYER);

export const DOCKED_ORDER_TEXT: Record<DockedOrder, { name: string; text: string }> = {
  atracada: {
    name: "Quedarse atracada",
    text: "No combate. Si la flota defensora y las defensas caen, las naves atracadas quedan indefensas en los astilleros y lo más probable es que se pierdan.",
  },
  reserva: { name: "Reserva", text: "Las naves de combate esperan y entran en cuanto cae la flota defensora. Las civiles se quedan atracadas." },
  huir: { name: "Huir y volver", text: "Salen del sistema al sonar la alarma y vuelven cuando acaba la batalla. Pagan del planeta el hélix del salto; sin él, se quedan atracadas." },
  luna: { name: "Refugiarse en la luna", text: "Se mudan a la luna del planeta (necesita dique lunar) y se quedan allí. Sin luna con dique, se quedan atracadas." },
};

/** Lo que pierden en los astilleros las naves atracadas si el enemigo gana (fracción, entre estas dos). */
export const DOCKED_LOSS = { min: 0.4, max: 0.8 };

export const guardOf = (p: Planet): PlanetGuard => (p.guard ??= defaultGuard());

/** Sensores con los que tus defensores e interceptores pueden tender una emboscada (doctrina emboscada en terreno que lo permite). */
export const AMBUSH_SENSORS = 4;
export const canAmbush = (state: GameState, c?: { galaxy: number }) =>
  (state.research.sensores ?? 0) >= AMBUSH_SENSORS || (!!c && inNeutralZone(c.galaxy, homePlanet(state).coords));

/** Cambia la defensa del planeta (flotas defensoras, munición, helio-3, doctrina y órdenes del resto). */
export function setGuard(state: GameState, planetId: string, patch: Partial<PlanetGuard>): boolean {
  const p = getPlanet(state, planetId);
  const g = guardOf(p);
  if (patch.mode) {
    // Al pasar de un modo antiguo a flotas, se parte de todas las flotas del planeta.
    if (patch.mode === "flotas" && g.mode !== "flotas" && patch.groups === undefined) g.groups = fleetGroupsOf(state, p.id).map((x) => x.id);
    g.mode = patch.mode;
  }
  if (patch.groups) {
    const mine = new Set(fleetGroupsOf(state, p.id).map((x) => x.id));
    g.groups = [...new Set(patch.groups)].filter((id) => mine.has(id));
    if (g.mode !== "ninguna") g.mode = "flotas";
  }
  if (patch.unassigned !== undefined) g.unassigned = patch.unassigned;
  if (patch.ships) g.ships = Object.fromEntries(Object.entries(patch.ships).filter(([id, n]) => n > 0 && guardEligible(id)).map(([id, n]) => [id, Math.floor(n)]));
  if (patch.ammoPct !== undefined) g.ammoPct = Math.max(0, Math.min(100, Math.round(patch.ammoPct)));
  if (patch.fuelPct !== undefined) g.fuelPct = Math.max(0, Math.min(100, Math.round(patch.fuelPct)));
  if (patch.doctrine) g.doctrine = patch.doctrine;
  if (patch.fireOrder) {
    if (patch.fireOrder === "equilibrado") delete g.fireOrder;
    else g.fireOrder = patch.fireOrder;
  }
  if (patch.squadrons !== undefined) {
    const sq = cleanSquadrons(patch.squadrons);
    if (sq) g.squadrons = sq;
    else delete g.squadrons;
  }
  if (patch.others) g.others = patch.others;
  if (patch.formation) g.formation = patch.formation;
  if (patch.orbitalPosture && patch.orbitalPosture in POSTURES) {
    // La postura se elige con Sensores 1 o un oficial en el planeta.
    if (patch.orbitalPosture !== "media" && !postureAvailable(state, p)) return false;
    g.orbitalPosture = patch.orbitalPosture;
  }
  return true;
}

/**
 * Naves que pueden salir a defender el planeta: las de combate y también las
 * de apoyo de la flota (reparación, escudos y logística, que reparan, proyectan
 * escudo y reparten munición). Los cargueros y las mineras se quedan atracados.
 */
export const guardEligible = (id: string) => isWarship(id) || !!SHIP_CLASSES[id]?.repair || isLogistics(id);

/** Flotas organizadas que defienden ahora el planeta (en casa) según la orden de defensa. */
export function guardGroups(state: GameState, p: Planet): FleetGroup[] {
  const g = guardOf(p);
  if (g.mode === "ninguna") return [];
  const all = fleetGroupsOf(state, p.id).filter((x) => !groupMission(state, x.id));
  if (g.mode !== "flotas") return all;
  const want = new Set(g.groups ?? []);
  return all.filter((x) => want.has(x.id));
}

/**
 * Reparte las naves atracadas: las que forman la flota defensora y el resto.
 * Con `state`, la flota defensora son las flotas organizadas elegidas (con sus
 * naves de apoyo) y, si se quiere, las naves sin flota.
 */
export function splitDocked(p: Planet, state?: GameState): {
  guard: Record<string, number>; guardDamaged: DamagedShip[]; rest: Record<string, number>; restDamaged: DamagedShip[];
} {
  const g = guardOf(p);
  // Cuántas de cada clase defienden (sanas y dañadas juntas).
  const want: Record<string, number> = {};
  const docked = dockedShips(p);
  if (g.mode !== "ninguna") {
    if (g.mode === "seleccion") {
      for (const [id, n] of Object.entries(g.ships)) if (guardEligible(id)) want[id] = n;
    } else if (state) {
      const alloc = fleetAllocation(state, p.id);
      for (const grp of guardGroups(state, p)) for (const [id, n] of Object.entries(alloc[grp.id] ?? {})) if (guardEligible(id)) add(want, id, n);
      if (g.unassigned !== false || g.mode !== "flotas") for (const [id, n] of Object.entries(unassignedShips(state, p.id))) if (guardEligible(id)) add(want, id, n);
    } else {
      for (const [id, n] of Object.entries(docked)) if (guardEligible(id)) want[id] = n;
    }
  }
  const guard: Record<string, number> = {};
  const rest: Record<string, number> = {};
  const guardDamaged: DamagedShip[] = [];
  const restDamaged: DamagedShip[] = [];
  const left: Record<string, number> = {};
  for (const [id, n] of Object.entries(want)) left[id] = Math.min(n, docked[id] ?? 0);
  // Primero las sanas; lo que falte, de las dañadas.
  for (const [id, n] of Object.entries(p.ships)) {
    if (n <= 0 || SHIP_CLASSES[id]?.immobile) continue;
    const k = Math.min(n, left[id] ?? 0);
    if (k > 0) {
      guard[id] = k;
      left[id]! -= k;
    }
    if (n - k > 0) rest[id] = n - k;
  }
  for (const d of p.damaged) {
    if ((left[d.id] ?? 0) > 0) {
      left[d.id]!--;
      guardDamaged.push(d);
    } else restDamaged.push(d);
  }
  return { guard, guardDamaged, rest, restDamaged };
}

const withDamaged = (ships: Record<string, number>, damaged: DamagedShip[]) => {
  const all = { ...ships };
  for (const d of damaged) add(all, d.id, 1);
  return all;
};

/**
 * Hélix que carga la flota defensora: el % elegido de los tanques, y como
 * mínimo el de un combate completo (en casa no hay viaje que ahorrar).
 */
export function guardFuelWant(state: GameState, ships: Record<string, number>, damaged: DamagedShip[], pct: number): number {
  const tank = fuelTank(ships, damaged);
  const all: Record<string, number> = { ...ships };
  for (const d of damaged) all[d.id] = (all[d.id] ?? 0) + 1;
  return Math.floor(Math.min(tank, Math.max((tank * pct) / 100, combatFuelReserve(all, state.research))));
}

/** Lo que la flota defensora llevaría ahora: naves, tanques, helio-3 que cargaría y munición. */
export function guardPreview(state: GameState, p: Planet) {
  const g = guardOf(p);
  const s = splitDocked(p, state);
  const all = withDamaged(s.guard, s.guardDamaged);
  const tank = fuelTank(s.guard, s.guardDamaged);
  const fuelWant = guardFuelWant(state, s.guard, s.guardDamaged, g.fuelPct);
  const cap = fleetSupplyCapacity(s.guard, s.guardDamaged);
  const capAll = dockedSupplyCapacityOf(p);
  const aboard = aboardOf(p);
  const share = emptySupplies();
  const target = emptySupplies();
  for (const l of SUPPLY_IDS) {
    share[l] = capAll[l] > 0 ? Math.floor((aboard[l] * cap[l]) / capAll[l]) : 0;
    target[l] = Math.floor((cap[l] * g.ammoPct) / 100);
  }
  const restAll = withDamaged(s.rest, s.restDamaged);
  const fleeCost = count(restAll) > 0 ? fuelCost(restAll, COMBAT.fleeKm * 1000, state.research) : 0;
  return {
    guard: g, ships: all, count: count(all), damagedCount: s.guardDamaged.length, tank, fuelWant, fuelHave: Math.floor(fuelStock(p)), cap, share, target,
    depot: { ...depotOf(p) }, rest: restAll, restCount: count(restAll), fleeCost, moon: refugeMoon(state, p),
  };
}

const dockedSupplyCapacityOf = (p: Planet) => {
  const ships: Record<string, number> = {};
  for (const [id, n] of Object.entries(p.ships)) if (!SHIP_CLASSES[id]?.immobile) ships[id] = n;
  return fleetSupplyCapacity(ships, p.damaged);
};

/** La luna del planeta con dique lunar, donde la flota puede refugiarse. */
export function refugeMoon(state: GameState, p: Planet): Planet | undefined {
  if (p.kind !== "planeta") return undefined;
  return state.planets.find(
    (x) => x.kind === "luna" && x.coords.galaxy === p.coords.galaxy && x.coords.system === p.coords.system && x.body.startsWith(`${p.body}l`) && canHostFleet(x),
  );
}

/** Defensas fijas repartidas en las capas de órbita y superficie, con su munición del depósito. */
export function defenseFleets(
  defenses: Record<string, number>, commander: { level: number; stars: number }, doctrine: Doctrine, pilots: number, ammo: string | undefined,
  supply: Supplies | undefined, special: number | undefined, efficiency?: number,
): FleetInput[] {
  const byLayer: Record<number, Record<string, number>> = {};
  for (const [id, n] of Object.entries(defenses)) if (n > 0) (byLayer[defenseLayer(id)] ??= {})[id] = n;
  const layers = [ORBITAL_LAYER, GROUND_LAYER].filter((l) => byLayer[l]);
  const total = layers.reduce((a, l) => a + count(byLayer[l]!), 0);
  return layers.map((l, i) => {
    const k = count(byLayer[l]!) / Math.max(1, total);
    const part = (x: number) => Math.floor(x * k);
    return {
      name: l === ORBITAL_LAYER ? "Defensas orbitales" : "Defensas de superficie", commander, doctrine, layer: l,
      groups: groups(byLayer[l]!, [], pilots, ammo), efficiency,
      supply: supply ? { proyectil: part(supply.proyectil), misil: part(supply.misil), celda: part(supply.celda) } : undefined,
      specialCharges: special === undefined ? undefined : i === layers.length - 1 ? special - (layers.length > 1 ? Math.floor(special * (1 - k)) : 0) : part(special),
    };
  });
}

/** Elige el objetivo de una incursión según la clase de la banda. */
function raidObjective(nest: PirateNest, r: number): AttackObjective {
  const w = NEST_TYPES[nest.type ?? "saqueadores"].objectives;
  const total = Object.values(w).reduce((a, x) => a + (x ?? 0), 0);
  let x = r * total;
  for (const [o, v] of Object.entries(w) as [AttackObjective, number][]) {
    x -= v;
    if (x <= 0) return o;
  }
  return "saqueo";
}

/** Edificios que puede alcanzar un bombardeo (los búnkeres están bajo tierra). */
const bombable = (p: Planet) => (Object.entries(p.buildings) as [BuildingId, number][]).filter(([id, lvl]) => lvl > 0 && !BUILDINGS[id]?.protects);

/** Bombardeo: daña de 2 a 4 edificios (sin destruirlos: se reparan). Devuelve el daño que les queda. */
function bombard(p: Planet, rng: ReturnType<typeof createRng>, hits: number): Partial<Record<BuildingId, number>> {
  const out: Partial<Record<BuildingId, number>> = {};
  const list = bombable(p);
  const dmg = (p.buildingDamage ??= {});
  for (let i = 0; i < hits && list.length > 0; i++) {
    const [id] = list.splice(rng.int(list.length), 1)[0]!;
    dmg[id] = Math.min(0.9, (dmg[id] ?? 0) + 0.2 + 0.3 * rng.next());
    out[id] = Math.round(dmg[id]! * 100) / 100;
  }
  return out;
}

/** Una incursión pirata llega al planeta: asedio por capas (flota, reserva, órbita, superficie) y, si cae todo, saqueo o bombardeo. */
function raidArrives(state: GameState, raidIdx: number) {
  const raid = state.raids[raidIdx]!;
  state.raids.splice(raidIdx, 1);
  const t = raid.arriveAt;
  const p = getPlanet(state, raid.planetId);
  const nest = raid.civId ? civRaidNest(state, raid) : state.nests.find((n) => n.id === raid.nestId)!;
  const nestAlive = nest.destroyedAt === null;
  const objective = raid.objective ?? "saqueo";
  const title = `${raid.civId ? "Ataque" : "Incursión"} de ${nest.name} · ${OBJECTIVES[objective].name.toLowerCase()}`;
  const attacker = nestFleet(nest, "asalto", raid.ships, false);
  const rng = createRng(battleSeed(state, raid.id * 17));
  const notes: string[] = [];
  // Fase 9: lo que ven en tu órbita lo recuerdan para rearmarse (IA adaptativa).
  rememberPlayer(state, raid, p.ships, t);

  const g = guardOf(p);
  const satellites = p.ships.satelite_solar ?? 0;
  const split = splitDocked(p, state);

  // Resto de la flota atracada según su orden.
  let order = g.others;
  const restAll = withDamaged(split.rest, split.restDamaged);
  let reserve: { ships: Record<string, number>; damaged: DamagedShip[] } = { ships: {}, damaged: [] };
  let away: { ships: Record<string, number>; damaged: DamagedShip[] } = { ships: {}, damaged: [] };
  let docked: { ships: Record<string, number>; damaged: DamagedShip[] } = { ships: { ...split.rest }, damaged: [...split.restDamaged] };
  if (count(restAll) > 0) {
    if (order === "huir") {
      const cost = fuelCost(restAll, COMBAT.fleeKm * 1000, state.research);
      if (fuelStock(p) >= cost) {
        addStock(p, FUEL, -cost);
        away = docked;
        docked = { ships: {}, damaged: [] };
        notes.push(`El resto de la flota salió del sistema al sonar la alarma (${num0(cost)} de hélix) y volvió al acabar.`);
      } else {
        order = "atracada";
        notes.push(`No había ${num0(cost)} de hélix para que huyera el resto de la flota: se quedó atracada.`);
      }
    } else if (order === "luna") {
      const moon = refugeMoon(state, p);
      if (moon) {
        for (const [id, n] of Object.entries(docked.ships)) add(moon.ships, id, n);
        moon.damaged.push(...docked.damaged);
        notes.push(`El resto de la flota se refugió en ${moon.name}.`);
        docked = { ships: {}, damaged: [] };
      } else {
        order = "atracada";
        notes.push("No hay luna con dique lunar para refugiarse: el resto de la flota se quedó atracada.");
      }
    } else if (order === "reserva") {
      for (const [id, n] of Object.entries(docked.ships)) if (isWarship(id)) {
        reserve.ships[id] = n;
        delete docked.ships[id];
      }
      reserve.damaged = docked.damaged.filter((d) => isWarship(d.id));
      docked.damaged = docked.damaged.filter((d) => !isWarship(d.id));
    }
  }

  // Munición: la flota defensora completa la suya desde el depósito hasta el % elegido.
  const aboard = aboardOf(p);
  const depot = depotOf(p);
  const capAll = dockedSupplyCapacityOf(p);
  const capGuard = fleetSupplyCapacity(split.guard, split.guardDamaged);
  const capRes = fleetSupplyCapacity(reserve.ships, reserve.damaged);
  const guardSupply = emptySupplies();
  const resSupply = emptySupplies();
  let topUp = 0;
  for (const l of SUPPLY_IDS) {
    const share = capAll[l] > 0 ? Math.floor((aboard[l] * capGuard[l]) / capAll[l]) : 0;
    resSupply[l] = capAll[l] > 0 ? Math.floor((aboard[l] * capRes[l]) / capAll[l]) : 0;
    const want = Math.floor((capGuard[l] * g.ammoPct) / 100);
    // La reserva defensiva de la Bóveda se queda para las defensas.
    const take = Math.max(0, Math.min(want - share, depotFree(p, l)));
    depot[l] -= take;
    aboard[l] += take;
    topUp += take;
    guardSupply[l] = share + take;
  }
  // Helio-3: se carga del planeta al % elegido; lo que sobra vuelve.
  const loadFuel = (ships: Record<string, number>, damaged: DamagedShip[]) => {
    const want = guardFuelWant(state, ships, damaged, g.fuelPct);
    const f = Math.max(0, Math.min(want, Math.floor(fuelStock(p))));
    addStock(p, FUEL, -f);
    return f;
  };
  const guardFuel = count(split.guard) + split.guardDamaged.length > 0 ? loadFuel(split.guard, split.guardDamaged) : 0;
  const resFuel = count(reserve.ships) + reserve.damaged.length > 0 ? loadFuel(reserve.ships, reserve.damaged) : 0;

  const officer = garrisonOfficer(state, p.id);
  const nc = officerNc(officer);
  const cmd = { level: Math.floor(nc), stars: Math.round((nc % 1) * 6) };
  // Fase 2: terreno del asedio según el planeta y la postura orbital.
  const ground = siegeTerrainFor(state, p);
  const fleeCost = POSTURES[ground.posture].fleeCost;
  const ammoType = p.defenseAmmo && p.defenseAmmo !== "estandar" && (p.ammo?.[p.defenseAmmo] ?? 0) > 0 ? p.defenseAmmo : undefined;
  const specialHave = ammoType ? Math.floor(p.ammo[ammoType] ?? 0) : 0;
  const hasDefenses = count(p.defenses) > 0;
  const gGroups = groups(split.guard, split.guardDamaged, crewFn(p), ammoType);
  const rGroups = groups(reserve.ships, reserve.damaged, crewFn(p), ammoType);
  const guardSpecial = hasDefenses ? Math.floor(specialHave / 2) : specialHave;
  const fleets: FleetInput[] = [];
  const roles: ("guard" | "reserve" | "def")[] = [];
  if (gGroups.length > 0) {
    fleets.push({
      name: officer ? `Flota defensora de ${officer.name}` : `Flota defensora de ${p.name}`, commander: cmd, doctrine: g.doctrine, groups: gGroups,
      supply: guardSupply, specialCharges: guardSpecial, fuel: guardFuel, layer: 0, fleeCost, ...(g.fireOrder ? { fireOrder: g.fireOrder } : {}),
      ...(g.squadrons ? { squadrons: g.squadrons } : {}),
      rows: rowsFor(formationById(state, g.formation ?? "pantalla"), [...Object.keys(split.guard), ...split.guardDamaged.map((d) => d.id)], SHIP_CLASSES),
    });
    roles.push("guard");
  }
  if (rGroups.length > 0) {
    fleets.push({ name: "Reserva", commander: cmd, doctrine: g.doctrine, groups: rGroups, supply: resSupply, specialCharges: 0, fuel: resFuel, layer: 1, fleeCost, ...(g.squadrons ? { squadrons: g.squadrons } : {}) });
    roles.push("reserve");
  }
  const defFleets = hasDefenses
    ? defenseFleets(p.defenses, cmd, "defensa", 0, ammoType, { ...depot }, specialHave - (gGroups.length > 0 ? guardSpecial : 0), Math.max(0.25, energyBalance(p, state.research).ratio))
    : [];
  for (const f of defFleets) {
    fleets.push(f);
    roles.push("def");
  }

  let won = false;
  let breached = true;
  let stolenGoods: Goods | undefined;
  let battle: BattleResult | undefined;
  let defenseAmmo: BattleReport["ammoUsed"];
  const wrecked: Record<string, number> = {};
  let guardInfo: SiegeReport["guard"];
  let pirateSurvivors = raid.ships;
  const shipsBack: { ships: Record<string, number>; damaged: DamagedShip[] } = { ships: {}, damaged: [] };
  if (fleets.length > 0) {
    const defender: SideInput = { name: p.name, fleets, bonus: playerBonus(state.research), ambushReady: canAmbush(state, p.coords) };
    battle = resolveBattle({
      attacker, defender, terrainId: ground.terrainId, seed: battleSeed(state, raid.id * 11),
      siege: true, approach: SIEGE.approach, maxRounds: SIEGE.maxRounds, layerNames: SIEGE_LAYERS,
    });
    const used = battle.defensor.fleetUsed ?? [];
    const lines = emptySupplies();
    let specialUsed = 0;
    roles.forEach((role, i) => {
      const u = used[i];
      if (!u) return;
      if (role === "def") spendDepot(p, u.supply);
      else spendAboard(p, u.supply);
      specialUsed += u.special;
      for (const l of SUPPLY_IDS) lines[l] += u.supply[l];
    });
    if (ammoType && specialUsed > 0) add(p.ammo, ammoType, -Math.min(specialUsed, specialHave));
    defenseAmmo = {
      shots: battle.defensor.kineticShots ?? 0, basic: SUPPLY_IDS.reduce((a, l) => a + lines[l], 0), special: specialUsed,
      type: specialUsed > 0 ? ammoType : undefined, lines, left: { ...aboardOf(p) }, planetId: p.id,
    };
    // Helio-3 que sobró en los tanques: vuelve al planeta.
    const fuelUsed = battle.defensor.fleetFuel ?? [];
    const gi = roles.indexOf("guard");
    const ri = roles.indexOf("reserve");
    const guardUsed = gi >= 0 ? fuelUsed[gi] ?? 0 : 0;
    const resUsed = ri >= 0 ? fuelUsed[ri] ?? 0 : 0;
    addStock(p, FUEL, Math.max(0, guardFuel - guardUsed) + Math.max(0, resFuel - resUsed));
    if (gi >= 0)
      guardInfo = {
        ships: count(withDamaged(split.guard, split.guardDamaged)), fuelLoaded: guardFuel, fuelUsed: guardUsed, ammoTopUp: topUp,
        fled: battle.defensor.fled?.includes(gi) ?? false, stranded: battle.defensor.stranded?.includes(gi) ?? false,
      };
    // Supervivientes móviles (también las que huyeron) vuelven a atracar.
    const mine = survivors(battle.defensor);
    for (const [id, n] of Object.entries(mine.ships)) if (!SHIP_CLASSES[id]!.immobile) add(shipsBack.ships, id, n);
    for (const d of mine.damaged) if (!SHIP_CLASSES[d.id]!.immobile) shipsBack.damaged.push(d);
    // Defensas: las derribadas no se pierden del todo, quedan para reparar.
    const after: Record<string, number> = {};
    for (const id of Object.keys(p.defenses)) {
      const c = battle.defensor.byClass[id];
      if (!c) {
        after[id] = p.defenses[id]!;
        continue;
      }
      if (c.survived + c.disabled > 0) after[id] = c.survived + c.disabled;
      const down = c.destroyed + c.lostInRetreat;
      if (down > 0) wrecked[id] = down;
    }
    p.defenses = after;
    p.debris.ferrita += battle.debris.ferrita;
    p.debris.silicio += battle.debris.silicio;
    addDebrisGoods(p, battle.debrisGoods);
    won = battle.winner === "defensor";
    breached = battle.winner === "atacante";
    awardXp(state, p, battle.defensor, battle.atacante, won ? "victoria" : battle.winner === "empate" ? "empate" : "derrota", t, officer?.id);
    pirateSurvivors = survivors(battle.atacante).ships;
    for (const d of battle.atacante.damaged) add(pirateSurvivors, d.classId, 1);
  }

  // Fase final: el enemigo domina la órbita. Lo atracado queda a su merced.
  let loot: Resources | undefined;
  let destroyed: Resources | undefined;
  let bunkered: Resources | undefined;
  let vaulted: Goods | undefined;
  let buildingsHit: Partial<Record<BuildingId, number>> | undefined;
  const dockedLost: Record<string, number> = {};
  if (breached) {
    const k = DOCKED_LOSS.min + (DOCKED_LOSS.max - DOCKED_LOSS.min) * rng.next();
    const hit = (id: string) => {
      add(dockedLost, id, 1);
      const c = SHIP_CLASSES[id]!.cost;
      p.debris.ferrita += c.ferrita * COMBAT.debrisFraction;
      p.debris.silicio += c.silicio * COMBAT.debrisFraction;
    };
    for (const [id, n] of Object.entries(docked.ships)) {
      let lostN = 0;
      for (let i = 0; i < n; i++) if (rng.chance(k)) lostN++;
      if (lostN > 0) {
        for (let i = 0; i < lostN; i++) hit(id);
        add(docked.ships, id, -lostN);
      }
    }
    docked.damaged = docked.damaged.filter((d) => {
      if (rng.chance(k)) {
        hit(d.id);
        return false;
      }
      return true;
    });
    if (count(dockedLost) > 0) notes.push(`Las naves atracadas quedaron indefensas en los astilleros: se perdieron ${num0(count(dockedLost))}.`);

    bunkered = bunkerCapacity(p);
    const exposed = ZERO();
    for (const r of RESOURCES) exposed[r] = Math.max(0, Math.floor(p.resources[r] - bunkered[r]));
    if (objective === "saqueo") {
      loot = takeLoot(exposed, PIRATES.raidLootFraction, raiderCargo(pirateSurvivors));
    } else if (objective === "bombardeo") {
      buildingsHit = bombard(p, rng, 2 + rng.int(3));
      destroyed = ZERO();
      for (const r of RESOURCES) destroyed[r] = Math.floor(exposed[r] * 0.15);
      for (const r of RESOURCES) p.resources[r] -= destroyed[r];
      loot = takeLoot(exposed, PIRATES.raidLootFraction / 3, raiderCargo(pirateSurvivors));
    } else if (objective === "destruir_defensas") {
      // Rematan las defensas inutilizadas y dañan el Centro de defensa.
      for (const [id, n] of Object.entries(p.defenses)) {
        add(wrecked, id, n);
      }
      p.defenses = {};
      if ((p.buildings.centro_defensa ?? 0) > 0) {
        const dmg = (p.buildingDamage ??= {});
        dmg.centro_defensa = Math.min(0.9, (dmg.centro_defensa ?? 0) + 0.4);
        buildingsHit = { centro_defensa: Math.round(dmg.centro_defensa * 100) / 100 };
      }
    }
    if (loot) {
      for (const r of RESOURCES) p.resources[r] -= loot[r];
      if (nestAlive) for (const r of RESOURCES) nest.loot[r] += loot[r];
    }
    // También se llevan hélix, baterías y bienes que encuentran (con la bodega que les queda).
    if (objective === "saqueo" || objective === "bombardeo") {
      const share = objective === "saqueo" ? PIRATES.raidLootFraction * 0.6 : PIRATES.raidLootFraction / 5;
      let room = Math.max(0, raiderCargo(pirateSurvivors) - (loot ? loot.ferrita + loot.silicio + loot.helio3 : 0));
      const took: Goods = {};
      const safe = vaultProtected(p);
      if (Object.keys(safe).length > 0) vaulted = safe;
      for (const gId of RAID_GOODS) {
        const n = Math.min(Math.floor(exposedGood(p, gId, safe) * share), Math.floor(room / ITEM_VOLUME[gId]));
        if (n <= 0) continue;
        addStock(p, gId, -n);
        took[gId] = n;
        room -= n * ITEM_VOLUME[gId];
      }
      if (Object.keys(took).length > 0) stolenGoods = took;
    }
  }
  for (const [id, n] of Object.entries(wrecked)) add((p.wrecked ??= {}), id, n);

  // Todo lo que sigue vivo vuelve a atracar.
  const ships: Record<string, number> = {};
  if (satellites > 0) ships.satelite_solar = satellites;
  for (const src of [docked, away, shipsBack]) for (const [id, n] of Object.entries(src.ships)) add(ships, id, n);
  // Lo que no entró en combate (sin flota que formar) también vuelve.
  if (!battle) for (const [id, n] of Object.entries(split.guard)) add(ships, id, n);
  p.ships = ships;
  p.damaged = [...docked.damaged, ...away.damaged, ...shipsBack.damaged, ...(battle ? [] : split.guardDamaged)];
  if (!battle) for (const [id, n] of Object.entries(reserve.ships)) add(p.ships, id, n);
  if (!battle) p.damaged.push(...reserve.damaged);

  // Fase 9: si vencen, pueden quedarse bloqueando la órbita; si no, vuelven a su nido.
  const outpostFalls = p.kind === "puesto" && breached && objective === "bombardeo" && t - (p.foundedAt ?? 0) >= OUTPOSTS.graceMs;
  const blockade = breached && !outpostFalls ? startBlockade(state, raid, nest, p, pirateSurvivors, t) : null;
  if (blockade) {
    const left = Math.max(1, Math.round((blockade.until - t) / HOUR * state.speed));
    notes.push(`${nest.name} se queda en tu órbita: bloqueo de ${p.name} durante unas ${left} h de partida. Las rutas y los vuelos civiles de ${p.name} se paran hasta que lo rompas.`);
  } else if (nestAlive) for (const [id, n] of Object.entries(pirateSurvivors)) add(nest.ships, id, n);

  const outcome: BattleReport["outcome"] = won ? "victoria" : breached ? "derrota" : "empate";
  // Los satélites solares viven en órbita baja: si la flota pelea en órbita alta o
  // media, solo caen si el enemigo la vence y llega a la órbita y las defensas.
  const satellitesExposed = ground.posture === "baja" || breached || reachedOrbit(battle);
  const satellitesLost = !satellitesExposed ? 0
    : Math.min(satellites, Math.round(satelliteLosses(createRng(battleSeed(state, raid.id * 23)), satellites, outcome) * POSTURES[ground.posture].satelliteLoss));
  if (satellites > 0) {
    p.ships.satelite_solar = satellites - satellitesLost;
    if (p.ships.satelite_solar <= 0) delete p.ships.satelite_solar;
    const c = SHIP_CLASSES.satelite_solar!.cost;
    p.debris.ferrita += c.ferrita * COMBAT.debrisFraction * satellitesLost;
    p.debris.silicio += c.silicio * COMBAT.debrisFraction * satellitesLost;
  }
  // Si ganas, lo que queda entre los restos de los piratas cae en tu órbita: se recupera todo.
  let recovered: Goods | undefined;
  if (won && battle) {
    const found = salvageFrom(battle.atacante, battleSeed(state, raid.id * 29 + 5));
    for (const [gId, n] of Object.entries(found) as [GoodId, number][]) if (n > 0) addStock(p, gId, n);
    recovered = nonEmpty(found);
  }
  const stolen = loot || stolenGoods ? nonEmpty<Partial<Record<ItemId, number>>>({ ...(loot ?? {}), ...(stolenGoods ?? {}) }) : undefined;
  // Un puesto avanzado bombardeado sin defensas que lo paren se pierde (salvo recién fundado).
  const outpostLost = p.kind === "puesto" && breached && objective === "bombardeo" && t - (p.foundedAt ?? 0) >= OUTPOSTS.graceMs;
  if (outpostLost) notes.push(`El puesto avanzado ${p.name} quedó arrasado: se pierde con todo lo que guardaba.`);
  else if (p.kind === "puesto" && breached && objective === "bombardeo") notes.push("El puesto es recién fundado: aguanta el bombardeo, pero el próximo podría arrasarlo.");
  addReport(state, {
    at: t, kind: "defensa", title, playerSide: "defensor", planetId: p.id, battle, outcome, loot, ammoUsed: defenseAmmo, stolen, salvage: recovered, salvageFound: recovered,
    satellitesLost: satellitesLost > 0 ? satellitesLost : undefined,
    siege: {
      objective, layers: SIEGE_LAYERS, breached, guard: guardInfo,
      docked: count(restAll) > 0 ? { order, ships: count(restAll), lost: dockedLost } : undefined,
      bunkered: breached ? bunkered : undefined, vaulted: breached ? vaulted : undefined, buildingsHit, wrecked: Object.keys(wrecked).length > 0 ? wrecked : undefined, destroyed,
      notes: notes.length > 0 ? notes : undefined, posture: ground.posture, naturalTerrain: ground.natural,
    },
    formations: { atacante: pirateFormationName(nest), defensor: gGroups.length > 0 ? formationById(state, g.formation ?? "pantalla")?.name : undefined },
    nestId: raid.civId ? undefined : nest.id,
  });
  if (raid.civId) civRaidResolved(state, raid, outcome, blockade ? {} : pirateSurvivors);
  onRaidResolved(state, raid, outcome, loot);
  if (outpostLost) loseOutpost(state, p, t);
}

const num0 = (n: number) => Math.round(n).toLocaleString("es-ES");

// ───────────────────────────── Fase 9: IA adaptativa y bloqueos ─────────────────────────────

/** Todas las naves de un grupo de misiones (lo que ve el enemigo). */
function teamShips(team: Mission[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const x of team) {
    for (const [id, n] of Object.entries(x.ships)) add(out, id, n);
    for (const d of x.damaged) add(out, d.id, 1);
  }
  return out;
}

/** El nido o la civilización de una incursión recuerda las naves que te vio. */
function rememberPlayer(state: GameState, raid: Pick<Raid, "nestId" | "civId">, ships: Record<string, number>, t: number) {
  if (raid.civId) {
    const c = civById(state, raid.civId);
    if (c) c.adapt = observe(c.adapt, ships, t);
    return;
  }
  const nest = state.nests.find((n) => n.id === raid.nestId);
  if (nest) nest.adapt = observe(nest.adapt, ships, t);
}

const rememberBlockader = (state: GameState, b: Blockade, ships: Record<string, number>, t: number) =>
  rememberPlayer(state, { nestId: b.nestId ?? "", civId: b.civId }, ships, t);

/** Tras vencer en tu órbita, la incursión puede quedarse a bloquearla. */
function startBlockade(state: GameState, raid: Raid, nest: PirateNest, p: Planet, ships: Record<string, number>, t: number): Blockade | null {
  const list = (state.blockades ??= []);
  if (list.some((b) => b.planetId === p.id)) return null;
  if (blockadeShips({ ships }) < BLOCKADE.minShips) return null;
  const rng = createRng(battleSeed(state, raid.id * 37 + 3));
  const chance = raid.civId ? BLOCKADE.civChance : BLOCKADE.chance[nest.type ?? "saqueadores"];
  if (!rng.chance(chance)) return null;
  const b: Blockade = {
    id: state.nextId++, owner: p.owner, by: raid.civId ? `civ:${raid.civId}` : `nest:${nest.id}`, name: nest.name,
    ...(raid.civId ? { civId: raid.civId, ...(raid.worldId ? { worldId: raid.worldId } : {}) } : { nestId: nest.id }),
    planetId: p.id, ships: { ...ships }, pilots: tierOf(nest).pilots, since: t, until: t + blockadeMs(state, rng.next()), stopped: 0, fights: 0,
  };
  list.push(b);
  pushLog(state, { at: t, type: "bloqueo", planetId: p.id, name: b.name, phase: "empieza" });
  return b;
}

/** Las rutas paradas por el bloqueo lo vuelven a intentar ya. */
function wakeRoutes(state: GameState, planetId: string, t: number) {
  for (const r of state.routes)
    if (r.active && r.missionId == null && r.pause?.reason === "bloqueo" && (r.from === planetId || r.to === planetId)) r.nextTryAt = t;
}

/** El bloqueo termina: las naves que le quedan vuelven a su nido o a su mundo. */
export function liftBlockade(state: GameState, b: Blockade, t: number, phase: "roto" | "levantado") {
  const i = state.blockades.indexOf(b);
  if (i < 0) return;
  state.blockades.splice(i, 1);
  if (b.civId) {
    const w = b.worldId ? worldById(state, b.worldId) : undefined;
    if (w) for (const [id, n] of Object.entries(b.ships)) w.ships[id] = (w.ships[id] ?? 0) + n;
  } else {
    const nest = state.nests.find((n) => n.id === b.nestId);
    if (nest && nest.destroyedAt === null) for (const [id, n] of Object.entries(b.ships)) add(nest.ships, id, n);
  }
  pushLog(state, { at: t, type: "bloqueo", planetId: b.planetId, name: b.name, phase });
  wakeRoutes(state, b.planetId, t);
}

/** Después de una batalla contra el bloqueo: le quedan sus supervivientes; si pierde, se va. Devuelve si quedó roto. */
function blockadeAfterBattle(state: GameState, b: Blockade, battle: BattleResult, outcome: BattleReport["outcome"], t: number): boolean {
  b.fights = (b.fights ?? 0) + 1;
  const left = survivors(battle.atacante).ships;
  for (const d of battle.atacante.damaged) add(left, d.classId, 1);
  b.ships = left;
  if (outcome === "victoria" || blockadeShips(b) === 0) {
    liftBlockade(state, b, t, "roto");
    return true;
  }
  return false;
}

/**
 * Romper el bloqueo con lo que hay en ese mundo: sus naves de guerra atracadas
 * (sanas) y sus defensas orbitales. Si ganas, el bloqueo se va.
 */
export function breakBlockade(state: GameState, planetId: string, nowMs: number): FleetCheck<BattleReport> {
  advance(state, nowMs);
  const p = state.planets.find((x) => x.id === planetId);
  if (!p) return { ok: false, reason: "Ese mundo ya no es tuyo" };
  const b = blockadeOf(state, planetId);
  if (!b) return { ok: false, reason: `${p.name} no está bloqueado` };
  const t = state.now;
  const war: Record<string, number> = {};
  for (const [id, n] of Object.entries(p.ships)) if (n > 0 && isWarship(id)) war[id] = n;
  const orbital: Record<string, number> = {};
  for (const [id, n] of Object.entries(p.defenses)) if (n > 0 && defenseLayer(id) === ORBITAL_LAYER) orbital[id] = n;
  if (count(war) === 0 && count(orbital) === 0)
    return { ok: false, reason: `En ${p.name} no hay naves de guerra atracadas ni defensas orbitales: manda naves de guerra en despliegue desde otro mundo` };

  const g = guardOf(p);
  const officer = garrisonOfficer(state, p.id);
  const nc = officerNc(officer);
  const cmd = { level: Math.floor(nc), stars: Math.round((nc % 1) * 6) };
  const fleets: FleetInput[] = [];
  const aboard = aboardOf(p);
  const capAll = dockedSupplyCapacityOf(p);
  const capWar = fleetSupplyCapacity(war);
  const supply = emptySupplies();
  for (const l of SUPPLY_IDS) supply[l] = capAll[l] > 0 ? Math.floor((aboard[l] * capWar[l]) / capAll[l]) : 0;
  if (count(war) > 0)
    fleets.push({
      name: officer ? `Flota de ${officer.name}` : `Flota de ${p.name}`, commander: cmd, doctrine: "asalto", groups: groups(war, [], crewFn(p)), supply, layer: 0,
      ...(g.fireOrder ? { fireOrder: g.fireOrder } : {}), ...(g.squadrons ? { squadrons: g.squadrons } : {}),
      rows: rowsFor(formationById(state, g.formation ?? "pantalla"), Object.keys(war), SHIP_CLASSES),
    });
  const depot = depotOf(p);
  const defFleets = count(orbital) > 0 ? defenseFleets(orbital, cmd, "defensa", 0, undefined, { ...depot }, undefined, Math.max(0.25, energyBalance(p, state.research).ratio)) : [];
  fleets.push(...defFleets);

  rememberBlockader(state, b, war, t);
  const attacker: SideInput = {
    name: b.name,
    fleets: [{ name: `Bloqueo de ${b.name}`, commander: { level: b.pilots, stars: 0 }, doctrine: "defensa", groups: groups(b.ships, [], b.pilots), layer: 0 }],
  };
  const battle = resolveBattle({
    attacker, defender: { name: p.name, fleets, bonus: playerBonus(state.research) },
    terrainId: siegeTerrainFor(state, p).terrainId, seed: battleSeed(state, b.id * 43 + (b.fights ?? 0) * 7 + 1), approach: SPACE_APPROACH,
  });
  // Munición: la flota gasta la de a bordo y las defensas la del depósito.
  const used = battle.defensor.fleetUsed ?? [];
  if (count(war) > 0 && used[0]) spendAboard(p, used[0].supply);
  for (let i = count(war) > 0 ? 1 : 0; i < used.length; i++) if (used[i]) spendDepot(p, used[i]!.supply);
  // Naves y defensas que quedan.
  const mine = survivors(battle.defensor);
  for (const id of Object.keys(war)) delete p.ships[id];
  for (const [id, n] of Object.entries(mine.ships)) if (!SHIP_CLASSES[id]!.immobile) add(p.ships, id, n);
  for (const d of mine.damaged) if (!SHIP_CLASSES[d.id]!.immobile) p.damaged.push(d);
  const wrecked: Record<string, number> = {};
  for (const id of Object.keys(orbital)) {
    const c = battle.defensor.byClass[id];
    if (!c) continue;
    const down = c.destroyed + c.lostInRetreat;
    if (down > 0) {
      p.defenses[id] = Math.max(0, (p.defenses[id] ?? 0) - down);
      if (p.defenses[id] === 0) delete p.defenses[id];
      wrecked[id] = down;
    }
  }
  for (const [id, n] of Object.entries(wrecked)) add((p.wrecked ??= {}), id, n);
  p.debris.ferrita += battle.debris.ferrita;
  p.debris.silicio += battle.debris.silicio;
  addDebrisGoods(p, battle.debrisGoods);
  const outcome: BattleReport["outcome"] = battle.winner === "defensor" ? "victoria" : battle.winner === "atacante" ? "derrota" : "empate";
  awardXp(state, p, battle.defensor, battle.atacante, outcome, t, officer?.id);
  const name = b.name;
  const broken = blockadeAfterBattle(state, b, battle, outcome, t);
  let recovered: Goods | undefined;
  if (broken && outcome === "victoria") {
    const found = salvageFrom(battle.atacante, battleSeed(state, b.id * 47 + 9));
    for (const [gId, n] of Object.entries(found) as [GoodId, number][]) if (n > 0) addStock(p, gId, n);
    recovered = nonEmpty(found);
  }
  const report = addReport(state, {
    at: t, kind: "defensa", title: broken ? `Bloqueo de ${p.name} roto` : `El bloqueo de ${p.name} resiste`, playerSide: "defensor", planetId: p.id,
    battle, outcome, salvage: recovered, salvageFound: recovered,
    note: broken
      ? `Venciste a la flota de ${name}: ${p.name} vuelve a tener la órbita libre y sus rutas se reanudan.`
      : `La flota de ${name} sigue en la órbita de ${p.name}. Prueba con más naves de guerra (despliégalas desde otro mundo) o espera a que se vaya.`,
  });
  return { ok: true, value: report };
}


// ───────────────────────────── Reparar defensas derribadas ─────────────────────────────

/** Coste de levantar todas las defensas derribadas de un tipo (una parte de lo que cuesta construirlas). */
export function wreckQuote(p: Planet, unitId: string): { count: number; cost: Resources } {
  const n = p.wrecked?.[unitId] ?? 0;
  const c = repairCost(unitId, 0);
  return { count: n, cost: { ferrita: c.ferrita * n, silicio: c.silicio * n, helio3: c.helio3 * n } };
}

/** Manda al Centro de defensa las defensas derribadas de un tipo: se reparan una a una, pagando al empezar cada una. */
export function enqueueDefenseRepair(state: GameState, planetId: string, unitId: string, nowMs: number, opts: QueueOptions = {}): FleetCheck<Resources> {
  advance(state, nowMs);
  const p = getPlanet(state, planetId);
  const n = p.wrecked?.[unitId] ?? 0;
  if (n <= 0) return { ok: false, reason: "No hay defensas derribadas de ese tipo" };
  if ((p.buildings.centro_defensa ?? 0) < 1) return { ok: false, reason: "Requiere Centro de defensa" };
  if (p.production.centro_defensa.length >= MAX_PRODUCTION_QUEUE) return { ok: false, reason: "La cola del Centro de defensa está llena" };
  const q = wreckQuote(p, unitId);
  const m = opts.wait ? null : missing(p, q.cost);
  if (m) return { ok: false, reason: m };
  delete p.wrecked![unitId];
  p.production.centro_defensa.push({
    kind: "reparacion", unitId, count: n, done: 0, funded: 0, hulls: Array.from({ length: n }, () => 0), paid: ZERO(),
    unitMs: null, startedAt: null, nextAt: null, prio: nextPrio(state),
  });
  allocate(state, p, state.now);
  return { ok: true, value: q.cost };
}

/** ¿Llegó el atacante a la órbita del planeta (minas, escudos, defensas) durante el asedio? */
export function reachedOrbit(battle: BattleResult | undefined): boolean {
  if (!battle) return false;
  const orbit = [SIEGE_LAYERS[ORBITAL_LAYER]!, SIEGE_LAYERS[GROUND_LAYER]!];
  return battle.rounds.some((r) => !!r.phase && orbit.some((name) => r.phase!.endsWith(name)));
}

/**
 * Satélites solares que caen en un ataque al planeta cuando quedan expuestos
 * (órbita baja, o el enemigo llega a la órbita): siempre alguno, aunque ganes.
 */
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
      // El dique lleva varias tandas a la vez; las demás instalaciones, solo la primera orden.
      for (const q of f === "dique_reparacion" ? p.production?.[f] ?? [] : p.production?.[f]?.slice(0, 1) ?? [])
        if (q.nextAt != null && q.nextAt < next) next = q.nextAt;
    }
  }
  for (const m of state.missions ?? []) {
    const at = missionTime(m);
    if (at < next) next = at;
  }
  for (const r of state.raids ?? []) if (r.arriveAt < next) next = r.arriveAt;
  const bl = blockadesNextEvent(state);
  if (bl < next) next = bl;
  const tf = taskForceNext(state);
  if (tf < next) next = tf;
  const s = sensorsNextEvent(state);
  if (s < next) next = s;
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

  if (launchTaskForceFleets(state, t)) changed = true;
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

  if (processSensorsAt(state, t)) changed = true;
  for (let i = state.raids.length - 1; i >= 0; i--) {
    if (state.raids[i]!.arriveAt <= t) {
      raidArrives(state, i);
      changed = true;
    }
  }
  // Fase 9: bloqueos que se levantan solos (o cuyo mundo ya no es tuyo).
  for (const b of [...(state.blockades ?? [])]) {
    if (!state.planets.some((x) => x.id === b.planetId)) {
      state.blockades.splice(state.blockades.indexOf(b), 1);
      changed = true;
    } else if (b.until <= t) {
      liftBlockade(state, b, b.until, "levantado");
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
/** Incursiones que ya ves venir contra ese asentamiento (las no detectadas no salen). */
export function incomingRaids(state: GameState, planetId: string) {
  return visibleRaids(state).filter((r) => r.planetId === planetId).sort((a, b) => a.arriveAt - b.arriveAt);
}

export { MISSION_NAMES };
