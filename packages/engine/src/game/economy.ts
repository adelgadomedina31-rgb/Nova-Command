/**
 * Economía: producción, energía, almacenes, casillas, colas de construcción
 * e investigación, con el reloj real. `advance` integra por tramos entre
 * sucesos (fin de una obra, investigación o misión), así
 * que da el mismo resultado si se llama cada segundo o una sola vez tras
 * días sin conectarse.
 */
import {
  BASE_STORAGE, BUILD_TIME_DIVISOR, BUILDINGS, MAX_QUEUE, MINE_BONUS, PASSIVE_PRODUCTION, RESOURCES,
  emptyResources, type BuildingId, type ResourceId, type Resources,
} from "../data/buildings";
import { MAX_RESEARCH_QUEUE, RESEARCH_DIVISOR, TECHS, TECH_BONUS, type TechId } from "../data/research";
import { SHIP_CLASSES } from "../data/ships";
import { getPlanet, pushLog, type GameSpeed, type GameState, type Planet } from "./state";
import { fleetNextEvent, processFleetEventsAt, productionWaiting } from "./fleet";
import { COLONIES, maxLevelOn, moonSizeOf, placementLock, refreshFields } from "./colonies";
import { academyWaiting, refillBasicAmmo } from "./army";
import { MOON_SIZE_NAMES } from "../data/universe";

const HOUR = 3_600_000;
const curve = (n: number) => n * 1.1 ** n;

/** Lo que la economía de un planeta necesita saber de la partida. */
export interface EconomyContext {
  speed: GameSpeed;
  research: Record<TechId, number>;
}

const ctxOf = (s: GameState): EconomyContext => ({ speed: s.speed, research: s.research });

function scaled(base: Resources, growth: number, level: number): Resources {
  const k = growth ** (level - 1);
  return {
    ferrita: Math.floor(base.ferrita * k),
    silicio: Math.floor(base.silicio * k),
    helio3: Math.floor(base.helio3 * k),
  };
}

export function buildCost(building: BuildingId, level: number): Resources {
  const d = BUILDINGS[building];
  return scaled(d.baseCost, d.costGrowth, level);
}

export function researchCost(tech: TechId, level: number): Resources {
  const d = TECHS[tech];
  return scaled(d.baseCost, d.costGrowth, level);
}

/**
 * Tiempo de construcción en ms, con la fórmula de OGame:
 * (Fe + Si) / (2500 · max(4 − N/2, 1) · (1 + robots)) horas, entre la velocidad del universo.
 * La automatización suma un 5 % por nivel. Mínimo 1 segundo.
 */
export function buildTimeMs(building: BuildingId, level: number, robotics: number, speed: GameSpeed, automation = 0): number {
  const c = buildCost(building, level);
  const early = Math.max(4 - level / 2, 1);
  const speedup = (1 + robotics) * (1 + TECH_BONUS.automationPerLevel * automation);
  const hours = (c.ferrita + c.silicio) / (BUILD_TIME_DIVISOR * early * speedup);
  return Math.max(1000, Math.round((hours * HOUR) / speed));
}

/** Tiempo de investigación en ms: (Fe + Si) / (1000 · (1 + laboratorio)) horas, dividido por la energía disponible. */
export function researchTimeMs(tech: TechId, level: number, labLevel: number, speed: GameSpeed, energyRatio = 1): number {
  const c = researchCost(tech, level);
  const hours = (c.ferrita + c.silicio) / (RESEARCH_DIVISOR * (1 + labLevel));
  return Math.max(1000, Math.round((hours * HOUR) / speed / Math.max(0.05, energyRatio)));
}

export function storageCapacity(level: number): number {
  return (BASE_STORAGE / 2) * Math.floor(2.5 * Math.exp((20 * level) / 33));
}

export function capacities(p: Planet): Resources {
  return {
    ferrita: storageCapacity(p.buildings.almacen_ferrita),
    silicio: storageCapacity(p.buildings.almacen_silicio),
    helio3: storageCapacity(p.buildings.tanque_helio3),
  };
}

/** Casillas ocupadas (contando lo que ya está en cola). */
export function usedFields(p: Planet): number {
  let used = 0;
  for (const [id, lvl] of Object.entries(p.buildings) as [BuildingId, number][]) used += lvl * (BUILDINGS[id].fields ?? 1);
  for (const q of p.queue) used += BUILDINGS[q.building].fields ?? 1;
  return used;
}

export interface EnergyBalance {
  produced: number;
  consumed: number;
  /** Fracción que funciona de todo lo que consume energía (0..1). */
  ratio: number;
}

export function energyBalance(p: Planet, research?: Record<TechId, number>): EnergyBalance {
  let produced = 0;
  let consumed = 0;
  const bonus = 1 + TECH_BONUS.energyPerLevel * (research?.ingenieria_energetica ?? 0);
  for (const [id, lvl] of Object.entries(p.buildings) as [BuildingId, number][]) {
    if (lvl <= 0) continue;
    const d = BUILDINGS[id];
    if (d.energyOut) produced += d.energyOut * curve(lvl) * bonus;
    if (d.energyUse) consumed += d.energyUse * curve(lvl);
  }
  // Las defensas instaladas también consumen (poco) energía.
  for (const [id, n] of Object.entries(p.defenses ?? {})) consumed += (SHIP_CLASSES[id]?.energyUse ?? 0) * n;
  // Satélites solares: energía por unidad, sin tope.
  for (const [id, n] of Object.entries(p.ships ?? {})) produced += (SHIP_CLASSES[id]?.energyOut ?? 0) * n * bonus;
  return { produced, consumed, ratio: consumed <= 0 ? 1 : Math.min(1, produced / consumed) };
}

export interface Rates {
  /** Producción por hora de reloj real (ya incluye la velocidad de la partida). */
  perHour: Resources;
  energy: EnergyBalance;
}

export function productionRates(p: Planet, ctx: EconomyContext | GameSpeed): Rates {
  const c: EconomyContext = typeof ctx === "number" ? { speed: ctx, research: {} as Record<TechId, number> } : ctx;
  const energy = energyBalance(p, c.research);
  const mining = 1 + TECH_BONUS.miningPerLevel * (c.research.mineria_profunda ?? 0);
  const kind = p.kind ?? "planeta";
  // Solo los planetas tienen producción pasiva; un puesto con el yacimiento agotado deja de extraer.
  const perHour = kind === "planeta" ? { ...PASSIVE_PRODUCTION } : emptyResources();
  const exhausted = p.deposit != null && p.deposit <= 0;
  const site = COLONIES.mineFactor[kind];
  for (const [id, lvl] of Object.entries(p.buildings) as [BuildingId, number][]) {
    if (lvl <= 0 || exhausted) continue;
    const d = BUILDINGS[id];
    if (d.produces) {
      const r = d.produces.resource;
      perHour[r] += d.produces.factor * curve(lvl) * energy.ratio * mining * MINE_BONUS * site * (1 + (p.bonus?.[r] ?? 0));
    }
  }
  for (const r of RESOURCES) perHour[r] *= c.speed;
  return { perHour, energy };
}

// ───────────────────────────── Pagar al empezar ─────────────────────────────
//
// Las colas son órdenes: se puede encolar sin tener los recursos. Cada cosa se
// paga cuando le llega el turno y hay con qué; si no, la cola espera (en orden
// de prioridad) y arranca sola en cuanto se juntan los recursos.

const EPS = 1e-6;

/** ¿Hay recursos para pagar `cost` ahora? */
export function canAfford(p: Planet, cost: Resources): boolean {
  return RESOURCES.every((r) => p.resources[r] + EPS >= cost[r]);
}

/** Lo que falta de cada recurso para pagar `cost` (vacío si alcanza). */
export function shortfall(p: Planet, cost: Resources): Partial<Resources> {
  const out: Partial<Resources> = {};
  for (const r of RESOURCES) if (p.resources[r] + EPS < cost[r]) out[r] = Math.ceil(cost[r] - p.resources[r]);
  return out;
}

export function payCost(p: Planet, cost: Resources) {
  for (const r of RESOURCES) p.resources[r] = Math.max(0, p.resources[r] - cost[r]);
}

/**
 * Cuándo se podrá pagar `cost` con la producción actual: `t` si ya alcanza,
 * Infinity si no llega nunca (no cabe en el almacén o no se produce).
 */
export function affordableAt(p: Planet, cost: Resources, ctx: EconomyContext, t: number): number {
  if (canAfford(p, cost)) return t;
  const h = hoursUntilAffordable(p, cost, ctx);
  return Number.isFinite(h) ? t + Math.max(1000, Math.ceil(h * HOUR)) : Infinity;
}

/**
 * Por qué una orden en espera no puede empezar todavía, para la interfaz.
 * null si ya se puede pagar.
 */
export interface Shortage {
  missing: Partial<Resources>;
  /** Milisegundos de reloj real hasta reunirlo con la producción actual (Infinity si nunca). */
  etaMs: number;
  /** Si no llega nunca: el recurso que no cabe en el almacén o que no se produce. */
  blocked?: { resource: ResourceId; why: "almacen" | "produccion" };
}

export function shortageOf(state: GameState, p: Planet, cost: Resources): Shortage | null {
  if (canAfford(p, cost)) return null;
  const missing = shortfall(p, cost);
  const ctx = ctxOf(state);
  const h = hoursUntilAffordable(p, cost, ctx);
  const out: Shortage = { missing, etaMs: Number.isFinite(h) ? Math.ceil(h * HOUR) : Infinity };
  if (!Number.isFinite(h)) {
    const cap = capacities(p);
    const rates = productionRates(p, ctx).perHour;
    const r = (Object.keys(missing) as ResourceId[]).find((x) => cost[x] > cap[x]);
    if (r) out.blocked = { resource: r, why: "almacen" };
    else {
      const z = (Object.keys(missing) as ResourceId[]).find((x) => rates[x] <= 0);
      if (z) out.blocked = { resource: z, why: "produccion" };
    }
  }
  return out;
}

/** Recalcula los niveles de destino de la cola de obras tras mover o quitar algo. */
function renumberBuilds(p: Planet) {
  const seen: Partial<Record<BuildingId, number>> = {};
  for (const q of p.queue) {
    seen[q.building] = (seen[q.building] ?? 0) + 1;
    q.targetLevel = p.buildings[q.building] + seen[q.building]!;
  }
}

function renumberResearch(state: GameState) {
  const seen: Partial<Record<TechId, number>> = {};
  for (const q of state.researchQueue) {
    seen[q.tech] = (seen[q.tech] ?? 0) + 1;
    q.targetLevel = state.research[q.tech] + seen[q.tech]!;
  }
}

/** La obra que encabeza la cola empieza si hay con qué pagarla. */
function startBuildHead(state: GameState, p: Planet, at: number) {
  const head = p.queue[0];
  if (!head || head.startedAt !== null) return;
  const cost = buildCost(head.building, head.targetLevel);
  if (!canAfford(p, cost)) return;
  payCost(p, cost);
  head.paid = cost;
  head.startedAt = at;
  head.finishAt = at + buildTimeMs(head.building, head.targetLevel, p.buildings.fabrica_robots, state.speed, state.research.automatizacion);
}

function startResearchHead(state: GameState, at: number) {
  const head = state.researchQueue[0];
  if (!head || head.startedAt !== null) return;
  const p = getPlanet(state, head.planetId);
  const cost = researchCost(head.tech, head.targetLevel);
  if (!canAfford(p, cost)) return;
  payCost(p, cost);
  head.paid = cost;
  const ratio = energyBalance(p, state.research).ratio;
  head.startedAt = at;
  head.finishAt = at + researchTimeMs(head.tech, head.targetLevel, p.buildings.laboratorio, state.speed, ratio);
}

/** Órdenes que encabezan una cola y esperan recursos (para el próximo suceso del reloj). */
function waitingHeads(state: GameState): { p: Planet; cost: Resources }[] {
  const out: { p: Planet; cost: Resources }[] = [];
  for (const p of state.planets) {
    const h = p.queue[0];
    if (h && h.startedAt === null) out.push({ p, cost: buildCost(h.building, h.targetLevel) });
    out.push(...productionWaiting(p), ...academyWaiting(state, p));
  }
  const r = state.researchQueue[0];
  if (r && r.startedAt === null) out.push({ p: getPlanet(state, r.planetId), cost: researchCost(r.tech, r.targetLevel) });
  return out;
}

/** Aplica todo lo que termina en el instante `t` y arranca lo siguiente de cada cola. */
function processEventsAt(state: GameState, t: number) {
  for (let guard = 0; guard < 1000; guard++) {
    let changed = false;
    for (const p of state.planets) {
      startBuildHead(state, p, t);
      const head = p.queue[0];
      if (head?.finishAt != null && head.finishAt <= t) {
        p.buildings[head.building] = head.targetLevel;
        refreshFields(p);
        pushLog(state, { at: head.finishAt, type: "edificio_terminado", planetId: p.id, building: head.building, level: head.targetLevel });
        p.queue.shift();
        startBuildHead(state, p, head.finishAt);
        changed = true;
      }
    }
    startResearchHead(state, t);
    const r = state.researchQueue[0];
    if (r?.finishAt != null && r.finishAt <= t) {
      state.research[r.tech] = r.targetLevel;
      pushLog(state, { at: r.finishAt, type: "investigacion_terminada", tech: r.tech, level: r.targetLevel });
      state.researchQueue.shift();
      startResearchHead(state, r.finishAt);
      changed = true;
    }
    if (processFleetEventsAt(state, t)) changed = true;
    if (!changed) return;
  }
}

function integrate(p: Planet, rates: Rates, dtMs: number) {
  const h = dtMs / HOUR;
  const cap = capacities(p);
  let mined = 0;
  for (const r of RESOURCES) {
    const cur = p.resources[r];
    // Si ya se superó la capacidad (botín, devoluciones) no se pierde nada, pero no se produce más.
    if (cur < cap[r]) {
      p.resources[r] = Math.min(cap[r], cur + rates.perHour[r] * h);
      mined += p.resources[r] - cur;
    }
  }
  if (p.deposit != null && p.deposit > 0) p.deposit = Math.max(0, p.deposit - mined);
}

/** Cuándo se agota el yacimiento de un puesto avanzado al ritmo actual (Infinity si no se agota). */
function depletionAt(p: Planet, rates: Rates, t: number): number {
  if (p.deposit == null || p.deposit <= 0) return Infinity;
  const perHour = rates.perHour.ferrita + rates.perHour.silicio + rates.perHour.helio3;
  return perHour > 0 ? t + (p.deposit / perHour) * HOUR : Infinity;
}

/**
 * Avanza la partida hasta `nowMs` (reloj real). Todo sigue funcionando sin
 * conexión: al volver basta con llamar a `advance` con la hora actual.
 */
export function advance(state: GameState, nowMs: number): GameState {
  const ctx = ctxOf(state);
  for (let guard = 0; guard < 1_000_000; guard++) {
    const t = state.now;
    processEventsAt(state, t);
    if (t >= nowMs) return state;

    let next = nowMs;
    for (const p of state.planets) {
      const f = p.queue[0]?.finishAt;
      if (f != null && f < next) next = f;
    }
    const rf = state.researchQueue[0]?.finishAt;
    if (rf != null && rf < next) next = rf;
    const ff = fleetNextEvent(state);
    if (ff < next) next = Math.max(t, ff);
    // Una orden en espera arranca en cuanto se reúnen sus recursos: también es un suceso.
    for (const w of waitingHeads(state)) {
      const at = affordableAt(w.p, w.cost, ctx, t);
      if (at > t && at < next) next = at;
    }

    const rates = state.planets.map((p) => productionRates(p, ctx));
    // Un yacimiento que se agota cambia la producción: es un suceso más.
    const depletion = state.planets.map((p, i) => depletionAt(p, rates[i]!, t));
    for (const d of depletion) if (d < next) next = Math.max(t, Math.ceil(d));
    state.planets.forEach((p, i) => {
      const before = p.deposit;
      integrate(p, rates[i]!, next - t);
      refillBasicAmmo(p, (next - t) / HOUR, state.speed);
      if (depletion[i]! <= next) p.deposit = 0;
      if (before != null && before > 0 && p.deposit === 0) pushLog(state, { at: next, type: "yacimiento_agotado", planetId: p.id });
    });
    state.now = next;
  }
  throw new Error("advance: demasiados sucesos en un solo avance");
}

export type BuildCheck = { ok: true; cost: Resources; level: number } | { ok: false; reason: string };

/** Nivel que alcanzaría el edificio con la próxima obra (cuenta lo que ya está en cola). */
export function nextLevel(p: Planet, building: BuildingId): number {
  return p.buildings[building] + p.queue.filter((q) => q.building === building).length + 1;
}

export function nextResearchLevel(state: GameState, tech: TechId): number {
  return state.research[tech] + state.researchQueue.filter((q) => q.tech === tech).length + 1;
}

function missingResources(p: Planet, cost: Resources): string | null {
  const names: Record<ResourceId, string> = { ferrita: "ferrita", silicio: "silicio", helio3: "helio-3" };
  for (const r of RESOURCES) {
    if (p.resources[r] + 1e-9 < cost[r]) return `Faltan ${Math.ceil(cost[r] - p.resources[r]).toLocaleString("es")} de ${names[r]}`;
  }
  return null;
}

/**
 * Un requisito para la interfaz: se muestran todos a la vez (cumplidos y no),
 * no solo el primero que falta.
 */
export interface Requirement {
  kind: "edificio" | "tecnologia" | "lugar" | "rasgo";
  /** Texto listo para mostrar ("Laboratorio 2", "Balística 3", "Atmósfera"). */
  label: string;
  ok: boolean;
  /** Nivel que tienes y el que hace falta (edificios y tecnologías). */
  have?: number;
  need?: number;
}

const TRAIT_TEXT = { atmosfera: "atmósfera", agua: "agua líquida" } as const;

/** Todos los requisitos de un edificio, cumplidos o no (sin mirar recursos ni cola). */
export function buildingRequirements(p: Planet, building: BuildingId, research: Record<TechId, number>): Requirement[] {
  const d = BUILDINGS[building];
  const out: Requirement[] = [];
  const place = placementLock(p, building);
  if (place) out.push({ kind: "lugar", label: place, ok: false });
  if (d.requiresTrait) {
    out.push({ kind: "rasgo", label: `Planeta con ${TRAIT_TEXT[d.requiresTrait]}`, ok: p.traits.includes(d.requiresTrait) });
  }
  for (const [req, lvl] of Object.entries(d.requires ?? {}) as [BuildingId, number][]) {
    // Lunas y puestos no tienen laboratorio: la investigación es de todo el imperio.
    if (req === "laboratorio" && (p.kind ?? "planeta") !== "planeta") continue;
    const have = p.buildings[req] ?? 0;
    out.push({ kind: "edificio", label: `${BUILDINGS[req].name} ${lvl}`, ok: have >= lvl, have, need: lvl });
  }
  for (const [req, lvl] of Object.entries(d.requiresTech ?? {}) as [TechId, number][]) {
    const have = research[req] ?? 0;
    out.push({ kind: "tecnologia", label: `${TECHS[req].name} ${lvl}`, ok: have >= lvl, have, need: lvl });
  }
  const max = maxLevelOn(p, building);
  if (Number.isFinite(max)) {
    out.push({ kind: "lugar", label: `Hasta nivel ${max} en una luna ${MOON_SIZE_NAMES[moonSizeOf(p)]}`, ok: nextLevel(p, building) <= max });
  }
  return out;
}

/** El primer requisito que falta, como texto. */
function firstMissing(reqs: Requirement[]): string | null {
  const r = reqs.find((x) => !x.ok);
  if (!r) return null;
  if (r.kind === "edificio" || r.kind === "tecnologia") return `Requiere ${r.label}`;
  if (r.kind === "rasgo") return `El planeta necesita ${r.label.replace("Planeta con ", "")}`;
  return r.label;
}

/** Requisitos de un edificio (sin mirar recursos ni cola). null si se cumplen. */
export function buildingLock(p: Planet, building: BuildingId, research: Record<TechId, number>): string | null {
  return firstMissing(buildingRequirements(p, building, research));
}

/** Opciones al encolar: `wait` deja encolar aunque falten recursos (se paga al empezar). */
export interface QueueOptions {
  wait?: boolean;
}

export function canBuild(
  p: Planet, building: BuildingId, research: Record<TechId, number> = {} as Record<TechId, number>, opts: QueueOptions = {},
): BuildCheck {
  const d = BUILDINGS[building];
  if (!d) return { ok: false, reason: `Edificio desconocido: ${building}` };
  if (p.queue.length >= MAX_QUEUE) return { ok: false, reason: "La cola de construcción está llena" };
  const lock = buildingLock(p, building, research);
  if (lock) return { ok: false, reason: lock };
  if (usedFields(p) + (d.fields ?? 1) > p.fields) return { ok: false, reason: "No quedan casillas libres" };
  const level = nextLevel(p, building);
  const cost = buildCost(building, level);
  const missing = opts.wait ? null : missingResources(p, cost);
  if (missing) return { ok: false, reason: missing };
  return { ok: true, cost, level };
}

/**
 * Encola una obra. Se paga cuando le toca empezar; con `wait` se puede
 * encolar aunque ahora falten recursos. Avanza primero el reloj hasta `nowMs`.
 */
export function enqueueBuild(state: GameState, planetId: string, building: BuildingId, nowMs: number, opts: QueueOptions = {}): BuildCheck {
  advance(state, nowMs);
  const p = getPlanet(state, planetId);
  const check = canBuild(p, building, state.research, opts);
  if (!check.ok) return check;
  p.queue.push({ building, targetLevel: check.level, paid: emptyResources(), startedAt: null, finishAt: null });
  startBuildHead(state, p, state.now);
  return check;
}

export type QueueResult = { ok: true } | { ok: false; reason: string };

/**
 * Mueve un elemento de una cola de `from` a `to`. Lo que ya está en marcha no
 * se mueve ni se adelanta (cancelarlo sí se puede).
 */
export function moveInQueue<T>(list: T[], from: number, to: number, running: (x: T) => boolean): QueueResult {
  if (from < 0 || from >= list.length || to < 0 || to >= list.length) return { ok: false, reason: "Posición no válida" };
  if (from === to) return { ok: true };
  if (running(list[from]!)) return { ok: false, reason: "Ya está en marcha: no se puede mover" };
  if (to === 0 && running(list[0]!)) return { ok: false, reason: "No puede adelantar a lo que ya está en marcha" };
  const [item] = list.splice(from, 1);
  list.splice(to, 0, item!);
  return { ok: true };
}

/** Cambia la prioridad de una obra de la cola. */
export function moveBuild(state: GameState, planetId: string, from: number, to: number, nowMs: number): QueueResult {
  advance(state, nowMs);
  const p = getPlanet(state, planetId);
  const r = moveInQueue(p.queue, from, to, (q) => q.startedAt !== null);
  if (!r.ok) return r;
  renumberBuilds(p);
  startBuildHead(state, p, state.now);
  return r;
}

/** Quita cualquier obra de la cola. Si estaba en marcha se devuelve todo lo pagado. */
export function cancelBuild(state: GameState, planetId: string, index: number, nowMs: number): boolean {
  advance(state, nowMs);
  const p = getPlanet(state, planetId);
  const [item] = p.queue.splice(index, 1);
  if (!item) return false;
  for (const r of RESOURCES) p.resources[r] += item.paid[r];
  renumberBuilds(p);
  startBuildHead(state, p, state.now);
  return true;
}

/** Cancela la última obra de la cola y devuelve lo pagado. */
export function cancelLastBuild(state: GameState, planetId: string, nowMs: number): boolean {
  return cancelBuild(state, planetId, getPlanet(state, planetId).queue.length - 1, nowMs);
}

/** Todos los requisitos de una tecnología: laboratorio del planeta y tecnologías previas. */
export function techRequirements(state: GameState, planetId: string, tech: TechId): Requirement[] {
  const d = TECHS[tech];
  const p = getPlanet(state, planetId);
  const lab = p.buildings.laboratorio ?? 0;
  const out: Requirement[] = [{ kind: "edificio", label: `${BUILDINGS.laboratorio.name} ${d.lab}`, ok: lab >= d.lab, have: lab, need: d.lab }];
  for (const [req, lvl] of Object.entries(d.requires ?? {}) as [TechId, number][]) {
    const have = state.research[req] ?? 0;
    out.push({ kind: "tecnologia", label: `${TECHS[req].name} ${lvl}`, ok: have >= lvl, have, need: lvl });
  }
  return out;
}

/** Requisitos de una tecnología (laboratorio y tecnologías previas). null si se cumplen. */
export function techLock(state: GameState, planetId: string, tech: TechId): string | null {
  const d = TECHS[tech];
  const p = getPlanet(state, planetId);
  if (p.buildings.laboratorio < d.lab) return d.lab === 1 ? "Requiere un laboratorio" : `Requiere Laboratorio ${d.lab}`;
  return firstMissing(techRequirements(state, planetId, tech));
}

export function canResearch(state: GameState, planetId: string, tech: TechId, opts: QueueOptions = {}): BuildCheck {
  if (!TECHS[tech]) return { ok: false, reason: `Tecnología desconocida: ${tech}` };
  if (state.researchQueue.length >= MAX_RESEARCH_QUEUE) return { ok: false, reason: "La cola de investigación está llena" };
  const lock = techLock(state, planetId, tech);
  if (lock) return { ok: false, reason: lock };
  const level = nextResearchLevel(state, tech);
  const cost = researchCost(tech, level);
  const missing = opts.wait ? null : missingResources(getPlanet(state, planetId), cost);
  if (missing) return { ok: false, reason: missing };
  return { ok: true, cost, level };
}

/** Encola una investigación que pagará el planeta `planetId` cuando le toque empezar. */
export function enqueueResearch(state: GameState, planetId: string, tech: TechId, nowMs: number, opts: QueueOptions = {}): BuildCheck {
  advance(state, nowMs);
  const check = canResearch(state, planetId, tech, opts);
  if (!check.ok) return check;
  state.researchQueue.push({ tech, targetLevel: check.level, planetId, paid: emptyResources(), startedAt: null, finishAt: null });
  startResearchHead(state, state.now);
  return check;
}

/** Cambia la prioridad de una investigación de la cola. */
export function moveResearch(state: GameState, from: number, to: number, nowMs: number): QueueResult {
  advance(state, nowMs);
  const r = moveInQueue(state.researchQueue, from, to, (q) => q.startedAt !== null);
  if (!r.ok) return r;
  renumberResearch(state);
  startResearchHead(state, state.now);
  return r;
}

/** Quita cualquier investigación de la cola. Si estaba en marcha se devuelve todo lo pagado. */
export function cancelResearch(state: GameState, index: number, nowMs: number): boolean {
  advance(state, nowMs);
  const [item] = state.researchQueue.splice(index, 1);
  if (!item) return false;
  const p = getPlanet(state, item.planetId);
  for (const r of RESOURCES) p.resources[r] += item.paid[r];
  renumberResearch(state);
  startResearchHead(state, state.now);
  return true;
}

/** Cancela la última investigación de la cola y devuelve lo pagado. */
export function cancelLastResearch(state: GameState, nowMs: number): boolean {
  return cancelResearch(state, state.researchQueue.length - 1, nowMs);
}

/** Horas que faltan para poder pagar `cost` con la producción actual (Infinity si nunca). */
export function hoursUntilAffordable(p: Planet, cost: Resources, ctx: EconomyContext | GameSpeed): number {
  const { perHour } = productionRates(p, ctx);
  const cap = capacities(p);
  let worst = 0;
  for (const r of RESOURCES as ResourceId[]) {
    const missing = cost[r] - p.resources[r];
    if (missing <= 0) continue;
    if (cost[r] > cap[r] || perHour[r] <= 0) return Infinity;
    worst = Math.max(worst, missing / perHour[r]);
  }
  return worst;
}

export { emptyResources };
