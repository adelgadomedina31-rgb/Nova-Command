import type { Doctrine } from "../data/terrain";

export interface SkillLevel {
  level: number;
  stars: number;
}

/** Un grupo de naves iguales con la misma tripulación (un escuadrón de cazas es un grupo). */
export interface ShipGroupInput {
  classId: string;
  count: number;
  pilots: SkillLevel;
  /** Munición elegida para armas cinéticas (por defecto "estandar"). */
  ammo?: string;
  /** Casco inicial en fracción 0..1 (naves que ya llegan dañadas). */
  hullFraction?: number;
}

export interface FleetInput {
  name: string;
  commander: SkillLevel;
  doctrine: Doctrine;
  groups: ShipGroupInput[];
}

export interface SideInput {
  name: string;
  fleets: FleetInput[];
}

export interface BattleInput {
  attacker: SideInput;
  defender: SideInput;
  terrainId: string;
  seed: number;
  maxRounds?: number;
}

export type SideKey = "atacante" | "defensor";

export interface RoundSnapshot {
  round: number;
  atacante: { points: number; ships: number; morale: number };
  defensor: { points: number; ships: number; morale: number };
}

export interface ClassLosses {
  destroyed: number;
  disabled: number;
  lostInRetreat: number;
  survived: number;
}

export interface SideResult {
  startPoints: number;
  endPoints: number;
  startShips: number;
  endShips: number;
  morale: number;
  retreated: boolean;
  byClass: Record<string, ClassLosses>;
  /** Supervivientes con casco por debajo del 100 %, para reparar. */
  damaged: { classId: string; hullFraction: number }[];
}

export interface BattleResult {
  winner: SideKey | "empate";
  reason: string;
  roundsFought: number;
  rounds: RoundSnapshot[];
  atacante: SideResult;
  defensor: SideResult;
  debris: { ferrita: number; silicio: number };
}
