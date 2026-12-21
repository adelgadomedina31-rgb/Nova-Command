/**
 * Fase 9: bloqueo orbital.
 *
 * Una incursión que vence en tu órbita puede quedarse allí en lugar de volver
 * a su nido (o a su mundo, si es de una civilización). Mientras dure el
 * bloqueo:
 * - las rutas logísticas que salen o llegan a ese mundo se paran (motivo «Bloqueo»);
 * - de ese mundo no salen naves civiles (transportes, comercio, mineros, colonos…);
 * - todo convoy que llega (transporte, despliegue o ruta) choca con la flota
 *   del bloqueo: si no gana, no descarga y vuelve a casa.
 *
 * Se rompe venciendo a la flota del bloqueo: con «Romper el bloqueo» (las
 * naves de guerra atracadas y las defensas orbitales del mundo) o mandando
 * naves de guerra en despliegue o transporte desde otro mundo. Si nadie lo
 * rompe, se levanta solo al cabo de un día y las naves vuelven a casa.
 *
 * Las reglas valen igual para «un atacante y un defensor» (multijugador): el
 * bloqueo guarda quién lo hace (`by`) y de quién es el mundo (`owner`).
 */
import { SHIP_CLASSES } from "../data/ships";
import type { NestTypeId } from "../data/pirates";
import type { Blockade, GameState, MissionKind } from "./state";

const H = 3_600_000;

export const BLOCKADE = {
  /** Probabilidad de que una incursión vencedora se quede bloqueando, por clase de banda. */
  chance: { contrabandistas: 0.15, saqueadores: 0.3, corsarios: 0.45, senor_guerra: 0.45 } as Record<NestTypeId, number>,
  /** Lo mismo para el ataque de una civilización en guerra. */
  civChance: 0.4,
  /** Naves de combate mínimas que tienen que quedar en pie para bloquear. */
  minShips: 3,
  /** Horas de partida que dura (más o menos un 25 %). */
  hours: 24,
  spread: 0.25,
  /** Misiones que pueden salir de un mundo bloqueado (las de guerra y las sondas). */
  allowed: ["ataque", "escolta", "espionaje"] as MissionKind[],
};

/** Bloqueo activo sobre un mundo (o nada). */
export function blockadeOf(state: GameState, planetId: string): Blockade | undefined {
  return (state.blockades ?? []).find((b) => b.planetId === planetId);
}

/** Naves de combate de un bloqueo. */
export const blockadeShips = (b: Pick<Blockade, "ships">) =>
  Object.entries(b.ships).reduce((a, [id, n]) => a + (SHIP_CLASSES[id]?.combatant ? n : 0), 0);

/** Horas que le quedan a un bloqueo (a la velocidad de la partida). */
export const blockadeHoursLeft = (state: GameState, b: Blockade) => Math.max(0, (b.until - state.now) / H);

/** Duración de un bloqueo nuevo (`r` entre 0 y 1). */
export const blockadeMs = (state: GameState, r: number) => ((BLOCKADE.hours * (1 - BLOCKADE.spread + 2 * BLOCKADE.spread * r)) * H) / state.speed;

/** Por qué no puede salir esa misión de un mundo bloqueado (o null si puede). */
export function blockadeLock(state: GameState, planetId: string, kind: MissionKind): string | null {
  const b = blockadeOf(state, planetId);
  if (!b || BLOCKADE.allowed.includes(kind)) return null;
  const p = state.planets.find((x) => x.id === planetId);
  return `La órbita de ${p?.name ?? "ese mundo"} está bloqueada por ${b.name}: rompe el bloqueo antes de sacar naves civiles`;
}

/** Próximo bloqueo que se levanta solo. */
export function blockadesNextEvent(state: GameState): number {
  let next = Infinity;
  for (const b of state.blockades ?? []) if (b.until < next) next = b.until;
  return next;
}
