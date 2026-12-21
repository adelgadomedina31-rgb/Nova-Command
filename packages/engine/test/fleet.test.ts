import {
  describe, expect, it } from "vitest";
import {
  creditRates,
  SCHEMA_VERSION,
  PIRATES, PIRATE_TIERS, advance, canProduce, cancelLastProduction, createGame, deserialize, distance, energyBalance, enqueueProduction,
  enqueueRepair, fleetLimits, fleetPositions, fuelCost, planMission, recallMission, runCampaignBot, sendMission, serialize,
  satelliteLosses, travelTimeMs, unitTimeMs, type GameState,
  rearmFleet, FUEL_RATE, NPC_POWER, nestPower, nestRewardFactor, powerNow,
  systemRole,
} from "../src/index";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 0, 1);

/** Partida con hangar, astillero y defensa ya construidos y recursos de sobra. */
function armed(seed = 1): GameState {
  const g = createGame({ seed, nowMs: T0, speed: 1 });
  const p = g.planets[0]!;
  Object.assign(p.buildings, { hangar: 2, astillero_pequeno: 1, centro_defensa: 2, laboratorio: 2, central_termica: 12 });
  Object.assign(g.research, {
    ingenieria_estructural: 2, balistica: 3, propulsion_combustion: 3, quimica: 1, escudos: 1, sensores: 1, electronica: 1,
  });
  p.resources = { ferrita: 400_000, silicio: 400_000, helio3: 100_000 };
  p.goods = { ...p.goods, helix: 1e6 };
  return g;
}

describe("fabricación", () => {
  it("satélite solar: astillero pequeño 1, 30 de energía cada uno, sin tope y no puede salir del planeta", () => {
    const g = armed();
    const p = g.planets[0]!;
    expect(canProduce(g, "p1", "satelite_solar", 100).ok).toBe(true);
    const before = energyBalance(p, g.research).produced;
    p.ships.satelite_solar = 10;
    expect(energyBalance(p, g.research).produced).toBeCloseTo(before + 300);
    expect(fleetPositions(p, { satelite_solar: 10 })).toMatchObject({ military: 0, support: 0 });
    const m = planMission(g, "p1", "ataque", { type: "nido", nestId: g.nests[0]!.id }, { satelite_solar: 1 });
    expect(m.ok).toBe(false);
  });


  it("pide la instalación y las tecnologías", () => {
    const g = createGame({ seed: 1, nowMs: T0, speed: 1 });
    g.planets[0]!.resources = { ferrita: 1e5, silicio: 1e5, helio3: 1e5 };
    g.planets[0]!.goods = { ...g.planets[0]!.goods, helix: 1e6 };
    const r = canProduce(g, "p1", "caza_ligero", 1);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("Hangar");
    const a = armed();
    expect(canProduce(a, "p1", "caza_ligero", 3).ok).toBe(true);
    const i = canProduce(a, "p1", "interceptor", 1);
    expect(i.ok).toBe(false); // hangar 3
  });

  it("las unidades salen una a una con el tiempo de OGame y cada una se paga al empezarla", () => {
    const g = armed();
    const p = g.planets[0]!;
    const before = p.resources.ferrita;
    expect(enqueueProduction(g, "p1", "caza_ligero", 3, T0).ok).toBe(true);
    expect(p.resources.ferrita).toBe(before - 3000);
    const step = unitTimeMs("caza_ligero", 2, 1, energyBalance(p, g.research).ratio);
    // (3000 + 1000) / (2500 · 3) h = 0,533 h
    expect(unitTimeMs("caza_ligero", 2, 1)).toBe(Math.round((4000 / 7500) * HOUR));
    advance(g, T0 + step + 1);
    expect(p.ships.caza_ligero).toBe(1);
    advance(g, T0 + 3 * step + 10);
    expect(p.ships.caza_ligero).toBe(3);
    expect(p.production.hangar).toHaveLength(0);
    expect(g.log.some((e) => e.type === "produccion_terminada")).toBe(true);
  });

  it("cancelar devuelve lo que falta por fabricar", () => {
    const g = armed();
    const p = g.planets[0]!;
    const before = p.resources.ferrita;
    enqueueProduction(g, "p1", "centinela", 4, T0);
    const step = p.production.centro_defensa[0]!.unitMs!;
    expect(cancelLastProduction(g, "p1", "centro_defensa", T0 + step + 1)).toBe(true);
    expect(p.defenses.centinela).toBe(1);
    expect(p.resources.ferrita).toBeCloseTo(before - 2000, -2);
  });

  it("las defensas consumen energía", () => {
    const g = armed();
    const p = g.planets[0]!;
    const e0 = energyBalance(p, g.research).consumed;
    p.defenses.avispa = 10;
    expect(energyBalance(p, g.research).consumed).toBeCloseTo(e0 + 20);
  });
});

describe("límites de flota y viajes", () => {
  it("los escuadrones de cazas crecen con el hangar", () => {
    const g = createGame({ seed: 1, nowMs: T0, speed: 1 });
    const p = g.planets[0]!;
    p.buildings.hangar = 1;
    expect(fleetLimits(p)).toEqual({ squadron: 6 });
    expect(fleetPositions(p, { caza_ligero: 12 }).military).toBe(2);
    expect(fleetPositions(p, { caza_ligero: 13 }).military).toBe(3);
    p.buildings.hangar = 5;
    p.buildings.astillero_pequeno = 3;
    expect(fleetLimits(p)).toEqual({ squadron: 10 });
  });

  it("las flotas no tienen tope de naves", () => {
    const g = armed();
    g.planets[0]!.ships = { caza_ligero: 40 };
    const r = planMission(g, "p1", "ataque", { type: "nido", nestId: "n1" }, { caza_ligero: 40 });
    expect(r.ok ? "" : r.reason).toBe("");
  });

  it("distancia, tiempo y combustible como en OGame", () => {
    const a = { galaxy: 1, system: 10, position: 4 };
    expect(distance(a, { ...a, position: 6 })).toBe(1010);
    expect(distance(a, { ...a, system: 12 })).toBe(2700 + 190);
    expect(travelTimeMs(1010, 12500, 1)).toBe(Math.round((10 + 3500 * Math.sqrt(10100 / 12500)) * 1000));
    expect(travelTimeMs(1010, 12500, 5)).toBe(Math.round(((10 + 3500 * Math.sqrt(10100 / 12500)) * 1000) / 5));
    expect(fuelCost({ caza_ligero: 12 }, 1010)).toBe(Math.ceil(12 * 8 * 1.01 * FUEL_RATE));
  });

  it("una flota que vuelve antes de llegar tarda lo mismo que llevaba volado", () => {
    const g = armed();
    const p = g.planets[0]!;
    p.ships = { caza_ligero: 6 };
    const m = sendMission(g, "p1", "ataque", { type: "nido", nestId: "n1" }, { caza_ligero: 6 }, T0);
    expect(m.ok).toBe(true);
    expect(p.ships.caza_ligero).toBeUndefined();
    expect(recallMission(g, g.missions[0]!.id, T0 + 10 * 60_000)).toBe(true);
    advance(g, T0 + 20 * 60_000 + 1);
    expect(p.ships.caza_ligero).toBe(6);
    expect(g.reports).toHaveLength(0);
  });
});

describe("piratas", () => {
  it("hay tres nidos cerca del planeta natal, del más débil al más fuerte", () => {
    const g = createGame({ seed: 3, nowMs: T0, speed: 1 });
    expect(g.nests.slice(0, 3).map((n) => n.tier)).toEqual([1, 2, 3]);
    // Y otros repartidos por la galaxia, de varias clases.
    expect(g.nests.length).toBe(3 + PIRATES.extraNests);
    expect(new Set(g.nests.map((n) => n.boss)).size).toBe(g.nests.length);
    const home = g.planets[0]!.coords;
    // Los tres primeros, conocidos y a pocos sistemas, pero nunca en el sistema de un jugador.
    for (const n of g.nests.slice(0, 3)) {
      expect(n.seen).toBe(true);
      expect(n.coords.galaxy).toBe(home.galaxy);
      expect(Math.abs(n.coords.system - home.system)).toBeLessThanOrEqual(20);
      expect(systemRole(n.coords)).toBe("npc");
    }
    for (const n of g.nests) expect(n.nextRaidAt).toBeGreaterThanOrEqual(T0 + PIRATES.protectionDays * DAY);
  });

  it("una sonda trae lo que hay en el nido", () => {
    const g = armed();
    g.planets[0]!.ships = { sonda: 1 };
    expect(sendMission(g, "p1", "espionaje", { type: "nido", nestId: "n2" }, { sonda: 1 }, T0).ok).toBe(true);
    advance(g, T0 + 2 * HOUR);
    expect(g.nests[1]!.intel?.ships.caza_ligero).toBe(12);
    expect(g.reports[0]!.kind).toBe("espionaje");
    expect(g.planets[0]!.ships.sonda).toBe(1);
  });

  it("12 cazas ganan a la Guarida casi siempre: botín, recompensa, escombros y reaparición", () => {
    let wins = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const g = armed(seed);
      const p = g.planets[0]!;
      p.buildings.hangar = 1;
      g.research.balistica = 1;
      // Las naves de guerra no llevan carga: el botín vuelve en los cargueros.
      p.ships = { caza_ligero: 12, carguero_ligero: 1 };
      rearmFleet(g, "p1", 100);
      // Fase 5b: la recompensa se escala por el poder del nido frente al tuyo.
      const k = nestRewardFactor(g, g.nests[0]!);
      expect(k).toBeGreaterThanOrEqual(NPC_POWER.rewardMin);
      expect(k).toBeLessThanOrEqual(NPC_POWER.rewardMax);
      const m = sendMission(g, "p1", "ataque", { type: "nido", nestId: "n1" }, { caza_ligero: 12, carguero_ligero: 1 }, T0);
      expect(m.ok).toBe(true);
      advance(g, T0 + 3 * HOUR);
      const r = g.reports.find((x) => x.kind === "ataque")!;
      expect(r.battle).toBeDefined();
      if (r.outcome !== "victoria") continue;
      wins++;
      const n1 = g.nests[0]!;
      expect(n1.destroyedAt).not.toBeNull();
      // Recompensa del nido más los impuestos del planeta (fase 5) en esas 3 horas.
      // (el poder del jugador puede moverse un poco durante el vuelo: ±5 %)
      const bounty = g.credits - 1000 - creditRates(g).net * 3;
      expect(Math.abs(bounty - PIRATE_TIERS[0]!.bounty * k)).toBeLessThanOrEqual(PIRATE_TIERS[0]!.bounty * k * 0.05);
      expect(r.loot!.ferrita).toBeGreaterThan(0);
      expect(r.loot!.ferrita + r.loot!.silicio + r.loot!.helio3).toBeLessThanOrEqual(5000);
      // Escombros, salvo que los piratas huyeran antes de caer (en un asedio su flota puede escapar).
      const fled = Object.values(r.battle!.defensor.byClass).some((c) => (c.escaped ?? 0) > 0);
      if (!fled) expect(n1.debris.ferrita).toBeGreaterThan(0);
      // Destrucción total: el nido no vuelve; otra banda se instala en otro sistema, un nivel más fuerte.
      expect(n1.gone).toBe(true);
      const before = g.nests.length;
      advance(g, T0 + 3 * HOUR + PIRATES.respawnH * HOUR);
      expect(g.nests.includes(n1)).toBe(false);
      expect(g.nests.length).toBe(before);
      expect(g.nests[g.nests.length - 1]!.tier).toBeGreaterThanOrEqual(2);
    }
    expect(wins).toBeGreaterThanOrEqual(14);
  });

  it("los recicladores recogen los escombros", () => {
    const g = armed();
    const p = g.planets[0]!;
    p.buildings.astillero_pequeno = 4;
    g.research.escudos = 2;
    g.nests[0]!.debris = { ferrita: 30_000, silicio: 9000 };
    p.ships = { reciclador: 1 };
    const before = p.resources.ferrita;
    expect(sendMission(g, "p1", "reciclaje", { type: "nido", nestId: "n1" }, { reciclador: 1 }, T0).ok).toBe(true);
    advance(g, T0 + 6 * HOUR);
    const got = g.reports[0]!.collected!;
    expect(got.ferrita + got.silicio).toBe(20_000);
    expect(g.nests[0]!.debris.ferrita + g.nests[0]!.debris.silicio).toBe(19_000);
    expect(p.resources.ferrita).toBeGreaterThan(before + got.ferrita - 1000);
  });

  it("tras la protección llegan incursiones: las defensas combaten y se reconstruyen", () => {
    const g = createGame({ seed: 5, nowMs: T0, speed: 1 });
    g.nests = g.nests.slice(0, 1); // un solo nido: con la tregua entre oleadas, otro podría salir antes
    const p = g.planets[0]!;
    p.defenses = { centinela: 6, enjambre: 4 };
    p.resources = { ferrita: 8000, silicio: 8000, helio3: 2000 };
    const first = g.nests[0]!.nextRaidAt;
    advance(g, first - 1);
    expect(g.raids).toHaveLength(0);
    advance(g, first + 1);
    expect(g.raids).toHaveLength(1);
    advance(g, g.raids[0]!.detectedAt + 1);
    expect(g.log.some((e) => e.type === "incursion_detectada")).toBe(true);
    advance(g, g.raids[0]!.arriveAt + 1);
    const r = g.reports.find((x) => x.kind === "defensa")!;
    expect(r.playerSide).toBe("defensor");
    expect(r.outcome).toBe("victoria");
    expect(p.defenses.centinela! + (p.defenses.enjambre ?? 0)).toBeGreaterThan(0);
  });

  it("sin flota que los cubra, los satélites solares caen en cada ataque al planeta, aunque ganes", () => {
    const g = createGame({ seed: 5, nowMs: T0, speed: 1 });
    g.nests = g.nests.slice(0, 1); // un solo nido: con la tregua entre oleadas, otro podría salir antes
    const p = g.planets[0]!;
    p.defenses = { centinela: 6, enjambre: 4 };
    p.ships.satelite_solar = 40;
    advance(g, g.nests[0]!.nextRaidAt + 1);
    advance(g, g.raids[0]!.arriveAt + 1);
    const r = g.reports.find((x) => x.kind === "defensa")!;
    expect(r.outcome).toBe("victoria");
    expect(r.satellitesLost).toBeGreaterThanOrEqual(4); // 10–20 % de 40
    expect(r.satellitesLost).toBeLessThanOrEqual(8);
    // Mientras la primera incursión vuela puede llegar otra: cuentan las de todos los informes.
    expect(p.ships.satelite_solar).toBe(40 - g.reports.reduce((a, x) => a + (x.satellitesLost ?? 0), 0));
    expect(p.debris.silicio).toBeGreaterThan(0);
  });

  it("satélites: mínimo 1 y más bajas si pierdes", () => {
    const rng = (v: number) => ({ next: () => v });
    expect(satelliteLosses(rng(0), 3, "victoria")).toBe(1);
    expect(satelliteLosses(rng(0), 0, "derrota")).toBe(0);
    expect(satelliteLosses(rng(1), 100, "derrota")).toBe(50);
    expect(satelliteLosses(rng(1), 100, "victoria")).toBe(20);
  });

  it("sin defensas, la incursión se lleva recursos", () => {
    const g = createGame({ seed: 5, nowMs: T0, speed: 1 });
    g.nests = g.nests.slice(0, 1); // un solo nido: con la tregua entre oleadas, otro podría salir antes
    const p = g.planets[0]!;
    advance(g, g.nests[0]!.nextRaidAt + 1);
    advance(g, g.raids[0]!.arriveAt - 1); // los recursos se fijan al llegar: así lo producido en el vuelo no tapa el robo
    p.resources = { ferrita: 8000, silicio: 8000, helio3: 2000 };
    advance(g, g.raids[0]!.arriveAt + 1);
    const r = g.reports.find((x) => x.kind === "defensa")!;
    expect(r.outcome).toBe("derrota");
    expect(r.loot!.ferrita + r.loot!.silicio + r.loot!.helio3).toBeGreaterThan(0);
    expect(p.resources.ferrita).toBeLessThan(8000);
  });

  it("los nidos crecen contigo: tope normal si vas parejo, quietos si ya te superan, y alcanzan al que se escapa", () => {
    // Su poder es solo flotas y defensas, y se compara con tu fuerza (tu poder sin la base).
    const fortin = (force: number) => {
      const g = createGame({ seed: 2, nowMs: T0, speed: 1 });
      g.nests = g.nests.slice(2); // solo el Fortín, que tarda en lanzar incursiones
      const n = g.nests[0]!;
      n.nextRaidAt = Infinity;
      const peak = powerNow(g).base + force;
      g.power = { peak, at: T0 };
      // El poder recordado baja un 3 % al día: se renueva para fijarlo.
      for (let d = 1; d <= 60; d++) {
        g.power = { peak, at: g.now };
        advance(g, T0 + d * DAY);
      }
      return n;
    };
    // Parejo: crece hasta su tope normal.
    const start = createGame({ seed: 2, nowMs: T0, speed: 1 }).nests[2]!;
    const even = fortin(nestPower(start));
    expect(even.growth).toBeGreaterThan(1);
    expect(even.growth).toBeLessThanOrEqual(PIRATES.maxGrowth * 4);
    // Sin flota: el Fortín ya te supera de largo y no crece.
    expect(fortin(0).growth).toBe(1);
    // Muy fuerte: sigue creciendo por encima del tope normal para alcanzarte.
    const far = fortin(1e5);
    expect(far.growth).toBeGreaterThan(PIRATES.maxGrowth);
    expect(far.growth).toBeLessThanOrEqual(PIRATES.maxGrowth * 4);
    expect(far.ships.caza_ligero).toBe(Math.ceil(18 * far.growth));
  });
});

describe("reparación", () => {
  it("las naves dañadas vuelan con menos casco y se reparan pagando", () => {
    const g = armed();
    const p = g.planets[0]!;
    p.damaged = [{ id: "fragata_escolta", hull: 0.5 }, { id: "fragata_escolta", hull: 0.25 }];
    const before = p.resources.ferrita;
    const r = enqueueRepair(g, "p1", "fragata_escolta", T0);
    expect(r.ok).toBe(true);
    // 30 % del coste por cada 100 % de casco perdido: 13000 · 0,3 · (0,5 + 0,75)
    expect(r.ok && r.value.ferrita).toBe(Math.ceil(13000 * 0.3 * 0.5) + Math.ceil(13000 * 0.3 * 0.75));
    // Cada reparación se paga al empezarla: primero la menos dañada.
    expect(before - p.resources.ferrita).toBe(Math.ceil(13000 * 0.3 * 0.5));
    expect(p.damaged).toHaveLength(0);
    advance(g, T0 + 2 * DAY);
    expect(p.ships.fragata_escolta).toBe(2);
    expect(before - p.resources.ferrita).toBe(Math.ceil(13000 * 0.3 * 0.5) + Math.ceil(13000 * 0.3 * 0.75));
  });
});

describe("guardado y campaña", () => {
  it("una partida de la fase 1 (v2) se carga con nidos y sin naves", () => {
    const g = createGame({ seed: 9, nowMs: T0, speed: 1 });
    const raw = JSON.parse(serialize(g));
    raw.schemaVersion = 2;
    for (const k of ["missions", "nests", "raids", "reports", "nextId"]) delete raw[k];
    for (const p of raw.planets) for (const k of ["ships", "damaged", "defenses", "production", "debris"]) delete p[k];
    delete raw.planets[0].buildings.hangar;
    const back = deserialize(JSON.stringify(raw));
    expect(back.schemaVersion).toBe(SCHEMA_VERSION);
    expect(back.nests).toHaveLength(3 + PIRATES.extraNests);
    expect(back.planets[0]!.buildings.hangar).toBe(0);
    expect(back.planets[0]!.production.hangar).toEqual([]);
    advance(back, T0 + DAY);
  });

  it("la partida guardada en medio de una misión sigue igual al cargarla", () => {
    const g = armed();
    g.planets[0]!.ships = { caza_ligero: 12 };
    sendMission(g, "p1", "ataque", { type: "nido", nestId: "n1" }, { caza_ligero: 12 }, T0);
    const copy = deserialize(serialize(g));
    advance(g, T0 + DAY);
    advance(copy, T0 + DAY);
    expect(serialize(copy)).toBe(serialize(g));
  });

  it("el bot gana su primera batalla contra piratas en la primera semana", () => {
    for (const seed of [1, 42]) {
      const g = createGame({ seed, nowMs: T0, speed: 1 });
      runCampaignBot(g, "p1", T0 + 7 * DAY);
      const win = g.reports.find((r) => r.kind === "ataque" && r.outcome === "victoria");
      expect(win, `semilla ${seed}`).toBeDefined();
    }
  });
});
