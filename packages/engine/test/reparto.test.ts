import { describe, expect, it } from "vitest";
import {
  GALAXIES, NEUTRAL_GALAXY, SYSTEMS_PER_GALAXY, canAmbush, colonyCheck, convoyRiskParts, createGame, deserialize, enrich, foundSettlement, generateSystem, homePlanet, isNatalHome, legacyHome, natalReserved,
  natalSlots, npcWorldAt, outpostCheck, pickNatalSlot, region, regionOf, regionSystems, securityAt, serialize, systemAt, systemClusters, systemRole, type GameState, type WorldEvent,
} from "../src";

const T0 = 1_700_000_000_000;
const SEEDS = [1, 42, 2024];
const allSlots = (seed: number) => Array.from({ length: GALAXIES }, (_, i) => natalSlots(seed, i + 1)).flat();

/** Una partida de antes del reparto: natal al azar. */
function oldGame(): GameState {
  for (let seed = 1; ; seed++) {
    const c = legacyHome(seed);
    if (c.galaxy === NEUTRAL_GALAXY) continue;
    const g = createGame({ seed, nowMs: T0 });
    for (const p of g.planets) Object.assign(p, { coords: { ...c }, body: p.kind === "planeta" ? `p${c.position}` : `p${c.position}l1` });
    return g;
  }
}

describe("universo repartido: un jugador por sistema", () => {
  it("caben 2.000 jugadores: 50 por región en 8 galaxias, ninguno en la neutral", () => {
    for (const seed of SEEDS) {
      const slots = allSlots(seed);
      expect(slots).toHaveLength(2000);
      expect(new Set(slots.map((s) => `${s.galaxy}:${s.system}`)).size).toBe(2000);
      const perRegion = new Map<string, number>();
      for (const s of slots) perRegion.set(`${s.galaxy}:${s.region}`, (perRegion.get(`${s.galaxy}:${s.region}`) ?? 0) + 1);
      expect(perRegion.size).toBe(40);
      expect([...perRegion.values()].every((n) => n === 50)).toBe(true);
      expect(natalSlots(seed, NEUTRAL_GALAXY)).toHaveLength(0);
    }
  });

  it("de cada 100 sistemas: 50 natales, 30 libres, 15 de NPC y 5 de frontera", () => {
    const n = { natal: 0, libre: 0, npc: 0, frontera: 0 };
    for (let system = 1; system <= 100; system++) n[systemRole({ galaxy: 1, system })]++;
    expect(n).toEqual({ natal: 50, libre: 30, npc: 15, frontera: 5 });
  });

  it("todos los sistemas natales ofrecen lo mismo", () => {
    for (const seed of SEEDS) {
      for (const s of allSlots(seed)) {
        const { bodies } = generateSystem(seed, s.galaxy, s.system);
        const home = bodies.find((b) => b.id === `p${s.position}`)!;
        const others = bodies.filter((b) => b.kind === "planeta" && b.id !== home.id);
        const ok = home.type === "templado" && home.habitability === 100 && home.fields === 163 && home.biome === "equilibrado"
          && bodies.filter((b) => b.parent === home.id).length === 1
          && others.length >= 1 && others.length <= 2 && others.some((b) => b.habitability >= 60 && b.fields >= 120 && bodies.some((m) => m.parent === b.id))
          && bodies.filter((b) => b.kind === "asteroide").length === 3
          && new Set(bodies.map((b) => b.id)).size === bodies.length
          && new Set([...others, home, bodies.find((b) => b.kind === "asteroide")!].map((b) => b.position)).size === others.length + 2;
        expect(ok, `[${seed}] ${s.galaxy}:${s.system}`).toBe(true);
      }
    }
  });

  it("dos jugadores del mismo universo ven exactamente los mismos sistemas", () => {
    const a = createGame({ seed: 7, nowMs: T0 });
    const b = createGame({ seed: 7, nowMs: T0, taken: [homePlanet(a).coords] });
    const [ha, hb] = [homePlanet(a).coords, homePlanet(b).coords];
    expect(`${ha.galaxy}:${ha.system}`).not.toBe(`${hb.galaxy}:${hb.system}`);
    // Quien llega a la vez cae en la misma región.
    expect([hb.galaxy, regionOf(hb.system)]).toEqual([ha.galaxy, regionOf(ha.system)]);
    expect(regionSystems(7, ha.galaxy, regionOf(ha.system), ha)).toEqual(regionSystems(7, ha.galaxy, regionOf(ha.system), hb));
    expect(region(7, ha.galaxy, regionOf(ha.system), ha)).toEqual(region(7, ha.galaxy, regionOf(ha.system), hb));
  });

  it("reparte 2.000 jugadores llenando región a región y luego avisa de que está lleno", () => {
    const taken: { galaxy: number; system: number }[] = [];
    for (let i = 0; i < 2000; i++) {
      const s = pickNatalSlot(3, taken, (i * 0.37) % 1);
      if (!s) break;
      taken.push(s);
      if (i === 49) expect(new Set(taken.map((t) => `${t.galaxy}:${regionOf(t.system)}`)).size).toBe(1);
    }
    expect(new Set(taken.map((t) => `${t.galaxy}:${t.system}`)).size).toBe(taken.length);
    expect(taken.length).toBeGreaterThanOrEqual(1999);
    expect(pickNatalSlot(3, taken, 0.5)).toBeNull();
    expect(() => createGame({ seed: 3, nowMs: T0, taken })).toThrow(/lleno/);
  });

  it("la partida nueva empieza en un sistema natal, y los nidos y mundos NPC en los suyos", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const g = createGame({ seed, nowMs: T0 });
      expect(isNatalHome(seed, homePlanet(g).coords)).toBe(true);
      const npc = [...g.nests, ...g.world.worlds].map((x) => x.coords);
      expect(npc.every((c) => systemRole(c) === "npc")).toBe(true);
      expect(new Set(npc.map((c) => c.system)).size).toBe(npc.length);
      expect(g.world.worlds.length).toBeGreaterThanOrEqual(8);
      expect(g.world.worlds.every((w) => npcWorldAt(g, w.coords, w.coords.position) === w)).toBe(true);
    }
  });

  it("la región de los jugadores es segura; los sistemas de frontera, sin ley", () => {
    const g = createGame({ seed: 5, nowMs: T0 });
    const { galaxy } = homePlanet(g).coords;
    for (let system = 1; system <= SYSTEMS_PER_GALAXY; system++) {
      expect(securityAt(g, { galaxy, system, position: 1 })).toBe(systemRole({ galaxy, system }) === "frontera" ? "sin_ley" : "alta");
    }
  });

  it("el natal de otro jugador no se toca, pero en su sistema caben varios puestos avanzados", () => {
    const g = createGame({ seed: 11, nowMs: T0, speed: 1 });
    const h = homePlanet(g).coords;
    const s = natalSlots(11, h.galaxy).find((x) => x.system !== h.system)!;
    const c = { galaxy: s.galaxy, system: s.system, position: s.position };
    expect(natalReserved(g, c, s.position)).toBe(true);
    expect(colonyCheck(g, c, `p${s.position}`)).toMatchObject({ ok: false, reason: expect.stringMatching(/reservado/) });
    expect(outpostCheck(g, c, `p${s.position}l1`)).toMatchObject({ ok: false, reason: expect.stringMatching(/reservado/) });
    const rocks = systemAt(g, c).bodies.filter((b) => b.kind === "asteroide");
    for (const b of rocks) {
      const at = { ...c, position: b.position };
      expect(outpostCheck(g, at, b.id).ok).toBe(true);
      foundSettlement(g, at, b, "puesto", T0);
    }
    expect(g.planets.filter((p) => p.kind === "puesto" && p.coords.system === s.system)).toHaveLength(3);
  });

  it("la galaxia 5 es tierra de nadie: más mena y más rara, botín doble y emboscadas más fáciles", () => {
    const g = createGame({ seed: 5, nowMs: T0 });
    const h = homePlanet(g).coords;
    const ore = (galaxy: number) => {
      const all = Array.from({ length: 200 }, (_, i) => systemClusters(g, { galaxy, system: i + 1 })).flat().flatMap((c) => c.asteroids);
      const sum = (xs: typeof all) => xs.reduce((a, x) => a + x.amount, 0);
      return { total: sum(all), rare: sum(all.filter((x) => x.ore === "neodimio" || x.ore === "titanita")) / sum(all) };
    };
    const [five, mine] = [ore(NEUTRAL_GALAXY), ore(h.galaxy)];
    expect(five.total).toBeGreaterThan(mine.total * 1.8);
    expect(five.rare).toBeGreaterThan(mine.rare * 1.5);

    const at = (galaxy: number, system: number) => ({ galaxy, system, position: 5 });
    const frontier = Array.from({ length: 100 }, (_, i) => i + 1).find((system) => systemRole({ galaxy: h.galaxy, system }) === "frontera")!;
    expect(convoyRiskParts(g, at(5, 50), at(5, 50), 0).base).toBeCloseTo(2 * convoyRiskParts(g, at(h.galaxy, frontier), at(h.galaxy, frontier), 0).base);
    expect(canAmbush(g, at(5, 50))).toBe(true);
    expect(canAmbush(g, h)).toBe(false);

    const e = { loot: { ferrita: 100, silicio: 50, helio3: 10 }, goods: { neodimio: 7 }, reward: 1000 } as unknown as WorldEvent;
    enrich(e);
    expect([e.loot, e.goods, e.reward]).toEqual([{ ferrita: 200, silicio: 100, helio3: 20 }, { neodimio: 14 }, 2000]);
  });

  it("una partida de antes conserva su universo y no reserva nada", () => {
    const g = deserialize(serialize(oldGame()));
    const h = homePlanet(g).coords;
    expect(isNatalHome(g.seed, h)).toBe(false);
    expect(region(g.seed, h.galaxy, regionOf(h.system), h).security).toBe("alta");
    const mine = systemAt(g, h).bodies.find((b) => b.id === `p${h.position}`)!;
    expect([mine.type, mine.fields]).toEqual(["templado", 163]);
    const s = natalSlots(g.seed, h.galaxy).find((x) => x.system !== h.system)!;
    expect(natalReserved(g, s, s.position)).toBe(false);
  });
});
