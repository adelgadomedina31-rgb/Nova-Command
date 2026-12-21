/**
 * Nidos piratas simples de la fase 2. Están cerca del planeta natal, crecen si
 * nadie los destruye y, cuando termina la protección de novato, lanzan
 * incursiones. Las bases piratas completas (zonas sin ley, rutas, reputación)
 * llegan en la fase 6.
 */
import type { Resources } from "./buildings";

export interface PirateTier {
  tier: number;
  name: string;
  /** Naves y defensas del nido. */
  ships: Record<string, number>;
  defenses: Record<string, number>;
  /** Nivel de los pilotos y del jefe pirata. */
  pilots: number;
  commander: number;
  /** Botín guardado en el nido. */
  loot: Resources;
  /** Créditos de recompensa al destruirlo. */
  bounty: number;
  /** Día de partida (a x1) a partir del cual lanza incursiones: los nidos grandes tardan más en fijarse en ti. */
  raidsFromDay: number;
}

export const PIRATE_TIERS: PirateTier[] = [
  {
    tier: 1, name: "Guarida", pilots: 0, commander: 0,
    ships: { caza_ligero: 5 }, defenses: { centinela: 1 },
    loot: { ferrita: 4000, silicio: 2500, helio3: 600 }, bounty: 800, raidsFromDay: 7,
  },
  {
    tier: 2, name: "Nido", pilots: 0, commander: 1,
    ships: { caza_ligero: 12, fragata_escolta: 2 }, defenses: { centinela: 3, enjambre: 1 },
    loot: { ferrita: 17000, silicio: 11000, helio3: 3600 }, bounty: 3000, raidsFromDay: 14,
  },
  {
    tier: 3, name: "Fortín", pilots: 1, commander: 2,
    ships: { caza_ligero: 18, fragata_escolta: 5 }, defenses: { centinela: 5, enjambre: 3, avispa: 2 },
    loot: { ferrita: 63000, silicio: 39000, helio3: 14000 }, bounty: 9000, raidsFromDay: 21,
  },
  {
    tier: 4, name: "Bastión", pilots: 2, commander: 3,
    ships: { caza_ligero: 24, interceptor: 8, fragata_escolta: 9, destructor: 2 },
    defenses: { centinela: 6, enjambre: 4, avispa: 4, bastion: 2, abrojo: 10 },
    loot: { ferrita: 180000, silicio: 120000, helio3: 45000 }, bounty: 24000, raidsFromDay: 28,
  },
  {
    tier: 5, name: "Ciudadela", pilots: 3, commander: 4,
    ships: { caza_ligero: 30, interceptor: 16, fragata_escolta: 16, destructor: 5, crucero: 2 },
    defenses: { centinela: 8, enjambre: 6, avispa: 6, bastion: 4, halcon: 2, abrojo: 20, egida: 1 },
    loot: { ferrita: 480000, silicio: 320000, helio3: 128000 }, bounty: 65000, raidsFromDay: 35,
  },
];

/**
 * Clases de banda pirata. Cambian el tamaño de la flota y de las defensas, el
 * botín y lo a menudo que atacan. Cada nido tiene una clase y un nivel.
 */
export type NestTypeId = "contrabandistas" | "saqueadores" | "corsarios" | "senor_guerra";

export interface NestType {
  id: NestTypeId;
  name: string;
  description: string;
  ships: number;
  defenses: number;
  loot: number;
  /** Multiplica las horas entre incursiones (menos = más a menudo). */
  raidEvery: number;
  /** Cazas extra por cada fragata (bandas de cazas rápidos). */
  fighters?: number;
  /** Objetivos de sus incursiones y su peso. */
  objectives: Partial<Record<AttackObjective, number>>;
}

export const NEST_TYPES: Record<NestTypeId, NestType> = {
  contrabandistas: {
    id: "contrabandistas", name: "Contrabandistas", description: "Bandas rápidas de cazas. Pocas defensas, mucho botín escondido y saqueos frecuentes.",
    ships: 0.8, defenses: 0.5, loot: 1.5, raidEvery: 0.7, fighters: 2, objectives: { saqueo: 1 },
  },
  saqueadores: {
    id: "saqueadores", name: "Saqueadores", description: "La banda pirata típica: flota y defensas equilibradas. Sobre todo saquean.",
    ships: 1, defenses: 1, loot: 1, raidEvery: 1, objectives: { saqueo: 0.75, bombardeo: 0.25 },
  },
  corsarios: {
    id: "corsarios", name: "Corsarios", description: "Más naves de línea y oficiales con experiencia. Les gusta destrozar defensas.",
    ships: 1.35, defenses: 0.8, loot: 0.9, raidEvery: 1.1, objectives: { saqueo: 0.5, destruir_defensas: 0.3, bombardeo: 0.2 },
  },
  senor_guerra: {
    id: "senor_guerra", name: "Señor de la guerra", description: "Una fortaleza: el doble de defensas, botín enorme y ataques raros pero destructivos.",
    ships: 1.1, defenses: 2.2, loot: 2, raidEvery: 1.5, objectives: { saqueo: 0.4, bombardeo: 0.4, destruir_defensas: 0.2 },
  },
};
export const NEST_TYPE_IDS = Object.keys(NEST_TYPES) as NestTypeId[];

/**
 * Objetivo de un ataque a un planeta o a un nido. La destrucción total solo
 * vale contra piratas: el nido desaparece para siempre (otra banda se instala
 * en otro sistema más adelante).
 */
export type AttackObjective = "saqueo" | "destruir_defensas" | "bombardeo" | "destruccion_total";

export const OBJECTIVES: Record<AttackObjective, { name: string; text: string; onlyNests?: boolean }> = {
  saqueo: { name: "Saqueo", text: "Vencer a la flota y las defensas y llevarse el botín que quepa en las bodegas. El nido sigue en pie y se rearma." },
  destruir_defensas: { name: "Destruir defensas", text: "Arrasar las defensas: no se reconstruyen solas. Sin botín." },
  bombardeo: { name: "Bombardeo", text: "Bombardear instalaciones y almacenes: destruye parte de lo guardado y retrasa sus incursiones." },
  destruccion_total: {
    name: "Sin cuartel", onlyNests: true,
    text: "Destrucción total: borrar el objetivo del mapa. Un nido da botín y recompensa y ya no vuelve (otra banda se instalará en otro sistema); un mundo de nivel 2 o menos deja de existir.",
  },
};

export const PIRATE_NAMES = [
  "Krell", "Varga", "Ossin", "Morrow", "Tesk", "Halden", "Quor", "Brisa Negra", "Dagon", "Sable Rojo", "Mirk", "Ulva",
  "Corvo", "Rasko", "la Viuda", "Feral", "Torrent", "Ysolde", "Grimm", "Calavera", "Nox", "Hierro Viejo", "Sabbath", "Zarco",
];

export const PIRATES = {
  /** Protección de novato (días de partida a velocidad x1). */
  protectionDays: 7,
  /** Cada cuántas horas crece un nido (+15 % de naves). No crecen hasta que empiezan sus incursiones. */
  growthEveryH: 72,
  growthFactor: 1.15,
  /** Tope de crecimiento sobre la flota inicial del nivel. */
  maxGrowth: 2.5,
  /** Horas hasta que reaparece un nido destruido (un nivel más fuerte, hasta el 5). */
  respawnH: 48,
  /** Horas entre incursiones de un nido (más/menos 25 %), si la tregua entre oleadas lo permite. */
  raidEveryH: 60,
  /**
   * Tregua entre oleadas: horas de partida, contando todos los nidos juntos,
   * desde que llega una incursión hasta que puede salir la siguiente (más/menos
   * 25 %). A la velocidad del universo (x8), unos 2 días reales.
   */
  calmH: 384,
  /** Fracción de las naves del nido que sale de incursión. */
  raidFraction: 0.5,
  /** Fracción de cada recurso que se llevan si ganan (hasta llenar sus bodegas). Los búnkeres protegen una parte. */
  raidLootFraction: 0.4,
  /** Nidos al empezar: los tres de siempre cerca del planeta natal y estos más repartidos por la galaxia. */
  extraNests: 6,
  /** Distancia en sistemas de los nidos repartidos (mín. y máx.). */
  spreadMin: 6,
  spreadMax: 60,
};
