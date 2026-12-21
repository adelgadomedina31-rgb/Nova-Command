/**
 * Diplomacia: los grupos de los mundos vecinos son civilizaciones con su
 * carácter (pacíficas, mercantiles, neutrales, expansionistas o belicosas).
 * Crecen, fundan mundos nuevos, piden comerciar, se enemistan, declaran la
 * guerra y atacan. La Embajada abre la diplomacia y la mejora por niveles.
 */
import type { AdaptMemory } from "../game/state";
import type { ResourceId } from "./buildings";

export type Temper = "pacifica" | "mercantil" | "neutral" | "expansionista" | "belicosa";

export interface TemperDef {
  name: string;
  text: string;
  /** Actitud hacia ti a la que tiende sin nada que la mueva (−100 a 100). */
  base: number;
  /** Probabilidad de proponerte un trueque en cada turno de reflexión. */
  trade: number;
  /** Ritmo de expansión (1 = normal). */
  expand: number;
  /** Ganas de guerra (0 = nunca la declaran). */
  aggression: number;
}

export const TEMPERS: Record<Temper, TemperDef> = {
  pacifica: { name: "Pacífica", text: "Quieren vivir tranquilos. Nunca declaran la guerra y agradecen el comercio.", base: 40, trade: 0.35, expand: 0.6, aggression: 0 },
  mercantil: { name: "Mercantil", text: "Viven del comercio: te piden trueques a menudo y cuidan a sus socios.", base: 25, trade: 0.6, expand: 0.9, aggression: 0.15 },
  neutral: { name: "Neutral", text: "Van a lo suyo. Comercian si les conviene y se defienden si los atacas.", base: 0, trade: 0.25, expand: 1, aggression: 0.35 },
  expansionista: { name: "Expansionista", text: "Fundan mundos sin parar y ven tus colonias como un estorbo. Si crecen cerca de ti, habrá roces.", base: -25, trade: 0.15, expand: 1.8, aggression: 0.8 },
  belicosa: { name: "Belicosa", text: "Desconfían de todos y buscan pelea. Si no los tienes contentos con regalos o trueques, te declaran la guerra.", base: -56, trade: 0.05, expand: 1.3, aggression: 1 },
};

/** Carácter de cada grupo (los de la partida; uno nuevo sale neutral). */
export const GROUP_TEMPER: Record<string, Temper> = {
  "Liga Minera de Kessar": "mercantil",
  "Colonos Libres de Ytria": "pacifica",
  "Compañía Sólaris": "mercantil",
  "Consorcio Ardel": "neutral",
  "Casa Moravec": "expansionista",
  "Hermandad de Halvor": "belicosa",
};

/** Civilizaciones que pueden llegar de fuera de la región con una colonizadora y una flota pequeña. */
export const NEW_CIVS: { name: string; temper: Temper }[] = [
  { name: "Nómadas de Corvan", temper: "belicosa" },
  { name: "Peregrinos de Lys", temper: "pacifica" },
  { name: "Clan Tarsk", temper: "expansionista" },
  { name: "Gremio de Oruma", temper: "mercantil" },
  { name: "Exiliados de Veyra", temper: "neutral" },
  { name: "Dominio Kael", temper: "expansionista" },
  { name: "Cofradía de Ishar", temper: "mercantil" },
  { name: "Hijos de Áster", temper: "pacifica" },
];
for (const c of NEW_CIVS) GROUP_TEMPER[c.name] = c.temper;

/** Guerra entre dos civilizaciones (sin ti): se atacan los mundos y pueden conquistarlos. */
export interface NpcWar {
  a: string;
  b: string;
  since: number;
  until: number;
  /** Próxima batalla. */
  nextAt: number;
  battles: number;
  conquests: number;
}

export type DiploStatus = "guerra" | "hostil" | "tensa" | "neutral" | "cordial" | "amistosa" | "aliada";

export const DIPLO_STATUS: Record<DiploStatus, { name: string; tone: "bad" | "warn" | "info" | "good" }> = {
  guerra: { name: "En guerra", tone: "bad" },
  hostil: { name: "Hostil", tone: "bad" },
  tensa: { name: "Tensa", tone: "warn" },
  neutral: { name: "Neutral", tone: "info" },
  cordial: { name: "Cordial", tone: "good" },
  amistosa: { name: "Amistosa", tone: "good" },
  aliada: { name: "Aliada", tone: "good" },
};

export type PactKind = "no_agresion" | "alianza";

export const PACTS: Record<PactKind, { name: string; text: string; embassy: number; attitude: number }> = {
  no_agresion: { name: "Pacto de no agresión", text: "No te declaran la guerra mientras dure. Romperlo (atacarles) enfada a todas las civilizaciones.", embassy: 4, attitude: 20 },
  alianza: { name: "Alianza", text: "Trueque sin comisión y con más volumen, y regalos de recursos de vez en cuando. Romperla enfada mucho a todos.", embassy: 6, attitude: 60 },
};

/** Una propuesta de trueque que te hace una civilización (o la paz que piden en guerra). */
export interface CivOffer {
  kind: "trueque" | "paz";
  give?: ResourceId;
  get?: ResourceId;
  /** Lo que das por hora (de `give`). */
  perH?: number;
  at: number;
  expiresAt: number;
}

export interface CivWar {
  since: number;
  by: "jugador" | "ellos";
  /** Próximo ataque a tus planetas. */
  nextAttackAt: number;
  attacks: number;
  /** Cansancio de guerra (0 a 100): con mucho, piden la paz o la aceptan. */
  weariness: number;
}

export interface CivNote {
  at: number;
  text: string;
  tone: "good" | "bad" | "info";
}

export interface Civ {
  id: string;
  /** El nombre del grupo (los mundos lo llevan en `group`). */
  name: string;
  temper: Temper;
  /** Actitud hacia ti (−100 a 100). */
  attitude: number;
  pact?: PactKind;
  war?: CivWar;
  /** Tregua tras la paz: no vuelven a declarar la guerra hasta entonces. */
  truceUntil?: number;
  /** Próximo turno de reflexión, de expansión y de propuesta. */
  thinkAt: number;
  expandAt: number;
  offerAt: number;
  offer?: CivOffer;
  /** No aceptan otra propuesta de paz hasta entonces. */
  peaceTryAt?: number;
  /** Último regalo (para espaciarlos). */
  giftAt?: number;
  /** Buena voluntad acumulada con regalos (se va perdiendo poco a poco). */
  favor?: number;
  /** Mundos destruidos por ti. */
  razed?: number;
  /** Se quedó sin mundos: desaparece. */
  gone?: boolean;
  /** Recién llegada: las demás no le declaran la guerra hasta entonces. */
  newUntil?: number;
  /** Mercado propio: lo que les falta (pagan más por ello) y lo que les sobra (lo dan más barato). Cambia cada pocos días. */
  needs?: ResourceId;
  surplus?: ResourceId;
  marketUntil?: number;
  /** Fase 9: lo que recuerda de tu flota (sus ataques llevan lo que mejor la contrarresta). */
  adapt?: AdaptMemory;
  history: CivNote[];
}

/**
 * Acuerdo de trueque: das `givePerH` de un recurso por hora y recibes el otro
 * según la tasa del momento (rareza × demanda de la civilización × confianza − comisión).
 */
export interface TradeDeal {
  id: number;
  civId: string;
  planetId: string;
  give: ResourceId;
  get: ResourceId;
  givePerH: number;
  active: boolean;
  createdAt: number;
  /** Desde cuándo funciona sin parar (la confianza crece con el tiempo; apagarlo la reinicia). */
  since: number;
}

export interface DiplomacyState {
  civs: Civ[];
  deals: TradeDeal[];
  /** Próxima cuenta de los totales de los trueques. */
  tallyAt: number;
  /** Guerras entre civilizaciones. */
  npcWars?: NpcWar[];
  /** Próxima llegada de una civilización nueva. */
  arrivalAt?: number;
}

/**
 * Rareza de extracción: cuánto cuesta sacar una unidad (las minas de silicio
 * rinden 2/3 que las de ferrita y el extractor de helio-3, 1/3). El trueque
 * cambia volumen por volumen según esta equivalencia.
 */
export const RARITY: Record<ResourceId, number> = { ferrita: 1, silicio: 1.5, helio3: 3 };

/**
 * Mezcla de varios juegos: acuerdos continuos por hora (como los de Stellaris o
 * Civilization), cambio por rareza con demanda propia de cada civilización que
 * se mueve (como un mercado de Anno u Offworld) y confianza que mejora el
 * cambio cuanto más tiempo dura el acuerdo.
 */
export const BARTER = {
  /** Lo que pagan de más por lo que les falta y lo que ceden de más de lo que les sobra. */
  needBonus: 0.25,
  surplusBonus: 0.2,
  /** Horas de partida que dura su mercado (lo que les falta y les sobra). */
  marketH: 96,
  /** Confianza: +2 % de cambio por día de partida sin interrupción, hasta +15 %. */
  trustPerDay: 0.02,
  trustMax: 0.15,
  /** Actitud que gana la civilización por cada trueque activo y turno. */
  attitudePerTurn: 0.5,
};

export const DIPLO = {
  /** Horas de partida entre turnos de reflexión de cada civilización. */
  thinkH: 6,
  /** Horas de partida entre expansiones (se dividen por el ritmo de su carácter). */
  expandH: 120,
  /** Horas de partida entre propuestas de trueque (como mínimo) y cuánto duran. */
  offerEveryH: 36,
  offerLastsH: 72,
  /** Horas de partida entre ataques en guerra. */
  attackEveryH: 70,
  /** Días de partida al empezar en que nadie te declara la guerra (protección de novato). */
  peaceDays: 40,
  /** Buena voluntad de los regalos: lo que suma a su actitud de equilibrio y lo que se pierde por turno. */
  favorPerGift: 8,
  favorDecay: 0.5,
  favorMax: 40,
  /** Tregua tras firmar la paz (horas de partida). */
  truceH: 120,
  /** Mundos como máximo en la galaxia (todas las civilizaciones). */
  maxWorlds: 36,
  /** Días de partida en que una civilización recién llegada no sufre guerras de otras. */
  newcomerDays: 20,
  /** Lo que cambia la actitud por turno hacia su punto de equilibrio. */
  drift: 2,
  /** Regalo: créditos y actitud que da (una vez al día de partida). */
  giftCredits: 600,
  giftAttitude: 6,
  giftEveryH: 24,
  /** Actitud mínima para aceptar un trueque. */
  tradeMin: -20,
  /** Por debajo de esta actitud pueden declararte la guerra. */
  warBelow: -50,
  /** Guerras entre civilizaciones a la vez, duración (horas de partida) y horas entre batallas. */
  npcWarsMax: 3,
  npcWarH: [240, 480] as [number, number],
  npcBattleH: [30, 60] as [number, number],
  /** Civilizaciones vivas como máximo y horas de partida entre llegadas de nuevas. */
  maxCivs: 11,
  arrivalH: [140, 260] as [number, number],
  /** Sucesos visibles (batallas, colonos) solo a esta distancia de tus planetas; más lejos se resuelven solos. */
  visibleGap: 45,
};

/** Lo que da la Embajada por nivel. */
export const EMBASSY = {
  /** Trueques activos a la vez: 1 + nivel/2. */
  deals: (lvl: number) => (lvl <= 0 ? 0 : 1 + Math.floor(lvl / 2)),
  /** Volumen máximo de un trueque (lo que das por hora, antes de la velocidad del universo). */
  volume: (lvl: number) => (lvl <= 0 ? 0 : Math.round(120 * lvl * Math.pow(1.1, lvl))),
  /** Comisión de la civilización (fracción): 20 % − 2 % por nivel, mínimo 4 %. */
  fee: (lvl: number) => Math.max(0.04, 0.2 - 0.02 * lvl),
  /** Actitud extra a la que tienden las civilizaciones no belicosas (cuerpo diplomático). */
  goodwill: (lvl: number) => 4 * Math.max(0, lvl - 1),
  /** Nivel con el que ves la fuerza y las intenciones de cada civilización. */
  intelLevel: 3,
  /** Puntos que suma a una propuesta de paz por nivel. */
  peacePerLevel: 8,
};

/** Hitos de la Embajada, para la ficha y la pestaña. */
export const EMBASSY_MILESTONES: { level: number; text: string }[] = [
  { level: 1, text: "Abre la Diplomacia: contacto con todas las civilizaciones, declarar la guerra, proponer la paz, regalos y 1 trueque." },
  { level: 2, text: "Cuerpo diplomático: las civilizaciones no belicosas te miran mejor con el tiempo (+4 de actitud por nivel desde aquí) y 2 trueques." },
  { level: 3, text: "Inteligencia: ves la fuerza de cada civilización y si planea atacarte." },
  { level: 4, text: "Pacto de no agresión con quien tenga actitud 20 o más. 3 trueques." },
  { level: 6, text: "Alianza con quien tenga actitud 60 o más: trueque sin comisión y regalos. 4 trueques." },
  { level: 8, text: "5 trueques y la comisión mínima (4 %)." },
];

export function diploStatus(c: Civ): DiploStatus {
  if (c.war) return "guerra";
  if (c.pact === "alianza") return "aliada";
  const a = c.attitude;
  if (a <= -50) return "hostil";
  if (a <= -15) return "tensa";
  if (a < 15) return "neutral";
  if (a < 50) return "cordial";
  return "amistosa";
}
