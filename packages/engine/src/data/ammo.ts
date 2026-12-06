/**
 * Munición especial (fase 4). La estándar es gratis e ilimitada; los demás
 * tipos se fabrican en la Fábrica de munición por lotes, se guardan en su
 * polvorín y se cargan en la flota al salir (o en las defensas del planeta).
 * Solo afecta a las armas cinéticas (cañones, antiaéreas, riel), como en el
 * documento: la munición la decide el arma y el tipo lo elige el jugador.
 */
import type { Resources } from "./buildings";
import type { TechId } from "./research";

export interface AmmoRecipe {
  /** Tipo de munición (AMMO_TYPES en damage.ts). */
  type: string;
  /** Id del lote en la cola de la fábrica. */
  lotId: string;
  /** Nivel mínimo de la Fábrica de munición. */
  factory: number;
  tech: Partial<Record<TechId, number>>;
  /** Coste de un lote. */
  cost: Resources;
  /** Para qué sirve, en una frase. */
  role: string;
}

/**
 * Munición básica (la "estándar"). Ya no es gratis: cada planeta tiene un
 * depósito del que las flotas cargan al salir. La armería del planeta guarda
 * un poco aunque no haya fábrica; la Fábrica de munición lo amplía y lo repone
 * sola, pagando cada carga, en una línea aparte de la munición especial.
 */
export const BASIC_AMMO = {
  /** Coste de cada carga básica. */
  cost: { ferrita: 4, silicio: 2, helio3: 0 } as Resources,
  /** Depósito de la armería de un planeta sin fábrica. */
  armory: 1500,
  /** Depósito extra por nivel de fábrica. */
  stockPerLevel: 1000,
  /**
   * Reposición por hora (a x1): la armería sola y por nivel de fábrica. Es
   * lenta a propósito: fabricar munición en masa cuesta, y por eso se comercia.
   */
  refillArmory: 25,
  refillPerLevel: 60,
  /** Una fábrica en una luna es más pequeña. */
  moonFactor: 0.5,
  /** Cargas que lleva cada nave por disparo de cañón por ronda (dos batallas completas de 6 rondas). */
  perShotSlot: 12,
};

/** Cargas por lote. */
export const AMMO_LOT = 50;
/** Cargas que guarda el polvorín por nivel de fábrica. */
export const MAGAZINE_PER_LEVEL = 2000;

const lot = (fe: number, si: number, he: number): Resources => ({ ferrita: fe * AMMO_LOT, silicio: si * AMMO_LOT, helio3: he * AMMO_LOT });

export const AMMO_RECIPES: AmmoRecipe[] = [
  { type: "perforante", lotId: "lote_perforante", factory: 1, tech: { balistica: 2 }, cost: lot(30, 10, 0), role: "Atraviesa escudos y blindaje (penetración 40 %). Buena contra naves medianas y grandes." },
  { type: "fragmentacion", lotId: "lote_fragmentacion", factory: 2, tech: { quimica_municion: 1 }, cost: lot(25, 15, 0), role: "Más puntería y menos daño: contra enjambres de cazas." },
  { type: "alta_velocidad", lotId: "lote_alta_velocidad", factory: 3, tech: { balistica: 3, propulsion_combustion: 3 }, cost: lot(30, 20, 5), role: "Algo de penetración y puntería. Equilibrada." },
  { type: "expansiva", lotId: "lote_expansiva", factory: 4, tech: { balistica: 4, quimica: 3 }, cost: lot(45, 15, 0), role: "+35 % contra casco sin escudo. Para rematar." },
  { type: "guiada", lotId: "lote_guiada", factory: 5, tech: { sensores: 4, electronica: 3 }, cost: lot(30, 40, 10), role: "+15 % de puntería: compensa pilotos novatos." },
  { type: "explosiva", lotId: "lote_explosiva", factory: 6, tech: { quimica_municion: 3 }, cost: lot(40, 20, 20), role: "Daño ×1,25 y pasa a explosivo: fuerte contra escudos reactivos débiles al fuego." },
];

export const AMMO_BY_TYPE: Record<string, AmmoRecipe> = Object.fromEntries(AMMO_RECIPES.map((r) => [r.type, r]));
export const AMMO_BY_LOT: Record<string, AmmoRecipe> = Object.fromEntries(AMMO_RECIPES.map((r) => [r.lotId, r]));
