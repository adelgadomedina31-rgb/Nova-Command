/**
 * Qué se puede fabricar en cada instalación de la fase 2, con sus requisitos
 * (documento: "Requisitos de las naves de combate", "Naves civiles" y
 * "Defensa planetaria y lunas"). Las naves mayores llegan en la fase 4.
 */
import type { BuildingId } from "./buildings";
import type { TechId } from "./research";

export type FacilityId = "hangar" | "astillero_pequeno" | "astillero_mediano" | "centro_defensa";
export const FACILITIES: FacilityId[] = ["hangar", "astillero_pequeno", "astillero_mediano", "centro_defensa"];

export const FACILITY_NAMES: Record<FacilityId, string> = {
  hangar: "Hangar de cazas",
  astillero_pequeno: "Astillero pequeño",
  astillero_mediano: "Astillero mediano",
  centro_defensa: "Centro de defensa",
};

export interface ProductionDef {
  /** Id de la clase en SHIP_CLASSES. */
  id: string;
  facility: FacilityId;
  /** Nivel mínimo de la instalación. */
  level: number;
  tech: Partial<Record<TechId, number>>;
  /** Papel en una frase, para la interfaz. */
  role: string;
}

export const PRODUCTION: ProductionDef[] = [
  { id: "caza_ligero", facility: "hangar", level: 1, tech: { ingenieria_estructural: 1, balistica: 1, propulsion_combustion: 1 }, role: "Barato y rápido; enjambre contra cazas y naves de apoyo." },
  { id: "interceptor", facility: "hangar", level: 3, tech: { ingenieria_estructural: 2, balistica: 2, propulsion_combustion: 4, electronica: 2 }, role: "Caza veloz con disparo encadenado contra cazas y cargueros." },
  { id: "caza_bombardero", facility: "hangar", level: 5, tech: { ingenieria_estructural: 3, coheteria: 3, quimica_municion: 2, escudos: 1, propulsion_combustion: 3 }, role: "Torpedos ligeros contra defensas y fragatas." },
  { id: "fragata", facility: "astillero_pequeno", level: 1, tech: { ingenieria_estructural: 2, balistica: 2, escudos: 1, propulsion_combustion: 3 }, role: "Línea básica y barata. Fuerte contra cazas." },
  { id: "fragata_escolta", facility: "astillero_pequeno", level: 3, tech: { ingenieria_estructural: 3, balistica: 3, escudos: 2, electronica: 2 }, role: "Antiaérea: protege a la flota de cazas y bombarderos." },
  { id: "satelite_solar", facility: "astillero_pequeno", level: 1, tech: {}, role: "Energía sin límite: cada uno da 30. Se queda en órbita y cada ataque al planeta destruye una parte, aunque ganes." },
  { id: "sonda", facility: "astillero_pequeno", level: 1, tech: { sensores: 1 }, role: "Espía nidos piratas y planetas." },
  { id: "carguero_ligero", facility: "astillero_pequeno", level: 1, tech: { propulsion_combustion: 2 }, role: "Lleva 5.000 de carga: botín y transporte." },
  { id: "reciclador", facility: "astillero_pequeno", level: 4, tech: { escudos: 2 }, role: "Recoge escombros después de una batalla." },
  { id: "colonizadora", facility: "astillero_pequeno", level: 4, tech: { ingenieria_estructural: 2, terraformacion: 1 }, role: "Funda una colonia (habitabilidad 60 o más) o un puesto avanzado. Se queda allí." },
  { id: "terraformadora", facility: "astillero_mediano", level: 2, tech: { terraformacion: 1, quimica: 3 }, role: "Se queda en órbita de un planeta hostil y sube su habitabilidad poco a poco. Gasta recursos cada hora." },
  { id: "centinela", facility: "centro_defensa", level: 1, tech: { balistica: 1 }, role: "Cañón barato; absorbe disparos." },
  { id: "enjambre", facility: "centro_defensa", level: 2, tech: { balistica: 3 }, role: "Antiaérea con disparo encadenado contra cazas." },
  { id: "avispa", facility: "centro_defensa", level: 3, tech: { coheteria: 2 }, role: "Salvas de misiles contra fragatas." },
];

export const PRODUCTION_BY_ID: Record<string, ProductionDef> = Object.fromEntries(PRODUCTION.map((p) => [p.id, p]));

/** Naves que se pueden tener en un planeta (todas menos las defensas). */
export const SHIP_IDS = PRODUCTION.filter((p) => p.facility !== "centro_defensa").map((p) => p.id);
export const DEFENSE_IDS = PRODUCTION.filter((p) => p.facility === "centro_defensa").map((p) => p.id);

/** Horas por unidad: (Fe + Si) / (2500 · (1 + nivel de la instalación)), como en OGame. */
export const UNIT_TIME_DIVISOR = 2500;
/** Órdenes como máximo en la cola de cada instalación. */
export const MAX_PRODUCTION_QUEUE = 5;
/** Las defensas destruidas se reconstruyen solas con esta probabilidad (OGame: 70 %). */
export const DEFENSE_REBUILD = 0.7;
/** Reparar en el astillero cuesta esta fracción del coste por cada 100 % de casco perdido. */
export const REPAIR_COST_FRACTION = 0.3;
/**
 * Satélites solares destruidos en cada ataque al planeta (fracción de los que hay,
 * mínimo 1): entre min y max según el resultado. Están expuestos en órbita.
 */
export const SATELLITE_LOSSES = {
  victoria: { min: 0.1, max: 0.2 },
  empate: { min: 0.2, max: 0.35 },
  derrota: { min: 0.3, max: 0.5 },
} as const;

/** Edificio de cada instalación (son el mismo id). */
export const facilityBuilding = (f: FacilityId): BuildingId => f;
