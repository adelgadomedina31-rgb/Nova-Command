import { BUILDING_IDS, HOME_FIELDS, START_CREDITS, type BodyOwnership, type BuildingId, type PlanetTrait, type ResourceId, type Resources } from "../data/buildings";
import { generateSystem, moonSize, systemKey, type MoonSize } from "../data/universe";
import { PIRATE_NAMES, PIRATE_TIERS, PIRATES } from "../data/pirates";
import type { FacilityId } from "../data/production";
import type { BattleResult } from "../combat/types";
import type { Doctrine } from "../data/terrain";
import { TECH_IDS, type TechId } from "../data/research";
import { createRng } from "../rng";

/** Versión del formato de partida guardada. Súbela y añade una migración al cambiar el formato. */
export const SCHEMA_VERSION = 9;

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
  /** Recursos pagados al empezar la obra (se devuelven si se cancela); cero mientras espera turno. */
  paid: Resources;
  /** Tiempos en ms de reloj real; null mientras espera turno en la cola. */
  startedAt: number | null;
  finishAt: number | null;
  /** Prioridad de pago en el planeta (menor = antes). */
  prio?: number;
  /** En pausa: fracción ya hecha (0..1), para seguir donde iba. */
  progress?: number;
}

export interface ResearchItem {
  tech: TechId;
  targetLevel: number;
  /** Planeta cuyo laboratorio investiga (y que pagó). */
  planetId: string;
  paid: Resources;
  startedAt: number | null;
  finishAt: number | null;
  prio?: number;
  progress?: number;
}

/** Una orden de fabricación (naves o defensas) o de reparación en una instalación. */
export interface ProductionItem {
  kind: "unidad" | "reparacion";
  unitId: string;
  count: number;
  done: number;
  /** Reparación: casco de cada unidad, en el orden en que se reparan. */
  hulls?: number[];
  /** Lo pagado hasta ahora (cada unidad se paga al empezar a fabricarla). */
  paid: Resources;
  /** Unidades ya pagadas (done ≤ funded ≤ count). */
  funded?: number;
  prio?: number;
  /** En pausa: fracción hecha de la unidad en curso. */
  progress?: number;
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
  /** Qué es: planeta (natal o colonia), luna o puesto avanzado. */
  kind: BodyOwnership;
  /** Cuerpo del sistema que ocupa (ver data/universe.ts): p8, p8l1, a3-2… */
  body: string;
  /** Tipo de planeta, de luna o "asteroide". */
  bodyType: string;
  /** Lunas: tamaño (limita el dique lunar y la fábrica de munición). */
  size?: MoonSize;
  /** Casillas máximas del cuerpo (las colonias crecen hasta aquí). */
  maxFields: number;
  /** Bonos de producción del cuerpo (0.15 = +15 %). */
  bonus: Partial<Record<ResourceId, number>>;
  foundedAt: number;
  /** Puestos avanzados: recursos que quedan en el yacimiento (null: sin límite). */
  deposit: number | null;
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
  /**
   * Experiencia de las tripulaciones por clase de nave (fase 4), en XP total
   * desde Recluta. Las naves nuevas la diluyen; si se pierden todas, vuelve a 0.
   */
  crews: Record<string, number>;
  /** Munición especial en el polvorín (cargas por tipo). */
  ammo: Record<string, number>;
  /** Munición que usan las defensas y la guarnición del planeta. */
  defenseAmmo: string;
  /** Cola de la Academia espacial: cursos de oficiales y entrenamiento de tripulaciones. */
  academy: AcademyItem[];
  /**
   * Depósito de munición básica (cargas). Las flotas cargan de aquí al salir y
   * devuelven lo que no gastan. La Fábrica de munición lo repone sola, pagando.
   */
  ammoStock: number;
  /** La fábrica repone sola el depósito básico (se puede pausar). */
  ammoAuto: boolean;
}

/**
 * Curso de la Academia. `cost` y `creditCost` son el precio; `paid` y
 * `credits`, lo cobrado (se cobra al empezar el curso).
 */
interface AcademyBase {
  targetLevel: number;
  cost: Resources;
  creditCost: number;
  paid: Resources;
  credits: number;
  startedAt: number | null;
  finishAt: number | null;
  prio?: number;
  progress?: number;
}
export type AcademyItem =
  | (AcademyBase & { kind: "oficial"; officerId: number })
  | (AcademyBase & { kind: "tripulacion"; classId: string });

/** Oficial formado en la Academia (fase 4). Manda la flota en la que va. */
export interface Officer {
  id: number;
  name: string;
  /** Experiencia total; el nivel (1 a 10) y las estrellas salen de aquí. */
  xp: number;
  /** Base: planeta donde espera órdenes (y defiende si lo atacan). */
  planetId: string;
  /** Misión en la que va, o null. */
  missionId: number | null;
  /** Rasgo (por ahora, solo descriptivo). */
  trait: string;
  battles: number;
  victories: number;
  hiredAt: number;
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

export type MissionKind =
  | "ataque" | "espionaje" | "reciclaje" | "exploracion" | "colonizacion" | "puesto" | "terraformacion"
  | "mineria" | "despliegue" | "transporte";

/** Qué hace una flota minera si aparecen piratas. */
export type MiningStance = "huir" | "combatir";

/** Extracción en curso de una flota minera (fase "orbita"). */
export interface MiningState {
  /** Mena por hora de reloj real (ya con la velocidad del universo y la tecnología). */
  perHour: number;
  /** Bodega total de mena (mineras más cargueros). */
  hold: number;
  /** Desde cuándo extrae y lo que ya llevaba antes (si una batalla lo interrumpió). */
  since: number;
  banked: number;
  /** Reparto de la mena del cuerpo (fracciones que suman 1). */
  mix: Resources;
  /** Cuándo aparecen piratas (null: no aparecen). */
  pirateAt: number | null;
  stance: MiningStance;
  /** Bodega llena. */
  fullAt: number;
}
export type MissionTarget =
  | { type: "nido"; nestId: string }
  | { type: "orbita"; planetId: string }
  | { type: "sistema"; coords: Coords }
  | { type: "cuerpo"; coords: Coords; body: string };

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
  /** "orbita": la terraformadora trabajando en su planeta hasta que termina o se la llama. */
  phase: "ida" | "vuelta" | "orbita";
  /** Terraformación: próximo punto de habitabilidad. */
  tickAt?: number | null;
  /** Fase 4: oficial al mando, doctrina y munición cargada. */
  officerId?: number | null;
  doctrine?: Doctrine;
  ammo?: string;
  /** Cargas de munición especial que lleva (se gastan en la batalla). */
  ammoLoaded?: number;
  /** Cargas de munición básica que lleva (se cargan del depósito al salir). */
  basicLoaded?: number;
  /** Asentamiento propio al que vuelve (por defecto, el de salida). */
  returnTo?: string;
  /** Minería: extracción en curso. */
  mining?: MiningState;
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
  kind: "ataque" | "defensa" | "espionaje" | "reciclaje" | "exploracion" | "colonizacion" | "terraformacion" | "mineria" | "transporte" | "despliegue";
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
  /** Exploración: sistema que vio la sonda. */
  system?: { galaxy: number; system: number };
  /** Colonización o terraformación: cuerpo afectado. */
  body?: { coords: Coords; body: string; name: string; habitability?: number };
  /** Texto del resultado (fundación fallida, terraformación terminada…). */
  note?: string;
  /** Munición que gastó la flota del jugador: disparos de cañón y cargas de cada tipo. */
  ammoUsed?: { shots: number; basic: number; special: number; type?: string };
  /** Minería: mena traída o perdida. */
  mined?: Resources;
  read: boolean;
}

export type GameEvent =
  | { at: number; type: "edificio_terminado"; planetId: string; building: BuildingId; level: number }
  | { at: number; type: "produccion_terminada"; planetId: string; unitId: string; count: number; repair: boolean }
  | { at: number; type: "batalla"; reportId: number; title: string; outcome: BattleReport["outcome"] }
  | { at: number; type: "informe"; reportId: number; title: string }
  | { at: number; type: "flota_regresa"; planetId: string; missionId: number }
  | { at: number; type: "flota_desplegada"; planetId: string; missionId: number }
  | { at: number; type: "transporte_entregado"; planetId: string; cargo: Resources }
  | { at: number; type: "incursion_detectada"; raidId: number; nestName: string; arriveAt: number }
  | { at: number; type: "nido_reaparece"; nestName: string; tier: number }
  | { at: number; type: "investigacion_terminada"; tech: TechId; level: number }
  | { at: number; type: "colonia_fundada"; planetId: string; name: string; kind: BodyOwnership }
  | { at: number; type: "yacimiento_agotado"; planetId: string }
  | { at: number; type: "oficial_asciende"; officerId: number; name: string; level: number }
  | { at: number; type: "oficial_caido"; officerId: number; name: string; captured: boolean }
  | { at: number; type: "academia_terminada"; planetId: string; what: string }
  | { at: number; type: "tripulacion_sube"; planetId: string; classId: string; level: number };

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
  /** Último número de prioridad repartido a una orden (ver game/orders.ts). */
  prioSeq?: number;
  /** Últimos sucesos (para el registro y las notificaciones). */
  log: GameEvent[];
  /** Sistemas explorados por una sonda ("galaxia:sistema"): se ve su habitabilidad y sus recursos. */
  explored: string[];
  /** Habitabilidad actual de los cuerpos terraformados ("galaxia:sistema:cuerpo"). */
  terraform: Record<string, number>;
  /** Oficiales del imperio (fase 4). */
  officers: Officer[];
  /**
   * Hora real (ms) de la última orden del jugador. Sirve para sincronizar la
   * partida entre dispositivos: gana la copia con la orden más reciente.
   */
  actedAt?: number;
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
    kind: "planeta",
    body: "",
    bodyType: "templado",
    maxFields: HOME_FIELDS,
    bonus: {},
    foundedAt: opts.nowMs,
    deposit: null,
  };
  home.body = `p${home.coords.position}`;
  home.ammoStock = 1500;
  const moon = homeMoon(opts.seed, home, opts.nowMs);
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
    planets: [home, moon],
    missions: [],
    nests: createNests(opts.seed, home.coords, opts.nowMs, opts.speed ?? UNIVERSE_SPEED),
    raids: [],
    reports: [],
    nextId: 1,
    log: [],
    explored: [systemKey(home.coords.galaxy, home.coords.system)],
    terraform: {},
    officers: [],
  };
}

/** La luna natural del planeta natal (documento: "Tu planeta inicial tiene una luna natural"). */
export function homeMoon(seed: number, home: Planet, nowMs: number): Planet {
  const sys = generateSystem(seed, home.coords.galaxy, home.coords.system, home.coords);
  const b = sys.bodies.find((x) => x.kind === "luna" && x.parent === home.body);
  return {
    id: "l1",
    name: `Luna de ${home.name}`,
    coords: { ...home.coords },
    kind: "luna",
    body: b?.id ?? `${home.body}l1`,
    bodyType: (b?.type as string) ?? "rocosa",
    size: (() => {
      const s = moonSize(seed, home.coords.galaxy, home.coords.system, b?.id ?? `${home.body}l1`);
      return s === "pequena" ? "mediana" : s;
    })(),
    fields: 1,
    maxFields: 1,
    traits: [],
    bonus: { ...(b?.bonus ?? {}) },
    foundedAt: nowMs,
    deposit: null,
    buildings: emptyBuildings(),
    resources: { ferrita: 0, silicio: 0, helio3: 0 },
    queue: [],
    ...emptyMilitary(),
  };
}

export const emptyMilitary = () => ({
  ships: {} as Record<string, number>,
  damaged: [] as DamagedShip[],
  defenses: {} as Record<string, number>,
  production: emptyProduction(),
  debris: { ferrita: 0, silicio: 0 },
  crews: {} as Record<string, number>,
  ammo: {} as Record<string, number>,
  defenseAmmo: "estandar",
  academy: [] as AcademyItem[],
  ammoStock: 0,
  ammoAuto: true,
});

export const emptyProduction = () =>
  ({ hangar: [], astillero_pequeno: [], astillero_mediano: [], astillero_orbital: [], centro_defensa: [], fabrica_municion: [], dique_lunar: [] }) as Record<FacilityId, ProductionItem[]>;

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
