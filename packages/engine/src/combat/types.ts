import type { DamageType, ShieldType } from "../data/damage";
import type { Supplies, WeaponFamily } from "../data/weapons";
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
  /** Munición básica a bordo por línea. Sin dato: sin límite (piratas, simulaciones). */
  supply?: Partial<Supplies>;
  /** Cargas de la munición especial de los grupos. Sin dato: sin límite. */
  specialCharges?: number;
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
  /** Fuego de cada bando en la ronda (proyectiles, impactos y daño hecho). */
  fire?: Record<SideKey, { shots: number; hits: number; damage: number }>;
}

/** Fuego de una familia de armas en toda la batalla (proyectiles, impactos y daño a escudo y casco). */
export interface FireStats {
  shots: number;
  hits: number;
  shield: number;
  hull: number;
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
  /** Ráfagas de armas que gastan munición (una carga cada una), contando las encadenadas. */
  kineticShots?: number;
  /** Cargas gastadas por línea de suministro y de munición especial. */
  supplyUsed?: Supplies;
  specialUsed?: number;
  /** Lo mismo por flota (en el orden de la entrada). */
  fleetUsed?: { supply: Supplies; special: number }[];
  /** Ráfagas que gastan munición, por familia. */
  ammoShots?: Partial<Record<WeaponFamily, number>>;
  /** Fuego por familia de armas. */
  fire?: Partial<Record<WeaponFamily, FireStats>>;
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
