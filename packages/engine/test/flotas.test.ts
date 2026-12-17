import { describe, expect, it } from "vitest";
import {
  FLEET_COMMAND, advance, combatFleetsOut, createGame, deleteFleetGroup, fleetCap, fleetGroupsOf, fleetPositions, groupReady, slotsCheck, planMission, resolveBattle,
  SCHEMA_VERSION, deserialize, serialize, saveFleetGroup, saveFleetGroups, sendFleets, unassignedShips, sendMission, slotRole, type GameState,
} from "../src/index";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);

/** Partida con astilleros, flota y recursos de sobra. */
function fleetGame(): GameState {
  const g = createGame({ seed: 3, nowMs: T0, speed: 1, livingWorld: false });
  const p = g.planets[0]!;
  Object.assign(p.buildings, { hangar: 4, astillero_pequeno: 5, astillero_mediano: 2, centro_defensa: 2, laboratorio: 4, central_termica: 14 });
  Object.assign(g.research, {
    ingenieria_estructural: 3, balistica: 4, propulsion_combustion: 4, quimica: 2, escudos: 2, sensores: 2, electronica: 3, logistica_flota: 2,
    mineria_espacial: 2,
  });
  p.resources = { ferrita: 1e6, silicio: 1e6, helio3: 1e6 };
  p.goods = { ...p.goods, helix: 1e7 };
  return g;
}

describe("flotas sin puestos: se limita el número de flotas", () => {
  it("cada nave tiene su papel (solo para agruparlas) y las sondas no cuentan", () => {
    expect(slotRole("fragata")).toBe("militar");
    expect(slotRole("carguero_ligero")).toBe("transporte");
    expect(slotRole("nave_suministro")).toBe("logistico");
    expect(slotRole("nave_minera")).toBe("minero");
    expect(slotRole("sonda")).toBeNull();
    const g = fleetGame();
    const p = g.planets[0]!;
    const pos = fleetPositions(p, { fragata: 4, carguero_ligero: 3, nave_suministro: 2, sonda: 5 });
    expect(pos.roles).toEqual({ militar: 4, logistico: 2, transporte: 3, minero: 0 });
  });

  it("una flota lleva las naves que quieras: no hay tope de naves por flota", () => {
    const g = fleetGame();
    const p = g.planets[0]!;
    p.ships.fragata = 400;
    p.ships.carguero_ligero = 200;
    p.ships.nave_suministro = 60;
    g.nests[0]!.seen = true;
    const r = planMission(g, "p1", "ataque", { type: "nido", nestId: g.nests[0]!.id }, { fragata: 400, carguero_ligero: 200, nave_suministro: 60 });
    expect(r.ok).toBe(true);
    expect(slotsCheck("mineria", { nave_minera: 500, carguero_ligero: 300, fragata: 80 }).ok).toBe(true);
    expect(slotsCheck("ataque", { nave_minera: 1 }).ok).toBe(false); // las mineras no atacan
  });

  it("Estado mayor sube las flotas de combate a la vez en todo el imperio", () => {
    const g = fleetGame();
    expect(fleetCap(g)).toBe(FLEET_COMMAND.base);
    g.research.estado_mayor = 3;
    expect(fleetCap(g)).toBe(FLEET_COMMAND.base + 3 * FLEET_COMMAND.perLevel);
  });

  it("el límite cuenta todas las flotas de combate fuera del imperio", () => {
    const g = fleetGame();
    const p = g.planets[0]!;
    p.ships.fragata = 30;
    const target = { type: "nido" as const, nestId: g.nests[0]!.id };
    g.nests[0]!.seen = true;
    const cap = fleetCap(g);
    for (let i = 0; i < cap; i++) expect(sendMission(g, "p1", "ataque", target, { fragata: 1 }, T0).ok).toBe(true);
    expect(combatFleetsOut(g)).toBe(cap);
    // Ninguna más, salga de donde salga, hasta que vuelva una.
    const other = planMission(g, "p1", "ataque", target, { fragata: 1 });
    expect(other.ok).toBe(false);
    if (!other.ok) expect(other.reason).toContain(`${cap} de ${cap}`);
  });
});

describe("guardado v30", () => {
  it("Mando de escuadras e Intendencia desaparecen y lo invertido vuelve a la capital", () => {
    const g = fleetGame();
    const p = g.planets[0]!;
    p.resources = { ferrita: 0, silicio: 0, helio3: 0 };
    const raw = JSON.parse(serialize(g));
    raw.schemaVersion = 29;
    raw.research.mando_escuadras = 2; // 2500+5000 / 2000+4000 / 800+1600
    raw.research.intendencia = 1; // 1500 / 2000 / 1000
    raw.researchQueue = [{ tech: "intendencia", targetLevel: 2, planetId: "p1", paid: { ferrita: 3000, silicio: 4000, helio3: 2000 }, startedAt: T0, endsAt: T0 + HOUR }];
    const m = deserialize(JSON.stringify(raw));
    expect(m.schemaVersion).toBe(SCHEMA_VERSION);
    expect("mando_escuadras" in m.research).toBe(false);
    expect("intendencia" in m.research).toBe(false);
    expect(m.researchQueue).toHaveLength(0);
    expect(m.planets[0]!.resources).toEqual({ ferrita: 7500 + 1500 + 3000, silicio: 6000 + 2000 + 4000, helio3: 2400 + 1000 + 2000 });
  });
});

describe("flotas organizadas", () => {
  it("se guardan con nombre y nave insignia, y saben qué naves faltan", () => {
    const g = fleetGame();
    const p = g.planets[0]!;
    p.ships.fragata = 5;
    p.ships.crucero = 1;
    const r = saveFleetGroup(g, { planetId: "p1", name: "Martillo", flagship: "crucero", ships: { fragata: 8, crucero: 1 } });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(fleetGroupsOf(g, "p1")).toHaveLength(1);
    expect(groupReady(g, r.value)).toEqual({ ships: { fragata: 5, crucero: 1 }, missing: { fragata: 3 } });
    expect(saveFleetGroup(g, { planetId: "p1", name: "Sin insignia", flagship: "acorazado", ships: { fragata: 1 } }).ok).toBe(false);
    expect(saveFleetGroup(g, { planetId: "p1", name: "martillo", ships: { fragata: 1 } }).ok).toBe(false);
    expect(deleteFleetGroup(g, r.value.id)).toBe(true);
  });

  it("cada nave pertenece a una sola flota: el reparto mueve naves entre flotas y libera las sobrantes", () => {
    const g = fleetGame();
    const p = g.planets[0]!;
    p.ships.fragata = 10;
    p.ships.crucero = 1;
    const a = saveFleetGroups(g, "p1", [{ planetId: "p1", name: "Alfa", flagship: "crucero", ships: { fragata: 6, crucero: 1 } }]);
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    const alfa = a.value[0]!;
    expect(unassignedShips(g, "p1")).toEqual({ fragata: 4 });
    // No se pueden coger más naves de las que quedan sin flota.
    expect(saveFleetGroups(g, "p1", [{ planetId: "p1", name: "Beta", ships: { fragata: 5 } }]).ok).toBe(false);
    // Beta se lleva 2 de Alfa más las 4 libres; Alfa libera el crucero.
    const b = saveFleetGroups(g, "p1", [
      { planetId: "p1", name: "Beta", ships: { fragata: 6 } },
      { ...alfa, ships: { fragata: 4 }, flagship: undefined },
    ]);
    expect(b.ok).toBe(true);
    expect(fleetGroupsOf(g, "p1").map((x) => [x.name, x.ships])).toEqual([["Alfa", { fragata: 4 }], ["Beta", { fragata: 6 }]]);
    expect(unassignedShips(g, "p1")).toEqual({ crucero: 1 });
    // Una flota que se queda sin naves se disuelve.
    const beta = fleetGroupsOf(g, "p1")[1]!;
    expect(saveFleetGroups(g, "p1", [{ ...beta, ships: { fragata: 10 } }, { ...alfa, ships: {} }]).ok).toBe(true);
    expect(fleetGroupsOf(g, "p1").map((x) => x.name)).toEqual(["Beta"]);
  });

  it("varias flotas atacan juntas el mismo nido: llegan a la vez y combaten en la misma batalla", () => {
    const g = fleetGame();
    g.research.estado_mayor = 1;
    const p = g.planets[0]!;
    p.ships.fragata = 12;
    p.ships.crucero = 2;
    p.ships.caza_ligero = 20;
    const nest = g.nests[0]!;
    nest.seen = true;
    const target = { type: "nido" as const, nestId: nest.id };
    const sent = sendFleets(g, "p1", "ataque", target, [
      { ships: { fragata: 6, crucero: 1 }, orders: { fleetName: "Alfa", flagship: "crucero", objective: "saqueo" } },
      { ships: { fragata: 6, crucero: 1, caza_ligero: 20 }, orders: { fleetName: "Beta", flagship: "crucero", objective: "saqueo" } },
    ], T0, "juntas");
    if (!sent.ok) throw new Error(sent.reason);
    const [a, b] = sent.value;
    expect(a!.arriveAt).toBe(b!.arriveAt);
    expect(a!.jointId).toBeDefined();
    expect(a!.jointId).toBe(b!.jointId);
    expect(a!.fleetName).toBe("Alfa");
    expect(b!.flagship).toBe("crucero");
    advance(g, a!.arriveAt + 1);
    const reports = g.reports.filter((r) => r.kind === "ataque" && r.battle);
    expect(reports).toHaveLength(1);
    expect(reports[0]!.fleetNames).toEqual(["Alfa", "Beta"]);
    expect(reports[0]!.battle!.atacante.perFleet).toHaveLength(2);
  });

  it("en paralelo cada flota va a su ritmo, y el límite de flotas de combate se respeta", () => {
    const g = fleetGame();
    const p = g.planets[0]!;
    p.ships.fragata = 30;
    const target = { type: "nido" as const, nestId: g.nests[0]!.id };
    g.nests[0]!.seen = true;
    const lim = fleetCap(g);
    const fleets = Array.from({ length: lim + 1 }, (_, i) => ({ ships: { fragata: 2 }, orders: { fleetName: `F${i}` } }));
    const tooMany = sendFleets(g, "p1", "ataque", target, fleets, T0, "paralelo");
    expect(tooMany.ok).toBe(false);
    expect(g.missions).toHaveLength(0); // no sale ninguna
    const ok = sendFleets(g, "p1", "ataque", target, fleets.slice(0, lim), T0, "paralelo");
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.value.every((m) => m.jointId === undefined)).toBe(true);
  });
});

describe("munición mezclada", () => {
  it("cada cañón dispara la salva que más le conviene de lo que lleva a bordo", () => {
    const fleet = (loads: Record<string, number>) => resolveBattle({
      attacker: {
        name: "A", fleets: [{
          name: "A", commander: { level: 0, stars: 0 }, doctrine: "asalto",
          groups: [{ classId: "destructor", count: 6, pilots: { level: 1, stars: 0 }, ammo: Object.keys(loads) }],
          supply: { proyectil: 5000, misil: 5000, celda: 5000 }, specialCharges: loads,
        }],
      },
      defender: {
        name: "B", fleets: [{
          name: "B", commander: { level: 0, stars: 0 }, doctrine: "defensa",
          groups: [{ classId: "caza_ligero", count: 40, pilots: { level: 0, stars: 0 } }, { classId: "crucero", count: 3, pilots: { level: 0, stars: 0 } }],
        }],
      },
      terrainId: "abierto", seed: 7,
    });
    const r = fleet({ perforante: 400, expansiva: 400 });
    const used = r.atacante.fleetUsed![0]!.byType!;
    // Contra escudos, la perforante; contra casco ya sin escudo, la expansiva.
    expect(used.expansiva ?? 0).toBeGreaterThan(0);
    expect(used.perforante ?? 0).toBeGreaterThan(0);
  });

  it("una sonda sobre una flota NPC deja ver lo que lleva", () => {
    const g = createGame({ seed: 5, nowMs: T0, speed: 8, livingWorld: true });
    const p = g.planets[0]!;
    p.ships.sonda = 3;
    p.goods = { ...p.goods, helix: 1e6 };
    advance(g, T0 + 6 * HOUR);
    const e = (g.world?.events ?? []).find((x) => !x.done && x.ships && Object.keys(x.ships).length > 0);
    expect(e).toBeDefined();
    if (!e) return;
    const target = { type: "suceso" as const, eventId: e.id, coords: { ...e.coords } };
    const m = sendMission(g, "p1", "espionaje", target, { sonda: 1 }, g.now);
    if (!m.ok) throw new Error(m.reason);
    advance(g, m.value.arriveAt + 1);
    expect(e.intel?.ships ?? g.reports.find((r) => r.kind === "espionaje")?.note).toBeDefined();
    expect(g.reports.some((r) => r.kind === "espionaje")).toBe(true);
  });
});
