import { describe, expect, it } from "vitest";
import {
  advance, buildTimeMs, canBuild, canResearch, cancelLastResearch, createGame, deserialize, energyBalance, enqueueBuild,
  enqueueResearch, getPlanet, productionRates, researchCost, researchTimeMs, usedFields, SCHEMA_VERSION, UNIVERSE_SPEED, type GameState,
} from "../src/index";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);

/** Partida con laboratorio y recursos de sobra para probar. */
function withLab(): GameState {
  const g = createGame({ seed: 1, nowMs: T0, speed: 1 });
  const p = getPlanet(g, "p1");
  p.buildings.laboratorio = 2;
  p.buildings.central_termica = 10;
  p.resources = { ferrita: 50_000, silicio: 50_000, helio3: 50_000 };
  return g;
}

describe("fase 1: inicio", () => {
  it("todos empiezan con 1.000 créditos, 163 casillas y sin laboratorio", () => {
    const g = createGame({ seed: 9, nowMs: T0, speed: 1 });
    expect(g.credits).toBe(1000);
    expect(g.planets[0]!.fields).toBe(163);
    expect(g.planets[0]!.buildings.laboratorio).toBe(0);
    expect(Object.values(g.research).every((n) => n === 0)).toBe(true);
  });
});

describe("investigación", () => {
  it("necesita laboratorio", () => {
    const g = createGame({ seed: 1, nowMs: T0, speed: 1 });
    expect(canResearch(g, "p1", "mineria_profunda")).toMatchObject({ ok: false, reason: "Requiere un laboratorio" });
  });

  it("con la cola vacía se paga al encolar y termina con el reloj real, aunque no estés", () => {
    const g = withLab();
    const before = getPlanet(g, "p1").resources.silicio;
    expect(enqueueResearch(g, "p1", "mineria_profunda", T0).ok).toBe(true);
    expect(getPlanet(g, "p1").resources.silicio).toBeLessThan(before);
    const dur = researchTimeMs("mineria_profunda", 1, 2, 1);
    advance(g, T0 + dur - 1);
    expect(g.research.mineria_profunda).toBe(0);
    advance(g, T0 + dur);
    expect(g.research.mineria_profunda).toBe(1);
    expect(g.log.some((e) => e.type === "investigacion_terminada")).toBe(true);
  });

  it("la cola global encadena investigaciones", () => {
    const g = withLab();
    enqueueResearch(g, "p1", "quimica", T0);
    enqueueResearch(g, "p1", "quimica", T0);
    expect(g.researchQueue.map((q) => q.targetLevel)).toEqual([1, 2]);
    advance(g, T0 + 48 * HOUR);
    expect(g.research.quimica).toBe(2);
  });

  it("pide las tecnologías previas", () => {
    const g = withLab();
    expect(canResearch(g, "p1", "automatizacion")).toMatchObject({ ok: false });
    g.research.ingenieria_energetica = 1;
    expect(canResearch(g, "p1", "automatizacion").ok).toBe(true);
  });

  it("cancelar devuelve lo pagado", () => {
    const g = withLab();
    const before = { ...getPlanet(g, "p1").resources };
    enqueueResearch(g, "p1", "electronica", T0);
    cancelLastResearch(g, T0);
    expect(getPlanet(g, "p1").resources.silicio).toBeCloseTo(before.silicio);
  });

  it("Minería profunda sube la producción un 2 % por nivel", () => {
    const g = withLab();
    const p = getPlanet(g, "p1");
    const base = productionRates(p, { speed: 1, research: g.research }).perHour.ferrita;
    g.research.mineria_profunda = 5;
    const boosted = productionRates(p, { speed: 1, research: g.research }).perHour.ferrita;
    expect((boosted - 30) / (base - 30)).toBeCloseTo(1.1);
  });

  it("Ingeniería energética sube la energía y desbloquea eólica y represa", () => {
    const g = withLab();
    const p = getPlanet(g, "p1");
    expect(canBuild(p, "parque_eolico", g.research)).toMatchObject({ ok: false, reason: "Requiere Ingeniería energética 1" });
    g.research.ingenieria_energetica = 1;
    expect(canBuild(p, "parque_eolico", g.research).ok).toBe(true);
    expect(canBuild(p, "represa_hidro", g.research).ok).toBe(false);
    g.research.ingenieria_energetica = 2;
    expect(canBuild(p, "represa_hidro", g.research).ok).toBe(true);
    expect(energyBalance(p, g.research).produced).toBeCloseTo(energyBalance(p).produced * 1.04);
  });

  it("Automatización acorta las obras", () => {
    expect(buildTimeMs("mina_ferrita", 10, 0, 1, 2)).toBeLessThan(buildTimeMs("mina_ferrita", 10, 0, 1, 0));
  });

  it("sin energía el laboratorio investiga más despacio", () => {
    expect(researchTimeMs("quimica", 1, 1, 1, 0.5)).toBeCloseTo(2 * researchTimeMs("quimica", 1, 1, 1, 1), -3);
  });

  it("el coste de cada nivel se duplica", () => {
    expect(researchCost("quimica", 3).silicio).toBe(4 * researchCost("quimica", 1).silicio);
  });
});

describe("casillas y planeta", () => {
  it("cada edificio ocupa casillas una vez y la represa ocupa 2", () => {
    const g = withLab();
    const p = getPlanet(g, "p1");
    const used = usedFields(p);
    g.research.ingenieria_energetica = 2;
    enqueueBuild(g, "p1", "represa_hidro", T0);
    expect(usedFields(p)).toBe(used + 2);
  });

  it("sin casillas libres no se construye", () => {
    const g = withLab();
    const p = getPlanet(g, "p1");
    p.fields = usedFields(p);
    // Mejorar lo que ya hay no gasta casillas; un edificio nuevo sí.
    expect(canBuild(p, "mina_ferrita", g.research).ok).toBe(true);
    const fresh = (["almacen_ferrita", "almacen_silicio", "tanque_helio3", "hangar"] as const).find((b) => (p.buildings[b] ?? 0) === 0)!;
    expect(canBuild(p, fresh, g.research)).toMatchObject({ ok: false, reason: expect.stringContaining("No quedan casillas libres") });
    const before = usedFields(p);
    p.buildings.mina_ferrita += 5;
    expect(usedFields(p)).toBe(before);
  });

  it("la represa necesita agua", () => {
    const g = withLab();
    const p = getPlanet(g, "p1");
    g.research.ingenieria_energetica = 2;
    p.traits = ["atmosfera"];
    expect(canBuild(p, "represa_hidro", g.research)).toMatchObject({ ok: false, reason: "El planeta necesita agua líquida" });
  });

  it("el laboratorio y la fábrica de robots consumen energía", () => {
    const g = withLab();
    const p = getPlanet(g, "p1");
    const before = energyBalance(p).consumed;
    p.buildings.laboratorio = 3;
    expect(energyBalance(p).consumed).toBeGreaterThan(before);
  });
});

describe("guardado: migración de la fase 0", () => {
  it("una partida de la versión 1 se carga con créditos, investigación y casillas", () => {
    const v1 = {
      schemaVersion: 1, seed: 1, speed: 1, createdAt: T0, now: T0, player: { name: "X" }, log: [],
      planets: [{
        id: "p1", name: "Natal", coords: { galaxy: 1, system: 1, position: 5 },
        buildings: { mina_ferrita: 3, mina_silicio: 2, extractor_helio3: 0, central_termica: 2, parque_eolico: 0,
          almacen_ferrita: 0, almacen_silicio: 0, tanque_helio3: 0, fabrica_robots: 0 },
        resources: { ferrita: 100, silicio: 100, helio3: 0 }, fossilReserve: 1000, queue: [],
      }],
    };
    const g = deserialize(JSON.stringify(v1));
    expect(g.schemaVersion).toBe(SCHEMA_VERSION);
    expect("fossilReserve" in g.planets[0]!).toBe(false);
    expect(g.speed).toBe(UNIVERSE_SPEED);
    expect(g.credits).toBe(1000);
    expect(g.planets[0]!.fields).toBe(163);
    expect(g.planets[0]!.buildings.laboratorio).toBe(0);
    expect(g.planets[0]!.buildings.mina_ferrita).toBe(3);
    advance(g, T0 + HOUR); // y la partida sigue funcionando
    expect(g.planets[0]!.resources.ferrita).toBeGreaterThan(100);
  });
});
