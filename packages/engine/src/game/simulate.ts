/**
 * Fase 10 · «Simular combate»: antes de enviar un ataque, repite la batalla
 * muchas veces contra lo que sabes del enemigo (escaneo, sonda, sensores o
 * Embajada) y da la probabilidad de ganar, las pérdidas esperadas y una
 * batalla de muestra para verla en el visor ronda a ronda.
 *
 * No toca la partida: trabaja sobre una copia. Es determinista (las semillas
 * son fijas), así que el mismo plan da siempre el mismo resultado.
 */
import { SIEGE, resolveBattle } from "../combat/battle";
import type { BattleInput, BattleResult, FleetInput, SideInput, SideResult } from "../combat/types";
import { PIRATE_TIERS } from "../data/pirates";
import { SHIP_CLASSES } from "../data/ships";
import { npcSideOfWorld, worldById } from "./diplomacy";
import { SIEGE_LAYERS, SPACE_APPROACH, defenseFleets, groups, playerBonus, sendMission, teamFleets, type FleetOrders } from "./fleet";
import type { GameState, Mission, MissionTarget } from "./state";
import { siegeTerrainAt } from "./terrain";

/** Lo que sabes del enemigo (naves y, en un asedio, defensas). */
export interface SimEnemy {
  ships: Record<string, number>;
  defenses?: Record<string, number>;
}

/** Una flota del envío que se simula. */
export interface SimLaunch {
  planetId: string;
  ships: Record<string, number>;
  orders?: FleetOrders;
}

export interface SimResult {
  runs: number;
  /** Probabilidad (0–1) de victoria, derrota y empate. */
  win: number;
  loss: number;
  draw: number;
  avgRounds: number;
  /** Parte (0–1) del valor de tu flota que se pierde de media, y de la enemiga. */
  myLoss: number;
  enemyLoss: number;
  /** Naves que pierdes de media, por clase. */
  myLostByClass: Record<string, number>;
  terrainId: string;
  siege: boolean;
  /** Una batalla de muestra (la que más se parece a la media) para el visor. */
  sample: BattleResult;
}

const cost = (id: string) => {
  const c = SHIP_CLASSES[id]?.cost;
  return c ? c.ferrita + c.silicio + c.helio3 : 0;
};

const valueOf = (side: SideResult, which: "start" | "lost") =>
  Object.entries(side.byClass).reduce((a, [id, c]) => {
    const all = c.destroyed + c.disabled + c.lostInRetreat + c.survived;
    const n = which === "start" ? all : c.destroyed + c.disabled + c.lostInRetreat;
    return a + n * cost(id);
  }, 0);

/** Prepara la batalla tal como se libraría al llegar (sin cambiar la partida). */
function buildInput(state: GameState, launches: SimLaunch[], target: MissionTarget, enemy: SimEnemy): { ok: true; input: Omit<BattleInput, "seed"> } | { ok: false; reason: string } {
  const g = structuredClone(state) as GameState;
  const team: Mission[] = [];
  for (const l of launches) {
    const r = sendMission(g, l.planetId, "ataque", target, l.ships, g.now, l.orders ?? {});
    if (!r.ok) return { ok: false, reason: r.reason };
    team.push(r.value);
  }
  if (team.length === 0) return { ok: false, reason: "Elige naves para simular." };
  const attacker: SideInput = { name: "Tus fuerzas", fleets: teamFleets(g, team, undefined, g.now), bonus: playerBonus(g.research) };
  let defender: SideInput;
  let terrainId = "abierto";
  let siege = false;
  if (target.type === "nido") {
    const nest = state.nests.find((n) => n.id === target.nestId);
    if (!nest) return { ok: false, reason: "Ese nido ya no está." };
    const t = PIRATE_TIERS[nest.tier - 1]!;
    const fleets: FleetInput[] = [{ name: `Piratas de ${nest.name}`, commander: { level: t.commander, stars: 0 }, doctrine: "defensa", groups: groups(enemy.ships, [], t.pilots), layer: 0 }];
    if (enemy.defenses && Object.values(enemy.defenses).some((n) => n > 0)) fleets.push(...defenseFleets(enemy.defenses, { level: t.commander, stars: 0 }, "defensa", t.pilots, undefined, undefined, undefined));
    defender = { name: nest.name, fleets: fleets.filter((f) => f.groups.length > 0) };
    terrainId = nest.terrainId ?? "abierto";
    siege = true;
  } else if (target.type === "mundo") {
    const w = worldById(state, target.worldId);
    if (!w) return { ok: false, reason: "Ese mundo ya no está." };
    const side = npcSideOfWorld(state, w);
    const fleets: FleetInput[] = [];
    if (Object.values(enemy.ships).some((n) => n > 0)) fleets.push({ name: side.name, commander: { level: side.commander, stars: 0 }, doctrine: "defensa", groups: groups(enemy.ships, [], side.pilots), layer: 0 });
    if (enemy.defenses && Object.values(enemy.defenses).some((n) => n > 0)) fleets.push(...defenseFleets(enemy.defenses, { level: side.commander, stars: 0 }, "defensa", side.pilots, undefined, undefined, undefined));
    defender = { name: side.name, fleets };
    terrainId = siegeTerrainAt(state, w.coords, `p${w.coords.position}`);
    siege = true;
  } else {
    // Intercepciones y sucesos: batalla en el espacio, tripulaciones de nivel medio.
    defender = { name: "Enemigo", fleets: [{ name: "Enemigo", commander: { level: 2, stars: 0 }, doctrine: "defensa", groups: groups(enemy.ships, [], 2) }] };
  }
  if (defender.fleets.every((f) => f.groups.length === 0)) return { ok: false, reason: "No sabes de ninguna nave ni defensa enemiga: espía antes para simular." };
  return {
    ok: true,
    input: {
      attacker, defender, terrainId,
      approach: siege ? SIEGE.approach : SPACE_APPROACH,
      ...(siege ? { siege: true, maxRounds: SIEGE.maxRounds, layerNames: SIEGE_LAYERS } : {}),
      noQuarter: team.some((m) => m.noQuarter),
    },
  };
}

/**
 * Simula `runs` veces un ataque contra lo que sabes del enemigo.
 * Devuelve el reparto de resultados y una batalla de muestra.
 */
export function simulateAttack(
  state: GameState, launches: SimLaunch[], target: MissionTarget, enemy: SimEnemy, runs = 120,
): { ok: true; value: SimResult } | { ok: false; reason: string } {
  const built = buildInput(state, launches, target, enemy);
  if (!built.ok) return built;
  const n = Math.max(1, Math.min(1000, Math.floor(runs)));
  const tally = { atacante: 0, defensor: 0, empate: 0 };
  let rounds = 0;
  let myLoss = 0;
  let enemyLoss = 0;
  const lostBy: Record<string, number> = {};
  const all: { seed: number; loss: number; winner: BattleResult["winner"] }[] = [];
  for (let i = 0; i < n; i++) {
    const seed = 7919 + i * 104_729;
    const r = resolveBattle({ ...built.input, seed });
    tally[r.winner]++;
    rounds += r.roundsFought;
    const mStart = valueOf(r.atacante, "start");
    const eStart = valueOf(r.defensor, "start");
    const ml = mStart > 0 ? valueOf(r.atacante, "lost") / mStart : 0;
    myLoss += ml;
    enemyLoss += eStart > 0 ? valueOf(r.defensor, "lost") / eStart : 0;
    for (const [id, c] of Object.entries(r.atacante.byClass)) {
      const k = c.destroyed + c.disabled + c.lostInRetreat;
      if (k > 0) lostBy[id] = (lostBy[id] ?? 0) + k;
    }
    all.push({ seed, loss: ml, winner: r.winner });
  }
  const win = tally.atacante / n;
  const loss = tally.defensor / n;
  const draw = tally.empate / n;
  // Muestra: el resultado más frecuente, con las pérdidas más cercanas a la media.
  const common = (["atacante", "defensor", "empate"] as const).reduce((a, b) => (tally[b] > tally[a] ? b : a), "atacante" as BattleResult["winner"]);
  const avg = myLoss / n;
  const pick = all.filter((x) => x.winner === common).sort((a, b) => Math.abs(a.loss - avg) - Math.abs(b.loss - avg))[0] ?? all[0]!;
  const sample = resolveBattle({ ...built.input, seed: pick.seed });
  const myLostByClass: Record<string, number> = {};
  for (const [id, k] of Object.entries(lostBy)) myLostByClass[id] = Math.round((k / n) * 10) / 10;
  return {
    ok: true,
    value: {
      runs: n, win, loss, draw, avgRounds: rounds / n, myLoss: avg, enemyLoss: enemyLoss / n, myLostByClass,
      terrainId: built.input.terrainId ?? "abierto", siege: !!built.input.siege, sample,
    },
  };
}
