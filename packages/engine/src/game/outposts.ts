/**
 * Puestos avanzados (rediseño, guardado v27).
 *
 * Un puesto avanzado es una base pequeña en un asteroide, una luna ajena o un
 * planeta no habitable. Lo monta la nave de avanzada (más barata que la
 * colonizadora) y sirve para tres cosas:
 *  - base minera y refinado según el bioma (`OUTPOST_INDUSTRY` en colonies.ts);
 *  - vigilar el espacio profundo con la Antena de espacio profundo: las
 *    flotas que salen de su zona contra tus asentamientos se ven antes y los
 *    nidos a su alcance dejan de estar ocultos;
 *  - atracar flotas y exportar a la capital con rutas logísticas, gracias al
 *    Muelle de atraque.
 *
 * Los piratas también los atacan: los saquean como a un planeta y, si los
 * bombardean y rompen sus defensas, el puesto se pierde (`loseOutpost`).
 */
import { pushLog, type GameState, type Planet } from "./state";

export const OUTPOSTS = {
  /** Sistemas que vigila la antena por nivel. */
  radarRangePerLevel: 1,
  /** Parte del vuelo de más que se ve venir por nivel de antena. */
  radarPerLevel: 0.05,
  /** Un puesto recién fundado no se pierde por un bombardeo en sus primeras 24 h. */
  graceMs: 24 * 3_600_000,
} as const;

/** Alcance en sistemas de una antena de ese nivel (-1 si no hay). */
export const radarRange = (level: number) => (level > 0 ? level * OUTPOSTS.radarRangePerLevel : -1);

export interface RadarCover {
  /** Puesto con la mejor antena que vigila ese sistema. */
  outpostId: string;
  level: number;
  /** Parte del vuelo de más que se ve venir. */
  bonus: number;
}

/** Puestos propios (del dueño `owner`, el jugador por defecto) con antena. */
export function radarOutposts(state: GameState, owner?: string): Planet[] {
  const who = owner ?? state.player.id;
  return state.planets.filter((p) => p.kind === "puesto" && (p.owner ?? state.player.id) === who && (p.buildings.antena_espacio ?? 0) > 0);
}

/** La mejor antena que vigila ese sistema (null si ninguna llega). */
export function radarCover(state: GameState, c: { galaxy: number; system: number } | undefined, owner?: string): RadarCover | null {
  if (!c) return null;
  let best: RadarCover | null = null;
  for (const o of radarOutposts(state, owner)) {
    const lvl = o.buildings.antena_espacio ?? 0;
    if (o.coords.galaxy !== c.galaxy || Math.abs(o.coords.system - c.system) > radarRange(lvl)) continue;
    if (!best || lvl > best.level) best = { outpostId: o.id, level: lvl, bonus: lvl * OUTPOSTS.radarPerLevel };
  }
  return best;
}

/** ¿Vigila alguna antena tuya ese sistema? */
export const underRadar = (state: GameState, c: { galaxy: number; system: number } | undefined) => radarCover(state, c) !== null;

/**
 * El puesto se pierde (bombardeado sin defensas): desaparece con todo lo que
 * guardaba. Lo que dependía de él se reubica en la capital: las misiones que
 * salieron de allí vuelven a la capital, las rutas se paran solas y las
 * incursiones que iban hacia él se retiran.
 */
export function loseOutpost(state: GameState, p: Planet, t: number): void {
  const i = state.planets.indexOf(p);
  if (i < 0 || p.kind !== "puesto" || p.id === state.homeId) return;
  state.planets.splice(i, 1);
  const home = state.homeId;
  for (const m of state.missions) {
    if (m.planetId === p.id) m.planetId = home;
    if (m.returnTo === p.id) m.returnTo = home;
  }
  state.raids = (state.raids ?? []).filter((r) => r.planetId !== p.id);
  for (const o of state.officers ?? []) if (o.planetId === p.id) o.planetId = home;
  if (state.fleetGroups) state.fleetGroups = state.fleetGroups.filter((g) => g.planetId !== p.id);
  pushLog(state, { at: t, type: "puesto_perdido", name: p.name });
}
