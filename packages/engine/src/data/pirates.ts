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
    loot: { ferrita: 4000, silicio: 2500, helio3: 600 }, bounty: 500, raidsFromDay: 7,
  },
  {
    tier: 2, name: "Nido", pilots: 0, commander: 1,
    ships: { caza_ligero: 12, fragata: 2 }, defenses: { centinela: 3, enjambre: 1 },
    loot: { ferrita: 14000, silicio: 9000, helio3: 3000 }, bounty: 2000, raidsFromDay: 14,
  },
  {
    tier: 3, name: "Fortín", pilots: 1, commander: 2,
    ships: { caza_ligero: 18, fragata: 4, fragata_escolta: 1 }, defenses: { centinela: 5, enjambre: 3, avispa: 2 },
    loot: { ferrita: 45000, silicio: 28000, helio3: 10000 }, bounty: 6000, raidsFromDay: 21,
  },
];

export const PIRATE_NAMES = ["Krell", "Varga", "Ossin", "Morrow", "Tesk", "Halden", "Quor", "Brisa Negra"];

export const PIRATES = {
  /** Protección de novato (días de partida a velocidad x1). */
  protectionDays: 7,
  /** Cada cuántas horas crece un nido (+15 % de naves). No crecen hasta que empiezan sus incursiones. */
  growthEveryH: 72,
  growthFactor: 1.15,
  /** Tope de crecimiento sobre la flota inicial del nivel. */
  maxGrowth: 2.5,
  /** Horas hasta que reaparece un nido destruido (un nivel más fuerte, hasta el 3). */
  respawnH: 48,
  /** Horas entre incursiones de un nido (más/menos 25 %). */
  raidEveryH: 60,
  /** Fracción de las naves del nido que sale de incursión. */
  raidFraction: 0.5,
  /** Fracción de cada recurso que se llevan si ganan (hasta llenar sus bodegas). */
  raidLootFraction: 0.25,
};
