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
 *   Astillero orbital 8 y la capital con Alto Mando 8, a coste ×4.
 * - Biomas (decisión 14): cada planeta tiene uno, calculado de la semilla.
 *   Sus edificios afines van un 25 % más rápido y gastan un 20 % menos de
 *   energía.
 * - Extractor de menas (decisión 15): solo en los biomas con mena, a ritmo bajo.
 */
import type { BuildingId } from "./buildings";
import type { GoodId } from "./goods";

/**
 * Cupo de asentamientos por era (nivel del Alto Mando de la capital, índice 0
 * a 10): colonias aparte de la capital, y puestos avanzados más lunas (las de
 * la capital no cuentan). Pensado para el multijugador masivo: nadie ocupa
 * media galaxia. Lo que ya tengas por encima del cupo se queda; solo no puedes
 * fundar más hasta subir de era.
 */
export const SETTLE_CAPS = {
  colonias: [2, 2, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  puestos: [3, 3, 3, 4, 5, 6, 7, 8, 10, 11, 12],
} as const;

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
  colonyCommand: 8,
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

// ───────────────────────────── Fase 5b: eras del Alto Mando ─────────────────────────────

/**
 * Cada nivel del Complejo de Alto Mando es una «edad» de tu civilización
 * (como subir de edad en Age of Empires): un coste alto para lo que tienes en
 * esa etapa, hitos que demostrar y una obra larga en tiempo real que no
 * aceleran ni los robots ni la velocidad del universo. Cada nivel solo pide
 * materiales que se pueden fabricar desde dos niveles antes.
 */
export interface EraDef {
  level: number;
  /** Nombre de la era de tu civilización y rango del comandante. */
  era: string;
  rank: string;
  cost: { ferrita: number; silicio: number; helio3: number };
  goods?: Partial<Record<GoodId, number>>;
  credits?: number;
  /** Horas reales de obra. */
  hours: number;
  /** Hitos: colonias, lunas con Base lunar, suma de niveles de tecnología, biomas distintos, edificios en el imperio y tecnologías. */
  milestones: {
    colonies?: number;
    moonBases?: number;
    techLevels?: number;
    biomes?: number;
    buildings?: Partial<Record<BuildingId, number>>;
    tech?: Partial<Record<string, number>>;
  };
  /** Lo que abre, en una frase. */
  unlocks: string;
}

export const ERAS: EraDef[] = [
  { level: 1, era: "Avanzada", rank: "Alférez", cost: { ferrita: 300, silicio: 200, helio3: 0 }, hours: 0.33, milestones: {}, unlocks: "Laboratorio, Hangar, Centro de defensa y Fábrica de robots" },
  {
    level: 2, era: "Asentamiento", rank: "Teniente", cost: { ferrita: 8000, silicio: 5000, helio3: 1500 }, hours: 3,
    milestones: { buildings: { mina_ferrita: 5, mina_silicio: 5, laboratorio: 2 } }, unlocks: "Astillero pequeño (colonizadoras), Base lunar y Dique lunar, Academia, Embajada, búnkeres y baterías",
  },
  {
    level: 3, era: "Dominio", rank: "Capitán", cost: { ferrita: 50000, silicio: 35000, helio3: 12000 }, hours: 8,
    milestones: { colonies: 1, tech: { sensores: 3 } }, unlocks: "Astillero mediano y naves M, Fundición, Refinería y Arsenal",
  },
  {
    level: 4, era: "Protectorado", rank: "Comandante", cost: { ferrita: 180000, silicio: 120000, helio3: 45000 }, goods: { lingote_titanio: 2000 }, hours: 18,
    milestones: { colonies: 2, moonBases: 1, buildings: { fundicion: 2 } }, unlocks: "Laminadora, Planta electromagnética, almacenes de bienes, Red Phalanx lunar, raros y Bóveda",
  },
  {
    level: 5, era: "Federación", rank: "Comodoro", cost: { ferrita: 500000, silicio: 380000, helio3: 130000 }, goods: { placas_titanio: 5000 }, credits: 20000, hours: 36,
    milestones: { colonies: 3, techLevels: 40, buildings: { laminadora: 2 } }, unlocks: "Astillero orbital (naves civiles L), Fábrica de componentes y Extractor de menas",
  },
  {
    level: 6, era: "República estelar", rank: "Contraalmirante", cost: { ferrita: 1_300_000, silicio: 1_000_000, helio3: 380000 }, goods: { placas_titanio: 15000, componentes: 5000 }, credits: 60000, hours: 60,
    milestones: { colonies: 4, biomes: 2, buildings: { astillero_orbital: 2 } }, unlocks: "Naves de combate L y Astillero Capital",
  },
  {
    level: 7, era: "Imperio", rank: "Vicealmirante", cost: { ferrita: 3_200_000, silicio: 2_600_000, helio3: 950000 }, goods: { placas_titanio: 40000, componentes: 20000, imanes: 5000 }, credits: 150000, hours: 96,
    milestones: { colonies: 5, moonBases: 2, techLevels: 100, buildings: { fabrica_componentes: 4 } }, unlocks: "Dreadnought y naves civiles XL",
  },
  {
    level: 8, era: "Gran Imperio", rank: "Almirante", cost: { ferrita: 7_500_000, silicio: 6_000_000, helio3: 2_200_000 }, goods: { placas_titanio: 80000, componentes: 40000, imanes: 15000 }, credits: 300000, hours: 144,
    milestones: { colonies: 7, buildings: { astillero_orbital: 8 } }, unlocks: "Portanaves, naves capitales en colonias y defensas XL",
  },
  {
    level: 9, era: "Hegemonía", rank: "Gran Almirante", cost: { ferrita: 16_000_000, silicio: 13_000_000, helio3: 5_000_000 }, goods: { placas_titanio: 150000, componentes: 80000, imanes: 30000, iridio: 5000, xenon: 5000 }, credits: 600000, hours: 216,
    milestones: { colonies: 9, techLevels: 180, buildings: { astillero_capital: 3 } }, unlocks: "Titán",
  },
  {
    level: 10, era: "Ascendencia", rank: "Soberano", cost: { ferrita: 32_000_000, silicio: 26_000_000, helio3: 10_000_000 }, goods: { placas_titanio: 300000, componentes: 150000, imanes: 60000, iridio: 10000, xenon: 10000, cristal_plasma: 2000 }, credits: 1_000_000, hours: 336,
    milestones: { colonies: 12, techLevels: 250 }, unlocks: "Prestigio máximo y el tope de todo",
  },
];

export const ERA_NONE = { era: "Sin gobierno", rank: "Cadete" };

/** Era de un nivel de Alto Mando (0: aún sin construir). */
export const eraOf = (level: number) => (level <= 0 ? { level: 0, ...ERA_NONE } : ERAS[Math.min(ERAS.length, level) - 1]!);

export const ERA_CAPS = {
  /** Ningún edificio pasa de base + perLevel × Alto Mando. */
  buildingBase: 5,
  buildingPerLevel: 3,
  /** Ninguna tecnología pasa de base + perLevel × Alto Mando. */
  techBase: 2,
  techPerLevel: 2,
  /** La Fábrica de robots no pasa del Alto Mando + esto. */
  robotsOver: 2,
};

/** Nivel de Alto Mando que pide cada edificio (los que no están, ninguno). */
export const BUILDING_ERA: Partial<Record<BuildingId, number>> = {
  laboratorio: 1, hangar: 1, centro_defensa: 1, fabrica_robots: 1,
  astillero_pequeno: 2, dique_reparacion: 2, academia: 2, embajada: 2, bunker_ferrita: 2, bunker_silicio: 2, bunker_helio3: 2, banco_baterias: 2, planta_baterias: 2, puerto_comercial: 2, base_lunar: 2, dique_lunar: 2,
  astillero_mediano: 3, fundicion: 3, refineria: 3, fabrica_municion: 3, cargador_celdas: 3,
  laminadora: 4, planta_electromagnetica: 4, almacen_menas: 4, almacen_intermedios: 4, almacen_refinados: 4, phalanx_lunar: 4, extractor_raros: 4, boveda: 4,
  astillero_orbital: 5, fabrica_componentes: 5, extractor_menas: 5,
  astillero_capital: 6,
};

/** Nivel de Alto Mando que piden algunas naves concretas (las demás, según su casco). */
export const UNIT_ERA: Record<string, number> = {
  dreadnought: 7, portanaves: 8, titan: 9,
  // Fase 8: guerra electrónica.
  fragata_faro: 3, fragata_cerrojo: 3, destructor_bruma: 4, destructor_red: 6,
  // La colonizadora y el carguero pesado son de la era del Asentamiento: sin ellos no hay colonias.
  colonizadora: 2, carguero_pesado: 2,
};
