import { describe, expect, it } from "vitest";
import {
  COMBAT, PRODUCTION_BY_ID, SCHEMA_VERSION, SHIP_CLASSES, createGame, deserialize, ewarReach, playerBonus, resolveBattle, serialize, unitEra,
  type BattleInput, type FleetInput, type SideResult,
} from "../src/index";

const T0 = Date.UTC(2026, 0, 1);
const lv = (level: number) => ({ level, stars: 0 });
type G = Record<string, number>;
const fleet = (name: string, g: G, extra: Partial<FleetInput> = {}): FleetInput => ({
  name, commander: lv(3), doctrine: "asalto", groups: Object.entries(g).map(([classId, count]) => ({ classId, count, pilots: lv(2) })), ...extra,
});
const battle = (att: FleetInput[], def: FleetInput[], seed: number, extra: Partial<BattleInput> = {}) =>
  resolveBattle({ attacker: { name: "A", fleets: att }, defender: { name: "D", fleets: def }, terrainId: "abierto", seed, ...extra });

/** Aciertos / disparos de un bando (todas las familias), sumando varias semillas. */
function hitRate(runs: (seed: number) => SideResult, seeds = 12): number {
  let shots = 0;
  let hits = 0;
  for (let s = 1; s <= seeds; s++) {
    for (const f of Object.values(runs(s).fire ?? {})) {
      shots += f!.shots;
      hits += f!.hits;
    }
  }
  return hits / Math.max(1, shots);
}

describe("Fase 8 · guerra electrónica que escala con el volumen", () => {
  it("una sola nave ya cubre algo; más naves cubren más, cada vez más despacio, y nunca toda una flota grande", () => {
    const faro = SHIP_CLASSES.fragata_faro!.ewar!.paint!;
    const one = ewarReach(faro, 200).coverage;
    const ten = ewarReach(10 * faro, 200).coverage;
    const fifty = ewarReach(50 * faro, 400).coverage;
    expect(one).toBeGreaterThan(0);
    expect(ten).toBeGreaterThan(one * 5); // crece con el volumen…
    expect(ten).toBeLessThan(one * 10); // …pero con rendimientos decrecientes
    expect(fifty).toBeLessThan(0.5); // 50 Faros no pintan una flota de 200 naves medianas
    expect(ewarReach(50 * faro, 20).coverage).toBeGreaterThan(0.99); // contra 10 naves, casi todas
    expect(ewarReach(faro, 200).intensity).toBeCloseTo(COMBAT.ewar.minIntensity, 1);
    expect(ewarReach(50 * faro, 20).intensity).toBe(1);
  });

  it("las cuatro variantes nuevas piden Guerra electrónica y su era", () => {
    expect(PRODUCTION_BY_ID.fragata_faro!.tech.guerra_electronica).toBe(1);
    expect(PRODUCTION_BY_ID.fragata_cerrojo!.tech.guerra_electronica).toBe(2);
    expect(PRODUCTION_BY_ID.destructor_bruma!.tech.guerra_electronica).toBe(3);
    expect(PRODUCTION_BY_ID.destructor_red!.tech.guerra_electronica).toBe(5);
    expect(unitEra("destructor_red")).toBe(6);
    expect(SHIP_CLASSES.destructor_bruma!.variantOf).toBe("destructor");
  });

  it("los Faros hacen que la flota acierte más (sobre todo a lo que esquiva)", () => {
    const base = { crucero: 6, fragata: 6 };
    const target = { fragata: 30, destructor: 10 };
    const plain = hitRate((s) => battle([fleet("A", { ...base, fragata: 10 })], [fleet("D", target)], s, { maxRounds: 2 }).atacante);
    const painted = hitRate((s) => battle([fleet("A", { ...base, fragata_faro: 10 })], [fleet("D", target)], s, { maxRounds: 2 }).atacante);
    expect(painted).toBeGreaterThan(plain * 1.03);
  });

  it("los Bruma bajan el acierto de las naves medianas y grandes enemigas", () => {
    const enemy = { crucero: 6, acorazado: 2 };
    const clean = hitRate((s) => battle([fleet("A", { destructor: 12 })], [fleet("D", enemy)], s, { maxRounds: 2 }).defensor);
    const jammed = hitRate((s) => battle([fleet("A", { destructor_bruma: 12 })], [fleet("D", enemy)], s, { maxRounds: 2 }).defensor);
    expect(jammed).toBeLessThan(clean * 0.95);
    const r = battle([fleet("A", { destructor_bruma: 12 })], [fleet("D", enemy)], 1, { maxRounds: 2 });
    expect(r.atacante.ewar!.jammed).toBeGreaterThan(0);
    expect(r.atacante.ewar!.jamMisses).toBeGreaterThan(0);
  });

  it("los inhibidores impiden saltar a una flota que se retira y la persecución la castiga", () => {
    let heldOrTrapped = 0;
    let lostFree = 0;
    let lostWebbed = 0;
    for (let s = 1; s <= 15; s++) {
      const att = { acorazado: 3, crucero: 6 };
      const free = battle([fleet("A", { ...att, fragata: 8 })], [fleet("D", { fragata: 10, destructor: 3 })], s);
      const web = battle([fleet("A", { ...att, fragata_cerrojo: 8 })], [fleet("D", { fragata: 10, destructor: 3 })], s);
      const lost = (r: SideResult) => Object.values(r.byClass).reduce((a, c) => a + c.destroyed + c.lostInRetreat, 0);
      lostFree += lost(free.defensor);
      lostWebbed += lost(web.defensor);
      heldOrTrapped += (web.atacante.ewar?.heldRetreat ?? 0) + (web.atacante.ewar?.trapped ?? 0);
    }
    expect(heldOrTrapped).toBeGreaterThan(0);
    expect(lostWebbed).toBeGreaterThan(lostFree);
  });

  it("sin naves de guerra electrónica la batalla no cambia ni lo informa", () => {
    const r = battle([fleet("A", { crucero: 4 })], [fleet("D", { fragata: 10 })], 7);
    expect(r.atacante.ewar).toBeUndefined();
    expect(r.defensor.ewar).toBeUndefined();
  });
});

describe("Fase 8 · órdenes de fuego, órdenes entre flotas e insignia", () => {
  it("flanquear con «atacar logística» daña más naves de apoyo que el fuego equilibrado", () => {
    const enemy = { crucero: 3, nave_taller: 3, cisterna: 3 };
    const ids = ["nave_taller", "cisterna"];
    const support = (r: SideResult) => ids.reduce((a, id) => a + (r.byClass[id]?.destroyed ?? 0) + (r.byClass[id]?.disabled ?? 0), 0)
      + r.damaged.filter((d) => ids.includes(d.classId)).reduce((a, d) => a + 1 - d.hullFraction, 0);
    let bal = 0;
    let log = 0;
    for (let s = 1; s <= 6; s++) {
      bal += support(battle([fleet("A", { destructor: 24 })], [fleet("D", enemy)], s, { maxRounds: 4 }).defensor);
      log += support(battle([fleet("A", { destructor: 24 }, { stance: "flanquear", fireOrder: "atacar_logistica" })], [fleet("D", enemy)], s, { maxRounds: 4 }).defensor);
    }
    expect(log).toBeGreaterThan(bal);
  });

  it("una escolta con «proteger a» recibe parte del fuego dirigido a la flota que cuida", () => {
    const r = battle(
      [fleet("Escolta", { fragata_escolta: 12 }, { stance: "proteger", protects: 1 }), fleet("Línea", { acorazado: 2 })],
      [fleet("D", { crucero: 8 })], 3, { maxRounds: 3 },
    );
    const stats = r.atacante.fleetStats!;
    expect(stats[0]!.screened).toBeGreaterThan(0);
  });

  it("flanquear llega a la retaguardia a partir de la ronda 2 con naves más rápidas", () => {
    const r = battle([fleet("F", { fragata: 12 }, { stance: "flanquear" })], [fleet("D", { acorazado: 2, cisterna: 2 })], 5, { maxRounds: 3 });
    expect(r.atacante.fleetStats![0]!.flankedFrom).toBe(2);
  });

  it("la nave insignia sube la moral inicial y su caída se nota", () => {
    const plain = battle([fleet("A", { crucero: 4 })], [fleet("D", { fragata: 6 })], 2);
    const flag = battle([fleet("A", { crucero: 4 }, { flagship: "crucero" })], [fleet("D", { fragata: 6 })], 2);
    expect(flag.rounds[0]!.atacante.morale).toBe(plain.rounds[0]!.atacante.morale + COMBAT.flagship.morale);
  });

  it("Guerra electrónica y Sensores dan potencia y resistencia", () => {
    const b = playerBonus({ guerra_electronica: 4, sensores: 15 } as never);
    expect(b.ewar).toBeCloseTo(0.2);
    expect(b.eccm).toBe(0.4);
  });
});

describe("Fase 8 · escombros con bienes y guardado v28", () => {
  it("las naves medianas y grandes hundidas dejan placas, componentes e imanes", () => {
    const r = battle([fleet("A", { acorazado: 6, crucero: 10 })], [fleet("D", { dreadnought: 1, crucero: 4 })], 4);
    expect(r.debrisGoods?.placas_titanio ?? 0).toBeGreaterThan(0);
  });

  it("migra una partida v27: Guerra electrónica a 0", () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(28);
    const g = createGame({ seed: 5, nowMs: T0, speed: 1 });
    const raw = JSON.parse(serialize(g));
    raw.schemaVersion = 27;
    delete raw.research.guerra_electronica;
    const m = deserialize(JSON.stringify(raw));
    expect(m.schemaVersion).toBe(SCHEMA_VERSION);
    expect(m.research.guerra_electronica).toBe(0);
  });
});
