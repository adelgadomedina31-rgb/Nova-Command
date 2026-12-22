/**
 * Bot de campaña de la fase 2: juega la economía con el bot económico y,
 * en cuanto puede, investiga lo necesario para el hangar, fabrica cazas y
 * ataca el nido pirata más débil. Sirve para comprobar el ritmo del
 * documento ("primera batalla contra un nido pirata en la primera semana")
 * y es la base de las facciones de la IA.
 */
import { TECHS, type TechId } from "../data/research";
import { SHIP_CLASSES } from "../data/ships";
import { advance, canBuild, canResearch, enqueueBuild, enqueueResearch } from "../game/economy";
import { rearmFleet } from "../game/army";
import { canProduce, enqueueProduction, enqueueRepair, fleetLimits, maxAffordable, planMission, sendMission } from "../game/fleet";
import { CENTER_OF, centerTier } from "../data/centers";
import { centerLevel } from "../game/centers";
import { colonyCheck, isExplored, outpostCheck, systemAt } from "../game/colonies";
import { getPlanet, type GameState } from "../game/state";
import { altoMandoLevel, eraMilestones, erasOn } from "../game/capital";
import type { BuildingId } from "../data/buildings";
import { chooseBuilding, runEconomyBot } from "./economyBot";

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
  if (p.buildings.hangar === 0 && p.queue.length === 0 && canBuild(p, "hangar", state.research, {}, state).ok) {
    enqueueBuild(state, planetId, "hangar", state.now);
  }
  if (p.buildings.hangar === 0) return;

  // 3. Cazas: unos pocos escuadrones al principio, más con hangar y astillero (las flotas ya no tienen puestos).
  const lim = fleetLimits(p);
  const h = p.buildings.hangar, a = p.buildings.astillero_pequeno;
  const squads = 2 + (h >= 3 ? 1 : 0) + (a >= 1 ? 1 : 0) + (h >= 5 && a >= 3 ? 2 : 0);
  const want = opts.fighters ?? lim.squadron * squads;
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
    if (p.buildings.centro_defensa === 0 && p.queue.length === 0 && canBuild(p, "centro_defensa", state.research, {}, state).ok)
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
  if (ready < want) return;
  rearmFleet(state, planetId, 100); // reposta la munición antes de salir
  for (const nest of targets(state, maxTier)) {
    const ships = { caza_ligero: Math.min(ready, want) };
    if (planMission(state, planetId, "ataque", { type: "nido", nestId: nest.id }, ships).ok) {
      sendMission(state, planetId, "ataque", { type: "nido", nestId: nest.id }, ships, state.now);
      return;
    }
  }
}

/** Tecnologías para la nave colonizadora (fase 3), en orden. */
const COLONY_TECHS: [TechId, number][] = [
  ["quimica", 2],
  ["ingenieria_energetica", 2],
  ["ingenieria_estructural", 2],
  ["terraformacion", 1],
];

/**
 * Expansión (fase 3): investiga Terraformación, sube el astillero pequeño a 4,
 * fabrica una colonizadora y una nave de avanzada y funda una colonia y un puesto avanzado en el
 * sistema natal. Después construye en ellos con el bot económico.
 */
export function expansionStep(state: GameState, planetId: string) {
  const p = getPlanet(state, planetId);
  const fightersDone = FIGHTER_TECHS.every(([t, n]) => state.research[t] >= n) && p.buildings.hangar > 0;
  if (!fightersDone) return;

  if (state.researchQueue.length === 0) {
    const next = COLONY_TECHS.find(([t, n]) => state.research[t] < n);
    if (next && canResearch(state, planetId, next[0]).ok) enqueueResearch(state, planetId, next[0], state.now);
  }
  const colonies = state.planets.filter((x) => x.id !== planetId && x.kind === "planeta").length;
  const outposts = state.planets.filter((x) => x.kind === "puesto").length;
  const flying = (k: string) => state.missions.filter((m) => m.kind === k).length;
  const wantColony = colonies + flying("colonizacion") === 0;
  const wantOutpost = outposts + flying("puesto") === 0;
  if (!wantColony && !wantOutpost) {
    if (p.helixPct === 0) delete p.helixPct;
    return;
  }

  // Astillero pequeño 4 (pide hangar 2).
  if (p.queue.length === 0) {
    const need = p.buildings.hangar < 2 ? "hangar" : p.buildings.astillero_pequeno < 4 ? "astillero_pequeno" : null;
    if (need && canBuild(p, need, state.research, {}, state).ok) enqueueBuild(state, planetId, need, state.now);
  }

  // Colonizadora para la colonia y nave de avanzada para el puesto.
  const have = (id: string) => (p.ships[id] ?? 0) + p.production.astillero_pequeno.reduce((a, q) => a + (q.unitId === id ? q.count - q.done : 0), 0);
  const wants: [string, boolean][] = [["colonizadora", wantColony], ["nave_avanzada", wantOutpost]];
  let helioShort = false;
  for (const [id, want] of wants) {
    if (!want || have(id) > 0) continue;
    if (canProduce(state, planetId, id, 1).ok) enqueueProduction(state, planetId, id, 1, state.now);
    else if (p.resources.helio3 < SHIP_CLASSES[id]!.cost.helio3) helioShort = true;
  }
  // La Planta de hélix se come el helio-3: se para mientras falte para estas naves.
  if (helioShort) p.helixPct = 0;
  else if (p.helixPct === 0) delete p.helixPct;

  // Destinos en el sistema natal (ya explorado).
  if (!isExplored(state, p.coords)) return;
  const sys = systemAt(state, p.coords);
  if (wantColony && (p.ships.colonizadora ?? 0) > 0) {
    const best = sys.bodies.filter((b) => colonyCheck(state, p.coords, b.id).ok).sort((a, b) => b.habitability - a.habitability)[0];
    if (best) {
      const target = { type: "cuerpo" as const, coords: { ...p.coords, position: best.position }, body: best.id };
      if (planMission(state, planetId, "colonizacion", target, { colonizadora: 1 }).ok) {
        sendMission(state, planetId, "colonizacion", target, { colonizadora: 1 }, state.now);
        return;
      }
    }
  }
  if (wantOutpost && (p.ships.nave_avanzada ?? 0) > 0) {
    const asOutpost = (id: string) => {
      const c = outpostCheck(state, p.coords, id);
      return c.ok && c.kind === "puesto";
    };
    const site = sys.bodies.find((b) => b.kind === "asteroide" && asOutpost(b.id)) ?? sys.bodies.find((b) => asOutpost(b.id));
    if (site) {
      const target = { type: "cuerpo" as const, coords: { ...p.coords, position: site.position }, body: site.id };
      if (planMission(state, planetId, "puesto", target, { nave_avanzada: 1 }).ok) sendMission(state, planetId, "puesto", target, { nave_avanzada: 1 }, state.now);
    }
  }
}

/** Una obra en cada colonia y puesto que tenga la cola vacía. */
function settlementsStep(state: GameState, homeId: string) {
  const ctx = { speed: state.speed, research: state.research };
  for (const q of state.planets) {
    if (q.id === homeId || q.kind === "luna" || q.queue.length > 0) continue;
    // Primero el centro principal; después, su siguiente nivel cuando lo pide lo que toca construir.
    const pick = chooseBuilding(q, ctx);
    const b = centerLevel(q) < Math.max(1, centerTier(pick)) ? CENTER_OF[q.kind ?? "planeta"] : pick;
    if (canBuild(q, b, state.research, {}, state).ok) enqueueBuild(state, q.id, b, state.now);
  }
}

/** Juega la partida hasta `untilMs` tomando decisiones militares cada `stepH` horas (por defecto, 1 hora de partida). */
/**
 * Fase 5b: persigue los hitos de la siguiente era del Alto Mando que dependen
 * de la capital (tecnologías y edificios); las colonias llegan por la expansión.
 */
export function eraStep(state: GameState, planetId: string) {
  if (!erasOn(state)) return;
  const p = getPlanet(state, planetId);
  for (const r of eraMilestones(state, altoMandoLevel(state) + 1)) {
    if (r.ok) continue;
    if (r.kind === "tecnologia" && state.researchQueue.length === 0 && canResearch(state, planetId, r.id as TechId).ok) {
      enqueueResearch(state, planetId, r.id as TechId, state.now);
    } else if (r.kind === "edificio" && p.queue.length === 0 && canBuild(p, r.id as BuildingId, state.research, {}, state).ok) {
      enqueueBuild(state, planetId, r.id as BuildingId, state.now);
    }
  }
}

export function runCampaignBot(state: GameState, planetId: string, untilMs: number, opts: CampaignOptions = {}, stepH = 1 / state.speed): GameState {
  while (state.now < untilMs) {
    militaryStep(state, planetId, opts);
    expansionStep(state, planetId);
    eraStep(state, planetId);
    settlementsStep(state, planetId);
    const until = Math.min(untilMs, state.now + stepH * HOUR);
    runEconomyBot(state, planetId, until);
    advance(state, until);
  }
  return state;
}
