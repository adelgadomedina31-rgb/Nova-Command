/**
 * Bot económico sencillo: decide qué construir sin pantallas. Sirve para
 * simular partidas en la fase 0 (ritmo de progreso) y es la base de la
 * economía de las facciones de la IA en fases posteriores.
 */
import { BUILDINGS, RESOURCES, type BuildingId } from "../data/buildings";
import {
  advance, buildCost, canBuild, capacities, enqueueBuild, energyBalance, hoursUntilAffordable, nextLevel,
} from "../game/economy";
import { getPlanet, type GameState, type Planet } from "../game/state";

const HOUR = 3_600_000;

/** Peso de cada edificio para el bot: más alto = más prioritario a igual coste. */
const WEIGHT: Partial<Record<BuildingId, number>> = {
  mina_ferrita: 1.2,
  mina_silicio: 1.1,
  extractor_helio3: 0.9,
  fabrica_robots: 0.6,
};

function energyAfter(p: Planet, b: BuildingId): number {
  const copy: Planet = { ...p, buildings: { ...p.buildings, [b]: nextLevel(p, b) } };
  const e = energyBalance(copy);
  return e.produced - e.consumed;
}

/** Elige la próxima obra del planeta. */
export function chooseBuilding(p: Planet, speed: GameState["speed"] = 1): BuildingId {
  const cap = capacities(p);
  // 1. Almacén si un recurso está casi lleno.
  for (const r of RESOURCES) {
    if (p.resources[r] > 0.8 * cap[r]) return r === "ferrita" ? "almacen_ferrita" : r === "silicio" ? "almacen_silicio" : "tanque_helio3";
  }
  // 2. Energía si la próxima mina la dejaría en negativo.
  const candidates = (Object.keys(WEIGHT) as BuildingId[]).filter((b) => {
    const req = BUILDINGS[b].requires ?? {};
    const unlocked = Object.entries(req).every(([k, v]) => p.buildings[k as BuildingId] >= (v ?? 0));
    // Descarta lo que pide un recurso que todavía no se produce.
    return unlocked && Number.isFinite(hoursUntilAffordable(p, buildCost(b, nextLevel(p, b)), speed));
  });
  const score = (b: BuildingId) => {
    const c = buildCost(b, nextLevel(p, b));
    return (c.ferrita + c.silicio + c.helio3) / (WEIGHT[b] ?? 1);
  };
  candidates.sort((a, b) => score(a) - score(b));
  const best = candidates[0] ?? "mina_ferrita";
  if (BUILDINGS[best].energyUse && energyAfter(p, best) < 0) {
    const plants: BuildingId[] = p.buildings.central_termica >= 3 ? ["central_termica", "parque_eolico"] : ["central_termica"];
    const usable = plants.filter((b) => !(b === "central_termica" && p.fossilReserve <= 0));
    usable.sort((a, b) => score(a) - score(b));
    return usable[0] ?? "parque_eolico";
  }
  return best;
}

/** Juega la economía de un planeta hasta `untilMs`, construyendo siempre que pueda. */
export function runEconomyBot(state: GameState, planetId: string, untilMs: number): GameState {
  for (let guard = 0; guard < 1_000_000 && state.now < untilMs; guard++) {
    const p = getPlanet(state, planetId);
    if (p.queue.length > 0) {
      advance(state, Math.min(untilMs, p.queue[0]!.finishAt ?? untilMs));
      continue;
    }
    const b = chooseBuilding(p, state.speed);
    const check = canBuild(p, b);
    if (check.ok) {
      enqueueBuild(state, planetId, b, state.now);
      continue;
    }
    const wait = hoursUntilAffordable(p, buildCost(b, nextLevel(p, b)), state.speed);
    if (!Number.isFinite(wait)) {
      // No se puede pagar nunca (falta almacén o producción): ampliar el almacén que limite.
      const cost = buildCost(b, nextLevel(p, b));
      const cap = capacities(p);
      const r = RESOURCES.find((x) => cost[x] > cap[x]);
      const store: BuildingId = r === "silicio" ? "almacen_silicio" : r === "helio3" ? "tanque_helio3" : "almacen_ferrita";
      if (canBuild(p, store).ok) enqueueBuild(state, planetId, store, state.now);
      else advance(state, Math.min(untilMs, state.now + HOUR));
      continue;
    }
    advance(state, Math.min(untilMs, state.now + Math.max(60_000, Math.ceil(wait * HOUR))));
  }
  return state;
}
