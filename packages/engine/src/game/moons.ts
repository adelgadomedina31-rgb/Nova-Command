/**
 * Fase 6 · Bases lunares estratégicas.
 *
 * - Lunas de gigantes gaseosos: se ocupan como base lunar completa (con Base
 *   lunar, dique y Phalanx) aunque el gigante no sea tuyo. Las de planetas
 *   ajenos que no son gaseosos siguen siendo puestos avanzados.
 * - Refinado lunar: en una luna, la Planta de hélix y la Refinería sacan más
 *   hélix del mismo helio-3, y la Planta de baterías gasta menos celdas
 *   brutas (o silicio) por batería. Baja gravedad y frío del vacío.
 * - Red Phalanx lunar (edificio, solo en lunas): cada nivel ve a 1 sistema
 *   más de distancia en su galaxia. Las incursiones que van a un mundo tuyo
 *   bajo su cobertura se ven venir antes (+5 % del vuelo por nivel, con el
 *   tope total de los Sensores) y las flotas de los sucesos a su alcance se
 *   ven como con una sonda.
 * - Muelle avanzado: el Dique lunar a nivel 6 (lunas medianas o grandes)
 *   repara también naves grandes (casco L).
 *
 * Todo vale igual para otro jugador: el Phalanx es de quien es dueño de la luna.
 */
import type { Planet, GameState } from "./state";

export const MOONS = {
  /** Hélix por helio-3 en una luna frente a un planeta (×1,25). */
  refineYield: 1.25,
  /** Celdas brutas (o silicio) por batería en una luna frente a un planeta. */
  batteryInput: 0.75,
  /** Parte del vuelo de más que se ve venir por nivel de Phalanx. */
  phalanxPerLevel: 0.05,
  /** Sistemas de alcance por nivel de Phalanx (en la misma galaxia). */
  phalanxRangePerLevel: 1,
  /** Nivel del Dique lunar que repara naves grandes (muelle avanzado). */
  dockLargeLevel: 6,
};

export const isMoon = (p: Pick<Planet, "kind">) => p.kind === "luna";

/** Multiplicador del hélix que sale de cada unidad de helio-3 en ese asentamiento. */
export const refineYieldOn = (p: Pick<Planet, "kind">) => (isMoon(p) ? MOONS.refineYield : 1);

/** Multiplicador de las celdas brutas o el silicio que gasta cada batería. */
export const batteryInputOn = (p: Pick<Planet, "kind">) => (isMoon(p) ? MOONS.batteryInput : 1);

/** Alcance en sistemas de un Phalanx de ese nivel (0 si no hay). */
export const phalanxRange = (level: number) => (level > 0 ? level * MOONS.phalanxRangePerLevel : -1);

export interface PhalanxCover {
  /** Luna con el mejor Phalanx que cubre ese sistema. */
  moonId: string;
  level: number;
  /** Parte del vuelo de más que se ve venir. */
  bonus: number;
}

/** Lunas propias (del dueño `owner`, el jugador por defecto) con Phalanx. */
export function phalanxMoons(state: GameState, owner?: string): Planet[] {
  const who = owner ?? state.player.id;
  return state.planets.filter((p) => isMoon(p) && (p.owner ?? state.player.id) === who && (p.buildings.phalanx_lunar ?? 0) > 0);
}

/** El mejor Phalanx que vigila ese sistema (null si ninguno llega). */
export function phalanxCover(state: GameState, c: { galaxy: number; system: number } | undefined, owner?: string): PhalanxCover | null {
  if (!c) return null;
  let best: PhalanxCover | null = null;
  for (const m of phalanxMoons(state, owner)) {
    const lvl = m.buildings.phalanx_lunar ?? 0;
    if (m.coords.galaxy !== c.galaxy || Math.abs(m.coords.system - c.system) > phalanxRange(lvl)) continue;
    if (!best || lvl > best.level) best = { moonId: m.id, level: lvl, bonus: lvl * MOONS.phalanxPerLevel };
  }
  return best;
}

/** ¿Vigila algún Phalanx tuyo ese sistema? */
export const underPhalanx = (state: GameState, c: { galaxy: number; system: number } | undefined) => phalanxCover(state, c) !== null;
