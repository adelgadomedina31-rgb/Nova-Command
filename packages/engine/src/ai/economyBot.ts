/**
 * Bot económico sencillo: decide qué construir e investigar sin pantallas.
 * Sirve para simular partidas (ritmo de progreso) y es la base de la
 * economía de las facciones de la IA en fases posteriores.
 */
import { BUILDINGS, RESOURCES, type BuildingId } from "../data/buildings";
import { TECHS, type TechId } from "../data/research";
import {
  advance, buildCost, buildCredits, buildGoods, buildingLock, canBuild, canResearch, capacities, energyBalance, enqueueBuild, enqueueResearch,
  hoursUntilAffordable, nextLevel, nextResearchLevel, researchCost, techLock, type EconomyContext,
} from "../game/economy";
import { getPlanet, type GameState, type Planet } from "../game/state";
import { CHAIN_LINES, LINE_IDS, type LineId } from "../data/chains";
import { goodsShort, lineLock, linePct, setLinePct } from "../game/industry";

const HOUR = 3_600_000;

/** Peso de cada edificio para el bot: más alto = más prioritario a igual coste. */
const WEIGHT: Partial<Record<BuildingId, number>> = {
  // Fase 5b: subir de era es lo primero en cuanto se puede.
  alto_mando: 200,
  mina_ferrita: 1.2,
  mina_silicio: 1.1,
  extractor_helio3: 0.9,
  planta_helix: 0.8,
  deposito_helix: 0.4,
  fabrica_robots: 0.6,
  laboratorio: 0.8,
  // Fase 3: la industria (solo cuando ya se puede construir).
  fundicion: 0.35,
  laminadora: 0.3,
};

/** Tecnologías que investiga el bot, con su peso. */
const TECH_WEIGHT: Partial<Record<TechId, number>> = {
  ingenieria_energetica: 1.3,
  mineria_profunda: 1.2,
  automatizacion: 0.8,
  quimica: 0.5,
  ingenieria_estructural: 0.5,
  electronica: 0.4,
  propulsion_combustion: 0.4,
  refinado: 0.3,
};

const ENERGY_PLANTS: BuildingId[] = ["central_termica", "parque_eolico", "represa_hidro"];

const sum = (c: { ferrita: number; silicio: number; helio3: number }) => c.ferrita + c.silicio + c.helio3;

function energyAfter(p: Planet, b: BuildingId, ctx: EconomyContext): number {
  const copy: Planet = { ...p, buildings: { ...p.buildings, [b]: nextLevel(p, b) } };
  const e = energyBalance(copy, ctx.research);
  return e.produced - e.consumed;
}

function storeFor(r: string): BuildingId {
  return r === "ferrita" ? "almacen_ferrita" : r === "silicio" ? "almacen_silicio" : "tanque_helio3";
}

/** Elige la próxima obra del planeta. */
export function chooseBuilding(p: Planet, ctx: EconomyContext, state?: GameState): BuildingId {
  const cap = capacities(p);
  // 1. Almacén si un recurso está casi lleno.
  for (const r of RESOURCES) if (p.resources[r] > 0.8 * cap[r]) return storeFor(r);
  // 2. Lo más barato (ponderado) de lo que está disponible y se puede llegar a pagar.
  const available = (b: BuildingId) =>
    !buildingLock(p, b, ctx.research, state) && Number.isFinite(hoursUntilAffordable(p, buildCost(b, nextLevel(p, b)), ctx)) &&
    // Fase 5b: el Alto Mando pide además materiales y créditos.
    (b !== "alto_mando" || (!!state && !goodsShort(p, buildGoods(b, nextLevel(p, b))) && state.credits >= buildCredits(b, nextLevel(p, b))));
  const score = (b: BuildingId) => sum(buildCost(b, nextLevel(p, b))) / (WEIGHT[b] ?? 1);
  const candidates = (Object.keys(WEIGHT) as BuildingId[]).filter(available);
  // El laboratorio solo hasta un nivel razonable para la fase.
  const filtered = candidates.filter((b) => b !== "laboratorio" || p.buildings.laboratorio < 1 + Math.floor(p.buildings.mina_ferrita / 4));
  filtered.sort((a, b) => score(a) - score(b));
  const best = filtered[0] ?? "mina_ferrita";
  // 3. Energía si la obra elegida la dejaría en negativo.
  if (BUILDINGS[best].energyUse && energyAfter(p, best, ctx) < 0) {
    const plants = ENERGY_PLANTS.filter(available);
    plants.sort((a, b) => sum(buildCost(a, nextLevel(p, a))) / energyGain(p, a, ctx) - sum(buildCost(b, nextLevel(p, b))) / energyGain(p, b, ctx));
    if (plants[0]) return plants[0];
  }
  return best;
}

function energyGain(p: Planet, b: BuildingId, ctx: EconomyContext): number {
  const before = energyBalance(p, ctx.research).produced;
  const copy: Planet = { ...p, buildings: { ...p.buildings, [b]: nextLevel(p, b) } };
  return Math.max(1e-6, energyBalance(copy, ctx.research).produced - before);
}

/** Elige la próxima investigación (o null si no hay nada razonable). */
export function chooseResearch(state: GameState, planetId: string): TechId | null {
  const p = getPlanet(state, planetId);
  const ctx = { speed: state.speed, research: state.research };
  const options = (Object.keys(TECH_WEIGHT) as TechId[]).filter(
    (t) => !techLock(state, planetId, t) && Number.isFinite(hoursUntilAffordable(p, researchCost(t, nextResearchLevel(state, t)), ctx)),
  );
  options.sort(
    (a, b) =>
      sum(researchCost(a, nextResearchLevel(state, a))) / (TECH_WEIGHT[a] ?? 1) -
      sum(researchCost(b, nextResearchLevel(state, b))) / (TECH_WEIGHT[b] ?? 1),
  );
  return options[0] ?? null;
}

/**
 * Fase 3: el bot aprende la cadena. Enciende las líneas que puede usar en las
 * plantas que tiene (no la Nano-fabricación, que cobra créditos). De las tres
 * recetas de componentes elige la que puede pagar: xenón, iridio o sin raros.
 */
export function chooseIndustryLines(state: GameState, planetId: string): LineId[] {
  const p = getPlanet(state, planetId);
  const out: LineId[] = [];
  const comp: LineId = (p.goods?.xenon ?? 0) > 1 ? "c_componentes_xenon" : (p.goods?.iridio ?? 0) > 1 ? "c_componentes_iridio" : "c_componentes_basico";
  for (const id of LINE_IDS) {
    const l = CHAIN_LINES[id];
    if (l.credits || (p.buildings[l.plant] ?? 0) <= 0 || lineLock(state, id)) continue;
    if (l.plant === "fabrica_componentes" && id !== comp) continue;
    out.push(id);
  }
  return out;
}

function runIndustry(state: GameState, planetId: string) {
  const p = getPlanet(state, planetId);
  const want = new Set(chooseIndustryLines(state, planetId));
  for (const id of LINE_IDS) {
    const on = linePct(p, id) > 0;
    if (want.has(id) && !on) setLinePct(state, planetId, id, 100, state.now);
    else if (!want.has(id) && on) setLinePct(state, planetId, id, 0, state.now);
  }
}

/** Juega la economía de un planeta hasta `untilMs`, construyendo e investigando siempre que pueda. */
export function runEconomyBot(state: GameState, planetId: string, untilMs: number): GameState {
  for (let guard = 0; guard < 1_000_000 && state.now < untilMs; guard++) {
    const p = getPlanet(state, planetId);
    const ctx = { speed: state.speed, research: state.research };
    runIndustry(state, planetId);

    // Investigación: si el laboratorio está libre y la próxima se paga pronto, se investiga.
    if (state.researchQueue.length === 0 && p.buildings.laboratorio > 0) {
      const tech = chooseResearch(state, planetId);
      if (tech && canResearch(state, planetId, tech).ok) {
        enqueueResearch(state, planetId, tech, state.now);
        continue;
      }
    }

    const nextEvent = Math.min(
      untilMs,
      p.queue[0]?.finishAt ?? Infinity,
      state.researchQueue[0]?.finishAt ?? Infinity,
    );
    if (p.queue.length > 0) {
      advance(state, nextEvent);
      continue;
    }
    const b = chooseBuilding(p, ctx, state);
    if (canBuild(p, b, state.research, {}, state).ok) {
      enqueueBuild(state, planetId, b, state.now);
      continue;
    }
    let wait = hoursUntilAffordable(p, buildCost(b, nextLevel(p, b)), ctx);
    // Si hay una investigación pendiente de pagar, también se espera por ella.
    if (state.researchQueue.length === 0 && p.buildings.laboratorio > 0) {
      const tech = chooseResearch(state, planetId);
      if (tech) wait = Math.min(wait, hoursUntilAffordable(p, researchCost(tech, nextResearchLevel(state, tech)), ctx));
    }
    if (!Number.isFinite(wait)) {
      // No se puede pagar nunca (falta almacén): ampliar el almacén que limite.
      const cost = buildCost(b, nextLevel(p, b));
      const cap = capacities(p);
      const r = RESOURCES.find((x) => cost[x] > cap[x]);
      if (r && canBuild(p, storeFor(r), state.research, {}, state).ok) enqueueBuild(state, planetId, storeFor(r), state.now);
      else advance(state, Math.min(nextEvent, state.now + HOUR));
      continue;
    }
    advance(state, Math.min(nextEvent, state.now + Math.max(60_000, Math.ceil(wait * HOUR))));
  }
  return state;
}


