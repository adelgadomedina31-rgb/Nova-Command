import { describe, expect, it } from "vitest";
import {
  advance, createGame, deserialize, serialize, eventRoles, eventTarget, nestVisible, nestSignal, planMission, sendMission,
  type GameState, type WorldEventKind,
} from "../src";

const T0 = Date.UTC(2026, 0, 1);
const HOUR = 3_600_000;

function living(seed = 7): GameState {
  return createGame({ seed, nowMs: T0, speed: 8, livingWorld: true });
}

describe("universo vivo", () => {
  it("las partidas de prueba lo tienen apagado y la real encendido", () => {
    expect(createGame({ seed: 1, nowMs: T0, speed: 1 }).world.off).toBe(true);
    expect(createGame({ seed: 1, nowMs: T0 }).world.off).toBeUndefined();
    expect(living().world.worlds.length).toBeGreaterThan(4);
  });

  it("nacen sucesos de muchos tipos y todos terminan sin atascarse", () => {
    const seen = new Set<WorldEventKind>();
    for (const seed of [3, 7, 11]) {
      const g = living(seed);
      for (let h = 1; h <= 24 * 12; h += 6) {
        advance(g, T0 + h * HOUR);
        for (const e of g.world.events) seen.add(e.kind);
      }
      const stuck = g.world.events.filter((e) => !e.done && e.nextAt < g.now);
      expect(stuck).toEqual([]);
      expect(g.world.events.filter((e) => !e.done).length).toBeLessThanOrEqual(10);
    }
    for (const k of ["mercante", "mineros", "batalla", "pecio", "senales"] as WorldEventKind[]) expect(seen.has(k)).toBe(true);
    expect(seen.size).toBeGreaterThanOrEqual(9);
  });

  it("es determinista y se guarda", () => {
    const a = living(5);
    const b = living(5);
    advance(a, T0 + 72 * HOUR);
    advance(b, T0 + 72 * HOUR);
    expect(a.world.events.map((e) => e.title)).toEqual(b.world.events.map((e) => e.title));
    const c = deserialize(serialize(a));
    advance(c, T0 + 96 * HOUR);
    advance(a, T0 + 96 * HOUR);
    expect(c.world.events.map((e) => e.id)).toEqual(a.world.events.map((e) => e.id));
  });

  it("niebla de guerra: los nidos lejanos solo se ven como señal", () => {
    const g = living(9);
    const far = g.nests.filter((n) => !nestVisible(g, n));
    expect(g.nests.slice(0, 3).every((n) => nestVisible(g, n))).toBe(true);
    for (const n of far) {
      const r = planMission(g, "p1", "ataque", { type: "nido", nestId: n.id }, { caza_ligero: 1 });
      expect(r.ok).toBe(false);
    }
    expect(g.nests.some((n) => nestSignal(g, n)) || far.length === 0).toBe(true);
  });

  it("una flota puede escoltar un convoy y cobra al llegar", () => {
    const g = living(21);
    g.research.propulsion_combustion = 6;
    g.planets[0]!.ships = { fragata: 4 };
    g.planets[0]!.goods = { ...g.planets[0]!.goods, helix: 500_000 };
    let done = false;
    for (let h = 1; h <= 24 * 10 && !done; h++) {
      advance(g, T0 + h * HOUR);
      const e = g.world.events.find((x) => !x.done && x.kind === "mercante" && x.stage === 0);
      if (!e) continue;
      const role = eventRoles(e).find((r) => r.role === "escolta")!;
      const sent = sendMission(g, "p1", "escolta", eventTarget(e, "escolta"), { fragata: 2 }, g.now);
      if (!sent.ok) continue;
      const credits = g.credits;
      advance(g, e.arriveAt! + 1);
      expect(e.done).toBe(true);
      if (e.outcomeGood) expect(g.credits).toBeGreaterThan(credits);
      expect(role.by).toBe(e.departAt);
      done = true;
    }
    expect(done).toBe(true);
  });
});
