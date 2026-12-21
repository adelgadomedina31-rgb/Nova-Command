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
  /**
   * Munición especial elegida (por defecto "estandar"). Con una lista, cada
   * arma usa la de su familia (p. ej. perforante en los cañones y célula
   * infrarroja en los láseres).
   */
  ammo?: string | string[];
  /** Casco inicial en fracción 0..1 (naves que ya llegan dañadas). */
  hullFraction?: number;
}

/**
 * Fase 8: orden de fuego de una flota. Cambia a quién se dispara (no el daño):
 * equilibrado (cada arma busca su tamaño), fuego concentrado (lo más duro y lo
 * dañado, hasta hundirlo), cazar escoltas (fragatas, destructores y guerra
 * electrónica) o atacar la logística (apoyo, reparación e insignia). La guerra
 * electrónica de la flota se centra en ese mismo grupo.
 */
export type FireOrder = "equilibrado" | "concentrado" | "cazar_escoltas" | "atacar_logistica";
export const FIRE_ORDERS: FireOrder[] = ["equilibrado", "concentrado", "cazar_escoltas", "atacar_logistica"];

/** Fase 8: papel de una flota respecto a las demás de su bando. */
export type FleetStance = "asaltar" | "proteger" | "flanquear";
export const FLEET_STANCES: FleetStance[] = ["asaltar", "proteger", "flanquear"];

/** Nombre y explicación de cada orden de fuego (interfaz e informes). */
export const FIRE_ORDER_TEXT: Record<FireOrder, { name: string; text: string }> = {
  equilibrado: { name: "Equilibrado", text: "Cada arma busca el blanco que mejor le va por tamaño. Sin huecos, pero sin foco." },
  concentrado: { name: "Fuego concentrado", text: "Toda la flota (y su guerra electrónica) se vuelca en las naves más duras y las dañadas hasta hundirlas. Las demás amenazas quedan sin vigilar." },
  cazar_escoltas: { name: "Cazar escoltas", text: "Prioriza fragatas, destructores y naves de guerra electrónica: abre paso a tus cazas contra las capitales." },
  atacar_logistica: { name: "Atacar logística", text: "Prioriza cisternas, munición, naves de reparación y la insignia enemiga. Combínalo con Flanquear para alcanzarlas detrás." },
};

/** Nombre y explicación de cada papel entre flotas. */
export const FLEET_STANCE_TEXT: Record<FleetStance, { name: string; text: string }> = {
  asaltar: { name: "Asaltar", text: "Combate normal." },
  proteger: { name: "Proteger a…", text: "Se interpone: recibe parte del fuego dirigido a la flota que protege (hasta un 40 %) y la cubre con su antiaérea." },
  flanquear: { name: "Flanquear", text: "Desde la ronda 2 alcanza la retaguardia enemiga si es más rápida que el enemigo, pero recibe un 30 % más de fuego." },
};

/**
 * Escuadrones: grupos de clases dentro de una flota con su propia orden.
 * Sirven para tener control fino (sobre todo de los cazas) sin pizarra: se
 * guardan en la flota o en la defensa del planeta y valen para cada combate.
 *
 * - atacar: combate libre (como siempre).
 * - escoltar: vuela pegado a otras naves de su flota, bajo su antiaérea: el
 *   enemigo le acierta menos y le busca menos, y sus naves se interponen ante
 *   los cazas enemigos que van a por lo escoltado.
 * - reserva: espera fuera del combate (ni dispara ni recibe) hasta que el
 *   cielo está despejado (cazas enemigos ≤ 2 a 1 y la mitad de su antiaérea
 *   caída) o la línea propia pierde la mitad (si nada de eso pasa, se
 *   conserva entero).
 */
export type SquadronOrder = "atacar" | "escoltar" | "reserva";
export const SQUADRON_ORDERS: SquadronOrder[] = ["atacar", "escoltar", "reserva"];
/** A quién escolta: toda la flota (lo que no son cazas) o un tamaño de casco. */
export type EscortTarget = "flota" | "S" | "M" | "L" | "XL";
export const ESCORT_TARGETS: EscortTarget[] = ["flota", "S", "M", "L", "XL"];
/** Blanco preferido del escuadrón (peso ×3 al grupo). */
export type SquadronTarget = "auto" | "cazas" | "escoltas" | "capitales" | "logistica";
export const SQUADRON_TARGETS: SquadronTarget[] = ["auto", "cazas", "escoltas", "capitales", "logistica"];

export interface SquadronInput {
  name: string;
  /** Clases de nave que lo forman (si una clase está en dos, manda el primero). */
  classes: string[];
  order?: SquadronOrder;
  /** Con «escoltar»: a quién. Por defecto, la flota. */
  escort?: EscortTarget;
  target?: SquadronTarget;
  /** Se retira del combate al perder esta fracción de sus naves (0,25 / 0,5 / 0,75). Sin dato: aguanta hasta el final. */
  retreatAt?: number;
}

export const SQUADRON_ORDER_TEXT: Record<SquadronOrder, { name: string; text: string }> = {
  atacar: { name: "Atacar", text: "Combate libre: busca sus blancos por todo el campo." },
  escoltar: { name: "Escoltar", text: "Vuela pegado a las naves que escolta, bajo su antiaérea: el enemigo le acierta un 40 % menos y le busca la mitad, y se interpone ante los cazas que van a por lo escoltado." },
  reserva: { name: "Reserva", text: "Espera fuera del combate (ni dispara ni recibe) a que el cielo esté despejado: entra cuando los cazas enemigos ya no le superan más de 2 a 1 y el enemigo ha perdido la mitad de su antiaérea, o si tu línea ha perdido la mitad. Si no, vuelve entero." },
};
export const ESCORT_TARGET_TEXT: Record<EscortTarget, string> = {
  flota: "Toda la flota", S: "Fragatas", M: "Destructores y cruceros", L: "Naves de línea", XL: "Capitales",
};
export const SQUADRON_TARGET_TEXT: Record<SquadronTarget, string> = {
  auto: "Automático", cazas: "Cazas", escoltas: "Escoltas (fragatas y destructores)", capitales: "Naves grandes y capitales", logistica: "Logística y apoyo",
};

/** Lo que hizo cada escuadrón en la batalla. */
export interface SquadronResult {
  fleet: number;
  name: string;
  order: SquadronOrder;
  ships: number;
  lost: number;
  /** Naves que se retiraron a tiempo (sanas o dañadas). */
  escaped: number;
  /** Ronda en que entró (reserva). */
  enteredRound?: number;
  /** Ronda en que se retiró por bajas. */
  brokeOffRound?: number;
  /** Disparos enemigos que desvió hacia sí (escolta). */
  screened?: number;
}

export interface FleetInput {
  name: string;
  commander: SkillLevel;
  doctrine: Doctrine;
  groups: ShipGroupInput[];
  /** Multiplicador de eficacia (defensas con poca energía, por ejemplo). Por defecto 1. */
  efficiency?: number;
  /** Fase 2: multiplicador del hélix que cuesta huir (postura orbital alta 0,6; baja 1,5). Por defecto 1. */
  fleeCost?: number;
  /** Munición básica a bordo por línea. Sin dato: sin límite (piratas, simulaciones). */
  supply?: Partial<Supplies>;
  /**
   * Cargas de la munición especial de los grupos: un número (bolsa común) o
   * cargas por tipo de munición. Sin dato: sin límite.
   */
  specialCharges?: number | Record<string, number>;
  /**
   * Capa de la defensa (asedio a un planeta o una base): 0 la flota defensora,
   * 1 la reserva, 2 la órbita (minas, escudos y defensas orbitales), 3 la
   * superficie. El atacante solo puede apuntar a la capa más baja que sigue en
   * pie; las naves de capas de más atrás no disparan hasta que les toca, y las
   * defensas fijas disparan siempre que tengan alcance.
   */
  layer?: number;
  /**
   * Helio-3 en los tanques para maniobrar (cada ronda gasta un poco) y para
   * huir a otro sistema. Sin dato: sin límite.
   */
  fuel?: number;
  /** Fila de cada clase (formación). Sin dato: las de combate en línea y las de apoyo en retaguardia. */
  rows?: Record<string, "vanguardia" | "linea" | "retaguardia">;
  /** Fase 8: orden de fuego (por defecto, equilibrado). */
  fireOrder?: FireOrder;
  /** Fase 8: papel entre flotas (por defecto, asaltar). */
  stance?: FleetStance;
  /** Con «proteger»: índice (en este bando) de la flota a la que protege. */
  protects?: number;
  /** Fase 8: clase de la nave insignia (una de las suyas). */
  flagship?: string;
  /** Escuadrones con órdenes propias (las clases que no estén en ninguno atacan). */
  squadrons?: SquadronInput[];
}

export interface SideInput {
  name: string;
  fleets: FleetInput[];
  /**
   * Fase 2: ¿puede este bando emboscar? (doctrina emboscada en terreno que lo
   * permite). Por defecto sí; tus defensores e interceptores necesitan Sensores 4.
   */
  ambushReady?: boolean;
  /**
   * Bonos de investigación: daño extra por tipo (0.06 = +6 %), escudo extra,
   * casco extra y daño extra contra defensas (bombardeo orbital).
   */
  bonus?: {
    damage?: Partial<Record<DamageType, number>>;
    shield?: number;
    hull?: number;
    vsDefense?: number;
    /** Blindaje extra (fracción): materiales compuestos y aleaciones avanzadas. */
    armor?: number;
    /** Escudo extra según el tipo de escudo de la unidad (Escudos reactivos, disipadores, iónicos). */
    shieldByType?: Partial<Record<ShieldType, number>>;
    /** Escudo extra de las defensas fijas (Escudos planetarios). */
    defenseShield?: number;
    /** Fase 8: potencia extra de su guerra electrónica (0.05 = +5 %). */
    ewar?: number;
    /** Fase 8: resistencia a la interferencia enemiga (Sensores; 0.2 = −20 %). */
    eccm?: number;
  };
}

export interface BattleInput {
  attacker: SideInput;
  defender: SideInput;
  terrainId: string;
  seed: number;
  maxRounds?: number;
  /**
   * Rondas de aproximación: en la primera solo disparan las armas de largo
   * alcance; en la segunda, también las de alcance medio (ver APPROACH_STEPS).
   */
  approach?: number;
  /**
   * Asedio: el defensor tiene capas y defensas fijas. Si su flota se
   * desmoraliza huye (si tiene combustible) pero las defensas siguen peleando.
   */
  siege?: boolean;
  /** Nombres de las capas del defensor, para el informe. */
  layerNames?: string[];
  /**
   * Sin cuartel (orden del atacante): si tras las rondas normales nadie gana,
   * la flota atacante se retira tácticamente, se reagrupa y vuelve a atacar
   * sin retirarse hasta un resultado definitivo.
   */
  noQuarter?: boolean;
}

export type SideKey = "atacante" | "defensor";

export interface RoundSnapshot {
  round: number;
  atacante: { points: number; ships: number; morale: number };
  defensor: { points: number; ships: number; morale: number };
  /** Fuego de cada bando en la ronda (proyectiles, impactos y daño hecho). */
  fire?: Record<SideKey, {
    shots: number; hits: number; damage: number;
    /** Fase 10: el daño de la ronda repartido entre escudo y casco, y por familia de armas (informes nuevos). */
    shield?: number; hull?: number; byFamily?: Partial<Record<WeaponFamily, number>>;
  }>;
  /** Fase de la batalla en esta ronda (aproximación, flota, órbita, superficie…). */
  phase?: string;
  /** Unidades que cayeron (destruidas o inutilizadas) en esta ronda, por clase. */
  lost?: Record<SideKey, Record<string, number>>;
  /** Misiles y torpedos derribados por la defensa de punto de cada bando en esta ronda. */
  intercepted?: Record<SideKey, number>;
  /** Casco reparado y escudo proyectado por las naves de reparación de cada bando. */
  repaired?: Record<SideKey, { hull: number; shield: number }>;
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
  /** Supervivientes (incluye las que huyeron a tiempo). */
  survived: number;
  /** De las supervivientes, las que huyeron del combate. */
  escaped?: number;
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
  fleetUsed?: { supply: Supplies; special: number; byType?: Record<string, number> }[];
  /** Ráfagas que gastan munición, por familia. */
  ammoShots?: Partial<Record<WeaponFamily, number>>;
  /** Fuego por familia de armas. */
  fire?: Partial<Record<WeaponFamily, FireStats>>;
  /** Helio-3 gastado por flota en maniobras y en huir (solo flotas con combustible). */
  fleetFuel?: number[];
  /** Flotas que huyeron del combate (índices) y las que no pudieron por falta de combustible. */
  fled?: number[];
  stranded?: number[];
  /** Misiles y torpedos enemigos que derribó su defensa de punto (y cuántos le lanzaron). */
  intercepted?: number;
  missilesFaced?: number;
  /** Ráfagas de armas caras que no se dispararon por falta de un blanco al que pudieran acertar. */
  heldFire?: number;
  /** Subsistemas dañados en sus naves grandes, por clase. */
  subsystems?: Record<string, { motores: number; armas: number; escudos: number }>;
  /** Lo que repararon sus naves de reparación en toda la batalla. */
  repaired?: { hull: number; shield: number };
  /** Fila de cada clase en la batalla (formación). */
  rows?: Record<string, "vanguardia" | "linea" | "retaguardia">;
  /** Con varias flotas en el bando: bajas y dañadas de cada una (en el orden de la entrada). */
  /** Unidades que no llegaron a entrar en combate (la reserva que esperó atracada), por clase. */
  idle?: Record<string, number>;
  perFleet?: { byClass: Record<string, ClassLosses>; damaged: { classId: string; hullFraction: number }[] }[];
  /** Fase 8: lo que hizo cada flota (en el orden de la entrada): daño hecho, recibido y el que absorbió por otras. */
  fleetStats?: FleetStats[];
  /** Fase 8: efectos de su guerra electrónica sobre el enemigo. */
  ewar?: EwarStats;
  /** Fase 8: su nave insignia cayó en esta ronda. */
  flagshipLostRound?: number;
  /** Escuadrones: qué hizo cada uno. */
  squadrons?: SquadronResult[];
}

/** Fase 8: aporte de una flota a la batalla. */
export interface FleetStats {
  dealt: number;
  taken: number;
  /** Daño que recibió en lugar de la flota que protegía. */
  screened: number;
  /** Ronda desde la que flanqueó (si llegó a flanquear). */
  flankedFrom?: number;
}

/** Fase 8: efectos de la guerra electrónica de un bando sobre el enemigo. */
export interface EwarStats {
  /** Naves enemigas pintadas (suma por ronda) y cuántas de ellas cayeron estando pintadas. */
  painted: number;
  paintedKilled: number;
  /** Naves enemigas interferidas por ECM (suma por ronda) y disparos que fallaron por ello (estimado). */
  jammed: number;
  jamMisses: number;
  /** Naves enemigas sujetas por inhibidores (suma por ronda) y las que no pudieron saltar y cayeron en la persecución. */
  webbed: number;
  trapped: number;
  /** Se impidió que el enemigo se retirara por no hacer daño (rondas). */
  heldRetreat: number;
  /** Mayor parte del enemigo cubierta en una ronda (0–1) por cada efecto. */
  coverage: { paint: number; ecm: number; web: number };
}

export interface BattleResult {
  winner: SideKey | "empate";
  reason: string;
  roundsFought: number;
  rounds: RoundSnapshot[];
  /** Sin cuartel: ronda tras la que el atacante se reagrupó y volvió a atacar. */
  regroupedAfter?: number;
  atacante: SideResult;
  defensor: SideResult;
  debris: { ferrita: number; silicio: number };
  /** Nombre de cada bando (para batallas entre NPC, donde no hay "tus fuerzas"). */
  names?: { atacante: string; defensor: string };
  /** Fase 2: terreno donde se combatió (las batallas de antes no lo guardan). */
  terrainId?: string;
  /** Fase 8: materiales manufacturados recuperables en los escombros (placas, componentes, imanes). */
  debrisGoods?: Partial<Record<"placas_titanio" | "componentes" | "imanes", number>>;
}
