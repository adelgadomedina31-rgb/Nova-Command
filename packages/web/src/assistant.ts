/**
 * Fase 10 · Asistente del compositor de misiones (cálculos puros, sin React):
 *  - cisternas: cuántas hacen falta para ir, volver y llevar reserva de combate;
 *  - cazas: cuántos caben en los hangares de la flota (viajan gratis);
 *  - munición: qué munición especial rinde más contra lo que sabes del enemigo.
 * Probado en web/test/asistente.test.ts.
 */
import {
  AMMO_TYPES, SHIP_CLASSES, hangarOf, hullClassOf, planMission,
  type GameState, type MissionKind, type MissionTarget, type FleetOrders,
} from "@nova/engine";

type Ships = Record<string, number>;

const add = (a: Ships, b: Ships): Ships => {
  const out = { ...a };
  for (const [id, n] of Object.entries(b)) if (n > 0) out[id] = (out[id] ?? 0) + n;
  return out;
};

/** Naves que llevan hélix de carga (cisternas), de más capacidad a menos. */
export const tankerIds = (ids: string[]) =>
  ids.filter((id) => (SHIP_CLASSES[id]?.logistics?.fuel ?? 0) > 0).sort((a, b) => (SHIP_CLASSES[b]!.logistics!.fuel ?? 0) - (SHIP_CLASSES[a]!.logistics!.fuel ?? 0));

export interface TankerAdvice {
  /** Cisternas que añadir (además de las que ya van). */
  add: Ships;
  /** Hélix que falta en los tanques para ida, vuelta y reserva (0 = va sobrada). */
  short: number;
  /** Con lo que hay libre no alcanza. */
  notEnough: boolean;
  /** Ya va bien: no hace falta nada. */
  fine: boolean;
  /** El plan falla por otra cosa (no por el hélix): las cisternas no lo arreglan. */
  blocked?: string;
}

/**
 * Cisternas para el viaje: añade de una en una (las de más capacidad primero)
 * hasta que los tanques lleven la ida, la vuelta y la reserva para maniobrar.
 */
export function suggestTankers(game: GameState, planetId: string, kind: MissionKind, target: MissionTarget, ships: Ships, free: Ships, orders: FleetOrders = {}): TankerAdvice {
  const need = (s: Ships) => {
    const r = planMission(game, planetId, kind, target, s, { ...orders, fuel: undefined });
    if (r.ok) return { ok: true, short: Math.max(0, r.value.fuelNeed + r.value.combatReserve - r.value.tank) };
    // Solo seguimos si lo que falla es el hélix (demasiado lejos o no llega).
    return { ok: false, short: /hélix|lejos|llega/i.test(r.reason) ? Infinity : -1, reason: r.reason };
  };
  const base = need(ships);
  if (base.short === -1) return { add: {}, short: 0, notEnough: false, fine: false, blocked: "reason" in base ? base.reason : undefined };
  if (base.ok && base.short <= 0) return { add: {}, short: 0, notEnough: false, fine: true };
  const pool = { ...free };
  for (const [id, n] of Object.entries(ships)) pool[id] = Math.max(0, (pool[id] ?? 0) - n);
  const kinds = tankerIds(Object.keys(pool));
  const extra: Ships = {};
  let cur = base;
  for (let i = 0; i < 500 && (!cur.ok || cur.short > 0); i++) {
    const id = kinds.find((k) => (pool[k] ?? 0) > 0);
    if (!id) break;
    pool[id]!--;
    extra[id] = (extra[id] ?? 0) + 1;
    cur = need(add(ships, extra));
  }
  const done = cur.ok && cur.short <= 0;
  return { add: extra, short: cur.ok ? cur.short : Infinity, notEnough: !done, fine: false };
}

/** Plazas de hangar libres en la flota (los cazas que caben viajan a bordo sin gastar hélix). */
export function hangarRoom(ships: Ships): { bays: number; fighters: number; room: number } {
  let bays = 0;
  let fighters = 0;
  for (const [id, n] of Object.entries(ships)) {
    if (n <= 0) continue;
    bays += n * hangarOf(id);
    if (SHIP_CLASSES[id]?.tags.includes("caza")) fighters += n;
  }
  return { bays, fighters, room: Math.max(0, bays - fighters) };
}

/** Cazas libres que embarcar hasta llenar los hangares (primero los que más gastan en viaje). */
export function suggestFighters(ships: Ships, free: Ships): Ships {
  let { room } = hangarRoom(ships);
  const out: Ships = {};
  const cand = Object.keys(free)
    .filter((id) => SHIP_CLASSES[id]?.tags.includes("caza") && (free[id] ?? 0) - (ships[id] ?? 0) > 0)
    .sort((a, b) => (SHIP_CLASSES[b]!.fuel ?? 0) - (SHIP_CLASSES[a]!.fuel ?? 0));
  for (const id of cand) {
    if (room <= 0) break;
    const k = Math.min(room, (free[id] ?? 0) - (ships[id] ?? 0));
    if (k > 0) { out[id] = k; room -= k; }
  }
  return out;
}

/** Perfil del enemigo por valor: parte pequeña (cazas y S), pesada (L, XL y defensas) y lo que pesan sus escudos. */
export interface EnemyProfile { small: number; heavy: number; shield: number; known: boolean }

export function enemyProfile(ships: Ships = {}, defenses: Ships = {}): EnemyProfile {
  let tot = 0, small = 0, heavy = 0, sh = 0, hp = 0;
  for (const [id, n] of [...Object.entries(ships), ...Object.entries(defenses)]) {
    const c = SHIP_CLASSES[id];
    if (!c || n <= 0) continue;
    const v = n * (c.cost.ferrita + c.cost.silicio + c.cost.helio3);
    tot += v;
    const hc = hullClassOf(c);
    if (c.tags.includes("caza") || hc === "S") small += v;
    else if (c.immobile || hc === "L" || hc === "XL") heavy += v;
    sh += n * c.shield;
    hp += n * (c.shield + c.hull);
  }
  if (tot <= 0) return { small: 0.33, heavy: 0.33, shield: 0.3, known: false };
  return { small: small / tot, heavy: heavy / tot, shield: hp > 0 ? sh / hp : 0, known: true };
}

/**
 * Lo que rinde una munición contra un perfil (más es mejor). Contra lo
 * pequeño cuenta la puntería; contra lo pesado, la penetración y el blindaje;
 * contra escudos, el extra a escudos.
 */
export function ammoScore(type: string, p: EnemyProfile): number {
  const a = AMMO_TYPES[type];
  if (!a) return 0;
  const mid = Math.max(0, 1 - p.small - p.heavy);
  // Contra blancos esquivos la puntería vale mucho: su acierto base es bajo (≈25–30 %), así que +0,1 es ≈ +40 %.
  const vsSmall = a.damage * (1 + 4 * a.accuracy);
  const vsHeavy = a.damage * (1 + a.penetration) * (a.armorPen ?? 1) * (1 + a.accuracy * 0.5);
  const vsMid = a.damage * (1 + a.accuracy) * (1 + a.penetration * 0.5);
  const shieldK = 1 + ((a.vsShield ?? 1) - 1) * p.shield + ((a.vsHull ?? 1) - 1) * (1 - p.shield);
  return (p.small * vsSmall + p.heavy * vsHeavy + mid * vsMid) * shieldK;
}

/**
 * Reparto de la munición especial de un hueco: la mejor contra lo pequeño y la
 * mejor contra lo pesado, en proporción a lo que trae el enemigo (en combate,
 * cada arma dispara con la que más daño hace a su blanco).
 * `max(type)` = cuántas se pueden llevar de ese tipo; `room` = lo que cabe en el hueco.
 */
export function bestMix(types: string[], p: EnemyProfile, room: number, max: (t: string) => number): Record<string, number> {
  const usable = types.filter((t) => max(t) > 0);
  if (usable.length === 0 || room <= 0) return {};
  const forSmall = { ...p, small: 1, heavy: 0 };
  const forHeavy = { ...p, small: 0, heavy: 1 };
  const best = (q: EnemyProfile) => [...usable].sort((a, b) => ammoScore(b, q) - ammoScore(a, q))[0]!;
  const a = best(forSmall);
  const b = best(forHeavy);
  const share = a === b ? 1 : Math.max(0.15, Math.min(0.85, p.small / Math.max(0.01, p.small + p.heavy)));
  const out: Record<string, number> = {};
  const na = Math.min(max(a), Math.round(room * share));
  if (na > 0) out[a] = na;
  if (b !== a) {
    const nb = Math.min(max(b), room - na);
    if (nb > 0) out[b] = nb;
  }
  // Lo que sobre (por falta de existencias) se llena con la siguiente mejor para la mezcla.
  let left = room - Object.values(out).reduce((x, n) => x + n, 0);
  for (const t of [...usable].sort((x, y) => ammoScore(y, p) - ammoScore(x, p))) {
    if (left <= 0) break;
    const k = Math.min(left, max(t) - (out[t] ?? 0));
    if (k > 0) { out[t] = (out[t] ?? 0) + k; left -= k; }
  }
  return out;
}
