/**
 * Universo vivo. Cada pocas horas de partida nace un suceso cerca de tus
 * planetas: convoyes mercantes y piratas de paso, patrullas, mineros, colonos,
 * batallas entre NPC, guerras entre bandas, restos a la deriva, bloqueos,
 * bandas que se instalan, jefes de élite y grandes incursiones. Todo pasa con
 * el reloj (también sin conexión) y con la semilla de la partida, así que es
 * determinista. Tus flotas pueden unirse a un suceso (escoltar, asaltar,
 * ayudar a un bando, rescatar) con una misión cuyo destino es el suceso.
 *
 * Los mundos NPC son planetas de grupos independientes: crecen, fundan
 * colonias y sufren a los piratas, pero todavía no son facciones.
 */
import { RESOURCES, type Resources } from "../data/buildings";
import { SHIP_CLASSES } from "../data/ships";
import { GOODS, REF_PRICE, type GoodId, type Goods } from "../data/goods";
import { NEST_TYPE_IDS, PIRATES, PIRATE_NAMES, PIRATE_TIERS, type AttackObjective } from "../data/pirates";
import { NEUTRAL, constellationName, constellationOf, findBody, inNeutralZone, type Security } from "../data/universe";
import { WORLD, WORLD_EVENTS, type EventJoin, type NpcSide, type NpcWorld, type WCoords, type WorldEvent, type WorldEventKind, type WorldState } from "../data/world";
import { createWorld, makeNpcWorld, npcBody, npcGarrison } from "../data/worldgen";
import { SIEGE, resolveBattle } from "../combat/battle";
import type { BattleResult, FleetInput, SideResult } from "../combat/types";
import type { Doctrine } from "../data/terrain";
import { createRng } from "../rng";
import { officerNc, releaseOfficer } from "./army";
import { isExplored, systemAt } from "./colonies";
import { advance } from "./economy";
import {
  SIEGE_LAYERS, SPACE_APPROACH, addReport, awardXp, battleSeed, burnAmmo, burnFuel, cargoCapacity, count, defenseFleets, distance, fleetSpeed,
  addDebrisGoods, goHome, groups, isWarship, legOf, mergeGoods, miningRaiders, missionFleet, playerBonus, raiderCargo, salvageFrom, salvageInto, securityAt, stowGoods, travelTimeMs,
  closeTeam, jointPartners, missionFleetName,
} from "./fleet";
import { stations, stationById } from "./market";
import { civOfWorld, diplomacyNextEvent, onCivArrived, onCivBattle, processDiplomacyAt } from "./diplomacy";
import { adaptFleet, adaptStale } from "./adapt";
import { DIPLO } from "../data/diplomacy";
import { addStock } from "./industry";
import { stampDetection } from "./sensors";
import { underPhalanx } from "./moons";
import { NPC_POWER, fitFleet, fleetRatio, forceValue, playerForce, powerRatio, rewardForRatio, worldPower } from "./power";
import { siegeTerrainAt, spaceTerrain } from "./terrain";
import { underRadar } from "./outposts";
import {
  getPlanet, homePlanet, makeNest, nestBase, pushLog,
  type BattleReport, type Coords, type DamagedShip, type GameState, type Mission, type MissionKind, type MissionTarget, type PirateNest, type Planet, type Raid,
} from "./state";

const H = 3_600_000;
const gh = (state: GameState, h: number) => (h * H) / state.speed;
const ZERO = (): Resources => ({ ferrita: 0, silicio: 0, helio3: 0 });
const mixSeed = (...xs: number[]) => {
  let h = 0x811c9dc5;
  for (const x of xs) {
    h ^= x >>> 0;
    h = Math.imul(h, 0x01000193) >>> 0;
    h ^= h >>> 15;
  }
  return h >>> 0;
};
type Rng = ReturnType<typeof createRng>;
type Check<T> = { ok: true; value: T } | { ok: false; reason: string };

/** Distancia en sistemas (otra galaxia: muy lejos). */
export const sysGap = (a: { galaxy: number; system: number }, b: { galaxy: number; system: number }) =>
  a.galaxy === b.galaxy ? Math.abs(a.system - b.system) : 1000;

export function worldOf(state: GameState): WorldState {
  if (!state.world) state.world = createWorld(state.seed, homePlanet(state).coords, state.now, state.speed);
  return state.world;
}

const hm = (ms: number) => {
  const m = Math.max(0, Math.round(ms / 60_000));
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
};

export function placeName(state: GameState, c: WCoords): string {
  const sys = systemAt(state, c);
  return `${sys.name} [${c.galaxy}:${c.system}]`;
}

const bases = (state: GameState) => {
  const ps = state.planets.filter((p) => p.kind === "planeta");
  return ps.length > 0 ? ps : state.planets;
};

/** Sistemas hasta el asentamiento propio más cercano. */
export function gapToEmpire(state: GameState, c: { galaxy: number; system: number }): number {
  return state.planets.reduce((a, p) => Math.min(a, sysGap(p.coords, c)), Infinity);
}

// ───────────────────────────── Niebla de guerra ─────────────────────────────

/** Alcance de tus sensores (sistemas): ahí ves los nidos sin explorar. */
export const sensorRange = (state: GameState) => WORLD.sensorBase + WORLD.sensorPerLevel * (state.research.sensores ?? 0);

/** ¿Conoces este nido? (lo viste, su sistema está explorado o está dentro de tus sensores). */
export function nestVisible(state: GameState, n: PirateNest): boolean {
  if (n.seen) return true;
  if (isExplored(state, n.coords)) return true;
  if (underRadar(state, n.coords)) return true;
  return gapToEmpire(state, n.coords) <= sensorRange(state);
}

/** Nido sin confirmar: se capta su señal pero no se sabe qué es. */
export function nestSignal(state: GameState, n: PirateNest): boolean {
  return !nestVisible(state, n) && n.destroyedAt === null && !n.gone && gapToEmpire(state, n.coords) <= WORLD.signalRange;
}

// ───────────────────────────── Utilidades de sucesos ─────────────────────────────

function nearCoords(state: GameState, rng: Rng, min = WORLD.nearMin, max = WORLD.nearMax): WCoords {
  const bs = bases(state);
  const b = rng.chance(0.55) ? bs[0]! : bs[rng.int(bs.length)]!;
  const d = min + rng.int(Math.max(1, max - min + 1));
  const sign = rng.next() < 0.5 ? -1 : 1;
  let s = b.coords.system + sign * d;
  if (s < 1 || s > 499) s = b.coords.system - sign * d;
  return { galaxy: b.coords.galaxy, system: Math.max(1, Math.min(499, s)), position: 1 + rng.int(15) };
}

export const midway = (a: WCoords, b: WCoords): WCoords => ({ galaxy: a.galaxy, system: Math.round((a.system + b.system) / 2), position: 8 });

/** Las flotas NPC viajan despacio (convoyes cargados): da tiempo a reaccionar. */
export function npcTravelMs(state: GameState, ships: Record<string, number>, a: WCoords, b: WCoords, slow = 1.4): number {
  const ms = travelTimeMs(distance(a, b), fleetSpeed(ships), state.speed) * slow * 2;
  return Math.max(gh(state, 4), Math.round(ms));
}

const PAY: Record<Security, number> = { alta: 1, baja: 1.6, sin_ley: 2.4 };

function resLoot(rng: Rng, base: number): Resources {
  return {
    ferrita: Math.round(base * (0.8 + 0.6 * rng.next())),
    silicio: Math.round(base * 0.6 * (0.8 + 0.6 * rng.next())),
    helio3: Math.round(base * 0.2 * (0.8 + 0.6 * rng.next())),
  };
}

export function scaleShips(ships: Record<string, number>, k: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, n] of Object.entries(ships)) {
    const x = Math.max(0, Math.round(n * k));
    if (x > 0) out[id] = x;
  }
  return out;
}

function pirateRaiders(security: Security, rng: Rng, k = 1, name = "Piratas"): NpcSide {
  const r = miningRaiders(security, rng);
  return { name, ships: scaleShips(r.ships, k), pilots: r.pilots, commander: r.pilots, pirate: true };
}

function convoyShips(rng: Rng, big: boolean): Record<string, number> {
  const s: Record<string, number> = { carguero_mediano: 2 + rng.int(3), caza_ligero: 2 + rng.int(4) };
  if (big) {
    s.carguero_pesado = 1 + rng.int(2);
    s.mercante_armado = 1;
  }
  if (rng.chance(0.5)) s.fragata_escolta = 1 + rng.int(2);
  return s;
}

function patrolShips(rng: Rng, strength: number): Record<string, number> {
  const s: Record<string, number> = {
    caza_ligero: 4 + Math.ceil(strength * 0.35) + rng.int(4),
    fragata_escolta: 2 + Math.ceil(strength * 0.08) + rng.int(2),
    destructor: 1 + (strength > 20 ? 1 : 0) + rng.int(2),
  };
  if (strength > 40) s.crucero = 1 + rng.int(2);
  return s;
}

const activeNests = (state: GameState) => state.nests.filter((n) => n.destroyedAt === null && !n.gone);
const nearestNest = (state: GameState, c: WCoords, maxGap = Infinity) =>
  activeNests(state)
    .filter((n) => sysGap(n.coords, c) <= maxGap)
    .sort((a, b) => sysGap(a.coords, c) - sysGap(b.coords, c))[0];

function points(state: GameState): { name: string; coords: WCoords; worldId?: string; stationId?: string; owner: string }[] {
  const w = worldOf(state);
  const g = homePlanet(state).coords.galaxy;
  const out: { name: string; coords: WCoords; worldId?: string; stationId?: string; owner: string }[] = [];
  for (const x of w.worlds) out.push({ name: x.name, coords: x.coords, worldId: x.id, owner: x.group });
  for (const s of stations(state)) {
    if (s.galaxy !== g) continue;
    out.push({ name: s.name, coords: { galaxy: s.galaxy, system: s.system, position: s.position }, stationId: s.id, owner: s.vanguard ? "Vanguardia" : "Gremio de mercaderes" });
  }
  return out;
}

export function newEvent(state: GameState, kind: WorldEventKind, t: number, coords: WCoords, title: string, text: string, endAt: number, extra: Partial<WorldEvent>): WorldEvent {
  return {
    id: state.nextId++, kind, title, text, coords, placeName: placeName(state, coords), startAt: t, endAt, nextAt: endAt, stage: 0, joins: [], ...extra,
  };
}

// ───────────────────────────── Nacimiento de sucesos ─────────────────────────────

type Spawner = (state: GameState, rng: Rng, t: number) => WorldEvent | null;

const spawnMercante: Spawner = (state, rng, t) => {
  const base = bases(state)[0]!.coords;
  const pts = points(state).filter((p) => sysGap(p.coords, base) <= 70);
  if (pts.length < 2) return null;
  const a = pts[rng.int(pts.length)]!;
  const others = pts.filter((p) => p !== a && sysGap(p.coords, a.coords) >= 4);
  if (others.length === 0) return null;
  const b = others[rng.int(others.length)]!;
  const ships = convoyShips(rng, rng.chance(0.4));
  const departAt = t + gh(state, 8 + rng.int(9));
  const travel = npcTravelMs(state, ships, a.coords, b.coords);
  const way = midway(a.coords, b.coords);
  const security = securityAt(state, way);
  const gap = sysGap(a.coords, b.coords);
  const threat = rng.chance({ alta: 0.25, baja: 0.55, sin_ley: 0.8 }[security]) ? pirateRaiders(security, rng, 1.2, "Piratas de ruta") : undefined;
  // Una de cada tres es una cisterna de hélix: paga la escolta en hélix y, si la asaltas, lleva mucho.
  if (rng.chance(TANKER.chance)) {
    delete ships.carguero_mediano;
    ships.cisterna_ligera = 2 + rng.int(3);
    if (gap > 10 || rng.chance(0.4)) ships.cisterna_pesada = 1 + rng.int(2);
    const helix = Math.round(TANKER.helix + TANKER.helixPerSystem * gap + rng.int(TANKER.helix));
    return newEvent(state, "mercante", t, b.coords, `Cisterna de hélix de ${a.owner} rumbo a ${b.name}`,
      `Una cisterna de ${a.owner} lleva ${helix.toLocaleString("es-ES")} de hélix de ${a.name} a ${b.name}. Escóltala y te paga parte en hélix; asáltala con naves de tanques (cisternas o naves de suministro) para llevarte el combustible.`, departAt + travel, {
        from: a.coords, fromName: a.name, way, departAt, wayAt: departAt + travel * 0.5, arriveAt: departAt + travel,
        threatAt: threat ? departAt + travel * (0.62 + 0.3 * rng.next()) : undefined, threat,
        ships, pilots: 1, commander: 1, worldId: a.worldId, stationId: b.stationId, toWorldId: b.worldId, tanker: true,
        reward: Math.round((400 + 50 * gap) * PAY[security]), rewardGoods: { helix: Math.round(helix * TANKER.escortShare) },
        loot: resLoot(rng, 1500 + 100 * gap), goods: { helix }, nextAt: departAt,
      });
  }
  return newEvent(state, "mercante", t, b.coords, `Convoy de ${a.owner} rumbo a ${b.name}`,
    `Un convoy de ${a.owner} sale de ${a.name} hacia ${b.name} con mena y materiales.`, departAt + travel, {
      from: a.coords, fromName: a.name, way, departAt, wayAt: departAt + travel * 0.5, arriveAt: departAt + travel,
      threatAt: threat ? departAt + travel * (0.62 + 0.3 * rng.next()) : undefined, threat,
      ships, pilots: 1, commander: 1, worldId: a.worldId, stationId: b.stationId, toWorldId: b.worldId,
      reward: Math.round((700 + 90 * gap) * PAY[security]), loot: resLoot(rng, 6000 + 400 * gap),
      goods: { componentes: 10 + rng.int(30), aleaciones: 10 + rng.int(30), helix: 200 + rng.int(600) }, nextAt: departAt,
    });
};

/** Cisternas de hélix: probabilidad entre los convoyes, carga y parte que pagan a la escolta. */
export const TANKER = { chance: 0.35, helix: 3000, helixPerSystem: 250, escortShare: 0.15 };

const spawnColonos: Spawner = (state, rng, t) => {
  const w = worldOf(state);
  if (w.worlds.length >= WORLD.maxWorlds) return null;
  const base = bases(state)[0]!.coords;
  const src = w.worlds.filter((x) => x.level >= 2 && sysGap(x.coords, base) <= 60);
  if (src.length === 0) return null;
  const a = src[rng.int(src.length)]!;
  const taken = new Set([...w.worlds.map((x) => x.coords.system), ...state.planets.map((p) => p.coords.system), ...state.nests.map((n) => n.coords.system)]);
  let to: WCoords | null = null;
  let colony: { name: string; position: number } | null = null;
  for (let i = 0; i < 8 && !to; i++) {
    const d = 3 + rng.int(13);
    const s = Math.max(1, Math.min(499, a.coords.system + (rng.next() < 0.5 ? -d : d)));
    if (taken.has(s)) continue;
    const b = npcBody(state.seed, homePlanet(state).coords, a.coords.galaxy, s, rng.next());
    if (!b) continue;
    to = { galaxy: a.coords.galaxy, system: s, position: b.position };
    colony = b;
  }
  if (!to || !colony) return null;
  const ships: Record<string, number> = { colonizadora: 1, carguero_mediano: 1 + rng.int(2), caza_ligero: 2 + rng.int(3) };
  const departAt = t + gh(state, 8 + rng.int(9));
  const travel = npcTravelMs(state, ships, a.coords, to, 1.6);
  const security = securityAt(state, to);
  const threat = rng.chance({ alta: 0.25, baja: 0.55, sin_ley: 0.8 }[security]) ? pirateRaiders(security, rng, 1.1, "Piratas") : undefined;
  return newEvent(state, "colonos", t, to, `Colonos de ${a.name} hacia ${colony.name}`,
    `${a.group} manda colonos a fundar un mundo nuevo en ${colony.name}. Piden escolta: el camino no es seguro.`, departAt + travel, {
      from: a.coords, fromName: a.name, way: midway(a.coords, to), departAt, wayAt: departAt + travel * 0.5, arriveAt: departAt + travel,
      threatAt: threat ? departAt + travel * (0.55 + 0.35 * rng.next()) : undefined, threat,
      ships, pilots: 1, commander: 1, worldId: a.id, colony, reward: Math.round((1200 + 120 * sysGap(a.coords, to)) * PAY[security]), nextAt: departAt,
    });
};

const spawnMineros: Spawner = (state, rng, t) => {
  const c = nearCoords(state, rng, 1, 18);
  const sys = systemAt(state, c);
  const belt = sys.bodies.filter((b) => b.kind === "asteroide");
  const body = belt.length > 0 ? belt[rng.int(belt.length)]! : sys.bodies.find((b) => b.kind === "planeta");
  const coords = { ...c, position: body?.position ?? c.position };
  const security = securityAt(state, coords);
  const endAt = t + gh(state, 14 + rng.int(14));
  const threat = rng.chance({ alta: 0.3, baja: 0.6, sin_ley: 0.85 }[security]) ? pirateRaiders(security, rng, 1, "Piratas") : undefined;
  const ships: Record<string, number> = { nave_minera: 2 + rng.int(3), caza_ligero: 1 + rng.int(3) };
  if (rng.chance(0.4)) ships.barcaza_minera = 1;
  return newEvent(state, "mineros", t, coords, `Mineros independientes en ${body?.name ?? sys.name}`,
    `Una cuadrilla de mineros trabaja en ${body?.name ?? sys.name}. Pagan por protección hasta que acaben.`, endAt, {
      ships, pilots: 0, commander: 0, threat, threatAt: threat ? t + (endAt - t) * (0.35 + 0.5 * rng.next()) : undefined,
      reward: Math.round((600 + rng.int(800)) * PAY[security]), loot: resLoot(rng, 5000 + rng.int(5000)),
      nextAt: threat ? t + (endAt - t) * 0.35 : endAt,
    });
};

const MERCHANT_GOODS: GoodId[] = ["iridio", "xenon", "cristal_plasma", "aleaciones", "componentes", "helix", "bateria", "misiles", "municion"];

const spawnMercader: Spawner = (state, rng, t) => {
  if (worldOf(state).events.some((e) => !e.done && e.kind === "mercader")) return null;
  const bs = bases(state);
  const p = bs[rng.int(bs.length)]!;
  const pool = [...MERCHANT_GOODS];
  const offers: WorldEvent["offers"] = [];
  for (let i = 0; i < 3; i++) {
    // Casi siempre trae hélix: es lo que más falta en la frontera.
    const hx = i === 0 && rng.chance(0.6) ? pool.indexOf("helix") : -1;
    const item = pool.splice(hx >= 0 ? hx : rng.int(pool.length), 1)[0]!;
    const price = Math.max(1, Math.round(REF_PRICE[item] * (0.62 + 0.22 * rng.next()) * 10) / 10);
    const qty = Math.max(10, Math.round((4000 / Math.max(1, REF_PRICE[item])) * (0.6 + 0.8 * rng.next())));
    offers.push({ item, qty, price });
  }
  const name = PIRATE_NAMES[rng.int(PIRATE_NAMES.length)]!;
  return newEvent(state, "mercader", t, p.coords, `Mercader ambulante en ${p.name}`,
    `El mercader ${name} amarra en tu órbita unas horas con bienes por debajo del precio de mercado.`, t + gh(state, 20 + rng.int(20)), {
      planetId: p.id, offers,
    });
};

const spawnReparacion: Spawner = (state, rng, t) => {
  if (worldOf(state).events.some((e) => !e.done && e.kind === "reparacion")) return null;
  const moons = state.planets.filter((p) => p.kind === "luna" && (p.buildings.dique_lunar ?? 0) >= 1);
  if (moons.length === 0) return null;
  const moon = moons[rng.int(moons.length)]!;
  const w = worldOf(state).worlds;
  const who = w.length > 0 ? w[rng.int(w.length)]!.group : "Un capitán mercante";
  const ship = ["Fragata", "Carguero pesado", "Mercante armado", "Destructor"][rng.int(4)]!;
  return newEvent(state, "reparacion", t, moon.coords, `${ship} de ${who} pide tu dique`,
    `Una nave de ${who} llega averiada y pide reparar en el dique lunar de ${moon.name}. Paga al terminar.`, t + gh(state, 10 + rng.int(8)), {
      planetId: moon.id, reward: 1200 + rng.int(2400),
    });
};

const spawnBatalla: Spawner = (state, rng, t) => {
  const w = worldOf(state);
  const base = bases(state)[0]!.coords;
  const battleAt = t + gh(state, 6 + rng.int(9));
  const variant = rng.int(3);
  const worlds = w.worlds.filter((x) => sysGap(x.coords, base) <= 30 && !(x.raidedUntil && x.raidedUntil > t));
  if (variant === 0 && worlds.length > 0) {
    // Piratas contra un mundo NPC.
    const world = worlds[rng.int(worlds.length)]!;
    const nest = nearestNest(state, world.coords, 60);
    const sec = securityAt(state, world.coords);
    const a: NpcSide = nest
      ? { name: `Piratas de ${nest.name}`, ships: scaleShips(nest.ships, 0.45), pilots: PIRATE_TIERS[nest.tier - 1]!.pilots, commander: PIRATE_TIERS[nest.tier - 1]!.commander, pirate: true, nestId: nest.id }
      : pirateRaiders(sec, rng, 2, "Piratas errantes");
    if (count(a.ships) === 0) return null;
    const b: NpcSide = { name: `Guarnición de ${world.name}`, ships: { ...world.ships }, defenses: { ...world.defenses }, pilots: 1, commander: Math.min(4, world.level), pirate: false, worldId: world.id };
    return newEvent(state, "batalla", t, world.coords, `Piratas atacan ${world.name}`,
      `${a.name} van a por ${world.name} (${world.group}). Si llegas antes, puedes defender la colonia o unirte al saqueo.`, battleAt, {
        battleAt, sides: [a, b], nestId: nest?.id, worldId: world.id, reward: Math.round((1500 + rng.int(2500)) * PAY[sec]), nextAt: battleAt,
      });
  }
  const c = nearCoords(state, rng, 2, 16);
  const sec = securityAt(state, c);
  const a = pirateRaiders(sec, rng, 1.6, "Piratas de ruta");
  if (variant === 1 || sec === "sin_ley") {
    const b: NpcSide = { name: "Convoy mercante", ships: convoyShips(rng, true), pilots: 1, commander: 1, pirate: false };
    return newEvent(state, "batalla", t, c, `Emboscada a un convoy en ${systemAt(state, c).name}`,
      "Piratas acechan a un convoy mercante. Puedes llegar a tiempo para defenderlo o quedarte con parte del botín.", battleAt, {
        battleAt, sides: [a, b], reward: Math.round((1200 + rng.int(2000)) * PAY[sec]), loot: resLoot(rng, 9000), nextAt: battleAt,
      });
  }
  const b: NpcSide = { name: "Patrulla de la Vanguardia", ships: patrolShips(rng, count(a.ships)), pilots: 2, commander: 2, pirate: false };
  return newEvent(state, "batalla", t, c, `La Vanguardia acorrala a unos piratas en ${systemAt(state, c).name}`,
    "Una patrulla de la Vanguardia ha cazado a una banda de piratas. Puedes reforzar a la patrulla.", battleAt, {
      battleAt, sides: [a, b], reward: Math.round((800 + rng.int(1500)) * PAY[sec]), nextAt: battleAt,
    });
};

const spawnGuerra: Spawner = (state, rng, t) => {
  const base = bases(state)[0]!.coords;
  const near = activeNests(state).filter((n) => sysGap(n.coords, base) <= 50 && !n.foundingUntil && count(n.ships) > 0);
  if (near.length < 2) return null;
  const a = near[rng.int(near.length)]!;
  const rivals = near.filter((n) => n !== a && sysGap(n.coords, a.coords) <= 60);
  if (rivals.length === 0) return null;
  const b = rivals[rng.int(rivals.length)]!;
  const endAt = t + gh(state, 10 + rng.int(12));
  return newEvent(state, "guerra_piratas", t, b.coords, `Guerra entre ${a.boss ?? a.name} y ${b.boss ?? b.name}`,
    `${a.name} quiere el territorio de ${b.name}. La banda que pierda quedará débil unas horas.`, endAt, { nestIds: [a.id, b.id], nestId: b.id });
};

const WRECKABLE = ["fragata_escolta", "carguero_mediano", "destructor", "carguero_pesado", "crucero"];

const spawnPecio: Spawner = (state, rng, t) => {
  const c = nearCoords(state, rng, 1, 20);
  const loot = resLoot(rng, 2500 + rng.int(7000));
  loot.helio3 = 0;
  const wreck = rng.chance(0.4) ? { id: WRECKABLE[Math.min(WRECKABLE.length - 1, Math.floor(rng.next() ** 1.8 * WRECKABLE.length))]!, hull: 0.15 + 0.25 * rng.next() } : undefined;
  return newEvent(state, "pecio", t, c, `Restos a la deriva en ${systemAt(state, c).name}`,
    "Restos de una batalla antigua. Un reciclador puede sacar la chatarra" + (wreck ? " y remolcar una nave que aún flota." : "."), t + gh(state, 18 + rng.int(18)), {
      loot, wreck,
    });
};

const spawnBloqueo: Spawner = (state, rng, t) => {
  const w = worldOf(state);
  const base = bases(state)[0]!.coords;
  const sts = stations(state).filter((s) => !s.vanguard && sysGap(s, base) <= 60 && !w.events.some((e) => !e.done && e.kind === "bloqueo" && e.stationId === s.id));
  if (sts.length === 0) return null;
  const st = sts[rng.int(sts.length)]!;
  const sec = st.security;
  const ships: Record<string, number> = { caza_ligero: 10 + rng.int(10), fragata_escolta: 3 + rng.int(4), destructor: 1 + rng.int(2) };
  if (sec === "sin_ley") ships.crucero = 1;
  const c = { galaxy: st.galaxy, system: st.system, position: st.position };
  return newEvent(state, "bloqueo", t, c, `Bloqueo pirata en ${st.name}`,
    `Una flota pirata bloquea ${st.name}: precios por las nubes y los convoyes que lleguen tendrán que abrirse paso.`, t + gh(state, 20 + rng.int(20)), {
      stationId: st.id, ships, pilots: 2, commander: 2, reward: Math.round((3000 + rng.int(4000)) * PAY[sec]),
    });
};

const BOSS_TAGS = ["el Carnicero", "la Sombra", "Mano de Hierro", "el Tuerto", "la Serpiente", "Colmillo", "el Lobo Rojo", "la Tormenta"];

function freeBoss(state: GameState, rng: Rng): string {
  const used = new Set(state.nests.filter((n) => !n.gone).map((n) => n.boss));
  const free = PIRATE_NAMES.filter((x) => !used.has(x));
  return free.length > 0 ? free[rng.int(free.length)]! : `${PIRATE_NAMES[rng.int(PIRATE_NAMES.length)]} ${state.nextId}`;
}

const spawnSenales: Spawner = (state, rng, t) => {
  if (activeNests(state).length >= WORLD.maxNests) return null;
  const taken = new Set([...worldOf(state).worlds.map((x) => x.coords.system), ...state.planets.map((p) => p.coords.system), ...state.nests.map((n) => n.coords.system)]);
  let c: WCoords | null = null;
  for (let i = 0; i < 6 && !c; i++) {
    const x = nearCoords(state, rng, 5, 25);
    if (!taken.has(x.system)) c = x;
  }
  if (!c) return null;
  const gap = gapToEmpire(state, c);
  const tier = Math.min(PIRATE_TIERS.length, 1 + rng.int(2) + (gap > 15 ? 1 : 0));
  const type = NEST_TYPE_IDS[rng.int(NEST_TYPE_IDS.length)]!;
  const boss = freeBoss(state, rng);
  const endAt = t + gh(state, 18 + rng.int(14));
  const terrain = ["abierto", "asteroides", "nebulosa", "estrella"][rng.int(4)]!;
  const nest = makeNest(`n${state.nextId++}`, tier, type, boss, c, terrain, t, endAt + gh(state, 24), rng.next(), state.speed);
  nest.ships = scaleShips(nest.ships, 0.35);
  nest.defenses = {};
  nest.foundingUntil = endAt;
  nest.seen = true;
  state.nests.push(nest);
  const constel = constellationName(state.seed, c.galaxy, constellationOf(c.system));
  return newEvent(state, "senales", t, c, `Señales piratas en ${constel}`,
    `${nest.name} se está instalando en ${placeName(state, c)}. Mientras monta el nido tiene pocas naves y ninguna defensa.`, endAt, {
      nestId: nest.id,
    });
};

const spawnElite: Spawner = (state, rng, t) => {
  if (t < state.createdAt + gh(state, 10 * 24)) return null;
  if (worldOf(state).events.some((e) => !e.done && e.kind === "jefe_elite")) return null;
  const base = bases(state)[0]!.coords;
  const targets = activeNests(state).filter((n) => sysGap(n.coords, base) <= 50 && !n.foundingUntil && !n.elite);
  if (targets.length === 0) return null;
  const nest = targets[rng.int(targets.length)]!;
  const tier = Math.min(PIRATE_TIERS.length, nest.tier + 1);
  const ships = scaleShips(nestBase(tier, "corsarios").ships, 0.6);
  const d = 20 + rng.int(20);
  const s = Math.max(1, Math.min(499, nest.coords.system + (rng.next() < 0.5 ? -d : d)));
  const from = { galaxy: nest.coords.galaxy, system: s, position: 1 + rng.int(15) };
  const travel = npcTravelMs(state, ships, from, nest.coords, 1.8);
  const boss = `${freeBoss(state, rng)} ${BOSS_TAGS[rng.int(BOSS_TAGS.length)]}`;
  const arriveAt = t + travel;
  return newEvent(state, "jefe_elite", t, nest.coords, `Se busca: ${boss}`,
    `${boss}, jefe pirata de élite, viaja a reforzar ${nest.name}. Cázalo en el punto de paso o asalta el nido mientras esté allí.`, arriveAt + gh(state, 16 + rng.int(12)), {
      from, fromName: "Espacio profundo", way: midway(from, nest.coords), departAt: t, wayAt: t + travel * 0.5, arriveAt,
      ships, pilots: 3, commander: 5, nestId: nest.id, reward: 2 * PIRATE_TIERS[tier - 1]!.bounty, nextAt: t + travel * 0.5,
      loot: resLoot(rng, 5000 * tier), boss,
    });
};

/** Tras una oleada pirata (una incursión o una grande), todos los nidos esperan. `roll` va de 0 a 1. */
export function startPirateCalm(state: GameState, from: number, roll: number) {
  state.piratesCalmUntil = Math.max(state.piratesCalmUntil, from + gh(state, PIRATES.calmH * (0.75 + 0.5 * roll)));
}

const spawnGran: Spawner = (state, rng, t) => {
  const w = worldOf(state);
  if (t < state.createdAt + gh(state, 60 * 24)) return null; // ~7,5 días reales a x8
  if (w.lastGrandAt && t - w.lastGrandAt < gh(state, 120)) return null;
  if (w.events.some((e) => !e.done && e.kind === "gran_incursion")) return null;
  const bs = bases(state);
  const p = rng.chance(0.6) ? bs[0]! : bs[rng.int(bs.length)]!;
  const ready = activeNests(state)
    .filter((n) => n.lastGrowthAt <= t && !n.foundingUntil && count(n.ships) > 0 && sysGap(n.coords, p.coords) <= 60)
    .sort((a, b) => sysGap(a.coords, p.coords) - sysGap(b.coords, p.coords))
    .slice(0, 2 + rng.int(2));
  if (ready.length < 2) return null;
  const departAt = t + gh(state, 10 + rng.int(8));
  if (departAt < state.piratesCalmUntil) return null;
  w.lastGrandAt = t;
  // Mientras se reúnen, nadie ataca por su cuenta: la gran incursión es la oleada.
  state.piratesCalmUntil = departAt;
  return newEvent(state, "gran_incursion", t, p.coords, `Gran incursión contra ${p.name}`,
    `${ready.map((n) => n.name).join(", ")} se han unido para atacar ${p.name} a la vez. Cada nido que asaltes antes de que salgan se retira.`, departAt, {
      planetId: p.id, nestIds: ready.map((n) => n.id), departAt, nextAt: departAt,
    });
};

const spawnBotin: Spawner = (state, rng, t) => {
  const base = bases(state)[0]!.coords;
  const nest = activeNests(state).filter((n) => sysGap(n.coords, base) <= 40 && !n.foundingUntil)[0 + rng.int(3)] ?? nearestNest(state, base, 40);
  if (!nest) return null;
  const d = 6 + rng.int(18);
  const s = Math.max(1, Math.min(499, nest.coords.system + (rng.next() < 0.5 ? -d : d)));
  const from = { galaxy: nest.coords.galaxy, system: s, position: 1 + rng.int(15) };
  const sec = securityAt(state, from);
  const side = pirateRaiders(sec, rng, 1, `Piratas de ${nest.name}`);
  const travel = npcTravelMs(state, side.ships, from, nest.coords, 1.5);
  return botinEvent(state, t, nest, from, side, resLoot(rng, 4000 * nest.tier), travel);
};

function botinEvent(state: GameState, t: number, nest: PirateNest, from: WCoords, side: NpcSide, loot: Resources, travel: number): WorldEvent {
  const known = nestVisible(state, nest);
  return newEvent(state, "botin_pirata", t, nest.coords, known ? `Botín de vuelta a ${nest.name}` : "Convoy pirata cargado",
    `Una flota pirata vuelve cargada de un saqueo${known ? ` hacia ${nest.name}` : ""}. Intercéptala en el punto de paso y el botín es tuyo.`, t + travel, {
      from, fromName: systemAt(state, from).name, way: midway(from, nest.coords), departAt: t, wayAt: t + travel * 0.5, arriveAt: t + travel,
      ships: side.ships, pilots: side.pilots, commander: side.commander, nestId: nest.id, loot, nextAt: t + travel * 0.5,
    });
}

const spawnPatrulla: Spawner = (state, rng, t) => {
  const base = bases(state)[0]!.coords;
  const nests = activeNests(state).filter((n) => sysGap(n.coords, base) <= 40 && securityAt(state, n.coords) !== "sin_ley" && !n.foundingUntil);
  if (nests.length === 0) return null;
  const nest = nests[rng.int(nests.length)]!;
  const st = stations(state).filter((s) => s.galaxy === nest.coords.galaxy).sort((a, b) => sysGap(a, nest.coords) - sysGap(b, nest.coords))[0];
  const from = st ? { galaxy: st.galaxy, system: st.system, position: st.position } : nearCoords(state, rng);
  const ships = patrolShips(rng, count(nest.ships));
  const travel = npcTravelMs(state, ships, from, nest.coords, 1.2);
  const known = nestVisible(state, nest);
  return newEvent(state, "patrulla", t, nest.coords, `Patrulla de la Vanguardia contra ${known ? nest.name : "un nido pirata"}`,
    `La Vanguardia manda una patrulla a limpiar ${known ? nest.name : "un nido sin identificar"}. Si gana, el nido quedará tocado.`, t + travel, {
      from, fromName: st?.name ?? "Vanguardia", way: midway(from, nest.coords), departAt: t, wayAt: t + travel * 0.5, arriveAt: t + travel,
      ships, pilots: 2, commander: 2, nestId: nest.id, nextAt: t + travel,
    });
};

/** Pesos de cada suceso (los hostiles no salen en los primeros días). */
const SPAWNERS: { kind: WorldEventKind; w: number; hostile?: boolean; fn: Spawner }[] = [
  { kind: "mercante", w: 14, fn: spawnMercante },
  { kind: "botin_pirata", w: 8, hostile: true, fn: spawnBotin },
  { kind: "patrulla", w: 5, hostile: true, fn: spawnPatrulla },
  { kind: "mineros", w: 8, fn: spawnMineros },
  { kind: "mercader", w: 5, fn: spawnMercader },
  { kind: "colonos", w: 6, fn: spawnColonos },
  { kind: "reparacion", w: 5, fn: spawnReparacion },
  { kind: "batalla", w: 12, hostile: true, fn: spawnBatalla },
  { kind: "guerra_piratas", w: 4, hostile: true, fn: spawnGuerra },
  { kind: "pecio", w: 6, fn: spawnPecio },
  { kind: "bloqueo", w: 3, hostile: true, fn: spawnBloqueo },
  { kind: "senales", w: 4, hostile: true, fn: spawnSenales },
  { kind: "jefe_elite", w: 3, hostile: true, fn: spawnElite },
  { kind: "gran_incursion", w: 2, hostile: true, fn: spawnGran },
];

/** Tierra de nadie: el suceso guarda y paga más. */
export function enrich(e: WorldEvent) {
  const up = <T extends object>(r: T): T => Object.fromEntries(Object.entries(r).map(([id, n]) => [id, Math.round((n as number) * NEUTRAL.lootK)])) as T;
  if (e.loot) e.loot = up(e.loot);
  if (e.goods) e.goods = up(e.goods);
  if (e.reward) e.reward = Math.round(e.reward * NEUTRAL.lootK);
}

function spawn(state: GameState) {
  const w = worldOf(state);
  const t = w.nextSpawnAt;
  const rng = createRng(mixSeed(state.seed, 0x51ce, w.spawnSeq++));
  w.nextSpawnAt = t + gh(state, WORLD.spawnEveryH * (0.75 + 0.5 * rng.next()));
  const active = w.events.filter((e) => !e.done);
  if (active.length >= WORLD.maxActive || !rng.chance(WORLD.spawnChance)) return;
  const calm = t < state.createdAt + gh(state, WORLD.calmDays * 24);
  const pool = SPAWNERS.filter((s) => !(calm && s.hostile) && active.filter((e) => e.kind === s.kind).length < 2);
  // Hasta tres intentos: si el elegido no encuentra sitio, se prueba otro.
  for (let i = 0; i < 3 && pool.length > 0; i++) {
    const total = pool.reduce((a, s) => a + s.w, 0);
    let r = rng.next() * total;
    const pick = pool.find((s) => (r -= s.w) < 0) ?? pool[0]!;
    const e = pick.fn(state, rng, t);
    if (e) {
      fitToPlayer(state, e);
      if (inNeutralZone(e.coords.galaxy, homePlanet(state).coords)) enrich(e);
      w.events.push(e);
      pushLog(state, { at: t, type: "suceso_nuevo", eventId: e.id, title: e.title });
      return;
    }
    pool.splice(pool.indexOf(pick), 1);
  }
}

/** Sucesos a los que se va con una flota (tienen papeles: escoltar, asaltar, rescatar…). */
const JOINABLE = new Set<WorldEventKind>(["mercante", "colonos", "botin_pirata", "jefe_elite", "mineros", "batalla", "pecio", "bloqueo"]);

/**
 * ¿Puede llegar a tiempo alguna flota tuya a algún papel del suceso? Se mira la
 * nave más rápida que sirve para cada papel en cada asentamiento. Los sucesos
 * a los que ya no llegas (y en los que no tienes ya una flota) salen del mapa.
 * Los que no son para ir con una flota (mercader, patrulla…) siempre se ven.
 */
export function eventReachable(state: GameState, e: WorldEvent): boolean {
  if (e.done) return false;
  if (!JOINABLE.has(e.kind) || e.joins.length > 0) return true;
  const roles = eventRoles(e);
  for (const r of roles) {
    for (const p of state.planets) {
      if (p.owner && p.owner !== state.player.id) continue;
      let best: string | undefined;
      for (const [id, n] of Object.entries(p.ships)) {
        if (n <= 0) continue;
        const ok = r.role === "rescate" ? id === "reciclador" : isWarship(id);
        if (!ok) continue;
        if (!best || SHIP_CLASSES[id]!.speed > SHIP_CLASSES[best]!.speed) best = id;
      }
      if (!best) continue;
      if (state.now + legOf(state, { [best]: 1 }, p.coords, r.at).ms <= r.by) return true;
    }
  }
  return false;
}

/**
 * Naves de un suceso que conoces: las amigas te las comparten; las demás, solo
 * con una sonda o (Fase 6, con la partida) si un Phalanx lunar tuyo vigila su sistema.
 */
export const eventShipsKnown = (e: WorldEvent, state?: GameState): Record<string, number> | undefined =>
  e.intel?.ships ?? (WORLD_EVENTS[e.kind].side === "amiga" || (state && e.ships && underPhalanx(state, e.coords)) ? e.ships : undefined);

/**
 * Fase 5c: las flotas piratas de un suceso nuevo se ajustan a tu fuerza (del 60
 * al 110 %; los jefes de élite, del 100 al 140 %) y su pago y botín, a lo fuertes
 * que son frente a ti (×0,5 a ×2). Las que salen de un nido ya crecen con él.
 */
export function fitToPlayer(state: GameState, e: WorldEvent) {
  const mine = playerForce(state);
  const rng = createRng(mixSeed(state.seed, 0xf17, e.id));
  const target = (lo: number, hi: number) => mine * (lo + (hi - lo) * rng.next());
  let hostile: Record<string, number> | undefined;
  let before: Record<string, number> | undefined;
  const elite = e.kind === "jefe_elite";
  if (e.ships && WORLD_EVENTS[e.kind].side === "enemiga") {
    before = e.ships;
    e.ships = fitFleet(e.ships, elite ? target(NPC_POWER.eliteMin, NPC_POWER.eliteMax) : target(NPC_POWER.fleetMin, NPC_POWER.fleetMax));
    hostile = e.ships;
  }
  if (e.threat?.pirate && !e.threat.nestId) {
    before ??= e.threat.ships;
    e.threat = { ...e.threat, ships: fitFleet(e.threat.ships, target(NPC_POWER.fleetMin, NPC_POWER.fleetMax)) };
    hostile ??= e.threat.ships;
  }
  if (e.sides) {
    const i = e.sides.findIndex((x) => x.pirate && !x.nestId);
    if (i >= 0) {
      const v0 = forceValue(e.sides[i]!.ships);
      before ??= e.sides[i]!.ships;
      const after = fitFleet(e.sides[i]!.ships, target(NPC_POWER.fleetMin, NPC_POWER.fleetMax));
      const k = v0 > 0 ? forceValue(after) / v0 : 1;
      e.sides = e.sides.map((x, j) => (j === i ? { ...x, ships: after } : !x.pirate && !x.worldId && !x.nestId ? { ...x, ships: scaleShips(x.ships, k) } : x)) as [NpcSide, NpcSide];
      hostile ??= after;
    }
  }
  if (!hostile) return;
  const f = rewardForRatio(fleetRatio(state, hostile));
  if (e.reward) e.reward = Math.round(e.reward * f);
  if (e.loot) e.loot = scaleLoot(e.kind, e.loot, before, hostile, f, rng.next());
}

/**
 * Botín de los sucesos según la flota que lo lleva o lo defiende. Antes era
 * un número fijo por nivel del nido, así que una flota agrandada hasta tu
 * fuerza (1.100 cazas, 300 fragatas…) seguía llevando 20 mil recursos.
 *
 * - Lo que lleva la propia flota enemiga (convoy de botín, jefe de élite):
 *   sus bodegas van llenas en parte (`LOOT_FILL`), como en un saqueo real.
 * - El resto (lo que guardan mineros, convoyes, escoltas): crece con lo que
 *   creció la flota rival, con rendimientos decrecientes (raíz cuadrada).
 * Nunca baja del botín de serie por la recompensa (×0,5–2).
 */
export const LOOT_FILL: Partial<Record<WorldEventKind, [number, number]>> = {
  botin_pirata: [0.5, 0.85],
  jefe_elite: [0.25, 0.5],
};

export function scaleLoot(kind: WorldEventKind, loot: Resources, before: Record<string, number> | undefined, after: Record<string, number>, reward: number, roll: number): Resources {
  const base = loot.ferrita + loot.silicio + loot.helio3;
  if (base <= 0) return loot;
  let total = base * reward;
  const v0 = before ? forceValue(before) : 0;
  const v1 = forceValue(after);
  if (v0 > 0 && v1 > v0) total *= Math.sqrt(v1 / v0);
  const fill = LOOT_FILL[kind];
  if (fill) total = Math.max(total, raiderCargo(after) * (fill[0] + (fill[1] - fill[0]) * roll));
  const k = total / base;
  return { ferrita: Math.round(loot.ferrita * k), silicio: Math.round(loot.silicio * k), helio3: Math.round(loot.helio3 * k) };
}

// ───────────────────────────── Misiones del jugador en sucesos ─────────────────────────────

export type EventRole = EventJoin["role"];

/** Qué puede hacer una flota en cada suceso, dónde se encuentra y hasta cuándo. */
export function eventRoles(e: WorldEvent): { role: EventRole; kind: MissionKind; label: string; at: WCoords; by: number }[] {
  const out: { role: EventRole; kind: MissionKind; label: string; at: WCoords; by: number }[] = [];
  if (e.done) return out;
  switch (e.kind) {
    case "mercante":
      if (e.stage === 0) out.push({ role: "escolta", kind: "escolta", label: "Escoltar", at: e.from!, by: e.departAt! });
      if (e.stage <= 1) out.push({ role: "ataque", kind: "ataque", label: "Asaltar el convoy", at: e.way!, by: e.wayAt! });
      break;
    case "colonos":
      if (e.stage === 0) out.push({ role: "escolta", kind: "escolta", label: "Escoltar", at: e.from!, by: e.departAt! });
      break;
    case "botin_pirata":
      if (e.stage === 0) out.push({ role: "ataque", kind: "ataque", label: "Interceptar", at: e.way!, by: e.wayAt! });
      break;
    case "jefe_elite":
      if (e.stage === 0) out.push({ role: "ataque", kind: "ataque", label: "Cazarlo en ruta", at: e.way!, by: e.wayAt! });
      break;
    case "mineros":
      out.push({ role: "escolta", kind: "escolta", label: "Proteger", at: e.coords, by: e.endAt - 60_000 });
      out.push({ role: "ataque", kind: "ataque", label: "Saquear", at: e.coords, by: e.endAt });
      break;
    case "batalla":
      if (e.stage === 0) {
        const [a, b] = e.sides!;
        out.push({ role: "b", kind: "ataque", label: `Ayudar: ${b.name}`, at: e.coords, by: e.battleAt! });
        out.push({ role: "a", kind: "ataque", label: `Unirte: ${a.name}`, at: e.coords, by: e.battleAt! });
      }
      break;
    case "pecio":
      out.push({ role: "rescate", kind: "reciclaje", label: "Rescatar", at: e.coords, by: e.endAt });
      break;
    case "bloqueo":
      out.push({ role: "ataque", kind: "ataque", label: "Romper el bloqueo", at: e.coords, by: e.endAt });
      break;
  }
  return out;
}

/** El destino de una misión para unirse a un suceso con un papel. */
export function eventTarget(e: WorldEvent, role: EventRole): MissionTarget {
  const r = eventRoles(e).find((x) => x.role === role);
  const at = r?.at ?? e.coords;
  return { type: "suceso", eventId: e.id, coords: { ...at }, side: role === "a" || role === "b" ? role : undefined };
}

function roleOf(kind: MissionKind, target: Extract<MissionTarget, { type: "suceso" }>): EventRole | null {
  if (kind === "escolta") return "escolta";
  if (kind === "reciclaje") return "rescate";
  if (kind === "ataque") return target.side ?? "ataque";
  return null;
}

export function eventById(state: GameState, id: number): WorldEvent | undefined {
  return worldOf(state).events.find((e) => e.id === id);
}

export function eventTargetName(state: GameState, target: Extract<MissionTarget, { type: "suceso" }>): string {
  return eventById(state, target.eventId)?.title ?? "Suceso terminado";
}

/** ¿Puede esta flota unirse al suceso y llegar a tiempo? */
export function eventMissionCheck(
  state: GameState, p: Planet, kind: MissionKind, target: Extract<MissionTarget, { type: "suceso" }>, ships: Record<string, number>,
): Check<null> {
  const e = eventById(state, target.eventId);
  if (!e || e.done) return { ok: false, reason: "Ese suceso ya terminó" };
  const role = roleOf(kind, target);
  const r = eventRoles(e).find((x) => x.role === role);
  if (!role || !r || r.kind !== kind) return { ok: false, reason: "Esa misión no sirve para este suceso" };
  if (r.at.galaxy !== target.coords.galaxy || r.at.system !== target.coords.system) return { ok: false, reason: "El punto de encuentro cambió: vuelve a abrir el suceso" };
  if (role === "rescate" && !ships.reciclador) return { ok: false, reason: "Para rescatar restos hacen falta recicladores" };
  const ms = legOf(state, ships, p.coords, r.at).ms;
  if (state.now + ms > r.by) return { ok: false, reason: `Llegarías tarde: tardas ${hm(ms)} y solo quedan ${hm(r.by - state.now)}` };
  return { ok: true, value: null };
}

function late(state: GameState, m: Mission, t: number, e: WorldEvent | undefined) {
  addReport(state, {
    at: t, kind: m.kind === "escolta" ? "escolta" : "suceso", title: `Llegaste tarde: ${e?.title ?? "el suceso ya terminó"}`, outcome: "informe",
    note: "Cuando la flota llegó ya no había nada que hacer. Vuelve a la base.", eventId: e?.id,
  });
}

/** Una flota llega a un suceso. Devuelve true si se queda (en órbita, esperando). */
export function eventMissionArrives(state: GameState, m: Mission, t: number): boolean {
  const tg = m.target as Extract<MissionTarget, { type: "suceso" }>;
  const e = eventById(state, tg.eventId);
  const role = roleOf(m.kind, tg);
  const r = e ? eventRoles(e).find((x) => x.role === role) : undefined;
  if (!e || !role || !r || t > r.by) {
    late(state, m, t, e);
    return false;
  }
  if (role === "rescate") {
    rescue(state, e, m, t);
    return false;
  }
  if (role === "ataque" && (e.kind === "mineros" || e.kind === "bloqueo")) {
    assault(state, e, m, t);
    return false;
  }
  // Espera en el punto de encuentro hasta que pase algo.
  m.phase = "orbita";
  m.tickAt = null;
  m.pos = { ...r.at };
  e.joins.push({ missionId: m.id, role });
  return true;
}

function joined(state: GameState, e: WorldEvent, roles: EventRole[]): Mission[] {
  const out: Mission[] = [];
  for (const j of e.joins) {
    if (!roles.includes(j.role)) continue;
    const m = state.missions.find((x) => x.id === j.missionId);
    if (m && m.phase === "orbita" && m.target.type === "suceso" && m.target.eventId === e.id) out.push(m);
  }
  return out;
}

/** Manda a casa una flota que estaba en un suceso (desde donde esté). */
function release(state: GameState, m: Mission, t: number, pos: WCoords) {
  if (!state.missions.includes(m)) return;
  if (count(m.ships) + m.damaged.length === 0) {
    releaseOfficer(state, m.officerId, true, t, m.id);
    state.missions.splice(state.missions.indexOf(m), 1);
    return;
  }
  m.pos = { ...pos };
  goHome(state, m, t);
}

// ───────────────────────────── Combates de sucesos ─────────────────────────────

function npcFleets(side: NpcSide, doctrine: Doctrine): { fleets: FleetInput[]; entries: Record<string, number>[] } {
  const fleets: FleetInput[] = [];
  const entries: Record<string, number>[] = [];
  if (count(side.ships) > 0) {
    fleets.push({ name: side.name, commander: { level: side.commander, stars: 0 }, doctrine, groups: groups(side.ships, [], side.pilots), layer: side.defenses ? 0 : undefined });
    entries.push({ ...side.ships });
  }
  if (side.defenses && count(side.defenses) > 0) {
    const defs = defenseFleets(side.defenses, { level: side.commander, stars: 0 }, doctrine, side.pilots, undefined, undefined, undefined);
    fleets.push(...defs);
    // Las defensas se reparten por capas, pero el reparto de supervivientes va por clase: una sola entrada basta.
    entries.push({ ...side.defenses });
    for (let i = 1; i < defs.length; i++) entries.push({});
  }
  return { fleets, entries };
}

function playerFleet(state: GameState, m: Mission, t: number, doctrine: Doctrine): FleetInput {
  const p = getPlanet(state, m.planetId);
  const o = m.officerId != null ? state.officers.find((x) => x.id === m.officerId) : undefined;
  const nc = officerNc(o);
  return missionFleet(state, m, p, o ? `Flota de ${o.name}` : `Flota de ${p.name}`, { level: Math.floor(nc), stars: Math.round((nc % 1) * 6) }, m.doctrine ?? doctrine, t);
}

const withDamaged = (m: Mission) => {
  const all = { ...m.ships };
  for (const d of m.damaged) all[d.id] = (all[d.id] ?? 0) + 1;
  return all;
};

/** Reparte los supervivientes de un bando entre las flotas que lo formaban (por clase, en proporción). */
function splitSide(side: SideResult, entries: Record<string, number>[]): { ships: Record<string, number>; damaged: DamagedShip[] }[] {
  const out = entries.map(() => ({ ships: {} as Record<string, number>, damaged: [] as DamagedShip[] }));
  const classes = new Set(entries.flatMap((e) => Object.keys(e)));
  for (const c of classes) {
    const total = entries.reduce((a, e) => a + (e[c] ?? 0), 0);
    const r = side.byClass[c];
    const alive = r ? r.survived + r.disabled : 0;
    const shares = entries.map((e) => (alive * (e[c] ?? 0)) / Math.max(1, total));
    const take = shares.map(Math.floor);
    let rest = alive - take.reduce((a, b) => a + b, 0);
    const order = shares.map((s, i) => [s - take[i]!, i] as const).sort((x, y) => y[0] - x[0]);
    for (const [, i] of order) {
      if (rest <= 0) break;
      take[i]!++;
      rest--;
    }
    const dmg = side.damaged.filter((d) => d.classId === c);
    let left = dmg.length;
    take.forEach((n, i) => {
      if (n <= 0) return;
      const quota = Math.min(n, left, i === take.length - 1 ? left : Math.round((dmg.length * n) / Math.max(1, alive)));
      for (let k = 0; k < quota; k++) out[i]!.damaged.push({ id: c, hull: dmg[dmg.length - left + k]!.hullFraction });
      left -= quota;
      if (n - quota > 0) out[i]!.ships[c] = n - quota;
    });
  }
  return out;
}

export interface FightSide {
  npc: NpcSide[];
  missions: Mission[];
  doctrine: Doctrine;
}

interface FightResult {
  battle: BattleResult;
  /** Supervivientes NPC por bando (naves y defensas). */
  npcA: { ships: Record<string, number> }[];
  npcB: { ships: Record<string, number> }[];
}

/** Combate entre dos bandos con flotas NPC y flotas del jugador mezcladas. Actualiza las misiones. */
/**
 * Un combate entre bandos del universo vivo (y tus flotas unidas a ellos).
 * Fase 2: sin terreno fijo, en un asedio a un cuerpo (`bodyId`) sale del
 * planeta; en el espacio, de la seguridad de la región de `coords`.
 */
export function fight(
  state: GameState, t: number, salt: number, a: FightSide, b: FightSide,
  opts: { siege?: boolean; terrainId?: string; coords?: { galaxy: number; system: number }; bodyId?: string } = {},
): FightResult {
  const build = (s: FightSide) => {
    const fleets: FleetInput[] = [];
    const entries: Record<string, number>[] = [];
    for (const m of s.missions) {
      const f = playerFleet(state, m, t, s.doctrine);
      // Fase 8: «proteger a» otra de tus flotas del mismo bando.
      if (m.fleetStance === "proteger") {
        const i = s.missions.findIndex((y) => y.id === m.escortOf);
        if (i >= 0) f.protects = i;
        else delete f.stance;
      }
      fleets.push(f);
      entries.push(withDamaged(m));
    }
    const npcIdx: [number, number][] = [];
    for (const n of s.npc) {
      const f = npcFleets(n, s.doctrine);
      npcIdx.push([entries.length, f.entries.length]);
      fleets.push(...f.fleets);
      entries.push(...f.entries);
    }
    return { fleets, entries, npcIdx };
  };
  const A = build(a);
  const B = build(b);
  const mine = a.missions.length + b.missions.length > 0;
  const battle = resolveBattle({
    attacker: { name: a.npc[0]?.name ?? "Atacante", fleets: A.fleets, bonus: a.missions.length > 0 ? playerBonus(state.research) : undefined },
    defender: { name: b.npc[0]?.name ?? "Defensor", fleets: B.fleets, bonus: b.missions.length > 0 ? playerBonus(state.research) : undefined },
    terrainId: opts.terrainId
      ?? (opts.coords ? (opts.siege && opts.bodyId ? siegeTerrainAt(state, opts.coords, opts.bodyId) : spaceTerrain(state, opts.coords, salt)) : "abierto"),
    seed: battleSeed(state, salt * 131 + (t % 7919)),
    approach: opts.siege ? SIEGE.approach : SPACE_APPROACH,
    maxRounds: opts.siege ? SIEGE.maxRounds : undefined,
    siege: opts.siege,
    layerNames: opts.siege ? SIEGE_LAYERS : undefined,
    noQuarter: a.missions.some((m) => m.noQuarter),
  });
  const apply = (s: FightSide, built: ReturnType<typeof build>, res: SideResult, enemy: SideResult, won: boolean, lost: boolean) => {
    const split = splitSide(res, built.entries);
    s.missions.forEach((m, i) => {
      burnAmmo(m, res, i);
      burnFuel(state, m, res, i, t);
      m.ships = split[i]!.ships;
      m.damaged = split[i]!.damaged;
      awardXp(state, getPlanet(state, m.planetId), res, enemy, won ? "victoria" : lost ? "derrota" : "empate", t, m.officerId);
    });
    return built.npcIdx.map(([start, n]) => {
      const ships: Record<string, number> = {};
      for (let k = start; k < start + n; k++) {
        for (const [id, x] of Object.entries(split[k]!.ships)) ships[id] = (ships[id] ?? 0) + x;
        for (const d of split[k]!.damaged) ships[d.id] = (ships[d.id] ?? 0) + 1;
      }
      return { ships };
    });
  };
  const npcA = apply(a, A, battle.atacante, battle.defensor, battle.winner === "atacante", battle.winner === "defensor");
  const npcB = apply(b, B, battle.defensor, battle.atacante, battle.winner === "defensor", battle.winner === "atacante");
  void mine;
  return { battle, npcA, npcB };
}

/** Separa naves y defensas supervivientes de un bando NPC. */
export function splitDefenses(side: NpcSide, alive: Record<string, number>): { ships: Record<string, number>; defenses: Record<string, number> } {
  const ships: Record<string, number> = {};
  const defenses: Record<string, number> = {};
  for (const [id, n] of Object.entries(alive)) {
    if (n <= 0) continue;
    if (side.defenses && side.defenses[id] !== undefined) defenses[id] = n;
    else ships[id] = n;
  }
  return { ships, defenses };
}

/**
 * Informe de un suceso. Si luchó tu flota (o te afecta), va a tus informes; si
 * fue una batalla entre NPC vista de lejos, se guarda en el propio suceso para
 * no llenar tu bandeja.
 */
function report(state: GameState, e: WorldEvent, t: number, r: Omit<BattleReport, "id" | "read" | "at">, toInbox = true) {
  if (!toInbox) {
    if (r.battle) e.battle = r.battle;
    e.note = r.note;
    return;
  }
  addReport(state, { ...r, at: t, eventId: e.id });
}

function finish(state: GameState, e: WorldEvent, t: number, outcome: string, good?: boolean) {
  if (e.done) return;
  e.done = true;
  e.doneAt = t;
  e.outcome = outcome;
  e.outcomeGood = good;
  e.nextAt = Infinity;
  pushLog(state, { at: t, type: "suceso_fin", eventId: e.id, title: e.title, outcome });
}

/** Restos de una batalla: un suceso nuevo con la chatarra (y a veces una nave rescatable). */
export function spawnDebris(state: GameState, t: number, c: WCoords, debris: { ferrita: number; silicio: number }, lostClasses: string[], salt: number, debrisGoods?: Goods) {
  if (debris.ferrita + debris.silicio < 4000) return;
  const rng = createRng(mixSeed(state.seed, 0xdeb, salt));
  if (!rng.chance(0.6)) return;
  const can = lostClasses.filter((id) => WRECKABLE.includes(id));
  const wreck = can.length > 0 && rng.chance(0.35) ? { id: can[rng.int(can.length)]!, hull: 0.12 + 0.25 * rng.next() } : undefined;
  const e = newEvent(state, "pecio", t, c, `Restos de batalla en ${systemAt(state, c).name}`,
    "La chatarra de una batalla reciente flota en el sistema. Un reciclador puede sacarla" + (wreck ? " y remolcar una nave que aún se tiene en pie." : "."),
    t + gh(state, 20 + rng.int(14)), { loot: { ferrita: Math.round(debris.ferrita), silicio: Math.round(debris.silicio), helio3: 0 }, wreck });
  // Fase 8: las placas, componentes e imanes de las naves hundidas quedan entre los restos.
  if (debrisGoods && Object.keys(debrisGoods).length > 0) e.goods = mergeGoods(salvageRoll(state, e), debrisGoods);
  worldOf(state).events.push(e);
  pushLog(state, { at: t, type: "suceso_nuevo", eventId: e.id, title: e.title });
}

export const lostOf = (res: SideResult) => Object.entries(res.byClass).filter(([, c]) => c.destroyed + c.lostInRetreat > 0).map(([id]) => id);

/** Reparte un botín entre las bodegas de las flotas (lo que no cabe se queda). */
export function shareLoot(ms: Mission[], loot: Resources, goods?: Goods): Resources {
  const got = ZERO();
  for (const m of ms) {
    let free = cargoCapacity(m.ships, m.damaged) - (m.cargo.ferrita + m.cargo.silicio + m.cargo.helio3);
    for (const r of RESOURCES) {
      const take = Math.max(0, Math.min(free, loot[r] - got[r]));
      m.cargo[r] += Math.floor(take);
      got[r] += Math.floor(take);
      free -= take;
    }
  }
  if (goods) stowGoods(ms, goods);
  return got;
}

/** Botín de bienes de una victoria: lo que llevaba el enemigo (convoy) y lo rescatado de sus restos. */
export function winGoods(ms: Mission[], enemy: SideResult, seed: number, carried?: Goods): { salvage?: Goods; salvageFound?: Goods } {
  return salvageInto(ms, mergeGoods(carried, salvageFrom(enemy, seed)));
}

export const outcomeOf = (battle: BattleResult, mySide: "atacante" | "defensor"): BattleReport["outcome"] =>
  battle.winner === mySide ? "victoria" : battle.winner === "empate" ? "empate" : "derrota";

function mark(state: GameState, t: number, c: WCoords): string {
  const sec = securityAt(state, c);
  if (sec === "sin_ley") return "";
  worldOf(state).markedUntil = t + gh(state, WORLD.markedH);
  return " La Vanguardia te ha marcado: sus patrullas no te ayudarán durante un tiempo.";
}

// ── Emboscada del jugador en el punto de paso (convoy, botín pirata, jefe de élite) ──

function ambushAtWay(state: GameState, e: WorldEvent, t: number): "none" | "won" | "lost" {
  const atk = joined(state, e, ["ataque"]);
  if (atk.length === 0) return "none";
  const pirate = e.kind !== "mercante";
  const npc: NpcSide = { name: e.kind === "mercante" ? "Convoy mercante" : e.kind === "jefe_elite" ? e.boss ?? "Jefe de élite" : "Piratas", ships: { ...e.ships! }, pilots: e.pilots ?? 1, commander: e.commander ?? 1, pirate };
  const defenders: NpcSide[] = [npc];
  const sec = securityAt(state, e.way!);
  // En zona vigilada, la Vanguardia defiende a los mercantes.
  if (e.kind === "mercante" && sec === "alta") defenders.push({ name: "Patrulla de la Vanguardia", ships: patrolShips(createRng(e.id), count(e.ships!)), pilots: 2, commander: 2, pirate: false });
  const r = fight(state, t, e.id * 3 + 1, { npc: [], missions: atk, doctrine: "asalto" }, { npc: defenders, missions: [], doctrine: e.kind === "mercante" ? "defensa" : "asalto" }, { coords: e.way! });
  const won = r.battle.winner === "atacante";
  e.ships = r.npcB[0]?.ships ?? {};
  let note = "";
  let loot: Resources | undefined;
  let bounty: number | undefined;
  let sv: { salvage?: Goods; salvageFound?: Goods } = {};
  if (won) {
    loot = shareLoot(atk, e.loot ?? ZERO());
    sv = winGoods(atk, r.battle.defensor, e.id * 31 + 7, e.goods);
    if (e.kind === "jefe_elite") {
      bounty = e.reward ?? 0;
      state.credits += bounty;
      note = `El jefe de élite ha caído. Recompensa de ${bounty.toLocaleString("es-ES")} créditos.`;
    } else if (e.kind === "mercante") note = `Convoy saqueado.${mark(state, t, e.way!)}`;
    else note = "Botín pirata recuperado.";
  } else note = "El convoy se defendió y siguió su camino.";
  report(state, e, t, {
    kind: "ataque", title: `${e.kind === "mercante" ? "Asalto al convoy" : e.kind === "jefe_elite" ? "Caza del jefe de élite" : "Intercepción pirata"} · ${e.title}`,
    playerSide: "atacante", battle: r.battle, outcome: outcomeOf(r.battle, "atacante"), loot, ...sv, bounty, note,
  });
  spawnDebris(state, t, e.way!, r.battle.debris, lostOf(r.battle.defensor), e.id, r.battle.debrisGoods);
  for (const m of atk) release(state, m, t, e.way!);
  e.joins = e.joins.filter((j) => j.role !== "ataque");
  return won || count(e.ships) === 0 ? "won" : "lost";
}

// ── Amenaza pirata contra un convoy, unos colonos o unos mineros ──

function threatHits(state: GameState, e: WorldEvent, t: number): boolean {
  const escorts = joined(state, e, ["escolta"]);
  const pos = e.kind === "mineros" ? e.coords : e.way!;
  const owner: NpcSide = { name: e.kind === "mineros" ? "Mineros" : e.kind === "colonos" ? "Colonos" : "Convoy", ships: { ...e.ships! }, pilots: e.pilots ?? 0, commander: e.commander ?? 0, pirate: false };
  const r = fight(state, t, e.id * 5 + 2, { npc: [e.threat!], missions: [], doctrine: "asalto" }, { npc: [owner], missions: escorts, doctrine: "defensa" }, { coords: pos });
  const held = r.battle.winner !== "atacante" && count(r.npcB[0]?.ships ?? {}) > 0;
  e.ships = r.npcB[0]?.ships ?? {};
  const pirates = r.npcA[0]?.ships ?? {};
  e.threat = undefined;
  e.threatAt = undefined;
  if (escorts.length > 0) {
    report(state, e, t, {
      kind: "escolta", title: `Piratas contra ${e.title}`, playerSide: "defensor", battle: r.battle, outcome: outcomeOf(r.battle, "defensor"),
      ...(held ? winGoods(escorts, r.battle.atacante, e.id * 37 + 3) : {}),
      note: held ? "Piratas rechazados: seguís adelante." : "Los piratas se impusieron. Tu escolta vuelve a la base.",
    });
  } else {
    report(state, e, t, {
      kind: "suceso", npc: true, title: `Piratas contra ${e.title}`, battle: r.battle, outcome: "informe",
      note: held ? "Se defendieron sin ayuda." : "Sin escolta, no pudieron con los piratas.",
    }, false);
  }
  spawnDebris(state, t, pos, r.battle.debris, lostOf(r.battle.defensor), e.id * 7, r.battle.debrisGoods);
  if (!held) {
    for (const m of escorts) release(state, m, t, pos);
    e.joins = [];
    // Los piratas se llevan el botín a su nido: otro suceso para interceptarlos.
    const nest = nearestNest(state, pos, 60);
    if (nest && count(pirates) > 0 && e.kind !== "mineros") {
      const side: NpcSide = { name: "Piratas", ships: pirates, pilots: 2, commander: 2, pirate: true };
      const travel = npcTravelMs(state, pirates, pos, nest.coords, 1.4);
      const loot = e.loot ?? { ferrita: 4000, silicio: 2500, helio3: 600 };
      const ev = botinEvent(state, t, nest, pos, side, loot, travel);
      worldOf(state).events.push(ev);
      pushLog(state, { at: t, type: "suceso_nuevo", eventId: ev.id, title: ev.title });
    }
    return false;
  }
  return true;
}

// ── Asaltos inmediatos (saquear mineros, romper un bloqueo) ──

function assault(state: GameState, e: WorldEvent, m: Mission, t: number) {
  const npc: NpcSide = { name: e.kind === "bloqueo" ? "Flota del bloqueo" : "Mineros", ships: { ...e.ships! }, pilots: e.pilots ?? 0, commander: e.commander ?? 0, pirate: e.kind === "bloqueo" };
  const defenders = [npc, ...joined(state, e, ["escolta"]).length > 0 ? [] : []];
  const escorts = joined(state, e, ["escolta"]);
  // Fase 8B: las flotas de la misma fuerza de tarea que llegan a la vez atacan juntas.
  const team = [m, ...jointPartners(state, m, t)];
  const r = fight(state, t, e.id * 11 + m.id, { npc: [], missions: team, doctrine: m.doctrine ?? "asalto" }, { npc: defenders, missions: escorts, doctrine: "defensa" }, { coords: e.coords });
  const won = r.battle.winner === "atacante";
  e.ships = r.npcB[0]?.ships ?? {};
  let note = "";
  let loot: Resources | undefined;
  let bounty: number | undefined;
  const sv = won ? winGoods(team, r.battle.defensor, e.id * 41 + m.id) : {};
  if (won && e.kind === "bloqueo") {
    bounty = e.reward ?? 0;
    state.credits += bounty;
    note = `Bloqueo roto: ${e.placeName} vuelve a comerciar. El mercado te paga ${bounty.toLocaleString("es-ES")} créditos.`;
    finish(state, e, t, "Bloqueo roto por tu flota", true);
  } else if (won) {
    loot = shareLoot(team, e.loot ?? ZERO());
    note = `Mena saqueada.${mark(state, t, e.coords)}`;
    finish(state, e, t, "Saqueados por tu flota", false);
    for (const x of escorts) release(state, x, t, e.coords);
  } else note = "No pudiste con ellos.";
  report(state, e, t, {
    kind: "ataque", title: `${e.kind === "bloqueo" ? "Romper el bloqueo" : "Saqueo a mineros"} · ${e.placeName}`, playerSide: "atacante",
    battle: r.battle, outcome: outcomeOf(r.battle, "atacante"), loot, ...sv, bounty, note,
    fleetNames: team.length > 1 ? team.map((x) => missionFleetName(state, x)) : undefined,
  });
  spawnDebris(state, t, e.coords, r.battle.debris, lostOf(r.battle.defensor), e.id * 13 + m.id, r.battle.debrisGoods);
  closeTeam(state, team, t);
}

// ── Rescate de restos ──

/** Hélix, munición y piezas que quedan entre la chatarra de unos restos. */
function salvageRoll(state: GameState, e: WorldEvent): Goods {
  const loot = e.loot ?? ZERO();
  const rng = createRng(mixSeed(state.seed, 0x5a1, e.id));
  const total = loot.ferrita + loot.silicio;
  const k = () => 0.6 + 0.8 * rng.next();
  return { helix: Math.floor((total / 40) * k()), municion: Math.floor((total / 60) * k()), componentes: Math.floor((total / 150) * k()), aleaciones: Math.floor((total / 90) * k()) };
}

function rescue(state: GameState, e: WorldEvent, m: Mission, t: number) {
  const loot = e.loot ?? ZERO();
  // Entre la chatarra quedan tanques de hélix, munición y piezas: se generan al llegar el primer reciclador.
  if (!e.goods) e.goods = salvageRoll(state, e);
  const got = shareLoot([m], loot);
  for (const r of RESOURCES) loot[r] = Math.max(0, loot[r] - got[r]);
  const found = { ...e.goods };
  const took = stowGoods([m], e.goods);
  for (const [g, n] of Object.entries(took) as [GoodId, number][]) e.goods[g] = Math.max(0, (e.goods[g] ?? 0) - n);
  const salvage = Object.keys(took).length > 0 ? took : undefined;
  const salvageFound = Object.values(found).some((n) => (n ?? 0) > 0) ? found : undefined;
  let note = "";
  if (e.wreck) {
    m.damaged.push({ id: e.wreck.id, hull: e.wreck.hull });
    note = ` Los recicladores remolcan una ${e.wreck.id.replace(/_/g, " ")} con el ${Math.round(e.wreck.hull * 100)} % de casco: repárala en el astillero.`;
    e.wreck = undefined;
  }
  const left = loot.ferrita + loot.silicio + loot.helio3;
  report(state, e, t, {
    kind: "reciclaje", title: `Rescate en ${e.placeName}`, outcome: "informe", collected: { ferrita: got.ferrita, silicio: got.silicio }, salvage, salvageFound,
    note: (left > 0 ? `Quedan ${left.toLocaleString("es-ES")} de chatarra.` : "No queda nada.") + note,
  });
  if (left <= 0) finish(state, e, t, "Restos recogidos por tus recicladores", true);
}

// ───────────────────────────── Paso de cada suceso ─────────────────────────────

function stepTravel(state: GameState, e: WorldEvent, t: number) {
  // Etapa 0: salida (los escoltas se unen al convoy).
  if (e.stage === 0) {
    e.stage = 1;
    for (const m of joined(state, e, ["escolta"])) m.pos = { ...e.from! };
    e.nextAt = e.kind === "mercante" ? e.wayAt! : Math.min(e.threatAt ?? Infinity, e.arriveAt!);
    return;
  }
  if (e.stage === 1 && e.kind === "mercante" && t >= e.wayAt!) {
    e.stage = 2;
    const r = ambushAtWay(state, e, t);
    if (r === "won" && count(e.ships ?? {}) === 0) {
      for (const m of joined(state, e, ["escolta"])) release(state, m, t, e.way!);
      return finish(state, e, t, "Convoy destruido en un asalto", false);
    }
    e.nextAt = Math.min(e.threatAt ?? Infinity, e.arriveAt!);
    return;
  }
  if (e.threatAt != null && t >= e.threatAt && e.threat) {
    if (!threatHits(state, e, t)) return finish(state, e, t, e.kind === "colonos" ? "Los piratas acabaron con los colonos" : "Los piratas asaltaron el convoy", false);
    e.nextAt = e.arriveAt!;
    return;
  }
  // Llegada.
  const escorts = joined(state, e, ["escolta"]);
  let text = e.kind === "colonos" ? "Los colonos llegaron" : "El convoy llegó a su destino";
  if (e.kind === "colonos" && e.colony && e.newCiv) {
    const w = worldOf(state);
    if (w.worlds.length < DIPLO.maxWorlds) {
      const kinds = ["minera", "agricola", "comercial", "industrial"] as const;
      const nw = makeNpcWorld(freshWorldId(state), e.colony.name, e.newCiv, kinds[e.id % kinds.length]!, { ...e.coords }, 1, t, state.speed);
      w.worlds.push(nw);
      onCivArrived(state, e.newCiv, nw, t);
      text = `${e.newCiv} funda su primer mundo: ${nw.name}`;
    }
  } else if (e.kind === "colonos" && e.colony && e.worldId) {
    const w = worldOf(state);
    const parent = w.worlds.find((x) => x.id === e.worldId);
    if (parent && w.worlds.length < DIPLO.maxWorlds) {
      const kinds = ["minera", "agricola", "comercial", "industrial"] as const;
      const nw = makeNpcWorld(freshWorldId(state), e.colony.name, parent.group, kinds[e.id % kinds.length]!, { ...e.coords }, 1, t, state.speed, parent.id);
      w.worlds.push(nw);
      text = `Fundaron ${nw.name} (${parent.group})`;
    }
  }
  if (escorts.length > 0 && e.reward) {
    state.credits += e.reward;
    // El pago en bienes (hélix de las cisternas) lo entregan en el planeta de donde salió la escolta.
    let paid = "";
    const home = state.planets.find((p) => p.id === escorts[0]!.planetId);
    if (home && e.rewardGoods) {
      for (const [g, n] of Object.entries(e.rewardGoods) as [GoodId, number][]) if (n > 0) addStock(home, g, n);
      paid = ` y ${Object.entries(e.rewardGoods).map(([g, n]) => `${Math.round(n as number).toLocaleString("es-ES")} de ${g === "helix" ? "hélix" : g}`).join(", ")} que dejan en ${home.name}`;
    }
    report(state, e, t, {
      kind: "escolta", title: `Escolta cumplida · ${e.title}`, outcome: "victoria", bounty: e.reward, received: home && e.rewardGoods ? { ...e.rewardGoods } : undefined,
      note: `${text}. Te pagan ${e.reward.toLocaleString("es-ES")} créditos${paid}. Tu flota vuelve a la base desde ${e.placeName}.`,
    });
  }
  for (const m of escorts) release(state, m, t, e.coords);
  finish(state, e, t, escorts.length > 0 ? `${text} con tu escolta` : text, true);
}

function stepBotin(state: GameState, e: WorldEvent, t: number) {
  if (e.stage === 0) {
    e.stage = 1;
    const r = ambushAtWay(state, e, t);
    if (r === "won") return finish(state, e, t, "Interceptado por tu flota", true);
    e.nextAt = e.arriveAt!;
    return;
  }
  const nest = state.nests.find((n) => n.id === e.nestId);
  if (nest && nest.destroyedAt === null) {
    for (const r of RESOURCES) nest.loot[r] += e.loot?.[r] ?? 0;
    for (const [id, n] of Object.entries(e.ships ?? {})) nest.ships[id] = (nest.ships[id] ?? 0) + n;
  }
  finish(state, e, t, "Llegó al nido con el botín", false);
}

function stepElite(state: GameState, e: WorldEvent, t: number) {
  const nest = state.nests.find((n) => n.id === e.nestId);
  if (e.stage === 0) {
    e.stage = 1;
    const r = ambushAtWay(state, e, t);
    if (r === "won") return finish(state, e, t, "Cazado en ruta por tu flota", true);
    e.nextAt = e.arriveAt!;
    return;
  }
  if (e.stage === 1) {
    e.stage = 2;
    if (!nest || nest.destroyedAt !== null) return finish(state, e, t, "Su nido ya no existía: se fue", false);
    nest.elite = { eventId: e.id, ships: { ...e.ships! } };
    for (const [id, n] of Object.entries(e.ships ?? {})) nest.ships[id] = (nest.ships[id] ?? 0) + n;
    e.nextAt = e.endAt;
    return;
  }
  // Se va: se lleva sus naves (las que queden).
  if (nest?.elite?.eventId === e.id) {
    for (const [id, n] of Object.entries(nest.elite.ships)) {
      const k = Math.min(n, nest.ships[id] ?? 0);
      nest.ships[id] = (nest.ships[id] ?? 0) - k;
      if (nest.ships[id]! <= 0) delete nest.ships[id];
    }
    nest.elite = undefined;
  }
  finish(state, e, t, "Se marchó sin que nadie lo cazara", false);
}

function stepMineros(state: GameState, e: WorldEvent, t: number) {
  if (e.threat && e.threatAt != null && t >= e.threatAt) {
    if (!threatHits(state, e, t)) return finish(state, e, t, "Los piratas los asaltaron", false);
    e.nextAt = e.endAt;
    return;
  }
  if (t < e.endAt) {
    e.nextAt = e.threat && e.threatAt != null ? e.threatAt : e.endAt;
    return;
  }
  const guards = joined(state, e, ["escolta"]);
  if (guards.length > 0 && e.reward) {
    state.credits += e.reward;
    report(state, e, t, {
      kind: "escolta", title: `Protección cumplida · ${e.title}`, outcome: "victoria", bounty: e.reward,
      note: `Los mineros terminan y te pagan ${e.reward.toLocaleString("es-ES")} créditos.`,
    });
  }
  for (const m of guards) release(state, m, t, e.coords);
  finish(state, e, t, guards.length > 0 ? "Terminaron con tu protección" : "Terminaron y se fueron", true);
}

function stepBatalla(state: GameState, e: WorldEvent, t: number) {
  const [sa, sb] = e.sides!;
  const nest = sa.nestId ? state.nests.find((n) => n.id === sa.nestId) : undefined;
  const world = sb.worldId ? worldOf(state).worlds.find((w) => w.id === sb.worldId) : undefined;
  // Los piratas de un nido salen con lo que tenga ahora (si fue destruido, no hay batalla).
  if (nest && (nest.destroyedAt !== null || count(nest.ships) === 0)) return finish(state, e, t, "Los piratas no llegaron a salir", true);
  if (nest) sa.ships = Object.fromEntries(Object.entries(sa.ships).map(([id, n]) => [id, Math.min(n, nest.ships[id] ?? 0)]).filter(([, n]) => (n as number) > 0));
  if (world) {
    sb.ships = { ...world.ships };
    sb.defenses = { ...world.defenses };
  }
  const ma = joined(state, e, ["a"]);
  const mb = joined(state, e, ["b"]);
  const r = fight(state, t, e.id * 17 + 3, { npc: [sa], missions: ma, doctrine: "asalto" }, { npc: [sb], missions: mb, doctrine: "defensa" }, {
    siege: !!world, coords: world?.coords ?? e.coords, bodyId: world ? `p${world.coords.position}` : undefined,
  });
  const aWon = r.battle.winner === "atacante";
  const aAlive = r.npcA[0]?.ships ?? {};
  if (nest) for (const [id, n] of Object.entries(sa.ships)) {
    const lost = n - (aAlive[id] ?? 0);
    nest.ships[id] = Math.max(0, (nest.ships[id] ?? 0) - lost);
    if (nest.ships[id] === 0) delete nest.ships[id];
  }
  let text = "";
  if (world) {
    const after = splitDefenses(sb, r.npcB[0]?.ships ?? {});
    world.ships = after.ships;
    // Las defensas se reconstruyen con el tiempo: se quedan como estaban.
    if (aWon) {
      world.level = Math.max(1, world.level - 1);
      world.raidedUntil = t + gh(state, 48);
      if (nest) for (const r2 of RESOURCES) nest.loot[r2] += 2000 * world.level;
      text = `${world.name} fue saqueado y pierde un nivel`;
    } else text = `${world.name} rechazó a los piratas`;
  } else text = aWon ? `Ganaron ${sa.name}` : `Ganó ${sb.name}`;
  if (e.civWar && world) {
    const extra = onCivBattle(state, e.civWar, aWon, world, aAlive, ma.length > 0 ? "a" : mb.length > 0 ? "b" : null, t, e.id);
    if (extra) text += `. ${extra}`;
  }
  const mine = ma.length + mb.length > 0;
  let bounty: number | undefined;
  let loot: Resources | undefined;
  let note = text + ".";
  if (mb.length > 0 && !aWon && r.battle.winner === "defensor") {
    bounty = e.reward ?? 0;
    state.credits += bounty;
    note += ` Te pagan ${bounty.toLocaleString("es-ES")} créditos por la ayuda.`;
  }
  if (ma.length > 0 && aWon) {
    loot = shareLoot(ma, e.loot ?? { ferrita: 3000 * (world?.level ?? 1), silicio: 2000 * (world?.level ?? 1), helio3: 500 });
    note += ` Te llevas parte del botín.${mark(state, t, e.coords)}`;
  }
  // Quien gana con tu ayuda rescata algo de los restos del vencido.
  const sv = ma.length > 0 && aWon ? winGoods(ma, r.battle.defensor, e.id * 43 + 1)
    : mb.length > 0 && r.battle.winner === "defensor" ? winGoods(mb, r.battle.atacante, e.id * 43 + 2) : {};
  report(state, e, t, {
    kind: mine ? "ataque" : "suceso", npc: !mine, title: e.title, playerSide: ma.length > 0 ? "atacante" : mb.length > 0 ? "defensor" : undefined,
    battle: r.battle, outcome: ma.length > 0 ? outcomeOf(r.battle, "atacante") : mb.length > 0 ? outcomeOf(r.battle, "defensor") : "informe", loot, ...sv, bounty, note,
  }, mine);
  spawnDebris(state, t, e.coords, r.battle.debris, [...lostOf(r.battle.atacante), ...lostOf(r.battle.defensor)], e.id * 19, r.battle.debrisGoods);
  for (const m of [...ma, ...mb]) release(state, m, t, e.coords);
  finish(state, e, t, text, mb.length > 0 ? !aWon : ma.length > 0 ? aWon : !aWon);
}

function stepGuerra(state: GameState, e: WorldEvent, t: number) {
  const [a, b] = (e.nestIds ?? []).map((id) => state.nests.find((n) => n.id === id));
  if (!a || !b || a.destroyedAt !== null || b.destroyedAt !== null || count(a.ships) === 0) return finish(state, e, t, "La guerra no llegó a estallar", true);
  const ta = PIRATE_TIERS[a.tier - 1]!;
  const tb = PIRATE_TIERS[b.tier - 1]!;
  const sa: NpcSide = { name: a.name, ships: scaleShips(a.ships, 0.7), pilots: ta.pilots, commander: ta.commander, pirate: true, nestId: a.id };
  const sb: NpcSide = { name: b.name, ships: { ...b.ships }, defenses: { ...b.defenses }, pilots: tb.pilots, commander: tb.commander, pirate: true, nestId: b.id };
  const r = fight(state, t, e.id * 23 + 5, { npc: [sa], missions: [], doctrine: "asalto" }, { npc: [sb], missions: [], doctrine: "defensa" }, { siege: true, terrainId: b.terrainId });
  const aliveA = r.npcA[0]?.ships ?? {};
  for (const [id, n] of Object.entries(sa.ships)) {
    a.ships[id] = Math.max(0, (a.ships[id] ?? 0) - (n - (aliveA[id] ?? 0)));
    if (!a.ships[id]) delete a.ships[id];
  }
  const after = splitDefenses(sb, r.npcB[0]?.ships ?? {});
  b.ships = after.ships;
  b.defenses = { ...b.defenses, ...after.defenses };
  const aWon = r.battle.winner === "atacante";
  const winner = aWon ? a : b;
  const loser = aWon ? b : a;
  for (const res of RESOURCES) {
    const take = Math.floor(loser.loot[res] * 0.3);
    loser.loot[res] -= take;
    winner.loot[res] += take;
  }
  loser.weakUntil = t + gh(state, 24);
  b.debris.ferrita += r.battle.debris.ferrita;
  b.debris.silicio += r.battle.debris.silicio;
  addDebrisGoods(b, r.battle.debrisGoods);
  const known = (n: PirateNest) => (nestVisible(state, n) ? n.name : "una banda sin identificar");
  const text = `Ganó ${known(winner)}; ${known(loser)} queda débil`;
  report(state, e, t, { kind: "suceso", npc: true, title: e.title, battle: r.battle, outcome: "informe", note: `${text} unas horas. Deja escombros en el nido atacado.`, nestId: b.id }, false);
  finish(state, e, t, text, true);
}

function stepPatrulla(state: GameState, e: WorldEvent, t: number) {
  const patrol: NpcSide = { name: "Patrulla de la Vanguardia", ships: { ...e.ships! }, pilots: e.pilots ?? 2, commander: e.commander ?? 2, pirate: false };
  if (e.raidId != null) {
    // Intercepta una incursión de camino a tu planeta.
    const raid = state.raids.find((r) => r.id === e.raidId);
    if (!raid) return finish(state, e, t, "La incursión ya había pasado", true);
    const nest = state.nests.find((n) => n.id === raid.nestId);
    const tier = PIRATE_TIERS[(nest?.tier ?? 1) - 1]!;
    const pirates: NpcSide = { name: nest ? `Incursión de ${nest.name}` : "Incursión", ships: { ...raid.ships }, pilots: tier.pilots, commander: tier.commander, pirate: true };
    const r = fight(state, t, e.id * 29 + 7, { npc: [patrol], missions: [], doctrine: "asalto" }, { npc: [pirates], missions: [], doctrine: "asalto" }, { coords: e.coords });
    const left = r.npcB[0]?.ships ?? {};
    const before = count(raid.ships);
    const p = state.planets.find((x) => x.id === raid.planetId);
    let text: string;
    // Interceptada: si la patrulla gana o los piratas se retiran, la incursión no llega; lo que queda vuelve a su nido.
    const stopped = count(left) === 0 || r.battle.winner === "atacante" || r.battle.defensor.retreated;
    if (stopped) {
      state.raids.splice(state.raids.indexOf(raid), 1);
      if (nest && nest.destroyedAt === null) for (const [id, n] of Object.entries(left)) nest.ships[id] = (nest.ships[id] ?? 0) + n;
      onRaidResolved(state, raid, "victoria", undefined);
      text = count(left) === 0
        ? `La Vanguardia destruyó la incursión antes de que llegara a ${p?.name ?? "tu planeta"}`
        : `La Vanguardia cortó la incursión: ${count(left)} de ${before} naves vuelven a su nido y no llegarán a ${p?.name ?? "tu planeta"}`;
    } else {
      raid.ships = left;
      text = `La patrulla no pudo con la incursión: siguen ${count(left)} de ${before} naves hacia ${p?.name ?? "tu planeta"}`;
    }
    report(state, e, t, { kind: "suceso", npc: true, title: e.title, battle: r.battle, outcome: "informe", note: `${text}.`, nestId: nest?.id });
    return finish(state, e, t, text, true);
  }
  const nest = state.nests.find((n) => n.id === e.nestId);
  if (!nest || nest.destroyedAt !== null) return finish(state, e, t, "El nido ya no estaba", true);
  const tier = PIRATE_TIERS[nest.tier - 1]!;
  const ns: NpcSide = { name: nest.name, ships: { ...nest.ships }, defenses: { ...nest.defenses }, pilots: tier.pilots, commander: tier.commander, pirate: true, nestId: nest.id };
  const r = fight(state, t, e.id * 31 + 9, { npc: [patrol], missions: [], doctrine: "asalto" }, { npc: [ns], missions: [], doctrine: "defensa" }, { siege: true, terrainId: nest.terrainId });
  const after = splitDefenses(ns, r.npcB[0]?.ships ?? {});
  nest.ships = after.ships;
  nest.defenses = { ...nest.defenses, ...after.defenses };
  nest.debris.ferrita += r.battle.debris.ferrita;
  nest.debris.silicio += r.battle.debris.silicio;
  addDebrisGoods(nest, r.battle.debrisGoods);
  const won = r.battle.winner === "atacante";
  if (won) nest.weakUntil = t + gh(state, 24);
  const name = nestVisible(state, nest) ? nest.name : "el nido";
  const text = won ? `La patrulla barrió la flota de ${name}` : `${name} rechazó a la patrulla`;
  report(state, e, t, { kind: "suceso", npc: true, title: e.title, battle: r.battle, outcome: "informe", note: `${text}. Quedan escombros en el nido.`, nestId: nest.id }, false);
  finish(state, e, t, text, won);
}

function stepSenales(state: GameState, e: WorldEvent, t: number) {
  const nest = state.nests.find((n) => n.id === e.nestId);
  if (!nest || nest.destroyedAt !== null || nest.gone) return finish(state, e, t, "La banda no llegó a instalarse", true);
  const base = nestBase(nest.tier, nest.type ?? "saqueadores");
  for (const [id, n] of Object.entries(base.ships)) nest.ships[id] = Math.max(nest.ships[id] ?? 0, n);
  nest.defenses = { ...base.defenses, ...nest.defenses };
  nest.foundingUntil = undefined;
  finish(state, e, t, `${nest.name} ya está instalado`, false);
}

function stepGran(state: GameState, e: WorldEvent, t: number) {
  if (e.stage === 0) {
    e.stage = 1;
    const p = state.planets.find((x) => x.id === e.planetId);
    const nests = (e.nestIds ?? []).map((id) => state.nests.find((n) => n.id === id)).filter((n): n is PirateNest => !!n && n.destroyedAt === null);
    if (!p || nests.length === 0) return finish(state, e, t, "La alianza pirata se deshizo antes de salir", true);
    const legs = nests.map((n) => {
      const ships: Record<string, number> = {};
      for (const [id, x] of Object.entries(n.ships)) {
        const k = Math.floor(x * 0.6);
        if (k > 0) ships[id] = k;
      }
      return { n, ships, travel: count(ships) > 0 ? travelTimeMs(distance(n.coords, p.coords), fleetSpeed(ships), state.speed) : 0 };
    }).filter((l) => count(l.ships) > 0);
    if (legs.length === 0) return finish(state, e, t, "Los nidos no tenían naves para salir", true);
    const arriveAt = t + Math.max(...legs.map((l) => l.travel));
    for (const l of legs) {
      for (const [id, x] of Object.entries(l.ships)) {
        l.n.ships[id] = (l.n.ships[id] ?? 0) - x;
        if (l.n.ships[id]! <= 0) delete l.n.ships[id];
      }
      const objective: AttackObjective = l.n.type === "corsarios" ? "destruir_defensas" : l.n.type === "senor_guerra" ? "bombardeo" : "saqueo";
      const launchAt = Math.max(t, arriveAt - l.travel);
      const raid: Raid = { id: state.nextId++, nestId: l.n.id, planetId: p.id, ships: l.ships, launchAt, arriveAt, objective, grandId: e.id, detectedAt: launchAt, intelLevel: 0 };
      state.raids.push(raid);
      stampDetection(state, raid, l.n.name);
    }
    startPirateCalm(state, arriveAt, createRng(mixSeed(state.seed, 0xca1, e.id)).next());
    e.arriveAt = arriveAt;
    e.nestIds = legs.map((l) => l.n.id);
    e.nextAt = Infinity;
    return;
  }
}

/** Avanza un suceso en su próximo instante. */
function step(state: GameState, e: WorldEvent, t: number) {
  switch (e.kind) {
    case "mercante":
    case "colonos":
      return stepTravel(state, e, t);
    case "botin_pirata":
      return stepBotin(state, e, t);
    case "jefe_elite":
      return stepElite(state, e, t);
    case "mineros":
      return stepMineros(state, e, t);
    case "batalla":
      return stepBatalla(state, e, t);
    case "guerra_piratas":
      return stepGuerra(state, e, t);
    case "patrulla":
      return stepPatrulla(state, e, t);
    case "senales":
      return stepSenales(state, e, t);
    case "gran_incursion":
      return stepGran(state, e, t);
    case "mercader":
      return finish(state, e, t, "El mercader se fue", true);
    case "reparacion":
      if (e.acceptedAt != null) {
        state.credits += e.reward ?? 0;
        report(state, e, t, { kind: "suceso", title: `Reparación terminada · ${e.title}`, outcome: "victoria", bounty: e.reward, note: `La nave sale reparada y te paga ${(e.reward ?? 0).toLocaleString("es-ES")} créditos.` });
        return finish(state, e, t, "Reparada en tu dique", true);
      }
      return finish(state, e, t, "Se fue a buscar otro dique", false);
    case "pecio":
    case "bloqueo":
      for (const m of joined(state, e, ["escolta", "ataque", "rescate"])) release(state, m, t, e.coords);
      return finish(state, e, t, e.kind === "bloqueo" ? "Los piratas levantaron el bloqueo" : "Los restos se dispersaron", e.kind === "pecio");
  }
}

// ───────────────────────────── Ganchos del resto del motor ─────────────────────────────

/** Ataque del jugador a un nido: cautivos, jefes de élite, «Se busca», grandes incursiones y nidos en montaje. */
export function onNestBattle(state: GameState, nest: PirateNest, won: boolean, objective: AttackObjective, t: number, m: Mission): { bounty: number; notes: string[] } {
  const out = { bounty: 0, notes: [] as string[] };
  if (!won || !state.world) return out;
  const w = state.world;
  for (const c of [...w.captives]) {
    if (c.nestId !== nest.id) continue;
    w.captives.splice(w.captives.indexOf(c), 1);
    c.officer.planetId = m.planetId;
    c.officer.missionId = null;
    state.officers.push(c.officer);
    out.notes.push(`Rescataste a ${c.officer.name}, que estaba cautivo en el nido.`);
    pushLog(state, { at: t, type: "rescate", name: c.officer.name });
  }
  if (nest.elite) {
    const e = eventById(state, nest.elite.eventId);
    nest.elite = undefined;
    if (e && !e.done) {
      out.bounty += e.reward ?? 0;
      out.notes.push(`El jefe de élite que reforzaba el nido ha caído: ${(e.reward ?? 0).toLocaleString("es-ES")} créditos.`);
      finish(state, e, t, "Cayó en el asalto a su nido", true);
    }
  }
  if (objective === "destruccion_total" && (nest.wanted ?? 0) > 0) {
    out.bounty += nest.wanted!;
    out.notes.push(`Cobras el cartel «Se busca» de ${nest.boss ?? nest.name}: ${nest.wanted!.toLocaleString("es-ES")} créditos.`);
    nest.wanted = 0;
  }
  for (const e of w.events) {
    if (e.done) continue;
    if (e.kind === "gran_incursion" && e.stage === 0 && e.nestIds?.includes(nest.id)) {
      e.nestIds = e.nestIds.filter((x) => x !== nest.id);
      out.notes.push(`${nest.name} se retira de la gran incursión.`);
      if (e.nestIds.length === 0) finish(state, e, t, "Desbarataste la alianza pirata antes de que saliera", true);
    }
    if (e.kind === "senales" && e.nestId === nest.id && objective === "destruccion_total") finish(state, e, t, "Expulsaste a la banda antes de que se instalara", true);
  }
  return out;
}

/** Una incursión sale hacia uno de tus planetas: en zona vigilada, la Vanguardia puede cortarle el paso. */
export function onRaidLaunched(state: GameState, raid: Raid) {
  const w = state.world;
  if (!w || w.off || raid.grandId != null) return;
  if (w.markedUntil && w.markedUntil > raid.launchAt) return;
  const p = state.planets.find((x) => x.id === raid.planetId);
  const nest = state.nests.find((n) => n.id === raid.nestId);
  if (!p || !nest) return;
  const sec = securityAt(state, p.coords);
  const rng = createRng(mixSeed(state.seed, 0x9a7, raid.id));
  if (!rng.chance(WORLD.patrolIntercept[sec])) return;
  const wayAt = raid.launchAt + (raid.arriveAt - raid.launchAt) * 0.55;
  const e = newEvent(state, "patrulla", raid.launchAt, midway(nest.coords, p.coords), `La Vanguardia sale al paso de ${nest.name}`,
    `Una patrulla intenta cortar la incursión que va hacia ${p.name}.`, wayAt, {
      from: p.coords, fromName: p.name, departAt: raid.launchAt, arriveAt: wayAt, ships: patrolShips(rng, count(raid.ships)), pilots: 2, commander: 2,
      raidId: raid.id, nestId: nest.id, planetId: p.id, nextAt: wayAt,
    });
  w.events.push(e);
  pushLog(state, { at: raid.launchAt, type: "suceso_nuevo", eventId: e.id, title: e.title });
}

/** Una incursión terminó: el cartel de su jefe sube si te hizo daño; las grandes incursiones hacen balance. */
export function onRaidResolved(state: GameState, raid: Raid, outcome: BattleReport["outcome"], loot: Resources | undefined) {
  const nest = state.nests.find((n) => n.id === raid.nestId);
  if (nest && outcome !== "victoria") {
    const value = loot ? loot.ferrita + loot.silicio + loot.helio3 : 0;
    nest.wanted = (nest.wanted ?? 0) + Math.round(PIRATE_TIERS[nest.tier - 1]!.bounty * 0.2 + value * 0.05);
  }
  if (raid.grandId == null || !state.world) return;
  const e = eventById(state, raid.grandId);
  if (!e || e.done) return;
  if (outcome === "derrota") e.lost = true;
  if (state.raids.some((r) => r.grandId === e.id)) return;
  const t = raid.arriveAt;
  if (e.lost) {
    for (const id of e.nestIds ?? []) {
      const n = state.nests.find((x) => x.id === id);
      if (!n || n.destroyedAt !== null || n.tier >= PIRATE_TIERS.length) continue;
      n.tier++;
      const tier = PIRATE_TIERS[n.tier - 1]!;
      n.name = `${tier.name} de ${n.boss ?? n.name}`;
      const base = nestBase(n.tier, n.type ?? "saqueadores");
      for (const [sid, x] of Object.entries(base.defenses)) n.defenses[sid] = Math.max(n.defenses[sid] ?? 0, x);
    }
    finish(state, e, t, "La gran incursión salió bien para los piratas: sus nidos suben de nivel", false);
  } else finish(state, e, t, "Resististe la gran incursión", true);
}

/** Probabilidad de emboscada a un transporte o despliegue que llega a unas coordenadas. */
export function convoyAmbushCheck(state: GameState, to: Coords, escorts: number): number {
  return convoyRisk(state, to, to, escorts);
}

/**
 * Fase 9: riesgo de emboscada pirata de un tramo (origen → destino).
 * - La seguridad del tramo es la peor de las tres regiones que cruza: el origen,
 *   el destino y el punto medio.
 * - Cada nido activo a pocos sistemas del tramo la sube un 50 % (hasta el doble y medio).
 * - En la tierra de nadie (galaxia 5) el riesgo es el doble.
 * - La escolta la baja poco a poco: con 2 puntos de escolta (dos fragatas) a la
 *   mitad, con 6 a la cuarta parte, nunca por debajo de la décima parte.
 * - Cada civilización en guerra contigo con un mundo en alguna de las dos
 *   galaxias cuenta como un nido más.
 */
export const ROUTE_RISK = { nestGap: 4, perNest: 0.5, maxNests: 3, escortHalf: 2, escortFloor: 0.1, max: 0.6 };

export function convoyRiskParts(state: GameState, from: Coords, to: Coords, escorts: number): { base: number; security: Security; nests: number; enemies: string[]; escort: number; chance: number } {
  const mid: Coords = from.galaxy === to.galaxy ? { galaxy: to.galaxy, system: Math.round((from.system + to.system) / 2), position: 1 } : to;
  const ORDER: Security[] = ["alta", "baja", "sin_ley"];
  const security = [from, mid, to].map((c) => securityAt(state, c)).reduce((a, x) => (ORDER.indexOf(x) > ORDER.indexOf(a) ? x : a), "alta" as Security);
  const lo = Math.min(from.system, to.system) - ROUTE_RISK.nestGap;
  const hi = Math.max(from.system, to.system) + ROUTE_RISK.nestGap;
  const nests = activeNests(state).filter((n) => (n.coords.galaxy === from.galaxy || n.coords.galaxy === to.galaxy) && n.coords.system >= lo && n.coords.system <= hi).length;
  const enemies = (state.world?.diplomacy?.civs ?? [])
    .filter((c) => c.war && !c.gone && state.world.worlds.some((w) => w.group === c.name && (w.coords.galaxy === from.galaxy || w.coords.galaxy === to.galaxy)))
    .map((c) => c.name);
  const home = homePlanet(state).coords;
  const base = WORLD.convoyAmbush[security] * (inNeutralZone(from.galaxy, home) || inNeutralZone(to.galaxy, home) ? NEUTRAL.ambushK : 1);
  const escort = escorts <= 0 ? 1 : Math.max(ROUTE_RISK.escortFloor, 1 / (1 + escorts / ROUTE_RISK.escortHalf));
  const chance = Math.min(ROUTE_RISK.max, base * (1 + ROUTE_RISK.perNest * Math.min(ROUTE_RISK.maxNests, nests + enemies.length)) * escort);
  return { base, security, nests, enemies, escort, chance };
}

export const convoyRisk = (state: GameState, from: Coords, to: Coords, escorts: number) => convoyRiskParts(state, from, to, escorts).chance;

/** Bloqueo activo de un mercado (o nada). */
export function stationBlockade(state: GameState, stationId: string): WorldEvent | undefined {
  return state.world?.events.find((e) => !e.done && e.kind === "bloqueo" && e.stationId === stationId);
}

// ───────────────────────────── Órdenes del jugador ─────────────────────────────

/** Compra al mercader ambulante: se paga con créditos y llega al planeta donde amarró. */
export function buyFromMerchant(state: GameState, eventId: number, index: number, qty: number, nowMs: number): Check<number> {
  advance(state, nowMs);
  const e = eventById(state, eventId);
  if (!e || e.done || e.kind !== "mercader") return { ok: false, reason: "El mercader ya se fue" };
  const o = e.offers?.[index];
  const n = Math.floor(qty);
  if (!o || n <= 0) return { ok: false, reason: "Cantidad no válida" };
  if (n > o.qty) return { ok: false, reason: `Solo le quedan ${o.qty}` };
  const cost = Math.ceil(n * o.price);
  if (state.credits + 1e-9 < cost) return { ok: false, reason: `Faltan ${Math.ceil(cost - state.credits).toLocaleString("es-ES")} créditos` };
  const p = state.planets.find((x) => x.id === e.planetId) ?? homePlanet(state);
  state.credits -= cost;
  o.qty -= n;
  addStock(p, o.item, n);
  return { ok: true, value: cost };
}

/** Acepta la petición de reparación en tu dique lunar. */
export function acceptRepair(state: GameState, eventId: number, nowMs: number): Check<null> {
  advance(state, nowMs);
  const e = eventById(state, eventId);
  if (!e || e.done || e.kind !== "reparacion") return { ok: false, reason: "La petición ya no está" };
  if (e.acceptedAt != null) return { ok: false, reason: "Ya la aceptaste" };
  const moon = state.planets.find((p) => p.id === e.planetId);
  if (!moon || (moon.buildings.dique_lunar ?? 0) < 1) return { ok: false, reason: "Hace falta un dique lunar" };
  e.acceptedAt = state.now;
  e.endAt = state.now + gh(state, 6 + (e.id % 5));
  e.nextAt = e.endAt;
  return { ok: true, value: null };
}

/** Paga el rescate de un oficial cautivo. */
export function payRansom(state: GameState, officerId: number, nowMs: number): Check<null> {
  advance(state, nowMs);
  const w = worldOf(state);
  const c = w.captives.find((x) => x.officer.id === officerId);
  if (!c) return { ok: false, reason: "Ese oficial ya no está cautivo" };
  if (state.credits + 1e-9 < c.ransom) return { ok: false, reason: `Faltan ${Math.ceil(c.ransom - state.credits).toLocaleString("es-ES")} créditos` };
  state.credits -= c.ransom;
  w.captives.splice(w.captives.indexOf(c), 1);
  const home = state.planets.find((p) => p.id === c.officer.planetId) ?? homePlanet(state);
  c.officer.planetId = home.id;
  c.officer.missionId = null;
  state.officers.push(c.officer);
  pushLog(state, { at: state.now, type: "rescate", name: c.officer.name });
  return { ok: true, value: null };
}

// ───────────────────────────── Mundos NPC ─────────────────────────────

/**
 * Id libre para un mundo NPC nuevo. Los iniciales se llaman w1, w2…, así que
 * `w${nextId}` podía repetir uno que ya existe.
 */
export function freshWorldId(state: GameState): string {
  const used = new Set((state.world?.worlds ?? []).map((x) => x.id));
  let id = `w${state.nextId++}`;
  while (used.has(id)) id = `w${state.nextId++}`;
  return id;
}

/** Mundo NPC en un cuerpo (sus lunas también son suyas). */
export function npcWorldAt(state: GameState, c: { galaxy: number; system: number }, position: number): NpcWorld | undefined {
  return state.world?.worlds.find((w) => w.coords.galaxy === c.galaxy && w.coords.system === c.system && w.coords.position === position);
}

/**
 * Fase 5c: los mundos NPC crecen hacia tu poder, con retraso. Si te superan en
 * más de un 20 % se quedan como están; si se quedan por debajo del 80 %, crecen
 * al doble de ritmo y, ya en su nivel máximo, refuerzan su guarnición.
 */
function growWorld(state: GameState, w: NpcWorld) {
  const t = w.growAt;
  const ratio = powerRatio(state, worldPower(w));
  const behind = ratio < NPC_POWER.catchUp;
  w.growAt = t + gh(state, WORLD.worldGrowH * (behind ? 0.5 : 1));
  if (w.raidedUntil && w.raidedUntil > t) return;
  w.raidedUntil = undefined;
  if (ratio > NPC_POWER.stopAbove) return;
  if (w.level >= 5) {
    if (behind) w.ships = scaleShips(w.ships, NPC_POWER.worldReinforce);
    return;
  }
  w.level++;
  const g = npcGarrison(w.kind, w.level);
  // Fase 9: la guarnición nueva se arma contra lo que su civilización te vio.
  const civ = state.world?.diplomacy ? civOfWorld(state, w) : undefined;
  const ships = civ && !adaptStale(civ.adapt, t, state.speed) ? adaptFleet(g.ships, civ.adapt, w.level) : g.ships;
  for (const [id, n] of Object.entries(ships)) w.ships[id] = Math.max(w.ships[id] ?? 0, n);
  w.defenses = g.defenses;
}

// ───────────────────────────── Reloj ─────────────────────────────

export function worldNextEvent(state: GameState): number {
  const w = state.world;
  if (!w || w.off) return Infinity;
  let next = w.nextSpawnAt;
  for (const e of w.events) if (!e.done && e.nextAt < next) next = e.nextAt;
  for (const x of w.worlds) if (x.growAt < next) next = x.growAt;
  return Math.min(next, diplomacyNextEvent(state));
}

export function processWorldAt(state: GameState, t: number): boolean {
  const w = state.world;
  if (!w || w.off) return false;
  let changed = false;
  for (let guard = 0; guard < 400; guard++) {
    const due = w.events.filter((e) => !e.done && e.nextAt <= t).sort((a, b) => a.nextAt - b.nextAt)[0];
    if (!due) break;
    const at = due.nextAt;
    const before = `${due.stage}:${due.nextAt}`;
    step(state, due, at);
    if (!due.done && `${due.stage}:${due.nextAt}` === before) finish(state, due, at, "Terminó", true); // por si acaso: nunca se queda atascado
    changed = true;
  }
  for (const x of w.worlds) {
    while (x.growAt <= t) {
      growWorld(state, x);
      changed = true;
    }
  }
  if (w.nextSpawnAt <= t) {
    spawn(state);
    changed = true;
  }
  if (processDiplomacyAt(state, t)) changed = true;
  if (changed) tidy(state);
  return changed;
}

/** Limpieza: el historial no crece sin fin y los cautivos de un nido que ya no existe pasan a otro. */
function tidy(state: GameState) {
  const w = state.world;
  const used = new Set(state.missions.filter((m) => m.target.type === "suceso").map((m) => (m.target as { eventId: number }).eventId));
  const done = w.events.filter((e) => e.done && !used.has(e.id)).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0));
  for (const e of done.slice(WORLD.keepDone)) w.events.splice(w.events.indexOf(e), 1);
  for (const c of w.captives) {
    const n = state.nests.find((x) => x.id === c.nestId);
    if (n && n.destroyedAt === null && !n.gone) continue;
    const base = state.planets.find((p) => p.id === c.officer.planetId)?.coords ?? homePlanet(state).coords;
    const other = nearestNest(state, base);
    if (other) c.nestId = other.id;
  }
}

/** Para la interfaz: el nido que guarda a cada cautivo. */
export function captiveNest(state: GameState, officerId: number): PirateNest | undefined {
  const c = state.world?.captives.find((x) => x.officer.id === officerId);
  return c ? state.nests.find((n) => n.id === c.nestId) : undefined;
}

/** Para la interfaz: el cuerpo de un suceso (nombre) si es un cuerpo concreto. */
export function eventBodyName(state: GameState, e: WorldEvent): string | undefined {
  return findBody(systemAt(state, e.coords), `p${e.coords.position}`)?.name;
}

export { WORLD_EVENTS };
