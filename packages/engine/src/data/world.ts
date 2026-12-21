/**
 * Universo vivo: sucesos que pasan solos en los sistemas cercanos (convoyes,
 * batallas, piratas que se mueven, peticiones de ayuda) y mundos NPC con sus
 * planetas. Los mundos NPC pertenecen a grupos con nombre, pero todavía no son
 * facciones: no hay reputación ni diplomacia.
 */
import type { Resources } from "./buildings";
import type { Goods, GoodId } from "./goods";
import type { Officer } from "../game/state";
import type { BattleResult } from "../combat/types";

/** Coordenadas (copia local del tipo para no depender de game/state en tiempo de ejecución). */
import type { DiplomacyState } from "./diplomacy";

export interface WCoords {
  galaxy: number;
  system: number;
  position: number;
}

export type WorldEventKind =
  | "mercante" | "botin_pirata" | "patrulla" | "mineros" | "mercader" | "colonos" | "reparacion"
  | "batalla" | "guerra_piratas" | "pecio" | "bloqueo" | "senales" | "jefe_elite" | "gran_incursion";

/** Familia de cada suceso (filtros y colores de la interfaz). */
export type WorldEventCat = "trafico" | "batalla" | "piratas" | "peticion" | "restos";

export interface WorldEventDef {
  name: string;
  cat: WorldEventCat;
  /** Lado de las naves NPC: amigas (verde), enemigas (rojo) o neutrales (ámbar). */
  side: "amiga" | "enemiga" | "neutral";
  /** Qué puedes hacer, en una frase. */
  hint: string;
}

export const WORLD_EVENTS: Record<WorldEventKind, WorldEventDef> = {
  mercante: { name: "Convoy mercante", cat: "trafico", side: "neutral", hint: "Escóltalo hasta su destino y te pagan, o asáltalo en el punto de paso." },
  botin_pirata: { name: "Convoy de botín pirata", cat: "piratas", side: "enemiga", hint: "Vuelve a su nido cargado: intercéptalo en el punto de paso y el botín es tuyo." },
  patrulla: { name: "Patrulla de la Vanguardia", cat: "trafico", side: "amiga", hint: "Caza piratas por su cuenta y corta las incursiones en zonas de seguridad alta." },
  mineros: { name: "Mineros independientes", cat: "trafico", side: "neutral", hint: "Protégelos hasta que acaben (pagan) o sáqueales la mena." },
  mercader: { name: "Mercader ambulante", cat: "peticion", side: "amiga", hint: "Vende bienes raros a buen precio durante unas horas." },
  colonos: { name: "Colonos en ruta", cat: "peticion", side: "amiga", hint: "Escóltalos hasta su nuevo mundo: pagan y fundan una colonia vecina." },
  reparacion: { name: "Petición de reparación", cat: "peticion", side: "amiga", hint: "Una nave amiga pide tu dique lunar. Acepta y te paga al terminar." },
  batalla: { name: "Batalla cercana", cat: "batalla", side: "neutral", hint: "Llega antes de que empiece y lucha en un bando. Deja restos para reciclar." },
  guerra_piratas: { name: "Guerra entre bandas", cat: "batalla", side: "enemiga", hint: "Dos nidos se pelean: el que pierde queda débil unas horas." },
  pecio: { name: "Restos a la deriva", cat: "restos", side: "neutral", hint: "Recicla la chatarra y, a veces, rescata una nave dañada." },
  bloqueo: { name: "Bloqueo pirata", cat: "piratas", side: "enemiga", hint: "Un mercado está bloqueado: precios altos y convoyes atacados hasta que lo rompas." },
  senales: { name: "Señales piratas", cat: "piratas", side: "enemiga", hint: "Una banda se está instalando: mientras se monta, el nido es mucho más débil." },
  jefe_elite: { name: "Jefe pirata de élite", cat: "piratas", side: "enemiga", hint: "Viaja a reforzar un nido. Gran recompensa si lo cazas antes de que se vaya." },
  gran_incursion: { name: "Gran incursión", cat: "piratas", side: "enemiga", hint: "Varios nidos se unen contra ti. Ataca sus nidos antes de que salgan." },
};

export const WORLD_CATS: Record<WorldEventCat, string> = {
  trafico: "Tráfico", batalla: "Batallas", piratas: "Piratas", peticion: "Peticiones", restos: "Restos",
};

/** Bando de una batalla NPC. */
export interface NpcSide {
  name: string;
  ships: Record<string, number>;
  defenses?: Record<string, number>;
  pilots: number;
  commander: number;
  pirate: boolean;
  /** Nido o mundo NPC al que pertenece. */
  nestId?: string;
  worldId?: string;
}

/** Una flota del jugador que se unió a un suceso (y qué papel tiene). */
export interface EventJoin {
  missionId: number;
  role: "escolta" | "ataque" | "a" | "b" | "rescate";
}

export interface WorldEvent {
  id: number;
  kind: WorldEventKind;
  title: string;
  text: string;
  /** Dónde ocurre (destino de los viajes; el mercado, el nido o el sistema). */
  coords: WCoords;
  placeName: string;
  /** Viajes NPC: de dónde salen, por dónde pasan y a dónde van. */
  from?: WCoords;
  fromName?: string;
  way?: WCoords;
  startAt: number;
  departAt?: number;
  /** Cuándo pasa por el punto de paso (emboscadas). */
  wayAt?: number;
  arriveAt?: number;
  /** Batalla o amenaza pirata: cuándo ocurre. */
  battleAt?: number;
  threatAt?: number;
  endAt: number;
  /** Próximo instante en que el suceso cambia (Infinity si nada). */
  nextAt: number;
  stage: number;
  /** Naves NPC del suceso (convoy, mineros, bloqueo, élite) y los dos bandos de una batalla. */
  ships?: Record<string, number>;
  /** Lo que vio tu última sonda (si mandaste una). */
  intel?: { at: number; ships: Record<string, number> };
  pilots?: number;
  commander?: number;
  sides?: [NpcSide, NpcSide];
  /** Piratas que amenazan al convoy o a los mineros. */
  threat?: NpcSide;
  loot?: Resources;
  goods?: Goods;
  /** Créditos que paga (escolta, reparación, recompensa). */
  reward?: number;
  /** Parte del pago en bienes (las cisternas pagan la escolta en hélix): se entrega en tu planeta. */
  rewardGoods?: Goods;
  /** Convoy cisterna: lleva hélix. */
  tanker?: boolean;
  /** Pecio: nave rescatable con su casco. */
  wreck?: { id: string; hull: number };
  /** Mercader: ofertas (precio por unidad en créditos). */
  offers?: { item: GoodId; qty: number; price: number }[];
  nestId?: string;
  nestIds?: string[];
  worldId?: string;
  toWorldId?: string;
  stationId?: string;
  planetId?: string;
  raidId?: number;
  /** Fundación de colonia (colonos): cuerpo de destino. */
  colony?: { name: string; position: number };
  /** Colonos de una civilización nueva que llega de fuera (funda su primer mundo). */
  newCiv?: string;
  /** Batalla de una guerra entre civilizaciones: atacante, defensor y el mundo del que sale el atacante. */
  civWar?: { a: string; b: string; fromWorldId: string };
  /** Reparación aceptada. */
  acceptedAt?: number;
  /** Jefe de élite: su nombre. */
  boss?: string;
  /** Gran incursión: alguna de sus incursiones te venció. */
  lost?: boolean;
  joins: EventJoin[];
  /** Resultado (cuando termina). */
  done?: boolean;
  outcome?: string;
  outcomeGood?: boolean;
  doneAt?: number;
  /** Batalla entre NPC que se vio de lejos (no va a tus informes) y su resumen. */
  battle?: BattleResult;
  note?: string;
}

export type NpcWorldKind = "minera" | "comercial" | "agricola" | "industrial" | "fortaleza";

export const NPC_WORLD_KINDS: Record<NpcWorldKind, { name: string; text: string }> = {
  minera: { name: "Colonia minera", text: "Extrae mena de su sistema y la vende en los mercados." },
  comercial: { name: "Puerto comercial", text: "Escala de convoyes: de aquí salen y aquí llegan mercantes." },
  agricola: { name: "Mundo agrícola", text: "Muchos colonos y poca defensa. Blanco habitual de los piratas." },
  industrial: { name: "Mundo industrial", text: "Astilleros y fundiciones: sus convoyes llevan materiales." },
  fortaleza: { name: "Bastión independiente", text: "Bien defendido. Sus patrullas limpian la zona de piratas." },
};

/** Grupos independientes (todavía no son facciones: sin reputación ni diplomacia). */
export const NPC_GROUPS = [
  "Liga Minera de Kessar", "Consorcio Ardel", "Colonos Libres de Ytria", "Casa Moravec", "Hermandad de Halvor", "Compañía Sólaris",
];

export interface NpcWorld {
  id: string;
  name: string;
  group: string;
  kind: NpcWorldKind;
  coords: WCoords;
  level: number;
  foundedAt: number;
  /** Guarnición (naves y defensas). */
  ships: Record<string, number>;
  defenses: Record<string, number>;
  /** Saqueado por piratas: se recupera solo. */
  raidedUntil?: number;
  /** Próxima subida de nivel (si nadie lo saquea). */
  growAt: number;
  /** Colonia fundada por otro mundo. */
  parentId?: string;
  /** Fase 10: lo que vio tu última sonda (para planear y simular el ataque). */
  intel?: { at: number; ships: Record<string, number>; defenses: Record<string, number> };
}

/** Oficial capturado por piratas: se paga el rescate o se asalta el nido. */
export interface Captive {
  officer: Officer;
  nestId: string;
  at: number;
  ransom: number;
}

export interface WorldState {
  /** Universo vivo apagado (partidas de prueba). */
  off?: boolean;
  events: WorldEvent[];
  worlds: NpcWorld[];
  captives: Captive[];
  /** Próxima tirada de sucesos y su número (la semilla de cada tirada). */
  nextSpawnAt: number;
  spawnSeq: number;
  /** Te marcó la Vanguardia (asaltaste a inocentes en zona vigilada): sus patrullas no te ayudan. */
  markedUntil?: number;
  /** Última gran incursión (para espaciarlas). */
  lastGrandAt?: number;
  /** Civilizaciones (los grupos de los mundos vecinos), trueques y diplomacia. */
  diplomacy?: DiplomacyState;
}

export const WORLD = {
  /** Cada cuántas horas de partida se tira un suceso nuevo, y probabilidad de que salga. */
  spawnEveryH: 6,
  spawnChance: 0.8,
  /** Sucesos activos a la vez como máximo. */
  maxActive: 10,
  /** Terminados que se guardan para el historial. */
  keepDone: 6,
  /** Sistemas alrededor de tus planetas donde pasan los sucesos (mín. y máx.). */
  nearMin: 1,
  nearMax: 22,
  /** Alcance de los sensores para ver nidos (sistemas): base y por nivel de Sensores. */
  sensorBase: 10,
  sensorPerLevel: 3,
  /** Alcance de las señales sin confirmar (sistemas). */
  signalRange: 45,
  /** Horas de partida que la Vanguardia te tiene marcado tras asaltar a inocentes en zona vigilada. */
  markedH: 48,
  /** Mundos NPC al empezar y tope. */
  startWorlds: 9,
  maxWorlds: 22,
  /** Horas de partida entre subidas de nivel de un mundo NPC. */
  worldGrowH: 240,
  /** Probabilidad de que una patrulla corte una incursión hacia un planeta en seguridad alta (o baja). */
  patrolIntercept: { alta: 0.4, baja: 0.12, sin_ley: 0 } as const,
  /** Emboscadas a transportes y despliegues según la seguridad del destino. */
  convoyAmbush: { alta: 0.02, baja: 0.08, sin_ley: 0.18 } as const,
  /** Nidos activos como máximo (las señales no crean más). */
  maxNests: 16,
  /** Días (a x1) sin sucesos hostiles al empezar: los de protección de novato. */
  calmDays: 3,
};
