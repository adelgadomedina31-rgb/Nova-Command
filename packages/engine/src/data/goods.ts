/**
 * Fase 5, economía profunda: bienes que no son los tres recursos básicos.
 * Los raros se extraen solo en ciertos cuerpos; los intermedios y los
 * refinados salen de las cadenas de producción de la industria (Fase 3). Todos se compran y venden en los
 * mercados (documento: "Recursos", "Mercado y comercio").
 */
import { RESOURCES, type ResourceId } from "./buildings";
import type { TechId } from "./research";

export type GoodId =
  | "iridio" | "xenon" | "cristal_plasma" | "cobre" | "titanita" | "neodimio"
  | "lingote_cobre" | "lingote_titanio" | "polvo_neodimio" | "aleacion_bruta" | "circuito_basico" | "celda_bruta"
  | "aleaciones" | "componentes" | "placas_titanio" | "imanes" | "helix" | "bateria" | "municion" | "misiles" | "celda_energia";
/** Raros: iridio, xenón y cristal de plasma de los cuerpos; cobre, titanita y neodimio sobre todo de los cúmulos de asteroides (se refinan). */
export const RARE_GOODS: readonly GoodId[] = ["iridio", "xenon", "cristal_plasma", "cobre", "titanita", "neodimio"];
/** Menas que hay que refinar antes de usarlas. */
export const RAW_ORES: readonly GoodId[] = ["cobre", "titanita", "neodimio"];
/**
 * Fase 3 (industria): bienes intermedios. Salen de la Fundición y la Planta
 * electromagnética y son la materia prima de la Laminadora, la Fábrica de
 * componentes, la Planta de baterías y el Arsenal.
 */
export const INTERMEDIATE_GOODS: readonly GoodId[] = ["lingote_cobre", "lingote_titanio", "polvo_neodimio", "aleacion_bruta", "circuito_basico", "celda_bruta"];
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
export const GOODS: readonly GoodId[] = [...RARE_GOODS, ...INTERMEDIATE_GOODS, ...REFINED_GOODS, ...ENERGY_GOODS, ...MUNITION_GOODS];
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
  lingote_cobre: "Lingotes de cobre",
  lingote_titanio: "Lingotes de titanio",
  polvo_neodimio: "Polvo de neodimio",
  aleacion_bruta: "Aleación bruta",
  circuito_basico: "Circuitos básicos",
  celda_bruta: "Celdas brutas",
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
  lingote_cobre: 14,
  lingote_titanio: 22,
  polvo_neodimio: 34,
  aleacion_bruta: 6.5,
  circuito_basico: 11,
  celda_bruta: 6,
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

/**
 * Recetas de la Refinería. Desde la Fase 3 (industria) la Refinería solo hace
 * química de combustible: hélix con el helio-3 guardado. Las aleaciones, los
 * componentes, las placas y los imanes salen de las cadenas de producción
 * (data/chains.ts).
 */
export type RecipeId = "helix";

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
  helix: {
    id: "helix", inputs: { helio3: 1.5 }, rate: 14, tech: { refinado: 1 },
    description: "1,5 de helio-3 guardado por unidad de hélix. Rinde menos que la Planta de hélix, pero tira de las reservas del tanque y no del extractor.",
  },
};
export const RECIPE_IDS = Object.keys(RECIPES) as RecipeId[];

/** Planta de hélix: helio-3 que consume por hora a x1 (factor · N · 1,1^N) y cuánto helio-3 lleva cada unidad de hélix. */
export const HELIX = { factor: 16, ratio: 1.25, minRatio: 1, catalysisRatio: 0.05, catalysisRate: 0.1 };

/**
 * Fase 4 · Almacenes por categoría. Los bienes se guardan en cuatro
 * almacenes, cada uno con un tope para TODA su categoría (no por bien):
 * menas (cobre, titanita, neodimio, iridio, xenón, cristal de plasma),
 * intermedios (lingotes, aleación bruta, polvo de neodimio, circuitos, celdas
 * brutas), refinados (aleaciones, componentes, placas, imanes) y combustible
 * (hélix, en el Almacén de hélix). Con la categoría al 100 %, el extractor de
 * raros y las plantas de la industria se frenan para todo lo de esa
 * categoría. Lo que llega en una flota o se compra se guarda aunque se pase.
 * Las baterías siguen en el Banco de baterías y la munición en su depósito.
 */
export type StoreCat = "menas" | "intermedios" | "refinados" | "combustible";
export const STORE_CATS: readonly StoreCat[] = ["menas", "intermedios", "refinados", "combustible"];
export const STORE_CAT_NAMES: Record<StoreCat, string> = { menas: "Menas", intermedios: "Intermedios", refinados: "Refinados", combustible: "Combustible" };
export const STORE_CAT_GOODS: Record<StoreCat, readonly GoodId[]> = {
  menas: RARE_GOODS,
  intermedios: INTERMEDIATE_GOODS,
  refinados: ["aleaciones", "componentes", "placas_titanio", "imanes"],
  combustible: ["helix"],
};
/** Edificio que amplía cada categoría (el de combustible es el Almacén de hélix de siempre). */
export const STORE_BUILDING: Record<StoreCat, "almacen_menas" | "almacen_intermedios" | "almacen_refinados" | "deposito_helix"> = {
  menas: "almacen_menas", intermedios: "almacen_intermedios", refinados: "almacen_refinados", combustible: "deposito_helix",
};
/** Categoría de almacén de un bien (undefined: baterías y munición, que tienen su propio sitio). */
export function storeCatOf(g: GoodId): StoreCat | undefined {
  for (const c of STORE_CATS) if (STORE_CAT_GOODS[c].includes(g)) return c;
  return undefined;
}
/** Bienes con tope de almacén por categoría (todo menos baterías y munición). */
export const STORED_GOODS: readonly GoodId[] = STORE_CATS.flatMap((c) => STORE_CAT_GOODS[c]);
/**
 * Tope de cada categoría de bienes: sin almacén caben `base`; con almacén,
 * `share` de lo que cabe en un almacén de recursos del mismo nivel (nunca
 * menos que `base`). El combustible usa la curva entera de los almacenes de
 * recursos, como siempre.
 */
export const GOODS_STORE: Record<Exclude<StoreCat, "combustible">, { base: number; share: number }> = {
  menas: { base: 6000, share: 0.6 },
  intermedios: { base: 5000, share: 0.5 },
  refinados: { base: 6000, share: 0.6 },
};

/**
 * Fase 4 · Bóveda subterránea: guarda bienes a salvo de saqueos (y, en la
 * Fase 9, del bloqueo). Cabe `factor · N · 1,1^N` en total, repartido por
 * categoría según los porcentajes que elijas (por defecto 30 % refinados,
 * 25 % intermedios, 25 % menas, 20 % energía: hélix y baterías). Además, la
 * reserva de munición defensiva aparta un % del depósito de munición básica
 * para las defensas: ni las flotas, ni el mercado, ni los transportes pueden
 * tocarlo.
 */
export type VaultCat = "menas" | "intermedios" | "refinados" | "energia";
export const VAULT_CATS: readonly VaultCat[] = ["refinados", "intermedios", "menas", "energia"];
export const VAULT_CAT_NAMES: Record<VaultCat, string> = { menas: "Menas", intermedios: "Intermedios", refinados: "Refinados", energia: "Energía (hélix y baterías)" };
export const VAULT_CAT_GOODS: Record<VaultCat, readonly GoodId[]> = {
  menas: RARE_GOODS,
  intermedios: INTERMEDIATE_GOODS,
  refinados: ["aleaciones", "componentes", "placas_titanio", "imanes"],
  energia: ["helix", "bateria"],
};
export const VAULT = {
  factor: 3000,
  defaultShares: { refinados: 30, intermedios: 25, menas: 25, energia: 20 } as Record<VaultCat, number>,
  /** Reserva de munición defensiva por defecto y máxima (% del depósito de cada línea). */
  ammoReserve: 20,
  ammoReserveMax: 50,
};

/**
 * Baterías. Cada una guarda `energy` de energía (unidades por hora de juego) y
 * cuesta `celdas` celdas brutas al fabricarla; sin celdas, la planta las hace
 * a mano con `silicio` de silicio. La Planta de baterías carga como mucho
 * `plantFactor · N · 1,1^N` por hora a x1, y solo con la energía que sobra.
 * Sin Banco de baterías, un planeta guarda `planetBase`.
 */
export const BATTERY = { energy: 25, silicio: 4, celdas: 1, plantFactor: 4, planetBase: 20, bankFactor: 160, emptyBelow: 1e-6 };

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
  lingote_cobre: 1, lingote_titanio: 1, polvo_neodimio: 1, aleacion_bruta: 1, circuito_basico: 1, celda_bruta: 1,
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
