import type { DamageType, ShieldType } from "../data/damage";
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
  /** Multiplicador de eficacia (defensas con poca energía, por ejemplo). Por defecto 1. */
  efficiency?: number;
}

export interface SideInput {
  name: string;
  fleets: FleetInput[];
  /**
   * Bonos de investigación: daño extra por tipo (0.06 = +6 %), escudo extra,
   * casco extra y daño extra contra defensas (bombardeo orbital).
   */
  bonus?: {
    damage?: Partial<Record<DamageType, number>>;
    shield?: number;
    hull?: number;
    vsDefense?: number;
    /** Escudo extra según el tipo de escudo de la unidad (Escudos reactivos, disipadores, iónicos). */
    shieldByType?: Partial<Record<ShieldType, number>>;
    /** Escudo extra de las defensas fijas (Escudos planetarios). */
    defenseShield?: number;
  };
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
  /** Disparos de armas cinéticas (gastan munición), contando los encadenados. */
  kineticShots?: number;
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
