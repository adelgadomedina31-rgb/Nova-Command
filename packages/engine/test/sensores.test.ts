import { describe, expect, it } from "vitest";
import {
  SENSORS, advance, createGame, deserialize, incomingRaids, planMission, raidIntel, raidTitle, serialize, visibleRaids, warningFraction,
  type GameState,
} from "../src/index";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);

/** Partida hasta que sale la primera incursión, con el nivel de Sensores dado. */
function launched(sensores: number, seed = 5): GameState {
  const g = createGame({ seed, nowMs: T0, speed: 1 });
  g.research.sensores = sensores;
  g.planets[0]!.defenses = { centinela: 6 };
  const first = Math.min(...g.nests.map((n) => n.nextRaidAt));
  advance(g, first + 1);
  expect(g.raids.length).toBeGreaterThan(0);
  return g;
}

describe("sensores: aviso anticipado de incursiones", () => {
  it("la parte del vuelo que se ve crece con el nivel y tiene tope", () => {
    expect(warningFraction(0)).toBeCloseTo(0.12);
    expect(warningFraction(7)).toBeCloseTo(0.54);
    expect(warningFraction(20)).toBeCloseTo(SENSORS.maxFraction);
  });

  it("sin sensores, la incursión no se ve al salir: aparece cuando le queda el 12 % del vuelo", () => {
    const g = launched(0);
    const r = g.raids[0]!;
    const flight = r.arriveAt - r.launchAt;
    const expected = Math.max(r.launchAt, Math.min(r.arriveAt - flight * 0.12, r.arriveAt - SENSORS.minWarningMs));
    expect(r.detectedAt).toBeCloseTo(expected, -1);
    expect(r.detectedAt).toBeGreaterThan(r.launchAt);
    expect(visibleRaids(g)).toHaveLength(0);
    expect(incomingRaids(g, r.planetId)).toHaveLength(0);
    expect(g.log.some((e) => e.type === "incursion_detectada")).toBe(false);
    advance(g, r.detectedAt + 1);
    expect(visibleRaids(g)).toHaveLength(1);
    const log = g.log.find((e) => e.type === "incursion_detectada")!;
    expect(log.at).toBe(r.detectedAt);
  });

  it("más sensores, antes se ve", () => {
    const low = launched(0).raids[0]!;
    const high = launched(7).raids[0]!;
    expect(high.arriveAt - high.detectedAt).toBeGreaterThan(low.arriveAt - low.detectedAt);
  });

  it("el aviso sale a su hora aunque la partida avance de golpe (juego cerrado)", () => {
    const g = createGame({ seed: 5, nowMs: T0, speed: 1 });
    const first = Math.min(...g.nests.map((n) => n.nextRaidAt));
    advance(g, first + 1);
    const r = g.raids[0]!;
    const g2 = createGame({ seed: 5, nowMs: T0, speed: 1 });
    advance(g2, r.arriveAt - 1);
    const log = g2.log.find((e) => e.type === "incursion_detectada")!;
    expect(log.at).toBe(r.detectedAt);
  });

  it("siempre hay al menos 5 minutos reales de aviso si el vuelo es más largo", () => {
    const g = launched(0);
    const r = g.raids[0]!;
    if (r.arriveAt - r.launchAt > SENSORS.minWarningMs) expect(r.arriveAt - r.detectedAt).toBeGreaterThanOrEqual(SENSORS.minWarningMs);
  });

  it("no se puede interceptar lo que aún no se ve", () => {
    const g = launched(0);
    const r = g.raids[0]!;
    g.planets[0]!.ships = { fragata: 5 };
    const target = { type: "incursion" as const, raidId: r.id, planetId: r.planetId };
    const before = planMission(g, "p1", "ataque", target, { fragata: 5 });
    expect(before.ok).toBe(false);
    if (!before.ok) expect(before.reason).toMatch(/sensores/);
    advance(g, r.detectedAt + 1);
    const after = planMission(g, "p1", "ataque", target, { fragata: 5 });
    if (!after.ok) expect(after.reason).not.toMatch(/sensores/);
  });

  it("la información depende del nivel: hora, tamaño, composición, quién y qué busca", () => {
    const at = (lvl: number) => raidIntel(launched(lvl).raids[0]!);
    const l0 = at(0);
    expect(l0.size).toBeUndefined();
    expect(l0.ships).toBeUndefined();
    expect(l0.source).toBeUndefined();
    const l2 = at(2);
    expect(l2.size).toBeDefined();
    expect(l2.ships).toBeUndefined();
    const l4 = at(4);
    expect(l4.ships).toBeDefined();
    expect(l4.objective).toBeUndefined();
    const l6 = at(6);
    expect(l6.source).toBeTruthy();
    expect(l6.objective).toBeDefined();
    expect(raidTitle(launched(0).raids[0]!)).toBe("Flota hostil no identificada");
    expect(raidTitle(launched(6).raids[0]!)).toMatch(/^Incursión de /);
  });

  it("migra una partida v17: las incursiones en vuelo ya se veían", () => {
    const g = launched(3);
    const raw = JSON.parse(serialize(g)) as Record<string, unknown> & { raids: Record<string, unknown>[] };
    for (const r of raw.raids) {
      delete r.detectedAt;
      delete r.intelLevel;
      delete r.announced;
      delete r.source;
    }
    raw.schemaVersion = 17;
    const m = deserialize(JSON.stringify(raw));
    const r = m.raids[0]!;
    expect(r.detectedAt).toBe(r.launchAt);
    expect(r.intelLevel).toBe(3);
    expect(r.announced).toBe(true);
    expect(r.source).toBeTruthy();
    advance(m, m.now + HOUR / 100);
    expect(m.log.filter((e) => e.type === "incursion_detectada")).toHaveLength(g.log.filter((e) => e.type === "incursion_detectada").length);
  });
});
