/**
 * Mapa táctico: cúmulos estelares separados, estrellas que no se tapan y
 * objetos del mapa (flotas, nidos, sucesos) con su bando.
 */
import { describe, expect, it } from "vitest";
import { createGame, homePlanet, regionOf, regionSystems, sendMission } from "@nova/engine";
import { CLUSTER_MARGIN, MIN_STAR_GAP, clusterLinks, layoutRegion } from "../src/galaxy/layout";
import { dangerSystems, regionObjects, sideOf } from "../src/galaxy/objects";
import { raidReadout, regionFlights } from "../src/galaxy/model";

const T0 = Date.UTC(2026, 0, 1);

describe("mapa táctico: cúmulos estelares", () => {
  const cases: [number, number, number][] = [[7, 5, 3], [1, 1, 1], [42, 9, 1], [3, 2, 5], [99, 4, 2]];

  it("ninguna estrella tapa a otra (ni vista desde arriba)", () => {
    for (const [seed, g, r] of cases) {
      const L = layoutRegion(seed, regionSystems(seed, g, r));
      const ps = [...L.pos.values()];
      for (let i = 0; i < ps.length; i++) {
        for (let j = i + 1; j < ps.length; j++) {
          expect(Math.hypot(ps[i]![0] - ps[j]![0], ps[i]![2] - ps[j]![2])).toBeGreaterThanOrEqual(MIN_STAR_GAP - 0.05);
        }
      }
    }
  });

  it("los discos de los cúmulos no se solapan y cada sistema cae dentro del suyo", () => {
    for (const [seed, g, r] of cases) {
      const L = layoutRegion(seed, regionSystems(seed, g, r));
      expect(L.clusters).toHaveLength(10);
      for (let i = 0; i < L.clusters.length; i++) {
        const a = L.clusters[i]!;
        for (let j = i + 1; j < L.clusters.length; j++) {
          const b = L.clusters[j]!;
          expect(Math.hypot(a.center[0] - b.center[0], a.center[2] - b.center[2]) - a.radius - b.radius).toBeGreaterThanOrEqual(CLUSTER_MARGIN - 0.05);
        }
        for (const s of a.systems) {
          const p = L.pos.get(s)!;
          expect(Math.hypot(p[0] - a.center[0], p[2] - a.center[2])).toBeLessThanOrEqual(a.radius);
          expect(L.clusterOf.get(s)).toBe(a.id);
        }
      }
    }
  });

  it("es determinista y une cada cúmulo con un árbol (n − 1 líneas)", () => {
    const sys = regionSystems(7, 5, 3);
    const a = layoutRegion(7, sys);
    const b = layoutRegion(7, regionSystems(7, 5, 3));
    expect([...a.pos.entries()]).toEqual([...b.pos.entries()]);
    expect(clusterLinks(a)).toHaveLength(sys.length - a.clusters.length);
  });
});

describe("mapa táctico: lo que vive en el mapa", () => {
  function setup() {
    const g = createGame({ seed: 7, nowMs: T0, livingWorld: true });
    const home = homePlanet(g).coords;
    const systems = regionSystems(g.seed, home.galaxy, regionOf(home.system), home);
    return { g, home, systems };
  }

  it("tu flota atracada aparece en tu sistema natal como tuya", () => {
    const { g, home, systems } = setup();
    homePlanet(g).ships.crucero = 3;
    const docked = regionObjects(g, systems).find((o) => o.kind === "atracada");
    expect(docked?.system).toBe(home.system);
    expect(docked?.side).toBe("propio");
    expect(docked?.ships).toBeGreaterThanOrEqual(3);
  });

  it("lo que no es tuyo sale como de otro jugador (multijugador)", () => {
    const { g } = setup();
    expect(sideOf(g, g.player.id)).toBe("propio");
    expect(sideOf(g, "j2")).toBe("jugador");
    const p = homePlanet(g);
    p.owner = "j2";
    p.ships.crucero = 1;
    const { systems } = setup();
    expect(regionObjects(g, systems).find((o) => o.kind === "atracada")?.side).toBe("jugador");
  });

  it("los vuelos llevan su ficha y el peligro marca el sistema", () => {
    const { g, home, systems } = setup();
    const p = homePlanet(g);
    p.ships.sonda = (p.ships.sonda ?? 0) + 1;
    const other = systems.find((s) => s.system !== home.system)!;
    expect(sendMission(g, p.id, "exploracion", { type: "sistema", coords: { galaxy: home.galaxy, system: other.system, position: 1 } }, { sonda: 1 }, g.now).ok).toBe(true);
    const f = regionFlights(g, systems).find((x) => x.kind === "propia")!;
    expect(f.ref.type).toBe("mision");
    const danger = dangerSystems([], [other.system]);
    expect(danger.get(other.system)).toBe("rojo");
  });
});

describe("mapa táctico: incursiones detectadas", () => {
  function withRaid(intelLevel: number) {
    const g = createGame({ seed: 7, nowMs: T0, livingWorld: true });
    const home = homePlanet(g);
    const systems = regionSystems(g.seed, home.coords.galaxy, regionOf(home.coords.system), home.coords);
    const nest = g.nests.find((n) => !n.gone && n.destroyedAt === null) ?? g.nests[0]!;
    g.raids = [{
      id: 901, nestId: nest.id, planetId: home.id, ships: { fragata: 12 }, launchAt: g.now - 60_000, arriveAt: g.now + 400_000,
      detectedAt: g.now - 1000, intelLevel, announced: true, source: nest.name,
    } as never];
    return { g, home, systems };
  }

  it("sin Sensores 6 se ve llegar a tu planeta, pero desde fuera del mapa (no delata el origen)", () => {
    const { g, home, systems } = withRaid(2);
    const f = regionFlights(g, systems).find((x) => x.kind === "incursion")!;
    expect(f).toBeDefined();
    expect(f.to).toBe(home.coords.system);
    expect(f.from).toBe(-1);
    expect(typeof f.entry).toBe("number");
    const o = regionObjects(g, systems).find((x) => x.kind === "incursion")!;
    expect(o.system).toBe(home.coords.system);
    expect(o.label).toBe("Flota hostil no identificada");
    expect(dangerSystems(regionObjects(g, systems), []).get(home.coords.system)).toBe("rojo");
  });

  it("con Sensores 6 se sabe quién ataca", () => {
    const { g, systems } = withRaid(6);
    const o = regionObjects(g, systems).find((x) => x.kind === "incursion")!;
    expect(o.label).not.toBe("Flota hostil no identificada");
    expect(o.ships).toBe(12);
  });

  it("una incursión aún no detectada no aparece", () => {
    const { g, systems } = withRaid(2);
    g.raids![0]!.detectedAt = g.now + 10_000;
    expect(regionFlights(g, systems).some((x) => x.kind === "incursion")).toBe(false);
    expect(regionObjects(g, systems).some((x) => x.kind === "incursion")).toBe(false);
  });
});

describe("mapa táctico: detalle de una incursión según Sensores", () => {
  function raidAt(intelLevel: number) {
    const g = createGame({ seed: 7, nowMs: T0, livingWorld: true });
    const home = homePlanet(g);
    const nest = g.nests.find((n) => !n.gone && n.destroyedAt === null) ?? g.nests[0]!;
    const r = {
      id: 902, nestId: nest.id, planetId: home.id, ships: { fragata: 12 }, launchAt: g.now - 100_000, arriveAt: g.now + 300_000,
      detectedAt: g.now - 1000, intelLevel, announced: true, source: nest.name, objective: "saqueo",
    } as never;
    g.raids = [r];
    return { g, r };
  }

  it("sin Sensores solo se sabe cuándo llega", () => {
    const { g, r } = raidAt(0);
    const ro = raidReadout(g, r);
    expect(ro.arriveAt).toBe(g.now + 300_000);
    expect(ro.percent).toBeUndefined();
    expect(ro.distanceLeft).toBeUndefined();
    expect(ro.ships).toBeUndefined();
    expect(ro.source).toBeUndefined();
    expect(ro.next).toMatch(/Sensores 2/);
  });

  it("Sensores 2: tamaño, % del viaje y distancia aproximada", () => {
    const { g, r } = raidAt(2);
    const ro = raidReadout(g, r);
    expect(ro.percent).toBe(25);
    expect(ro.size).toBeDefined();
    expect(ro.distanceExact).toBe(false);
    expect((ro.distanceLeft ?? 0) % 500).toBe(0);
    expect(ro.ships).toBeUndefined();
  });

  it("Sensores 4: naves y distancia exacta; Sensores 6: quién, desde dónde y qué busca", () => {
    const four = raidReadout(raidAt(4).g, raidAt(4).r);
    expect(four.ships).toBe(12);
    expect(four.distanceExact).toBe(true);
    expect(four.source).toBeUndefined();
    const six = raidAt(6);
    const ro = raidReadout(six.g, six.r);
    expect(ro.source).toBeDefined();
    expect(ro.origin).toMatch(/^\[\d+:\d+:\d+\]$/);
    expect(ro.objective).toBe("Saqueo");
    expect(ro.next).toBeNull();
  });
});
