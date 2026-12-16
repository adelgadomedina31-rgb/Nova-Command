/**
 * Fase 5 · Reglas de la capital: capacidad de mando, Astillero Capital y
 * biomas (los datos están en data/capital.ts).
 */
import { BIOME, BIOMES, CAPITAL_YARD, COMMAND, biomeAffine, type BiomeId } from "../data/capital";
import type { BuildingId } from "../data/buildings";
import { PRODUCTION_BY_ID } from "../data/production";
import { SHIP_CLASSES, hullClassOf } from "../data/ships";
import { homePlanet, type GameState, type Planet } from "./state";

/** ¿Es la capital del imperio? */
export const isCapital = (state: GameState, p: Planet) => p.id === state.homeId;

/** Puntos de mando que gasta un asentamiento (la capital, 0). */
export function commandCost(state: GameState, p: Planet): number {
  if (isCapital(state, p)) return 0;
  return COMMAND.cost[p.kind ?? "planeta"] ?? 0;
}

/** Puntos de mando que gastan todos tus asentamientos. */
export function commandUsed(state: GameState): number {
  let n = 0;
  for (const p of state.planets) if (!p.owner || p.owner === state.player.id) n += commandCost(state, p);
  return n;
}

/** Capacidad de mando: Alto Mando de la capital y Administración imperial. */
export function commandCapacity(state: GameState, altoMando = homePlanet(state).buildings.alto_mando ?? 0): number {
  return COMMAND.base + COMMAND.perLevel * altoMando + COMMAND.perAdminLevel * (state.research.administracion_imperial ?? 0);
}

/** Puntos de más (0 si cabes). */
export const commandExcess = (state: GameState) => Math.max(0, commandUsed(state) - commandCapacity(state));

/** Producción que se pierde por pasarse de la capacidad de mando (0..0,6). */
export function commandPenaltyFraction(state: GameState): number {
  return Math.min(COMMAND.maxPenalty, COMMAND.penaltyPerPoint * commandExcess(state));
}

/** Multiplicador de producción de un asentamiento por la capacidad de mando (la capital no lo sufre). */
export function commandPenalty(state: GameState, p: Planet): number {
  if (isCapital(state, p)) return 1;
  return 1 - commandPenaltyFraction(state);
}

/** Nivel de Alto Mando que cubre `used` puntos de mando (para la migración). */
export function altoMandoFor(used: number, admin: number): number {
  const need = used - COMMAND.base - COMMAND.perAdminLevel * admin;
  return need <= 0 ? 0 : Math.ceil(need / COMMAND.perLevel);
}

// ───────────────────────────── Astillero Capital ─────────────────────────────

/** Naves XL (capitales): las que piden Astillero Capital. Las defensas no. */
export function needsCapitalYard(unitId: string): boolean {
  const d = PRODUCTION_BY_ID[unitId];
  const c = SHIP_CLASSES[unitId];
  if (!d || !c || d.facility === "centro_defensa" || d.facility === "fabrica_municion") return false;
  return hullClassOf(c) === "XL";
}

export type CapitalYardCheck = { ok: true; costFactor: number } | { ok: false; reason: string };

/** ¿Se puede fabricar esa nave XL en ese asentamiento? Y a qué coste. */
export function capitalYardCheck(state: GameState | undefined, p: Planet, unitId: string): CapitalYardCheck {
  if (!needsCapitalYard(unitId)) return { ok: true, costFactor: 1 };
  if (!state) return { ok: false, reason: "Requiere Astillero Capital" };
  if (isCapital(state, p)) {
    return (p.buildings.astillero_capital ?? 0) >= 1 ? { ok: true, costFactor: 1 } : { ok: false, reason: "Requiere Astillero Capital" };
  }
  const orbital = p.buildings.astillero_orbital ?? 0;
  const mando = homePlanet(state).buildings.alto_mando ?? 0;
  if (orbital >= CAPITAL_YARD.colonyOrbital && mando >= CAPITAL_YARD.colonyCommand) return { ok: true, costFactor: CAPITAL_YARD.colonyCostFactor };
  return {
    ok: false,
    reason: `Las naves capitales se fabrican en la capital con Astillero Capital; en una colonia, con Astillero orbital ${CAPITAL_YARD.colonyOrbital} y Alto Mando ${CAPITAL_YARD.colonyCommand} en la capital (coste ×${CAPITAL_YARD.colonyCostFactor})`,
  };
}

/** Multiplicador de coste de una nave en ese asentamiento (1 o ×4 en una colonia). */
export function unitCostFactor(state: GameState | undefined, p: Planet, unitId: string): number {
  const c = capitalYardCheck(state, p, unitId);
  return c.ok ? c.costFactor : 1;
}

/** Niveles extra que suma el Astillero Capital a la velocidad de las naves XL de la capital. */
export function capitalYardLevels(state: GameState | undefined, p: Planet, unitId: string): number {
  if (!state || !isCapital(state, p) || !needsCapitalYard(unitId)) return 0;
  return p.buildings.astillero_capital ?? 0;
}

// ───────────────────────────── Biomas ─────────────────────────────

export const biomeName = (b: BiomeId | undefined) => (b ? BIOMES[b].name : "Sin bioma");

/** Velocidad de un edificio por el bioma (1,25 si es afín). */
export const biomeSpeed = (p: Planet, b: BuildingId) => (biomeAffine(p.biome, b) ? 1 + BIOME.speed : 1);

/** Energía que gasta un edificio por el bioma (0,8 si es afín). */
export const biomeEnergy = (p: Planet, b: BuildingId) => (biomeAffine(p.biome, b) ? 1 - BIOME.energy : 1);

/** ¿Tiene el bioma de ese planeta mena que extraer? */
export const biomeHasOre = (p: Planet) => !!p.biome && Object.keys(BIOMES[p.biome].ore).length > 0 && (p.kind ?? "planeta") === "planeta";
