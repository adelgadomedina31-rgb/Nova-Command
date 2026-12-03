/**
 * Investigación básica de la fase 1. El resto del árbol del documento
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
  | "propulsion_combustion";

export type TechBranch = "Industria" | "Química y energía" | "Estructura y materiales" | "Sensores y guerra electrónica" | "Propulsión";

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
    effect: "Motores de las primeras naves (cazas, sondas y cargueros, fase 2).",
  }),
};

export const TECH_IDS = Object.keys(TECHS) as TechId[];

/** Bonos de las tecnologías por nivel. */
export const TECH_BONUS = {
  energyPerLevel: 0.02,
  miningPerLevel: 0.02,
  automationPerLevel: 0.05,
};

/** Horas de investigación: (Fe + Si) / (1000 · (1 + laboratorio)), como en OGame. */
export const RESEARCH_DIVISOR = 1000;
export const MAX_RESEARCH_QUEUE = 5;
