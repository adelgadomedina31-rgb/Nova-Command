import { describe, expect, it } from "vitest";
import { MemoryStorage, SCHEMA_VERSION, createGame, deserialize, enqueueBuild, loadGame, saveGame, serialize } from "../src/index";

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
});
