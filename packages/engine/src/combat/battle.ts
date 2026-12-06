/**
 * Resolución de batallas al estilo OGame (rondas, escudos que se recargan,
 * disparo encadenado) con las capas de Nova Command: precisión por
 * experiencia, cohesión por límite de mando, frente del terreno, doctrinas,
 * munición y tipos de daño, moral, retirada con pérdidas y naves inutilizadas.
 */
import { clamp, createRng, type Rng } from "../rng";
import { ARMOR_RESISTS, AMMO_TYPES, HULL_MULT, SHIELD_MULT, SHIELD_TYPES, ammoFamilies, type AmmoType, type DamageType } from "../data/damage";
import { EVASION, FAMILIES, SIZES, burstOf, emptySupplies, familyOf, sizeOf, supplyOf, usesAmmoFamily, type Supplies, type WeaponFamily } from "../data/weapons";
import { SHIP_CLASSES, type ShipClass, type ShipTag, type Weapon } from "../data/ships";
import { DOCTRINE_MATRIX, TERRAINS, type Terrain } from "../data/terrain";
import type { BattleInput, BattleResult, ClassLosses, FireStats, FleetInput, SideInput, SideKey, SideResult } from "./types";

/** Constantes de equilibrio (todas en un sitio para ajustarlas con el simulador). */
export const COMBAT = {
  maxRounds: 6,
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
};

interface Unit {
  id: number;
  side: SideKey;
  fleet: number;
  cls: ShipClass;
  ep: number;
  ammo: AmmoType;
  hull: number;
  /** Casco máximo (con la tecnología de blindaje). */
  maxHull: number;
  shield: number;
  dead: boolean;
  disabled: boolean;
  lostInRetreat: boolean;
}

interface FleetState {
  input: FleetInput;
  nc: number;
  multiplier: number; // recalculado cada ronda
  /** Munición básica que le queda por línea (undefined: sin límite, como los piratas). */
  supply?: Supplies;
  /** Cargas de munición especial que le quedan (undefined: sin límite). */
  special?: number;
  /** Lo que ha gastado esta flota. */
  used: Supplies;
  specialUsed: number;
}

interface SideState {
  key: SideKey;
  input: SideInput;
  fleets: FleetState[];
  units: Unit[];
  morale: number;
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
  roundFire: { shots: number; hits: number; damage: number };
}

/** Escudo extra de una unidad con los bonos de su bando (general, por tipo y de defensas). */
export function shieldBonusFor(bonus: SideInput["bonus"] | undefined, cls: ShipClass): number {
  if (!bonus) return 0;
  return (bonus.shield ?? 0) + (bonus.shieldByType?.[cls.shieldType] ?? 0) + (cls.immobile ? bonus.defenseShield ?? 0 : 0);
}

const level = (s: { level: number; stars: number }) => s.level + s.stars / 6;
const active = (u: Unit) => !u.dead && !u.disabled && !u.lostInRetreat;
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
      const ammo = AMMO_TYPES[g.ammo ?? "estandar"];
      if (!ammo) throw new Error(`Munición desconocida: ${g.ammo}`);
      const maxHull = cls.hull * (1 + (input.bonus?.hull ?? 0));
      for (let i = 0; i < g.count; i++) {
        units.push({
          id: nextId.v++, side: key, fleet: fi, cls, ep: level(g.pilots), ammo,
          hull: maxHull * (g.hullFraction ?? 1), maxHull, shield: cls.shield,
          dead: false, disabled: false, lostInRetreat: false,
        });
      }
    }
  });
  const fleets: FleetState[] = input.fleets.map((f) => ({
    input: f, nc: level(f.commander), multiplier: 1,
    supply: f.supply ? { ...emptySupplies(), ...f.supply } : undefined,
    special: f.specialCharges, used: emptySupplies(), specialUsed: 0,
  }));
  const maxNc = Math.max(0, ...fleets.map((f) => f.nc));
  const side: SideState = {
    key, input, fleets, units,
    morale: COMBAT.moraleBase + COMBAT.moralePerCommanderLevel * maxNc,
    retreated: false, startPoints: 0, kineticShots: 0, supplyUsed: emptySupplies(), specialUsed: 0, ammoShots: {}, fire: {}, roundFire: { shots: 0, hits: 0, damage: 0 },
  };
  side.startPoints = points(units);
  return side;
}

/** Elige las naves que caben en el frente (en orden de la flota; las ya enfrentadas primero). */
function engaged(side: SideState, frontage: number): Unit[] {
  const out: Unit[] = [];
  let used = 0;
  for (const u of side.units) {
    if (!active(u) || !u.cls.combatant) continue;
    if (used + u.cls.sizePoints > frontage + 1e-9) continue;
    used += u.cls.sizePoints;
    out.push(u);
  }
  return out;
}

function pickTarget(rng: Rng, candidates: Unit[], w: Weapon): Unit | undefined {
  if (candidates.length === 0) return undefined;
  if (!w.prefers || w.prefers.length === 0) return candidates[rng.int(candidates.length)];
  const prefers = w.prefers;
  let total = 0;
  const weights = candidates.map((c) => {
    const wt = c.cls.tags.some((t) => prefers.includes(t)) ? COMBAT.preferredTargetWeight : 1;
    total += wt;
    return wt;
  });
  let r = rng.next() * total;
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i]!;
    if (r <= 0) return candidates[i];
  }
  return candidates[candidates.length - 1];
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
  const fam = weaponFamily(w);
  const p = clamp(base + ammoAcc, COMBAT.minAccuracy, COMBAT.maxAccuracy);
  return p * (1 - evasionOf(target) * (1 - FAMILIES[fam].tracking));
}

/**
 * Munición de una ráfaga: la especial si es de su familia y quedan cargas;
 * si no, la básica de su línea. Sin munición, el arma dispara a medio gas
 * (escasa) o casi nada (agotada). Gasta las cargas de la ráfaga.
 */
function ammoForBurst(s: SideState, u: Unit, w: Weapon, fam: WeaponFamily): AmmoType {
  const a = u.ammo;
  const std = AMMO_TYPES.estandar!;
  if (!usesAmmoFamily(fam)) return std;
  const charges = SIZES[sizeOf(w)].charges;
  const f = s.fleets[u.fleet]!;
  if (a.id === "escasa" || a.id === "agotada") return a;
  if (a.id !== "estandar" && ammoFamilies(a).includes(fam) && (f.special === undefined || f.special >= charges)) {
    if (f.special !== undefined) f.special -= charges;
    s.specialUsed += charges;
    f.specialUsed += charges;
    return a;
  }
  const line = supplyOf(fam)!;
  if (!f.supply) {
    s.supplyUsed[line] += charges;
    f.used[line] += charges;
    return std;
  }
  const left = f.supply[line];
  if (left >= charges) {
    f.supply[line] -= charges;
    s.supplyUsed[line] += charges;
    f.used[line] += charges;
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
  const base = hitChance(shooter.ep, target.ep, ammo.accuracy + (shooter.cls.accuracy ?? 0), terrain.accuracyMod);
  const p = base * (1 - evasionOf(target.cls) * (1 - FAMILIES[fam].tracking));
  if (!rng.chance(p)) return miss;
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
  const hm = (1 - ARMOR_RESISTS[type] * (1 - pen)) * (HULL_MULT[type] ?? 1) * (ammo.vsHull ?? 1);
  const h = Math.min(Math.max(0, target.hull), dmg * hm);
  target.hull -= dmg * hm;
  out.hull = h;
  return out;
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
    const snap = (s: SideState) => ({
      points: round2(points(s.units)),
      ships: s.units.filter((u) => active(u) && u.cls.combatant).length,
      morale: round2(s.morale),
    });
    rounds.push({ round, atacante: snap(att), defensor: snap(def) });
  };
  const fireRow = (s: SideState) => {
    const f = s.roundFire;
    s.roundFire = { shots: 0, hits: 0, damage: 0 };
    return { shots: f.shots, hits: f.hits, damage: round2(f.damage) };
  };
  snapshot(0);

  for (let round = 1; round <= maxRounds; round++) {
    fought = round;
    // 1. Escudos al máximo.
    for (const s of sides) {
      for (const u of s.units) if (active(u)) u.shield = u.cls.shield * terrain.shieldMod * (1 + shieldBonusFor(s.input.bonus, u.cls));
    }

    // 2. Multiplicadores por flota.
    for (const s of sides) {
      const enemyDoctrine = enemyOf(s).fleets[0]?.input.doctrine ?? "asalto";
      s.fleets.forEach((f, fi) => {
        const fleetPts = points(s.units.filter((u) => u.fleet === fi));
        let m = (1 + COMBAT.commanderBonusPerLevel * f.nc) * cohesion(fleetPts, f.nc) * (f.input.efficiency ?? 1);
        m *= DOCTRINE_MATRIX[f.input.doctrine][enemyDoctrine];
        if (round === 1 && f.input.doctrine === "emboscada" && terrain.allowsAmbush) m *= COMBAT.ambushFirstStrike;
        f.multiplier = m;
      });
    }

    // 3. Quién combate (frente) y a quién se puede disparar.
    const front = { atacante: engaged(att, terrain.frontage), defensor: engaged(def, terrain.frontage) };
    const targetsFor = (s: SideState): Unit[] => {
      const e = enemyOf(s);
      const line = front[e.key];
      const support = e.units.filter((u) => active(u) && !u.cls.combatant);
      const lineBroken = points(e.units) < e.startPoints / 2;
      return lineBroken ? [...line, ...support] : line;
    };

    const startPts = { atacante: points(att.units), defensor: points(def.units) };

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
      const candidates = targetsFor(s).filter((u) => !initiative || s === order[0] || u.hull > 0);
      const targetIsDefender = s === att;
      for (const shooter of front[s.key]) {
        if (initiative && s !== order[0] && shooter.hull <= 0) continue; // cayó antes de poder disparar
        const mult = s.fleets[shooter.fleet]!.multiplier;
        for (const w of shooter.cls.weapons) {
          if (w.round1Only && round > 1) continue;
          const fam = weaponFamily(w);
          const burst = burstOf(w);
          const frac = 1 / burst;
          const st = (s.fire[fam] ??= { shots: 0, hits: 0, shield: 0, hull: 0 });
          for (let k = 0; k < w.shots; k++) {
            let chain = 0;
            let again = true;
            while (again && chain < COMBAT.maxChain) {
              again = false;
              const target = pickTarget(rng, candidates, w);
              if (!target) break;
              if (usesAmmoFamily(fam)) {
                s.kineticShots++; // una carga por ráfaga
                s.ammoShots[fam] = (s.ammoShots[fam] ?? 0) + 1;
              }
              const ammo = ammoForBurst(s, shooter, w, fam);
              for (let b = 0; b < burst; b++) {
                const r = applyShot(rng, shooter, w, fam, ammo, frac, target, mult, terrain, targetIsDefender, s.input.bonus, enemyOf(s).input.bonus);
                st.shots++;
                s.roundFire.shots++;
                if (r.hit) {
                  st.hits++;
                  s.roundFire.hits++;
                  st.shield += r.shield;
                  st.hull += r.hull;
                  s.roundFire.damage += r.shield + r.hull;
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
      }
    }

    // 5. Bajas e inutilizadas.
    for (const s of sides) {
      for (const u of s.units) {
        if (!active(u)) continue;
        if (u.hull <= 0) u.dead = true;
        else if (u.hull < COMBAT.disabledBelow * u.maxHull) u.disabled = true;
      }
    }

    // 6. Moral.
    const lost = { atacante: startPts.atacante - points(att.units), defensor: startPts.defensor - points(def.units) };
    for (const s of sides) {
      const e = enemyOf(s);
      const myLost = lost[s.key];
      if (startPts[s.key] > 0 && myLost > 0) {
        const avgEp = avgPilot(s);
        s.morale -= (myLost / startPts[s.key]) * COMBAT.moraleLossScale * (1 - COMBAT.moraleResistPerPilotLevel * avgEp);
        if (myLost > 2 * lost[e.key]) s.morale -= COMBAT.lopsidedPenalty;
      }
    }
    snapshot(round);
    const last = rounds[rounds.length - 1]!;
    last.fire = { atacante: fireRow(att), defensor: fireRow(def) };

    // 7. ¿Alguien se retira o cae?
    const broken = (s: SideState) => points(s.units) <= 0 || s.morale < COMBAT.retreatMorale;
    const ab = broken(att);
    const db = broken(def);
    if (ab && db) {
      winner = "empate";
      reason = "Ambos lados se retiran a la vez";
      att.retreated = points(att.units) > 0;
      def.retreated = points(def.units) > 0;
      break;
    }
    if (ab || db) {
      const loser = ab ? att : def;
      winner = ab ? "defensor" : "atacante";
      if (points(loser.units) <= 0) {
        reason = `${loser.input.name} pierde todas sus naves de combate`;
      } else {
        reason = `${loser.input.name} se retira (moral ${round2(loser.morale)})`;
        loser.retreated = true;
        pursue(rng, loser, enemyOf(loser));
      }
      break;
    }
  }

  return {
    winner, reason, roundsFought: fought, rounds,
    atacante: summarize(att, winner === "defensor"),
    defensor: summarize(def, winner === "atacante"),
    debris: debris([att, def]),
  };
}

function avgPilot(s: SideState): number {
  const alive = s.units.filter((u) => active(u) && u.cls.combatant);
  if (alive.length === 0) return 0;
  return alive.reduce((a, u) => a + u.ep, 0) / alive.length;
}

/** Persecución de la flota que se retira. */
function pursue(rng: Rng, loser: SideState, winner: SideState) {
  const pursuers = winner.units.filter((u) => active(u) && u.cls.combatant && !u.cls.immobile);
  if (pursuers.length === 0) return;
  const fastest = Math.max(...pursuers.map((u) => u.cls.speed));
  for (const u of loser.units) {
    if (u.dead || u.lostInRetreat || u.cls.immobile) continue; // las defensas no huyen ni se persiguen
    if (u.disabled) {
      u.lostInRetreat = true; // las inutilizadas no pueden huir
      continue;
    }
    const nc = loser.fleets[u.fleet]!.nc;
    const p = clamp(
      COMBAT.pursuitBase +
        COMBAT.pursuitDamage * (1 - u.hull / u.maxHull) +
        (u.cls.speed < fastest ? COMBAT.pursuitSlower : 0) -
        COMBAT.pursuitPerCommanderLevel * nc,
      0,
      COMBAT.pursuitMax,
    );
    if (rng.chance(p)) u.lostInRetreat = true;
  }
}

function summarize(s: SideState, lostTheField: boolean): SideResult {
  const byClass: Record<string, ClassLosses> = {};
  const damaged: SideResult["damaged"] = [];
  for (const u of s.units) {
    const c = (byClass[u.cls.id] ??= { destroyed: 0, disabled: 0, lostInRetreat: 0, survived: 0 });
    if (u.dead) c.destroyed++;
    else if (u.lostInRetreat) c.lostInRetreat++;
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
    fleetUsed: s.fleets.map((f) => ({ supply: { ...f.used }, special: f.specialUsed })),
    fire: Object.fromEntries(
      Object.entries(s.fire).map(([f, v]) => [f, { shots: v!.shots, hits: v!.hits, shield: Math.round(v!.shield), hull: Math.round(v!.hull) }]),
    ),
  };
}

function debris(sides: readonly SideState[]) {
  let ferrita = 0;
  let silicio = 0;
  for (const s of sides)
    for (const u of s.units)
      if ((u.dead || u.lostInRetreat) && !u.cls.immobile) {
        ferrita += u.cls.cost.ferrita * COMBAT.debrisFraction;
        silicio += u.cls.cost.silicio * COMBAT.debrisFraction;
      }
  return { ferrita: Math.round(ferrita), silicio: Math.round(silicio) };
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
