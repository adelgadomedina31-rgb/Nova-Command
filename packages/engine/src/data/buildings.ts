/**
 * Edificios de la fase 0 (economía básica). El resto de edificios del
 * documento (astilleros, academia, centro de defensa, centrales avanzadas…)
 * se añaden en sus fases. Valores iniciales: se ajustan con
 * `npm run sim:economia`.
 */
export type ResourceId = "ferrita" | "silicio" | "helio3";
export const RESOURCES: readonly ResourceId[] = ["ferrita", "silicio", "helio3"];
export type Resources = Record<ResourceId, number>;

export const emptyResources = (): Resources => ({ ferrita: 0, silicio: 0, helio3: 0 });

export type BuildingId =
  | "mina_ferrita"
  | "mina_silicio"
  | "extractor_helio3"
  | "central_termica"
  | "parque_eolico"
  | "almacen_ferrita"
  | "almacen_silicio"
  | "tanque_helio3"
  | "fabrica_robots";

export type BuildingKind = "mina" | "energia" | "almacen" | "industria";

export interface BuildingDef {
  id: BuildingId;
  name: string;
  kind: BuildingKind;
  /** Coste del nivel 1; el nivel N cuesta baseCost · costGrowth^(N-1). */
  baseCost: Resources;
  costGrowth: number;
  /** Tiempo del nivel 1 en segundos (a velocidad x1 y sin fábrica de robots). */
  baseTimeS: number;
  /** Mina: recurso y factor de producción por hora (P = factor · N · 1.1^N). */
  produces?: { resource: ResourceId; factor: number };
  /** Consumo de energía: factor · N · 1.1^N. */
  energyUse?: number;
  /** Central: energía producida = factor · N · 1.1^N. */
  energyOut?: number;
  /** Central fósil: consume reservas del planeta (unidades por hora = energía producida · ratio). */
  fossilPerEnergy?: number;
  /** Almacén: recurso cuya capacidad amplía. */
  stores?: ResourceId;
  /** Requisitos: otros edificios con nivel mínimo. */
  requires?: Partial<Record<BuildingId, number>>;
}

const def = (d: BuildingDef) => d;

export const BUILDINGS: Record<BuildingId, BuildingDef> = {
  mina_ferrita: def({
    id: "mina_ferrita", name: "Mina de ferrita", kind: "mina",
    baseCost: { ferrita: 60, silicio: 15, helio3: 0 }, costGrowth: 1.5, baseTimeS: 60,
    produces: { resource: "ferrita", factor: 30 }, energyUse: 10,
  }),
  mina_silicio: def({
    id: "mina_silicio", name: "Mina de silicio", kind: "mina",
    baseCost: { ferrita: 48, silicio: 24, helio3: 0 }, costGrowth: 1.6, baseTimeS: 72,
    produces: { resource: "silicio", factor: 20 }, energyUse: 10,
  }),
  extractor_helio3: def({
    id: "extractor_helio3", name: "Extractor de helio-3", kind: "mina",
    baseCost: { ferrita: 225, silicio: 75, helio3: 0 }, costGrowth: 1.5, baseTimeS: 180,
    produces: { resource: "helio3", factor: 10 }, energyUse: 20,
    requires: { mina_ferrita: 3, central_termica: 2 },
  }),
  central_termica: def({
    id: "central_termica", name: "Central térmica (fósil)", kind: "energia",
    baseCost: { ferrita: 75, silicio: 30, helio3: 0 }, costGrowth: 1.5, baseTimeS: 60,
    energyOut: 22, fossilPerEnergy: 0.05,
  }),
  parque_eolico: def({
    id: "parque_eolico", name: "Parque eólico", kind: "energia",
    baseCost: { ferrita: 150, silicio: 90, helio3: 0 }, costGrowth: 1.55, baseTimeS: 150,
    energyOut: 20, requires: { central_termica: 3 },
  }),
  almacen_ferrita: def({
    id: "almacen_ferrita", name: "Almacén de ferrita", kind: "almacen",
    baseCost: { ferrita: 1000, silicio: 0, helio3: 0 }, costGrowth: 2, baseTimeS: 300, stores: "ferrita",
  }),
  almacen_silicio: def({
    id: "almacen_silicio", name: "Almacén de silicio", kind: "almacen",
    baseCost: { ferrita: 1000, silicio: 500, helio3: 0 }, costGrowth: 2, baseTimeS: 300, stores: "silicio",
  }),
  tanque_helio3: def({
    id: "tanque_helio3", name: "Tanque de helio-3", kind: "almacen",
    baseCost: { ferrita: 1000, silicio: 1000, helio3: 0 }, costGrowth: 2, baseTimeS: 300, stores: "helio3",
  }),
  fabrica_robots: def({
    id: "fabrica_robots", name: "Fábrica de robots", kind: "industria",
    baseCost: { ferrita: 400, silicio: 120, helio3: 200 }, costGrowth: 2, baseTimeS: 600,
    requires: { mina_ferrita: 4, mina_silicio: 2 },
  }),
};

export const BUILDING_IDS = Object.keys(BUILDINGS) as BuildingId[];

/** Producción mínima del planeta (por hora), sin minas ni energía. */
export const PASSIVE_PRODUCTION: Resources = { ferrita: 30, silicio: 15, helio3: 0 };
/** Capacidad base de cada almacén. */
export const BASE_STORAGE = 10_000;
/** Reducción del tiempo de construcción por nivel de fábrica de robots (T / (1 + 0.1 · nivel)). */
export const ROBOTICS_PER_LEVEL = 0.1;
/** Crecimiento del tiempo de construcción por nivel. */
export const TIME_GROWTH = 1.5;
/** Tamaño máximo de la cola de construcción de un planeta. */
export const MAX_QUEUE = 5;
