import { describe, expect, it } from "vitest";
import {
  SCHEMA_VERSION,
  COLONIES, GALAXIES, SYSTEMS_PER_GALAXY, advance, colonyCheck, createGame, deserialize, fieldsFor, generateSystem,
  getPlanet, habitability, isExplored, outpostCheck, placementLock, planMission, productionRates, regionSystems, runCampaignBot,
  sendMission, systemAt, terraformCheck, type GameState,
} from "../src/index";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 0, 1);

/** Partida con naves de expansión y recursos de sobra. */
function ready(seed = 1): GameState {
  const g = createGame({ seed, nowMs: T0, speed: 1 });
  const p = g.planets[0]!;
  Object.assign(g.research, { terraformacion: 1, quimica: 3 });
  Object.assign(p.ships, { sonda: 3, colonizadora: 4, nave_avanzada: 2, terraformadora: 1 });
  p.resources = { ferrita: 500_000, silicio: 500_000, helio3: 200_000 };
  p.goods = { ...p.goods, helix: 1e6 };
  return g;
}

const home = (g: GameState) => g.planets[0]!.coords;
const homeSystem = (g: GameState) => systemAt(g, home(g));
/** El otro planeta templado del sistema natal (garantizado). */
const sister = (g: GameState) =>
  homeSystem(g)
    .bodies.filter((b) => b.kind === "planeta" && b.type === "templado" && b.position !== home(g).position)
    .sort((a, b) => b.habitability - a.habitability)[0]!;
const bigAsteroid = (g: GameState) => homeSystem(g).bodies.find((b) => b.kind === "asteroide")!;

describe("universo", () => {
  it("es determinista y tiene 9 galaxias de 499 sistemas", () => {
    expect(GALAXIES * SYSTEMS_PER_GALAXY).toBe(4491);
    const a = generateSystem(7, 2, 150);
    const b = generateSystem(7, 2, 150);
    expect(a).toEqual(b);
    expect(generateSystem(8, 2, 150)).not.toEqual(a);
    expect(regionSystems(7, 2, 2)).toHaveLength(100);
  });

  it("el sistema natal garantiza un planeta colonizable, una luna y asteroides", () => {
    for (const seed of [1, 2, 42, 99]) {
      const g = createGame({ seed, nowMs: T0, speed: 1 });
      const sys = homeSystem(g);
      const me = sys.bodies.find((b) => b.position === home(g).position && b.kind === "planeta")!;
      expect(me.type).toBe("templado");
      expect(me.habitability).toBe(100);
      const s = sister(g);
      expect(s.habitability).toBeGreaterThanOrEqual(60);
      expect(s.fields).toBeGreaterThanOrEqual(120);
      expect(sys.bodies.filter((b) => b.kind === "asteroide").length).toBeGreaterThanOrEqual(2);
      expect(isExplored(g, home(g))).toBe(true);
    }
  });

  it("la luna natal es tuya desde el principio, sin casillas hasta la Base lunar, que da 3 por nivel", () => {
    const g = createGame({ seed: 1, nowMs: T0, speed: 1 });
    const moon = g.planets.find((p) => p.kind === "luna")!;
    expect(moon).toBeDefined();
    expect(fieldsFor(g, moon)).toBe(0);
    moon.buildings.base_lunar = 2;
    expect(fieldsFor(g, moon)).toBe(6);
    expect(placementLock(moon, "laboratorio")).toMatch(/luna/);
    expect(placementLock(moon, "mina_ferrita")).toBeNull();
    expect(placementLock(g.planets[0]!, "base_lunar")).toBe("Solo en lunas");
  });
});

describe("exploración y colonización", () => {
  it("una sonda explora un sistema y desde entonces se ven sus planetas", () => {
    const g = ready();
    const target = { galaxy: home(g).galaxy, system: home(g).system + 3, position: 1 };
    expect(isExplored(g, target)).toBe(false);
    expect(planMission(g, "p1", "colonizacion", { type: "cuerpo", coords: target, body: "p1" }, { colonizadora: 1 }).ok).toBe(false);
    expect(planMission(g, "p1", "exploracion", { type: "sistema", coords: target }, { colonizadora: 1 }).ok).toBe(false);
    const m = sendMission(g, "p1", "exploracion", { type: "sistema", coords: target }, { sonda: 1 }, T0);
    expect(m.ok).toBe(true);
    if (!m.ok) return;
    advance(g, m.value.returnAt + 1);
    expect(isExplored(g, target)).toBe(true);
    expect(g.reports.some((r) => r.kind === "exploracion")).toBe(true);
    expect(getPlanet(g, "p1").ships.sonda).toBe(3);
  });

  it("los cargueros que acompañan a la colonizadora dejan su carga en la nueva colonia", () => {
    const g = ready();
    const s = sister(g);
    getPlanet(g, "p1").ships.carguero_ligero = 2;
    const target = { type: "cuerpo" as const, coords: { ...home(g), position: s.position }, body: s.id };
    const cargo = { ferrita: 1000, silicio: 500, helio3: 0 };
    const before = getPlanet(g, "p1").resources.ferrita;
    const m = sendMission(g, "p1", "colonizacion", target, { colonizadora: 1, carguero_ligero: 2 }, T0, { cargo });
    if (!m.ok) throw new Error(m.reason);
    expect(getPlanet(g, "p1").resources.ferrita).toBeCloseTo(before - 1000, 3);
    advance(g, m.value.arriveAt + 1);
    const col = g.planets.find((p) => p.body === s.id)!;
    expect(col.resources.ferrita).toBeCloseTo(COLONIES.startResources.ferrita + 1000, 3);
    expect(col.resources.silicio).toBeCloseTo(COLONIES.startResources.silicio + 500, 3);
    expect(col.owner).toBe(g.player.id);
  });

  it("funda una colonia en un planeta habitable y gasta la colonizadora", () => {
    const g = ready();
    const s = sister(g);
    const target = { type: "cuerpo" as const, coords: { ...home(g), position: s.position }, body: s.id };
    const m = sendMission(g, "p1", "colonizacion", target, { colonizadora: 1 }, T0);
    expect(m.ok).toBe(true);
    if (!m.ok) return;
    advance(g, m.value.arriveAt + 1);
    const col = g.planets.find((p) => p.body === s.id)!;
    expect(col.kind).toBe("planeta");
    expect(col.fields).toBe(COLONIES.startFields);
    expect(col.maxFields).toBe(s.fields);
    for (const r of ["ferrita", "silicio", "helio3"] as const) expect(col.resources[r]).toBeCloseTo(COLONIES.startResources[r], 3);
    expect(getPlanet(g, "p1").ships.colonizadora).toBe(3);
    expect(g.log.some((e) => e.type === "colonia_fundada")).toBe(true);
    // Las casillas crecen con los edificios.
    col.buildings.mina_ferrita = 5;
    expect(fieldsFor(g, col)).toBe(COLONIES.startFields + 10);
    expect(colonyCheck(g, target.coords, s.id).ok).toBe(false);
  });

  it("no se colonizan planetas inhabitables; desde la Fase 5 no hay límite duro de colonias", () => {
    const g = ready();
    const sys = homeSystem(g);
    const hostile = sys.bodies.find((b) => b.kind === "planeta" && habitability(g, home(g), b) < 60);
    if (hostile) {
      const c = colonyCheck(g, home(g), hostile.id);
      expect(c.ok).toBe(false);
      expect(outpostCheck(g, home(g), hostile.id).ok).toBe(true);
    }
    // Muchas colonias de mentira: se puede seguir colonizando (la capacidad de mando es blanda).
    for (let i = 0; i < 12; i++) g.planets.push({ ...g.planets[0]!, id: `x${i}`, body: `zz${i}` });
    expect(colonyCheck(g, home(g), sister(g).id).ok).toBe(true);
  });

  it("un puesto avanzado en un asteroide tiene pocas casillas, solo extracción y un yacimiento que se agota", () => {
    const g = ready();
    const a = bigAsteroid(g);
    const target = { type: "cuerpo" as const, coords: { ...home(g), position: a.position }, body: a.id };
    expect(colonyCheck(g, target.coords, a.id).ok).toBe(false);
    const m = sendMission(g, "p1", "puesto", target, { nave_avanzada: 1 }, T0);
    expect(m.ok).toBe(true);
    if (!m.ok) return;
    advance(g, m.value.arriveAt + 1);
    const post = g.planets.find((p) => p.body === a.id)!;
    expect(post.kind).toBe("puesto");
    expect(post.maxFields).toBe(a.fields);
    expect(post.deposit).toBe(COLONIES.outpostDeposit.asteroide);
    expect(placementLock(post, "laboratorio")).toMatch(/puesto/);
    expect(placementLock(post, "mina_ferrita")).toBeNull();
    // Sin producción pasiva; con minas extrae y gasta el yacimiento.
    expect(productionRates(post, { speed: 1, research: g.research }).perHour.ferrita).toBe(0);
    Object.assign(post.buildings, { mina_ferrita: 10, central_solar: 0, central_termica: 10 });
    post.ships.satelite_solar = 0;
    const rate = productionRates(post, { speed: 1, research: g.research }).perHour.ferrita;
    expect(rate).toBeGreaterThan(0);
    post.deposit = 1000;
    advance(g, g.now + DAY);
    expect(post.deposit).toBe(0);
    expect(g.log.some((e) => e.type === "yacimiento_agotado")).toBe(true);
    expect(productionRates(post, { speed: 1, research: g.research }).perHour.ferrita).toBe(0);
  });

  it("la luna de una colonia propia pasa a formar parte de ella", () => {
    const g = ready();
    const s = sister(g);
    const moon = homeSystem(g).bodies.find((b) => b.kind === "luna" && b.parent === s.id)!;
    expect(moon).toBeDefined();
    const coords = { ...home(g), position: s.position };
    const before = outpostCheck(g, coords, moon.id);
    expect(before.ok && before.kind).toBe("puesto");
    const m = sendMission(g, "p1", "colonizacion", { type: "cuerpo", coords, body: s.id }, { colonizadora: 1 }, T0);
    if (!m.ok) throw new Error(m.reason);
    advance(g, m.value.arriveAt + 1);
    const after = outpostCheck(g, coords, moon.id);
    expect(after.ok && after.kind).toBe("luna");
  });
});

describe("terraformación", () => {
  it("sube la habitabilidad punto a punto, cobra en el planeta de origen y vuelve al llegar a 100", () => {
    const g = ready();
    const s = sister(g);
    const coords = { ...home(g), position: s.position };
    const target = { type: "cuerpo" as const, coords, body: s.id };
    expect(terraformCheck(g, coords, s.id).ok).toBe(true);
    g.research.terraformacion = 0;
    expect(terraformCheck(g, coords, s.id).ok).toBe(false);
    g.research.terraformacion = 2;
    const start = habitability(g, coords, s);
    const m = sendMission(g, "p1", "terraformacion", target, { terraformadora: 1 }, T0);
    if (!m.ok) throw new Error(m.reason);
    const si = getPlanet(g, "p1").resources.silicio;
    advance(g, m.value.arriveAt + 2 * DAY + 1);
    const now = habitability(g, coords, s);
    // 4 puntos al día ×1,5 con Terraformación 2.
    expect(now - start).toBeGreaterThanOrEqual(11);
    expect(now - start).toBeLessThanOrEqual(13);
    expect(getPlanet(g, "p1").resources.silicio).toBeLessThan(si + 1);
    g.nests = []; // sin incursiones que pillen la terraformadora atracada
    advance(g, g.now + 30 * DAY);
    expect(habitability(g, coords, s)).toBe(100);
    expect(g.missions).toHaveLength(0);
    expect(getPlanet(g, "p1").ships.terraformadora).toBe(1);
  });

  it("gaseosos y sin atmósfera no se terraforman", () => {
    const g = ready();
    for (let sys = 1; sys <= 40; sys++) {
      const s = systemAt(g, { galaxy: 1, system: sys });
      const gas = s.bodies.find((b) => b.kind === "planeta" && b.type === "gaseoso");
      if (!gas) continue;
      const c = terraformCheck(g, { galaxy: 1, system: sys, position: gas.position }, gas.id);
      expect(c.ok).toBe(false);
      return;
    }
  });
});

describe("guardado y campaña", () => {
  it("migra una partida v4 a v5 con la luna natal y el sistema explorado", () => {
    const g = createGame({ seed: 3, nowMs: T0, speed: 1 });
    const raw = JSON.parse(JSON.stringify(g));
    raw.schemaVersion = 4;
    raw.planets = [raw.planets[0]];
    for (const k of ["kind", "body", "bodyType", "maxFields", "bonus", "foundedAt", "deposit"]) delete raw.planets[0][k];
    delete raw.planets[0].production.astillero_mediano;
    delete raw.explored;
    delete raw.terraform;
    const v5 = deserialize(JSON.stringify(raw));
    expect(v5.schemaVersion).toBe(SCHEMA_VERSION);
    expect(v5.planets).toHaveLength(2);
    expect(v5.planets[1]!.kind).toBe("luna");
    expect(v5.planets[0]!.production.astillero_mediano).toEqual([]);
    expect(isExplored(v5, v5.planets[0]!.coords)).toBe(true);
    expect(v5.terraform).toEqual({});
  });

  it("el bot de campaña funda una colonia y un puesto avanzado (en la mayoría de partidas)", () => {
    // Las incursiones piratas hacen la campaña caótica: una partida concreta puede torcerse,
    // y con pocas semillas el resultado es ruido (medido con 24: cerca del 60 % lo consigue).
    let ok = 0;
    for (const seed of [42, 7, 99, 3, 11, 505, 606, 707, 808, 909]) {
      const g = createGame({ seed, nowMs: T0 });
      runCampaignBot(g, "p1", T0 + 4 * DAY);
      if (g.planets.some((p) => p.kind === "planeta" && p.id !== "p1") && g.planets.some((p) => p.kind === "puesto")) ok++;
    }
    expect(ok).toBeGreaterThanOrEqual(5);
  }, 120_000);
});
