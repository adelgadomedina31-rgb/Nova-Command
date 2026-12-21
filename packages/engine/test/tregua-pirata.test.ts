import { describe, expect, it } from "vitest";
import { PIRATES, SCHEMA_VERSION, advance, createGame, deserialize, serialize, type GameState } from "../src/index";

const T0 = Date.UTC(2026, 0, 1);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Avanza de 10 en 10 minutos sin dejar que las flotas lleguen a combatir y anota cada incursión pirata. */
function watch(g: GameState, days: number) {
  const seen: { launchAt: number; arriveAt: number }[] = [];
  const start = g.now;
  for (let t = start + HOUR / 6; t <= start + days * DAY; t += HOUR / 6) {
    advance(g, t);
    for (const r of g.raids) if (!r.civId) seen.push({ launchAt: r.launchAt, arriveAt: r.arriveAt });
    g.raids = [];
  }
  return seen.sort((a, b) => a.launchAt - b.launchAt);
}

describe("tregua pirata entre oleadas", () => {
  it("a x8, entre una incursión y la siguiente pasan al menos 36 horas reales, contando todos los nidos", () => {
    const g = createGame({ seed: 5, nowMs: T0, speed: 8 });
    const raids = watch(g, 20);
    expect(raids.length).toBeGreaterThanOrEqual(5);
    for (let i = 1; i < raids.length; i++) {
      const gap = raids[i]!.launchAt - raids[i - 1]!.arriveAt;
      expect(gap).toBeGreaterThanOrEqual((PIRATES.calmH * 0.75 * HOUR) / 8 - 1);
      expect(gap).toBeLessThanOrEqual(4 * DAY);
    }
  });

  it("varios nidos listos a la vez no atacan juntos: sale uno y los demás esperan", () => {
    const g = createGame({ seed: 5, nowMs: T0, speed: 1 });
    const at = Math.min(...g.nests.map((n) => n.nextRaidAt));
    for (const n of g.nests) n.nextRaidAt = at;
    advance(g, at + 1);
    expect(g.raids).toHaveLength(1);
    expect(g.piratesCalmUntil).toBeGreaterThanOrEqual(g.raids[0]!.arriveAt + PIRATES.calmH * 0.75 * HOUR);
    const waiting = g.nests.filter((n) => n.id !== g.raids[0]!.nestId).map((n) => n.nextRaidAt);
    expect(Math.min(...waiting)).toBeGreaterThanOrEqual(g.piratesCalmUntil);
    // Cada uno con su turno, no todos en el mismo instante.
    expect(new Set(waiting).size).toBe(waiting.length);
  });

  it("tras la tregua suele atacar un nido fuerte, no los más pequeños", () => {
    let strong = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const g = createGame({ seed, nowMs: T0, speed: 1 });
      const at = T0 + 40 * DAY;
      g.nests = g.nests.slice(0, 3); // niveles 1, 2 y 3
      for (const n of g.nests) n.nextRaidAt = at;
      g.piratesCalmUntil = at + DAY;
      advance(g, at + 1);
      const first = g.nests.reduce((a, b) => (b.nextRaidAt < a.nextRaidAt ? b : a));
      if (first.tier === 3) strong++;
    }
    expect(strong).toBeGreaterThan(20);
  });

  it("una partida v34 conserva las incursiones en vuelo y empieza una tregua tras la última", () => {
    const g = createGame({ seed: 5, nowMs: T0, speed: 8 });
    const raid = { id: 900, nestId: g.nests[0]!.id, planetId: g.planets[0]!.id, ships: { caza_ligero: 3 }, launchAt: T0, arriveAt: T0 + 2 * HOUR, detectedAt: T0, intelLevel: 0 };
    const old = JSON.parse(serialize({ ...g, raids: [raid] }));
    old.schemaVersion = 34;
    delete old.piratesCalmUntil;
    const m = deserialize(JSON.stringify(old));
    expect(m.schemaVersion).toBe(SCHEMA_VERSION);
    expect(m.raids).toHaveLength(1);
    expect(m.piratesCalmUntil).toBe(T0 + 2 * HOUR + 2 * DAY);
  });
});
