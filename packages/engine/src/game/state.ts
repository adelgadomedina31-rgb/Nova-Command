import { BUILDING_IDS, HOME_FIELDS, START_CREDITS, type BuildingId, type PlanetTrait, type Resources } from "../data/buildings";
import { TECH_IDS, type TechId } from "../data/research";
import { createRng } from "../rng";

/** Versión del formato de partida guardada. Súbela y añade una migración al cambiar el formato. */
export const SCHEMA_VERSION = 2;

/** Velocidad de la partida, fija al crearla (no hay pausa: el reloj es siempre real). */
export type GameSpeed = 1 | 2 | 5;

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

export interface Planet {
  id: string;
  name: string;
  coords: Coords;
  /** Casillas totales; cada nivel de edificio ocupa casillas. */
  fields: number;
  traits: PlanetTrait[];
  buildings: Record<BuildingId, number>;
  resources: Resources;
  /** Reservas fósiles que consume la central térmica. Al agotarse deja de producir. */
  fossilReserve: number;
  queue: QueueItem[];
}

export type GameEvent =
  | { at: number; type: "edificio_terminado"; planetId: string; building: BuildingId; level: number }
  | { at: number; type: "investigacion_terminada"; tech: TechId; level: number }
  | { at: number; type: "reservas_fosiles_agotadas"; planetId: string };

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
  /** Últimos sucesos (para el registro y las notificaciones). */
  log: GameEvent[];
}

export const MAX_LOG = 200;

export interface NewGameOptions {
  seed: number;
  nowMs: number;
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
    traits: ["fosil", "atmosfera", "agua"],
    buildings,
    resources: { ferrita: 500, silicio: 500, helio3: 0 },
    fossilReserve: 40_000 + rng.int(20_001),
    queue: [],
  };
  return {
    schemaVersion: SCHEMA_VERSION,
    seed: opts.seed,
    speed: opts.speed ?? 1,
    createdAt: opts.nowMs,
    now: opts.nowMs,
    player: { name: opts.playerName ?? "Comandante" },
    credits: START_CREDITS,
    research: emptyResearch(),
    researchQueue: [],
    planets: [home],
    log: [],
  };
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
