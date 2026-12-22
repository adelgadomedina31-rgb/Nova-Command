import { BUILDING_IDS, HOME_FIELDS, START_CREDITS, type BodyOwnership, type BuildingId, type PlanetTrait, type ResourceId, type Resources } from "../data/buildings";
import { generateSystem, moonSize, isNatalHome, nearestNpcSystem, pickNatalSlot, systemKey, type MoonSize } from "../data/universe";
import { NEST_TYPE_IDS, NEST_TYPES, PIRATE_NAMES, PIRATE_TIERS, PIRATES, type AttackObjective, type NestTypeId } from "../data/pirates";
import type { FacilityId } from "../data/production";
import type { BattleResult, FireOrder, FleetStance, SquadronInput } from "../combat/types";
import type { MaterialId } from "../data/materials";
import type { Doctrine, OrbitalPosture } from "../data/terrain";
import { TECH_IDS, type TechId } from "../data/research";
import type { Goods, ItemId, RecipeId, VaultCat } from "../data/goods";
import type { LineId } from "../data/chains";
import { createRng } from "../rng";
import { emptySupplies, type Supplies } from "../data/weapons";
import type { Formation } from "../data/formations";
import type { ScanAdvice } from "./intel";
import type { WorldState } from "../data/world";
import type { OreId } from "../data/asteroids";
import type { ClusterRecord } from "./asteroids";
import { createWorld } from "../data/worldgen";
import type { BiomeId } from "../data/capital";
import { CENTER_SUPPLIES } from "../data/centers";

/** Versión del formato de partida guardada. Súbela y añade una migración al cambiar el formato. */
export const SCHEMA_VERSION = 36;

/**
 * Id del jugador de esta partida. Hoy solo hay uno; el campo existe para el
 * multijugador: todo lo que pertenece a un imperio (asentamientos, misiones,
 * rutas) guarda su dueño, y el universo (sistemas, nidos, mercados, sucesos)
 * es compartido.
 */
export const PLAYER_ID = "j1";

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
  /** Fase 5b (Alto Mando): materiales y créditos pagados al empezar. */
  paidGoods?: Goods;
  paidCredits?: number;
}

export interface ResearchItem {
  tech: TechId;
  targetLevel: number;
  /** Planeta cuyo laboratorio investiga (y que pagó). */
  planetId: string;
  /** Materiales pagados al empezar (placas, componentes, imanes). */
  paidGoods?: Goods;
  paid: Resources;
  startedAt: number | null;
  finishAt: number | null;
  prio?: number;
  progress?: number;
}

/** Una orden de fabricación (naves o defensas) o de reparación en una instalación. */
export interface ProductionItem {
  kind: "unidad" | "reparacion" | "desguace";
  unitId: string;
  count: number;
  done: number;
  /** Reparación o desguace: casco de cada unidad, en el orden en que se atienden. */
  hulls?: number[];
  /** Lo pagado hasta ahora (cada unidad se paga al empezar a fabricarla). */
  paid: Resources;
  /** Materiales pagados hasta ahora (placas, componentes, imanes). */
  paidGoods?: Goods;
  /** Fase 5: multiplicador del coste (una nave capital hecha en una colonia cuesta ×4). */
  costFactor?: number;
  /** Unidades ya pagadas (done ≤ funded ≤ count). */
  funded?: number;
  prio?: number;
  /** En pausa: fracción hecha de la unidad en curso. */
  progress?: number;
  /** Dique de reparaciones: naves que ocupan plaza ahora mismo (terminan juntas). */
  batch?: number;
  unitMs: number | null;
  startedAt: number | null;
  /** Cuándo termina la próxima unidad (o la tanda del dique). */
  nextAt: number | null;
}

export interface DamagedShip {
  id: string;
  /** Casco restante (0..1). */
  hull: number;
}

/** Qué hacen las naves atracadas que no forman la flota defensora cuando llega un ataque. */
export type DockedOrder = "atracada" | "reserva" | "huir" | "luna";

/**
 * Defensa del planeta: qué naves forman la flota defensora, con cuánta
 * munición y helio-3 salen a combatir, y qué hace el resto de la flota atracada.
 */
export interface PlanetGuard {
  /**
   * Flotas organizadas que defienden (como en un ataque) o ninguna (solo
   * defensas). "todas" y "seleccion" son de partidas antiguas: se leen como
   * todas las flotas del planeta más las naves sin flota.
   */
  mode: "flotas" | "todas" | "seleccion" | "ninguna";
  /** Flotas organizadas del planeta que salen a defenderlo (ids). */
  groups?: number[];
  /** Las naves de combate y de apoyo que no están en ninguna flota también defienden (por defecto, sí). */
  unassigned?: boolean;
  /** Partidas antiguas (modo selección): cuántas de cada clase. */
  ships: Record<string, number>;
  /** Munición con la que sale la flota defensora (% de lo que cabe): se completa desde el depósito al sonar la alarma. */
  ammoPct: number;
  /** Hélix en los tanques (% de lo que cabe): se carga del planeta al sonar la alarma; lo que sobra vuelve. */
  fuelPct: number;
  doctrine: Doctrine;
  /** Fase 8: orden de fuego de la flota defensora. */
  fireOrder?: FireOrder;
  /** Escuadrones de la flota defensora: la estrategia que sigue ante cualquier ataque (v31). */
  squadrons?: SquadronInput[];
  /** Orden para el resto de naves atracadas (también las civiles). */
  others: DockedOrder;
  /** Formación de la flota defensora. */
  formation?: string;
  /**
   * Fase 2 · Postura orbital: alta (espacio abierto, huida fácil), media (el
   * terreno natural) o baja (cobertura, pero huida difícil y más satélites
   * caídos). Manda con Sensores 1 o un oficial en el planeta.
   */
  orbitalPosture: OrbitalPosture;
}

export const defaultGuard = (): PlanetGuard => ({ mode: "flotas", groups: [], unassigned: true, ships: {}, ammoPct: 100, fuelPct: 50, doctrine: "defensa", others: "atracada", formation: "pantalla", orbitalPosture: "media" });

export interface Planet {
  id: string;
  /** Jugador dueño del asentamiento (multijugador). */
  owner: string;
  name: string;
  coords: Coords;
  /** Qué es: planeta (natal o colonia), luna o puesto avanzado. */
  kind: BodyOwnership;
  /** Cuerpo del sistema que ocupa (ver data/universe.ts): p8, p8l1, a3-2… */
  body: string;
  /** Tipo de planeta, de luna o "asteroide". */
  bodyType: string;
  /** Fase 5: bioma del planeta (afinidades y Extractor de menas). Lunas y puestos no tienen. */
  biome?: BiomeId;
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
  /** Fase 8: bienes manufacturados en los escombros (placas, componentes, imanes). */
  debrisGoods?: Partial<Record<MaterialId, number>>;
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
  /** Depósito de munición básica por línea (proyectiles, misiles y celdas de energía). */
  depot: Supplies;
  /** Munición a bordo de las naves atracadas (se reabastece a mano, como reparar). */
  aboard: Supplies;
  /** Munición especial a bordo de las naves atracadas, cargas por tipo (vuelve con ellas de las misiones). */
  specialAboard?: Record<string, number>;
  /** Al volver una flota, descargar su munición especial al polvorín (por defecto se queda a bordo). */
  specialToMagazine?: boolean;
  /** Lo que gastaron en su último combate las flotas de este asentamiento (para reabastecer). */
  lastSupply?: { at: number; reportId: number; used: Supplies; special: number; specialType?: string; specialByType?: Record<string, number> };
  /** La fábrica repone sola el depósito básico (se puede pausar). */
  ammoAuto: boolean;
  /** Fase 5: bienes almacenados (raros y refinados). */
  goods: Goods;
  /** Receta de la Refinería (null: parada). Desde la Fase 3 solo hace hélix. */
  refinery: RecipeId | null;
  /**
   * Fase 3 (industria): ritmo de cada línea de las plantas (0 a 100 %; si no
   * está, apagada) y si la Sobrecarga industrial está encendida.
   */
  industry?: PlanetIndustry;
  /** Ritmo de la Planta de hélix en % (100 por defecto). */
  helixPct?: number;
  /** La Planta de hélix también refina el helio-3 guardado en el tanque (no solo el recién extraído). */
  helixFromStock?: boolean;
  /** Ritmo de la Planta de baterías en % (100 por defecto). Las baterías viven en `goods.bateria`. */
  batteryPct?: number;
  /** Defensa del planeta: flota defensora y órdenes para la flota atracada. */
  guard?: PlanetGuard;
  /** Defensas derribadas (no se pierden del todo): no combaten hasta repararlas en el Centro de defensa. */
  wrecked?: Record<string, number>;
  /** Daño de los edificios por bombardeo (0..1): rinden menos hasta repararlos. */
  buildingDamage?: Partial<Record<BuildingId, number>>;
  /** Ritmo del Cargador de celdas en % (100 por defecto). */
  cellPct?: number;
  /** Fase 4: reparto de la Bóveda subterránea y reserva de munición defensiva (si no está, los valores por defecto). */
  vault?: PlanetVault;
}

/** Fase 4: cómo reparte la Bóveda su capacidad (% por categoría, suman 100) y qué % del depósito de munición aparta para las defensas. */
export interface PlanetVault {
  shares: Record<VaultCat, number>;
  ammoReserve: number;
}

export interface PlanetIndustry {
  lines?: Partial<Record<LineId, number>>;
  overload?: boolean;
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
  /** Jefe de la banda (el nombre del nido es «Nivel de Jefe»). */
  boss?: string;
  /** Clase de banda (contrabandistas, saqueadores…). */
  type?: NestTypeId;
  tier: number;
  coords: Coords;
  terrainId: string;
  ships: Record<string, number>;
  defenses: Record<string, number>;
  loot: Resources;
  debris: { ferrita: number; silicio: number };
  /** Fase 8: bienes manufacturados en los escombros. */
  debrisGoods?: Partial<Record<MaterialId, number>>;
  /** Multiplicador de crecimiento acumulado. */
  growth: number;
  lastGrowthAt: number;
  /** null mientras está activo. */
  destroyedAt: number | null;
  respawnAt: number | null;
  nextRaidAt: number;
  /** Lo último que vio una sonda. */
  intel: PirateIntel | null;
  /** Destrucción total: ya no vuelve (otra banda se instala en otro sistema). */
  gone?: boolean;
  /** Niebla de guerra: ya lo viste (incursión, sonda, señales). Si no, solo se ve dentro del alcance de tus sensores. */
  seen?: boolean;
  /** «Se busca»: recompensa extra por su jefe (crece con el daño que te hace; se cobra con la destrucción total). */
  wanted?: number;
  /** Perdió una guerra entre bandas: débil hasta entonces. */
  weakUntil?: number;
  /** Se está instalando (señales): con pocas naves y sin defensas hasta entonces. */
  foundingUntil?: number;
  /** Un jefe de élite lo refuerza: naves que se irán con él. */
  elite?: { eventId: number; ships: Record<string, number> };
  /** Fase 9: lo que recuerda de tu flota (se rearma con lo que mejor la contrarresta). */
  adapt?: AdaptMemory;
}

export type MissionKind =
  | "ataque" | "espionaje" | "reciclaje" | "exploracion" | "colonizacion" | "puesto" | "terraformacion"
  | "mineria" | "despliegue" | "transporte" | "comercio" | "escolta";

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
  /** Raros que salen con la mena (parte de la mena total por bien), si hay mineros de profundidad. */
  rare?: Goods;
  /** Minería en un cúmulo: generación, orden de prioridad (índices de asteroide), escaneo y parte de mineros de profundidad. */
  cluster?: { gen: number; order: number[]; scanUntil: number; deep: number };
}
export type MissionTarget =
  | { type: "nido"; nestId: string }
  | { type: "orbita"; planetId: string }
  | { type: "sistema"; coords: Coords }
  | { type: "cuerpo"; coords: Coords; body: string }
  /** Un cúmulo de asteroides de un sistema (hueco 0-2). */
  | { type: "cumulo"; coords: Coords; slot: number }
  | { type: "estacion"; stationId: string }
  /** Un suceso del universo vivo: el punto de encuentro y, en una batalla, el bando al que ayudas. */
  | { type: "suceso"; eventId: number; coords: Coords; side?: "a" | "b" }
  /** Un mundo de una civilización vecina (atacarlo o espiarlo). */
  | { type: "mundo"; worldId: string }
  /** Interceptar en el espacio una incursión que viene hacia uno de tus planetas, antes de que llegue. */
  | { type: "incursion"; raidId: number; planetId: string };

/** Órdenes de un convoy de comercio: qué vender y qué comprar al llegar. */
export interface TradeOrders {
  /** Vender toda la carga que no sea para un contrato. */
  sellAll: boolean;
  /** Qué comprar (unidades) con los créditos del imperio, hasta llenar la bodega. */
  buy: Partial<Record<ItemId, number>>;
}

export interface Mission {
  id: number;
  /** Jugador dueño de la flota (multijugador). */
  owner: string;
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
  /** Ataque: qué busca (saqueo, destruir defensas, bombardeo o destrucción total de un nido). */
  objective?: AttackObjective;
  /** Formación de la flota en combate. */
  formation?: string;
  /** Helio-3 que gastó el viaje de ida (lo que queda en los tanques sirve para maniobrar, huir y volver). */
  fuelOneWay?: number;
  /** Fase 4: oficial al mando, doctrina y munición cargada. */
  officerId?: number | null;
  doctrine?: Doctrine;
  /** Munición especial que lleva, cargas por tipo (una por familia de armas; se gastan en la batalla). */
  ammoLoads?: Record<string, number>;
  /** Antiguo (hasta v15): un solo tipo de munición especial. Ahora `ammoLoads`. */
  ammo?: string;
  ammoLoaded?: number;
  /** Antiguo (v10): cargas de munición básica. Ahora `loaded`. */
  basicLoaded?: number;
  /** Munición a bordo por línea (proyectiles, misiles, celdas): sale con las naves. */
  loaded?: Supplies;
  /** Helio-3 cargado en los tanques y el que necesita el viaje de ida y vuelta. */
  fuelLoaded?: number;
  fuelNeed?: number;
  /** Sin combustible para volver: la vuelta va a la deriva (factor de lentitud). */
  drift?: number;
  /** Asentamiento propio al que vuelve (por defecto, el de salida). */
  returnTo?: string;
  /** Minería: extracción en curso. */
  mining?: MiningState;
  /** Fase 5: bienes que lleva (raros y refinados). */
  goods?: Goods;
  /** Comercio: órdenes de compra y venta en el mercado de destino. */
  trade?: TradeOrders;
  /** Ruta automática a la que pertenece. */
  routeId?: number;
  /** Cargueros propios de un centro principal que van en esta flota: no son del jugador y vuelven al centro. */
  center?: Record<string, number>;
  /** Cuándo empezó el tramo de vuelta (si no, al llegar): para dibujar el viaje. */
  legStart?: number;
  /** Dónde está la flota si ya no está en su destino (escoltó un convoy hasta otro sistema). */
  pos?: Coords;
  /** Flota organizada de la que sale, su nombre y su nave insignia (clase). */
  groupId?: number;
  fleetName?: string;
  flagship?: string;
  /** Ataque conjunto: las misiones con el mismo id que llegan a la vez combaten juntas. */
  jointId?: number;
  /** Fase 8: orden de fuego, papel entre flotas y (con «proteger») la misión a la que protege. */
  fireOrder?: FireOrder;
  fleetStance?: FleetStance;
  escortOf?: number;
  /** Sin cuartel: si tras las rondas hay empate, se reagrupa y vuelve a atacar hasta un resultado definitivo. */
  noQuarter?: boolean;
  /** Escuadrones con órdenes propias (de la flota organizada al salir, v31). */
  squadrons?: SquadronInput[];
  /** Fase 8B: va en convoy con las demás flotas de su ataque conjunto (comparten el hélix tras la batalla). */
  convoy?: boolean;
}

/**
 * Fase 8B: fuerza de tarea con llegada sincronizada. Cada flota sale a su hora
 * para llegar todas a la vez; mientras espera sigue atracada en su planeta.
 */
export interface TaskForce {
  /** Igual que el `jointId` de sus misiones. */
  id: number;
  kind: MissionKind;
  target: MissionTarget;
  arriveAt: number;
  fleets: TaskForceFleet[];
}

export interface TaskForceFleet {
  planetId: string;
  ships: Record<string, number>;
  /** Órdenes de la flota (como `FleetOrders`, sin `protects`). */
  orders: Record<string, unknown>;
  launchAt: number;
  /** Índice (en `fleets`) de la flota a la que protege. */
  protects?: number;
  /** Misión creada al salir. */
  missionId?: number;
  /** Por qué no pudo salir. */
  failed?: string;
}

/**
 * Flota organizada de un asentamiento: nombre, nave insignia y las naves que
 * la forman (con sus órdenes por defecto). Se envía de un toque, sola o junto
 * a otras.
 */
export interface FleetGroup {
  id: number;
  planetId: string;
  name: string;
  /** Clase de la nave insignia (una de las suyas): suma puestos de su tipo. */
  flagship?: string;
  ships: Record<string, number>;
  formation?: string;
  doctrine?: Doctrine;
  officerId?: number | null;
  /** Fase 8: orden de fuego y papel entre flotas por defecto. */
  fireOrder?: FireOrder;
  fleetStance?: FleetStance;
  /** Escuadrones dentro de la flota, con su orden (v31). */
  squadrons?: SquadronInput[];
}

export interface Raid {
  id: number;
  nestId: string;
  /** Qué buscan (saqueo, bombardeo o destruir defensas). */
  objective?: AttackObjective;
  planetId: string;
  ships: Record<string, number>;
  launchAt: number;
  arriveAt: number;
  /** Parte de una gran incursión (suceso). */
  grandId?: number;
  /** Ataque de una civilización en guerra contigo (no de un nido): su id y el mundo del que sale. */
  civId?: string;
  worldId?: string;
  /** Sensores: cuándo la ves venir (antes no aparece ni se puede interceptar). */
  detectedAt: number;
  /** Nivel de Sensores con que la detectaste: decide lo que sabes de ella. */
  intelLevel: number;
  /** Ya salió el aviso en el registro. */
  announced?: boolean;
  /** Nombre de quien ataca (nido o civilización); se revela con Sensores 6+. */
  source?: string;
  /** Ataque de una civilización (no de piratas). */
  civ?: boolean;
}

/**
 * Fase 9: bloqueo orbital. Una flota hostil que se queda en la órbita de un
 * mundo tras vencer: corta sus rutas y sus vuelos civiles hasta que la rompes
 * o se va sola (ver game/blockade.ts).
 */
export interface Blockade {
  id: number;
  /** Dueño del mundo bloqueado. */
  owner: string;
  /** Quién bloquea: un nido («nest:<id>»), una civilización («civ:<id>») o, en multijugador, otro jugador. */
  by: string;
  /** Nombre de quien bloquea (nido o civilización). */
  name: string;
  nestId?: string;
  civId?: string;
  worldId?: string;
  planetId: string;
  ships: Record<string, number>;
  pilots: number;
  since: number;
  /** Se levanta sola a esta hora (las naves vuelven a casa). */
  until: number;
  /** Convoyes detenidos y batallas libradas contra él. */
  stopped?: number;
  fights?: number;
}

/** Fase 9: lo que un nido o una civilización recuerda de tu flota (IA adaptativa, ver game/adapt.ts). */
export interface AdaptMemory {
  /** Parte del valor de tus naves de combate que vio por familia (suma 1). */
  mix: Record<"caza" | "ligera" | "media" | "pesada", number>;
  at: number;
  battles: number;
}

export interface BattleReport {
  id: number;
  at: number;
  kind: "ataque" | "defensa" | "espionaje" | "reciclaje" | "exploracion" | "colonizacion" | "terraformacion" | "mineria" | "transporte" | "despliegue" | "comercio" | "escolta" | "suceso";
  title: string;
  /** Lado del jugador en la batalla. */
  playerSide?: "atacante" | "defensor";
  battle?: BattleResult;
  outcome: "victoria" | "derrota" | "empate" | "informe";
  loot?: Resources;
  bounty?: number;
  /** Hélix del viaje de ida y vuelta (para el balance de la operación). */
  fuelSpent?: number;
  collected?: { ferrita: number; silicio: number };
  intel?: PirateIntel;
  defensesRebuilt?: Record<string, number>;
  /** Satélites solares destruidos en un ataque al planeta. */
  satellitesLost?: number;
  /** Asedio a un planeta o un nido: capas, objetivo, flota defensora y lo que pasó al final. */
  siege?: SiegeReport;
  /** Espionaje: análisis de lo que vio la sonda y qué llevar. */
  advice?: ScanAdvice;
  /** Formaciones de los dos bandos (nombre). */
  formations?: { atacante?: string; defensor?: string };
  /** Ataque conjunto: nombres de las flotas que combatieron juntas. */
  fleetNames?: string[];
  /** Exploración: sistema que vio la sonda. */
  system?: { galaxy: number; system: number };
  /** Prospección o minería en un cúmulo: qué había al escanearlo (o al irse). */
  cluster?: { coords: Coords; slot: number; name: string; asteroids: { label: string; ore: OreId; amount: number; left: number }[] };
  /** Colonización o terraformación: cuerpo afectado. */
  body?: { coords: Coords; body: string; name: string; habitability?: number };
  /** Texto del resultado (fundación fallida, terraformación terminada…). */
  note?: string;
  /** Munición que gastó la flota del jugador: disparos de cañón y cargas de cada tipo. */
  ammoUsed?: { shots: number; basic: number; special: number; type?: string; byType?: Record<string, number>; lines?: Supplies; left?: Supplies; planetId?: string };
  /** Minería: mena traída o perdida. */
  mined?: Resources;
  /** Raros traídos (minería) o bienes de un convoy. */
  goods?: Goods;
  /** Botín de bienes rescatado de los restos y almacenes del enemigo (hélix, munición, materiales): lo que subió a bordo o al planeta. */
  salvage?: Goods;
  /** Todo lo que había entre los restos y almacenes (aunque no cupiera en las bodegas). */
  salvageFound?: Goods;
  /** Lo que el enemigo te robó (recursos y bienes del planeta o de la carga de la flota). */
  stolen?: Partial<Record<ItemId, number>>;
  /** Pago en bienes que recibiste (escolta de una cisterna: hélix). */
  received?: Goods;
  /** Nido o suceso del informe (historial de cada nido). */
  nestId?: string;
  /** Fase 10: mundo vecino del informe (espionaje), para atacarlo desde el informe. */
  worldId?: string;
  /** Defensa: planeta atacado (en su órbita quedan los escombros). */
  planetId?: string;
  eventId?: number;
  /** Batalla entre NPC que viste de lejos (no luchaste). */
  npc?: boolean;
  /** Comercio: lo vendido y lo comprado (unidades), los créditos netos y la recompensa de contratos. */
  trade?: { sold: Partial<Record<ItemId, number>>; bought: Partial<Record<ItemId, number>>; credits: number; contracts: number };
  read: boolean;
}

/** Detalle de un asedio para el informe. */
export interface SiegeReport {
  objective: AttackObjective;
  /** Capas del defensor en orden (flota, reserva, órbita, superficie). */
  layers: string[];
  /** ¿Llegó el atacante a la fase final (saqueo o bombardeo)? */
  breached: boolean;
  /** Flota defensora: helio-3 cargado y gastado, munición repuesta al sonar la alarma. */
  guard?: { ships: number; fuelLoaded: number; fuelUsed: number; ammoTopUp: number; fled: boolean; stranded: boolean };
  /** Qué hizo el resto de la flota atracada y lo que perdió en los astilleros. */
  docked?: { order: DockedOrder; ships: number; lost: Record<string, number>; note?: string };
  /** Recursos a salvo en los búnkeres. */
  bunkered?: Resources;
  /** Fase 4: bienes que la Bóveda salvó del saqueo. */
  vaulted?: Goods;
  /** Edificios dañados por el bombardeo (daño total que les queda, 0..1). */
  buildingsHit?: Partial<Record<BuildingId, number>>;
  /** Defensas derribadas (por reparar). */
  wrecked?: Record<string, number>;
  /** Botín o bienes destruidos en el bombardeo. */
  destroyed?: Resources;
  /** Notas sueltas del final del asedio. */
  notes?: string[];
  /** Fase 2: postura orbital con la que se defendió y terreno natural del planeta. */
  posture?: OrbitalPosture;
  naturalTerrain?: string;
}

export type GameEvent =
  | { at: number; type: "edificio_terminado"; planetId: string; building: BuildingId; level: number }
  | { at: number; type: "produccion_terminada"; planetId: string; unitId: string; count: number; repair: boolean; scrap?: boolean }
  | { at: number; type: "batalla"; reportId: number; title: string; outcome: BattleReport["outcome"] }
  | { at: number; type: "informe"; reportId: number; title: string }
  | { at: number; type: "flota_regresa"; planetId: string; missionId: number }
  | { at: number; type: "flota_desplegada"; planetId: string; missionId: number }
  | { at: number; type: "transporte_entregado"; planetId: string; cargo: Resources }
  | { at: number; type: "incursion_detectada"; raidId: number; nestName: string; arriveAt: number; civ?: boolean; unknown?: boolean }
  | { at: number; type: "nido_reaparece"; nestName: string; tier: number }
  | { at: number; type: "nido_nuevo"; nestName: string; tier: number; coords: Coords }
  | { at: number; type: "investigacion_terminada"; tech: TechId; level: number }
  | { at: number; type: "colonia_fundada"; planetId: string; name: string; kind: BodyOwnership }
  | { at: number; type: "puesto_perdido"; name: string }
  | { at: number; type: "yacimiento_agotado"; planetId: string }
  | { at: number; type: "oficial_asciende"; officerId: number; name: string; level: number }
  | { at: number; type: "oficial_caido"; officerId: number; name: string; captured: boolean }
  | { at: number; type: "academia_terminada"; planetId: string; what: string }
  | { at: number; type: "tripulacion_sube"; planetId: string; classId: string; level: number }
  | { at: number; type: "contrato_cumplido"; contractId: string; title: string; reward: number }
  | { at: number; type: "contrato_fallido"; contractId: string; title: string }
  | { at: number; type: "orden_completada"; orderId: number; item: ItemId; side: "compra" | "venta"; qty: number }
  | { at: number; type: "creditos_agotados" }
  | { at: number; type: "suceso_nuevo"; eventId: number; title: string }
  | { at: number; type: "suceso_fin"; eventId: number; title: string; outcome: string }
  | { at: number; type: "rescate"; name: string }
  | { at: number; type: "diplomacia"; civId: string; text: string }
  | { at: number; type: "bloqueo"; planetId: string; name: string; phase: "empieza" | "roto" | "levantado" };

/** Una orden de compra o de venta a precio fijo en el mercado de la región de un puerto. */
export interface MarketOrder {
  id: number;
  planetId: string;
  stationId: string;
  item: ItemId;
  side: "compra" | "venta";
  /** Unidades pedidas y ya cruzadas. */
  qty: number;
  filled: number;
  /** Precio por unidad (antes de impuestos). */
  price: number;
  /** Venta: impuesto que se cobra al cruzar. Compra: créditos reservados que quedan. */
  tax: number;
  reserved: number;
  createdAt: number;
}

export interface MarketState {
  /** Efecto de tus compras y ventas en cada precio ("estacion:bien"): valor y desde cuándo se desvanece. */
  impact: Record<string, { v: number; at: number }>;
  orders: MarketOrder[];
  /** Última hora de mercado procesada (las órdenes se cruzan en cada hora de partida). */
  lastTick: number;
}

export type ContractKind = "entrega" | "caza";

/** Un contrato del tablón (se genera cada día de partida) o aceptado. */
export interface Contract {
  id: string;
  kind: ContractKind;
  title: string;
  /** Entrega: qué, cuánto y dónde. */
  item?: ItemId;
  qty?: number;
  stationId?: string;
  /** Caza: nido a destruir. */
  nestId?: string;
  reward: number;
  /** Plazo desde que se acepta (ms de reloj real). */
  durationMs: number;
  acceptedAt?: number;
  deadline?: number;
  status?: "activo" | "cumplido" | "fallido";
  doneAt?: number;
}

/** Fase 7: lo que se mueve en una regla de ruta (un recurso, un bien o «todos los bienes»). */
export type RouteItem = ItemId | "bienes";

/**
 * Regla de una ruta logística para un recurso o bien:
 * - exportar: lleva todo lo que pase de `level` en el origen (el origen se queda con `level`);
 * - importar: lleva lo que falte para que el destino tenga `level`.
 */
export interface RouteRule {
  item: RouteItem;
  mode: "exportar" | "importar";
  level: number;
}

/** Por qué una ruta está en pausa (se reanuda sola cuando se arregla). */
export type RoutePauseReason = "sin_naves" | "sin_escolta" | "destino_lleno" | "sin_helix" | "bloqueo" | "nada" | "fallo";

/** Ruta logística automática entre dos asentamientos propios (Fase 7). */
export interface Route {
  id: number;
  /** Jugador dueño de la ruta (multijugador). */
  owner: string;
  from: string;
  to: string;
  /** Reglas por recurso: exportar excedente o importar hasta un mínimo. */
  rules: RouteRule[];
  /** Naves de carga: siempre las mismas (fijas) o las libres del origen en cada viaje (auto). */
  assign: "fijas" | "auto";
  /** Naves fijas de la ruta (con `assign: "fijas"`). */
  ships: Record<string, number>;
  /** Auto: como mucho cuántas naves de carga lleva un viaje. */
  maxShips?: number;
  /** Auto: cuántas naves de carga se quedan siempre libres en el origen. */
  reserve?: number;
  /** Escolta armada opcional: naves de guerra que acompañan cada viaje. */
  escort?: Record<string, number>;
  active: boolean;
  missionId: number | null;
  /** Si no pudo salir, cuándo se vuelve a intentar. */
  nextTryAt: number | null;
  /** Por qué no salió el último intento (se borra al salir). */
  pause?: { reason: RoutePauseReason; detail: string; since: number } | null;
  trips: number;
  /** Unidades enviadas en total (recursos y bienes). */
  sent?: number;
  /** Fase 9: emboscadas sufridas por los convoyes de la ruta. */
  ambushes?: number;
  /** Cargueros automáticos del centro principal del origen: no cuenta para el límite de rutas ni pide Comercio. */
  center?: CenterExports;
  /** Antiguo (hasta v25): lo que se dejaba en el origen. Ahora reglas de «exportar». */
  keep?: Resources;
  /** Antiguo (hasta v25): llevar también los bienes. Ahora la regla «bienes». */
  goods?: boolean;
}

/** Qué manda un centro principal: grupos de carga que se encienden por separado. */
export type CargoGroup = "basicos" | "helix" | "municion" | "menas" | "intermedios" | "refinados" | "baterias";

/** Envíos automáticos de un centro principal con sus propios cargueros (ver game/centers.ts). */
export interface CenterExports {
  on: boolean;
  /** Cuándo sale: cada cierto tiempo o al juntar una cantidad. */
  mode: "tiempo" | "cantidad";
  /** Horas de reloj real entre salidas. */
  everyH: number;
  /** Unidades que se juntan antes de salir. */
  amount: number;
  /** Parte de cada almacén que se queda siempre en el asentamiento (%). */
  keepPct: number;
  groups: Partial<Record<CargoGroup, boolean>>;
  /** Cargueros perdidos que el centro aún no ha repuesto. */
  lost: Record<string, number>;
  rebuildAt: number | null;
  /** Modo «tiempo»: hora de la próxima salida. */
  dueAt: number;
}

export interface GameState {
  schemaVersion: number;
  seed: number;
  speed: GameSpeed;
  createdAt: number;
  /** Último instante (ms) hasta el que se ha calculado la partida. */
  now: number;
  /** El jugador de esta partida: `id` es su dueño en planetas, misiones y rutas. */
  player: { id: string; name: string };
  /**
   * Id del planeta natal (la capital). No es siempre `planets[0]`: el orden de
   * la lista no debe decidir nada.
   */
  homeId: string;
  credits: number;
  research: Record<TechId, number>;
  /** Cola de investigación global (una investigación a la vez). */
  researchQueue: ResearchItem[];
  planets: Planet[];
  missions: Mission[];
  nests: PirateNest[];
  raids: Raid[];
  /** Tregua pirata: hasta entonces ningún nido lanza otra incursión contra ti (0 = sin tregua). */
  piratesCalmUntil: number;
  reports: BattleReport[];
  /** Contador para ids de misiones, incursiones e informes. */
  nextId: number;
  /** Último número de prioridad repartido a una orden (ver game/orders.ts). */
  prioSeq?: number;
  /** Últimos sucesos (para el registro y las notificaciones). */
  log: GameEvent[];
  /** Sistemas explorados por una sonda ("galaxia:sistema"): se ve su habitabilidad y sus recursos. */
  explored: string[];
  /** Cúmulos de asteroides con algo que recordar ("galaxia:sistema:hueco"). */
  asteroids?: Record<string, ClusterRecord>;
  /** Habitabilidad actual de los cuerpos terraformados ("galaxia:sistema:cuerpo"). */
  terraform: Record<string, number>;
  /** Oficiales del imperio (fase 4). */
  officers: Officer[];
  /** Fase 5: mercado (órdenes e impacto de tus operaciones), contratos y rutas automáticas. */
  market: MarketState;
  contracts: Contract[];
  routes: Route[];
  /** Fase 9: bloqueos orbitales sobre tus mundos. */
  blockades: Blockade[];
  /** Universo vivo: sucesos, mundos NPC y oficiales cautivos. */
  world: WorldState;
  /** Formaciones de flota (las de serie, editables, y las del jugador). Sin dato: las de serie. */
  formations?: Formation[];
  /** Flotas organizadas con nombre y nave insignia. */
  fleetGroups?: FleetGroup[];
  /** Fase 8B: fuerzas de tarea con llegada sincronizada que aún tienen flotas por salir. */
  taskForces?: TaskForce[];
  /** Fase 10: plantillas de misión del asistente (composición, órdenes y ayudas). */
  missionTemplates?: import("./templates").MissionTemplate[];
  /**
   * Hora real (ms) de la última orden del jugador. Sirve para sincronizar la
   * partida entre dispositivos: gana la copia con la orden más reciente.
   */
  actedAt?: number;
  /**
   * Fase 5b: sin eras (las partidas de prueba que fijan la velocidad). En la
   * partida real no existe: las eras del Alto Mando bloquean edificios,
   * tecnologías y naves.
   */
  noEras?: true;
  /** Fase 5b: memoria del nivel de poder (sube al momento y baja despacio). */
  power?: { peak: number; at: number };
  /** Fase 5b: Gloria de combate entre jugadores (empieza en 1.000). */
  glory?: number;
}

export const MAX_REPORTS = 40;

export const MAX_LOG = 200;

/** El planeta natal (la capital del imperio), sin depender del orden de la lista. */
export function homePlanet(state: GameState): Planet {
  return state.planets.find((p) => p.id === state.homeId) ?? state.planets[0]!;
}

export function pushLog(state: GameState, e: GameEvent) {
  state.log.push(e);
  if (state.log.length > MAX_LOG) state.log.splice(0, state.log.length - MAX_LOG);
}

export interface NewGameOptions {
  seed: number;
  nowMs: number;
  /** Solo para pruebas y simuladores; por defecto, UNIVERSE_SPEED. */
  speed?: GameSpeed;
  /**
   * Universo vivo (sucesos y mundos NPC que actúan solos). Por defecto, encendido
   * en la partida real y apagado en las de prueba (las que fijan `speed`), para
   * que las pruebas de otras reglas no dependan de lo que pase alrededor.
   */
  livingWorld?: boolean;
  playerName?: string;
  planetName?: string;
  /** Natales ya ocupados en el mismo universo: el jugador nuevo cae en otro sistema. */
  taken?: readonly { galaxy: number; system: number }[];
  /** Fase 5b: eras del Alto Mando. Por defecto encendidas en la partida real y apagadas en las de prueba (las que fijan `speed`). */
  eras?: boolean;
}

export const emptyBuildings = () => Object.fromEntries(BUILDING_IDS.map((b) => [b, 0])) as Record<BuildingId, number>;
export const emptyResearch = () => Object.fromEntries(TECH_IDS.map((t) => [t, 0])) as Record<TechId, number>;

/** Inicio idéntico para todos: un sistema propio (ver pickNatalSlot), minas básicas, central térmica, 500/500 y 1.000 créditos. */
export function createGame(opts: NewGameOptions): GameState {
  const slot = pickNatalSlot(opts.seed, opts.taken ?? [], createRng(opts.seed ^ 0x5ec7).next());
  if (!slot) throw new Error("El universo está lleno: no quedan sistemas natales libres");
  const buildings = emptyBuildings();
  buildings.mina_ferrita = 1;
  buildings.mina_silicio = 1;
  buildings.central_termica = 1;
  const home: Planet = {
    id: "p1",
    owner: PLAYER_ID,
    name: opts.planetName ?? "Planeta natal",
    coords: { galaxy: slot.galaxy, system: slot.system, position: slot.position },
    fields: HOME_FIELDS,
    traits: ["atmosfera", "agua"],
    buildings,
    resources: { ferrita: 500, silicio: 500, helio3: 0 },
    queue: [],
    ...emptyMilitary(),
    kind: "planeta",
    body: "",
    bodyType: "templado",
    biome: "equilibrado",
    maxFields: HOME_FIELDS,
    bonus: {},
    foundedAt: opts.nowMs,
    deposit: null,
  };
  home.body = `p${home.coords.position}`;
  home.depot = { proyectil: 1500, misil: 300, celda: 600 };
  home.goods = { helix: 800 };
  const moon = homeMoon(opts.seed, home, opts.nowMs);
  const nests = createNests(opts.seed, home.coords, opts.nowMs, opts.speed ?? UNIVERSE_SPEED);
  return {
    schemaVersion: SCHEMA_VERSION,
    seed: opts.seed,
    speed: opts.speed ?? UNIVERSE_SPEED,
    createdAt: opts.nowMs,
    now: opts.nowMs,
    player: { id: PLAYER_ID, name: opts.playerName ?? "Comandante" },
    homeId: home.id,
    credits: START_CREDITS,
    research: emptyResearch(),
    researchQueue: [],
    planets: [home, moon],
    missions: [],
    nests,
    raids: [],
    piratesCalmUntil: 0,
    reports: [],
    nextId: 1,
    log: [],
    explored: [systemKey(home.coords.galaxy, home.coords.system)],
    terraform: {},
    officers: [],
    market: { impact: {}, orders: [], lastTick: opts.nowMs },
    contracts: [],
    routes: [],
    blockades: [],
    world: { ...createWorld(opts.seed, home.coords, opts.nowMs, opts.speed ?? UNIVERSE_SPEED, nests.map((n) => n.coords.system)), off: !(opts.livingWorld ?? opts.speed === undefined) || undefined },
    ...((opts.eras ?? opts.speed === undefined) ? {} : { noEras: true as const }),
    glory: 1000,
  };
}

/** La luna natural del planeta natal (documento: "Tu planeta inicial tiene una luna natural"). */
export function homeMoon(seed: number, home: Planet, nowMs: number): Planet {
  const sys = generateSystem(seed, home.coords.galaxy, home.coords.system, home.coords);
  const b = sys.bodies.find((x) => x.kind === "luna" && x.parent === home.body);
  return {
    id: "l1",
    owner: home.owner,
    name: `Luna de ${home.name}`,
    coords: { ...home.coords },
    kind: "luna",
    body: b?.id ?? `${home.body}l1`,
    bodyType: (b?.type as string) ?? "rocosa",
    size: (() => {
      const s = moonSize(seed, home.coords.galaxy, home.coords.system, b?.id ?? `${home.body}l1`);
      return s === "pequena" ? "mediana" : s;
    })(),
    // Las casillas las da la Base lunar, que se paga con estos suministros.
    fields: 0,
    maxFields: 1,
    traits: [],
    bonus: { ...(b?.bonus ?? {}) },
    foundedAt: nowMs,
    deposit: null,
    buildings: emptyBuildings(),
    resources: { ...CENTER_SUPPLIES },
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
  depot: emptySupplies(),
  aboard: emptySupplies(),
  ammoAuto: true,
  goods: {} as Goods,
  refinery: null as RecipeId | null,
  guard: defaultGuard(),
  wrecked: {} as Record<string, number>,
  buildingDamage: {} as Partial<Record<BuildingId, number>>,
});

export const emptyProduction = () =>
  ({ hangar: [], astillero_pequeno: [], astillero_mediano: [], astillero_orbital: [], centro_defensa: [], fabrica_municion: [], dique_lunar: [], dique_reparacion: [] }) as Record<FacilityId, ProductionItem[]>;

const NEST_PLACES: { dSystem: number; terrainId: string }[] = [
  { dSystem: 0, terrainId: "abierto" },
  { dSystem: 2, terrainId: "asteroides" },
  { dSystem: 5, terrainId: "nebulosa" },
];
const NEST_TERRAINS = ["abierto", "asteroides", "nebulosa", "estrella"];
const H = 3_600_000;

/** Flota, defensas y botín de un nido recién instalado según su nivel y su clase. */
export function nestBase(tier: number, type: NestTypeId = "saqueadores") {
  const t = PIRATE_TIERS[Math.max(0, Math.min(PIRATE_TIERS.length, tier) - 1)]!;
  const k = NEST_TYPES[type] ?? NEST_TYPES.saqueadores;
  const scale = (r: Record<string, number>, f: number) => {
    const out: Record<string, number> = {};
    for (const [u, n] of Object.entries(r)) {
      const v = Math.max(n > 0 ? 1 : 0, Math.round(n * f));
      if (v > 0) out[u] = v;
    }
    return out;
  };
  const ships = scale(t.ships, k.ships);
  if (k.fighters) ships.caza_ligero = (ships.caza_ligero ?? 0) + Math.round((ships.fragata_escolta ?? 0) * k.fighters);
  return {
    ships, defenses: scale(t.defenses, k.defenses),
    loot: { ferrita: Math.round(t.loot.ferrita * k.loot), silicio: Math.round(t.loot.silicio * k.loot), helio3: Math.round(t.loot.helio3 * k.loot) } as Resources,
  };
}

/** Un nido nuevo de un nivel y una clase en unas coordenadas. */
export function makeNest(
  id: string, tier: number, type: NestTypeId, boss: string, coords: Coords, terrainId: string, nowMs: number, raidsFrom: number, rngNext: number, speed: GameSpeed,
): PirateNest {
  const t = PIRATE_TIERS[tier - 1]!;
  const k = NEST_TYPES[type];
  const base = nestBase(tier, type);
  return {
    id, name: `${t.name} de ${boss}`, boss, type, tier, coords, terrainId,
    ships: base.ships, defenses: base.defenses, loot: base.loot,
    debris: { ferrita: 0, silicio: 0 },
    growth: 1,
    lastGrowthAt: Math.max(nowMs, raidsFrom),
    destroyedAt: null,
    respawnAt: null,
    nextRaidAt: Math.max(nowMs, raidsFrom) + (rngNext * PIRATES.raidEveryH * k.raidEvery * H) / speed,
    intel: null,
  };
}

/**
 * Nidos al empezar (cada uno en un sistema para NPC): los tres de siempre cerca del planeta natal (Guarida, Nido
 * y Fortín, de saqueadores) y otros repartidos por la galaxia, de varias
 * clases y niveles: cuanto más lejos, más fuertes.
 */
export function createNests(seed: number, home: Coords, nowMs: number, speed: GameSpeed): PirateNest[] {
  const rng = createRng(seed ^ 0x5eed);
  const names = [...PIRATE_NAMES];
  const pick = () => names.splice(rng.int(names.length), 1)[0] ?? `Pirata ${rng.int(1000)}`;
  const shared = isNatalHome(seed, home);
  const taken = new Set<number>();
  const nests = PIRATE_TIERS.slice(0, 3).map((t, i) => {
    const raidsFrom = nowMs + (Math.max(PIRATES.protectionDays, t.raidsFromDay) * 24 * H) / speed;
    const place = NEST_PLACES[i]!;
    const boss = pick();
    let system = Math.max(1, Math.min(499, home.system + place.dSystem));
    if (shared) system = nearestNpcSystem(home.galaxy, home.system, taken);
    taken.add(system);
    const position = system === home.system ? (home.position <= 13 ? home.position + 2 : home.position - 2) : 1 + rng.int(15);
    const n = makeNest(`n${i + 1}`, t.tier, "saqueadores", boss, { galaxy: home.galaxy, system, position }, place.terrainId, nowMs, raidsFrom, rng.next(), speed);
    // Los tres primeros se conocen desde el principio, aunque no estén en tu sistema.
    if (shared) n.seen = true;
    return n;
  });
  for (let i = 0; i < PIRATES.extraNests; i++) {
    const n = spreadNest(seed, rng, `n${i + 4}`, home, pick(), nowMs, speed, 1, taken);
    taken.add(n.coords.system);
    nests.push(n);
  }
  return nests;
}

/** Un nido en un sistema al azar de la galaxia, a 6–60 sistemas: más lejos, más nivel. */
export function spreadNest(seed: number, rng: { next(): number; int(n: number): number }, id: string, home: Coords, boss: string, nowMs: number, speed: GameSpeed, minTier = 1, taken: ReadonlySet<number> = new Set()): PirateNest {
  const d = PIRATES.spreadMin + rng.int(PIRATES.spreadMax - PIRATES.spreadMin + 1);
  const sign = rng.next() < 0.5 ? -1 : 1;
  let system = home.system + sign * d;
  if (system < 1 || system > 499) system = home.system - sign * d;
  system = Math.max(1, Math.min(499, system));
  // En el universo repartido, los nidos van en los sistemas para NPC.
  if (isNatalHome(seed, home)) system = nearestNpcSystem(home.galaxy, system, taken);
  const tier = Math.max(minTier, Math.min(PIRATE_TIERS.length, 1 + Math.floor((d / PIRATES.spreadMax) * (PIRATE_TIERS.length - 1) + rng.next() * 0.99)));
  const type = NEST_TYPE_IDS[rng.int(NEST_TYPE_IDS.length)]!;
  const t = PIRATE_TIERS[tier - 1]!;
  const raidsFrom = nowMs + (Math.max(PIRATES.protectionDays, t.raidsFromDay) * 24 * H) / speed;
  return makeNest(id, tier, type, boss, { galaxy: home.galaxy, system, position: 1 + rng.int(15) }, NEST_TERRAINS[rng.int(NEST_TERRAINS.length)]!, nowMs, raidsFrom, rng.next(), speed);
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
