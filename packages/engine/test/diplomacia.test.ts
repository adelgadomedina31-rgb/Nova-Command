import { describe, expect, it } from "vitest";
import {
  advance, canBuild, civWorlds, createDeal, createGame, declareWar, deserialize, diplomacyOf, missionAllows, planMission, productionRates, proposePeace,
  resolveBattle, sendMission, serialize, setDealActive, slotsCheck, groups, NPC_FLIGHT, fleeShare, rearmFleet, type GameState,
} from "../src";

const T0 = Date.UTC(2026, 0, 1);
const HOUR = 3_600_000;

function living(seed = 7): GameState {
  const g = createGame({ seed, nowMs: T0, speed: 8, livingWorld: true });
  const p = g.planets[0]!;
  Object.assign(p.buildings, {
    laboratorio: 3, embajada: 2, hangar: 4, astillero_pequeno: 5, astillero_mediano: 2, centro_defensa: 2, central_termica: 16,
    almacen_ferrita: 8, almacen_silicio: 8, tanque_helio3: 8,
  });
  Object.assign(g.research, { ingenieria_estructural: 3, balistica: 4, propulsion_combustion: 4, escudos: 2, sensores: 2, electronica: 3, logistica_flota: 2 });
  p.resources = { ferrita: 200_000, silicio: 200_000, helio3: 200_000 };
  p.goods = { ...p.goods, helix: 1e7 };
  return g;
}

describe("civilizaciones y diplomacia", () => {
  it("los grupos de los mundos vecinos son civilizaciones con carácter; piensan, crecen y se expanden con el reloj", () => {
    const g = living();
    advance(g, T0 + HOUR);
    const d = diplomacyOf(g);
    expect(d.civs.length).toBeGreaterThan(2);
    const before = g.world.worlds.length;
    advance(g, T0 + 24 * 6 * HOUR);
    expect(g.world.worlds.length).toBeGreaterThan(before);
    expect(d.civs.some((c) => c.history.length > 0)).toBe(true);
    // Determinista y se guarda.
    const copy = deserialize(serialize(g));
    advance(copy, T0 + 24 * 8 * HOUR);
    advance(g, T0 + 24 * 8 * HOUR);
    expect(diplomacyOf(copy).civs.map((c) => Math.round(c.attitude))).toEqual(diplomacyOf(g).civs.map((c) => Math.round(c.attitude)));
  });

  it("las civilizaciones se hacen la guerra entre ellas y llegan otras nuevas con su colonizadora", () => {
    const g = living(7);
    advance(g, T0 + HOUR);
    const start = diplomacyOf(g).civs.length;
    let wars = 0;
    let arrivals = 0;
    for (let h = 12; h <= 24 * 12; h += 12) {
      advance(g, T0 + h * HOUR);
      wars = Math.max(wars, diplomacyOf(g).npcWars?.length ?? 0);
      arrivals = Math.max(arrivals, g.world.events.filter((e) => e.newCiv).length + diplomacyOf(g).civs.length - start);
    }
    expect(wars).toBeGreaterThan(0);
    expect(arrivals).toBeGreaterThan(0);
  });

  it("el trueque mueve recursos cada hora según la rareza, y se apaga sin penalización", () => {
    const g = living(3);
    advance(g, T0 + HOUR);
    const p = g.planets[0]!;
    const c = diplomacyOf(g).civs.find((x) => !x.war && x.attitude >= -20)!;
    const base = productionRates(p, { speed: g.speed, research: g.research, state: g }).perHour;
    const r = createDeal(g, c.id, p.id, "ferrita", "helio3", 1000, T0 + HOUR);
    expect(r.ok).toBe(true);
    const withDeal = productionRates(p, { speed: g.speed, research: g.research, state: g }).perHour;
    expect(withDeal.ferrita).toBeCloseTo(base.ferrita - 1000, 3);
    // Helio-3 es 3 veces más raro: se recibe en torno a un tercio (con comisión, demanda y actitud).
    const got = withDeal.helio3 - base.helio3;
    expect(got).toBeGreaterThan(150);
    expect(got).toBeLessThan(600);
    const att = c.attitude;
    expect(setDealActive(g, (r as { value: { id: number } }).value.id, false, T0 + HOUR).ok).toBe(true);
    expect(c.attitude).toBe(att);
    const off = productionRates(p, { speed: g.speed, research: g.research, state: g }).perHour;
    expect(off.ferrita).toBeCloseTo(base.ferrita, 3);
  });

  it("sin Embajada no hay trueque; en guerra atacan tus planetas y se puede firmar la paz", () => {
    const g = living(11);
    g.planets[0]!.buildings.embajada = 0;
    advance(g, T0 + HOUR);
    const c = diplomacyOf(g).civs[0]!;
    expect(createDeal(g, c.id, "p1", "ferrita", "silicio", 100, T0 + HOUR).ok).toBe(false);
    g.planets[0]!.buildings.embajada = 1;
    expect(declareWar(g, c.id, T0 + HOUR).ok).toBe(true);
    expect(c.war).toBeTruthy();
    advance(g, T0 + 20 * HOUR);
    expect(c.war).toBeTruthy();
    expect(c.war!.attacks).toBeGreaterThan(0);
    const reports = g.reports.filter((r) => r.title.startsWith(`Ataque de ${c.name}`));
    expect(reports.length + g.raids.filter((r) => r.civId === c.id).length).toBeGreaterThan(0);
    g.credits = 1e7;
    const peace = proposePeace(g, c.id, true, g.now);
    expect(peace.ok && peace.value).toBe("aceptada");
    expect(c.war).toBeUndefined();
  });

  it("se puede atacar un mundo vecino (aunque sea pacífico): declara la guerra y hay informe", () => {
    const g = living(5);
    advance(g, T0 + HOUR);
    const c = diplomacyOf(g).civs.find((x) => x.temper === "pacifica") ?? diplomacyOf(g).civs[0]!;
    const w = civWorlds(g, c)[0]!;
    g.planets[0]!.ships = { ...g.planets[0]!.ships, crucero: 8, fragata: 6, carguero_pesado: 4, nave_taller: 2 };
    const plan = planMission(g, "p1", "ataque", { type: "mundo", worldId: w.id }, { crucero: 8, fragata: 6, carguero_pesado: 4, nave_taller: 2 }, { objective: "saqueo" });
    expect(plan.ok ? "" : plan.reason).toBe("");
    const m = sendMission(g, "p1", "ataque", { type: "mundo", worldId: w.id }, { crucero: 8, fragata: 6, carguero_pesado: 4, nave_taller: 2 }, T0 + HOUR, { objective: "saqueo" });
    expect(m.ok).toBe(true);
    expect(c.war?.by).toBe("jugador");
    advance(g, (m as { value: { arriveAt: number } }).value.arriveAt + 1000);
    expect(g.reports.some((r) => r.title.startsWith(`Ataque a ${w.name}`))).toBe(true);
  });
});

describe("mundo NPC destruido del todo", () => {
  it("parte de sus fuerzas huye antes del asalto a la superficie y coloniza otro planeta", () => {
    const g = living(5);
    advance(g, T0 + HOUR);
    const c = diplomacyOf(g).civs[0]!;
    const w = civWorlds(g, c)[0]!;
    w.level = 2;
    w.ships = { fragata: 8 };
    w.defenses = {};
    const before = new Set(g.world.worlds.map((x) => x.id));
    const fleet = { crucero: 8, fragata: 6, carguero_pesado: 4, nave_taller: 2 };
    g.planets[0]!.ships = { ...g.planets[0]!.ships, ...fleet };
    rearmFleet(g, "p1", 100); // las naves de guerra solo pelean con munición
    const m = sendMission(g, "p1", "ataque", { type: "mundo", worldId: w.id }, fleet, T0 + HOUR, { objective: "destruccion_total" });
    expect(m.ok ? "" : m.reason).toBe("");
    const arrive = (m as { value: { arriveAt: number } }).value.arriveAt;
    advance(g, arrive + 1000);
    const r = g.reports.find((x) => x.title.startsWith(`Ataque a ${w.name}`))!;
    expect(r.outcome).toBe("victoria");
    // El mundo desaparece…
    expect(g.world.worlds.some((x) => x.id === w.id)).toBe(false);
    // …y los que huyeron fundan otro de la misma civilización, con la escolta de la evacuación.
    const refuge = g.world.worlds.find((x) => !before.has(x.id) && x.group === w.group && x.foundedAt === r.at);
    expect(refuge).toBeDefined();
    expect(refuge!.level).toBe(1);
    expect(refuge!.ships.fragata ?? 0).toBeGreaterThanOrEqual(fleeShare({ fragata: 8 }).fragata!);
    expect(Math.abs(refuge!.coords.system - w.coords.system)).toBeGreaterThanOrEqual(NPC_FLIGHT.minGap);
    expect(r.note).toContain(`fundó ${refuge!.name}`);
    // La civilización sigue viva.
    expect(c.gone).toBeFalsy();
  });

  it("si solo vienes a saquear, nadie huye: toda su guarnición combate", () => {
    expect(fleeShare({ fragata: 12, crucero: 3 })).toEqual({ fragata: 3 });
  });
});

describe("otros arreglos", () => {
  it("las naves de reparación y escudos van en ataques, escoltas y minería", () => {
    for (const id of ["nave_taller", "proyector_escudos", "nodriza_reparacion"]) {
      expect(missionAllows("ataque", id)).toBe(true);
      expect(missionAllows("escolta", id)).toBe(true);
      expect(missionAllows("mineria", id)).toBe(true);
    }
  });

  it("minería: sin límite de mineras, transportes ni logísticas", () => {
    const g = living();
    expect(slotsCheck(g.planets[0]!, g.research, "mineria", { nave_minera: 400, carguero_pesado: 200, cisterna: 50 }).ok).toBe(true);
  });

  it("casillas: mejorar no gasta casillas", () => {
    const g = living();
    const p = g.planets[0]!;
    p.fields = 1;
    p.resources = { ferrita: 1e9, silicio: 1e9, helio3: 1e9 };
    expect(canBuild(p, "mina_ferrita", g.research).ok).toBe(true);
  });

  it("¡a muerte!: tras un empate en las rondas normales se reagrupa y sigue hasta un resultado definitivo", () => {
    const side = (name: string) => ({ name, fleets: [{ name, commander: { level: 2, stars: 0 }, doctrine: "asalto" as const, groups: groups({ acorazado: 30 }, [], 2) }] });
    let found = false;
    for (let seed = 1; seed < 40 && !found; seed++) {
      const plain = resolveBattle({ attacker: side("A"), defender: side("B"), terrainId: "abierto", seed });
      if (plain.winner !== "empate" || plain.reason.includes("retiran")) continue;
      const nq = resolveBattle({ attacker: side("A"), defender: side("B"), terrainId: "abierto", seed, noQuarter: true });
      expect(nq.regroupedAfter).toBe(plain.roundsFought);
      expect(nq.roundsFought).toBeGreaterThan(plain.roundsFought);
      found = true;
    }
    expect(found).toBe(true);
  });
});
