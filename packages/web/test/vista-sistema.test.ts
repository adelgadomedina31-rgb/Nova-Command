/**
 * El interior de un sistema: cada cosa en su sitio, cada flota junto al mundo
 * que la tiene, y solo lo que sabes.
 */
import { describe, expect, it } from "vitest";
import { createGame, foundSettlement, homePlanet, regionOf, regionSystems, sendMission, systemAt, type GameState } from "@nova/engine";
import { refKey, regionIcons, regionObjects, systemBadges } from "../src/galaxy/objects";
import { formation, missionHulls } from "../src/galaxy/ships";
import { systemView, type SystemView } from "../src/galaxy/system-view";

const T0 = Date.UTC(2026, 0, 1);

function setup(seed = 7) {
  const g = createGame({ seed, nowMs: T0, livingWorld: true });
  const home = homePlanet(g);
  const sys = systemAt(g, home.coords);
  const settle = (find: (b: (typeof sys.bodies)[number]) => boolean, kind: "planeta" | "puesto") => {
    const b = sys.bodies.find(find)!;
    return foundSettlement(g, { ...home.coords, position: b.position }, b, kind, T0);
  };
  return { g, home, sys, settle };
}
const node = (v: SystemView, key: string) => v.nodes.find((n) => n.key === key)!;
const raid = (g: GameState, planetId: string, intelLevel: number) => {
  const nest = g.nests[0]!;
  g.raids = [{ id: 901, nestId: nest.id, planetId, ships: { interceptor: 5 }, launchAt: T0 - 1000, arriveAt: T0 + 60_000, detectedAt: T0 - 500, intelLevel, announced: true, source: nest.name, pilots: 1 } as unknown as GameState["raids"][number]];
  return nest;
};

describe("vista del sistema", () => {
  it("separa la flota de la capital, la de la colonia, la de la luna y la del puesto", () => {
    const { g, home, sys, settle } = setup();
    const colony = settle((b) => b.kind === "planeta" && b.id !== home.body, "planeta");
    const moon = g.planets.find((p) => p.kind === "luna")!;
    const post = settle((b) => b.kind === "asteroide", "puesto");
    [home, colony, moon, post].forEach((p, i) => (p.ships = { crucero: i + 1 }));
    const v = systemView(g, sys);
    expect([home, colony, moon, post].map((p) => {
      const n = node(v, p.body);
      return [n.chip, n.objects.filter((o) => o.kind === "atracada").map((o) => o.ships)];
    })).toEqual([["Capital", [1]], ["Colonia", [2]], ["Luna", [3]], ["Puesto avanzado", [4]]]);
  });

  it("enseña todos los cuerpos de un sistema explorado, sin que se pisen", () => {
    for (const seed of [1, 7, 42, 99]) {
      const { g, home } = setup(seed);
      const systems = regionSystems(g.seed, home.coords.galaxy, regionOf(home.coords.system), home.coords);
      for (const sys of systems) {
        g.explored.push(`${sys.galaxy}:${sys.system}`);
        const v = systemView(g, sys);
        for (const b of sys.bodies) expect(v.nodes.some((n) => n.key === b.id)).toBe(true);
        expect(new Set(v.nodes.map((n) => n.key)).size).toBe(v.nodes.length);
        for (let i = 0; i < v.nodes.length; i++) {
          const a = v.nodes[i]!;
          expect(Math.hypot(a.pos[0], a.pos[2])).toBeGreaterThan(a.r + 3.6);
          for (const b of v.nodes.slice(i + 1)) {
            const d = Math.hypot(a.pos[0] - b.pos[0], a.pos[2] - b.pos[2]);
            expect(d, `${seed} ${sys.system} ${a.key} ${b.key}`).toBeGreaterThan(a.r + b.r);
          }
        }
      }
    }
  });

  it("sin explorar no revela sus planetas", () => {
    const { g, home } = setup();
    const systems = regionSystems(g.seed, home.coords.galaxy, regionOf(home.coords.system), home.coords);
    const far = systems.find((s) => s.system !== home.coords.system && s.bodies.length > 3 && !(g.world?.worlds ?? []).some((w) => w.coords.galaxy === s.galaxy && w.coords.system === s.system))!;
    const v = systemView(g, far);
    expect(v.explored).toBe(false);
    expect(v.nodes.filter((n) => n.kind === "cuerpo")).toEqual([]);
  });

  it("un nido tiene su propio sitio y una señal no dice en qué posición está", () => {
    const { g, home, sys } = setup();
    const nest = g.nests[0]!;
    nest.coords = { ...home.coords, position: 3 };
    Object.assign(nest, { destroyedAt: null, gone: false, seen: true });
    const other = { ...nest, id: "otro", coords: { ...home.coords, system: home.coords.system + ((home.coords.system - 1) % 100 > 50 ? -30 : 30), position: 4 }, seen: false };
    g.nests = [nest, other];
    g.research.sensores = 0;
    const v = systemView(g, sys);
    expect(node(v, `n${nest.id}`).look).toBe("nido");
    const lost = regionObjects(g, regionSystems(g.seed, home.coords.galaxy, regionOf(home.coords.system), home.coords)).find((o) => o.key.endsWith("otro"))!;
    expect(lost.kind).toBe("senal");
    expect(lost.spot.position).toBeGreaterThan(15);
  });

  it("una incursión llega a su planeta y no delata su origen hasta saberlo", () => {
    const { g, home, sys } = setup();
    const nest = raid(g, home.id, 0);
    nest.coords = { ...home.coords, position: 3 };
    const at = (lvl: number) => {
      g.raids[0]!.intelLevel = lvl;
      const v = systemView(g, sys);
      return { v, f: v.flights.find((x) => x.kind === "incursion")! };
    };
    const blind = at(0);
    expect(blind.f.from).toBe(-1);
    expect(Math.hypot(blind.f.a[0], blind.f.a[2])).toBeGreaterThan(blind.v.extent);
    expect(blind.f.b).toEqual(node(blind.v, home.body).pos);
    expect(node(blind.v, home.body).objects.some((o) => o.kind === "incursion")).toBe(true);
    expect(at(6).f.from).toBe(sys.system);
  });

  it("un vuelo dentro del mismo sistema va de un cuerpo al otro", () => {
    const { g, home, sys, settle } = setup();
    const colony = settle((b) => b.kind === "planeta" && b.id !== home.body, "planeta");
    home.ships = { crucero: 4 };
    home.goods = { ...home.goods, helix: 50_000 } as typeof home.goods;
    const r = sendMission(g, home.id, "despliegue", { type: "orbita", planetId: colony.id }, { crucero: 2 }, T0);
    expect(r.ok).toBe(true);
    const v = systemView(g, sys);
    const f = v.flights.find((x) => x.kind === "propia")!;
    expect([f.a, f.b]).toEqual([node(v, home.body).pos, node(v, colony.body).pos]);
  });
});

describe("vista de la región", () => {
  it("flotas y escombros van en la etiqueta del sistema, no como iconos sueltos", () => {
    const { g, home, sys, settle } = setup();
    const colony = settle((b) => b.kind === "planeta" && b.id !== home.body, "planeta");
    home.ships = { crucero: 3 };
    colony.ships = { crucero: 5 };
    raid(g, home.id, 0);
    home.debris = { ferrita: 500, silicio: 100 };
    const all = regionObjects(g, [sys]);
    const loose = regionIcons(all).map((o) => o.kind);
    for (const k of ["atracada", "incursion", "escombros"] as const) expect(loose).not.toContain(k);
    const badges = systemBadges(all).get(sys.system)!;
    expect(badges.map((b) => b.kind)).toEqual(["ataque", "flota", "escombros"]);
    expect(badges[0]).toMatchObject({ side: "pirata", ships: 0 });
    expect(badges.find((b) => b.kind === "flota" && b.side === "propio")!.ships).toBe(8);
  });

  it("un puesto avanzado sale con la estación, una vez por sistema", () => {
    const { g, sys, settle } = setup();
    const post = settle((b) => b.kind === "asteroide", "puesto");
    const posts = regionIcons(regionObjects(g, [sys])).filter((o) => o.kind === "puesto");
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ hulls: ["estacion"], side: "propio", ref: { type: "cuerpo", id: post.body } });
    expect(systemView(g, sys).nodes.flatMap((n) => n.objects).some((o) => o.kind === "puesto")).toBe(false);
  });

  it("un ataque es naranja (pirata) hasta saber que viene de una civilización", () => {
    const { g, home, sys } = setup();
    raid(g, home.id, 0);
    Object.assign(g.raids[0]!, { worldId: 1 });
    const seen = (lvl: number) => {
      g.raids[0]!.intelLevel = lvl;
      const f = systemView(g, sys).flights.find((x) => x.kind === "incursion")!;
      return [f.side, f.ships];
    };
    expect(seen(0)).toEqual(["pirata", undefined]);
    expect(seen(6)).toEqual(["enemigo", 5]);
  });

  it("cada flota se dibuja con sus naves: manda la más grande y los cazas van a los lados", () => {
    expect(formation({ interceptor: 1 })).toEqual(["caza"]);
    expect(formation({ interceptor: 12, crucero: 2 })).toEqual(["crucero", "caza", "caza"]);
    expect(formation({ interceptor: 200, crucero: 20, titan: 1 })).toEqual(["acorazado", "crucero", "crucero", "caza", "caza"]);
    expect(missionHulls("transporte", { carguero: 3 })).toEqual(["arion", "arion", "arion"]);
    expect(missionHulls("mineria", { minero: 3, interceptor: 5 })).toEqual(["hyperion", "caza", "caza"]);
  });

  it("sin Sensores, un ataque se dibuja siempre igual: no da pistas de qué trae", () => {
    const { g, home, sys } = setup();
    raid(g, home.id, 0);
    const hulls = (ships: Record<string, number>) => {
      g.raids[0]!.ships = ships as never;
      return systemView(g, sys).flights.find((x) => x.kind === "incursion")!.hulls;
    };
    expect(hulls({ interceptor: 1 })).toEqual(hulls({ titan: 90 }));
    g.raids[0]!.intelLevel = 5;
    expect(hulls({ crucero: 90 })).toEqual(["pirata", "crucero", "crucero", "crucero", "crucero"]);
  });

  it("dos cuerpos con el mismo nombre en sistemas distintos no se confunden", () => {
    expect(refKey({ type: "cuerpo", galaxy: 1, system: 2, id: "p3" })).not.toBe(refKey({ type: "cuerpo", galaxy: 1, system: 3, id: "p3" }));
  });
});
