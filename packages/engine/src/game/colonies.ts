/**
 * Expansión (fase 3): colonias, puestos avanzados, lunas y terraformación.
 *
 * - Colonia: un planeta con habitabilidad 60 o más (o hostil, con cúpulas o
 *   estaciones si la Terraformación lo permite). Desde la Fase 5 no hay
 *   límite duro: gasta 3 puntos de la capacidad de mando (game/capital.ts). Arranca con
 *   pocas casillas y crece con la población (los niveles de sus edificios).
 * - Puesto avanzado: en un planeta hostil, una luna libre o un asteroide
 *   grande. Sin límite de número, pocas casillas, solo extracción, almacenes,
 *   energía y defensas ligeras. Su yacimiento se agota.
 * - Luna: la del planeta natal es tuya desde el principio; las de tus
 *   colonias y (Fase 6) las de cualquier gigante gaseoso libre se ocupan con
 *   una colonizadora como base lunar completa.
 *   Tienen 1 casilla y la Base lunar da 3 más por nivel.
 * - Terraformación: una nave terraformadora en órbita sube la habitabilidad
 *   un punto cada cierto tiempo y gasta recursos del planeta de origen.
 */
import { BUILDINGS, RESOURCES, type BodyOwnership, type BuildingId, type Resources } from "../data/buildings";
import { PLANET_TYPES, bodyKey, findBody, generateSystem, moonSize, natalSlotAt, sameSector, systemKey, type Body, type MoonSize, type NatalSlot, type PlanetType, type StarSystem } from "../data/universe";
import { SHIP_CLASSES } from "../data/ships";
import type { BiomeId } from "../data/capital";
import { settleCapLock } from "./capital";
import { MOONS } from "./moons";
import { emptyBuildings, emptyMilitary, getPlanet, homePlanet, pushLog, type Coords, type GameState, type Planet } from "./state";

const HOUR = 3_600_000;

export const COLONIES = {
  /** Habitabilidad mínima para colonizar sin terraformar. */
  minHabitability: 60,
  /** Casillas con las que arranca una colonia; crece 2 por cada nivel de edificio. */
  startFields: 30,
  fieldsPerLevel: 2,
  /** Casillas de un puesto avanzado según dónde esté. */
  outpostFields: { luna: 10, planeta: 16 },
  /** Recursos totales del yacimiento de un puesto avanzado. */
  outpostDeposit: { asteroide: 3_000_000, luna: 2_000_000, planeta: 4_000_000 },
  /** Las minas de lunas y puestos producen menos que las de un planeta. */
  mineFactor: { planeta: 1, luna: 0.6, puesto: 1 } as Record<BodyOwnership, number>,
  /** Recursos con los que arranca un asentamiento nuevo (lo que trae la colonizadora). */
  startResources: { ferrita: 2000, silicio: 2000, helio3: 500 } as Resources,
  /** Terraformación: puntos de habitabilidad por día de partida a x1 (×1,5 desde Terraformación 2). */
  terraformPerDay: 4,
  /** Coste de cada punto de habitabilidad (se paga del planeta de origen). */
  terraformCost: { ferrita: 0, silicio: 400, helio3: 300 } as Resources,
};

/** El planeta natal (la capital del imperio). */
export const homeOf = homePlanet;

/** El sistema en esas coordenadas (con las garantías del sistema natal). */
export function systemAt(state: GameState, c: { galaxy: number; system: number }): StarSystem {
  return generateSystem(state.seed, c.galaxy, c.system, homeOf(state).coords);
}

export function isExplored(state: GameState, c: { galaxy: number; system: number }): boolean {
  return state.explored.includes(systemKey(c.galaxy, c.system));
}

export function ownerOf(state: GameState, c: Coords, bodyId: string): Planet | undefined {
  return state.planets.find((p) => p.coords.galaxy === c.galaxy && p.coords.system === c.system && p.body === bodyId);
}

/** Estado de un sector natal visto desde tu partida. */
export type SectorStatus = "tuyo" | "ocupado" | "libre";

export function sectorStatus(state: GameState, slot: NatalSlot): SectorStatus {
  if (sameSector(homeOf(state).coords, slot)) return "tuyo";
  // Una partida de antes pudo poblar ese planeta antes de que existieran los sectores.
  const at = (c: Coords) => c.galaxy === slot.galaxy && c.system === slot.system && c.position === slot.position;
  return state.planets.some((p) => at(p.coords)) || state.world?.worlds.some((w) => at(w.coords)) ? "ocupado" : "libre";
}

/** ¿Es el planeta natal (o su luna) que espera a otro jugador? */
export function natalReserved(state: GameState, c: { galaxy: number; system: number }, position: number): boolean {
  const slot = natalSlotAt(state.seed, c);
  return !!slot && slot.position === position && sectorStatus(state, slot) === "libre";
}

/** Un mundo NPC ocupa ese planeta (y sus lunas): no se puede colonizar. */
function npcOwner(state: GameState, c: Coords, position: number, kind: string): string | null {
  if (kind === "asteroide") return null;
  if (natalReserved(state, c, position)) return "Planeta natal reservado para un jugador nuevo";
  const w = state.world?.worlds.find((x) => x.coords.galaxy === c.galaxy && x.coords.system === c.system && x.coords.position === position);
  return w ? `Es de ${w.group} (${w.name}): los mundos independientes no se colonizan` : null;
}

export function habitability(state: GameState, c: Coords, body: Body): number {
  return state.terraform[bodyKey(c.galaxy, c.system, body.id)] ?? body.habitability;
}

export const colonyCount = (state: GameState) => state.planets.filter((p) => p.kind === "planeta").length - 1;
export const outpostCount = (state: GameState) => state.planets.filter((p) => p.kind === "puesto").length;

export type SettleCheck = { ok: true; kind: BodyOwnership; body: Body } | { ok: false; reason: string };

/** ¿Se puede fundar una colonia en ese planeta? */
export function colonyCheck(state: GameState, c: Coords, bodyId: string): SettleCheck {
  const body = findBody(systemAt(state, c), bodyId);
  if (!body) return { ok: false, reason: "Ese cuerpo no existe" };
  if (body.kind !== "planeta") return { ok: false, reason: "Solo se colonizan planetas; lunas y asteroides admiten puestos avanzados" };
  if (ownerOf(state, c, bodyId)) return { ok: false, reason: "Ya es tuyo" };
  const npc = npcOwner(state, c, body.position, body.kind);
  if (npc) return { ok: false, reason: npc };
  const t = PLANET_TYPES[body.type as PlanetType];
  const tech = state.research.terraformacion ?? 0;
  const hab = habitability(state, c, body);
  const dome = t.domeLevel !== undefined && tech >= t.domeLevel;
  const cap = settleCapLock(state, "colonias");
  if (cap) return { ok: false, reason: cap };
  if (hab < COLONIES.minHabitability && !dome) {
    const how = t.domeLevel ? `Terraformación ${t.domeLevel} (${t.id === "gaseoso" ? "estaciones flotantes" : "cúpulas"})` : "terraformarlo antes";
    return { ok: false, reason: `Habitabilidad ${hab}: hace falta 60 o ${how}` };
  }
  return { ok: true, kind: "planeta", body };
}

/** ¿Se puede montar un puesto avanzado (o una base en una luna propia)? */
export function outpostCheck(state: GameState, c: Coords, bodyId: string): SettleCheck {
  const sys = systemAt(state, c);
  const body = findBody(sys, bodyId);
  if (!body) return { ok: false, reason: "Ese cuerpo no existe" };
  if (ownerOf(state, c, bodyId)) return { ok: false, reason: "Ya es tuyo" };
  const npc = npcOwner(state, c, body.position, body.kind);
  if (npc) return { ok: false, reason: npc };
  if (body.kind === "luna") {
    // Las lunas de tus planetas forman parte de la colonia; las de un gigante
    // gaseoso (Fase 6) son bases lunares aunque el gigante no sea tuyo.
    const parentOwned = !!ownerOf(state, c, body.parent!);
    const kind: BodyOwnership = parentOwned || moonOfGasGiant(sys, body) ? "luna" : "puesto";
    // Las lunas de la capital no cuentan para el cupo; las demás, como puestos.
    const home = homePlanet(state);
    const capitalMoon = c.galaxy === home.coords.galaxy && c.system === home.coords.system && body.parent === home.body;
    const cap = capitalMoon ? null : settleCapLock(state, "puestos");
    return cap ? { ok: false, reason: cap } : { ok: true, kind, body };
  }
  if (body.kind !== "asteroide" && habitability(state, c, body) >= COLONIES.minHabitability) return { ok: false, reason: "Este planeta es habitable: mejor una colonia" };
  const cap = settleCapLock(state, "puestos");
  if (cap) return { ok: false, reason: cap };
  return { ok: true, kind: "puesto", body };
}

/** ¿Orbita esa luna a un gigante gaseoso? */
export function moonOfGasGiant(sys: StarSystem, body: Body): boolean {
  if (body.kind !== "luna" || !body.parent) return false;
  return findBody(sys, body.parent)?.type === "gaseoso";
}

/** ¿Puede trabajar ahí una terraformadora? */
export function terraformCheck(state: GameState, c: Coords, bodyId: string): { ok: true; body: Body } | { ok: false; reason: string } {
  const body = findBody(systemAt(state, c), bodyId);
  if (!body || body.kind !== "planeta") return { ok: false, reason: "Solo se terraforman planetas" };
  if (ownerOf(state, c, bodyId)) return { ok: false, reason: "Ya es tuyo" };
  const t = PLANET_TYPES[body.type as PlanetType];
  const tech = state.research.terraformacion ?? 0;
  const hab = habitability(state, c, body);
  if (t.terraformLevel === 0) return { ok: false, reason: `Un planeta ${t.name.toLowerCase()} no se terraforma${t.domeLevel ? `: con Terraformación ${t.domeLevel} se coloniza tal cual` : ""}` };
  if (tech < t.terraformLevel) return { ok: false, reason: `Requiere Terraformación ${t.terraformLevel}` };
  if (t.id === "templado" && tech < 2 && hab < 40) return { ok: false, reason: "Con Terraformación 1 solo templados de habitabilidad 40 o más" };
  if (hab >= 100) return { ok: false, reason: "Ya tiene habitabilidad 100" };
  return { ok: true, body };
}

export function terraformTickMs(state: GameState): number {
  const perDay = COLONIES.terraformPerDay * ((state.research.terraformacion ?? 0) >= 2 ? 1.5 : 1);
  return Math.round((24 * HOUR) / perDay / state.speed);
}

/** Casillas de un asentamiento según su tipo y sus edificios. */
export function fieldsFor(state: GameState, p: Planet): number {
  if (p.kind === "luna") return 1 + 3 * (p.buildings.base_lunar ?? 0);
  if (p.kind === "puesto") return p.maxFields;
  if (p.id === state.homeId) return p.maxFields;
  const levels = Object.values(p.buildings).reduce((a, n) => a + n, 0);
  return Math.min(p.maxFields, COLONIES.startFields + COLONIES.fieldsPerLevel * levels);
}

export function refreshFields(state: GameState, p: Planet) {
  p.fields = fieldsFor(state, p);
}

/** Por qué no se puede construir ese edificio en ese tipo de asentamiento (null si se puede). */
export function placementLock(p: Planet, b: BuildingId, state?: GameState): string | null {
  const kind = p.kind ?? "planeta";
  if (BUILDINGS[b].onlyCapital && (!state || p.id !== state.homeId)) return "Solo en la capital (el planeta natal)";
  const allowed = BUILDINGS[b].onlyOn ?? ["planeta"];
  if (allowed.includes(kind)) return null;
  if (kind === "luna") return "No se puede construir en una luna";
  if (kind === "puesto") {
    // Un puesto en un planeta admite la industria de su bioma (base minera y refinado).
    const biome = p.biome;
    if (biome && OUTPOST_INDUSTRY[biome].includes(b)) return null;
    const what = biome && OUTPOST_INDUSTRY[biome].length > 0 ? OUTPOST_INDUSTRY[biome].map((x) => BUILDINGS[x].name).join(", ") : null;
    return what ? `En este puesto avanzado solo se construye la industria de su bioma: ${what}` : "No se puede construir en un puesto avanzado";
  }
  return "Solo en lunas";
}

/**
 * Industria que admite un puesto avanzado en un planeta según su bioma: la
 * base minera (Extractor de menas, si el bioma tiene menas) y la refinería de
 * su especialidad. En asteroides y lunas ajenas, solo extracción.
 */
export const OUTPOST_INDUSTRY: Record<BiomeId, BuildingId[]> = {
  ferrico: ["extractor_menas", "fundicion"],
  siliceo: ["extractor_menas", "planta_electromagnetica"],
  volatil: ["refineria"],
  equilibrado: ["extractor_menas"],
};

const SIZE_INDEX: Record<MoonSize, number> = { pequena: 0, mediana: 1, grande: 2 };

/** Tamaño de una luna al ocuparla (la del planeta natal es al menos mediana). */
export function rollMoonSize(seed: number, p: Pick<Planet, "id" | "coords" | "body">): MoonSize {
  const s = moonSize(seed, p.coords.galaxy, p.coords.system, p.body);
  return p.id === "l1" && s === "pequena" ? "mediana" : s;
}

export const moonSizeOf = (p: Planet): MoonSize => p.size ?? "pequena";

/** Nivel máximo de un edificio en ese asentamiento (Infinity si no tiene tope). */
export function maxLevelOn(p: Planet, b: BuildingId): number {
  const caps = BUILDINGS[b].moonMax;
  if (!caps || p.kind !== "luna") return Infinity;
  return caps[SIZE_INDEX[moonSizeOf(p)]]!;
}

/**
 * El dique lunar puede reparar esa nave (nivel 2: cazas y fragatas; nivel 4 en
 * lunas medianas o grandes: destructores y cruceros; nivel 6, muelle avanzado:
 * también naves grandes). Las capitales nunca.
 */
export function dockCanRepair(p: Planet, classId: string): boolean {
  const lvl = p.buildings.dique_lunar ?? 0;
  const c = SHIP_CLASSES[classId];
  if (p.kind !== "luna" || !c || c.immobile || lvl < 2) return false;
  if (c.tags.includes("capital")) return false;
  if (c.tags.includes("grande")) return lvl >= MOONS.dockLargeLevel && moonSizeOf(p) !== "pequena";
  if (c.tags.includes("media")) return lvl >= 4 && moonSizeOf(p) !== "pequena";
  return true; // cazas, fragatas y naves de apoyo
}

/**
 * Puede recibir flotas: planetas siempre; lunas con dique lunar; puestos
 * avanzados con Muelle de atraque.
 */
export function canHostFleet(p: Planet): boolean {
  if (p.kind === "puesto") return (p.buildings.muelle_atraque ?? 0) >= 1;
  return p.kind === "planeta" || (p.kind === "luna" && (p.buildings.dique_lunar ?? 0) >= 1);
}

/** Crea el asentamiento al llegar la colonizadora. */
export function foundSettlement(state: GameState, c: Coords, body: Body, kind: BodyOwnership, at: number): Planet {
  const name = kind === "planeta" ? body.name : kind === "luna" ? body.name : `Puesto ${body.name}`;
  const fields = kind === "puesto" ? (body.kind === "asteroide" ? body.fields : body.kind === "luna" ? COLONIES.outpostFields.luna : COLONIES.outpostFields.planeta) : body.fields;
  const p: Planet = {
    id: `c${state.nextId++}`,
    owner: state.player.id,
    name,
    coords: { galaxy: c.galaxy, system: c.system, position: body.position },
    kind,
    body: body.id,
    bodyType: body.type,
    // Los puestos en planetas también guardan el bioma: marca su industria.
    ...((kind === "planeta" || kind === "puesto") && body.kind === "planeta" && body.biome ? { biome: body.biome } : {}),
    fields: 0,
    maxFields: fields,
    traits: [...body.traits],
    bonus: { ...body.bonus },
    foundedAt: at,
    deposit: kind === "puesto" ? COLONIES.outpostDeposit[body.kind] : null,
    buildings: emptyBuildings(),
    resources: { ...COLONIES.startResources },
    queue: [],
    ...emptyMilitary(),
  };
  if (kind === "luna") p.size = rollMoonSize(state.seed, p);
  refreshFields(state, p);
  state.planets.push(p);
  pushLog(state, { at, type: "colonia_fundada", planetId: p.id, name: p.name, kind });
  return p;
}

/** Paga un punto de terraformación desde el planeta de origen. false si no le llega. */
export function payTerraformTick(state: GameState, planetId: string): boolean {
  const p = getPlanet(state, planetId);
  for (const r of RESOURCES) if (p.resources[r] < COLONIES.terraformCost[r]) return false;
  for (const r of RESOURCES) p.resources[r] -= COLONIES.terraformCost[r];
  return true;
}

export const SETTLEMENT_NAMES: Record<BodyOwnership, string> = { planeta: "Colonia", luna: "Luna", puesto: "Puesto avanzado" };
