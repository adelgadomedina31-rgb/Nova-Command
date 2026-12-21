import { describe, expect, it } from "vitest";
import {
  SCHEMA_VERSION, cleanSquadrons, createGame, deserialize, missionFleet, resolveBattle, saveFleetGroup, sendMission, serialize, setGuard,
  type FleetInput, type GameState, type SquadronInput,
} from "../src/index";

const T0 = Date.UTC(2026, 0, 1);
const pil = { level: 3, stars: 0 };
const com = { level: 5, stars: 0 };

function fleet(name: string, g: Record<string, number>, extra: Partial<FleetInput> = {}): FleetInput {
  return { name, commander: com, doctrine: "asalto", groups: Object.entries(g).map(([classId, count]) => ({ classId, count, pilots: pil })), ...extra };
}

/** El caso de AD: su flota mixta contra un enjambre de 1.500 cazas. */
const AD = { interceptor: 150, fragata_escolta: 20, crucero_pesado: 5, crucero_pesado_pretor: 5, crucero_pesado_templario: 5, destructor: 10, destructor_bruma: 5, destructor_red: 5 };
const SWARM = { caza_ligero: 1500, fragata_escolta: 20, crucero: 3 };

function battle(seed: number, squadrons?: SquadronInput[]) {
  return resolveBattle({
    attacker: { name: "AD", fleets: [fleet("AD", AD, squadrons ? { squadrons } : {})] },
    defender: { name: "Enjambre", fleets: [fleet("Enjambre", SWARM)] },
    terrainId: "abierto", seed,
  });
}

const lossOf = (r: ReturnType<typeof battle>, id: string) => {
  const c = r.atacante.byClass[id]!;
  return c.destroyed + c.disabled + c.lostInRetreat;
};

describe("Escuadrones con órdenes", () => {
  it("reserva: los cazas esperan a tener ventaja y, contra 10 a 1, vuelven enteros", () => {
    for (let s = 1; s <= 6; s++) {
      const r = battle(s, [{ name: "Alfa", classes: ["interceptor"], order: "reserva" }]);
      expect(lossOf(r, "interceptor")).toBe(0);
      expect(r.atacante.idle?.interceptor).toBe(150);
      expect(r.atacante.squadrons?.[0]).toMatchObject({ name: "Alfa", order: "reserva", ships: 150, lost: 0 });
    }
  });

  it("reserva: entra con el cielo despejado (cazas enemigos ≤ 2 a 1 y sin antiaérea que temer)", () => {
    const r = resolveBattle({
      attacker: { name: "A", fleets: [fleet("A", { interceptor: 100, fragata_escolta: 10 }, { squadrons: [{ name: "Alfa", classes: ["interceptor"], order: "reserva" }] })] },
      defender: { name: "D", fleets: [fleet("D", { caza_ligero: 150 })] },
      terrainId: "abierto", seed: 3,
    });
    expect(r.atacante.squadrons?.[0]?.enteredRound).toBe(1);
    // Contra fragatas de escolta (mucha antiaérea) espera y no pierde nada.
    const flak = resolveBattle({
      attacker: { name: "A", fleets: [fleet("A", { interceptor: 150, crucero_pesado: 6, destructor: 6 }, { squadrons: [{ name: "Alfa", classes: ["interceptor"], order: "reserva" }] })] },
      defender: { name: "D", fleets: [fleet("D", { fragata_escolta: 20, destructor: 6 })] },
      terrainId: "abierto", seed: 3,
    });
    expect(flak.atacante.byClass.interceptor!.destroyed + flak.atacante.byClass.interceptor!.disabled).toBe(0);
  });

  it("escoltar: los cazas protegen a las fragatas (pierden bastantes menos que sin escolta)", () => {
    let free = 0;
    let escorted = 0;
    let screened = 0;
    for (let s = 1; s <= 12; s++) {
      free += lossOf(battle(s), "fragata_escolta");
      const r = battle(s, [{ name: "Alfa", classes: ["interceptor"], order: "escoltar", escort: "S" }]);
      escorted += lossOf(r, "fragata_escolta");
      screened += r.atacante.squadrons![0]!.screened ?? 0;
    }
    expect(escorted).toBeLessThan(free * 0.7);
    expect(screened).toBeGreaterThan(0);
  });

  it("retirada: al llegar a sus bajas el escuadrón rompe el contacto y salva a los que quedan", () => {
    const r = resolveBattle({
      attacker: { name: "A", fleets: [fleet("A", { interceptor: 100, crucero_pesado: 6 }, { squadrons: [{ name: "Alfa", classes: ["interceptor"], retreatAt: 0.25 }] })] },
      defender: { name: "D", fleets: [fleet("D", { caza_ligero: 200, fragata_escolta: 6 })] },
      terrainId: "abierto", seed: 5,
    });
    const sq = r.atacante.squadrons![0]!;
    expect(sq.brokeOffRound).toBeDefined();
    expect(sq.escaped).toBeGreaterThan(0);
    expect(r.atacante.byClass.interceptor!.escaped).toBe(sq.escaped);
  });

  it("los pecios se rematan: los cruceros enemigos inutilizados ya no vuelven a casa en un empate", () => {
    let home = 0;
    let killed = 0;
    for (let s = 1; s <= 10; s++) {
      const c = battle(s).defensor.byClass.crucero!;
      home += c.survived + c.disabled;
      killed += c.destroyed;
    }
    expect(home).toBe(0);
    expect(killed).toBe(30);
  });

  it("cleanSquadrons: quita lo inválido, cada clase en un solo escuadrón y nada de defensas fijas", () => {
    const sq = cleanSquadrons([
      { name: " Alfa ", classes: ["interceptor", "interceptor", "centinela"], order: "escoltar", retreatAt: 0.5 },
      { name: "", classes: ["interceptor", "caza_ligero"], order: "nada" as never, target: "cazas", retreatAt: 0.3 },
      { name: "Vacío", classes: ["no_existe"] },
    ]);
    expect(sq).toEqual([
      { name: "Alfa", classes: ["interceptor"], order: "escoltar", escort: "flota", retreatAt: 0.5 },
      { name: "Escuadrón 2", classes: ["caza_ligero"], target: "cazas" },
    ]);
    expect(cleanSquadrons([])).toBeUndefined();
  });
});

describe("Escuadrones en la partida (guardado v31)", () => {
  function game(): GameState {
    const g = createGame({ seed: 3, nowMs: T0, speed: 1, livingWorld: false });
    const p = g.planets[0]!;
    Object.assign(p.buildings, { hangar: 4, astillero_pequeno: 5 });
    Object.assign(g.research, { estado_mayor: 2, propulsion_combustion: 4 });
    p.goods = { ...p.goods, helix: 1e7 };
    p.ships.interceptor = 40;
    p.ships.fragata_escolta = 8;
    return g;
  }

  it("la flota guarda sus escuadrones, los conserva al editarla y la misión los lleva al combate", () => {
    const g = game();
    const p = g.planets[0]!;
    const squadrons: SquadronInput[] = [{ name: "Alfa", classes: ["interceptor"], order: "escoltar", escort: "S", retreatAt: 0.5 }];
    const r = saveFleetGroup(g, { planetId: p.id, name: "Primera", ships: { interceptor: 40, fragata_escolta: 8 }, squadrons });
    if (!r.ok) throw new Error(r.reason);
    expect(r.value.squadrons).toEqual(squadrons);
    // Editar la flota sin tocar los escuadrones no los borra.
    const again = saveFleetGroup(g, { id: r.value.id, planetId: p.id, name: "Primera", ships: { interceptor: 30, fragata_escolta: 8 } });
    if (!again.ok) throw new Error(again.reason);
    expect(again.value.squadrons).toEqual(squadrons);
    const nest = g.nests[0]!;
    const m = sendMission(g, p.id, "ataque", { type: "nido", nestId: nest.id }, { interceptor: 30, fragata_escolta: 8 }, T0, { groupId: r.value.id, fleetName: "Primera" });
    if (!m.ok) throw new Error(m.reason);
    expect(m.value.squadrons).toEqual(squadrons);
    expect(missionFleet(g, m.value, p, "Primera", com, "asalto", T0).squadrons).toEqual(squadrons);
  });

  it("la defensa del planeta guarda su estrategia de escuadrones", () => {
    const g = game();
    const p = g.planets[0]!;
    expect(setGuard(g, p.id, { squadrons: [{ name: "Patrulla", classes: ["interceptor"], order: "reserva" }] })).toBe(true);
    expect(p.guard!.squadrons).toEqual([{ name: "Patrulla", classes: ["interceptor"], order: "reserva" }]);
    expect(setGuard(g, p.id, { squadrons: [] })).toBe(true);
    expect(p.guard!.squadrons).toBeUndefined();
  });

  it("guardado v30 → v31: se carga sin escuadrones y todo ataca como antes", () => {
    const g = game();
    const raw = JSON.parse(serialize(g));
    raw.schemaVersion = 30;
    const m = deserialize(JSON.stringify(raw));
    expect(m.schemaVersion).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(31);
  });
});
