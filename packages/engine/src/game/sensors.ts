/**
 * Sensores: aviso anticipado de las incursiones (fase 1 del plan).
 *
 * Una incursión no se ve al salir: se detecta cuando le queda una parte de su
 * vuelo, mayor cuanto mejores son tus sensores. Hasta entonces no aparece en
 * Movimientos ni en el registro, y no se puede salir a interceptarla.
 *
 * Lo que se sabe de ella depende del nivel de Sensores al detectarla:
 *  0–1 hora de llegada · 2–3 tamaño aproximado · 4–5 composición por clases ·
 *  6+ quién ataca y con qué objetivo.
 *
 * Todo vale igual si el atacante es otro jugador: la regla habla de un
 * atacante y un planeta, no de piratas.
 */
import { SHIP_CLASSES } from "../data/ships";
import type { AttackObjective } from "../data/pirates";
import { pushLog, type GameState, type Raid } from "./state";
import { phalanxCover } from "./moons";
import { radarCover } from "./outposts";

export const SENSORS = {
  /** Parte del vuelo que ves venir sin Sensores. */
  baseFraction: 0.12,
  /** Más por nivel de Sensores. */
  perLevel: 0.06,
  /** Tope de la parte del vuelo que se ve. */
  maxFraction: 0.55,
  /** Más si tienes una flota o una sonda propia yendo al sistema del que sale. */
  nearbyFleetBonus: 0.1,
  /** Aviso mínimo en tiempo real, pase lo que pase (si el vuelo es más largo). */
  minWarningMs: 5 * 60 * 1000,
  /** Puntos de tamaño que separan una flota pequeña, mediana y grande. */
  sizeSmall: 15,
  sizeLarge: 60,
};

export type RaidSize = "pequena" | "mediana" | "grande";
export const RAID_SIZE_NAMES: Record<RaidSize, string> = { pequena: "pequeña", mediana: "mediana", grande: "grande" };

/** Lo que sabes de una incursión detectada, según el nivel de sensores con que la viste. */
export interface RaidIntel {
  level: number;
  arriveAt: number;
  size?: RaidSize;
  ships?: Record<string, number>;
  /** Quién ataca (nido o civilización) y qué busca. */
  source?: string;
  civ?: boolean;
  objective?: AttackObjective;
}

/** Parte del vuelo que verás venir (0–0,55). `extra` suma bonos (flotas cerca, Phalanx lunar). */
export function warningFraction(sensorLevel: number, extra = 0): number {
  return Math.min(SENSORS.maxFraction, SENSORS.baseFraction + SENSORS.perLevel * sensorLevel + extra);
}

/** ¿Tienes una flota en vuelo hacia (o en) el sistema del que sale el ataque? */
function fleetNear(state: GameState, origin: { galaxy: number; system: number } | undefined): boolean {
  if (!origin) return false;
  return state.missions.some((m) => {
    const t = m.target as { coords?: { galaxy: number; system: number } };
    return m.phase !== "vuelta" && t.coords?.galaxy === origin.galaxy && t.coords?.system === origin.system;
  });
}

function originOf(state: GameState, raid: Raid): { galaxy: number; system: number } | undefined {
  if (raid.nestId) return state.nests.find((n) => n.id === raid.nestId)?.coords;
  if (raid.worldId) return state.world?.worlds?.find((w) => w.id === raid.worldId)?.coords;
  return undefined;
}

/** Puntos de tamaño de una flota (los cazas cuentan poco). */
export function fleetSizePoints(ships: Record<string, number>): number {
  return Object.entries(ships).reduce((a, [id, n]) => a + (SHIP_CLASSES[id]?.sizePoints ?? 1) * n, 0);
}

export function raidSize(ships: Record<string, number>): RaidSize {
  const pts = fleetSizePoints(ships);
  return pts < SENSORS.sizeSmall ? "pequena" : pts < SENSORS.sizeLarge ? "mediana" : "grande";
}

/**
 * Al lanzar una incursión: cuándo la detectarás y con qué nivel de información.
 * `source` es el nombre de quien ataca (se revela con Sensores 6+). El aviso lo
 * da `processSensorsAt` en cuanto llega su hora (también si es ya).
 */
export function stampDetection(state: GameState, raid: Raid, source: string, civ = false): void {
  const level = state.research.sensores ?? 0;
  const flight = Math.max(0, raid.arriveAt - raid.launchAt);
  const target = state.planets.find((p) => p.id === raid.planetId);
  const phalanx = target ? phalanxCover(state, target.coords, target.owner)?.bonus ?? 0 : 0;
  // Antena de espacio profundo de un puesto: vigila la zona de la que sale el ataque.
  const origin = originOf(state, raid);
  const radar = radarCover(state, origin, target?.owner)?.bonus ?? 0;
  const fraction = warningFraction(level, (fleetNear(state, origin) ? SENSORS.nearbyFleetBonus : 0) + phalanx + radar);
  let at = raid.arriveAt - flight * fraction;
  at = Math.min(at, raid.arriveAt - SENSORS.minWarningMs);
  raid.detectedAt = Math.round(Math.max(raid.launchAt, at));
  raid.intelLevel = level;
  raid.source = source;
  if (civ) raid.civ = true;
}

function announce(state: GameState, raid: Raid) {
  raid.announced = true;
  const named = (raid.intelLevel ?? 0) >= 6;
  if (raid.nestId) {
    const nest = state.nests.find((n) => n.id === raid.nestId);
    if (nest) nest.seen = true;
  }
  pushLog(state, {
    at: raid.detectedAt ?? raid.launchAt, type: "incursion_detectada", raidId: raid.id,
    nestName: named ? raid.source ?? "" : "", arriveAt: raid.arriveAt,
    ...(named && raid.civ ? { civ: true } : {}),
    ...(named ? {} : { unknown: true }),
  });
}

/** Avisa de las incursiones que se detectan hasta el instante `t`. */
export function processSensorsAt(state: GameState, t: number): boolean {
  let changed = false;
  for (const r of state.raids ?? []) {
    if (!r.announced && (r.detectedAt ?? r.launchAt) <= t) {
      announce(state, r);
      changed = true;
    }
  }
  return changed;
}

/** Próximo aviso pendiente (para el reloj de `advance`). */
export function sensorsNextEvent(state: GameState): number {
  let next = Infinity;
  for (const r of state.raids ?? []) if (!r.announced && (r.detectedAt ?? r.launchAt) < next) next = r.detectedAt ?? r.launchAt;
  return next;
}

export const isDetected = (state: GameState, r: Raid) => (r.detectedAt ?? r.launchAt) <= state.now;

/** Incursiones que ya ves (lo único que debe mostrar la interfaz). */
export function visibleRaids(state: GameState): Raid[] {
  return (state.raids ?? []).filter((r) => isDetected(state, r));
}

/** Lo que sabes de una incursión ya detectada. */
export function raidIntel(raid: Raid): RaidIntel {
  const level = raid.intelLevel ?? 0;
  const out: RaidIntel = { level, arriveAt: raid.arriveAt };
  if (level >= 2) out.size = raidSize(raid.ships);
  if (level >= 4) out.ships = { ...raid.ships };
  if (level >= 6) {
    out.source = raid.source;
    out.civ = !!raid.civ;
    out.objective = raid.objective;
  }
  return out;
}

/** Título de una incursión según lo que sabes: quién ataca solo con Sensores 6+. */
export function raidTitle(raid: Raid): string {
  if ((raid.intelLevel ?? 0) >= 6 && raid.source) return `${raid.civ ? "Ataque" : "Incursión"} de ${raid.source}`;
  return "Flota hostil no identificada";
}

/** Quién ataca, o «origen desconocido» si tus sensores no llegan. */
export function raidWho(raid: Raid): string {
  return (raid.intelLevel ?? 0) >= 6 && raid.source ? raid.source : "Origen desconocido";
}

/** Qué verías con más nivel de Sensores (null si ya lo ves todo). */
export function sensorHint(level: number): string | null {
  if (level < 2) return "Con Sensores 2 verías el tamaño de la flota.";
  if (level < 4) return "Con Sensores 4 verías su composición y el terreno del combate.";
  if (level < 6) return "Con Sensores 6 sabrías quién ataca y qué busca.";
  return null;
}
