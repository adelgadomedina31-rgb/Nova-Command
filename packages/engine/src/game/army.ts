/**
 * Ejército con calidad (fase 4): oficiales de la Academia espacial,
 * tripulaciones con estrellas, entrenamiento y munición especial.
 *
 * - Los oficiales tienen nivel 1 a 10 con 6 estrellas por nivel (misma curva
 *   que los pilotos). Mandan la flota en la que van: su nivel es Nc en las
 *   fórmulas de combate (bono de daño, límite de mando, moral, retirada).
 * - Cada clase de nave de un planeta tiene una tripulación con experiencia
 *   (nivel 0 Recluta a 5 As). Sube con batallas y, hasta Experimentado, con la
 *   academia. Las naves nuevas la diluyen y, si se pierden todas, vuelve a 0.
 * - La academia entrena oficiales hasta su nivel ÷ 2 (máx. 4) y pilotos hasta
 *   Experimentado; lo demás solo se gana combatiendo.
 */
import { RESOURCES, type Resources } from "../data/buildings";
import { AMMO_BY_TYPE, AMMO_LOT, BASIC_AMMO, MAGAZINE_PER_LEVEL, SUPPLY_DEPOT } from "../data/ammo";
import { AMMO_TYPES, ammoFamilies } from "../data/damage";
import { SIZES, SUPPLY_IDS, emptySupplies, familyOf, sizeOf, supplyOf, usesAmmoFamily, type SupplyId, type Supplies } from "../data/weapons";
import { SHIP_CLASSES } from "../data/ships";
import { PRODUCTION_BY_ID, isAmmoLot } from "../data/production";
import { TECHS, type TechId } from "../data/research";
import { OFFICER_MAX_LEVEL, PILOT_MAX_LEVEL, PILOT_RANKS, academyCap, addXp, effectiveLevel, officerRank, xpForLevel, type Experience } from "../experience";
import { createRng } from "../rng";
import { getPlanet, homePlanet, pushLog, type AcademyItem, type GameState, type Officer, type Planet } from "./state";
import { allocate, nextPrio, reprioritize } from "./orders";
import { batteriesOf, batteryCapacity } from "./economy";
import { addStock } from "./industry";
import { BATTERY, VAULT } from "../data/goods";
import { biomeSpeed } from "./capital";

const HOUR = 3_600_000;

export type ArmyCheck<T = undefined> = ({ ok: true } & (T extends undefined ? object : { value: T })) | { ok: false; reason: string };

// ───────────────────────────── Experiencia ─────────────────────────────

/** XP total para llegar al nivel `level` (0 estrellas). */
export function xpToReach(level: number): number {
  let t = 0;
  for (let l = 0; l < level; l++) t += xpForLevel(l);
  return t;
}

/** Nivel y estrellas a partir de la XP total. */
export function experienceOf(totalXp: number, maxLevel: number): Experience {
  return addXp({ level: 0, stars: 0, xp: 0 }, Math.max(0, totalXp), maxLevel);
}

/** Tripulación de una clase en un planeta. */
export function crewOf(p: Planet, classId: string): Experience {
  return experienceOf(p.crews?.[classId] ?? 0, PILOT_MAX_LEVEL);
}

export const crewRank = (e: Experience) => PILOT_RANKS[Math.min(PILOT_RANKS.length - 1, e.level)]!;

export function officerExp(o: Officer): Experience {
  return experienceOf(o.xp, OFFICER_MAX_LEVEL);
}

export const officerTitle = (o: Officer) => officerRank(officerExp(o).level);

/** Nc en las fórmulas: nivel + estrellas ÷ 6. */
export const officerNc = (o: Officer | undefined) => (o ? effectiveLevel(officerExp(o)) : 0);

/** XP que da una batalla a las tripulaciones y al oficial del jugador. */
export const BATTLE_XP = { base: 1500, minRatio: 0.25, maxRatio: 4, victoria: 1, empate: 0.6, derrota: 0.35 };

export function battleXp(ownPoints: number, enemyPoints: number, outcome: "victoria" | "empate" | "derrota"): number {
  if (ownPoints <= 0 || enemyPoints <= 0) return 0;
  const ratio = Math.min(BATTLE_XP.maxRatio, Math.max(BATTLE_XP.minRatio, enemyPoints / ownPoints));
  return Math.round(BATTLE_XP.base * ratio * BATTLE_XP[outcome]);
}

/** Naves de una clase de un planeta (atracadas, dañadas, reparándose y en misión). */
export function classCount(state: GameState, p: Planet, classId: string): number {
  let n = (p.ships[classId] ?? 0) + p.damaged.filter((d) => d.id === classId).length;
  for (const q of Object.values(p.production)) for (const it of q) if (it.kind === "reparacion" && it.unitId === classId) n += it.count - it.done;
  for (const m of state.missions) if (m.planetId === p.id) n += (m.ships[classId] ?? 0) + m.damaged.filter((d) => d.id === classId).length;
  return n;
}

/** Una nave nueva entra en el grupo: la experiencia se reparte entre todos. */
export function diluteCrew(state: GameState, p: Planet, classId: string, added: number) {
  if (!p.crews) p.crews = {};
  const have = classCount(state, p, classId);
  const xp = p.crews[classId] ?? 0;
  if (xp <= 0) return;
  const next = have <= 0 ? 0 : (xp * have) / (have + added);
  if (next <= 0) delete p.crews[classId];
  else p.crews[classId] = next;
}

/** Suma experiencia a una tripulación y avisa si sube de nivel. */
export function giveCrewXp(state: GameState, p: Planet, classId: string, xp: number, at: number) {
  if (xp <= 0 || !SHIP_CLASSES[classId] || SHIP_CLASSES[classId]!.immobile) return;
  const before = crewOf(p, classId).level;
  p.crews[classId] = (p.crews[classId] ?? 0) + xp;
  const after = crewOf(p, classId).level;
  if (after > before) pushLog(state, { at, type: "tripulacion_sube", planetId: p.id, classId, level: after });
}

export function giveOfficerXp(state: GameState, o: Officer, xp: number, at: number) {
  const before = officerExp(o).level;
  o.xp += xp;
  const after = officerExp(o).level;
  if (after > before) pushLog(state, { at, type: "oficial_asciende", officerId: o.id, name: o.name, level: after });
}

// ───────────────────────────── Oficiales ─────────────────────────────

export const OFFICERS = {
  recruitCost: { ferrita: 2000, silicio: 2000, helio3: 1000 } as Resources,
  recruitCredits: 300,
  /** Probabilidad de que el oficial se pierda (muerto o capturado) si cae toda su flota. */
  lossChance: 0.5,
  /** Horas de un curso por nivel de destino, antes de la velocidad del universo. */
  courseHoursPerLevel: 6,
  /** Horas de entrenamiento de tripulación por nivel de destino. */
  crewHoursPerLevel: 4,
  maxQueue: 3,
};

const FIRST = ["Ada", "Bruno", "Celia", "Darío", "Elena", "Fabio", "Gala", "Hugo", "Iris", "Jaime", "Lara", "Marco", "Nora", "Óscar", "Paula", "Rafael", "Sara", "Tomás", "Úrsula", "Víctor", "Yara", "Zoe"];
const LAST = ["Vega", "Orión", "Castro", "Navarro", "Rigel", "Solís", "Ibarra", "Altair", "Montes", "Quiroga", "Serrano", "Deneb", "Lobo", "Rivas", "Cárdenas", "Moreno"];
export const OFFICER_TRAITS = ["Maestro de emboscadas", "Logista", "Inquebrantable", "Tirador", "Prudente", "Audaz", "Veterano de frontera", "Táctico"];

/** Oficiales que se pueden tener a la vez: uno por nivel de la mejor academia. */
export function officerLimit(state: GameState): number {
  return Math.max(0, ...state.planets.map((p) => p.buildings.academia ?? 0));
}

export const officerBusy = (state: GameState, o: Officer) =>
  o.missionId !== null || state.planets.some((p) => p.academy?.some((a) => a.kind === "oficial" && a.officerId === o.id));

export function recruitCheck(state: GameState, planetId: string): ArmyCheck {
  const p = getPlanet(state, planetId);
  if ((p.buildings.academia ?? 0) < 1) return { ok: false, reason: "Requiere Academia espacial" };
  if (state.officers.length >= officerLimit(state)) return { ok: false, reason: `Límite de oficiales: ${officerLimit(state)} (sube la academia)` };
  if (state.credits < OFFICERS.recruitCredits) return { ok: false, reason: `Faltan ${OFFICERS.recruitCredits - Math.floor(state.credits)} créditos` };
  const miss = missing(p, OFFICERS.recruitCost);
  if (miss) return { ok: false, reason: miss };
  return { ok: true };
}

/** Forma un oficial nuevo (nivel 1, Líder de escuadrón). */
export function recruitOfficer(state: GameState, planetId: string, nowMs: number, advanceFn?: (s: GameState, t: number) => void): ArmyCheck<Officer> {
  advanceFn?.(state, nowMs);
  const check = recruitCheck(state, planetId);
  if (!check.ok) return check;
  const p = getPlanet(state, planetId);
  for (const r of RESOURCES) p.resources[r] -= OFFICERS.recruitCost[r];
  state.credits -= OFFICERS.recruitCredits;
  const id = state.nextId++;
  const rng = createRng((state.seed ^ Math.imul(id + 7, 0x85ebca6b)) >>> 0);
  const taken = new Set(state.officers.map((o) => o.name));
  let name = "";
  for (let i = 0; i < 20 && (!name || taken.has(name)); i++) name = `${FIRST[rng.int(FIRST.length)]} ${LAST[rng.int(LAST.length)]}`;
  const o: Officer = {
    id, name, xp: xpToReach(1), planetId, missionId: null, trait: OFFICER_TRAITS[rng.int(OFFICER_TRAITS.length)]!,
    battles: 0, victories: 0, hiredAt: state.now,
  };
  state.officers.push(o);
  return { ok: true, value: o };
}

/** Cambia la base de un oficial libre. */
export function moveOfficer(state: GameState, officerId: number, planetId: string): boolean {
  const o = state.officers.find((x) => x.id === officerId);
  if (!o || officerBusy(state, o)) return false;
  getPlanet(state, planetId);
  o.planetId = planetId;
  return true;
}

/** Da de baja a un oficial libre (deja hueco para otro). */
export function dismissOfficer(state: GameState, officerId: number): boolean {
  const o = state.officers.find((x) => x.id === officerId);
  if (!o || officerBusy(state, o)) return false;
  state.officers.splice(state.officers.indexOf(o), 1);
  return true;
}

/** El mejor oficial libre de un planeta (manda la guarnición si atacan). */
export function garrisonOfficer(state: GameState, planetId: string): Officer | undefined {
  return state.officers
    .filter((o) => o.planetId === planetId && !officerBusy(state, o))
    .sort((a, b) => b.xp - a.xp)[0];
}

/** Quita al oficial de la misión. Si su flota cayó entera, puede perderse. */
export function releaseOfficer(state: GameState, officerId: number | null | undefined, fleetLost: boolean, at: number, salt: number) {
  if (officerId == null) return;
  const o = state.officers.find((x) => x.id === officerId);
  if (!o) return;
  o.missionId = null;
  if (!fleetLost) return;
  const rng = createRng((state.seed ^ Math.imul(salt + 13, 0x27d4eb2d)) >>> 0);
  if (rng.chance(OFFICERS.lossChance)) {
    state.officers.splice(state.officers.indexOf(o), 1);
    const captured = rng.chance(0.4);
    pushLog(state, { at, type: "oficial_caido", officerId: o.id, name: o.name, captured });
    // Cautivo: lo guarda el nido activo más cercano a su base (rescate pagando o asaltando el nido).
    if (captured && state.world) {
      const base = state.planets.find((p) => p.id === o.planetId)?.coords ?? homePlanet(state).coords;
      const nests = state.nests.filter((n) => n.destroyedAt === null && !n.gone);
      const d = (c: { galaxy: number; system: number }) => (c.galaxy === base.galaxy ? Math.abs(c.system - base.system) : 1000 + c.system);
      const holder = nests.sort((x, y) => d(x.coords) - d(y.coords))[0];
      if (holder) {
        o.missionId = null;
        state.world.captives.push({ officer: o, nestId: holder.id, at, ransom: Math.round(1500 * 1.6 ** (officerExp(o).level - 1)) });
      }
    }
  }
}

// ───────────────────────────── Academia ─────────────────────────────

function missing(p: Planet, cost: Resources): string | null {
  const names = { ferrita: "ferrita", silicio: "silicio", helio3: "helio-3" } as const;
  for (const r of RESOURCES) {
    if (p.resources[r] + 1e-9 < cost[r]) return `Faltan ${Math.ceil(cost[r] - p.resources[r]).toLocaleString("es")} de ${names[r]}`;
  }
  return null;
}

/** Curso de oficial hasta `target`: coste y horas (antes de la velocidad). */
export function courseQuote(target: number): { cost: Resources; credits: number; hours: number } {
  const k = 2 ** (target - 1);
  return {
    cost: { ferrita: 4000 * k, silicio: 4000 * k, helio3: 2000 * k },
    credits: 200 * target,
    hours: OFFICERS.courseHoursPerLevel * target,
  };
}

/** Entrenamiento de tripulación hasta `target` para `ships` naves de la clase. */
export function crewTrainingQuote(classId: string, ships: number, target: number): { cost: Resources; credits: number; hours: number } {
  const c = SHIP_CLASSES[classId]!.cost;
  const k = 0.08 * target * ships;
  return {
    cost: { ferrita: Math.ceil(c.ferrita * k), silicio: Math.ceil(c.silicio * k), helio3: Math.ceil(c.helio3 * k) },
    credits: Math.ceil(20 * ships * target),
    hours: OFFICERS.crewHoursPerLevel * target,
  };
}

const academyMs = (state: GameState, p: Planet, hours: number) =>
  Math.max(1000, Math.round((hours * HOUR) / state.speed / (1 + 0.1 * (p.buildings.academia ?? 0))));

/** Comprueba un curso para un oficial (subir un nivel, hasta lo que permite la academia). */
export function courseCheck(state: GameState, planetId: string, officerId: number, opts: { wait?: boolean } = {}): ArmyCheck<{ target: number; cost: Resources; credits: number; hours: number }> {
  const p = getPlanet(state, planetId);
  const lvl = p.buildings.academia ?? 0;
  if (lvl < 1) return { ok: false, reason: "Requiere Academia espacial" };
  const o = state.officers.find((x) => x.id === officerId);
  if (!o) return { ok: false, reason: "Ese oficial no existe" };
  if (o.planetId !== planetId) return { ok: false, reason: "El oficial tiene su base en otro planeta" };
  if (officerBusy(state, o)) return { ok: false, reason: "El oficial está ocupado" };
  const target = officerExp(o).level + 1;
  const cap = academyCap("oficial", lvl);
  if (target > cap) return { ok: false, reason: cap < 2 ? "La academia enseña cursos desde el nivel 4" : `La academia ${lvl} solo forma hasta nivel ${cap}; más arriba, solo combatiendo` };
  if (p.academy.length >= OFFICERS.maxQueue) return { ok: false, reason: "La cola de la academia está llena" };
  const q = courseQuote(target);
  if (!opts.wait) {
    if (state.credits < q.credits) return { ok: false, reason: `Faltan ${q.credits - Math.floor(state.credits)} créditos` };
    const miss = missing(p, q.cost);
    if (miss) return { ok: false, reason: miss };
  }
  return { ok: true, value: { target, ...q } };
}

export function crewTrainingCheck(state: GameState, planetId: string, classId: string, opts: { wait?: boolean } = {}): ArmyCheck<{ target: number; ships: number; cost: Resources; credits: number; hours: number }> {
  const p = getPlanet(state, planetId);
  const lvl = p.buildings.academia ?? 0;
  if (lvl < 1) return { ok: false, reason: "Requiere Academia espacial" };
  const cls = SHIP_CLASSES[classId];
  if (!cls || cls.immobile || !cls.combatant) return { ok: false, reason: "Solo se entrenan tripulaciones de naves de combate" };
  const ships = (p.ships[classId] ?? 0) + p.damaged.filter((d) => d.id === classId).length;
  if (ships === 0) return { ok: false, reason: "No hay naves de esa clase en el planeta" };
  if (p.academy.some((a) => a.kind === "tripulacion" && a.classId === classId)) return { ok: false, reason: "Esa tripulación ya está entrenando" };
  const target = crewOf(p, classId).level + 1;
  const cap = academyCap("piloto", lvl);
  if (target > cap) return { ok: false, reason: cap >= 2 ? "La academia solo entrena hasta Experimentado; más arriba, solo combatiendo" : "Sube la academia a 2 para entrenar hasta Experimentado" };
  if (p.academy.length >= OFFICERS.maxQueue) return { ok: false, reason: "La cola de la academia está llena" };
  const q = crewTrainingQuote(classId, ships, target);
  if (!opts.wait) {
    if (state.credits < q.credits) return { ok: false, reason: `Faltan ${q.credits - Math.floor(state.credits)} créditos` };
    const miss = missing(p, q.cost);
    if (miss) return { ok: false, reason: miss };
  }
  return { ok: true, value: { target, ships, ...q } };
}

const ZERO_RES = (): Resources => ({ ferrita: 0, silicio: 0, helio3: 0 });

type QueueOpts = { wait?: boolean };

/** Encola un curso; se cobra al empezar (con `wait`, aunque ahora falten recursos o créditos). */
export function enqueueCourse(state: GameState, planetId: string, officerId: number, nowMs: number, advanceFn?: (s: GameState, t: number) => void, opts: QueueOpts = {}): ArmyCheck {
  advanceFn?.(state, nowMs);
  const c = courseCheck(state, planetId, officerId, opts);
  if (!c.ok) return c;
  const p = getPlanet(state, planetId);
  p.academy.push({
    kind: "oficial", officerId, targetLevel: c.value.target, cost: c.value.cost, creditCost: c.value.credits,
    paid: ZERO_RES(), credits: 0, startedAt: null, finishAt: null, prio: nextPrio(state),
  });
  allocate(state, p, state.now);
  return { ok: true };
}

export function enqueueCrewTraining(state: GameState, planetId: string, classId: string, nowMs: number, advanceFn?: (s: GameState, t: number) => void, opts: QueueOpts = {}): ArmyCheck {
  advanceFn?.(state, nowMs);
  const c = crewTrainingCheck(state, planetId, classId, opts);
  if (!c.ok) return c;
  const p = getPlanet(state, planetId);
  p.academy.push({
    kind: "tripulacion", classId, targetLevel: c.value.target, cost: c.value.cost, creditCost: c.value.credits,
    paid: ZERO_RES(), credits: 0, startedAt: null, finishAt: null, prio: nextPrio(state),
  });
  allocate(state, p, state.now);
  return { ok: true };
}

/** Quita cualquier curso de la cola (si estaba en marcha, se devuelve todo lo cobrado). */
export function cancelAcademy(state: GameState, planetId: string, index: number, nowMs: number, advanceFn?: (s: GameState, t: number) => void): boolean {
  advanceFn?.(state, nowMs);
  const p = getPlanet(state, planetId);
  const [it] = p.academy.splice(index, 1);
  if (!it) return false;
  for (const r of RESOURCES) p.resources[r] += it.paid[r];
  state.credits += it.credits;
  allocate(state, p, state.now);
  return true;
}

/** Cambia el orden de los cursos que aún no han empezado. */
export function moveAcademy(
  state: GameState, planetId: string, from: number, to: number, nowMs: number, advanceFn?: (s: GameState, t: number) => void,
): ArmyCheck {
  advanceFn?.(state, nowMs);
  const p = getPlanet(state, planetId);
  const list = p.academy;
  if (from < 0 || from >= list.length || to < 0 || to >= list.length) return { ok: false, reason: "Posición no válida" };
  if (list[from]!.startedAt !== null) return { ok: false, reason: "Ya está en marcha: no se puede mover" };
  if (to === 0 && list[0]!.startedAt !== null) return { ok: false, reason: "No puede adelantar a lo que ya está en marcha" };
  const [it] = list.splice(from, 1);
  list.splice(to, 0, it!);
  reprioritize(list);
  allocate(state, p, state.now);
  return { ok: true };
}

/** Cancela el último curso de la cola (se devuelve todo). */
export function cancelLastAcademy(state: GameState, planetId: string, nowMs: number, advanceFn?: (s: GameState, t: number) => void): boolean {
  return cancelAcademy(state, planetId, getPlanet(state, planetId).academy.length - 1, nowMs, advanceFn);
}

function itemHours(it: AcademyItem): number {
  return it.kind === "oficial" ? courseQuote(it.targetLevel).hours : OFFICERS.crewHoursPerLevel * it.targetLevel;
}

/** Lo que dura un curso en esa academia. */
export function academyDurationMs(state: GameState, p: Planet, it: AcademyItem): number {
  return academyMs(state, p, itemHours(it));
}

export function academyLabel(state: GameState, it: AcademyItem): string {
  if (it.kind === "oficial") {
    const o = state.officers.find((x) => x.id === it.officerId);
    return `Curso de ${o?.name ?? "oficial"} → nivel ${it.targetLevel}`;
  }
  return `Tripulación de ${SHIP_CLASSES[it.classId]?.name ?? it.classId} → ${PILOT_RANKS[it.targetLevel]}`;
}

/** Próximo suceso de las academias. */
export function armyNextEvent(state: GameState): number {
  let next = Infinity;
  for (const p of state.planets) {
    const f = p.academy?.[0]?.finishAt;
    if (f != null && f < next) next = f;
  }
  return next;
}

export function processArmyAt(state: GameState, t: number): boolean {
  let changed = false;
  for (const p of state.planets) {
    if (!p.academy) continue;
    allocate(state, p, t);
    const head = p.academy[0];
    if (!head || head.finishAt == null || head.finishAt > t) continue;
    const at = head.finishAt;
    if (head.kind === "oficial") {
      const o = state.officers.find((x) => x.id === head.officerId);
      if (o) {
        o.xp = Math.max(o.xp, xpToReach(head.targetLevel));
        pushLog(state, { at, type: "oficial_asciende", officerId: o.id, name: o.name, level: officerExp(o).level });
      }
    } else {
      p.crews[head.classId] = Math.max(p.crews[head.classId] ?? 0, xpToReach(head.targetLevel));
      pushLog(state, { at, type: "tripulacion_sube", planetId: p.id, classId: head.classId, level: head.targetLevel });
    }
    pushLog(state, { at, type: "academia_terminada", planetId: p.id, what: academyLabel(state, head) });
    p.academy.shift();
    allocate(state, p, at);
    changed = true;
  }
  return changed;
}

// ───────────────────────────── Munición ─────────────────────────────

const siteFactor = (p: Planet) => (p.kind === "luna" ? BASIC_AMMO.moonFactor : 1);

/** Capacidad del polvorín de munición especial (en una luna, la mitad). */
export const magazineCapacity = (p: Planet) => Math.floor(MAGAZINE_PER_LEVEL * (p.buildings.fabrica_municion ?? 0) * siteFactor(p));

/** Capacidad del depósito de una línea de munición: la armería de un planeta y lo que añade la fábrica. */
export function depotCapacity(p: Planet, line: SupplyId): number {
  const d = SUPPLY_DEPOT[line];
  const armory = p.kind === "planeta" ? d.armory : 0;
  return Math.floor(armory + d.perLevel * (p.buildings.fabrica_municion ?? 0) * siteFactor(p));
}

export const depotCapacities = (p: Planet): Supplies => ({
  proyectil: depotCapacity(p, "proyectil"), misil: depotCapacity(p, "misil"), celda: depotCapacity(p, "celda"),
});

/** Lo que fabrica por hora de reloj real una línea del depósito (si hay recursos y, las celdas, energía). */
export function depotRefillPerHour(p: Planet, line: SupplyId, speed: number): number {
  const d = SUPPLY_DEPOT[line];
  const armory = p.kind === "planeta" ? d.refillArmory : 0;
  return (armory + d.refillPerLevel * (p.buildings.fabrica_municion ?? 0) * siteFactor(p) * biomeSpeed(p, "fabrica_municion")) * speed;
}

export const depotOf = (p: Planet): Supplies => (p.depot ??= emptySupplies());
export const aboardOf = (p: Planet): Supplies => (p.aboard ??= emptySupplies());

/**
 * Guarda munición en el depósito sin pasar de su capacidad. Lo que no cabe
 * se desmonta y devuelve sus recursos. Devuelve lo que sobró.
 */
export function storeSupply(p: Planet, line: SupplyId, n: number): number {
  if (n <= 0) return 0;
  const depot = depotOf(p);
  const fits = Math.max(0, Math.min(n, depotCapacity(p, line) - depot[line]));
  depot[line] += fits;
  const extra = n - fits;
  const cost = SUPPLY_DEPOT[line].cost;
  for (const r of RESOURCES) p.resources[r] += cost[r] * extra;
  return extra;
}

/** Compatibilidad: la munición básica de cañón es la línea de proyectiles. */
export const storeBasicAmmo = (p: Planet, n: number) => storeSupply(p, "proyectil", n);
export const basicStockCapacity = (p: Planet) => depotCapacity(p, "proyectil");
export const basicRefillPerHour = (p: Planet, speed: number) => depotRefillPerHour(p, "proyectil", speed);

/**
 * Fase 4: reserva de munición defensiva de la Bóveda. Aparta este número de
 * cargas de cada línea del depósito para las defensas del planeta: las flotas,
 * las naves nuevas, el mercado y los transportes no pueden tocarlas. Sin
 * Bóveda no hay reserva.
 */
export function ammoReserveOf(p: Planet, line: SupplyId): number {
  if ((p.buildings.boveda ?? 0) <= 0) return 0;
  const pct = Math.max(0, Math.min(VAULT.ammoReserveMax, p.vault?.ammoReserve ?? VAULT.ammoReserve));
  return Math.floor((depotCapacity(p, line) * pct) / 100);
}

/** Cargas de una línea del depósito que se pueden sacar (todo menos la reserva defensiva). */
export const depotFree = (p: Planet, line: SupplyId) => Math.max(0, Math.floor(depotOf(p)[line]) - ammoReserveOf(p, line));

/** Hueco libre de una línea del depósito. */
export const depotRoom = (p: Planet, line: SupplyId) => Math.max(0, depotCapacity(p, line) - depotOf(p)[line]);

/**
 * La armería y la fábrica reponen el depósito, pagando cada carga. Las celdas
 * de energía se cargan con la energía que sobra en la red (`cellRate` celdas
 * por hora de reloj real, su parte del excedente): ya no gastan baterías. Con
 * el depósito lleno (o sin recursos ni energía) no hacen nada.
 */
export function refillDepot(p: Planet, hours: number, speed: number, cellRate = 0) {
  if (p.ammoAuto === false || hours <= 0) return;
  const depot = depotOf(p);
  for (const line of SUPPLY_IDS) {
    const cap = depotCapacity(p, line);
    if (depot[line] >= cap) continue;
    const d = SUPPLY_DEPOT[line];
    let n = Math.min(cap - depot[line], (d.energy > 0 ? cellRate : depotRefillPerHour(p, line, speed)) * hours);
    for (const r of RESOURCES) if (d.cost[r] > 0) n = Math.min(n, p.resources[r] / d.cost[r]);
    if (n <= 0) continue;
    for (const r of RESOURCES) p.resources[r] -= d.cost[r] * n;
    depot[line] = Math.min(cap, depot[line] + n);
  }
}

/** Energía que devuelve una celda descargada en las baterías (se pierde una cuarta parte). */
export const CELL_DISCHARGE = 0.75;

/**
 * Descarga celdas de energía del depósito en baterías (reserva para cuando
 * fallan las centrales). Devuelve cuántas celdas se descargaron.
 */
export function dischargeCells(state: GameState, planetId: string, n: number): { ok: true; value: number } | { ok: false; reason: string } {
  const p = getPlanet(state, planetId);
  const per = (SUPPLY_DEPOT.celda.energy * CELL_DISCHARGE) / BATTERY.energy;
  const room = batteryCapacity(p) - batteriesOf(p);
  const k = Math.floor(Math.min(n, depotOf(p).celda, room / per));
  if (k <= 0) return { ok: false, reason: depotOf(p).celda < 1 ? "No hay celdas en el depósito" : "El banco de baterías está lleno" };
  depotOf(p).celda -= k;
  addStock(p, "bateria", k * per);
  return { ok: true, value: k };
}

/** Compatibilidad con la versión anterior (una sola línea). */
export const refillBasicAmmo = (p: Planet, hours: number, speed: number) => refillDepot(p, hours, speed);

export function setAmmoAuto(state: GameState, planetId: string, on: boolean): boolean {
  getPlanet(state, planetId).ammoAuto = on;
  return true;
}

/** Ráfagas por ronda de una nave que gastan munición (con `type`, solo las armas que usan esa especial). */
export const kineticShotsPerRound = (classId: string, type?: string) => {
  const fams = type && AMMO_TYPES[type] ? ammoFamilies(AMMO_TYPES[type]!) : null;
  return (
    SHIP_CLASSES[classId]?.weapons
      .filter((w) => usesAmmoFamily(familyOf(w)) && !w.round1Only && (!fams || fams.includes(familyOf(w))))
      .reduce((a, w) => a + w.shots, 0) ?? 0
  );
};

/** Cargas que gasta una nave por ronda en cada línea (las armas S gastan 1 por ráfaga, las M 3 y las L 8). */
export function chargesPerRound(classId: string, type?: string): Supplies {
  const out = emptySupplies();
  const fams = type && AMMO_TYPES[type] ? ammoFamilies(AMMO_TYPES[type]!) : null;
  for (const w of SHIP_CLASSES[classId]?.weapons ?? []) {
    const f = familyOf(w);
    const line = supplyOf(f);
    if (!line || w.round1Only || (fams && !fams.includes(f))) continue;
    out[line] += w.shots * SIZES[sizeOf(w)].charges;
  }
  return out;
}

/** Munición que cabe en las naves por línea (dos batallas completas). */
export function fleetSupplyCapacity(ships: Record<string, number>, damaged: { id: string }[] = []): Supplies {
  const out = emptySupplies();
  const add = (id: string, k: number) => {
    const c = chargesPerRound(id);
    const hold = SHIP_CLASSES[id]?.logistics?.ammo;
    for (const l of SUPPLY_IDS) out[l] += k * (c[l] * BASIC_AMMO.perShotSlot + (hold?.[l] ?? 0));
  };
  for (const [id, k] of Object.entries(ships)) if (k > 0) add(id, k);
  for (const d of damaged) add(d.id, 1);
  return out;
}

const sumSupplies = (s: Supplies) => SUPPLY_IDS.reduce((a, l) => a + s[l], 0);

/**
 * Cargas que caben en las naves (todas las líneas); con `type`, solo las de
 * las armas que usan esa munición especial.
 */
export function fleetAmmoCapacity(ships: Record<string, number>, damaged: { id: string }[] = [], type?: string): number {
  if (!type) return sumSupplies(fleetSupplyCapacity(ships, damaged));
  let n = 0;
  const add = (id: string, k: number) => {
    const c = chargesPerRound(id, type);
    n += k * sumSupplies(c) * BASIC_AMMO.perShotSlot;
  };
  for (const [id, k] of Object.entries(ships)) if (k > 0) add(id, k);
  for (const d of damaged) add(d.id, 1);
  return n;
}

/** Naves atracadas en un asentamiento (para la munición a bordo). */
const dockedShips = (p: Planet) => {
  const ships: Record<string, number> = {};
  for (const [id, n] of Object.entries(p.ships ?? {})) if (n > 0 && !SHIP_CLASSES[id]?.immobile) ships[id] = n;
  return ships;
};

/** Munición que cabe en las naves atracadas. */
export const dockedSupplyCapacity = (p: Planet) => fleetSupplyCapacity(dockedShips(p), p.damaged ?? []);

/**
 * Lo que sube a bordo una flota que sale: su parte de la munición de las
 * naves atracadas (en proporción a lo que caben sus armas).
 */
export function supplyForDeparture(p: Planet, ships: Record<string, number>, damaged: { id: string }[] = []): Supplies {
  const cap = fleetSupplyCapacity(ships, damaged);
  const all = dockedSupplyCapacity(p);
  const aboard = aboardOf(p);
  const out = emptySupplies();
  for (const l of SUPPLY_IDS) {
    if (cap[l] <= 0 || all[l] <= 0) continue;
    out[l] = Math.min(cap[l], Math.floor((aboard[l] * cap[l]) / all[l]));
  }
  return out;
}

/**
 * Una flota atraca: su munición pasa a las naves atracadas (sin pasar de lo
 * que caben); lo que sobre vuelve al depósito.
 */
export function dockSupply(p: Planet, loaded: Partial<Supplies> | undefined) {
  if (!loaded) return;
  const aboard = aboardOf(p);
  const cap = dockedSupplyCapacity(p);
  for (const l of SUPPLY_IDS) {
    const n = loaded[l] ?? 0;
    if (n <= 0) continue;
    const fits = Math.max(0, Math.min(n, cap[l] - aboard[l]));
    aboard[l] += fits;
    storeSupply(p, l, n - fits);
  }
}

// ───────────── Munición especial a bordo de las naves atracadas ─────────────

export const specialAboardOf = (p: Planet): Record<string, number> => (p.specialAboard ??= {});

/** Cargas de un tipo de munición especial que caben en las naves atracadas. */
export const dockedSpecialCapacity = (p: Planet, type: string) => fleetAmmoCapacity(dockedShips(p), p.damaged ?? [], type);

/** Hueco libre en el polvorín de munición especial. */
export const magazineFree = (p: Planet) => Math.max(0, magazineCapacity(p) - ammoStored(p));

/** La parte de la munición especial a bordo que va en las naves que salen. */
export function specialForDeparture(p: Planet, ships: Record<string, number>, damaged: { id: string }[], type: string): number {
  const have = specialAboardOf(p)[type] ?? 0;
  if (have <= 0) return 0;
  const room = fleetAmmoCapacity(ships, damaged, type);
  const all = dockedSpecialCapacity(p, type);
  if (room <= 0 || all <= 0) return 0;
  return Math.min(room, Math.floor((have * room) / all));
}

/**
 * Lo que ya no cabe a bordo (porque salieron o se perdieron naves) baja al
 * polvorín: físicamente tiene que ir a algún sitio.
 */
export function fitSpecialAboard(p: Planet) {
  const aboard = specialAboardOf(p);
  for (const [type, n] of Object.entries(aboard)) {
    const extra = n - dockedSpecialCapacity(p, type);
    if (extra > 0) {
      aboard[type] = n - extra;
      p.ammo[type] = (p.ammo[type] ?? 0) + extra;
    }
    if ((aboard[type] ?? 0) <= 0) delete aboard[type];
  }
}

/**
 * Una flota atraca con su munición especial: se queda a bordo, o baja al
 * polvorín si el asentamiento lo tiene así (lo que no quepa en el polvorín
 * se queda a bordo).
 */
export function dockSpecial(p: Planet, loads: Record<string, number> | undefined) {
  if (!loads) return;
  const aboard = specialAboardOf(p);
  for (const [type, n] of Object.entries(loads)) {
    if (n <= 0) continue;
    let keep = n;
    if (p.specialToMagazine) {
      const down = Math.min(keep, magazineFree(p));
      p.ammo[type] = (p.ammo[type] ?? 0) + down;
      keep -= down;
    }
    if (keep > 0) aboard[type] = (aboard[type] ?? 0) + keep;
  }
  fitSpecialAboard(p);
}

/** Descarga al polvorín la munición especial de a bordo (todo o un tipo), sin pasar de lo que cabe. */
export function unloadSpecial(state: GameState, planetId: string, type?: string): { ok: true; value: number } | { ok: false; reason: string } {
  const p = getPlanet(state, planetId);
  const aboard = specialAboardOf(p);
  const types = type ? [type] : Object.keys(aboard);
  let free = magazineFree(p);
  if (free <= 0) return { ok: false, reason: "El polvorín está lleno" };
  let moved = 0;
  for (const t of types) {
    const n = Math.min(aboard[t] ?? 0, free);
    if (n <= 0) continue;
    aboard[t] = (aboard[t] ?? 0) - n;
    if (aboard[t]! <= 0) delete aboard[t];
    p.ammo[t] = (p.ammo[t] ?? 0) + n;
    free -= n;
    moved += n;
  }
  if (moved <= 0) return { ok: false, reason: "No hay munición especial a bordo" };
  return { ok: true, value: moved };
}

/** Recarga un tipo de munición especial en las naves atracadas, desde el polvorín, hasta lo que caben. */
export function reloadSpecial(state: GameState, planetId: string, type: string): { ok: true; value: number } | { ok: false; reason: string } {
  const p = getPlanet(state, planetId);
  if (!AMMO_TYPES[type] || type === "estandar") return { ok: false, reason: "Munición desconocida" };
  const aboard = specialAboardOf(p);
  // Solo un tipo por familia de armas a bordo: el que se recarga desplaza al otro.
  const want = Math.max(0, dockedSpecialCapacity(p, type) - (aboard[type] ?? 0));
  const n = Math.min(want, Math.floor(p.ammo[type] ?? 0));
  if (want <= 0) return { ok: false, reason: "Ya van llenas de esa munición" };
  if (n <= 0) return { ok: false, reason: "No queda de esa munición en el polvorín" };
  const slot = ammoFamilies(AMMO_TYPES[type]!)[0];
  for (const t of Object.keys(aboard)) {
    if (t !== type && AMMO_TYPES[t] && ammoFamilies(AMMO_TYPES[t]!)[0] === slot) {
      p.ammo[t] = (p.ammo[t] ?? 0) + aboard[t]!;
      delete aboard[t];
    }
  }
  p.ammo[type] = (p.ammo[type] ?? 0) - n;
  aboard[type] = (aboard[type] ?? 0) + n;
  return { ok: true, value: n };
}

/** Elegir si la munición especial de las flotas que vuelven baja al polvorín. */
export function setSpecialToMagazine(state: GameState, planetId: string, on: boolean) {
  getPlanet(state, planetId).specialToMagazine = on || undefined;
}

/** Una nave nueva sale del astillero con su munición, la que haya en el depósito. */
export function fitNewShip(p: Planet, classId: string) {
  const cap = fleetSupplyCapacity({ [classId]: 1 });
  const depot = depotOf(p);
  const aboard = aboardOf(p);
  for (const l of SUPPLY_IDS) {
    const n = Math.min(cap[l], depotFree(p, l));
    if (n <= 0) continue;
    depot[l] -= n;
    aboard[l] += n;
  }
}

/** Qué porcentaje de su munición llevan las naves atracadas (por línea; null si no usan esa línea). */
export function aboardFill(p: Planet): Record<SupplyId, number | null> {
  const cap = dockedSupplyCapacity(p);
  const aboard = aboardOf(p);
  const out = {} as Record<SupplyId, number | null>;
  for (const l of SUPPLY_IDS) out[l] = cap[l] > 0 ? Math.min(1, aboard[l] / cap[l]) : null;
  return out;
}

/**
 * Reabastecer las naves atracadas desde el depósito hasta un porcentaje de lo
 * que caben (no es automático: como reparar). Devuelve lo que subió a bordo.
 */
export function rearmFleet(state: GameState, planetId: string, pct: number): { ok: true; value: Supplies } | { ok: false; reason: string } {
  const p = getPlanet(state, planetId);
  const target = Math.max(0, Math.min(1, pct / 100));
  const cap = dockedSupplyCapacity(p);
  if (sumSupplies(cap) <= 0) return { ok: false, reason: "No hay naves armadas atracadas" };
  const aboard = aboardOf(p);
  const depot = depotOf(p);
  const moved = emptySupplies();
  for (const l of SUPPLY_IDS) {
    const want = Math.max(0, Math.floor(cap[l] * target - aboard[l]));
    const n = Math.min(want, depotFree(p, l));
    if (n <= 0) continue;
    depot[l] -= n;
    aboard[l] += n;
    moved[l] = n;
  }
  if (sumSupplies(moved) <= 0) return { ok: false, reason: target <= 0 ? "Elige un porcentaje" : "Ya van cargadas hasta ahí, o el depósito está vacío (la reserva defensiva de la Bóveda no se toca)" };
  return { ok: true, value: moved };
}

/** Descarga munición de las naves atracadas al depósito (para venderla o pasarla a otra flota). */
export function unloadFleet(state: GameState, planetId: string): boolean {
  const p = getPlanet(state, planetId);
  const aboard = aboardOf(p);
  let any = false;
  for (const l of SUPPLY_IDS) {
    if (aboard[l] <= 0) continue;
    storeSupply(p, l, aboard[l]);
    aboard[l] = 0;
    any = true;
  }
  return any;
}

/** Gasta munición de las naves atracadas (batallas en el planeta) sin bajar de 0. */
export function spendAboard(p: Planet, used: Partial<Supplies> | undefined) {
  if (!used) return;
  const aboard = aboardOf(p);
  for (const l of SUPPLY_IDS) aboard[l] = Math.max(0, aboard[l] - (used[l] ?? 0));
}

/** Gasta munición del depósito (las defensas disparan del depósito del planeta). */
export function spendDepot(p: Planet, used: Partial<Supplies> | undefined) {
  if (!used) return;
  const depot = depotOf(p);
  for (const l of SUPPLY_IDS) depot[l] = Math.max(0, depot[l] - (used[l] ?? 0));
}

/** Compatibilidad: munición con la que dispararía una flota (la escasez ya la decide la batalla por línea). */
export function battleAmmoType(_capacity: number, _basic: number, special: number, specialType?: string): string {
  return special > 0 && specialType ? specialType : "estandar";
}

/** Gasta la munición especial de una batalla. */
export function spendAmmo(
  shots: number, basic: number, special: number, specialShots = shots,
): { basic: number; special: number; usedBasic: number; usedSpecial: number } {
  const usedSpecial = Math.min(special, specialShots, shots);
  const usedBasic = Math.min(basic, shots - usedSpecial);
  return { basic: basic - usedBasic, special: special - usedSpecial, usedBasic, usedSpecial };
}

/** Cargas guardadas más las que están en cola. */
export function ammoStored(p: Planet, withQueue = false): number {
  let n = Object.values(p.ammo ?? {}).reduce((a, x) => a + x, 0);
  if (withQueue) for (const it of p.production.fabrica_municion ?? []) n += (it.count - it.done) * AMMO_LOT;
  return n;
}

/** ¿Lleva la clase algún arma que use munición? */
export const usesAmmo = (classId: string) => SHIP_CLASSES[classId]?.weapons.some((w) => usesAmmoFamily(familyOf(w))) ?? false;

/** ¿Lleva la clase algún arma de las que usan este tipo de munición? */
export const usesAmmoType = (classId: string, type: string) => {
  const a = AMMO_TYPES[type];
  if (!a) return false;
  const fams = ammoFamilies(a);
  return SHIP_CLASSES[classId]?.weapons.some((w) => fams.includes(familyOf(w))) ?? false;
};

/** Cargas que gasta un grupo de naves en una batalla (1 por punto de tamaño; los cazas, 1 por cada 10). */
export function ammoNeed(ships: Record<string, number>): number {
  let n = 0;
  for (const [id, k] of Object.entries(ships)) if (k > 0 && usesAmmo(id)) n += k * Math.max(0.1, SHIP_CLASSES[id]!.sizePoints);
  return Math.ceil(n);
}

/** Tipos de munición que el jugador puede elegir (estándar siempre). */
export function ammoChoices(): { type: string; name: string }[] {
  return [{ type: "estandar", name: AMMO_TYPES.estandar!.name }, ...Object.keys(AMMO_BY_TYPE).map((t) => ({ type: t, name: AMMO_TYPES[t]!.name }))];
}

export function setDefenseAmmo(state: GameState, planetId: string, type: string): boolean {
  if (type !== "estandar" && !AMMO_BY_TYPE[type]) return false;
  getPlanet(state, planetId).defenseAmmo = type;
  return true;
}

/** Munición que usarán las defensas en la próxima batalla (la estándar si no hay bastante). */
export function defenseAmmoFor(p: Planet, ships: Record<string, number>): { type: string; charges: number } {
  const type = p.defenseAmmo ?? "estandar";
  if (type === "estandar") return { type, charges: 0 };
  const need = ammoNeed(ships);
  return (p.ammo?.[type] ?? 0) >= need ? { type, charges: need } : { type: "estandar", charges: 0 };
}

/** Requisito de un lote para la interfaz. */
export function ammoLock(p: Planet, lotId: string, research: Record<TechId, number>): string | null {
  const d = PRODUCTION_BY_ID[lotId];
  if (!d || !isAmmoLot(lotId)) return "Munición desconocida";
  if ((p.buildings.fabrica_municion ?? 0) < d.level) return `Requiere Arsenal ${d.level}`;
  for (const [t, n] of Object.entries(d.tech) as [TechId, number][]) if ((research[t] ?? 0) < n) return `Requiere ${TECHS[t].name} ${n}`;
  return null;
}
