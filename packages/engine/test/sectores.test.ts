import { describe, expect, it } from "vitest";
import {
  CONTESTED_GALAXY, GALAXIES, colonyCheck, createGame, deserialize, generateSystem, homePlanet, isNatalHome, legacyHome, natalReserved, natalSlots,
  npcWorldAt, outpostCheck, pickNatalSlot, region, regionOf, regionSystems, sameSector, sectorStatus, serialize, sectorOf, type GameState,
} from "../src";

const T0 = 1_700_000_000_000;
const SEEDS = [1, 42, 2024];
const allSlots = (seed: number) => Array.from({ length: GALAXIES }, (_, i) => natalSlots(seed, i + 1)).flat();

/** Una partida de antes de los sectores: natal al azar, fuera del reparto. */
function oldGame(): GameState {
  for (let seed = 1; ; seed++) {
    const c = legacyHome(seed);
    if (c.galaxy === CONTESTED_GALAXY || ![1, 3, 5].includes(regionOf(c.system)) || natalSlots(seed, c.galaxy).some((s) => s.system === c.system)) continue;
    const g = createGame({ seed, nowMs: T0 });
    for (const p of g.planets) Object.assign(p, { coords: { ...c }, body: p.kind === "planeta" ? `p${c.position}` : `p${c.position}l1` });
    return g;
  }
}

describe("sectores natales", () => {
  it("hay 120: 15 por galaxia, ninguno en la galaxia en disputa y siempre en región segura", () => {
    for (const seed of SEEDS) {
      const slots = allSlots(seed);
      expect(slots).toHaveLength(120);
      expect(natalSlots(seed, CONTESTED_GALAXY)).toHaveLength(0);
      for (const s of slots) expect(region(seed, s.galaxy, s.region).security).toBe("alta");
      for (let g = 1; g <= GALAXIES; g++) for (const r of [2, 4]) expect(region(seed, g, r).security).not.toBe("alta");
    }
  });

  it("dos vecinos quedan a 11 sistemas o más", () => {
    for (const seed of SEEDS) {
      for (let g = 1; g <= GALAXIES; g++) {
        const s = natalSlots(seed, g).map((x) => x.system);
        for (let i = 1; i < s.length; i++) expect(s[i]! - s[i - 1]!).toBeGreaterThanOrEqual(11);
      }
    }
  });

  it("todos los natales ofrecen lo mismo: planeta de 163 casillas, una luna, otro planeta habitable y un cinturón", () => {
    for (const seed of SEEDS) {
      for (const s of allSlots(seed)) {
        const sys = generateSystem(seed, s.galaxy, s.system);
        const home = sys.bodies.find((b) => b.id === `p${s.position}`)!;
        expect([home.type, home.habitability, home.fields, home.biome]).toEqual(["templado", 100, 163, "equilibrado"]);
        expect(sys.bodies.filter((b) => b.parent === home.id)).toHaveLength(1);
        expect(sys.bodies.some((b) => b.kind === "planeta" && b.id !== home.id && b.habitability >= 60 && b.fields >= 120)).toBe(true);
        expect(sys.bodies.some((b) => b.kind === "asteroide")).toBe(true);
        expect(new Set(sys.bodies.map((b) => b.id)).size).toBe(sys.bodies.length);
      }
    }
  });

  it("dos jugadores del mismo universo ven exactamente las mismas regiones", () => {
    const a = createGame({ seed: 7, nowMs: T0 });
    const b = createGame({ seed: 7, nowMs: T0, taken: [homePlanet(a).coords] });
    const [ha, hb] = [homePlanet(a).coords, homePlanet(b).coords];
    expect(sameSector(ha, hb)).toBe(false);
    for (const h of [ha, hb]) {
      expect(regionSystems(7, h.galaxy, regionOf(h.system), ha)).toEqual(regionSystems(7, h.galaxy, regionOf(h.system), hb));
      expect(region(7, h.galaxy, regionOf(h.system), ha)).toEqual(region(7, h.galaxy, regionOf(h.system), hb));
    }
  });

  it("caben 120 jugadores en 120 sectores, por regiones, y luego avisa de que está lleno", () => {
    const taken: { galaxy: number; system: number }[] = [];
    for (let i = 0; i < 120; i++) {
      const s = pickNatalSlot(3, taken, (i * 0.37) % 1);
      expect(s).not.toBeNull();
      taken.push(s!);
      if (i === 4) expect(new Set(taken.map((t) => `${t.galaxy}:${regionOf(t.system)}`)).size).toBe(1);
    }
    expect(new Set(taken.map((t) => `${t.galaxy}:${sectorOf(t.system)}`)).size).toBe(120);
    expect(pickNatalSlot(3, taken, 0.5)).toBeNull();
    expect(() => createGame({ seed: 3, nowMs: T0, taken })).toThrow(/lleno/);
  });

  it("la partida nueva empieza en su sector y nadie ocupa los natales ajenos", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const g = createGame({ seed, nowMs: T0 });
      const h = homePlanet(g);
      expect(isNatalHome(seed, h.coords)).toBe(true);
      const others = natalSlots(seed, h.coords.galaxy).filter((s) => !sameSector(s, h.coords));
      for (const s of others) {
        expect(g.nests.some((n) => n.coords.galaxy === s.galaxy && n.coords.system === s.system)).toBe(false);
        expect(npcWorldAt(g, s, s.position)).toBeUndefined();
      }
    }
  });

  it("un natal libre no se coloniza ni admite puestos, pero el resto de su sistema sí", () => {
    const g = createGame({ seed: 11, nowMs: T0, speed: 1 });
    const s = natalSlots(11, homePlanet(g).coords.galaxy).find((x) => sectorStatus(g, x) === "libre")!;
    const c = { galaxy: s.galaxy, system: s.system, position: s.position };
    expect(natalReserved(g, c, s.position)).toBe(true);
    expect(colonyCheck(g, c, `p${s.position}`)).toMatchObject({ ok: false, reason: expect.stringMatching(/reservado/) });
    expect(outpostCheck(g, c, `p${s.position}l1`)).toMatchObject({ ok: false, reason: expect.stringMatching(/reservado/) });
    const other = generateSystem(11, s.galaxy, s.system).bodies.find((b) => b.kind === "planeta" && b.position !== s.position && b.habitability >= 60)!;
    expect(colonyCheck(g, { ...c, position: other.position }, other.id).ok).toBe(true);
  });

  it("una partida de antes conserva su natal, su sistema y su sector", () => {
    const g = deserialize(serialize(oldGame()));
    const h = homePlanet(g).coords;
    expect(isNatalHome(g.seed, h)).toBe(false);
    expect(region(g.seed, h.galaxy, regionOf(h.system), h).security).toBe("alta");
    const mine = generateSystem(g.seed, h.galaxy, h.system, h).bodies.find((b) => b.id === `p${h.position}`)!;
    expect([mine.type, mine.fields]).toEqual(["templado", 163]);
    const slot = natalSlots(g.seed, h.galaxy).find((s) => sameSector(s, h))!;
    expect(sectorStatus(g, slot)).toBe("tuyo");
    expect(natalReserved(g, slot, slot.position)).toBe(false);
    // Los natales ajenos no le añaden cinturones: sus cúmulos siguen igual.
    for (const s of allSlots(g.seed).filter((x) => !sameSector(x, h))) {
      const belts = (home?: typeof h) => generateSystem(g.seed, s.galaxy, s.system, home).bodies.filter((b) => b.kind === "asteroide").map((b) => b.id);
      expect(belts().length).toBeGreaterThan(0);
      expect(belts(h).every((id) => belts().includes(id))).toBe(true);
    }
  });
});
