/**
 * Resolución de batallas al estilo OGame (rondas, escudos que se recargan,
 * disparo encadenado) con las capas de Nova Command: precisión por
 * experiencia, cohesión por límite de mando, frente del terreno, doctrinas,
 * munición y tipos de daño, moral, retirada con pérdidas y naves inutilizadas.
 */
import { clamp, createRng, type Rng } from "../rng";
import { ARMOR_RESISTS, AMMO_TYPES, HULL_MULT, SHIELD_MULT, SHIELD_TYPES, ammoFamilies, type AmmoType, type DamageType } from "../data/damage";
import { APPROACH_STEPS, EVASION, FAMILIES, RANGE_NAMES, SIZES, armorFactor, burstOf, penOf, emptySupplies, isAntiFighter, isPointDefense, trackingOf, familyOf, rangeOf, sizeOf, supplyOf, usesAmmoFamily, type Supplies, type WeaponFamily, type WeaponRange } from "../data/weapons";
import { SHIP_CLASSES, armorOf, combatBurnOf, hullClassOf, type ShipClass, type ShipTag, type Weapon } from "../data/ships";
import { ROWS, type Row } from "../data/formations";
import { DOCTRINE_MATRIX, TERRAINS, type Terrain } from "../data/terrain";
import { unitGoodsCost, type MaterialId } from "../data/materials";
import type { BattleInput, BattleResult, ClassLosses, EscortTarget, EwarStats, FireOrder, FireStats, FleetInput, FleetStats, SideInput, SideKey, SideResult, SquadronInput, SquadronResult, SquadronTarget } from "./types";

/** Constantes de equilibrio (todas en un sitio para ajustarlas con el simulador). */
export const COMBAT = {
  maxRounds: 6,
  /** Sin cuartel: rondas extra como mucho tras reagruparse (si nadie puede dañar al otro, empate). */
  noQuarterRounds: 40,
  /** Moral con la que vuelve la flota tras reagruparse (no baja de la que tenía). */
  regroupMorale: 50,
  /** Armas caras (M, L, torpedos y bombas) no disparan a blancos con menos de esta probabilidad de acierto. */
  holdFireBelow: 0.2,
  /** Lo que conservan de su puntería contra cazas: torpedos y bombas, armas L y armas M. */
  vsFighter: { torpedo: 0.12, L: 0.2, M: 0.75 },
  /** Fase 8: parte de sus puntos que ocupa un caza en un frente limitado (asteroides): se cuelan entre las rocas. */
  fighterFrontage: 0,
  /** Munición con esta puntería extra o más cuenta como guiada (recupera la mitad contra cazas). */
  guidedAccuracy: 0.12,
  baseAccuracy: 0.65,
  accuracyPerLevel: 0.07,
  minAccuracy: 0.15,
  maxAccuracy: 0.95,
  commanderBonusPerLevel: 0.04,
  commandBase: 8,
  commandPerLevel: 6,
  overCommandEfficiency: 0.4,
  ambushFirstStrike: 1.5,
  preferredTargetWeight: 3,
  bounceFraction: 0.01, // disparos por debajo del 1 % del escudo máximo rebotan (OGame)
  disabledBelow: 0.2, // con menos del 20 % de casco la nave queda inutilizada
  moraleBase: 60,
  moralePerCommanderLevel: 5,
  moraleLossScale: 100,
  moraleResistPerPilotLevel: 0.07,
  lopsidedPenalty: 5,
  retreatMorale: 25,
  pursuitBase: 0.1,
  pursuitDamage: 0.4,
  pursuitSlower: 0.2,
  pursuitPerCommanderLevel: 0.03,
  pursuitMax: 0.9,
  debrisFraction: 0.3,
  maxChain: 10,
  /**
   * Superioridad: el bando con este múltiplo de puntos del otro dispara antes
   * en cada ronda; las naves enemigas que ya ha destruido no llegan a disparar.
   */
  initiativeRatio: 3,
  /** Hélix que gasta cada nave en maniobras por ronda (fracción de su consumo por 1.000 de distancia; por clase, ver COMBAT_BURN). */
  fuelPerRound: 0.125,
  /** Huir a otro sistema cuesta lo que un salto de esta distancia (en miles). */
  fleeKm: 0.5,
  /** Sin combustible para maniobrar, la flota rinde menos (y no puede huir). */
  noFuelEfficiency: 0.75,
  /**
   * Control de tiro: cada arma busca el blanco que mejor le va según su tamaño
   * y el del blanco (una pieza L contra una nave de línea, un arma S contra
   * cazas), remata las naves dañadas y tira sobre las filas expuestas. Peso
   * extra por daño del blanco: (1 + focusDamaged · daño).
   */
  focusDamaged: 1.5,
  /** Defensa de punto: cada proyectil de cañón rotativo o de láser S cubre esta fracción de un misil por ronda. */
  pdPerProjectile: 0.25,
  /** Probabilidad de derribar cada misil o torpedo que entra mientras quede defensa de punto. */
  intercept: { misil: 0.45, torpedo: 0.3 } as Record<string, number>,
  /** Subsistemas de las naves L y XL: probabilidad por fracción de casco perdida en un impacto. */
  subsystemChance: 1.2,
  /** Persecución extra a una nave con los motores dañados. */
  pursuitEngines: 0.35,
  /** Escudo extra que puede proyectar una nave de reparación sobre otra (fracción de su escudo máximo). */
  shieldProjectionMax: 0.5,
  /**
   * Blancos fijos (defensas): no maniobran, así que casi no se falla (tiro al
   * pato). Puntería base, mínima y máxima contra ellos.
   */
  fixedHit: { base: 0.9, min: 0.85, max: 0.98 },
  /**
   * Recarga de escudos por ronda (fracción del máximo). En la primera ronda
   * están llenos; después solo se recupera esta parte: el fuego sostenido los
   * agota. Las defensas fijas recargan algo menos.
   */
  shieldRegen: { ship: 0.35, fixed: 0.25 },
  /**
   * Rondas seguidas sin hacer daño (pasada la aproximación) tras las que el
   * atacante se retira: sin munición o sin poder perforar, seguir no tiene
   * sentido.
   */
  stalemateRounds: 3,
  /**
   * Fase 8: guerra electrónica. La potencia de las naves de un tipo (suma de
   * `ewar`) frente a los puntos de tamaño del grupo enemigo al que apuntan da
   * la cobertura: 1 − e^(−potencia/puntos). Una sola nave ya cubre algo;
   * con más, la cobertura crece cada vez más despacio y nunca llega a toda
   * una flota grande, pero 50 contra 10 naves las cubren casi todas. La
   * intensidad sobre cada nave cubierta va de `minIntensity` a 1 según esa
   * misma proporción (hasta 1 con tanta potencia como puntos).
   */
  ewar: {
    minIntensity: 0.6,
    /** Pintor: el blanco esquiva hasta un 50 % menos, se le acierta +8 % y todo el bando le tira antes (peso ×(1 + 1,5)). */
    paint: { evasionCut: 0.5, accuracy: 0.08, weight: 1.5 },
    /** ECM: las naves M, L y XL interferidas aciertan hasta un 35 % menos. */
    ecm: { accuracyCut: 0.35 },
    /**
     * Inhibidor: las naves sujetas sufren el doble de persecución (+15 %) y,
     * con al menos la mitad de la flota sujeta, no puede saltar: ni retirada
     * por moral ni por no hacer daño.
     */
    web: { pursuit: 2, extra: 0.15, holdShare: 0.5 },
    /** Interdicción (destructor Singularidad): acierta un 30 % más a las naves de guerra electrónica. */
    interdictHit: 1.3,
    /** Sensores enemigos: nunca quitan más de esto a la interferencia. */
    maxEccm: 0.4,
  },
  /** Fase 8: nave insignia en pie: +5 de moral al empezar y +3 % de acierto a su flota; si cae, −10 de moral al bando. */
  flagship: { morale: 5, accuracy: 0.03, lossMorale: 10 },
  /** Fase 8: flanqueo desde la ronda 2: alcanza la retaguardia, pero recibe un 30 % más de fuego. */
  flank: { fromRound: 2, exposure: 1.3 },
  /** Fase 8: escolta: desvía hacia sí hasta el 40 % del fuego dirigido a la flota protegida (la mitad de la proporción de puntos). */
  protect: { max: 0.4, perRatio: 0.5 },
  /** Fase 8: orden de fuego: peso ×3 al grupo elegido; el fuego concentrado remata aún más lo dañado. */
  fireOrder: { group: 3, focusDamagedExtra: 2 },
  /**
   * Fase 8: si una clase pasa del 60 % del valor de las naves de combate de
   * una flota (de 12 puntos o más), esa clase rinde un 10 % menos: sin naves
   * de otros tamaños que la cubran y le marquen blancos, su tiro se coordina peor.
   */
  mono: { share: 0.6, minPoints: 12, damage: 0.9 },
  /** Fase 8: parte de los materiales manufacturados (placas, componentes, imanes) que queda en los escombros. */
  debrisGoods: 0.15,
  /**
   * Naves inutilizadas: siguen en el campo como pecios y se pueden rematar
   * (peso de blanco reducido: el enemigo prefiere lo que aún dispara).
   */
  disabledTargetWeight: 0.25,
  /** Escuadrones (órdenes dentro de la flota). */
  squadron: {
    /** Escoltando bajo la antiaérea de sus naves: el enemigo le acierta un 40 % menos… */
    escortHit: 0.6,
    /** …y lo elige como blanco la mitad de las veces. */
    escortWeight: 0.5,
    /** Parte del fuego de cazas enemigos contra lo escoltado que desvían (con tantos cazas como el enemigo). */
    screenMax: 0.5,
    /** La reserva entra cuando los cazas enemigos ya no la superan más de esto (2 a 1) o les queda la mitad… */
    reserveOdds: 2,
    reserveEnemyFighters: 0.5,
    /** …y a la antiaérea enemiga le queda como mucho esta parte (o cuando a tu línea le queda la mitad). */
    reserveEnemyFlak: 0.5,
    /** …o cuando a tu línea le queda esta parte de sus puntos. */
    reserveOwnLine: 0.5,
    /** Peso extra al blanco preferido del escuadrón. */
    target: 3,
    /** Al retirarse por bajas, probabilidad de caer al romper el contacto (más un cuarto del casco perdido). */
    breakOffLoss: 0.05,
    breakOffDamaged: 0.25,
  },
};

/** Idoneidad de un arma por tamaño contra cada tipo de blanco (control de tiro). */
const SUIT: Record<"S" | "M" | "L", Record<"caza" | "S" | "M" | "L" | "XL", number>> = {
  S: { caza: 3, S: 2, M: 1, L: 0.6, XL: 0.4 },
  M: { caza: 0.7, S: 1.6, M: 2.4, L: 1.6, XL: 1.1 },
  L: { caza: 0.2, S: 0.6, M: 1.6, L: 3, XL: 3 },
};

type Subsystem = "motores" | "armas" | "escudos";
const SUBSYSTEMS: Subsystem[] = ["motores", "armas", "escudos"];

/** Asedio a un planeta o una base: rondas de aproximación y rondas en total. */
export const SIEGE = { approach: 2, maxRounds: 15 };

interface Unit {
  id: number;
  side: SideKey;
  fleet: number;
  cls: ShipClass;
  ep: number;
  /** Munición especial que lleva (una por familia de armas) o la escasez forzada. */
  ammo: AmmoType[];
  hull: number;
  /** Casco máximo (con la tecnología de blindaje). */
  maxHull: number;
  shield: number;
  dead: boolean;
  disabled: boolean;
  lostInRetreat: boolean;
  /** Huyó del combate a tiempo (sobrevive, pero ya no pelea). */
  escaped: boolean;
  /** Capa de la defensa (0 si no hay capas). */
  layer: number;
  /** Llegó a entrar en combate (la reserva que espera atracada no). */
  engaged: boolean;
  /** Esta ronda espera atracada (reserva de una capa de más atrás): ni dispara, ni repara, ni proyecta escudo. */
  waiting: boolean;
  /** Ya disparó sus armas de un solo uso (minas). */
  spentOnce: boolean;
  /** Fila de la formación. */
  row: Row;
  /** Subsistemas dañados (naves L y XL). */
  sub: Partial<Record<Subsystem, true>>;
  /** Escudo extra proyectado esta ronda (no cuenta para el rebote). */
  projected: number;
  /** Blindaje (con la tecnología). */
  armor: number;
  /** Fase 8: intensidad (0–1) de lo que le hace la guerra electrónica enemiga esta ronda. */
  paint: number;
  jam: number;
  web: number;
  /** Pintada al caer (para el informe). */
  paintedOnDeath?: boolean;
  /** Es la nave insignia de su flota. */
  flag: boolean;
  /** Puntería extra esta ronda (insignia en pie). */
  accBonus: number;
  /** Fuego que atrae esta ronda (flanqueando, ×1,3). */
  exposure: number;
  /** Rendimiento por flota de una sola clase (0,9) o 1. */
  mono: number;
  /** Escuadrón al que pertenece (índice en `SideState.squads`) o −1. */
  sq: number;
  /** En la reserva de su escuadrón: fuera del combate hasta que entra. */
  held: boolean;
  /** Puntería que conserva el enemigo contra ella esta ronda (escolta bajo la antiaérea: 0,6). */
  cover: number;
}

/** Estado de un escuadrón en la batalla. */
interface SquadState {
  fleet: number;
  input: SquadronInput;
  units: Unit[];
  enteredRound?: number;
  brokeOffRound?: number;
  screened: number;
}

/** Escolta activa esta ronda: lo que protege, quién escolta y la probabilidad de interponerse. */
interface EscortCover {
  sq: SquadState;
  covers: Set<Unit>;
  escorts: Unit[];
  q: number;
}

interface FleetState {
  input: FleetInput;
  nc: number;
  multiplier: number; // recalculado cada ronda
  /** Munición básica que le queda por línea (undefined: sin límite, como los piratas). */
  supply?: Supplies;
  /** Cargas de munición especial que le quedan: bolsa común o por tipo (undefined: sin límite). */
  special?: number | Record<string, number>;
  /** Lo que ha gastado esta flota. */
  used: Supplies;
  specialUsed: number;
  specialByType: Record<string, number>;
  /** Helio-3 en los tanques (undefined: sin límite) y lo gastado. */
  fuel?: number;
  fuelUsed: number;
  fled: boolean;
  stranded: boolean;
  stats: FleetStats;
}

interface SideState {
  key: SideKey;
  input: SideInput;
  fleets: FleetState[];
  units: Unit[];
  morale: number;
  /** Moral al empezar (la reserva entra con ella). */
  initialMorale: number;
  retreated: boolean;
  startPoints: number;
  kineticShots: number;
  /** Cargas gastadas por línea de suministro y de munición especial. */
  supplyUsed: Supplies;
  specialUsed: number;
  /** Ráfagas que gastan munición, por familia. */
  ammoShots: Partial<Record<WeaponFamily, number>>;
  fire: Partial<Record<WeaponFamily, FireStats>>;
  /** Disparos, impactos y daño de la ronda en curso. */
  roundFire: { shots: number; hits: number; damage: number; shield: number; hull: number; byFamily: Partial<Record<WeaponFamily, number>> };
  /** Defensa de punto que le queda esta ronda (misiles que puede intentar derribar). */
  pd: number;
  intercepted: number;
  missilesFaced: number;
  /** Ráfagas que no se dispararon por no tener un blanco al que pudieran acertar. */
  heldFire: number;
  roundIntercepted: number;
  repaired: { hull: number; shield: number };
  roundRepaired: { hull: number; shield: number };
  subsystems: Record<string, { motores: number; armas: number; escudos: number }>;
  /** Fase 8: efectos de su guerra electrónica sobre el enemigo. */
  ewar: EwarStats;
  hasEwar: boolean;
  flagLostRound?: number;
  squads: SquadState[];
  /** Cazas de combate y antiaérea al empezar (para la reserva enemiga). */
  fightersStart: number;
  flakStart: number;
}

const emptyEwar = (): EwarStats => ({ painted: 0, paintedKilled: 0, jammed: 0, jamMisses: 0, webbed: 0, trapped: 0, heldRetreat: 0, coverage: { paint: 0, ecm: 0, web: 0 } });

/** Escuadrón (índice en la flota) de una clase: el primero que la incluye, o −1. */
function squadIndex(list: SquadronInput[] | undefined, classId: string): number {
  if (!list) return -1;
  return list.findIndex((s) => s.classes.includes(classId));
}

const isFighter = (u: Unit) => u.cls.tags.includes("caza") && !u.cls.immobile;

/** ¿Está este blanco entre lo que escolta un escuadrón? (nunca otros cazas ni defensas fijas). */
function escortCovers(target: EscortTarget, u: Unit): boolean {
  if (isFighter(u) || u.cls.immobile) return false;
  if (target === "flota") return true;
  return u.cls.combatant && hullClassOf(u.cls) === target;
}

/** ¿Es este blanco del grupo que prefiere un escuadrón? */
function inSquadTarget(t: SquadronTarget, u: Unit): boolean {
  switch (t) {
    case "cazas": return isFighter(u);
    case "escoltas": return inOrderGroup("cazar_escoltas", u, 0);
    case "capitales": { const c = suitCol(u.cls); return c === "L" || c === "XL"; }
    case "logistica": return inOrderGroup("atacar_logistica", u, 0);
    default: return false;
  }
}

/** Fase 8: cobertura e intensidad de una guerra electrónica de esta potencia contra un grupo de estos puntos. */
export function ewarReach(power: number, groupPoints: number): { coverage: number; intensity: number } {
  if (power <= 0 || groupPoints <= 0) return { coverage: 0, intensity: 0 };
  const d = power / groupPoints;
  const m = COMBAT.ewar.minIntensity;
  return { coverage: 1 - Math.exp(-d), intensity: m + (1 - m) * Math.min(1, d) };
}

/** Puntos de tamaño que cuenta una nave para la guerra electrónica (las de apoyo, como mínimo medio punto). */
const ewarSize = (c: ShipClass) => (c.tags.includes("caza") ? Math.max(0.1, c.sizePoints) : Math.max(0.5, c.sizePoints));

const COL_ORDER = ["caza", "S", "M", "L", "XL"] as const;

/** ¿Está este blanco en el grupo que prioriza una orden de fuego? */
function inOrderGroup(order: FireOrder, u: Unit, heaviest: number): boolean {
  switch (order) {
    case "concentrado": return COL_ORDER.indexOf(suitCol(u.cls)) >= heaviest;
    case "cazar_escoltas": {
      if (u.cls.ewar) return true;
      const col = suitCol(u.cls);
      return u.cls.combatant && !u.cls.immobile && (col === "S" || col === "M");
    }
    case "atacar_logistica": return !u.cls.combatant || !!u.cls.repair || !!u.cls.logistics || u.flag;
    default: return true;
  }
}

/** Clase de tamaño más pesada (índice en COL_ORDER) entre estos blancos. */
function heaviestCol(units: Unit[]): number {
  let h = 0;
  for (const u of units) h = Math.max(h, COL_ORDER.indexOf(suitCol(u.cls)));
  return h;
}

/** Escudo extra de una unidad con los bonos de su bando (general, por tipo y de defensas). */
export function shieldBonusFor(bonus: SideInput["bonus"] | undefined, cls: ShipClass): number {
  if (!bonus) return 0;
  return (bonus.shield ?? 0) + (bonus.shieldByType?.[cls.shieldType] ?? 0) + (cls.immobile ? bonus.defenseShield ?? 0 : 0);
}

const level = (s: { level: number; stars: number }) => s.level + s.stars / 6;
const active = (u: Unit) => !u.dead && !u.disabled && !u.lostInRetreat && !u.escaped;
/** En pie y en la batalla esta ronda (no en la reserva que espera). */
const fighting = (u: Unit) => active(u) && !u.waiting && !u.held;
const points = (units: Unit[]) => units.reduce((a, u) => a + (active(u) && u.cls.combatant ? u.cls.sizePoints : 0), 0);

export function commandLimit(nc: number): number {
  return COMBAT.commandBase + COMBAT.commandPerLevel * nc;
}

export function cohesion(fleetPoints: number, nc: number): number {
  const c = commandLimit(nc);
  if (fleetPoints <= c) return 1;
  return (c + COMBAT.overCommandEfficiency * (fleetPoints - c)) / fleetPoints;
}

export function hitChance(epShooter: number, epTarget: number, ammoAcc: number, terrainAcc: number): number {
  return clamp(
    COMBAT.baseAccuracy + COMBAT.accuracyPerLevel * (epShooter - epTarget) + ammoAcc + terrainAcc,
    COMBAT.minAccuracy,
    COMBAT.maxAccuracy,
  );
}

function buildSide(key: SideKey, input: SideInput, nextId: { v: number }): SideState {
  const units: Unit[] = [];
  input.fleets.forEach((f, fi) => {
    for (const g of f.groups) {
      const cls = SHIP_CLASSES[g.classId];
      if (!cls) throw new Error(`Clase de nave desconocida: ${g.classId}`);
      const ammo = (Array.isArray(g.ammo) ? g.ammo : [g.ammo ?? "estandar"]).map((id) => {
        const a = AMMO_TYPES[id];
        if (!a) throw new Error(`Munición desconocida: ${id}`);
        return a;
      }).filter((a) => a.id !== "estandar");
      const maxHull = cls.hull * (1 + (input.bonus?.hull ?? 0));
      const armor = armorOf(cls) * (1 + (input.bonus?.armor ?? 0));
      const sqi = squadIndex(f.squadrons, g.classId);
      for (let i = 0; i < g.count; i++) {
        units.push({
          id: nextId.v++, side: key, fleet: fi, cls, ep: level(g.pilots), ammo,
          hull: maxHull * (g.hullFraction ?? 1), maxHull, shield: cls.shield,
          dead: false, disabled: false, lostInRetreat: false, escaped: false, layer: f.layer ?? 0, engaged: false, waiting: false, spentOnce: false,
          row: f.rows?.[g.classId] ?? (cls.combatant || cls.immobile ? "linea" : "retaguardia"), sub: {}, projected: 0, armor,
          paint: 0, jam: 0, web: 0, flag: false, accBonus: 0, exposure: 1, mono: 1,
          sq: sqi, held: false, cover: 1,
        });
      }
    }
  });
  const fleets: FleetState[] = input.fleets.map((f) => ({
    input: f, nc: level(f.commander), multiplier: 1,
    supply: f.supply ? { ...emptySupplies(), ...f.supply } : undefined,
    special: typeof f.specialCharges === "object" ? { ...f.specialCharges } : f.specialCharges, used: emptySupplies(), specialUsed: 0, specialByType: {},
    fuel: f.fuel, fuelUsed: 0, fled: false, stranded: false, stats: { dealt: 0, taken: 0, screened: 0 },
  }));
  // Fase 8: nave insignia (la primera de su clase en la flota) y flotas de una sola clase.
  let flags = 0;
  input.fleets.forEach((f, fi) => {
    if (f.flagship) {
      const u = units.find((x) => x.fleet === fi && x.cls.id === f.flagship);
      if (u) {
        u.flag = true;
        flags++;
      }
    }
    const mine = units.filter((x) => x.fleet === fi && x.cls.combatant && !x.cls.immobile);
    if (points(mine) < COMBAT.mono.minPoints) return;
    const value: Record<string, number> = {};
    let total = 0;
    for (const x of mine) {
      const k = x.cls.variantOf ?? x.cls.id;
      const v = x.cls.cost.ferrita + x.cls.cost.silicio + x.cls.cost.helio3;
      value[k] = (value[k] ?? 0) + v;
      total += v;
    }
    for (const [k, v] of Object.entries(value)) {
      if (v / total <= COMBAT.mono.share) continue;
      for (const x of mine) if ((x.cls.variantOf ?? x.cls.id) === k) x.mono = COMBAT.mono.damage;
    }
  });
  // Escuadrones: uno por cada orden de cada flota (la reserva empieza fuera del combate).
  const squads: SquadState[] = [];
  const sqMap = new Map<string, number>();
  input.fleets.forEach((f, fi) => (f.squadrons ?? []).forEach((sq, k) => {
    sqMap.set(`${fi}:${k}`, squads.length);
    squads.push({ fleet: fi, input: sq, units: [], screened: 0 });
  }));
  for (const u of units) {
    if (u.sq < 0) continue;
    const i = sqMap.get(`${u.fleet}:${u.sq}`)!;
    u.sq = i;
    squads[i]!.units.push(u);
    if (squads[i]!.input.order === "reserva" && u.cls.combatant && !u.cls.immobile) u.held = true;
  }
  const maxNc = Math.max(0, ...fleets.map((f) => f.nc));
  const side: SideState = {
    key, input, fleets, units,
    morale: COMBAT.moraleBase + COMBAT.moralePerCommanderLevel * maxNc + (flags > 0 ? COMBAT.flagship.morale : 0),
    initialMorale: COMBAT.moraleBase + COMBAT.moralePerCommanderLevel * maxNc + (flags > 0 ? COMBAT.flagship.morale : 0),
    retreated: false, startPoints: 0, kineticShots: 0, supplyUsed: emptySupplies(), specialUsed: 0, ammoShots: {}, fire: {}, roundFire: { shots: 0, hits: 0, damage: 0, shield: 0, hull: 0, byFamily: {} },
    pd: 0, intercepted: 0, missilesFaced: 0, heldFire: 0, roundIntercepted: 0, repaired: { hull: 0, shield: 0 }, roundRepaired: { hull: 0, shield: 0 }, subsystems: {},
    ewar: emptyEwar(), hasEwar: units.some((u) => !!u.cls.ewar),
    squads, fightersStart: units.filter((u) => u.cls.combatant && isFighter(u)).length, flakStart: 0,
  };
  side.flakStart = flakOf(side);
  side.startPoints = points(units);
  return side;
}

/** Fase 2: cuántas naves XL pueden disparar en un frente (1 por cada `xlEvery` puntos; sin límite si no lo hay). */
export function xlCap(frontage: number, xlEvery?: number): number {
  return xlEvery && Number.isFinite(frontage) ? Math.max(1, Math.floor(frontage / xlEvery)) : Infinity;
}

/**
 * Elige las naves que caben en el frente (en orden de la flota). Con `xlEvery`
 * (asteroides), como mucho una nave XL por cada tantos puntos de frente: las
 * demás no encuentran hueco para disparar. Fase 8: los cazas se cuelan entre
 * las rocas y no ocupan sitio en el frente (`fighterFrontage`): en un campo de
 * asteroides son el contra natural de las capitales.
 */
function engaged(side: SideState, frontage: number, layer?: number, xlEvery?: number): Unit[] {
  const out: Unit[] = [];
  let used = 0;
  const xlMax = xlCap(frontage, xlEvery);
  let xl = 0;
  for (const u of side.units) {
    if (!active(u) || !u.cls.combatant || u.held) continue;
    if (layer !== undefined && u.layer !== layer) continue;
    const room = u.cls.tags.includes("caza") && !u.cls.immobile ? u.cls.sizePoints * COMBAT.fighterFrontage : u.cls.sizePoints;
    if (used + room > frontage + 1e-9) continue;
    if (xlMax < Infinity && !u.cls.immobile && hullClassOf(u.cls) === "XL") {
      if (xl >= xlMax) continue;
      xl++;
    }
    used += room;
    out.push(u);
  }
  return out;
}

/** Columna de la tabla de idoneidad para un blanco. */
function suitCol(c: ShipClass): "caza" | "S" | "M" | "L" | "XL" {
  if (c.tags.includes("caza")) return "caza";
  if (c.immobile) return c.tags.includes("capital") ? "XL" : c.tags.includes("grande") ? "L" : c.tags.includes("media") ? "M" : "S";
  return hullClassOf(c);
}

/** Orden de fuego de quien apunta (con el grupo más pesado a la vista, para el fuego concentrado). */
interface AimOrder { order: FireOrder; heaviest: number; prio?: SquadronTarget }

/** Peso de un blanco para un arma: idoneidad por tamaño, preferencias, fila expuesta, daño acumulado, orden de fuego y guerra electrónica. */
function targetWeight(w: Weapon, t: Unit, frontAlive: boolean, ord?: AimOrder): number {
  const fam = weaponFamily(w);
  let wt = SUIT[sizeOf(w)][suitCol(t.cls)];
  if (isAntiFighter(w) && t.cls.tags.includes("caza")) wt *= 2;
  if ((fam === "torpedo" || fam === "bomba") && t.cls.tags.includes("caza")) wt *= 0.25;
  if (w.prefers && t.cls.tags.some((x) => w.prefers!.includes(x))) wt *= COMBAT.preferredTargetWeight;
  if (t.row === "retaguardia") wt *= frontAlive ? ROWS.retaguardia.exposure : 1;
  else wt *= ROWS[t.row].exposure;
  const hurt = 1 - Math.max(0, t.hull) / t.maxHull;
  wt *= 1 + COMBAT.focusDamaged * hurt;
  wt *= t.exposure;
  const order = ord?.order ?? "equilibrado";
  if (t.paint > 0) wt *= 1 + COMBAT.ewar.paint.weight * t.paint * (order === "concentrado" ? 2 : 1);
  if (order !== "equilibrado" && inOrderGroup(order, t, ord!.heaviest)) wt *= COMBAT.fireOrder.group;
  if (order === "concentrado") wt *= 1 + COMBAT.fireOrder.focusDamagedExtra * hurt;
  if (ord?.prio && ord.prio !== "auto" && inSquadTarget(ord.prio, t)) wt *= COMBAT.squadron.target;
  // Un pecio inutilizado se remata, pero después de lo que aún dispara.
  if (t.disabled) wt *= COMBAT.disabledTargetWeight;
  return wt;
}

interface Aim { units: Unit[]; cum: number[]; total: number }

function aimFor(cache: Map<Weapon, Aim>, candidates: Unit[], w: Weapon, frontAlive: boolean, ord?: AimOrder): Aim {
  let a = cache.get(w);
  if (a) return a;
  const cum: number[] = [];
  let total = 0;
  for (const c of candidates) {
    total += targetWeight(w, c, frontAlive, ord);
    cum.push(total);
  }
  a = { units: candidates, cum, total };
  cache.set(w, a);
  return a;
}

function pickTarget(rng: Rng, a: Aim): Unit | undefined {
  if (a.units.length === 0) return undefined;
  const r = rng.next() * a.total;
  let lo = 0;
  let hi = a.cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (a.cum[mid]! < r) lo = mid + 1;
    else hi = mid;
  }
  return a.units[lo];
}

/** Multiplicador de un arma contra un objetivo según sus etiquetas (vale la mayor que coincida). */
export function vsMultiplier(w: Weapon, target: ShipClass): number {
  if (!w.vsTags) return 1;
  let best: number | null = null;
  for (const t of target.tags) {
    const m = w.vsTags[t];
    if (m != null && (best === null || m > best)) best = m;
  }
  return best ?? 1;
}

/** Esquiva del blanco: la mayor de sus etiquetas (las defensas fijas no esquivan). */
export function evasionOf(cls: ShipClass): number {
  if (cls.immobile) return 0;
  let e = 0;
  for (const t of cls.tags) e = Math.max(e, EVASION[t] ?? 0);
  return e;
}

const FAMILY_CACHE = new WeakMap<Weapon, WeaponFamily>();
export function weaponFamily(w: Weapon): WeaponFamily {
  let f = FAMILY_CACHE.get(w);
  if (!f) FAMILY_CACHE.set(w, (f = familyOf(w)));
  return f;
}

/** Probabilidad de acertar un disparo de un arma a un blanco (puntería × lo que no esquiva). */
export function shotHitChance(w: Weapon, target: ShipClass, base: number, ammoAcc = 0): number {
  if (target.immobile) return fixedHitChance(base - COMBAT.baseAccuracy + ammoAcc);
  const p = clamp(base + ammoAcc, COMBAT.minAccuracy, COMBAT.maxAccuracy);
  const fam = weaponFamily(w);
  return p * (1 - evasionOf(target) * (1 - trackingOf(w))) * vsFighterFactor(w, fam, { ...AMMO_TYPES.estandar!, accuracy: ammoAcc }, target);
}

/**
 * Munición de una ráfaga: la especial si es de su familia y quedan cargas;
 * si no, la básica de su línea. Sin munición, el arma dispara a medio gas
 * (escasa) o casi nada (agotada). Gasta las cargas de la ráfaga.
 */
/**
 * Daño útil esperado de una ráfaga con esta munición contra este blanco:
 * probabilidad de acierto × daño × lo que deja pasar su escudo (si aún lo
 * tiene) o su blindaje. Sirve para elegir la salva que más conviene.
 */
function ammoValue(shooter: Unit, w: Weapon, fam: WeaponFamily, ammo: AmmoType, target: Unit, terrain: Terrain, bonus?: SideInput["bonus"]): number {
  const type = ammo.damageType ?? w.type;
  let dmg = ammo.damage * (1 + (bonus?.damage?.[type] ?? 0));
  const explosionSize = w.explosionSize ?? (type === "explosivo" ? 4 : undefined);
  if (type === "explosivo" && explosionSize) dmg *= Math.min(1, target.cls.signature / explosionSize);
  const pen = ammo.penetration;
  const through = target.shield > 0
    ? (1 - SHIELD_TYPES[target.cls.shieldType][type] * (1 - pen)) * (SHIELD_MULT[type] ?? 1) * (ammo.vsShield ?? 1)
    : (1 - ARMOR_RESISTS[type] * (1 - pen)) * (HULL_MULT[type] ?? 1) * (ammo.vsHull ?? 1) * armorThrough(w, ammo, target.armor);
  return hitP(shooter, w, fam, ammo, target, terrain) * dmg * through;
}

/** ¿Quedan cargas de este tipo especial para una ráfaga de este tamaño? */
function specialLeft(pool: number | Record<string, number> | undefined, id: string, charges: number): boolean {
  if (pool === undefined) return true;
  if (typeof pool === "number") return pool >= charges;
  return (pool[id] ?? 0) >= charges;
}

/**
 * La salva que más conviene contra este blanco, entre la munición especial
 * que le queda a bordo para la familia del arma y la básica de su línea (si
 * le queda). Con munición mezclada (p. ej. perforante y explosiva) cada
 * cañón elige la suya en cada ráfaga. A igual valor, la básica: la especial
 * se guarda para cuando rinde más. `null`: no queda ni especial ni básica.
 */
function bestAmmo(s: SideState, u: Unit, w: Weapon, fam: WeaponFamily, target: Unit | undefined, terrain: Terrain | undefined): AmmoType | null {
  const std = AMMO_TYPES.estandar!;
  const charges = SIZES[sizeOf(w)].charges;
  const f = s.fleets[u.fleet]!;
  const line = supplyOf(fam)!;
  const basicOk = !f.supply || f.supply[line] >= charges;
  const options: AmmoType[] = u.ammo.filter((a) => ammoFamilies(a).includes(fam) && specialLeft(f.special, a.id, charges));
  if (options.length === 0) return basicOk ? std : null;
  if (!target || !terrain) return options[0]!;
  let best: AmmoType | null = basicOk ? std : null;
  let bestV = best ? ammoValue(u, w, fam, std, target, terrain, s.input.bonus) * 1.0001 : -1;
  for (const a of options) {
    const v = ammoValue(u, w, fam, a, target, terrain, s.input.bonus);
    if (v > bestV) {
      best = a;
      bestV = v;
    }
  }
  return best;
}

/** La munición con la que dispararía una ráfaga, sin gastarla (para decidir si merece la pena). */
function peekAmmo(s: SideState, u: Unit, w: Weapon, fam: WeaponFamily, target?: Unit, terrain?: Terrain): AmmoType {
  if (!usesAmmoFamily(fam)) return AMMO_TYPES.estandar!;
  const forced = u.ammo.find((a) => a.id === "escasa" || a.id === "agotada");
  if (forced) return forced;
  return bestAmmo(s, u, w, fam, target, terrain) ?? AMMO_TYPES.estandar!;
}

/**
 * Lo mal que lo tienen las armas pesadas contra un caza: un torpedo lanzado
 * de lejos casi nunca le da, y una torreta L no gira tan rápido. La munición
 * guiada (puntería extra) recupera la mitad de lo perdido.
 */
export function vsFighterFactor(w: Weapon, fam: WeaponFamily, ammo: AmmoType, target: ShipClass): number {
  if (!target.tags.includes("caza")) return 1;
  const size = sizeOf(w);
  let k = fam === "torpedo" || fam === "bomba" ? COMBAT.vsFighter.torpedo : size === "L" ? COMBAT.vsFighter.L : size === "M" ? COMBAT.vsFighter.M : 1;
  if (k < 1 && ammo.accuracy >= COMBAT.guidedAccuracy) k += (1 - k) * 0.5;
  return k;
}

/**
 * Puntería contra una defensa fija: casi segura (no esquiva ni maniobra). La
 * experiencia, la munición y el terreno solo la mueven un poco.
 */
export function fixedHitChance(mod: number): number {
  return clamp(COMBAT.fixedHit.base + mod * 0.3, COMBAT.fixedHit.min, COMBAT.fixedHit.max);
}

/** Parte del daño al casco que deja pasar el blindaje de este blanco a esta arma con esta munición. */
export function armorThrough(w: Weapon, ammo: AmmoType, armor: number): number {
  return armorFactor(penOf(w) * (ammo.armorPen ?? 1), armor);
}

/** Probabilidad de que un proyectil de esta ráfaga acierte a este blanco. */
/**
 * Puntería que da o quita el terreno a esta arma (Fase 2): en asteroides las
 * armas L y los torpedos pierden puntería; en nebulosa misiles y torpedos
 * recuperan parte de la penalización (se guían solos).
 */
export function terrainAccuracy(terrain: Terrain, w: Weapon, fam: WeaponFamily): number {
  let a = terrain.accuracyMod;
  if (a < 0 && terrain.guidedRecover && (fam === "misil" || fam === "torpedo")) a *= 1 - terrain.guidedRecover;
  return a;
}

/** Multiplicador de acierto del terreno para esta arma: en asteroides, armas L y torpedos aciertan un 15 % menos. */
export function terrainHitFactor(terrain: Terrain, w: Weapon, fam: WeaponFamily): number {
  return terrain.heavyAccuracyMod && (sizeOf(w) === "L" || fam === "torpedo") ? 1 + terrain.heavyAccuracyMod : 1;
}

function hitP(shooter: Unit, w: Weapon, fam: WeaponFamily, ammo: AmmoType, target: Unit, terrain: Terrain): number {
  const tAcc = terrainAccuracy(terrain, w, fam);
  const tMul = terrainHitFactor(terrain, w, fam);
  const jam = 1 - COMBAT.ewar.ecm.accuracyCut * shooter.jam;
  const interdict = shooter.cls.ewar?.interdict && target.cls.ewar ? COMBAT.ewar.interdictHit : 1;
  if (target.cls.immobile) {
    return jam * tMul * fixedHitChance(COMBAT.accuracyPerLevel * (shooter.ep - target.ep) + ammo.accuracy + (shooter.cls.accuracy ?? 0) + shooter.accBonus + tAcc);
  }
  const paint = target.paint;
  const base = tMul * hitChance(shooter.ep, target.ep, ammo.accuracy + (shooter.cls.accuracy ?? 0) + shooter.accBonus + COMBAT.ewar.paint.accuracy * paint, tAcc);
  const p = jam * base * (1 - evasionOf(target.cls) * (1 - trackingOf(w)) * (1 - COMBAT.ewar.paint.evasionCut * paint)) * vsFighterFactor(w, fam, ammo, target.cls) * interdict * target.cover;
  return Math.min(COMBAT.maxAccuracy, p);
}

/** ¿Es un arma cara que no se dispara en vano? (las M y L, torpedos y bombas; las S antiaéreas disparan siempre). */
const disciplined = (w: Weapon, fam: WeaponFamily) => fam === "torpedo" || fam === "bomba" || sizeOf(w) !== "S";

function ammoForBurst(s: SideState, u: Unit, w: Weapon, fam: WeaponFamily, target?: Unit, terrain?: Terrain): AmmoType {
  const std = AMMO_TYPES.estandar!;
  if (!usesAmmoFamily(fam)) return std;
  const charges = SIZES[sizeOf(w)].charges;
  const f = s.fleets[u.fleet]!;
  const forced = u.ammo.find((a) => a.id === "escasa" || a.id === "agotada");
  if (forced) return forced;
  const pick = bestAmmo(s, u, w, fam, target, terrain);
  if (pick && pick.id !== "estandar") {
    const pool = f.special;
    if (typeof pool === "number") f.special = pool - charges;
    else if (pool) pool[pick.id] = (pool[pick.id] ?? 0) - charges;
    s.specialUsed += charges;
    f.specialUsed += charges;
    f.specialByType[pick.id] = (f.specialByType[pick.id] ?? 0) + charges;
    return pick;
  }
  const line = supplyOf(fam)!;
  // Cerca de una estrella las celdas de energía se gastan más (Fase 2).
  const cost = line === "celda" && terrain?.cellCost ? charges * terrain.cellCost : charges;
  if (!f.supply) {
    s.supplyUsed[line] += cost;
    f.used[line] += cost;
    return std;
  }
  const left = f.supply[line];
  if (left >= cost - 1e-9) {
    f.supply[line] = Math.max(0, left - cost);
    s.supplyUsed[line] += cost;
    f.used[line] += cost;
    return std;
  }
  if (left > 0) {
    s.supplyUsed[line] += left;
    f.used[line] += left;
    f.supply[line] = 0;
    return AMMO_TYPES.escasa!;
  }
  return AMMO_TYPES.agotada!;
}

/**
 * Un proyectil de una ráfaga (frac = su parte del daño del disparo). Devuelve
 * si acertó y el daño que hizo a escudo y casco.
 */
function applyShot(
  rng: Rng, shooter: Unit, w: Weapon, fam: WeaponFamily, ammo: AmmoType, frac: number, target: Unit, mult: number, terrain: Terrain,
  targetIsDefender: boolean, bonus?: SideInput["bonus"], targetBonus?: SideInput["bonus"],
): { hit: boolean; shield: number; hull: number } {
  const miss = { hit: false, shield: 0, hull: 0 };
  const targetShieldBonus = shieldBonusFor(targetBonus, target.cls);
  if (!rng.chance(hitP(shooter, w, fam, ammo, target, terrain))) return miss;
  const type = ammo.damageType ?? w.type;
  const cover = (targetIsDefender ? terrain.defenderCover : 0) + terrain.sharedCover;
  let dmg = w.damage * ammo.damage * mult * (1 - cover) * (1 + (bonus?.damage?.[type] ?? 0)) * vsMultiplier(w, target.cls);
  if (bonus?.vsDefense && target.cls.immobile) dmg *= 1 + bonus.vsDefense;
  const maxShield = target.cls.shield * (1 + (targetShieldBonus ?? 0));
  const explosionSize = w.explosionSize ?? (type === "explosivo" ? 4 : undefined);
  if (type === "explosivo" && explosionSize) dmg *= Math.min(1, target.cls.signature / explosionSize);
  const pen = ammo.penetration;
  const out = { hit: true, shield: 0, hull: 0 };
  if (target.shield > 0) {
    const sm = (1 - SHIELD_TYPES[target.cls.shieldType][type] * (1 - pen)) * (SHIELD_MULT[type] ?? 1) * (ammo.vsShield ?? 1);
    // Rebota si el disparo entero (no cada proyectil) no llega al 1 % del escudo.
    if (dmg * sm < COMBAT.bounceFraction * maxShield) return out;
    const eff = dmg * sm * frac;
    if (eff <= target.shield) {
      target.shield -= eff;
      out.shield = eff;
      return out;
    }
    out.shield = target.shield;
    dmg = (eff - target.shield) / sm;
    target.shield = 0;
  } else dmg *= frac;
  const hm = (1 - ARMOR_RESISTS[type] * (1 - pen)) * (HULL_MULT[type] ?? 1) * (ammo.vsHull ?? 1) * armorThrough(w, ammo, target.armor);
  const h = Math.min(Math.max(0, target.hull), dmg * hm);
  target.hull -= dmg * hm;
  out.hull = h;
  return out;
}

/** ¿Quedan naves de combate fuera de la retaguardia? */
function hasFront(s: SideState): boolean {
  return s.units.some((u) => fighting(u) && u.cls.combatant && u.row !== "retaguardia");
}

/** Misiles que la defensa de punto del bando puede intentar derribar esta ronda. */
function pointDefense(s: SideState): number {
  let pd = 0;
  for (const u of s.units) {
    if (!fighting(u) || u.sub.armas) continue;
    for (const w of u.cls.weapons) {
      if (isPointDefense(w)) pd += w.shots * burstOf(w) * COMBAT.pdPerProjectile;
    }
  }
  return pd;
}

/** Un impacto en el casco de una nave L o XL puede dañar un subsistema: motores, armas o generador de escudos. */
function hitSubsystem(rng: Rng, side: SideState, u: Unit, hullDamage: number) {
  if (u.cls.immobile) return;
  const hc = hullClassOf(u.cls);
  if (hc !== "L" && hc !== "XL") return;
  if (!rng.chance(Math.min(0.9, (hullDamage / u.maxHull) * COMBAT.subsystemChance))) return;
  const free = SUBSYSTEMS.filter((x) => !u.sub[x]);
  if (free.length === 0) return;
  const which = free[rng.int(free.length)]!;
  u.sub[which] = true;
  const rec = (side.subsystems[u.cls.id] ??= { motores: 0, armas: 0, escudos: 0 });
  rec[which]++;
}

/** Proyectores de escudo: reparten escudo extra entre las naves de delante (las más grandes primero). */
function projectShields(s: SideState) {
  let pool = 0;
  for (const u of s.units) if (fighting(u) && u.cls.repair?.shield) pool += u.cls.repair.shield;
  if (pool <= 0) return;
  const order = s.units
    .filter((u) => fighting(u) && u.cls.combatant && !u.cls.immobile && u.cls.shield > 0)
    .sort((a, b) => (a.row === b.row ? b.cls.shield - a.cls.shield : a.row === "vanguardia" ? -1 : b.row === "vanguardia" ? 1 : a.row === "linea" ? -1 : 1));
  for (const u of order) {
    if (pool <= 0) break;
    const add = Math.min(pool, u.cls.shield * COMBAT.shieldProjectionMax);
    u.shield += add;
    u.projected = add;
    pool -= add;
    s.repaired.shield += add;
    s.roundRepaired.shield += add;
  }
}

/** Naves taller: reparan casco de las naves dañadas que siguen en combate (las más dañadas primero). */
function repairHulls(s: SideState) {
  let pool = 0;
  for (const u of s.units) if (fighting(u) && u.cls.repair?.hull) pool += u.cls.repair.hull;
  if (pool <= 0) return;
  const hurt = s.units.filter((u) => fighting(u) && !u.cls.immobile && u.hull < u.maxHull).sort((a, b) => a.hull / a.maxHull - b.hull / b.maxHull);
  for (const u of hurt) {
    if (pool <= 0) break;
    const add = Math.min(pool, u.maxHull - u.hull);
    u.hull += add;
    pool -= add;
    s.repaired.hull += add;
    s.roundRepaired.hull += add;
  }
}

/** Helio-3 que cuesta huir con las naves móviles que le quedan a una flota. */
function fleeNeed(s: SideState, fi: number): number {
  let f = 0;
  for (const u of s.units) if (u.fleet === fi && active(u) && !u.cls.immobile) f += (u.cls.fuel ?? 0) * COMBAT.fleeKm;
  return Math.ceil(f * (s.fleets[fi]!.input.fleeCost ?? 1));
}

/** ¿Puede huir esta flota? (sin límite de combustible, siempre). Si puede, paga el salto. */
function tryFlee(s: SideState, fi: number): boolean {
  const f = s.fleets[fi]!;
  if (f.fuel === undefined) return true;
  const need = fleeNeed(s, fi);
  if (f.fuel + 1e-9 < need) {
    f.stranded = true;
    return false;
  }
  f.fuel -= need;
  f.fuelUsed += need;
  return true;
}

/** ¿Le llega el helio-3 para huir? (sin pagarlo). */
function tryFleeCheck(s: SideState, fi: number): boolean {
  const f = s.fleets[fi]!;
  return f.fuel === undefined || f.fuel + 1e-9 >= fleeNeed(s, fi);
}

/** Un bando que se retira paga el salto de cada flota que tiene naves móviles. */
function payFlee(s: SideState) {
  s.fleets.forEach((f, fi) => {
    if (s.units.some((u) => u.fleet === fi && active(u) && !u.cls.immobile) && tryFlee(s, fi)) f.fled = true;
  });
}

/** Capa más baja del bando que sigue en pie (Infinity si ya no queda nada). */
function frontLayerOf(s: SideState): number {
  let l = Infinity;
  for (const u of s.units) if (active(u) && u.cls.combatant && u.layer < l) l = u.layer;
  return l;
}

export function resolveBattle(input: BattleInput): BattleResult {
  const rng = createRng(input.seed);
  const terrain = TERRAINS[input.terrainId];
  if (!terrain) throw new Error(`Terreno desconocido: ${input.terrainId}`);
  const ids = { v: 1 };
  const att = buildSide("atacante", input.attacker, ids);
  const def = buildSide("defensor", input.defender, ids);
  const sides = [att, def] as const;
  const enemyOf = (s: SideState) => (s === att ? def : att);
  const maxRounds = input.maxRounds ?? COMBAT.maxRounds;
  const rounds: BattleResult["rounds"] = [];
  let winner: BattleResult["winner"] = "empate";
  let reason = `Ambos siguen en pie tras ${maxRounds} rondas`;
  let fought = 0;

  const snapshot = (round: number) => {
    // Solo lo que está en la batalla (la reserva que espera atracada no cuenta).
    const snap = (s: SideState) => ({
      points: round2(points(s.units.filter((u) => !u.waiting))),
      ships: s.units.filter((u) => fighting(u) && u.cls.combatant).length,
      morale: round2(s.morale),
    });
    rounds.push({ round, atacante: snap(att), defensor: snap(def) });
  };
  const fireRow = (s: SideState) => {
    const f = s.roundFire;
    s.roundFire = { shots: 0, hits: 0, damage: 0, shield: 0, hull: 0, byFamily: {} };
    const byFamily: Partial<Record<WeaponFamily, number>> = {};
    for (const [k, v] of Object.entries(f.byFamily) as [WeaponFamily, number][]) if (v > 0) byFamily[k] = round2(v);
    return { shots: f.shots, hits: f.hits, damage: round2(f.damage), shield: round2(f.shield), hull: round2(f.hull), byFamily };
  };
  const layered = att.units.some((u) => u.layer > 0) || def.units.some((u) => u.layer > 0) || !!input.siege;
  if (layered) {
    const l0 = frontLayerOf(def);
    for (const u of def.units) u.waiting = !u.cls.immobile && u.layer > l0;
  }
  snapshot(0);
  const lineStart = { atacante: points(att.units.filter((u) => !u.held)), defensor: points(def.units.filter((u) => !u.held)) };
  const approach = Math.max(0, input.approach ?? 0);
  /** En asedio, cuando la flota defensora huye, la moral del defensor deja de contar (las defensas no huyen). */
  let defenderMoraleOff = false;
  const fuelOf = (s: SideState) => s.fleets.some((f) => f.fuel !== undefined);

  let limit = maxRounds;
  let regrouped = false;
  let refillShields = false;
  /** Rondas seguidas en que el atacante no ha hecho daño (sin munición o sin perforar). */
  let quiet = 0;
  for (let round = 1; round <= limit; round++) {
    fought = round;
    const step: WeaponRange[] | null = round <= approach ? APPROACH_STEPS[Math.min(round - 1, APPROACH_STEPS.length - 1)]! : null;
    const frontLayer = layered ? frontLayerOf(def) : 0;
    /**
     * Unidades que están en la batalla esta ronda. Con capas, la reserva del
     * defensor (naves móviles de capas de más atrás) espera atracada: no
     * cuenta para la iniciativa ni para la moral hasta que le toca.
     */
    const inFight = (s: SideState, u: Unit) => !layered || s !== def || u.layer <= frontLayer || u.cls.immobile;
    const fightPoints = (s: SideState) => points(s.units.filter((u) => inFight(s, u)));
    const fightStart = (s: SideState) => s.units.reduce((x, u) => x + (u.cls.combatant && inFight(s, u) ? u.cls.sizePoints : 0), 0);
    // Escuadrones en reserva: entran cuando toca (ver COMBAT.squadron).
    for (const s of sides) releaseReserves(s, enemyOf(s), round, lineStart[s.key]);
    for (const s of sides)
      for (const u of s.units) {
        u.waiting = !inFight(s, u);
        if (active(u) && !u.waiting && !u.held) u.engaged = true;
      }
    // 1. Escudos: llenos en la primera ronda (y al reagruparse); después recargan
    // una parte (a la mitad de tope con el generador dañado), más lo que proyecten
    // las naves de reparación.
    for (const s of sides) {
      for (const u of s.units) {
        if (!active(u)) continue;
        const maxS = u.cls.shield * terrain.shieldMod * (1 + shieldBonusFor(s.input.bonus, u.cls)) * (u.sub.escudos ? 0.5 : 1);
        if (round === 1 || refillShields) u.shield = maxS;
        else {
          const own = Math.max(0, u.shield - u.projected);
          u.shield = Math.min(maxS, own + maxS * (u.cls.immobile ? COMBAT.shieldRegen.fixed : COMBAT.shieldRegen.ship));
        }
        u.projected = 0;
      }
      projectShields(s);
    }
    refillShields = false;
    // Filas: ¿le quedan naves delante de la retaguardia? Defensa de punto de la ronda.
    const frontAlive = { atacante: hasFront(att), defensor: hasFront(def) };
    for (const s of sides) s.pd = pointDefense(s);

    // 2. Multiplicadores por flota.
    for (const s of sides) {
      const enemyDoctrine = enemyOf(s).fleets[0]?.input.doctrine ?? "asalto";
      s.fleets.forEach((f, fi) => {
        const fleetPts = points(s.units.filter((u) => u.fleet === fi));
        let m = (1 + COMBAT.commanderBonusPerLevel * f.nc) * cohesion(fleetPts, f.nc) * (f.input.efficiency ?? 1);
        m *= DOCTRINE_MATRIX[f.input.doctrine][enemyDoctrine];
        if (round === 1 && f.input.doctrine === "emboscada" && terrain.allowsAmbush && s.input.ambushReady !== false) m *= COMBAT.ambushFirstStrike;
        if (f.fuel !== undefined && f.fuel <= 0) m *= COMBAT.noFuelEfficiency; // sin helio-3 no se maniobra
        f.multiplier = m;
      });
    }

    // 3. Quién combate (frente) y a quién se puede disparar. Con capas, el
    // atacante solo alcanza la capa más baja del defensor que sigue en pie.
    // Contra defensas fijas no hay maniobra que estorbe: entra toda la flota atacante.
    const fixedFront = layered && def.units.some((u) => active(u) && u.cls.combatant && u.layer === frontLayer)
      && def.units.every((u) => !active(u) || !u.cls.combatant || u.layer !== frontLayer || u.cls.immobile);
    const front = {
      atacante: engaged(att, fixedFront ? Infinity : terrain.frontage, undefined, terrain.xlPerFrontage),
      defensor: layered ? engaged(def, terrain.frontage, frontLayer, terrain.xlPerFrontage) : engaged(def, terrain.frontage, undefined, terrain.xlPerFrontage),
    };
    const targetsFor = (s: SideState): Unit[] => {
      const e = enemyOf(s);
      const line = front[e.key];
      const support = e.units.filter((u) => active(u) && !u.cls.combatant && (!layered || e !== def || u.layer <= frontLayer));
      const lineBroken = fightPoints(e) < fightStart(e) / 2;
      // Pecios: las naves inutilizadas siguen ahí y se pueden rematar.
      const wrecks = e.units.filter((u) => u.disabled && !u.dead && !u.lostInRetreat && !u.escaped && !u.cls.immobile && u.cls.combatant && (!layered || e !== def || u.layer <= frontLayer));
      const base = lineBroken ? [...line, ...support] : line;
      return wrecks.length > 0 ? [...base, ...wrecks] : base;
    };
    /**
     * Defensas fijas del defensor en capas de más atrás (órbita y superficie):
     * las bombas les caen directamente y la artillería que no tiene a quién
     * acertar en la flota defensora las cañonea.
     */
    const deepFor = (s: SideState): Unit[] =>
      layered && s === att ? def.units.filter((u) => active(u) && u.cls.combatant && u.cls.immobile && u.layer > frontLayer) : [];
    // Quién dispara: el frente; con capas, además todas las defensas fijas del
    // defensor (disparan desde la órbita o la superficie si tienen alcance).
    const shootersOf = (s: SideState): Unit[] => {
      if (!layered || s !== def) return front[s.key];
      const extra = def.units.filter((u) => active(u) && u.cls.combatant && u.cls.immobile && u.layer !== frontLayer);
      return [...front.defensor, ...extra];
    };

    // 3b. Fase 8: insignia, flanqueo, escoltas y guerra electrónica de la ronda.
    const flanking: Record<SideKey, boolean[]> = { atacante: [], defensor: [] };
    for (const s of sides) {
      const e = enemyOf(s);
      const enemySpeed = avgSpeed(e.units.filter((u) => fighting(u) && u.cls.combatant && !u.cls.immobile));
      s.fleets.forEach((f, fi) => {
        const mine = s.units.filter((u) => u.fleet === fi && active(u));
        const flagUp = mine.some((u) => u.flag);
        const flank = f.input.stance === "flanquear" && round >= COMBAT.flank.fromRound && mine.length > 0
          && avgSpeed(mine.filter((u) => !u.cls.immobile && !u.waiting)) >= enemySpeed;
        flanking[s.key][fi] = flank;
        if (flank && f.stats.flankedFrom === undefined) f.stats.flankedFrom = round;
        for (const u of mine) {
          u.accBonus = flagUp ? COMBAT.flagship.accuracy : 0;
          u.exposure = flank ? COMBAT.flank.exposure : 1;
        }
      });
    }
    for (const s of sides) applyEwar(rng, s, enemyOf(s), targetsFor(s).filter(active));
    // Escuadrones de escolta: bajo la antiaérea de lo que escoltan (si sigue en pie).
    const escortCovers_: Record<SideKey, EscortCover[]> = { atacante: [], defensor: [] };
    for (const s of sides) {
      for (const u of s.units) u.cover = 1;
      const enemyFighters = enemyOf(s).units.filter((u) => fighting(u) && u.cls.combatant && isFighter(u)).length;
      for (const sq of s.squads) {
        if (sq.input.order !== "escoltar") continue;
        const escorts = sq.units.filter(fighting);
        if (escorts.length === 0) continue;
        const target = sq.input.escort ?? "flota";
        const covers = new Set(s.units.filter((u) => u.fleet === sq.fleet && u.sq !== s.squads.indexOf(sq) && fighting(u) && escortCovers(target, u)));
        if (covers.size === 0) continue;
        for (const u of escorts) {
          u.cover = COMBAT.squadron.escortHit;
          u.exposure *= COMBAT.squadron.escortWeight;
        }
        const q = COMBAT.squadron.screenMax * Math.min(1, escorts.length / Math.max(1, enemyFighters));
        escortCovers_[s.key].push({ sq, covers, escorts, q });
      }
    }
    /** Escoltas: por flota protegida, la probabilidad de desviar un disparo y las flotas que la protegen. */
    const guards: Record<SideKey, Map<number, { q: number; fleets: number[] }>> = { atacante: new Map(), defensor: new Map() };
    for (const s of sides) {
      s.fleets.forEach((f, fi) => {
        const pi = f.input.protects;
        if (f.input.stance !== "proteger" || pi === undefined || pi === fi || !s.fleets[pi]) return;
        const g = guards[s.key].get(pi) ?? { q: 0, fleets: [] };
        g.fleets.push(fi);
        guards[s.key].set(pi, g);
      });
      for (const [pi, g] of guards[s.key]) {
        const own = points(s.units.filter((u) => u.fleet === pi && fighting(u)));
        const esc = points(s.units.filter((u) => g.fleets.includes(u.fleet) && fighting(u)));
        g.q = own > 0 && esc > 0 ? Math.min(COMBAT.protect.max, COMBAT.protect.perRatio * esc / own) : 0;
      }
    }

    const startPts = { atacante: fightPoints(att), defensor: fightPoints(def) };

    // 4. Disparos. Simultáneos (las bajas se retiran al final de la ronda), salvo
    // con superioridad clara: el bando muy superior dispara antes y lo que destruye ya no dispara.
    const ratio = COMBAT.initiativeRatio;
    const first: SideState | null =
      startPts.defensor > 0 && startPts.atacante >= ratio * startPts.defensor ? att
        : startPts.atacante > 0 && startPts.defensor >= ratio * startPts.atacante ? def
          : null;
    const initiative = first !== null;
    const order: SideState[] = first ? [first, enemyOf(first)] : [...sides];
    for (const s of order) {
      const alive = (u: Unit) => !initiative || s === order[0] || u.hull > 0;
      const candidates = targetsFor(s).filter(alive);
      const deep = deepFor(s).filter(alive);
      const targetIsDefender = s === att;
      const enemy = enemyOf(s);
      // Fase 8: cada flota apunta con su orden de fuego (y las que flanquean alcanzan la retaguardia).
      const aims = new Map<number, Map<Weapon, Aim>>();
      const worthAims = new Map<number, Map<Weapon, { key: string; aim: Aim }>>();
      const heaviest = heaviestCol(candidates);
      const ordCache = new Map<number, AimOrder>();
      const ordOf = (u: Unit): AimOrder => {
        const key = u.fleet * 1000 + u.sq + 1;
        let o = ordCache.get(key);
        if (!o) {
          const prio = u.sq >= 0 ? s.squads[u.sq]!.input.target : undefined;
          ordCache.set(key, (o = { order: s.fleets[u.fleet]!.input.fireOrder ?? "equilibrado", heaviest, ...(prio && prio !== "auto" ? { prio } : {}) }));
        }
        return o;
      };
      const aimKey = (u: Unit) => u.fleet * 1000 + u.sq + 1;
      const enemyEscorts = escortCovers_[enemy.key];
      const flankCands = (() => {
        if (!flanking[s.key].some(Boolean)) return candidates;
        const extra = enemy.units.filter((u) => active(u) && !u.cls.combatant && alive(u) && (!layered || enemy !== def || u.layer <= frontLayer) && !candidates.includes(u));
        return [...candidates, ...extra];
      })();
      const escorts = guards[enemy.key];
      const escortAims = new Map<string, { pool: Unit[]; aims: Map<Weapon, Aim> }>();
      // Armas que solo tiran a ciertos blancos (bombas: defensas, en cualquier capa).
      const onlyCache = new Map<string, Unit[]>();
      const candidatesFor = (w: Weapon, flank = false): Unit[] => {
        if (!w.onlyTags) return flank ? flankCands : candidates;
        const key = w.onlyTags.join(",");
        let list = onlyCache.get(key);
        if (!list) {
          list = [...candidates, ...deep].filter((u) => u.cls.tags.some((t) => w.onlyTags!.includes(t)));
          onlyCache.set(key, list);
        }
        return list;
      };
      for (const shooter of shootersOf(s)) {
        if (initiative && s !== order[0] && shooter.hull <= 0) continue; // cayó antes de poder disparar
        const mult = s.fleets[shooter.fleet]!.multiplier * ROWS[shooter.row].damage * (shooter.sub.armas ? 0.5 : 1) * shooter.mono;
        const fs = s.fleets[shooter.fleet]!;
        const flank = flanking[s.key][shooter.fleet] === true;
        const ord = ordOf(shooter);
        const ak = aimKey(shooter);
        let aim = aims.get(ak);
        if (!aim) aims.set(ak, (aim = new Map()));
        let worthAim = worthAims.get(ak);
        if (!worthAim) worthAims.set(ak, (worthAim = new Map()));
        const enemyFront = flank ? false : frontAlive[enemy.key];
        let usedOnce = false;
        for (const w of shooter.cls.weapons) {
          if (step && !step.includes(rangeOf(w))) continue; // aún fuera de alcance
          // Desde la retaguardia no llegan las armas de corto alcance (mientras haya filas delante).
          if (shooter.row === "retaguardia" && !shooter.cls.immobile && frontAlive[s.key] && rangeOf(w) === "corto") continue;
          if (w.round1Only) {
            // Armas de un solo uso (minas): saltan una vez, cuando el enemigo llega a su capa.
            if (shooter.spentOnce || step || (layered && s === def && shooter.layer !== frontLayer)) continue;
            usedOnce = true;
          }
          const fam = weaponFamily(w);
          const burst = burstOf(w);
          const frac = 1 / burst;
          const st = (s.fire[fam] ??= { shots: 0, hits: 0, shield: 0, hull: 0 });
          for (let k = 0; k < w.shots; k++) {
            let chain = 0;
            let again = true;
            while (again && chain < COMBAT.maxChain) {
              again = false;
              const cands = candidatesFor(w, flank);
              let target = pickTarget(rng, aimFor(aim, cands, w, enemyFront, ord));
              if (!target) {
                if (w.onlyTags) s.heldFire++;
                break;
              }
              // Disciplina de fuego: un arma cara no gasta munición en un blanco al que casi no puede dar.
              if (disciplined(w, fam)) {
                const peek = peekAmmo(s, shooter, w, fam, target, terrain);
                if (hitP(shooter, w, fam, peek, target, terrain) < COMBAT.holdFireBelow) {
                  const key = `${candidates.length}:${peek.id}`;
                  let worth = worthAim.get(w);
                  if (!worth || worth.key !== key) {
                    let ok = cands.filter((c) => hitP(shooter, w, fam, peek, c, terrain) >= COMBAT.holdFireBelow);
                    // Sin blanco al que acertar en la flota defensora: cañonea las defensas fijas de detrás.
                    if (ok.length === 0 && !w.onlyTags) ok = deep.filter((c) => hitP(shooter, w, fam, peek, c, terrain) >= COMBAT.holdFireBelow);
                    worth = { key, aim: aimFor(new Map(), ok, w, enemyFront, ord) };
                    worthAim.set(w, worth);
                  }
                  target = pickTarget(rng, worth.aim);
                  if (!target) {
                    s.heldFire++;
                    break;
                  }
                }
              }
              // Fase 8: las escoltas se interponen y reciben parte del fuego dirigido a la flota que protegen.
              let screened = false;
              const guard = !target.cls.immobile ? escorts.get(target.fleet) : undefined;
              if (guard && guard.q > 0 && rng.chance(guard.q)) {
                const key = `${guard.fleets.join(",")}|${flank}|${shooter.fleet}`;
                let cache = escortAims.get(key);
                if (!cache) escortAims.set(key, (cache = { pool: cands.filter((u) => guard.fleets.includes(u.fleet)), aims: new Map() }));
                const pick = cache.pool.length > 0 ? pickTarget(rng, aimFor(cache.aims, cache.pool, w, false, ord)) : undefined;
                if (pick) {
                  target = pick;
                  screened = true;
                }
              }
              // Escuadrones de escolta: sus cazas salen al paso de los cazas enemigos que van a por lo escoltado.
              if (!screened && enemyEscorts.length > 0 && isFighter(shooter)) {
                for (const ec of enemyEscorts) {
                  if (!ec.covers.has(target) || !rng.chance(ec.q)) continue;
                  const live = ec.escorts.filter((u) => u.hull > 0);
                  if (live.length === 0) break;
                  target = live[rng.int(live.length)]!;
                  ec.sq.screened++;
                  break;
                }
              }
              if (usesAmmoFamily(fam)) {
                s.kineticShots++; // una carga por ráfaga
                s.ammoShots[fam] = (s.ammoShots[fam] ?? 0) + 1;
              }
              const ammo = ammoForBurst(s, shooter, w, fam, target, terrain);
              const guided = fam === "misil" || fam === "torpedo";
              if (shooter.jam > 0) {
                const jam = shooter.jam;
                shooter.jam = 0;
                const clean = hitP(shooter, w, fam, ammo, target, terrain);
                shooter.jam = jam;
                enemy.ewar.jamMisses += Math.max(0, clean - hitP(shooter, w, fam, ammo, target, terrain)) * burst;
              }
              for (let b = 0; b < burst; b++) {
                // Defensa de punto: cañones rotativos y láseres S derriban misiles y torpedos en vuelo.
                if (guided) {
                  enemy.missilesFaced++;
                  if (enemy.pd >= 1) {
                    enemy.pd -= 1;
                    if (rng.chance(COMBAT.intercept[fam] ?? 0)) {
                      enemy.intercepted++;
                      enemy.roundIntercepted++;
                      st.shots++;
                      s.roundFire.shots++;
                      continue;
                    }
                  }
                }
                const r = applyShot(rng, shooter, w, fam, ammo, frac, target, mult, terrain, targetIsDefender, s.input.bonus, enemy.input.bonus);
                st.shots++;
                s.roundFire.shots++;
                if (r.hull > 0) hitSubsystem(rng, enemy, target, r.hull);
                if (r.hit) {
                  const dmg = r.shield + r.hull;
                  fs.stats.dealt += dmg;
                  const tf = enemy.fleets[target.fleet];
                  if (tf) {
                    tf.stats.taken += dmg;
                    if (screened) tf.stats.screened += dmg;
                  }
                  st.hits++;
                  s.roundFire.hits++;
                  st.shield += r.shield;
                  st.hull += r.hull;
                  s.roundFire.damage += r.shield + r.hull;
                  s.roundFire.shield += r.shield;
                  s.roundFire.hull += r.hull;
                  s.roundFire.byFamily[fam] = (s.roundFire.byFamily[fam] ?? 0) + r.shield + r.hull;
                }
              }
              const r = w.rapidFire
                ? Math.max(0, ...target.cls.tags.map((t: ShipTag) => w.rapidFire?.[t] ?? 0))
                : 0;
              if (r > 1 && rng.chance(1 - 1 / r)) {
                again = true;
                chain++;
              }
            }
          }
        }
        if (usedOnce) shooter.spentOnce = true;
      }
    }

    // 4b. Maniobras: cada nave móvil que combate gasta un poco de helio-3.
    for (const s of sides) {
      s.fleets.forEach((f, fi) => {
        if (f.fuel === undefined) return;
        let burn = 0;
        for (const u of s.units) {
          if (u.fleet !== fi || !active(u) || u.cls.immobile) continue;
          if (layered && s === def && u.layer > frontLayer) continue; // la reserva espera atracada
          burn += (u.cls.fuel ?? 0) * COMBAT.fuelPerRound * combatBurnOf(u.cls);
        }
        const b = Math.min(f.fuel, burn);
        f.fuel -= b;
        f.fuelUsed += b;
      });
    }

    // 5. Bajas e inutilizadas (y lo que cae en esta ronda, por clase).
    const lostNow: Record<SideKey, Record<string, number>> = { atacante: {}, defensor: {} };
    for (const s of sides) {
      for (const u of s.units) {
        // Un pecio rematado pasa a destruido (ya contó como baja al quedar inutilizado).
        if (u.disabled && !u.dead && !u.lostInRetreat && !u.escaped && u.hull <= 0) {
          u.dead = true;
          u.disabled = false;
          continue;
        }
        if (!active(u)) continue;
        if (u.hull <= 0) u.dead = true;
        else if (u.hull < COMBAT.disabledBelow * u.maxHull) u.disabled = true;
        if (u.dead || u.disabled) {
          lostNow[s.key][u.cls.id] = (lostNow[s.key][u.cls.id] ?? 0) + 1;
          if (u.paint > 0) {
            u.paintedOnDeath = true;
            enemyOf(s).ewar.paintedKilled++;
          }
          if (u.flag && s.flagLostRound === undefined) s.flagLostRound = round;
        }
      }
    }
    // 5b. Las naves taller reparan casco de las que siguen en pie.
    for (const s of sides) repairHulls(s);

    // 6. Moral.
    const lost = { atacante: startPts.atacante - fightPoints(att), defensor: startPts.defensor - fightPoints(def) };
    for (const s of sides) {
      const e = enemyOf(s);
      const myLost = lost[s.key];
      if (startPts[s.key] > 0 && myLost > 0) {
        const avgEp = avgPilot(s);
        s.morale -= (myLost / startPts[s.key]) * COMBAT.moraleLossScale * (1 - COMBAT.moraleResistPerPilotLevel * avgEp);
        if (myLost > 2 * lost[e.key]) s.morale -= COMBAT.lopsidedPenalty;
      }
      // Fase 8: ver caer la nave insignia hunde la moral.
      if (s.flagLostRound === round) s.morale -= COMBAT.flagship.lossMorale;
    }
    // Escuadrones con orden de retirada: al llegar a sus bajas, rompen el contacto (no baja la moral: es una orden).
    for (const s of sides) breakOff(rng, s, round);
    snapshot(round);
    const last = rounds[rounds.length - 1]!;
    last.fire = { atacante: fireRow(att), defensor: fireRow(def) };
    if (round > approach) quiet = last.fire.atacante.damage <= 0.5 || outOfAmmo(att) ? quiet + 1 : 0;
    last.lost = lostNow;
    last.intercepted = { atacante: att.roundIntercepted, defensor: def.roundIntercepted };
    last.repaired = { atacante: { ...att.roundRepaired }, defensor: { ...def.roundRepaired } };
    for (const s of sides) {
      s.roundIntercepted = 0;
      s.roundRepaired = { hull: 0, shield: 0 };
    }
    if (step) last.phase = `Aproximación: ${step.map((r) => RANGE_NAMES[r]).join(" y ")}`;
    else if (layered && Number.isFinite(frontLayer)) last.phase = input.layerNames?.[frontLayer] ?? `Capa ${frontLayer + 1}`;
    if (regrouped) last.phase = `¡A muerte!${last.phase ? ` · ${last.phase}` : ""}`;

    // 6b. Asedio: si la flota defensora se desmoraliza, huye (si tiene helio-3);
    // las defensas fijas siguen peleando sin moral.
    // Solo huyen las flotas que están combatiendo; si detrás espera la reserva,
    // entra con la moral entera en la ronda siguiente.
    if (input.siege && !defenderMoraleOff && def.morale < COMBAT.retreatMorale && points(def.units) > 0) {
      const hasFixed = def.units.some((u) => active(u) && u.cls.combatant && u.cls.immobile);
      const reserveWaits = def.units.some((u) => active(u) && u.cls.combatant && !u.cls.immobile && u.layer > frontLayer);
      if (hasFixed || reserveWaits) {
        let anyFled = false;
        def.fleets.forEach((f, fi) => {
          const mobile = def.units.filter((u) => u.fleet === fi && active(u) && !u.cls.immobile && u.layer <= frontLayer);
          if (mobile.length === 0 || f.fled || f.stranded) return;
          // Fase 8: con la mitad de la flota sujeta por inhibidores no puede saltar.
          if (webShare(mobile) >= COMBAT.ewar.web.holdShare) {
            att.ewar.heldRetreat++;
            return;
          }
          if (!tryFlee(def, fi)) return;
          f.fled = true;
          anyFled = true;
          pursue(rng, def, att, (u) => u.fleet === fi);
          for (const u of mobile) if (!u.lostInRetreat) u.escaped = true;
        });
        const frontLeft = def.units.some((u) => active(u) && u.cls.combatant && !u.cls.immobile && u.layer <= frontLayer);
        if (reserveWaits && (anyFled || !frontLeft)) def.morale = def.initialMorale;
        else if (!reserveWaits) defenderMoraleOff = true;
      }
    }

    // 7. ¿Alguien se retira o cae?
    // Sin cuartel: tras reagruparse, el atacante ya no se retira.
    const moraleBroken = (s: SideState) => s.morale < COMBAT.retreatMorale && !(s === def && defenderMoraleOff) && !(s === att && regrouped);
    const broken = (s: SideState) => points(s.units) <= 0 || moraleBroken(s);
    let ab = broken(att);
    let db = broken(def);
    // Sin helio-3 para el salto no se puede huir: se sigue peleando.
    const cantFlee = (s: SideState) => {
      if (points(s.units) <= 0 || !fuelOf(s)) return false;
      const stuck = s.fleets.map((_, fi) => fi).filter((fi) => s.units.some((u) => u.fleet === fi && active(u) && !u.cls.immobile) && !tryFleeCheck(s, fi));
      if (stuck.length === 0) return false;
      for (const fi of stuck) s.fleets[fi]!.stranded = true;
      return true;
    };
    if (ab && points(att.units) > 0 && cantFlee(att)) ab = false;
    if (db && points(def.units) > 0 && cantFlee(def)) db = false;
    // Fase 8: sujeta por inhibidores (al menos la mitad), la flota no puede saltar: sigue peleando.
    const held = (s: SideState) => webShare(s.units.filter((u) => active(u) && !u.cls.immobile)) >= COMBAT.ewar.web.holdShare;
    if (ab && points(att.units) > 0 && held(att)) {
      ab = false;
      def.ewar.heldRetreat++;
    }
    if (db && points(def.units) > 0 && !(input.siege && def.units.some((u) => active(u) && u.cls.combatant && u.cls.immobile)) && held(def)) {
      db = false;
      att.ewar.heldRetreat++;
    }
    if (ab && db) {
      winner = "empate";
      reason = "Ambos lados se retiran a la vez";
      att.retreated = points(att.units) > 0;
      def.retreated = points(def.units) > 0;
      for (const s of [att, def]) if (s.retreated) payFlee(s);
      break;
    }
    if (ab || db) {
      const loser = ab ? att : def;
      winner = ab ? "defensor" : "atacante";
      if (points(loser.units) <= 0) {
        const fled = loser.fleets.some((f) => f.fled);
        reason = fled ? `${loser.input.name}: su flota huye y caen todas sus defensas` : `${loser.input.name} pierde todas sus naves de combate`;
      } else {
        reason = `${loser.input.name} se retira (moral ${round2(loser.morale)})`;
        loser.retreated = true;
        payFlee(loser);
        pursue(rng, loser, enemyOf(loser));
      }
      break;
    }
    // Sin hacer daño varias rondas seguidas (sin munición o sin poder perforar), el atacante se retira.
    const attHeld = quiet >= COMBAT.stalemateRounds && webShare(att.units.filter((u) => active(u) && !u.cls.immobile)) >= COMBAT.ewar.web.holdShare;
    if (attHeld) def.ewar.heldRetreat++;
    if (quiet >= COMBAT.stalemateRounds && !attHeld && points(att.units) > 0 && points(def.units) > 0) {
      winner = "empate";
      reason = outOfAmmo(att)
        ? `${att.input.name} se retira: se quedó sin munición`
        : `${att.input.name} se retira: sus armas no hacen daño a lo que queda`;
      att.retreated = true;
      payFlee(att);
      break;
    }
    // Sin cuartel: empate al acabar las rondas → retirada táctica, reagrupación y vuelta al ataque.
    if (round === limit && input.noQuarter && !regrouped && points(att.units) > 0 && points(def.units) > 0) {
      regrouped = true;
      limit = maxRounds + COMBAT.noQuarterRounds;
      att.morale = Math.max(att.morale, COMBAT.regroupMorale);
      refillShields = true;
      last.phase = "Retirada táctica: la flota se reagrupa y vuelve ¡a muerte!";
      reason = `¡A muerte!: ambos siguen en pie tras ${limit} rondas`;
    }
  }

  return {
    winner, reason, roundsFought: fought, rounds,
    ...(regrouped ? { regroupedAfter: maxRounds } : {}),
    atacante: summarize(att, winner === "defensor"),
    defensor: summarize(def, winner === "atacante"),
    debris: debris([att, def], winner),
    ...debrisGoodsOf([att, def], winner),
    names: { atacante: input.attacker.name, defensor: input.defender.name },
    terrainId: input.terrainId,
  };
}

/** Antiaérea en combate de un bando: daño por ronda de sus armas S de tiro directo (sin contar a los cazas). */
function flakOf(s: SideState): number {
  let f = 0;
  for (const u of s.units) {
    if (!fighting(u) || !u.cls.combatant || isFighter(u)) continue;
    for (const w of u.cls.weapons) if (isAntiFighter(w)) f += w.damage * w.shots;
  }
  return f;
}

/**
 * Reserva: el escuadrón espera a tener ventaja. Entra cuando el cielo está
 * despejado: los cazas enemigos ya no le superan más de 2 a 1 (o perdieron la
 * mitad) y a la antiaérea enemiga le queda como mucho la mitad. También entra
 * si a la línea propia le queda la mitad de sus puntos o ya no queda nada más
 * de su bando en combate. Si nada de eso pasa, no llega a entrar: se conserva entero.
 */
function releaseReserves(s: SideState, e: SideState, round: number, lineStart: number) {
  for (const sq of s.squads) {
    if (sq.enteredRound !== undefined || !sq.units.some((u) => u.held)) continue;
    const enemyF = e.units.filter((u) => active(u) && u.cls.combatant && isFighter(u)).length;
    const line = points(s.units.filter((u) => !u.held));
    const mine = sq.units.filter((u) => active(u) && u.cls.combatant).length;
    const skyClear = (enemyF <= COMBAT.squadron.reserveOdds * mine || (e.fightersStart > 0 && enemyF <= COMBAT.squadron.reserveEnemyFighters * e.fightersStart))
      && flakOf(e) <= COMBAT.squadron.reserveEnemyFlak * e.flakStart;
    const go = skyClear
      || line <= COMBAT.squadron.reserveOwnLine * lineStart
      || line <= 0;
    if (!go) continue;
    sq.enteredRound = round;
    for (const u of sq.units) u.held = false;
  }
}

/** Escuadrones que llegan a su límite de bajas: los que quedan rompen el contacto y salen del combate. */
function breakOff(rng: Rng, s: SideState, round: number) {
  for (const sq of s.squads) {
    const at = sq.input.retreatAt;
    if (at === undefined || sq.brokeOffRound !== undefined || sq.units.length === 0) continue;
    const lost = sq.units.filter((u) => u.dead || u.disabled || u.lostInRetreat).length;
    const left = sq.units.filter((u) => active(u) && !u.held);
    if (left.length === 0 || lost / sq.units.length < at) continue;
    sq.brokeOffRound = round;
    for (const u of left) {
      if (rng.chance(COMBAT.squadron.breakOffLoss + COMBAT.squadron.breakOffDamaged * (1 - Math.max(0, u.hull) / u.maxHull))) u.lostInRetreat = true;
      else u.escaped = true;
    }
  }
}

function squadResult(sq: SquadState): SquadronResult {
  return {
    fleet: sq.fleet, name: sq.input.name, order: sq.input.order ?? "atacar", ships: sq.units.length,
    lost: sq.units.filter((u) => u.dead || u.disabled || u.lostInRetreat).length,
    escaped: sq.units.filter((u) => u.escaped).length,
    ...(sq.enteredRound !== undefined ? { enteredRound: sq.enteredRound } : {}),
    ...(sq.brokeOffRound !== undefined ? { brokeOffRound: sq.brokeOffRound } : {}),
    ...(sq.screened > 0 ? { screened: sq.screened } : {}),
  };
}

/** Velocidad media de unas naves (0 si no hay). */
function avgSpeed(units: Unit[]): number {
  if (units.length === 0) return 0;
  let s = 0;
  for (const u of units) s += u.cls.speed;
  return s / units.length;
}

/** Parte (en puntos) de estas naves que está sujeta por inhibidores, ponderada por la intensidad. */
function webShare(units: Unit[]): number {
  let all = 0;
  let held = 0;
  for (const u of units) {
    const p = ewarSize(u.cls);
    all += p;
    held += p * u.web;
  }
  return all > 0 ? held / all : 0;
}

/**
 * Fase 8: guerra electrónica de un bando sobre el enemigo en esta ronda. Cada
 * flota centra la suya en el grupo de su orden de fuego; la potencia de cada
 * tipo da una cobertura y una intensidad (`ewarReach`) y cada nave del grupo
 * queda cubierta con esa probabilidad. Sin naves de guerra electrónica no se
 * tira ningún dado (las batallas de antes no cambian).
 */
function applyEwar(rng: Rng, s: SideState, e: SideState, targets: Unit[]) {
  for (const u of e.units) {
    u.paint = 0;
    u.jam = 0;
    u.web = 0;
  }
  if (!s.hasEwar) return;
  const boost = 1 + (s.input.bonus?.ewar ?? 0);
  const resist = 1 - Math.min(COMBAT.ewar.maxEccm, e.input.bonus?.eccm ?? 0);
  const heaviest = heaviestCol(targets);
  const mobile = e.units.filter((u) => active(u) && !u.waiting && !u.cls.immobile);
  const bigGuns = mobile.filter((u) => u.cls.combatant && suitCol(u.cls) !== "caza" && suitCol(u.cls) !== "S");
  const pts = (list: Unit[]) => list.reduce((a, u) => a + ewarSize(u.cls), 0);
  const total = { paint: pts(targets), ecm: pts(bigGuns), web: pts(mobile) };
  const covered = { paint: new Set<Unit>(), ecm: new Set<Unit>(), web: new Set<Unit>() };
  s.fleets.forEach((f, fi) => {
    const power = { paint: 0, ecm: 0, web: 0 };
    for (const u of s.units) {
      if (u.fleet !== fi || !u.cls.ewar || !active(u) || u.waiting) continue;
      power.paint += u.cls.ewar.paint ?? 0;
      power.ecm += u.cls.ewar.ecm ?? 0;
      power.web += u.cls.ewar.web ?? 0;
    }
    const order = f.input.fireOrder ?? "equilibrado";
    const focus = (list: Unit[]) => {
      if (order === "equilibrado") return list;
      const g = list.filter((u) => inOrderGroup(order, u, heaviest));
      return g.length > 0 ? g : list;
    };
    const cast = (kind: "paint" | "ecm" | "web", pool: Unit[], k: number) => {
      if (power[kind] <= 0 || pool.length === 0) return;
      const group = focus(pool);
      const r = ewarReach(power[kind] * boost, pts(group));
      const intensity = r.intensity * k;
      for (const u of group) {
        if (!rng.chance(r.coverage)) continue;
        const field = kind === "ecm" ? "jam" : kind;
        if (intensity > u[field]) u[field] = intensity;
        covered[kind].add(u);
      }
    };
    cast("paint", targets, 1);
    cast("ecm", bigGuns, resist);
    cast("web", mobile, resist);
  });
  s.ewar.painted += covered.paint.size;
  s.ewar.jammed += covered.ecm.size;
  s.ewar.webbed += covered.web.size;
  for (const kind of ["paint", "ecm", "web"] as const) {
    if (total[kind] > 0) s.ewar.coverage[kind] = Math.max(s.ewar.coverage[kind], pts([...covered[kind]]) / total[kind]);
  }
}

/** ¿Se le acabó toda la munición (básica y especial) a un bando con munición limitada? */
function outOfAmmo(s: SideState): boolean {
  return s.fleets.every((f) => {
    if (!f.supply) return false;
    const basic = f.supply.proyectil + f.supply.misil + f.supply.celda;
    const sp = f.special === undefined ? Infinity : typeof f.special === "number" ? f.special : Object.values(f.special).reduce((a, n) => a + n, 0);
    return basic < 1 && sp < 1;
  });
}

function avgPilot(s: SideState): number {
  const alive = s.units.filter((u) => fighting(u) && u.cls.combatant);
  if (alive.length === 0) return 0;
  return alive.reduce((a, u) => a + u.ep, 0) / alive.length;
}

/** Persecución de la flota que se retira. */
function pursue(rng: Rng, loser: SideState, winner: SideState, only?: (u: Unit) => boolean) {
  pursueInner(rng, loser, winner, only);
}

function pursueInner(rng: Rng, loser: SideState, winner: SideState, only?: (u: Unit) => boolean) {
  const pursuers = winner.units.filter((u) => active(u) && u.cls.combatant && !u.cls.immobile);
  if (pursuers.length === 0) return;
  const fastest = Math.max(...pursuers.map((u) => u.cls.speed));
  for (const u of loser.units) {
    if (u.dead || u.lostInRetreat || u.escaped || u.cls.immobile) continue;
    if (only && !only(u)) continue; // las defensas no huyen ni se persiguen
    if (u.disabled) {
      u.lostInRetreat = true; // las inutilizadas no pueden huir
      continue;
    }
    const nc = loser.fleets[u.fleet]!.nc;
    const p = clamp(
      COMBAT.pursuitBase +
        COMBAT.pursuitDamage * (1 - u.hull / u.maxHull) +
        (u.cls.speed < fastest ? COMBAT.pursuitSlower : 0) +
        (u.sub.motores ? COMBAT.pursuitEngines : 0) -
        COMBAT.pursuitPerCommanderLevel * nc,
      0,
      COMBAT.pursuitMax,
    );
    // Fase 8: sujeta por un inhibidor, la persecución la castiga el doble.
    const web = u.web;
    const pw = web > 0 ? clamp(p * (1 + (COMBAT.ewar.web.pursuit - 1) * web) + COMBAT.ewar.web.extra * web, 0, COMBAT.pursuitMax) : p;
    if (rng.chance(pw)) {
      u.lostInRetreat = true;
      if (web > 0) winner.ewar.trapped++;
    }
  }
}

/** Bajas y supervivientes de un grupo de unidades, por clase (y las dañadas). */
function tallyUnits(units: Unit[], lostTheField: boolean): { byClass: Record<string, ClassLosses>; damaged: SideResult["damaged"] } {
  const byClass: Record<string, ClassLosses> = {};
  const damaged: SideResult["damaged"] = [];
  for (const u of units) {
    const c = (byClass[u.cls.id] ??= { destroyed: 0, disabled: 0, lostInRetreat: 0, survived: 0 });
    if (u.dead) c.destroyed++;
    else if (u.lostInRetreat) c.lostInRetreat++;
    else if (u.escaped) {
      c.survived++;
      c.escaped = (c.escaped ?? 0) + 1;
      if (u.hull < u.maxHull) damaged.push({ classId: u.cls.id, hullFraction: round2(u.hull / u.maxHull) });
    }
    else if (u.disabled) {
      // Inutilizadas: el que se queda con el campo las remolca; el que lo pierde, no (las defensas se quedan).
      if (lostTheField && !u.cls.immobile) c.lostInRetreat++;
      else {
        c.disabled++;
        damaged.push({ classId: u.cls.id, hullFraction: round2(u.hull / u.maxHull) });
      }
    } else {
      c.survived++;
      if (u.hull < u.maxHull) damaged.push({ classId: u.cls.id, hullFraction: round2(u.hull / u.maxHull) });
    }
  }
  return { byClass, damaged };
}

function summarize(s: SideState, lostTheField: boolean): SideResult {
  const { byClass, damaged } = tallyUnits(s.units, lostTheField);
  const perFleet = s.fleets.length > 1 ? s.fleets.map((_, i) => tallyUnits(s.units.filter((u) => u.fleet === i), lostTheField)) : undefined;
  return {
    startPoints: round2(s.startPoints),
    endPoints: round2(points(s.units)),
    startShips: s.units.filter((u) => u.cls.combatant).length,
    endShips: s.units.filter((u) => active(u) && u.cls.combatant).length,
    morale: round2(s.morale),
    retreated: s.retreated,
    byClass,
    damaged,
    kineticShots: s.kineticShots,
    ammoShots: { ...s.ammoShots },
    supplyUsed: { ...s.supplyUsed },
    specialUsed: s.specialUsed,
    fleetUsed: s.fleets.map((f) => ({ supply: { ...f.used }, special: f.specialUsed, byType: { ...f.specialByType } })),
    fire: Object.fromEntries(
      Object.entries(s.fire).map(([f, v]) => [f, { shots: v!.shots, hits: v!.hits, shield: Math.round(v!.shield), hull: Math.round(v!.hull) }]),
    ),
    fleetFuel: s.fleets.map((f) => Math.ceil(f.fuelUsed)),
    fled: s.fleets.map((f, i) => (f.fled ? i : -1)).filter((i) => i >= 0),
    intercepted: s.intercepted,
    missilesFaced: s.missilesFaced,
    heldFire: s.heldFire,
    subsystems: Object.keys(s.subsystems).length > 0 ? s.subsystems : undefined,
    repaired: s.repaired.hull + s.repaired.shield > 0 ? { hull: Math.round(s.repaired.hull), shield: Math.round(s.repaired.shield) } : undefined,
    // Fila de cada clase en la batalla: la de las que combatieron (la reserva no tiene formación).
    rows: Object.fromEntries([...s.units.filter((u) => !u.cls.immobile && !u.engaged), ...s.units.filter((u) => !u.cls.immobile && u.engaged)].map((u) => [u.cls.id, u.row])),
    stranded: s.fleets.map((f, i) => (f.stranded ? i : -1)).filter((i) => i >= 0),
    perFleet,
    ...(s.fleets.some((f) => f.input.stance || f.input.fireOrder || f.input.flagship) || s.fleets.length > 1
      ? { fleetStats: s.fleets.map((f) => ({ dealt: Math.round(f.stats.dealt), taken: Math.round(f.stats.taken), screened: Math.round(f.stats.screened), ...(f.stats.flankedFrom !== undefined ? { flankedFrom: f.stats.flankedFrom } : {}) })) }
      : {}),
    ...(s.hasEwar ? { ewar: { ...s.ewar, jamMisses: Math.round(s.ewar.jamMisses), coverage: { paint: round2(s.ewar.coverage.paint), ecm: round2(s.ewar.coverage.ecm), web: round2(s.ewar.coverage.web) } } } : {}),
    ...(s.flagLostRound !== undefined ? { flagshipLostRound: s.flagLostRound } : {}),
    ...(s.squads.length > 0 ? { squadrons: s.squads.map(squadResult) } : {}),
    idle: idleOf(s.units),
  };
}

/** Unidades que nunca entraron en combate (la reserva que esperó atracada), por clase. */
function idleOf(units: Unit[]): Record<string, number> | undefined {
  const out: Record<string, number> = {};
  for (const u of units) if (!u.engaged) out[u.cls.id] = (out[u.cls.id] ?? 0) + 1;
  return Object.keys(out).length > 0 ? out : undefined;
}

function debris(sides: readonly SideState[], winner: BattleResult["winner"]) {
  let ferrita = 0;
  let silicio = 0;
  for (const s of sides)
    for (const u of s.units)
      // Las inutilizadas del bando que pierde el campo se quedan como chatarra.
      if ((u.dead || u.lostInRetreat || (u.disabled && winner !== "empate" && winner !== s.key)) && !u.cls.immobile) {
        ferrita += u.cls.cost.ferrita * COMBAT.debrisFraction;
        silicio += u.cls.cost.silicio * COMBAT.debrisFraction;
      }
  return { ferrita: Math.round(ferrita), silicio: Math.round(silicio) };
}

/**
 * Fase 8: bienes manufacturados que quedan en los escombros: una parte de las
 * placas, componentes e imanes de lo que cayó. Las naves de guerra
 * electrónica dejan además componentes de sus equipos.
 */
function debrisGoodsOf(sides: readonly SideState[], winner: BattleResult["winner"]): { debrisGoods?: BattleResult["debrisGoods"] } {
  const out: Partial<Record<MaterialId, number>> = {};
  for (const s of sides)
    for (const u of s.units)
      if ((u.dead || u.lostInRetreat || (u.disabled && winner !== "empate" && winner !== s.key)) && !u.cls.immobile) {
        const g = unitGoodsCost(u.cls.variantOf && !SHIP_CLASSES[u.cls.id] ? u.cls.variantOf : u.cls.id, u.cls.cost);
        for (const [k, n] of Object.entries(g) as [MaterialId, number][]) out[k] = (out[k] ?? 0) + n * COMBAT.debrisGoods;
        if (u.cls.ewar) out.componentes = (out.componentes ?? 0) + Math.max(2, u.cls.sizePoints * 3);
      }
  const clean: Partial<Record<MaterialId, number>> = {};
  for (const [k, n] of Object.entries(out) as [MaterialId, number][]) if (Math.floor(n) > 0) clean[k] = Math.floor(n);
  return Object.keys(clean).length > 0 ? { debrisGoods: clean } : {};
}

const round2 = (x: number) => Math.round(x * 100) / 100;

/** Repite una batalla con muchas semillas y devuelve el reparto de resultados. */
export function simulateMany(input: Omit<BattleInput, "seed">, runs: number, firstSeed = 1) {
  const tally = { atacante: 0, defensor: 0, empate: 0 };
  let attLeft = 0;
  let defLeft = 0;
  let rounds = 0;
  for (let i = 0; i < runs; i++) {
    const r = resolveBattle({ ...input, seed: firstSeed + i });
    tally[r.winner]++;
    attLeft += r.atacante.endShips / r.atacante.startShips;
    defLeft += r.defensor.endShips / r.defensor.startShips;
    rounds += r.roundsFought;
  }
  return {
    runs,
    attackerWins: tally.atacante / runs,
    defenderWins: tally.defensor / runs,
    draws: tally.empate / runs,
    avgAttackerShipsLeft: attLeft / runs,
    avgDefenderShipsLeft: defLeft / runs,
    avgRounds: rounds / runs,
  };
}
