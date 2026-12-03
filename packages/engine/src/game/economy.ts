/**
 * Economía: producción, energía, almacenes, casillas, colas de construcción
 * e investigación, con el reloj real. `advance` integra por tramos entre
 * sucesos (fin de una obra o investigación, agotamiento de reservas), así
 * que da el mismo resultado si se llama cada segundo o una sola vez tras
 * días sin conectarse.
 */
import {
  BASE_STORAGE, BUILDINGS, MAX_QUEUE, PASSIVE_PRODUCTION, RESOURCES, ROBOTICS_PER_LEVEL, TIME_GROWTH,
  emptyResources, type BuildingId, type ResourceId, type Resources,
} from "../data/buildings";
import { MAX_RESEARCH_QUEUE, RESEARCH_DIVISOR, TECHS, TECH_BONUS, type TechId } from "../data/research";
import { SHIP_CLASSES } from "../data/ships";
import { getPlanet, pushLog, type GameSpeed, type GameState, type Planet } from "./state";
import { fleetNextEvent, processFleetEventsAt } from "./fleet";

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

/** Tiempo de construcción en ms: T = Tbase · 1.5^(N-1) / (1 + 0.1 · robots + 0.05 · automatización) / velocidad. */
export function buildTimeMs(building: BuildingId, level: number, robotics: number, speed: GameSpeed, automation = 0): number {
  const d = BUILDINGS[building];
  const speedup = 1 + ROBOTICS_PER_LEVEL * robotics + TECH_BONUS.automationPerLevel * automation;
  return Math.round((d.baseTimeS * 1000 * TIME_GROWTH ** (level - 1)) / speedup / speed);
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
    if (d.energyOut && !(d.fossilPerEnergy && p.fossilReserve <= 0)) produced += d.energyOut * curve(lvl) * bonus;
    if (d.energyUse) consumed += d.energyUse * curve(lvl);
  }
  // Las defensas instaladas también consumen (poco) energía.
  for (const [id, n] of Object.entries(p.defenses ?? {})) consumed += (SHIP_CLASSES[id]?.energyUse ?? 0) * n;
  return { produced, consumed, ratio: consumed <= 0 ? 1 : Math.min(1, produced / consumed) };
}

export interface Rates {
  /** Producción por hora de reloj real (ya incluye la velocidad de la partida). */
  perHour: Resources;
  /** Reservas fósiles consumidas por hora. */
  fossilPerHour: number;
  energy: EnergyBalance;
}

export function productionRates(p: Planet, ctx: EconomyContext | GameSpeed): Rates {
  const c: EconomyContext = typeof ctx === "number" ? { speed: ctx, research: {} as Record<TechId, number> } : ctx;
  const energy = energyBalance(p, c.research);
  const mining = 1 + TECH_BONUS.miningPerLevel * (c.research.mineria_profunda ?? 0);
  const perHour = { ...PASSIVE_PRODUCTION };
  let fossilPerHour = 0;
  for (const [id, lvl] of Object.entries(p.buildings) as [BuildingId, number][]) {
    if (lvl <= 0) continue;
    const d = BUILDINGS[id];
    if (d.produces) perHour[d.produces.resource] += d.produces.factor * curve(lvl) * energy.ratio * mining;
    if (d.fossilPerEnergy && d.energyOut && p.fossilReserve > 0) fossilPerHour += d.energyOut * curve(lvl) * d.fossilPerEnergy;
  }
  for (const r of RESOURCES) perHour[r] *= c.speed;
  return { perHour, fossilPerHour: fossilPerHour * c.speed, energy };
}

function startBuildHead(state: GameState, p: Planet, at: number) {
  const head = p.queue[0];
  if (!head || head.startedAt !== null) return;
  head.startedAt = at;
  head.finishAt = at + buildTimeMs(head.building, head.targetLevel, p.buildings.fabrica_robots, state.speed, state.research.automatizacion);
}

function startResearchHead(state: GameState, at: number) {
  const head = state.researchQueue[0];
  if (!head || head.startedAt !== null) return;
  const p = getPlanet(state, head.planetId);
  const ratio = energyBalance(p, state.research).ratio;
  head.startedAt = at;
  head.finishAt = at + researchTimeMs(head.tech, head.targetLevel, p.buildings.laboratorio, state.speed, ratio);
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
  for (const r of RESOURCES) {
    const cur = p.resources[r];
    // Si ya se superó la capacidad (botín, devoluciones) no se pierde nada, pero no se produce más.
    if (cur < cap[r]) p.resources[r] = Math.min(cap[r], cur + rates.perHour[r] * h);
  }
  if (rates.fossilPerHour > 0) {
    p.fossilReserve -= rates.fossilPerHour * h;
    if (p.fossilReserve < 1e-6) p.fossilReserve = 0;
  }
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

    const rates = state.planets.map((p) => productionRates(p, ctx));
    const depletion = state.planets.map((p, i) => {
      const fp = rates[i]!.fossilPerHour;
      return fp > 0 ? t + (p.fossilReserve / fp) * HOUR : Infinity;
    });
    for (const d of depletion) if (d < next) next = Math.max(t, d);

    state.planets.forEach((p, i) => {
      integrate(p, rates[i]!, next - t);
      if (depletion[i]! <= next) {
        p.fossilReserve = 0;
        pushLog(state, { at: next, type: "reservas_fosiles_agotadas", planetId: p.id });
      }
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

/** Requisitos de un edificio (sin mirar recursos ni cola). null si se cumplen. */
export function buildingLock(p: Planet, building: BuildingId, research: Record<TechId, number>): string | null {
  const d = BUILDINGS[building];
  if (d.requiresTrait && !p.traits.includes(d.requiresTrait)) {
    const t = { fosil: "yacimientos fósiles", atmosfera: "atmósfera", agua: "agua líquida" }[d.requiresTrait];
    return `El planeta necesita ${t}`;
  }
  for (const [req, lvl] of Object.entries(d.requires ?? {}) as [BuildingId, number][]) {
    if (p.buildings[req] < lvl) return `Requiere ${BUILDINGS[req].name} ${lvl}`;
  }
  for (const [req, lvl] of Object.entries(d.requiresTech ?? {}) as [TechId, number][]) {
    if ((research[req] ?? 0) < lvl) return `Requiere ${TECHS[req].name} ${lvl}`;
  }
  return null;
}

export function canBuild(p: Planet, building: BuildingId, research: Record<TechId, number> = {} as Record<TechId, number>): BuildCheck {
  const d = BUILDINGS[building];
  if (!d) return { ok: false, reason: `Edificio desconocido: ${building}` };
  if (p.queue.length >= MAX_QUEUE) return { ok: false, reason: "La cola de construcción está llena" };
  const lock = buildingLock(p, building, research);
  if (lock) return { ok: false, reason: lock };
  if (usedFields(p) + (d.fields ?? 1) > p.fields) return { ok: false, reason: "No quedan casillas libres" };
  const level = nextLevel(p, building);
  const cost = buildCost(building, level);
  const missing = missingResources(p, cost);
  if (missing) return { ok: false, reason: missing };
  return { ok: true, cost, level };
}

/** Encola una obra (se paga al encolar). Avanza primero el reloj hasta `nowMs`. */
export function enqueueBuild(state: GameState, planetId: string, building: BuildingId, nowMs: number): BuildCheck {
  advance(state, nowMs);
  const p = getPlanet(state, planetId);
  const check = canBuild(p, building, state.research);
  if (!check.ok) return check;
  for (const r of RESOURCES) p.resources[r] -= check.cost[r];
  p.queue.push({ building, targetLevel: check.level, paid: check.cost, startedAt: null, finishAt: null });
  startBuildHead(state, p, state.now);
  return check;
}

/** Cancela la última obra de la cola y devuelve lo pagado. */
export function cancelLastBuild(state: GameState, planetId: string, nowMs: number): boolean {
  advance(state, nowMs);
  const p = getPlanet(state, planetId);
  const item = p.queue.pop();
  if (!item) return false;
  for (const r of RESOURCES) p.resources[r] += item.paid[r];
  return true;
}

/** Requisitos de una tecnología (laboratorio y tecnologías previas). null si se cumplen. */
export function techLock(state: GameState, planetId: string, tech: TechId): string | null {
  const d = TECHS[tech];
  const p = getPlanet(state, planetId);
  if (p.buildings.laboratorio < d.lab) return d.lab === 1 ? "Requiere un laboratorio" : `Requiere Laboratorio ${d.lab}`;
  for (const [req, lvl] of Object.entries(d.requires ?? {}) as [TechId, number][]) {
    if (state.research[req] < lvl) return `Requiere ${TECHS[req].name} ${lvl}`;
  }
  return null;
}

export function canResearch(state: GameState, planetId: string, tech: TechId): BuildCheck {
  if (!TECHS[tech]) return { ok: false, reason: `Tecnología desconocida: ${tech}` };
  if (state.researchQueue.length >= MAX_RESEARCH_QUEUE) return { ok: false, reason: "La cola de investigación está llena" };
  const lock = techLock(state, planetId, tech);
  if (lock) return { ok: false, reason: lock };
  const level = nextResearchLevel(state, tech);
  const cost = researchCost(tech, level);
  const missing = missingResources(getPlanet(state, planetId), cost);
  if (missing) return { ok: false, reason: missing };
  return { ok: true, cost, level };
}

/** Encola una investigación pagada desde el planeta `planetId`. */
export function enqueueResearch(state: GameState, planetId: string, tech: TechId, nowMs: number): BuildCheck {
  advance(state, nowMs);
  const check = canResearch(state, planetId, tech);
  if (!check.ok) return check;
  const p = getPlanet(state, planetId);
  for (const r of RESOURCES) p.resources[r] -= check.cost[r];
  state.researchQueue.push({ tech, targetLevel: check.level, planetId, paid: check.cost, startedAt: null, finishAt: null });
  startResearchHead(state, state.now);
  return check;
}

/** Cancela la última investigación de la cola y devuelve lo pagado. */
export function cancelLastResearch(state: GameState, nowMs: number): boolean {
  advance(state, nowMs);
  const item = state.researchQueue.pop();
  if (!item) return false;
  const p = getPlanet(state, item.planetId);
  for (const r of RESOURCES) p.resources[r] += item.paid[r];
  return true;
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
