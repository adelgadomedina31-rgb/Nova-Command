import { describe, expect, it } from "vitest";
import {
  magazineFree, unloadSpecial, reloadSpecial,
  AMMO_LOT, PILOT_RANKS, PRODUCTION_BY_ID, SCHEMA_VERSION, SHIP_CLASSES, VARIANTS, advance, ammoNeed, canProduce, classCount, courseCheck,
  createGame, crewOf, fleetAmmoCapacity, crewTrainingCheck, deserialize, enqueueCourse, enqueueCrewTraining, enqueueProduction, fleetLimits, fleetSpeed,
  officerExp, officerLimit, planMission, recallMission, recruitCheck, recruitOfficer, resolveBattle, sendMission, serialize,
  simulateMany, vsMultiplier, rearmFleet, fleetSupplyCapacity, xpToReach, type GameState,
} from "../src/index";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);

/** Partida con academia, fábrica de munición y astilleros, y recursos de sobra. */
function base(seed = 1): GameState {
  const g = createGame({ seed, nowMs: T0, speed: 1 });
  const p = g.planets[0]!;
  Object.assign(p.buildings, {
    hangar: 5, astillero_pequeno: 5, centro_defensa: 4, laboratorio: 6, central_termica: 20, academia: 4, fabrica_municion: 2,
  });
  Object.assign(g.research, {
    ingenieria_estructural: 4, balistica: 4, propulsion_combustion: 4, quimica: 3, escudos: 3, sensores: 2, electronica: 2,
    quimica_municion: 1, materiales_compuestos: 1, laseres: 2, motor_fusion: 1, coheteria: 3,
  });
  p.resources = { ferrita: 2_000_000, silicio: 2_000_000, helio3: 1_000_000 };
  p.goods = { ...p.goods, helix: 1e6, placas_titanio: 50_000, componentes: 50_000, imanes: 50_000, lingote_titanio: 50_000, circuito_basico: 50_000, polvo_neodimio: 50_000 };
  g.credits = 100_000;
  return g;
}

describe("guardado v6", () => {
  it("una partida v5 se migra con tripulaciones, munición, academia y oficiales", () => {
    const g = createGame({ seed: 2, nowMs: T0, speed: 1 });
    const raw = JSON.parse(serialize(g));
    raw.schemaVersion = 5;
    delete raw.officers;
    for (const p of raw.planets) {
      for (const k of ["crews", "ammo", "defenseAmmo", "academy"]) delete p[k];
      delete p.production.astillero_orbital;
      delete p.production.fabrica_municion;
      delete p.buildings.academia;
    }
    delete raw.research.logistica_flota;
    const back = deserialize(JSON.stringify(raw));
    expect(back.schemaVersion).toBe(SCHEMA_VERSION);
    expect(back.officers).toEqual([]);
    const p = back.planets[0]!;
    expect(p.crews).toEqual({});
    expect(p.ammo).toEqual({});
    expect(p.defenseAmmo).toBe("estandar");
    expect(p.academy).toEqual([]);
    expect(p.production.astillero_orbital).toEqual([]);
    expect(p.buildings.academia).toBe(0);
    expect(back.research.logistica_flota).toBe(0);
  });
});

describe("oficiales y academia", () => {
  it("la academia limita cuántos oficiales hay; empiezan en nivel 1", () => {
    const g = base();
    g.planets[0]!.buildings.academia = 2;
    expect(officerLimit(g)).toBe(2);
    const a = recruitOfficer(g, "p1", T0);
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    expect(officerExp(a.value).level).toBe(1);
    expect(recruitOfficer(g, "p1", T0).ok).toBe(true);
    const c = recruitCheck(g, "p1");
    expect(c.ok).toBe(false);
    if (!c.ok) expect(c.reason).toContain("Límite");
  });

  it("los cursos suben un nivel hasta academia ÷ 2; más arriba solo combatiendo", () => {
    const g = base();
    const o = recruitOfficer(g, "p1", T0);
    if (!o.ok) throw new Error(o.reason);
    expect(enqueueCourse(g, "p1", o.value.id, T0).ok).toBe(true); // academia 4: hasta nivel 2
    advance(g, T0 + 24 * HOUR);
    expect(officerExp(o.value).level).toBe(2);
    const again = courseCheck(g, "p1", o.value.id);
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.reason).toContain("solo combatiendo");
  });

  it("un oficial en misión no puede ir a otra ni a un curso", () => {
    const g = base();
    const p = g.planets[0]!;
    p.ships.fragata = 4;
    const o = recruitOfficer(g, "p1", T0);
    if (!o.ok) throw new Error(o.reason);
    const target = { type: "nido" as const, nestId: g.nests[0]!.id };
    expect(sendMission(g, "p1", "ataque", target, { fragata: 2 }, T0, { officerId: o.value.id }).ok).toBe(true);
    expect(o.value.missionId).not.toBeNull();
    expect(planMission(g, "p1", "ataque", target, { fragata: 2 }, { officerId: o.value.id }).ok).toBe(false);
    expect(courseCheck(g, "p1", o.value.id).ok).toBe(false);
  });
});

describe("tripulaciones", () => {
  it("la academia entrena hasta Experimentado y no más", () => {
    const g = base();
    const p = g.planets[0]!;
    p.ships.fragata = 5;
    expect(crewOf(p, "fragata").level).toBe(0);
    expect(enqueueCrewTraining(g, "p1", "fragata", T0).ok).toBe(true);
    advance(g, T0 + 24 * HOUR);
    expect(crewOf(p, "fragata").level).toBe(1);
    expect(enqueueCrewTraining(g, "p1", "fragata", g.now).ok).toBe(true);
    advance(g, g.now + 24 * HOUR);
    expect(PILOT_RANKS[crewOf(p, "fragata").level]).toBe("Experimentado");
    const c = crewTrainingCheck(g, "p1", "fragata");
    expect(c.ok).toBe(false);
  });

  it("las naves nuevas diluyen la experiencia y un grupo perdido vuelve a reclutas", () => {
    const g = base();
    const p = g.planets[0]!;
    p.ships.fragata_escolta = 2;
    p.crews.fragata_escolta = xpToReach(2);
    expect(enqueueProduction(g, "p1", "fragata_escolta", 2, T0).ok).toBe(true);
    advance(g, T0 + 48 * HOUR);
    expect(p.ships.fragata_escolta).toBe(4);
    expect(p.crews.fragata_escolta).toBeCloseTo(xpToReach(2) / 2, 0);
    // Se pierden todas: las siguientes empiezan como reclutas.
    p.ships.fragata_escolta = 0;
    delete p.ships.fragata_escolta;
    expect(classCount(g, p, "fragata_escolta")).toBe(0);
    expect(enqueueProduction(g, "p1", "fragata_escolta", 1, g.now).ok).toBe(true);
    advance(g, g.now + 24 * HOUR);
    expect(crewOf(p, "fragata_escolta").level).toBe(0);
    expect(p.crews.fragata_escolta ?? 0).toBe(0);
  });

  it("una batalla da experiencia a las tripulaciones que sobreviven y al oficial", () => {
    const g = base(3);
    const p = g.planets[0]!;
    p.ships.destructor = 6;
    const o = recruitOfficer(g, "p1", T0);
    if (!o.ok) throw new Error(o.reason);
    const xp0 = o.value.xp;
    const nest = g.nests[0]!;
    const m = sendMission(g, "p1", "ataque", { type: "nido", nestId: nest.id }, { destructor: 6 }, T0, { officerId: o.value.id, doctrine: "asalto" });
    if (!m.ok) throw new Error(m.reason);
    advance(g, m.value.returnAt + 1);
    expect(g.reports.some((r) => r.kind === "ataque" && r.battle)).toBe(true);
    expect(p.crews.destructor ?? 0).toBeGreaterThan(0);
    expect(o.value.xp).toBeGreaterThan(xp0);
    expect(o.value.battles).toBe(1);
    expect(o.value.missionId).toBeNull();
  });
});

describe("munición", () => {
  it("la fábrica hace lotes que van al polvorín, con su capacidad", () => {
    const g = base();
    const p = g.planets[0]!;
    expect(enqueueProduction(g, "p1", "lote_perforante", 2, T0).ok).toBe(true);
    advance(g, T0 + 24 * HOUR);
    expect(p.ammo.perforante).toBe(2 * AMMO_LOT);
    const full = canProduce(g, "p1", "lote_perforante", 200);
    expect(full.ok).toBe(false);
    if (!full.ok) expect(full.reason).toContain("polvorín");
    // Los tipos avanzados piden más nivel de fábrica.
    expect(canProduce(g, "p1", "lote_guiada", 1).ok).toBe(false);
  });

  it("la flota carga la munición al salir y devuelve la que no gasta", () => {
    const g = base();
    const p = g.planets[0]!;
    p.ships.fragata = 4;
    p.ammo.perforante = 10;
    const need = ammoNeed({ fragata: 4 });
    expect(need).toBe(4);
    const target = { type: "nido" as const, nestId: g.nests[2]!.id };
    p.ammoAuto = false;
    expect(rearmFleet(g, "p1", 100).ok).toBe(true);
    const cap = fleetSupplyCapacity({ fragata: 4 });
    expect(p.aboard).toEqual(cap);
    const m = sendMission(g, "p1", "ataque", target, { fragata: 4 }, T0, { ammo: "perforante", ammoCharges: 4 });
    if (!m.ok) throw new Error(m.reason);
    expect(p.ammo.perforante).toBe(6);
    expect(m.value.ammoLoads).toEqual({ perforante: 4 });
    // La munición de a bordo sale con las naves.
    expect(m.value.loaded).toEqual(cap);
    expect(p.aboard).toEqual({ proyectil: 0, misil: 0, celda: 0 });
    recallMission(g, m.value.id, T0 + 1000);
    advance(g, T0 + 10 * HOUR);
    // La especial vuelve a bordo, no al polvorín (eso es opcional).
    expect(p.ammo.perforante).toBe(6);
    expect(p.specialAboard?.perforante).toBe(4);
    expect(p.aboard).toEqual(cap);
    // La siguiente salida usa primero la de a bordo.
    const again = planMission(g, "p1", "ataque", target, { fragata: 4 }, { ammoLoads: { perforante: 4 } });
    if (!again.ok) throw new Error(again.reason);
    expect(again.value.ammoRoom.perforante!.aboard).toBe(4);
    // Descargarla al polvorín respeta su capacidad.
    const free = magazineFree(p);
    const un = unloadSpecial(g, "p1");
    expect(un.ok).toBe(free > 0);
    if (un.ok) expect(p.ammo.perforante).toBe(6 + Math.min(4, free));
    // Y recargarla llena las armas que la usan, desde el polvorín.
    const before = p.ammo.perforante!;
    const re = reloadSpecial(g, "p1", "perforante");
    if (!re.ok) throw new Error(re.reason);
    expect(p.ammo.perforante).toBe(before - re.value);
    expect(p.specialAboard?.perforante).toBeGreaterThan(0);
    // Sin cargas suficientes no se puede elegir.
    p.ammo.perforante = 1;
    p.specialAboard = {};
    expect(planMission(g, "p1", "ataque", target, { fragata: 4 }, { ammo: "perforante", ammoCharges: 4 }).ok).toBe(false);
  });

  it("carga varias municiones especiales a la vez, también mezcladas en el mismo tipo de arma, y cada arma usa la suya", () => {
    const g = base();
    const p = g.planets[0]!;
    p.ships.destructor = 3;
    p.ammo.perforante = 400;
    p.ammo.infrarrojo = 400;
    p.ammo.fragmentacion = 400;
    p.ammoAuto = false;
    expect(rearmFleet(g, "p1", 100).ok).toBe(true);
    const target = { type: "nido" as const, nestId: g.nests[0]!.id };
    // Dos del mismo tipo de arma (cañones) pueden ir juntas, si entre las dos caben.
    const mixed = planMission(g, "p1", "ataque", target, { destructor: 3 }, { ammoLoads: { perforante: 10, fragmentacion: 10 } });
    expect(mixed.ok).toBe(true);
    const room = fleetAmmoCapacity({ destructor: 3 }, [], "perforante");
    const over = planMission(g, "p1", "ataque", target, { destructor: 3 }, { ammoLoads: { perforante: room, fragmentacion: 1 } });
    expect(over.ok).toBe(false);
    const m = sendMission(g, "p1", "ataque", target, { destructor: 3 }, T0, { ammoLoads: { perforante: 120, infrarrojo: 90 } });
    if (!m.ok) throw new Error(m.reason);
    expect(m.value.ammoLoads).toEqual({ perforante: 120, infrarrojo: 90 });
    expect(p.ammo.perforante).toBe(280);
    expect(p.ammo.infrarrojo).toBe(310);
    advance(g, T0 + 3 * 24 * HOUR);
    const r = g.reports.find((x) => x.kind === "ataque" && x.ammoUsed);
    expect(r?.ammoUsed?.byType?.perforante ?? 0).toBeGreaterThan(0);
    expect(r?.ammoUsed?.byType?.infrarrojo ?? 0).toBeGreaterThan(0);
    // Lo que no se gastó vuelve al polvorín.
    if (!g.missions.some((x) => x.id === m.value.id)) {
      expect(p.ammo.perforante).toBe(280);
      expect(p.specialAboard?.perforante ?? 0).toBe(120 - r!.ammoUsed!.byType!.perforante!);
    }
  });
});

describe("naves, variantes y defensas", () => {
  it("cada variante pide un nivel más en su tecnología de énfasis y cuesta un 10 % más", () => {
    for (const [baseId, specs] of Object.entries(VARIANTS)) {
      const b = PRODUCTION_BY_ID[baseId]!;
      for (const v of specs) {
        const d = PRODUCTION_BY_ID[v.id]!;
        expect(d.facility).toBe(b.facility);
        const extra = Object.entries(d.tech).filter(([t, n]) => n > (b.tech[t as keyof typeof b.tech] ?? 0));
        expect(extra).toHaveLength(1);
        expect(SHIP_CLASSES[v.id]!.cost.ferrita).toBe(Math.round(SHIP_CLASSES[baseId]!.cost.ferrita * 1.1));
      }
    }
  });

  it("el destructor Lebrel cambia láseres medios por armas S: más fuego contra cazas, menos contra naves grandes", () => {
    const by = (id: string, size: "S" | "M" | "L") =>
      SHIP_CLASSES[id]!.weapons.filter((w) => (w.size ?? "M") === size).reduce((a, w) => a + w.damage * w.shots, 0);
    expect(by("destructor_lebrel", "S")).toBeGreaterThan(by("destructor", "S") * 1.5);
    expect(by("destructor_lebrel", "M")).toBeLessThan(by("destructor", "M"));
  });

  it("el bombardero de línea destroza defensas pero apenas daña naves", () => {
    const bombs = SHIP_CLASSES.bombardero_linea!.weapons[0]!;
    expect(vsMultiplier(bombs, SHIP_CLASSES.bastion!)).toBe(1);
    // Las bombas solo caen sobre defensas: a las naves no les tiran.
    expect(bombs.onlyTags).toEqual(["defensa"]);
    expect(bombs.shots).toBeGreaterThanOrEqual(18);
  });

  it("el destructor sale del astillero pequeño 5; el escudo planetario, uno por planeta", () => {
    const g = base();
    expect(canProduce(g, "p1", "destructor", 1).ok).toBe(true);
    expect(canProduce(g, "p1", "egida", 1).ok).toBe(true);
    const two = canProduce(g, "p1", "egida", 2);
    expect(two.ok).toBe(false);
    if (!two.ok) expect(two.reason).toContain("1 por planeta");
  });

  it("los motores de fusión aceleran solo a las naves que los usan", () => {
    const g = base();
    const before = fleetSpeed({ destructor: 1 }, g.research);
    const frag = fleetSpeed({ fragata: 1 }, g.research);
    g.research.motor_fusion = 5;
    expect(fleetSpeed({ destructor: 1 }, g.research)).toBeGreaterThan(before);
    expect(fleetSpeed({ fragata: 1 }, g.research)).toBe(frag);
  });

  it("límites de flota por hitos, con Logística de flota", () => {
    const g = base();
    const p = g.planets[0]!;
    expect(fleetLimits(p, g.research).military).toBe(8); // pequeño 5 sin logística: 10 − 2
    g.research.logistica_flota = 1;
    expect(fleetLimits(p, g.research)).toMatchObject({ military: 10, support: 3, attackMissions: 2 });
    p.buildings.astillero_mediano = 1;
    g.research.logistica_flota = 2;
    expect(fleetLimits(p, g.research)).toMatchObject({ military: 15, support: 4, attackMissions: 3 });
  });
});

describe("una flota veterana pequeña resiste a una 3 veces mayor", () => {
  const fleet = (n: number, pilots: number, cmd: number, doctrine: "asalto" | "emboscada" | "defensa") => ({
    name: "f", commander: { level: cmd, stars: 0 }, doctrine, groups: [{ classId: "destructor", count: n, pilots: { level: pilots, stars: 0 } }],
  });
  it("8 destructores veteranos con un comodoro no pierden contra 24 novatos", () => {
    for (const terrainId of ["asteroides", "abierto"]) {
      const doctrine = terrainId === "asteroides" ? "emboscada" : "defensa";
      const r = simulateMany({ attacker: { name: "A", fleets: [fleet(24, 0, 1, "asalto")] }, defender: { name: "D", fleets: [fleet(8, 3, 5, doctrine)] }, terrainId }, 200);
      expect(r.attackerWins).toBeLessThan(0.1);
    }
  });

  it("sin experiencia ni oficial, la misma flota pequeña cae", () => {
    const r = resolveBattle({ attacker: { name: "A", fleets: [fleet(24, 0, 1, "asalto")] }, defender: { name: "D", fleets: [fleet(8, 0, 0, "defensa")] }, terrainId: "abierto", seed: 7 });
    expect(r.winner).toBe("atacante");
  });
});
