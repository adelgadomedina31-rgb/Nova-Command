import type { TechId } from "./research";
/**
 * Edificios de las fases 0 a 2. El resto de edificios del documento
 * (astilleros mayores, academia, centrales avanzadas…) se añaden en sus fases. Valores iniciales: se ajustan con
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
  | "represa_hidro"
  | "fabrica_robots"
  | "laboratorio"
  | "hangar"
  | "astillero_pequeno"
  | "centro_defensa";

export type BuildingKind = "mina" | "energia" | "almacen" | "industria" | "ciencia" | "defensa";

/** Rasgos del planeta que condicionan algunos edificios. */
export type PlanetTrait = "fosil" | "atmosfera" | "agua";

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
  /** Requisitos de investigación. */
  requiresTech?: Partial<Record<TechId, number>>;
  /** Rasgo del planeta necesario (agua para la represa, etc.). */
  requiresTrait?: PlanetTrait;
  /** Casillas que ocupa cada nivel (1 por defecto). */
  fields?: number;
  /** Texto corto para la interfaz. */
  description: string;
}

const def = (d: BuildingDef) => d;

export const BUILDINGS: Record<BuildingId, BuildingDef> = {
  mina_ferrita: def({
    id: "mina_ferrita", name: "Mina de ferrita", kind: "mina",
    baseCost: { ferrita: 60, silicio: 15, helio3: 0 }, costGrowth: 1.5, baseTimeS: 60,
    produces: { resource: "ferrita", factor: 30 }, energyUse: 10,
    description: "Extrae ferrita, el metal de cascos y estructuras.",
  }),
  mina_silicio: def({
    id: "mina_silicio", name: "Mina de silicio", kind: "mina",
    baseCost: { ferrita: 48, silicio: 24, helio3: 0 }, costGrowth: 1.6, baseTimeS: 72,
    produces: { resource: "silicio", factor: 20 }, energyUse: 10,
    description: "Extrae silicio para electrónica y escudos.",
  }),
  extractor_helio3: def({
    id: "extractor_helio3", name: "Extractor de helio-3", kind: "mina",
    baseCost: { ferrita: 225, silicio: 75, helio3: 0 }, costGrowth: 1.5, baseTimeS: 180,
    produces: { resource: "helio3", factor: 10 }, energyUse: 20,
    requires: { mina_ferrita: 3, central_termica: 2 },
    description: "Extrae helio-3: combustible e investigación.",
  }),
  central_termica: def({
    id: "central_termica", name: "Central térmica (fósil)", kind: "energia",
    baseCost: { ferrita: 75, silicio: 30, helio3: 0 }, costGrowth: 1.5, baseTimeS: 60,
    energyOut: 22, fossilPerEnergy: 0.05, requiresTrait: "fosil",
    description: "Energía barata que gasta el yacimiento fósil del planeta.",
  }),
  parque_eolico: def({
    id: "parque_eolico", name: "Parque eólico", kind: "energia",
    baseCost: { ferrita: 150, silicio: 90, helio3: 0 }, costGrowth: 1.55, baseTimeS: 150,
    energyOut: 18, requiresTech: { ingenieria_energetica: 1 }, requiresTrait: "atmosfera",
    description: "Energía limpia y modesta. No gasta nada.",
  }),
  represa_hidro: def({
    id: "represa_hidro", name: "Represa hidroeléctrica", kind: "energia",
    baseCost: { ferrita: 400, silicio: 200, helio3: 0 }, costGrowth: 1.6, baseTimeS: 300,
    energyOut: 34, requiresTech: { ingenieria_energetica: 2 }, requiresTrait: "agua", fields: 2,
    description: "Más energía que el viento, pero ocupa 2 casillas por nivel.",
  }),
  almacen_ferrita: def({
    id: "almacen_ferrita", name: "Almacén de ferrita", kind: "almacen",
    baseCost: { ferrita: 1000, silicio: 0, helio3: 0 }, costGrowth: 2, baseTimeS: 300, stores: "ferrita",
    description: "Más capacidad de ferrita. Lo que no cabe se pierde.",
  }),
  almacen_silicio: def({
    id: "almacen_silicio", name: "Almacén de silicio", kind: "almacen",
    baseCost: { ferrita: 1000, silicio: 500, helio3: 0 }, costGrowth: 2, baseTimeS: 300, stores: "silicio",
    description: "Más capacidad de silicio.",
  }),
  tanque_helio3: def({
    id: "tanque_helio3", name: "Tanque de helio-3", kind: "almacen",
    baseCost: { ferrita: 1000, silicio: 1000, helio3: 0 }, costGrowth: 2, baseTimeS: 300, stores: "helio3",
    description: "Más capacidad de helio-3.",
  }),
  fabrica_robots: def({
    id: "fabrica_robots", name: "Fábrica de robots", kind: "industria",
    baseCost: { ferrita: 400, silicio: 120, helio3: 200 }, costGrowth: 2, baseTimeS: 600,
    requires: { mina_ferrita: 4, mina_silicio: 2 }, energyUse: 8,
    description: "Cada nivel acelera las obras un 10 %.",
  }),
  laboratorio: def({
    id: "laboratorio", name: "Laboratorio", kind: "ciencia",
    baseCost: { ferrita: 200, silicio: 400, helio3: 200 }, costGrowth: 2, baseTimeS: 400, energyUse: 12,
    requires: { mina_silicio: 2 },
    description: "Investiga tecnologías. Más nivel, investigación más rápida.",
  }),
  hangar: def({
    id: "hangar", name: "Hangar de cazas", kind: "industria",
    baseCost: { ferrita: 400, silicio: 200, helio3: 100 }, costGrowth: 2, baseTimeS: 480, energyUse: 10,
    requiresTech: { ingenieria_estructural: 1 },
    description: "Construye cazas. Cada nivel acelera su producción y agranda los escuadrones.",
  }),
  astillero_pequeno: def({
    id: "astillero_pequeno", name: "Astillero pequeño", kind: "industria",
    baseCost: { ferrita: 800, silicio: 400, helio3: 200 }, costGrowth: 2, baseTimeS: 900, energyUse: 15,
    requires: { hangar: 2 }, requiresTech: { ingenieria_estructural: 2 },
    description: "Fragatas, sondas, cargueros y recicladores.",
  }),
  centro_defensa: def({
    id: "centro_defensa", name: "Centro de defensa", kind: "defensa",
    baseCost: { ferrita: 600, silicio: 300, helio3: 0 }, costGrowth: 2, baseTimeS: 600, energyUse: 10,
    requires: { laboratorio: 1 }, requiresTech: { balistica: 1 },
    description: "Construye las defensas del planeta. Su nivel limita cuáles.",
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
/** Casillas de un planeta natal (todos empiezan igual). */
export const HOME_FIELDS = 163;
/** Créditos iniciales. */
export const START_CREDITS = 1000;
/** Tamaño máximo de la cola de construcción de un planeta. */
export const MAX_QUEUE = 5;
