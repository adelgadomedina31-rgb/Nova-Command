import { describe, expect, it } from "vitest";
import {
  advance, buildCost, buildTimeMs, cancelLastBuild, canBuild, createGame, energyBalance, enqueueBuild, productionRates,
  runEconomyBot, storageCapacity, UNIVERSE_SPEED,
} from "../src/index";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);

describe("economía", () => {
  it("todos empiezan igual: minas 1, central térmica 1 y 500/500", () => {
    const a = createGame({ seed: 1, nowMs: T0, speed: 1 });
    const b = createGame({ seed: 999, nowMs: T0, speed: 1 });
    expect(a.planets[0]!.buildings).toEqual(b.planets[0]!.buildings);
    expect(a.planets[0]!.resources).toEqual({ ferrita: 500, silicio: 500, helio3: 0 });
    expect(a.planets[0]!.buildings.mina_ferrita).toBe(1);
  });

  it("produce con el reloj real, también sin conexión", () => {
    const g = createGame({ seed: 1, nowMs: T0, speed: 1 });
    const rate = productionRates(g.planets[0]!, 1).perHour.ferrita;
    advance(g, T0 + 10 * HOUR);
    expect(g.planets[0]!.resources.ferrita).toBeCloseTo(500 + 10 * rate, 5);
  });

  it("la velocidad de partida multiplica la producción", () => {
    const g1 = createGame({ seed: 1, nowMs: T0, speed: 1 });
    const g5 = createGame({ seed: 1, nowMs: T0, speed: 5 });
    expect(productionRates(g5.planets[0]!, 5).perHour.ferrita).toBeCloseTo(5 * productionRates(g1.planets[0]!, 1).perHour.ferrita);
  });

  it("sin energía suficiente las minas rinden menos", () => {
    const g = createGame({ seed: 1, nowMs: T0, speed: 1 });
    const p = g.planets[0]!;
    p.buildings.mina_ferrita = 10;
    const e = energyBalance(p);
    expect(e.ratio).toBeLessThan(1);
    const full = 30 * 10 * 1.1 ** 10 * 1.25;
    expect(productionRates(p, 1).perHour.ferrita).toBeCloseTo(30 + full * e.ratio);
  });

  it("los almacenes ponen tope", () => {
    const g = createGame({ seed: 1, nowMs: T0, speed: 1 });
    g.nests = []; // sin piratas que saqueen
    advance(g, T0 + 1000 * HOUR);
    expect(g.planets[0]!.resources.ferrita).toBe(storageCapacity(0));
  });

  it("la cola de construcción termina aunque el jugador no esté", () => {
    const g = createGame({ seed: 1, nowMs: T0, speed: 1 });
    expect(enqueueBuild(g, "p1", "mina_ferrita", T0).ok).toBe(true);
    expect(enqueueBuild(g, "p1", "mina_silicio", T0).ok).toBe(true);
    const total = buildTimeMs("mina_ferrita", 2, 0, 1) + buildTimeMs("mina_silicio", 2, 0, 1);
    advance(g, T0 + total + 1);
    const p = g.planets[0]!;
    expect(p.buildings.mina_ferrita).toBe(2);
    expect(p.buildings.mina_silicio).toBe(2);
    expect(p.queue).toEqual([]);
    expect(g.log.map((e) => e.type)).toEqual(["edificio_terminado", "edificio_terminado"]);
  });

  it("avanzar a saltos o de golpe da lo mismo", () => {
    const a = createGame({ seed: 5, nowMs: T0, speed: 1 });
    const b = createGame({ seed: 5, nowMs: T0, speed: 1 });
    for (const g of [a, b]) {
      enqueueBuild(g, "p1", "mina_ferrita", T0);
      enqueueBuild(g, "p1", "central_termica", T0);
    }
    for (let t = T0; t <= T0 + 48 * HOUR; t += 137_000) advance(a, t);
    advance(a, T0 + 48 * HOUR);
    advance(b, T0 + 48 * HOUR);
    expect(a.planets[0]!.buildings).toEqual(b.planets[0]!.buildings);
    for (const r of ["ferrita", "silicio", "helio3"] as const) {
      expect(a.planets[0]!.resources[r]).toBeCloseTo(b.planets[0]!.resources[r], 4);
    }
  });

  it("no deja construir sin requisitos ni sin recursos, y cancelar devuelve lo pagado", () => {
    const g = createGame({ seed: 1, nowMs: T0, speed: 1 });
    const p = g.planets[0]!;
    expect(canBuild(p, "fabrica_robots")).toMatchObject({ ok: false });
    p.resources = { ferrita: 0, silicio: 0, helio3: 0 };
    expect(canBuild(p, "mina_ferrita")).toMatchObject({ ok: false });
    p.resources = { ferrita: 500, silicio: 500, helio3: 0 };
    enqueueBuild(g, "p1", "mina_ferrita", T0);
    const cost = buildCost("mina_ferrita", 2);
    expect(p.resources.ferrita).toBe(500 - cost.ferrita);
    cancelLastBuild(g, "p1", T0);
    expect(p.resources.ferrita).toBe(500);
  });

  it("la central térmica da energía para siempre (sin combustible fósil)", () => {
    const g = createGame({ seed: 1, nowMs: T0, speed: 1 });
    const p = g.planets[0]!;
    const before = energyBalance(p).produced;
    expect(before).toBeGreaterThan(0);
    g.nests = []; // sin piratas que bombardeen la central
    advance(g, T0 + 1000 * HOUR);
    expect(energyBalance(p).produced).toBe(before);
  });

  it("una sola velocidad de universo, x8 por defecto: la mina de ferrita 2 da ≈ 966/h como un OGame x8 con Recolector", () => {
    const g = createGame({ seed: 1, nowMs: T0 });
    expect(g.speed).toBe(UNIVERSE_SPEED);
    const p = g.planets[0]!;
    p.buildings.mina_ferrita = 2;
    p.buildings.central_termica = 5;
    expect(Math.round(productionRates(p, { speed: g.speed, research: g.research }).perHour.ferrita)).toBe(966);
  });

  it("tiempos de obra con la fórmula de OGame", () => {
    // Mina de ferrita 10: (Fe + Si) / (2500 · 1 · (1 + robots)) horas.
    const c = buildCost("mina_ferrita", 10);
    expect(buildTimeMs("mina_ferrita", 10, 0, 1)).toBe(Math.round(((c.ferrita + c.silicio) / 2500) * HOUR));
    expect(buildTimeMs("mina_ferrita", 10, 4, 1)).toBe(Math.round(((c.ferrita + c.silicio) / 2500 / 5) * HOUR));
    // Los niveles bajos van más rápido: nivel 2 se divide entre 3.
    const c2 = buildCost("mina_ferrita", 2);
    expect(buildTimeMs("mina_ferrita", 2, 0, 1)).toBe(Math.round(((c2.ferrita + c2.silicio) / 2500 / 3) * HOUR));
    expect(buildTimeMs("mina_ferrita", 10, 0, 8)).toBe(Math.round(((c.ferrita + c.silicio) / 2500 / 8) * HOUR));
  });

  it("se juega la primera semana sin pantallas (bot económico): minas, energía, laboratorio e investigación", () => {
    const g = createGame({ seed: 42, nowMs: T0, speed: 1 });
    runEconomyBot(g, "p1", T0 + 7 * 24 * HOUR);
    const b = g.planets[0]!.buildings;
    expect(b.mina_ferrita).toBeGreaterThanOrEqual(10);
    expect(b.extractor_helio3).toBeGreaterThan(0);
    expect(b.laboratorio).toBeGreaterThan(0);
    expect(b.parque_eolico + b.represa_hidro).toBeGreaterThan(0);
    expect(g.research.ingenieria_energetica).toBeGreaterThan(0);
    expect(g.now).toBe(T0 + 7 * 24 * HOUR);
  });
});
