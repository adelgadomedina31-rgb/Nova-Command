import { describe, expect, it } from "vitest";
import { MemoryStorage, SCHEMA_VERSION, advance, createGame, deserialize, enqueueBuild, homeOf, loadGame, saveGame, serialize, type GameState } from "../src/index";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);

describe("guardado", () => {
  it("ida y vuelta sin perder nada", () => {
    const g = createGame({ seed: 3, nowMs: T0, speed: 1 });
    enqueueBuild(g, "p1", "mina_silicio", T0);
    expect(deserialize(serialize(g))).toEqual(g);
  });

  it("al cargar se pone al día con lo que pasó sin conexión", async () => {
    const storage = new MemoryStorage();
    const g = createGame({ seed: 3, nowMs: T0, speed: 1 });
    enqueueBuild(g, "p1", "mina_ferrita", T0);
    await saveGame(storage, "principal", g);
    const loaded = await loadGame(storage, "principal", T0 + 24 * HOUR);
    expect(loaded!.now).toBe(T0 + 24 * HOUR);
    expect(loaded!.planets[0]!.buildings.mina_ferrita).toBe(2);
    expect(loaded!.planets[0]!.resources.ferrita).toBeGreaterThan(g.planets[0]!.resources.ferrita);
  });

  it("rechaza partidas de una versión más nueva", () => {
    const g = createGame({ seed: 3, nowMs: T0, speed: 1 });
    const json = serialize({ ...g, schemaVersion: SCHEMA_VERSION + 1 });
    expect(() => deserialize(json)).toThrow(/más nueva/);
  });

  it("devuelve null si no hay partida", async () => {
    expect(await loadGame(new MemoryStorage(), "nada", T0)).toBeNull();
  });

  it("migra una partida v16: guarda el planeta natal aunque no sea el primero y pone dueño a todo", () => {
    const g = createGame({ seed: 5, nowMs: T0, speed: 1 });
    const raw = JSON.parse(serialize(g)) as Record<string, unknown> & { planets: Record<string, unknown>[]; player: Record<string, unknown> };
    // Una partida v16 no tenía homeId, ni id de jugador, ni dueños.
    delete raw.homeId;
    delete raw.player.id;
    for (const p of raw.planets) delete p.owner;
    raw.planets.reverse();
    raw.schemaVersion = 16;
    const m = deserialize(JSON.stringify(raw));
    expect(m.schemaVersion).toBe(SCHEMA_VERSION);
    expect(m.homeId).toBe("p1");
    expect(homeOf(m).id).toBe("p1");
    expect(m.player.id).toBe("j1");
    expect(m.planets.every((p) => p.owner === "j1")).toBe(true);
  });
});

describe("el reloj da lo mismo de golpe que a pasos", () => {
  const snapshot = (g: GameState) =>
    g.planets.map((p) => ({ id: p.id, b: { ...p.buildings }, r: { ...p.resources }, goods: { ...p.goods } }));

  it("3 días de golpe y en 1.000 pasos acaban igual", () => {
    const make = () => {
      const g = createGame({ seed: 11, nowMs: T0, speed: 1 });
      enqueueBuild(g, "p1", "mina_ferrita", T0);
      enqueueBuild(g, "p1", "mina_silicio", T0);
      enqueueBuild(g, "p1", "central_termica", T0);
      return g;
    };
    const span = 3 * 24 * HOUR;
    const a = make();
    advance(a, T0 + span);
    const b = make();
    for (let i = 1; i <= 1000; i++) advance(b, T0 + Math.round((span * i) / 1000));
    const sa = snapshot(a);
    const sb = snapshot(b);
    for (let i = 0; i < sa.length; i++) {
      expect(sb[i]!.b).toEqual(sa[i]!.b);
      for (const k of Object.keys(sa[i]!.r) as (keyof (typeof sa)[number]["r"])[]) expect(sb[i]!.r[k]).toBeCloseTo(sa[i]!.r[k], 3);
      for (const k of Object.keys(sa[i]!.goods)) expect((sb[i]!.goods as Record<string, number>)[k] ?? 0).toBeCloseTo((sa[i]!.goods as Record<string, number>)[k] ?? 0, 3);
    }
  });
});
