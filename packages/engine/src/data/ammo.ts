/**
 * Munición especial. Se fabrica en la Fábrica de munición por lotes, se guarda
 * en su polvorín y se carga en la flota al salir (o en las defensas del
 * planeta). Cada tipo sirve a una familia de armas: proyectiles para cañones y
 * riel, células para láseres e iónicos, cargas de plasma, misiles y torpedos.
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
  /** Coste de un lote (ya descontado lo que vale la munición básica que transforma). */
  cost: Resources;
  /**
   * Munición básica que transforma: cada lote gasta AMMO_LOT cargas de esta
   * línea del depósito (proyectiles, misiles o celdas) y les añade el
   * tratamiento especial con recursos y bienes intermedios.
   */
  base?: "proyectil" | "misil" | "celda";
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
  /**
   * Cargas que lleva cada nave por disparo de arma por ronda: una batalla
   * (unas 8 rondas). Un asedio largo o varias batallas piden naves de suministro.
   * Una carga es una ráfaga.
   */
  perShotSlot: 8,
};

/**
 * Las tres líneas del depósito de munición básica de cada planeta: cuánto
 * guarda la armería y cada nivel de fábrica, cuánto fabrican por hora (a x1)
 * y lo que cuesta cada carga. Las celdas de energía no se reponen solas: las
 * carga la armería del planeta (`refillArmory`) y el Cargador de celdas (ver
 * CELL_CHARGER), gastando energía de la red; `refillPerLevel` no cuenta.
 */
export const SUPPLY_DEPOT = {
  proyectil: { armory: 1500, perLevel: 1000, refillArmory: 25, refillPerLevel: 60, cost: { ferrita: 4, silicio: 2, helio3: 0 } as Resources, energy: 0 },
  misil: { armory: 300, perLevel: 300, refillArmory: 4, refillPerLevel: 12, cost: { ferrita: 18, silicio: 10, helio3: 3 } as Resources, energy: 0 },
  celda: { armory: 600, perLevel: 600, refillArmory: 12, refillPerLevel: 40, cost: { ferrita: 0, silicio: 3, helio3: 0 } as Resources, energy: 2 },
};

/**
 * Cargador de celdas (edificio junto al Arsenal): carga `rate · N · 1,1^N`
 * celdas por hora a x1 (más las de la armería) y gasta en la red 2 de
 * energía por celda mientras carga, más 3 de silicio por celda.
 */
export const CELL_CHARGER = { rate: 20 };

/** Cargas por lote. */
export const AMMO_LOT = 50;
/** Cargas que guarda el polvorín por nivel de fábrica. */
export const MAGAZINE_PER_LEVEL = 2000;

const lot = (fe: number, si: number, he: number): Resources => ({ ferrita: fe * AMMO_LOT, silicio: si * AMMO_LOT, helio3: he * AMMO_LOT });

export const AMMO_RECIPES: AmmoRecipe[] = [
  { type: "perforante", base: "proyectil", lotId: "lote_perforante", factory: 1, tech: { balistica: 2 }, cost: lot(30, 10, 0), role: "Atraviesa escudos y blindaje (penetración 40 %). Buena contra naves medianas y grandes." },
  { type: "fragmentacion", base: "proyectil", lotId: "lote_fragmentacion", factory: 2, tech: { quimica_municion: 1 }, cost: lot(25, 15, 0), role: "Más puntería y menos daño: contra enjambres de cazas." },
  { type: "alta_velocidad", base: "proyectil", lotId: "lote_alta_velocidad", factory: 3, tech: { balistica: 3, propulsion_combustion: 3 }, cost: lot(30, 20, 5), role: "Algo de penetración y puntería. Equilibrada." },
  { type: "expansiva", base: "proyectil", lotId: "lote_expansiva", factory: 4, tech: { balistica: 4, quimica: 3 }, cost: lot(45, 15, 0), role: "+35 % contra casco sin escudo. Para rematar." },
  { type: "guiada", base: "proyectil", lotId: "lote_guiada", factory: 5, tech: { sensores: 4, electronica: 3 }, cost: lot(30, 40, 10), role: "+15 % de puntería: compensa pilotos novatos." },
  { type: "explosiva", base: "proyectil", lotId: "lote_explosiva", factory: 6, tech: { quimica_municion: 3 }, cost: lot(40, 20, 20), role: "Daño ×1,25 y pasa a explosivo: fuerte contra escudos reactivos débiles al fuego." },
  // Riel.
  { type: "tungsteno", base: "proyectil", lotId: "lote_tungsteno", factory: 3, tech: { canones_riel: 1 }, cost: lot(50, 15, 0), role: "Riel: núcleo denso, +10 % de daño y penetración 30 %." },
  { type: "nucleo_iridio", base: "proyectil", lotId: "lote_nucleo_iridio", factory: 7, tech: { canones_riel: 4, aleaciones_avanzadas: 3 }, cost: lot(90, 40, 10), role: "Riel: daño ×1,6 y penetración 50 %. Cara: para romper acorazados." },
  // Láser.
  { type: "infrarrojo", base: "celda", lotId: "lote_infrarrojo", factory: 2, tech: { laseres: 1 }, cost: lot(10, 30, 5), role: "Láser: haz más largo y estable, +12 % de puntería y algo menos de daño." },
  { type: "multiespectral", base: "celda", lotId: "lote_multiespectral", factory: 3, tech: { laseres: 2 }, cost: lot(10, 40, 10), role: "Láser: +10 % de daño y +20 % contra escudos." },
  { type: "gamma", base: "celda", lotId: "lote_gamma", factory: 5, tech: { laseres: 4 }, cost: lot(15, 50, 20), role: "Láser: penetración 35 %, algo menos precisa." },
  // Plasma.
  { type: "plasma_estabilizado", base: "celda", lotId: "lote_plasma_estabilizado", factory: 4, tech: { plasma: 1 }, cost: lot(15, 30, 30), role: "Plasma: +10 % de puntería." },
  { type: "plasma_sobrecargado", base: "celda", lotId: "lote_plasma_sobrecargado", factory: 5, tech: { plasma: 3 }, cost: lot(20, 40, 50), role: "Plasma: daño ×1,3 pero dispara peor." },
  // Iónico.
  { type: "ion_saturado", base: "celda", lotId: "lote_ion_saturado", factory: 4, tech: { ionica: 2 }, cost: lot(10, 45, 15), role: "Iónico: +10 % de daño y +25 % contra escudos." },
  // Misiles.
  { type: "misil_enjambre", base: "misil", lotId: "lote_misil_enjambre", factory: 2, tech: { coheteria: 2 }, cost: lot(25, 25, 10), role: "Misiles: muchos y pequeños, +15 % de puntería. Contra cazas." },
  { type: "misil_perforante", base: "misil", lotId: "lote_misil_perforante", factory: 3, tech: { coheteria: 3 }, cost: lot(35, 20, 10), role: "Misiles: penetración 35 %." },
  { type: "termobarico", base: "misil", lotId: "lote_termobarico", factory: 5, tech: { coheteria: 4, quimica_municion: 3 }, cost: lot(40, 25, 25), role: "Misiles y bombas: daño ×1,3 y más contra casco." },
  // Torpedos.
  { type: "torpedo_guiado", base: "misil", lotId: "lote_torpedo_guiado", factory: 4, tech: { torpedos: 2, sensores: 3 }, cost: lot(40, 40, 20), role: "Torpedos: +18 % de puntería; aún así, mal contra cazas." },
  { type: "torpedo_fusion", base: "misil", lotId: "lote_torpedo_fusion", factory: 6, tech: { torpedos: 4, energia_fusion: 2 }, cost: lot(60, 40, 60), role: "Torpedos: daño ×1,4. Para naves capitales." },
];

/*
 * La especial se hace a partir de la básica: cada lote transforma AMMO_LOT
 * cargas básicas de su línea. Para que el coste total no cambie, a su coste
 * en recursos se le descuenta lo que valen esas cargas básicas.
 */
for (const r of AMMO_RECIPES) {
  if (!r.base) continue;
  const b = SUPPLY_DEPOT[r.base].cost;
  r.cost = {
    ferrita: Math.max(0, r.cost.ferrita - b.ferrita * AMMO_LOT),
    silicio: Math.max(0, r.cost.silicio - b.silicio * AMMO_LOT),
    helio3: Math.max(0, r.cost.helio3 - b.helio3 * AMMO_LOT),
  };
}

export const AMMO_BY_TYPE: Record<string, AmmoRecipe> = Object.fromEntries(AMMO_RECIPES.map((r) => [r.type, r]));
export const AMMO_BY_LOT: Record<string, AmmoRecipe> = Object.fromEntries(AMMO_RECIPES.map((r) => [r.lotId, r]));
