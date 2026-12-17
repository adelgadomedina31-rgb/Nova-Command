import { describe, expect, it } from "vitest";
import {
  LOOT_FILL, NPC_POWER, advance, createGame, eventReachable, fitFleet, fitToPlayer, fleetRatio, newEvent, playerForce, raiderCargo, scaleLoot, shipsForce, worldPower, worldOf,
  type GameState,
} from "../src/index";

const T0 = Date.UTC(2026, 0, 1);
const DAY = 86_400_000;

/** Partida con una flota grande en el planeta natal. */
function strong(fragatas = 400): GameState {
  const g = createGame({ seed: 3, nowMs: T0, speed: 1, livingWorld: true });
  g.planets[0]!.ships = { ...g.planets[0]!.ships, fragata: fragatas, crucero: Math.floor(fragatas / 10) };
  return g;
}

describe("Fase 5c · poder de piratas y NPC", () => {
  it("fitFleet lleva una flota a la fuerza pedida (mismas proporciones)", () => {
    const base = { caza_ligero: 10, fragata: 4 };
    const up = fitFleet(base, shipsForce(base) + 120);
    expect(shipsForce(up)).toBeGreaterThan(shipsForce(base) + 80);
    expect(up.caza_ligero! / up.fragata!).toBeCloseTo(10 / 4, 0);
    // Nunca se encoge por debajo de la mitad (los novatos ven las flotas de siempre).
    const down = fitFleet(base, 0);
    expect(down.caza_ligero).toBe(5);
  });

  it("los piratas de un suceso nuevo quedan entre el 60 y el 110 % de tu fuerza y pagan según lo fuertes que son", () => {
    const g = strong();
    const mine = playerForce(g);
    expect(mine).toBeGreaterThan(100);
    for (let i = 0; i < 12; i++) {
      const e = newEvent(g, "botin_pirata", g.now, g.planets[0]!.coords, "t", "t", g.now + DAY, {
        ships: { caza_ligero: 8, fragata: 2 }, loot: { ferrita: 1000, silicio: 1000, helio3: 100 },
      });
      fitToPlayer(g, e);
      const r = fleetRatio(g, e.ships!);
      expect(r).toBeGreaterThan(NPC_POWER.fleetMin - 0.08);
      expect(r).toBeLessThan(NPC_POWER.fleetMax + 0.08);
      // Fase 8: el botín crece con la flota y un convoy de botín lleva sus bodegas llenas en parte.
      expect(e.loot!.ferrita).toBeGreaterThanOrEqual(Math.round(1000 * Math.min(2, Math.max(0.5, r))));
      const total = e.loot!.ferrita + e.loot!.silicio + e.loot!.helio3;
      expect(total).toBeGreaterThanOrEqual(raiderCargo(e.ships!) * LOOT_FILL.botin_pirata![0] * 0.99);
    }
  });

  it("Fase 8: el botín de un convoy pirata crece con su tamaño (no 20 mil recursos en una flota de 1.500 naves)", () => {
    const loot = { ferrita: 13734, silicio: 7464, helio3: 2704 };
    const small = { caza_ligero: 11, fragata: 3, destructor: 1 };
    const big = { caza_ligero: 1100, fragata: 300, destructor: 100 };
    const out = scaleLoot("botin_pirata", loot, small, big, 1, 0.5);
    const total = out.ferrita + out.silicio + out.helio3;
    expect(total).toBeGreaterThan(300_000);
    expect(total).toBeLessThanOrEqual(raiderCargo(big));
    // Un suceso cuyo botín no va en la flota enemiga crece más despacio (raíz del crecimiento).
    const other = scaleLoot("mineros", loot, small, big, 1, 0.5);
    expect(other.ferrita).toBeGreaterThan(loot.ferrita * 5);
    expect(other.ferrita).toBeLessThan(out.ferrita);
  });

  it("los jefes de élite salen por encima de ti", () => {
    const g = strong();
    const e = newEvent(g, "jefe_elite", g.now, g.planets[0]!.coords, "t", "t", g.now + DAY, { ships: { fragata: 6, destructor: 2 }, reward: 1000 });
    fitToPlayer(g, e);
    expect(fleetRatio(g, e.ships!)).toBeGreaterThan(NPC_POWER.eliteMin - 0.08);
    expect(e.reward).toBeGreaterThanOrEqual(1000);
  });

  it("los mundos NPC crecen hacia tu poder: quietos si te superan, refuerzan si te quedas por encima", () => {
    const grow = (g: GameState) => {
      const w = worldOf(g).worlds[0]!;
      for (const x of worldOf(g).worlds) x.growAt = x === w ? g.now + 1 : Infinity;
      return w;
    };
    // Débil: un mundo con guarnición enorme no sube de nivel.
    const weak = createGame({ seed: 3, nowMs: T0, speed: 1, livingWorld: true });
    const w1 = grow(weak);
    w1.level = 2;
    w1.ships = { crucero: 500 };
    advance(weak, weak.now + 2);
    expect(w1.level).toBe(2);
    // Fuerte: un mundo de nivel 5 que se queda atrás refuerza su guarnición.
    const g = strong(3000);
    const w2 = grow(g);
    w2.level = 5;
    const before = worldPower(w2);
    advance(g, g.now + 2);
    expect(worldPower(w2)).toBeGreaterThan(before);
  });
});

describe("sucesos a los que ya no llegas", () => {
  it("salen del mapa cuando ni tu nave más rápida llega a tiempo", () => {
    const g = createGame({ seed: 3, nowMs: T0, speed: 1, livingWorld: true });
    g.planets[0]!.ships = { fragata: 3, carguero_ligero: 2 };
    const far = { ...g.planets[0]!.coords, system: Math.min(499, g.planets[0]!.coords.system + 60) };
    const soon = newEvent(g, "mineros", g.now, far, "t", "t", g.now + 60_000, { ships: { carguero_ligero: 2 } });
    const later = newEvent(g, "mineros", g.now, far, "t", "t", g.now + 30 * DAY, { ships: { carguero_ligero: 2 } });
    expect(eventReachable(g, soon)).toBe(false);
    expect(eventReachable(g, later)).toBe(true);
    // Si ya tienes una flota en él, sigue a la vista.
    soon.joins.push({ missionId: 1, role: "escolta" });
    expect(eventReachable(g, soon)).toBe(true);
    // Sin naves de guerra no llegas a nada que pida combatir.
    g.planets[0]!.ships = { carguero_ligero: 2 };
    expect(eventReachable(g, later)).toBe(false);
    // Los que no son para ir con flota (mercader) siempre se ven.
    expect(eventReachable(g, newEvent(g, "mercader", g.now, far, "t", "t", g.now + 60_000, {}))).toBe(true);
  });
});
