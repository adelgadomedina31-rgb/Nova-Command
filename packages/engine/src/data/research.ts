/**
 * Investigación de las fases 1 y 2. El resto del árbol del documento
 * (armas, escudos, propulsión avanzada, doctrina…) llega con sus fases.
 * Cada tecnología pide nivel de laboratorio y tecnologías previas.
 */
import type { Resources } from "./buildings";

export type TechId =
  | "ingenieria_energetica"
  | "mineria_profunda"
  | "automatizacion"
  | "quimica"
  | "ingenieria_estructural"
  | "electronica"
  | "propulsion_combustion"
  | "balistica"
  | "coheteria"
  | "quimica_municion"
  | "escudos"
  | "sensores"
  | "terraformacion"
  | "administracion_imperial";

export type TechBranch =
  | "Industria"
  | "Química y energía"
  | "Estructura y materiales"
  | "Sensores y guerra electrónica"
  | "Propulsión"
  | "Armas"
  | "Escudos";

export interface TechDef {
  id: TechId;
  name: string;
  branch: TechBranch;
  /** Coste del nivel 1; el nivel N cuesta baseCost · 2^(N-1). */
  baseCost: Resources;
  costGrowth: number;
  /** Nivel de laboratorio necesario (en el planeta que investiga). */
  lab: number;
  requires?: Partial<Record<TechId, number>>;
  /** Qué hace, para la interfaz. */
  effect: string;
}

const t = (d: TechDef) => d;

export const TECHS: Record<TechId, TechDef> = {
  ingenieria_energetica: t({
    id: "ingenieria_energetica", name: "Ingeniería energética", branch: "Química y energía",
    baseCost: { ferrita: 0, silicio: 800, helio3: 400 }, costGrowth: 2, lab: 1,
    effect: "+2 % de energía por nivel. Nivel 1: parque eólico. Nivel 2: represa hidroeléctrica.",
  }),
  mineria_profunda: t({
    id: "mineria_profunda", name: "Minería profunda", branch: "Industria",
    baseCost: { ferrita: 400, silicio: 300, helio3: 0 }, costGrowth: 2, lab: 1,
    effect: "+2 % de producción de las minas por nivel.",
  }),
  automatizacion: t({
    id: "automatizacion", name: "Automatización", branch: "Industria",
    baseCost: { ferrita: 600, silicio: 400, helio3: 200 }, costGrowth: 2, lab: 2,
    requires: { ingenieria_energetica: 1 },
    effect: "Las obras se construyen un 5 % más rápido por nivel.",
  }),
  quimica: t({
    id: "quimica", name: "Química", branch: "Química y energía",
    baseCost: { ferrita: 200, silicio: 600, helio3: 200 }, costGrowth: 2, lab: 1,
    effect: "Base de combustibles y munición. Química 4 abre la energía nuclear.",
  }),
  ingenieria_estructural: t({
    id: "ingenieria_estructural", name: "Ingeniería estructural", branch: "Estructura y materiales",
    baseCost: { ferrita: 800, silicio: 200, helio3: 0 }, costGrowth: 2, lab: 2,
    effect: "Cascos de nave. Necesaria para el hangar y los astilleros (fase 2).",
  }),
  electronica: t({
    id: "electronica", name: "Electrónica", branch: "Sensores y guerra electrónica",
    baseCost: { ferrita: 300, silicio: 600, helio3: 100 }, costGrowth: 2, lab: 2,
    effect: "Base de sensores, sondas y guerra electrónica.",
  }),
  propulsion_combustion: t({
    id: "propulsion_combustion", name: "Propulsión de combustión", branch: "Propulsión",
    baseCost: { ferrita: 400, silicio: 0, helio3: 600 }, costGrowth: 2, lab: 1,
    requires: { quimica: 1 },
    effect: "Motores de cazas, fragatas y cargueros. Cada nivel: +5 % de velocidad.",
  }),
  balistica: t({
    id: "balistica", name: "Balística", branch: "Armas",
    baseCost: { ferrita: 600, silicio: 200, helio3: 0 }, costGrowth: 2, lab: 1,
    requires: { ingenieria_estructural: 1 },
    effect: "Cañones cinéticos: cazas, fragatas, Centinela y Enjambre. +3 % de daño cinético por nivel.",
  }),
  coheteria: t({
    id: "coheteria", name: "Cohetería", branch: "Armas",
    baseCost: { ferrita: 800, silicio: 400, helio3: 200 }, costGrowth: 2, lab: 2,
    requires: { quimica: 1 },
    effect: "Misiles y torpedos: caza-bombardero y lanzamisiles Avispa. +3 % de daño explosivo por nivel.",
  }),
  quimica_municion: t({
    id: "quimica_municion", name: "Química de munición", branch: "Química y energía",
    baseCost: { ferrita: 400, silicio: 800, helio3: 400 }, costGrowth: 2, lab: 3,
    requires: { quimica: 2 },
    effect: "Cargas explosivas para torpedos. Base de la munición avanzada (fase 4).",
  }),
  escudos: t({
    id: "escudos", name: "Escudos", branch: "Escudos",
    baseCost: { ferrita: 200, silicio: 600, helio3: 0 }, costGrowth: 2, lab: 2,
    requires: { ingenieria_energetica: 2 },
    effect: "Escudos deflectores para fragatas y bombarderos. +3 % de escudo por nivel.",
  }),
  sensores: t({
    id: "sensores", name: "Sensores", branch: "Sensores y guerra electrónica",
    baseCost: { ferrita: 200, silicio: 800, helio3: 200 }, costGrowth: 2, lab: 2,
    requires: { electronica: 1 },
    effect: "Sondas de espionaje. Más nivel: ves antes las incursiones que se acercan.",
  }),
  terraformacion: t({
    id: "terraformacion", name: "Terraformación", branch: "Industria",
    baseCost: { ferrita: 1000, silicio: 2000, helio3: 1000 }, costGrowth: 2, lab: 3,
    requires: { quimica: 2, ingenieria_energetica: 2 },
    effect: "Nave colonizadora. Nv 1: terraformar templados (habitabilidad 40 a 60). Nv 2: áridos y oceánicos, y más rápido. Nv 3: helados y volcánicos. Nv 4: cúpulas sin atmósfera. Nv 5: estaciones en gigantes gaseosos.",
  }),
  administracion_imperial: t({
    id: "administracion_imperial", name: "Administración imperial", branch: "Industria",
    baseCost: { ferrita: 2000, silicio: 4000, helio3: 2000 }, costGrowth: 2, lab: 4,
    requires: { terraformacion: 1 },
    effect: "Gobernar más colonias: una más cada 2 niveles (empiezas con 10).",
  }),
};

export const TECH_IDS = Object.keys(TECHS) as TechId[];

/** Bonos de las tecnologías por nivel. */
export const TECH_BONUS = {
  weaponPerLevel: 0.03,
  shieldPerLevel: 0.03,
  speedPerLevel: 0.05,
  energyPerLevel: 0.02,
  miningPerLevel: 0.02,
  automationPerLevel: 0.05,
};

/** Horas de investigación: (Fe + Si) / (1000 · (1 + laboratorio)), como en OGame. */
export const RESEARCH_DIVISOR = 1000;
export const MAX_RESEARCH_QUEUE = 5;
