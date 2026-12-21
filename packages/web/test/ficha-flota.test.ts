/** Fichas del mapa: qué es una flota atracada, su reparto y lo que se sabe de lo ajeno. */
import { describe, expect, it } from "vitest";
import { createGame, homePlanet, regionOf, regionSystems, type GameState } from "@nova/engine";
import { countShips, dockedFleet, fleetCats, worldIntel } from "../src/galaxy/fleet-view";
import { refKey, regionObjects } from "../src/galaxy/objects";

const newGame = () => createGame({ seed: 7, nowMs: Date.UTC(2026, 0, 1), livingWorld: true });
const objects = (g: GameState) => {
  const c = homePlanet(g).coords;
  return regionObjects(g, regionSystems(g.seed, c.galaxy, regionOf(c.system), c));
};

describe("fichas del mapa", () => {
  it("mineras, cargueros, sondas y satélites no son flota atracada", () => {
    const g = newGame();
    const p = homePlanet(g);
    p.ships = { nave_minera: 4, carguero_pesado: 2, sonda: 3, satelite_solar: 20 };
    expect(dockedFleet(p)).toEqual({ fleet: {}, civil: 9 });
    expect(objects(g).some((o) => o.kind === "atracada")).toBe(false);
    p.ships.crucero = 5;
    p.damaged = [{ id: "crucero", hull: 0.4 }];
    expect(dockedFleet(p).fleet).toEqual({ crucero: 6 });
    expect(objects(g).find((o) => o.kind === "atracada")?.ships).toBe(6);
  });

  it("reparte la flota por clases sin perder naves", () => {
    const ships = { interceptor: 9, fragata_escolta: 6, crucero: 4, destructor: 10 };
    const cats = fleetCats(ships);
    expect(cats.map((c) => c.cat)).toEqual(["cazas", "fragatas", "destructores", "cruceros"]);
    expect(cats.reduce((a, c) => a + c.n, 0)).toBe(countShips(ships));
    expect(cats.reduce((a, c) => a + c.share, 0)).toBeCloseTo(1);
  });

  it("la guarnición de un mundo NPC está oculta sin sonda ni Embajada", () => {
    const g = newGame();
    const w = g.world!.worlds![0]!;
    delete w.intel;
    expect(worldIntel(g, w)).toBeNull();
    w.intel = { at: g.now, ships: { crucero: 2 }, defenses: {} };
    expect(worldIntel(g, w)?.ships).toEqual({ crucero: 2 });
    homePlanet(g).buildings.embajada = 3;
    expect(worldIntel(g, w)?.at).toBeNull();
  });

  it("un bloqueo sobre tu mundo se ve en el mapa y cada objeto tiene su identidad", () => {
    const g = newGame();
    const p = homePlanet(g);
    g.blockades = [{ id: 5, owner: g.player.id, by: "nest:x", name: "Mirk", planetId: p.id, ships: { crucero: 3 }, pilots: 1, since: g.now, until: g.now + 1e6 }];
    p.debris = { ferrita: 5000, silicio: 100 };
    const list = objects(g);
    expect(list.find((o) => o.kind === "bloqueo")?.system).toBe(p.coords.system);
    expect(new Set(list.map((o) => refKey(o.ref))).size).toBe(list.length);
  });
});
