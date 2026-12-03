import { BUILDING_IDS, HOME_FIELDS, START_CREDITS, type BuildingId, type PlanetTrait, type Resources } from "../data/buildings";
import { PIRATE_NAMES, PIRATE_TIERS, PIRATES } from "../data/pirates";
import type { FacilityId } from "../data/production";
import type { BattleResult } from "../combat/types";
import { TECH_IDS, type TechId } from "../data/research";
import { createRng } from "../rng";

/** Versión del formato de partida guardada. Súbela y añade una migración al cambiar el formato. */
export const SCHEMA_VERSION = 4;

/**
 * Velocidad del universo. Como en OGame, hay una sola para todos y no se elige:
 * multiplica la producción y divide los tiempos de obras, investigación,
 * astilleros, vuelos y piratas. El campo `speed` de la partida existe solo para
 * pruebas y simuladores.
 */
export const UNIVERSE_SPEED = 8;
export type GameSpeed = number;

export interface Coords {
  galaxy: number;
  system: number;
  position: number;
}

export interface QueueItem {
  building: BuildingId;
  targetLevel: number;
  /** Recursos pagados al encolar (se devuelven si se cancela). */
  paid: Resources;
  /** Tiempos en ms de reloj real; null mientras espera turno en la cola. */
  startedAt: number | null;
  finishAt: number | null;
}

export interface ResearchItem {
  tech: TechId;
  targetLevel: number;
  /** Planeta cuyo laboratorio investiga (y que pagó). */
  planetId: string;
  paid: Resources;
  startedAt: number | null;
  finishAt: number | null;
}

/** Una orden de fabricación (naves o defensas) o de reparación en una instalación. */
export interface ProductionItem {
  kind: "unidad" | "reparacion";
  unitId: string;
  count: number;
  done: number;
  /** Reparación: casco de cada unidad, en el orden en que se reparan. */
  hulls?: number[];
  paid: Resources;
  unitMs: number | null;
  startedAt: number | null;
  /** Cuándo termina la próxima unidad. */
  nextAt: number | null;
}

export interface DamagedShip {
  id: string;
  /** Casco restante (0..1). */
  hull: number;
}

export interface Planet {
  id: string;
  name: string;
  coords: Coords;
  /** Casillas totales; cada nivel de edificio ocupa casillas. */
  fields: number;
  traits: PlanetTrait[];
  buildings: Record<BuildingId, number>;
  resources: Resources;
  queue: QueueItem[];
  /** Naves atracadas en buen estado. */
  ships: Record<string, number>;
  /** Naves atracadas con daños (vuelan con menos casco hasta que se reparan). */
  damaged: DamagedShip[];
  defenses: Record<string, number>;
  production: Record<FacilityId, ProductionItem[]>;
  /** Escombros en órbita. */
  debris: { ferrita: number; silicio: number };
}

export interface PirateIntel {
  at: number;
  ships: Record<string, number>;
  defenses: Record<string, number>;
  loot: Resources;
}

export interface PirateNest {
  id: string;
  name: string;
  tier: number;
  coords: Coords;
  terrainId: string;
  ships: Record<string, number>;
  defenses: Record<string, number>;
  loot: Resources;
  debris: { ferrita: number; silicio: number };
  /** Multiplicador de crecimiento acumulado. */
  growth: number;
  lastGrowthAt: number;
  /** null mientras está activo. */
  destroyedAt: number | null;
  respawnAt: number | null;
  nextRaidAt: number;
  /** Lo último que vio una sonda. */
  intel: PirateIntel | null;
}

export type MissionKind = "ataque" | "espionaje" | "reciclaje";
export type MissionTarget = { type: "nido"; nestId: string } | { type: "orbita"; planetId: string };

export interface Mission {
  id: number;
  kind: MissionKind;
  planetId: string;
  target: MissionTarget;
  ships: Record<string, number>;
  damaged: DamagedShip[];
  cargo: Resources;
  departAt: number;
  arriveAt: number;
  returnAt: number;
  phase: "ida" | "vuelta";
}

export interface Raid {
  id: number;
  nestId: string;
  planetId: string;
  ships: Record<string, number>;
  launchAt: number;
  arriveAt: number;
}

export interface BattleReport {
  id: number;
  at: number;
  kind: "ataque" | "defensa" | "espionaje" | "reciclaje";
  title: string;
  /** Lado del jugador en la batalla. */
  playerSide?: "atacante" | "defensor";
  battle?: BattleResult;
  outcome: "victoria" | "derrota" | "empate" | "informe";
  loot?: Resources;
  bounty?: number;
  collected?: { ferrita: number; silicio: number };
  intel?: PirateIntel;
  defensesRebuilt?: Record<string, number>;
  /** Satélites solares destruidos en un ataque al planeta. */
  satellitesLost?: number;
  read: boolean;
}

export type GameEvent =
  | { at: number; type: "edificio_terminado"; planetId: string; building: BuildingId; level: number }
  | { at: number; type: "produccion_terminada"; planetId: string; unitId: string; count: number; repair: boolean }
  | { at: number; type: "batalla"; reportId: number; title: string; outcome: BattleReport["outcome"] }
  | { at: number; type: "informe"; reportId: number; title: string }
  | { at: number; type: "flota_regresa"; planetId: string; missionId: number }
  | { at: number; type: "incursion_detectada"; raidId: number; nestName: string; arriveAt: number }
  | { at: number; type: "nido_reaparece"; nestName: string; tier: number }
  | { at: number; type: "investigacion_terminada"; tech: TechId; level: number };

export interface GameState {
  schemaVersion: number;
  seed: number;
  speed: GameSpeed;
  createdAt: number;
  /** Último instante (ms) hasta el que se ha calculado la partida. */
  now: number;
  player: { name: string };
  credits: number;
  research: Record<TechId, number>;
  /** Cola de investigación global (una investigación a la vez). */
  researchQueue: ResearchItem[];
  planets: Planet[];
  missions: Mission[];
  nests: PirateNest[];
  raids: Raid[];
  reports: BattleReport[];
  /** Contador para ids de misiones, incursiones e informes. */
  nextId: number;
  /** Últimos sucesos (para el registro y las notificaciones). */
  log: GameEvent[];
}

export const MAX_REPORTS = 40;

export const MAX_LOG = 200;

export function pushLog(state: GameState, e: GameEvent) {
  state.log.push(e);
  if (state.log.length > MAX_LOG) state.log.splice(0, state.log.length - MAX_LOG);
}

export interface NewGameOptions {
  seed: number;
  nowMs: number;
  /** Solo para pruebas y simuladores; por defecto, UNIVERSE_SPEED. */
  speed?: GameSpeed;
  playerName?: string;
  planetName?: string;
}

export const emptyBuildings = () => Object.fromEntries(BUILDING_IDS.map((b) => [b, 0])) as Record<BuildingId, number>;
export const emptyResearch = () => Object.fromEntries(TECH_IDS.map((t) => [t, 0])) as Record<TechId, number>;

/** Inicio idéntico para todos (como en OGame): minas básicas, central térmica, 500/500 y 1.000 créditos. */
export function createGame(opts: NewGameOptions): GameState {
  const rng = createRng(opts.seed);
  const buildings = emptyBuildings();
  buildings.mina_ferrita = 1;
  buildings.mina_silicio = 1;
  buildings.central_termica = 1;
  const home: Planet = {
    id: "p1",
    name: opts.planetName ?? "Planeta natal",
    coords: { galaxy: 1 + rng.int(9), system: 1 + rng.int(499), position: 4 + rng.int(9) },
    fields: HOME_FIELDS,
    traits: ["atmosfera", "agua"],
    buildings,
    resources: { ferrita: 500, silicio: 500, helio3: 0 },
    queue: [],
    ...emptyMilitary(),
  };
  return {
    schemaVersion: SCHEMA_VERSION,
    seed: opts.seed,
    speed: opts.speed ?? UNIVERSE_SPEED,
    createdAt: opts.nowMs,
    now: opts.nowMs,
    player: { name: opts.playerName ?? "Comandante" },
    credits: START_CREDITS,
    research: emptyResearch(),
    researchQueue: [],
    planets: [home],
    missions: [],
    nests: createNests(opts.seed, home.coords, opts.nowMs, opts.speed ?? UNIVERSE_SPEED),
    raids: [],
    reports: [],
    nextId: 1,
    log: [],
  };
}

export const emptyMilitary = () => ({
  ships: {} as Record<string, number>,
  damaged: [] as DamagedShip[],
  defenses: {} as Record<string, number>,
  production: { hangar: [], astillero_pequeno: [], centro_defensa: [] } as Record<FacilityId, ProductionItem[]>,
  debris: { ferrita: 0, silicio: 0 },
});

const NEST_PLACES: { dSystem: number; terrainId: string }[] = [
  { dSystem: 0, terrainId: "abierto" },
  { dSystem: 2, terrainId: "asteroides" },
  { dSystem: 5, terrainId: "nebulosa" },
];

/** Tres nidos piratas cerca del planeta natal: Guarida, Nido y Fortín. */
export function createNests(seed: number, home: Coords, nowMs: number, speed: GameSpeed): PirateNest[] {
  const rng = createRng(seed ^ 0x5eed);
  const names = [...PIRATE_NAMES];
  const H = 3_600_000;
  return PIRATE_TIERS.map((t, i) => {
    const raidsFrom = nowMs + (Math.max(PIRATES.protectionDays, t.raidsFromDay) * 24 * H) / speed;
    const place = NEST_PLACES[i]!;
    const name = names.splice(rng.int(names.length), 1)[0]!;
    const system = Math.max(1, Math.min(499, home.system + place.dSystem));
    const position = place.dSystem === 0 ? (home.position <= 13 ? home.position + 2 : home.position - 2) : 1 + rng.int(15);
    return {
      id: `n${i + 1}`,
      name: `${t.name} de ${name}`,
      tier: t.tier,
      coords: { galaxy: home.galaxy, system, position },
      terrainId: place.terrainId,
      ships: { ...t.ships },
      defenses: { ...t.defenses },
      loot: { ...t.loot },
      debris: { ferrita: 0, silicio: 0 },
      growth: 1,
      lastGrowthAt: raidsFrom,
      destroyedAt: null,
      respawnAt: null,
      nextRaidAt: raidsFrom + (rng.next() * PIRATES.raidEveryH * H) / speed,
      intel: null,
    };
  });
}

export function getPlanet(state: GameState, planetId: string): Planet {
  const p = state.planets.find((x) => x.id === planetId);
  if (!p) throw new Error(`Planeta desconocido: ${planetId}`);
  return p;
}

/** Población: solo informativa (no afecta a producción ni a naves). */
export function population(p: Planet): number {
  const levels = Object.values(p.buildings).reduce((a, n) => a + n, 0);
  return Math.round(1000 * (1 + levels) ** 1.3);
}
