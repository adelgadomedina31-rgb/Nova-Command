/**
 * Bot de campaña de la fase 2: juega la economía con el bot económico y,
 * en cuanto puede, investiga lo necesario para el hangar, fabrica cazas y
 * ataca el nido pirata más débil. Sirve para comprobar el ritmo del
 * documento ("primera batalla contra un nido pirata en la primera semana")
 * y es la base de las facciones de la IA.
 */
import { TECHS, type TechId } from "../data/research";
import { advance, canBuild, canResearch, enqueueBuild, enqueueResearch } from "../game/economy";
import { canProduce, enqueueProduction, enqueueRepair, fleetLimits, maxAffordable, planMission, sendMission } from "../game/fleet";
import { getPlanet, type GameState } from "../game/state";
import { runEconomyBot } from "./economyBot";

const HOUR = 3_600_000;

/** Tecnologías para el primer caza, en orden. */
const FIGHTER_TECHS: [TechId, number][] = [
  ["ingenieria_estructural", 1],
  ["quimica", 1],
  ["propulsion_combustion", 1],
  ["balistica", 1],
];

/** Defensas que mantiene el bot. */
const DEFENSE_GOAL: [string, number][] = [
  ["centinela", 4],
  ["enjambre", 4],
  ["centinela", 8],
];

export interface CampaignOptions {
  /** Cuántos cazas reunir antes de atacar (por defecto, lo que cabe en la flota). */
  fighters?: number;
  /** Margen sobre el ataque: no ataca nidos de nivel mayor que este. */
  maxTier?: number;
}

/** Ids de nidos atacables, del más débil al más fuerte. */
function targets(state: GameState, maxTier: number) {
  return state.nests.filter((n) => n.destroyedAt === null && n.tier <= maxTier).sort((a, b) => a.tier - b.tier);
}

/** Un paso de decisiones militares (no avanza el reloj). */
export function militaryStep(state: GameState, planetId: string, opts: CampaignOptions = {}) {
  const p = getPlanet(state, planetId);
  const maxTier = opts.maxTier ?? 1;

  // 1. Investigación para los cazas.
  if (state.researchQueue.length === 0) {
    const next = FIGHTER_TECHS.find(([t, n]) => state.research[t] < n);
    if (next && TECHS[next[0]] && canResearch(state, planetId, next[0]).ok) enqueueResearch(state, planetId, next[0], state.now);
  }

  // 2. Hangar.
  if (p.buildings.hangar === 0 && p.queue.length === 0 && canBuild(p, "hangar", state.research).ok) {
    enqueueBuild(state, planetId, "hangar", state.now);
  }
  if (p.buildings.hangar === 0) return;

  // 3. Cazas hasta llenar los puestos militares.
  const lim = fleetLimits(p);
  const want = opts.fighters ?? lim.squadron * lim.military;
  const queued = p.production.hangar.reduce((a, q) => a + (q.unitId === "caza_ligero" ? q.count - q.done : 0), 0);
  const have = (p.ships.caza_ligero ?? 0) + p.damaged.filter((d) => d.id === "caza_ligero").length;
  const inFlight = state.missions.reduce((a, m) => a + (m.ships.caza_ligero ?? 0) + m.damaged.length, 0);
  const missing = want - have - queued - inFlight;
  if (missing > 0 && p.production.hangar.length < 2) {
    const n = Math.min(missing, maxAffordable(p, "caza_ligero"));
    if (n > 0) enqueueProduction(state, planetId, "caza_ligero", n, state.now);
  }

  // Reparar los cazas dañados cuando el hangar está libre.
  if (p.production.hangar.length === 0 && p.damaged.some((d) => d.id === "caza_ligero")) {
    enqueueRepair(state, planetId, "caza_ligero", state.now);
  }

  // 4. Defensas ligeras una vez hay cazas para atacar.
  if (have + inFlight >= want) {
    if (p.buildings.centro_defensa === 0 && p.queue.length === 0 && canBuild(p, "centro_defensa", state.research).ok)
      enqueueBuild(state, planetId, "centro_defensa", state.now);
    if (p.buildings.centro_defensa > 0 && p.production.centro_defensa.length === 0) {
      for (const [id, target] of DEFENSE_GOAL) {
        const queuedD = p.production.centro_defensa.reduce((a, q) => a + (q.unitId === id ? q.count - q.done : 0), 0);
        const n = Math.min(target - (p.defenses[id] ?? 0) - queuedD, maxAffordable(p, id));
        if (n > 0 && canProduce(state, planetId, id, n).ok) {
          enqueueProduction(state, planetId, id, n, state.now);
          break;
        }
      }
    }
  }

  // 5. Ataque cuando la flota está completa.
  if (state.missions.some((m) => m.kind === "ataque")) return;
  const ready = p.ships.caza_ligero ?? 0;
  if (ready < Math.min(want, lim.squadron * lim.military)) return;
  for (const nest of targets(state, maxTier)) {
    const ships = { caza_ligero: Math.min(ready, lim.squadron * lim.military) };
    if (planMission(state, planetId, "ataque", { type: "nido", nestId: nest.id }, ships).ok) {
      sendMission(state, planetId, "ataque", { type: "nido", nestId: nest.id }, ships, state.now);
      return;
    }
  }
}

/** Juega la partida hasta `untilMs` tomando decisiones militares cada `stepH` horas (por defecto, 1 hora de partida). */
export function runCampaignBot(state: GameState, planetId: string, untilMs: number, opts: CampaignOptions = {}, stepH = 1 / state.speed): GameState {
  while (state.now < untilMs) {
    militaryStep(state, planetId, opts);
    const until = Math.min(untilMs, state.now + stepH * HOUR);
    runEconomyBot(state, planetId, until);
    advance(state, until);
  }
  return state;
}
