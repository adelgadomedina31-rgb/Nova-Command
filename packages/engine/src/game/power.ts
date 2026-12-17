/**
 * Fase 5b · Nivel de poder, Gloria y reglas de ataque entre jugadores.
 *
 * - Poder = Base + Fuerza, con decimales, como el MMR de un juego de
 *   estrategia pero medido por lo que tienes:
 *   · Base (capacidad de amenazar): era del Alto Mando, tecnologías,
 *     edificios y asentamientos. Solo baja si pierdes edificios o colonias.
 *   · Fuerza: valor de combate de tu flota y tus defensas (coste, calidad por
 *     tecnología), con rendimientos decrecientes (doble flota ≠ doble poder).
 *   El poder recordado sube al momento y baja como mucho un 3 % al día, para
 *   que nadie esconda o venda la flota y baje de nivel a propósito.
 * - Gloria: aparte del poder, sube al vencer a jugadores y baja al perder
 *   (más si el rival era más fuerte). No decide a quién puedes atacar.
 * - Reglas de ataque (para el multijugador): solo contra quien tenga al menos
 *   el 50 % de tu poder (hacia arriba, siempre), protección de novato,
 *   venganza de 24 h, inactivos y capital que no se conquista.
 * - Piratas: su poder es SOLO la fuerza de sus flotas y defensas (sus
 *   edificios no cuentan); se compara con la fuerza de tu flota y defensas.
 * - Mundos NPC: son planetas, así que su poder es como el tuyo (base por su
 *   nivel más la fuerza de su guarnición) y se compara con tu poder.
 */
import { SHIP_CLASSES } from "../data/ships";
import { COMMAND } from "../data/capital";
import { homePlanet, type GameState, type Planet, type PirateNest } from "./state";
import { playerBonus } from "./fleet";
import type { NpcWorld } from "../data/world";
import type { TechId } from "../data/research";

const DAY = 86_400_000;

export const POWER = {
  start: 100,
  /** Base: puntos por nivel de Alto Mando (lineal + cuadrático). */
  eraLinear: 12,
  eraSquare: 3,
  /** Base: puntos por nivel de tecnología y por nivel de edificio. */
  perTech: 0.8,
  perBuilding: 0.1,
  /** Base: por cada punto de mando que ocupan tus asentamientos. */
  perCommandPoint: 2,
  /** Fuerza = scale · log2(1 + valor / pivot); el valor es el coste en miles, por la calidad. */
  forceScale: 80,
  forcePivot: 50,
  /** Las defensas cuentan menos que las naves (no se mueven). */
  defenseWeight: 0.6,
  /** Lo más que baja al día el poder recordado. */
  decayPerDay: 0.03,
};

/** Valor de combate (coste en miles) de unas naves y defensas, sin calidad. */
export function forceValue(ships: Record<string, number>, defenses: Record<string, number> = {}): number {
  let v = 0;
  const add = (id: string, n: number, w: number) => {
    const c = SHIP_CLASSES[id];
    if (!c || n <= 0) return;
    if (!c.combatant && !c.immobile) return; // naves civiles: no amenazan
    if (c.energyOut) return; // satélites solares
    v += ((c.cost.ferrita + c.cost.silicio + c.cost.helio3) / 1000) * n * w;
  };
  for (const [id, n] of Object.entries(ships)) add(id, n, SHIP_CLASSES[id]?.immobile ? POWER.defenseWeight : 1);
  for (const [id, n] of Object.entries(defenses)) add(id, n, POWER.defenseWeight);
  return v;
}

/** Calidad de una flota por las tecnologías de combate (daño, escudo y casco). */
export function qualityOf(research: Partial<Record<TechId, number>>): number {
  const b = playerBonus(research as Record<TechId, number>);
  const dmg = Object.values(b.damage ?? {}).reduce((a, x) => a + (x ?? 0), 0) / 4;
  return (1 + dmg) * (1 + (b.shield ?? 0)) * (1 + (b.hull ?? 0));
}

/** Puntos de Fuerza de un valor de combate. */
export const forcePoints = (value: number) => POWER.forceScale * Math.log2(1 + Math.max(0, value) / POWER.forcePivot);

export interface PowerBreakdown {
  base: number;
  force: number;
  total: number;
  /** Detalle de la base. */
  era: number;
  tech: number;
  buildings: number;
  settlements: number;
  /** Valor de combate (miles de recursos por la calidad). */
  value: number;
}

const own = (state: GameState) => state.planets.filter((p) => !p.owner || p.owner === state.player.id);

/** Naves y defensas de un asentamiento. */
function planetForce(p: Planet): number {
  const ships: Record<string, number> = { ...p.ships };
  for (const d of p.damaged ?? []) ships[d.id] = (ships[d.id] ?? 0) + 1;
  return forceValue(ships, p.defenses ?? {});
}

/** Poder actual del jugador (sin la memoria). */
export function powerNow(state: GameState): PowerBreakdown {
  const am = homePlanet(state).buildings.alto_mando ?? 0;
  const era = POWER.eraLinear * am + POWER.eraSquare * am * am;
  const tech = POWER.perTech * Object.values(state.research).reduce((a, n) => a + (n ?? 0), 0);
  let levels = 0;
  let command = 0;
  let value = 0;
  for (const p of own(state)) {
    for (const [id, n] of Object.entries(p.buildings)) if (id !== "alto_mando") levels += n ?? 0;
    if (p.id !== state.homeId) command += COMMAND.cost[p.kind ?? "planeta"] ?? 0;
    value += planetForce(p);
  }
  for (const m of state.missions) {
    if (m.owner && m.owner !== state.player.id) continue;
    const ships: Record<string, number> = { ...m.ships };
    for (const d of m.damaged ?? []) ships[d.id] = (ships[d.id] ?? 0) + 1;
    value += forceValue(ships);
  }
  value *= qualityOf(state.research);
  const buildings = POWER.perBuilding * levels;
  const settlements = POWER.perCommandPoint * command;
  const base = POWER.start + era + tech + buildings + settlements;
  const force = forcePoints(value);
  return { base, force, total: base + force, era, tech, buildings, settlements, value };
}

/** Poder recordado en `t`: el actual o, si bajó, el pico que se va desgastando (−3 % al día). */
export function rememberedPower(state: GameState, t = state.now): number {
  const now = powerNow(state).total;
  const m = state.power;
  if (!m) return now;
  const days = Math.max(0, t - m.at) / DAY;
  return Math.max(now, m.peak * (1 - POWER.decayPerDay) ** days);
}

/** Actualiza la memoria del poder (se llama al avanzar la partida). */
export function updatePower(state: GameState, t = state.now) {
  state.power = { peak: Math.round(rememberedPower(state, t) * 10) / 10, at: t };
}

/** Poder del jugador para todo lo que se compara (reglas de ataque, piratas): el recordado. */
export const playerPower = (state: GameState) => rememberedPower(state);

/** Poder con un decimal, como se muestra ("283,4"). */
export const powerText = (x: number) => x.toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// ───────────────────────────── Rangos ─────────────────────────────

export const POWER_TIERS: { min: number; name: string }[] = [
  { min: 0, name: "Cadete" },
  { min: 150, name: "Alférez" },
  { min: 220, name: "Teniente" },
  { min: 320, name: "Capitán" },
  { min: 450, name: "Comandante" },
  { min: 600, name: "Comodoro" },
  { min: 800, name: "Contraalmirante" },
  { min: 1050, name: "Vicealmirante" },
  { min: 1350, name: "Almirante" },
  { min: 1700, name: "Gran Almirante" },
];
export const powerTier = (x: number) => [...POWER_TIERS].reverse().find((t) => x >= t.min)!.name;

// ───────────────────────────── Piratas y NPC ─────────────────────────────

/**
 * Poder de un nido pirata: solo sus flotas y defensas (sus edificios no
 * cuentan). Está en la escala de la Fuerza: se compara con `playerForce`.
 */
export function nestPower(n: Pick<PirateNest, "ships" | "defenses">): number {
  return forcePoints(forceValue(n.ships, n.defenses));
}

/** Poder de un mundo NPC. */
export function worldPower(w: Pick<NpcWorld, "level" | "ships" | "defenses">): number {
  return POWER.start + 30 * w.level + forcePoints(forceValue(w.ships, w.defenses));
}

/** Poder de una flota suelta (incursión, patrulla): la base mínima más su fuerza. */
export const fleetPower = (ships: Record<string, number>) => POWER.start + forcePoints(forceValue(ships));

export const NPC_POWER = {
  /** Una incursión no supera esta parte de tu poder: si el nido es mucho más fuerte, manda una patrulla. */
  raidCap: 1.5,
  /** Un nido por debajo de esta parte de tu poder sigue creciendo aunque haya pasado su tope normal. */
  catchUp: 0.8,
  /** Un nido o mundo NPC por encima de esta parte de tu poder deja de crecer (salvo los nidos de nivel máximo, la élite). */
  stopAbove: 1.2,
  /** Flotas piratas de los sucesos (patrullas, piratas de ruta, bloqueos): su fuerza, entre estas partes de la tuya. */
  fleetMin: 0.6,
  fleetMax: 1.1,
  /** Jefes de élite: por encima de ti. */
  eliteMin: 1.0,
  eliteMax: 1.4,
  /** Lo más que se encoge o crece una flota de suceso respecto a la de serie (los novatos ven las de siempre). */
  shrinkMin: 0.5,
  growMax: 100,
  /** Mundo NPC por debajo de esta parte de tu poder: refuerza su guarnición un poco en cada subida. */
  worldReinforce: 1.15,
  /** Recompensa por vencer a un rival: × su poder / el tuyo, entre estos límites. */
  rewardMin: 0.5,
  rewardMax: 2,
};

/** Fuerza (sin la base) del jugador, con la memoria: la que se compara con flotas sueltas. */
export function playerForce(state: GameState): number {
  const now = powerNow(state);
  return Math.max(0, rememberedPower(state) - now.base);
}

/** Fuerza de unas naves sueltas. */
export const shipsForce = (ships: Record<string, number>) => forcePoints(forceValue(ships));

/**
 * Escala unas naves (mismas proporciones) para que su fuerza sea `targetForce`,
 * sin encogerlas por debajo de `shrinkMin` ni crecer más de `growMax`.
 */
export function fitFleet(ships: Record<string, number>, targetForce: number): Record<string, number> {
  const v = forceValue(ships);
  if (v <= 0) return ships;
  const want = POWER.forcePivot * (2 ** (Math.max(0, targetForce) / POWER.forceScale) - 1);
  const k = Math.min(NPC_POWER.growMax, Math.max(NPC_POWER.shrinkMin, want / v));
  const out: Record<string, number> = {};
  for (const [id, n] of Object.entries(ships)) {
    const m = Math.max(SHIP_CLASSES[id]?.combatant ? 0 : n, Math.round(n * k));
    if (m > 0) out[id] = m;
  }
  return Object.keys(out).length > 0 ? out : ships;
}

/** Cómo se compara una fuerza o un poder con el tuyo (1 = igual). */
export type Rel = "mucho_mas_debil" | "mas_debil" | "parejo" | "mas_fuerte" | "mucho_mas_fuerte";
export const REL_TEXT: Record<Rel, string> = {
  mucho_mas_debil: "Mucho más débil que tú",
  mas_debil: "Más débil que tú",
  parejo: "Parejo contigo",
  mas_fuerte: "Más fuerte que tú",
  mucho_mas_fuerte: "Mucho más fuerte que tú",
};
export const relOf = (ratio: number): Rel =>
  ratio < 0.5 ? "mucho_mas_debil" : ratio < 0.85 ? "mas_debil" : ratio <= 1.15 ? "parejo" : ratio <= 1.6 ? "mas_fuerte" : "mucho_mas_fuerte";

/** Flota suelta frente a ti: su fuerza entre la de toda tu flota y defensas. */
export const fleetRatio = (state: GameState, ships: Record<string, number>) => shipsForce(ships) / Math.max(1, playerForce(state));
/** Nido, mundo o civilización frente a ti: poder total contra poder total. */
export const powerRatio = (state: GameState, power: number) => power / Math.max(1, playerPower(state));

/** Recompensa por el poder relativo (×0,5 a ×2). */
export const rewardForRatio = (ratio: number) => Math.min(NPC_POWER.rewardMax, Math.max(NPC_POWER.rewardMin, ratio));

/** Recorta unas naves para que su poder no pase de `maxPower` (mismas proporciones). */
export function capFleet(ships: Record<string, number>, maxPower: number): Record<string, number> {
  if (fleetPower(ships) <= maxPower) return ships;
  let k = 1;
  let out = ships;
  for (let i = 0; i < 40 && fleetPower(out) > maxPower; i++) {
    k *= 0.85;
    out = {};
    for (const [id, n] of Object.entries(ships)) {
      const m = Math.floor(n * k);
      if (m > 0) out[id] = m;
    }
  }
  return out;
}

/** Multiplicador de recompensa por el poder del rival frente al tuyo. */
export function rewardFactor(state: GameState, rivalPower: number): number {
  const me = Math.max(1, playerPower(state));
  return Math.min(NPC_POWER.rewardMax, Math.max(NPC_POWER.rewardMin, rivalPower / me));
}

/** Nido frente a ti: su poder (flotas y defensas) entre tu fuerza (flota y defensas). */
export const nestRatio = (state: GameState, n: Pick<PirateNest, "ships" | "defenses">) => nestPower(n) / Math.max(1, playerForce(state));

/** Multiplicador de recompensa de un nido (×0,5 a ×2). */
export const nestRewardFactor = (state: GameState, n: Pick<PirateNest, "ships" | "defenses">) => rewardForRatio(nestRatio(state, n));

// ───────────────────────────── Gloria ─────────────────────────────

export const GLORY = { start: 1000, k: 32 };

/** Gloria tras una batalla entre jugadores (Elo; vencer a alguien con más poder da más). */
export function gloryAfter(winner: { glory: number; power: number }, loser: { glory: number; power: number }): { winner: number; loser: number } {
  const expected = 1 / (1 + 10 ** ((loser.glory - winner.glory) / 400));
  const weight = Math.min(2, Math.max(0.5, loser.power / Math.max(1, winner.power)));
  const delta = GLORY.k * (1 - expected) * weight;
  return { winner: winner.glory + delta, loser: Math.max(0, loser.glory - delta) };
}

// ───────────────────────────── Reglas de ataque entre jugadores ─────────────────────────────

export const PVP = {
  /** Solo puedes atacar a quien tenga al menos esta parte de tu poder. */
  minRatio: 0.5,
  /** Protección de novato: poder por debajo de esto o los primeros días. */
  noviceBelow: 150,
  noviceDays: 5,
  /** Venganza: horas para responder a quien te atacó, aunque esté fuera de tu rango. */
  revengeH: 24,
  /** Inactivos: días sin entrar y la parte de tu poder que basta para atacarlos. */
  inactiveDays: 14,
  inactiveRatio: 0.25,
};

/** Lo que las reglas necesitan saber de cada jugador. */
export interface Contender {
  id: string;
  power: number;
  /** Cuándo empezó la partida y cuándo entró por última vez (ms). */
  startedAt: number;
  lastActiveAt: number;
  /** Cuándo atacó por última vez a cada jugador (id → ms). */
  attackedAt?: Record<string, number>;
}

export type AttackCheck = { ok: true; why: string } | { ok: false; reason: string };

const isNovice = (c: Contender, now: number) => c.power < PVP.noviceBelow || now - c.startedAt < PVP.noviceDays * DAY;

/** ¿Puede `att` atacar a `def`? Función pura: la usará el servidor del multijugador. */
export function canAttackPlayer(att: Contender, def: Contender, now: number): AttackCheck {
  if (att.id === def.id) return { ok: false, reason: "No puedes atacarte a ti mismo" };
  const revenge = (def.attackedAt?.[att.id] ?? -Infinity) >= now - PVP.revengeH * 3_600_000;
  if (revenge) return { ok: true, why: "Venganza: te atacó hace menos de 24 h" };
  if (isNovice(def, now)) return { ok: false, reason: "Está bajo protección de novato" };
  if (isNovice(att, now)) return { ok: false, reason: "Con protección de novato solo puedes luchar contra piratas y NPC" };
  if (def.power >= att.power) return { ok: true, why: "Es igual o más fuerte que tú" };
  if (def.power >= att.power * PVP.minRatio) return { ok: true, why: "Está en tu rango de poder" };
  const inactive = now - def.lastActiveAt >= PVP.inactiveDays * DAY;
  if (inactive && def.power >= att.power * PVP.inactiveRatio) return { ok: true, why: "Lleva más de 14 días inactivo" };
  return { ok: false, reason: `Es demasiado débil para ti: necesitas que tenga al menos el ${Math.round(PVP.minRatio * 100)} % de tu poder` };
}

/** La capital no se puede conquistar (solo saquear o bombardear). */
export const conquerable = (state: GameState, p: Planet) => p.id !== state.homeId;

/** Datos del jugador de esta partida para las reglas de ataque. */
export function contenderOf(state: GameState): Contender {
  return { id: state.player.id, power: playerPower(state), startedAt: state.createdAt, lastActiveAt: state.actedAt ?? state.now };
}

// ───────────────────────────── Lo que ves del poder ajeno ─────────────────────────────

/**
 * Poder o fuerza de algo del mapa tal y como lo ves. Las flotas sueltas (sin
 * base) se miden por su Fuerza frente a la tuya; nidos y mundos, por su Poder
 * frente al tuyo. `approx`: tus Sensores solo dan una estimación.
 */
export interface PowerSeen {
  /** poder: planetas (base + fuerza); pirata: solo flotas y defensas; fuerza: una flota suelta. */
  kind: "poder" | "fuerza" | "pirata";
  value: number;
  /** Tu poder o tu fuerza, para comparar. */
  mine: number;
  rel: Rel;
  approx?: boolean;
  /**
   * Fase 8: lo que cuestan sus naves y defensas (en recursos). La fuerza es
   * logarítmica (cada +80 es el doble de flota), así que una flota enorme
   * puede marcar un número que parece pequeño: esto lo pone en contexto.
   */
  worth?: number;
}

const seen = (kind: PowerSeen["kind"], value: number, mine: number, approx = false, worth?: number): PowerSeen => ({
  kind, value: approx ? Math.round(value / 10) * 10 : value, mine, rel: relOf(value / Math.max(1, mine)), ...(approx ? { approx } : {}),
  ...(worth !== undefined && worth > 0 ? { worth: approx ? Math.round(worth / 1e5) * 1e5 : Math.round(worth) } : {}),
});

/** Fase 8: cuánto más (×) es una fuerza que otra: cada `forceScale` puntos, el doble. */
export const forceTimes = (a: number, b: number) => 2 ** ((a - b) / POWER.forceScale);

/** Una flota cuyas naves conoces. */
export const seenFleet = (state: GameState, ships: Record<string, number>, approx = false): PowerSeen =>
  seen("fuerza", shipsForce(ships), playerForce(state), approx, forceValue(ships) * 1000);

/**
 * Un nido: su poder (flotas y defensas) frente a tu fuerza. Si una sonda lo
 * espió, el de lo que vio; si no, una estimación (≈) por los rumores.
 */
export function seenNest(state: GameState, n: PirateNest): PowerSeen {
  const mine = playerForce(state);
  if (n.intel) return seen("pirata", nestPower(n.intel), mine, false, forceValue(n.intel.ships, n.intel.defenses) * 1000);
  return seen("pirata", nestPower(n), mine, true, forceValue(n.ships, n.defenses) * 1000);
}

/** Un mundo NPC (su guarnición está a la vista). */
export const seenWorld = (state: GameState, w: Pick<NpcWorld, "level" | "ships" | "defenses">): PowerSeen =>
  seen("poder", worldPower(w), playerPower(state));

/** Una incursión: con Sensores 4 exacta; con 2 o 3, aproximada; con menos, nada. */
export function seenRaid(state: GameState, r: { ships: Record<string, number>; intelLevel?: number }): PowerSeen | null {
  const lvl = r.intelLevel ?? 0;
  if (lvl < 2) return null;
  return seenFleet(state, r.ships, lvl < 4);
}
