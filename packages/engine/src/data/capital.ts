/**
 * Fase 5 · El planeta natal como capital y colonias especializadas.
 *
 * - Capacidad de mando (decisión 12, blanda): cada colonia cuenta 3 puntos,
 *   cada luna 1 y cada puesto avanzado 0,5. El Alto Mando (solo en la
 *   capital) da 10 + 4 por nivel, y Administración imperial 2 más por nivel.
 *   Por cada punto de más, los asentamientos (no la capital) producen un 4 %
 *   menos, hasta un −60 %.
 * - Astillero Capital (decisión 13): las naves XL (capitales) solo se
 *   fabrican en la capital con Astillero Capital, o en una colonia con
 *   Astillero orbital 8 y la capital con Alto Mando 6, a coste ×4.
 * - Biomas (decisión 14): cada planeta tiene uno, calculado de la semilla.
 *   Sus edificios afines van un 25 % más rápido y gastan un 20 % menos de
 *   energía.
 * - Extractor de menas (decisión 15): solo en los biomas con mena, a ritmo bajo.
 */
import type { BuildingId } from "./buildings";
import type { GoodId } from "./goods";

export const COMMAND = {
  /** Puntos de mando que gasta cada tipo de asentamiento (la capital no cuenta). */
  cost: { planeta: 3, luna: 1, puesto: 0.5 },
  /** Capacidad sin Alto Mando, y lo que suma cada nivel. */
  base: 10,
  perLevel: 4,
  /** Lo que suma cada nivel de Administración imperial. */
  perAdminLevel: 2,
  /** Producción que se pierde por cada punto de más, y el tope. */
  penaltyPerPoint: 0.04,
  maxPenalty: 0.6,
};

export const CAPITAL_YARD = {
  /** En una colonia: Astillero orbital mínimo y Alto Mando de la capital. */
  colonyOrbital: 8,
  colonyCommand: 6,
  /** Coste de una nave XL hecha en una colonia. */
  colonyCostFactor: 4,
};

export type BiomeId = "ferrico" | "siliceo" | "volatil" | "equilibrado";
export const BIOME_IDS: readonly BiomeId[] = ["ferrico", "siliceo", "volatil", "equilibrado"];

export interface BiomeDef {
  id: BiomeId;
  name: string;
  /** Edificios afines: +25 % de velocidad y −20 % de energía. */
  affinity: BuildingId[];
  /** Lo que saca el Extractor de menas (peso por mena); vacío: no se puede construir. */
  ore: Partial<Record<GoodId, number>>;
  description: string;
}

export const BIOME = {
  /** Velocidad extra de los edificios afines. */
  speed: 0.25,
  /** Energía que se ahorran los edificios afines. */
  energy: 0.2,
};

export const BIOMES: Record<BiomeId, BiomeDef> = {
  ferrico: {
    id: "ferrico", name: "Férrico", affinity: ["mina_ferrita", "fundicion", "laminadora"], ore: { titanita: 1, cobre: 0.4 },
    description: "Corteza tectónica cargada de hierro: minas de ferrita, Fundición y Laminadora. Su Extractor de menas saca titanita y algo de cobre.",
  },
  siliceo: {
    id: "siliceo", name: "Silíceo", affinity: ["mina_silicio", "planta_electromagnetica", "fabrica_componentes"], ore: { cobre: 1, neodimio: 0.25 },
    description: "Desiertos de arena y cuarzo: minas de silicio, Planta electromagnética y Fábrica de componentes. Su Extractor de menas saca cobre y algo de neodimio.",
  },
  volatil: {
    id: "volatil", name: "Volátil", affinity: ["extractor_helio3", "planta_helix", "refineria"], ore: {},
    description: "Hielos, mares y gases: helio-3, Planta de hélix y Refinería. No tiene menas que extraer.",
  },
  equilibrado: {
    id: "equilibrado", name: "Equilibrado", affinity: ["fabrica_municion", "cargador_celdas", "planta_baterias"], ore: { cobre: 0.6, titanita: 0.3 },
    description: "Un mundo templado sin extremos, bueno para vivir: Arsenal, Cargador de celdas y Planta de baterías. Su Extractor de menas saca un poco de cobre y titanita.",
  },
};

/** Extractor de menas: unidades por hora y nivel (curva de las minas), mucho menos que un cúmulo de asteroides. */
export const ORE_FACTOR = 0.8;

/** Probabilidad de cada bioma según el tipo de planeta. */
const BIOME_ODDS: Record<string, [BiomeId, number][]> = {
  templado: [["equilibrado", 0.6], ["ferrico", 0.15], ["siliceo", 0.15], ["volatil", 0.1]],
  oceanico: [["volatil", 0.55], ["equilibrado", 0.35], ["siliceo", 0.1]],
  arido: [["ferrico", 0.45], ["siliceo", 0.4], ["equilibrado", 0.15]],
  helado: [["volatil", 0.8], ["siliceo", 0.2]],
  volcanico: [["ferrico", 0.7], ["siliceo", 0.2], ["volatil", 0.1]],
  sin_atmosfera: [["siliceo", 0.55], ["ferrico", 0.35], ["equilibrado", 0.1]],
  gaseoso: [["volatil", 1]],
};

const hash = (...xs: number[]) => {
  let h = 0x9e3779b9;
  for (const x of xs) {
    h ^= x >>> 0;
    h = Math.imul(h, 0x85ebca6b) >>> 0;
    h ^= h >>> 15;
  }
  return h >>> 0;
};

/**
 * Bioma de un planeta: sale de la semilla, el sistema y el cuerpo (siempre el
 * mismo, sin guardarlo) y depende de su tipo. Lunas y asteroides no tienen.
 */
export function biomeOf(seed: number, galaxy: number, system: number, bodyId: string, type: string): BiomeId | undefined {
  const odds = BIOME_ODDS[type];
  if (!odds) return undefined;
  let h = hash(seed, 0xb10e, galaxy, system);
  for (let i = 0; i < bodyId.length; i++) h = hash(h, bodyId.charCodeAt(i));
  let roll = (h % 10_000) / 10_000;
  for (const [id, w] of odds) {
    roll -= w;
    if (roll < 0) return id;
  }
  return odds[odds.length - 1]![0];
}

/** ¿Es ese edificio afín al bioma? */
export const biomeAffine = (biome: BiomeId | undefined, b: BuildingId) => !!biome && BIOMES[biome].affinity.includes(b);
