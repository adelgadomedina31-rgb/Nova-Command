/**
 * Fase 5, economía profunda: bienes que no son los tres recursos básicos.
 * Los raros se extraen solo en ciertos cuerpos; los refinados salen de la
 * Refinería a partir de recursos y raros. Todos se compran y venden en los
 * mercados (documento: "Recursos", "Mercado y comercio").
 */
import { RESOURCES, type ResourceId } from "./buildings";
import type { TechId } from "./research";

export type GoodId =
  | "iridio" | "xenon" | "cristal_plasma" | "cobre" | "titanita" | "neodimio"
  | "aleaciones" | "componentes" | "placas_titanio" | "imanes" | "helix" | "bateria" | "municion" | "misiles" | "celda_energia";
/** Raros: iridio, xenón y cristal de plasma de los cuerpos; cobre, titanita y neodimio sobre todo de los cúmulos de asteroides (se refinan). */
export const RARE_GOODS: readonly GoodId[] = ["iridio", "xenon", "cristal_plasma", "cobre", "titanita", "neodimio"];
/** Menas que hay que refinar antes de usarlas. */
export const RAW_ORES: readonly GoodId[] = ["cobre", "titanita", "neodimio"];
export const REFINED_GOODS: readonly GoodId[] = ["aleaciones", "componentes", "placas_titanio", "imanes", "helix"];
/**
 * Hélix: el combustible de las naves. Se refina del helio-3 en la Planta de hélix
 * (el helio-3 es solo la materia prima). Se comercia y solo sirve para volar.
 */
export const FUEL: GoodId = "helix";
/**
 * Baterías: energía guardada en unidades que se fabrican en la Planta de
 * baterías, se guardan en el Banco de baterías, se comercian y viajan en la
 * bodega de los transportes. Cuando falta energía, el planeta las gasta.
 */
export const ENERGY_GOODS: readonly GoodId[] = ["bateria"];
/** La munición básica también se compra y se vende: en el planeta vive en el depósito de munición. */
export const MUNITION_GOODS: readonly GoodId[] = ["municion", "misiles", "celda_energia"];
/** Línea del depósito de munición en la que vive cada bien de munición. */
export const MUNITION_LINE: Partial<Record<GoodId, "proyectil" | "misil" | "celda">> = { municion: "proyectil", misiles: "misil", celda_energia: "celda" };
export const GOODS: readonly GoodId[] = [...RARE_GOODS, ...REFINED_GOODS, ...ENERGY_GOODS, ...MUNITION_GOODS];
export type Goods = Partial<Record<GoodId, number>>;

/** Todo lo que se compra y se vende: los tres recursos y los bienes. */
export type ItemId = ResourceId | GoodId;
export const ITEMS: readonly ItemId[] = [...RESOURCES, ...GOODS];
export const isGood = (id: string): id is GoodId => (GOODS as readonly string[]).includes(id);

export const ITEM_NAMES: Record<ItemId, string> = {
  ferrita: "Ferrita",
  silicio: "Silicio",
  helio3: "Helio-3",
  iridio: "Iridio",
  xenon: "Xenón",
  cristal_plasma: "Cristal de plasma",
  cobre: "Mena de cobre",
  titanita: "Titanita",
  neodimio: "Neodimio",
  aleaciones: "Aleaciones",
  componentes: "Componentes electrónicos",
  placas_titanio: "Placas de titanio",
  imanes: "Imanes de neodimio",
  helix: "Hélix",
  bateria: "Baterías",
  municion: "Proyectiles",
  misiles: "Misiles",
  celda_energia: "Celdas de energía",
};

/** Precio de referencia en créditos (el de los centros de Vanguardia, sin vaivenes). */
export const REF_PRICE: Record<ItemId, number> = {
  ferrita: 1,
  silicio: 1.5,
  helio3: 3,
  iridio: 40,
  xenon: 50,
  cristal_plasma: 120,
  cobre: 6,
  titanita: 9,
  neodimio: 28,
  aleaciones: 9,
  componentes: 18,
  placas_titanio: 32,
  imanes: 48,
  helix: 5,
  bateria: 14,
  municion: 12,
  misiles: 70,
  celda_energia: 9,
};

/**
 * Recursos raros por tipo de cuerpo: peso de cada raro en el Extractor de
 * recursos raros. Los planetas templados y oceánicos casi no tienen: hay que
 * expandirse (o comprar) para conseguirlos.
 */
export const RARE_YIELD: Record<string, Partial<Record<GoodId, number>>> = {
  volcanico: { iridio: 1, cristal_plasma: 0.3 },
  sin_atmosfera: { iridio: 0.7 },
  arido: { iridio: 0.4 },
  gaseoso: { xenon: 1.3, cristal_plasma: 0.3 },
  helado: { xenon: 0.9 },
  oceanico: { xenon: 0.3 },
  rocosa: { iridio: 0.4 },
  helada: { xenon: 1 },
  volcanica: { iridio: 0.5, cristal_plasma: 0.7 },
  metalica: { iridio: 1.3, titanita: 0.4 },
  asteroide: { iridio: 1, cristal_plasma: 0.2, cobre: 0.6, titanita: 0.3 },
};

export const rareYieldOf = (bodyType: string): Partial<Record<GoodId, number>> => RARE_YIELD[bodyType] ?? {};

/** Extractor de recursos raros: unidades por hora a x1 del nivel 1 (P = factor · N · 1,1^N · peso). */
export const RARE_FACTOR = 1.5;

export type RecipeId = "aleaciones" | "componentes" | "placas_titanio" | "imanes" | "helix";

export interface Recipe {
  id: RecipeId;
  /** Qué consume por cada unidad que produce. */
  inputs: Partial<Record<ItemId, number>>;
  /** Unidades por hora a x1 en el nivel 1 de la refinería. */
  rate: number;
  tech: Partial<Record<TechId, number>>;
  description: string;
}

export const RECIPES: Record<RecipeId, Recipe> = {
  aleaciones: {
    id: "aleaciones", inputs: { ferrita: 4, silicio: 1 }, rate: 20, tech: { refinado: 1 },
    description: "4 de ferrita y 1 de silicio por aleación. Lo que más vende un imperio minero.",
  },
  componentes: {
    id: "componentes", inputs: { silicio: 3, cobre: 1 }, rate: 12, tech: { refinado: 2, electronica: 3 },
    description: "3 de silicio y 1 de mena de cobre por componente. Los piden las naves grandes y la investigación avanzada.",
  },
  placas_titanio: {
    id: "placas_titanio", inputs: { titanita: 2, ferrita: 2 }, rate: 8, tech: { refinado: 2, materiales_compuestos: 2 },
    description: "2 de titanita y 2 de ferrita por placa: el blindaje de destructores, cruceros y naves de línea, y de la munición perforante.",
  },
  imanes: {
    id: "imanes", inputs: { neodimio: 1, cobre: 1 }, rate: 5, tech: { refinado: 3, electronica: 4 },
    description: "1 de neodimio y 1 de cobre por imán: bobinas de cañones de riel, motores de plasma y escudos de las naves grandes.",
  },
  helix: {
    id: "helix", inputs: { helio3: 1.5 }, rate: 14, tech: { refinado: 1 },
    description: "1,5 de helio-3 guardado por unidad de hélix. Rinde menos que la Planta de hélix, pero tira de las reservas del tanque y no del extractor.",
  },
};
export const RECIPE_IDS = Object.keys(RECIPES) as RecipeId[];

/** Planta de hélix: helio-3 que consume por hora a x1 (factor · N · 1,1^N) y cuánto helio-3 lleva cada unidad de hélix. */
export const HELIX = { factor: 16, ratio: 1.25, minRatio: 1, catalysisRatio: 0.05, catalysisRate: 0.1 };

/**
 * Almacén de bienes: raros y refinados (aleaciones, componentes) tienen tope por
 * tipo. Sin almacén caben `base`; cada nivel suma como los almacenes de recursos
 * (una quinta parte). Con el tope lleno, el extractor de raros y la refinería
 * se paran para ese bien. Lo que llega en una flota se guarda aunque se pase.
 */
export const STORED_GOODS: readonly GoodId[] = ["iridio", "xenon", "cristal_plasma", "cobre", "titanita", "neodimio", "aleaciones", "componentes", "placas_titanio", "imanes"];
export const GOODS_STORE = { base: 2000, share: 0.2 };

/**
 * Baterías. Cada una guarda `energy` de energía (unidades por hora de juego) y
 * cuesta `silicio` al fabricarla. La Planta de baterías carga como mucho
 * `plantFactor · N · 1,1^N` por hora a x1, y solo con la energía que sobra.
 * Sin Banco de baterías, un planeta guarda `planetBase`.
 */
export const BATTERY = { energy: 25, silicio: 4, plantFactor: 4, planetBase: 20, bankFactor: 160, emptyBelow: 1e-6 };

/**
 * Bodegas (al estilo de EVE): cada cosa va en su bodega y ocupa un volumen por unidad.
 * General: mena (ferrita, silicio, helio-3, raros), refinados y baterías. Combustible: hélix.
 * Munición: proyectiles, misiles y celdas. El combustible y la munición abultan más.
 */
export type HoldId = "general" | "combustible" | "municion";
export const HOLD_IDS: readonly HoldId[] = ["general", "combustible", "municion"];
export const HOLD_NAMES: Record<HoldId, string> = { general: "Bodega de carga", combustible: "Tanques de carga", municion: "Pañol de munición" };
export const ITEM_VOLUME: Record<ItemId, number> = {
  ferrita: 1, silicio: 1, helio3: 1, iridio: 1, xenon: 1, cristal_plasma: 1, cobre: 1, titanita: 1, neodimio: 1,
  aleaciones: 1, componentes: 1, placas_titanio: 1, imanes: 1,
  helix: 2, bateria: 2, municion: 2, misiles: 6, celda_energia: 2,
};
export const holdOf = (item: ItemId): HoldId => (item === "helix" ? "combustible" : MUNITION_GOODS.includes(item as GoodId) ? "municion" : "general");

/** Parámetros de la economía de la fase 5. */
export const TRADE = {
  /** Impuesto de los mercados regionales y cuánto baja por nivel de Comercio interestelar (y el mínimo). */
  regionalTax: 0.05,
  taxPerCommerce: 0.005,
  minTax: 0.01,
  /** Impuesto de los centros de comercio de Vanguardia. */
  vanguardTax: 0.01,
  /** Diferencia entre comprar y vender respecto al precio medio. */
  spread: 0.03,
  /** Volumen (en créditos) que mueve el precio un ~50 % en un mercado regional; los centros aguantan el triple. */
  depthCredits: 120_000,
  vanguardDepth: 3,
  /** Horas de partida para que el efecto de tus ventas en el precio se reduzca a la mitad. */
  impactHalfLifeH: 24,
  /** Las órdenes se cruzan una vez por hora de partida, cada vez hasta esta parte del volumen. */
  orderFillShare: 0.12,
  maxOrders: 6,
  /** Prima de precio según la seguridad de la región (lo más caro y lo más lucrativo, en zonas sin ley). */
  securityPremium: { alta: 1, baja: 1.08, sin_ley: 1.2 } as Record<"alta" | "baja" | "sin_ley", number>,
  /** Probabilidad de emboscada pirata a un convoy al llegar a un mercado, por seguridad (los centros son zona segura). */
  ambushChance: { alta: 0.04, baja: 0.18, sin_ley: 0.4 } as Record<"alta" | "baja" | "sin_ley", number>,
  /** Si el convoy pierde, los piratas se llevan esta parte de la carga. */
  ambushLoot: 0.6,
  /** Comerciante: cambia un recurso básico por otro al precio de referencia, perdiendo esta parte. */
  merchantFee: 0.2,
  /** Reprocesar: parte del coste que se recupera (más por nivel de Reprocesado, con tope). */
  reprocessBase: 0.5,
  reprocessPerLevel: 0.05,
  reprocessMax: 0.8,
  /** Impuestos: créditos por hora (a x1) por cada habitante de planetas y colonias. */
  taxPerPop: 0.0001,
  /** Mantenimiento de cada puesto avanzado, créditos por hora a x1. Sin créditos, rinden la mitad. */
  outpostUpkeep: 12,
  /** Contratos aceptados a la vez. */
  maxContracts: 3,
};
