import { describe, expect, it } from "vitest";
import {
  ASTEROIDS, ORE_INFO, advance, canProduce, canResearch, cancelProduction, clusterAt, clusterKey, createGame, enqueueProduction, markScanned,
  planMission, regionVein, systemAt, respawnMs, researchGoods, sendMission, setMiningPriority, systemClusters, unitGoods, type GameState,
} from "../src/index";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);

function ready(seed = 1): GameState {
  const g = createGame({ seed, nowMs: T0, speed: 1 });
  const p = g.planets[0]!;
  Object.assign(p.buildings, { hangar: 5, astillero_pequeno: 5, laboratorio: 6, central_termica: 20, fabrica_municion: 2 });
  Object.assign(g.research, {
    ingenieria_estructural: 4, balistica: 4, propulsion_combustion: 4, quimica: 3, escudos: 3, sensores: 2, electronica: 3,
    mineria_espacial: 4, mineria_profunda: 3, materiales_compuestos: 3, motor_fusion: 2, laseres: 2, laseres_extraccion: 2,
  });
  p.resources = { ferrita: 2_000_000, silicio: 2_000_000, helio3: 1_000_000 };
  p.goods = { ...p.goods, helix: 1e6 };
  return g;
}

describe("cúmulos de asteroides", () => {
  it("cada sistema tiene de 1 a 3 cúmulos, deterministas, con asteroides de mena por región", () => {
    const g = ready();
    const home = g.planets[0]!.coords;
    const a = systemClusters(g, home);
    expect(a.length).toBeGreaterThanOrEqual(1);
    expect(a.length).toBeLessThanOrEqual(3);
    expect(systemClusters(g, home)).toEqual(a);
    for (const c of a) {
      expect(c.asteroids.length).toBeGreaterThanOrEqual(4);
      expect(c.scanned).toBe(false);
      for (const x of c.asteroids) expect(x.amount).toBeGreaterThan(0);
    }
    // La veta de la región es la mena que más sale en sus cúmulos (en muchos sistemas).
    const vein = regionVein(g.seed, home.galaxy, 1);
    const tally: Record<string, number> = {};
    for (let s = 1; s <= 60; s++) for (const c of systemClusters(g, { galaxy: home.galaxy, system: s })) for (const x of c.asteroids) tally[x.ore] = (tally[x.ore] ?? 0) + 1;
    const top = Object.entries(tally).sort((x, y) => y[1] - x[1])[0]![0];
    expect(["ferrita", vein]).toContain(top);
  });

  it("la sonda minera prospecta un cúmulo y vuelve con su mena", () => {
    const g = ready();
    const p = g.planets[0]!;
    p.ships.sonda_minera = 1;
    const target = { type: "cumulo" as const, coords: { ...p.coords }, slot: 0 };
    expect(planMission(g, "p1", "exploracion", target, { sonda: 1 }).ok).toBe(false);
    const sent = sendMission(g, "p1", "exploracion", target, { sonda_minera: 1 }, T0);
    if (!sent.ok) throw new Error(sent.reason);
    advance(g, sent.value.returnAt + 1);
    expect(clusterAt(g, p.coords, 0).scanned).toBe(true);
    const r = g.reports.find((x) => x.title.startsWith("Prospección"));
    expect(r?.cluster?.asteroids.length).toBe(clusterAt(g, p.coords, 0).asteroids.length);
    expect(p.ships.sonda_minera).toBe(1);
  });

  it("mina por orden de prioridad, agota asteroides y el orden se cambia a mitad", () => {
    const g = ready();
    const p = g.planets[0]!;
    p.ships = { ...p.ships, barcaza_minera: 6, carguero_pesado: 10 };
    const target = { type: "cumulo" as const, coords: { ...p.coords }, slot: 0 };
    markScanned(g, clusterKey(p.coords, 0), T0);
    const v = clusterAt(g, p.coords, 0);
    const order = v.asteroids.map((a) => a.index).reverse();
    const sent = sendMission(g, "p1", "mineria", target, { barcaza_minera: 6, carguero_pesado: 10 }, T0, { stance: "huir", miningOrder: order });
    if (!sent.ok) throw new Error(sent.reason);
    const m = sent.value;
    advance(g, m.arriveAt + 1);
    m.mining!.pirateAt = null;
    // Escaneado de antes: empieza a extraer al llegar, por el primero de la lista.
    expect(m.mining!.since).toBeLessThanOrEqual(m.arriveAt + 1);
    const first = v.asteroids[order[0]!]!;
    const rate = m.mining!.perHour * (m.mining!.cluster!.deep + (1 - m.mining!.cluster!.deep) * ORE_INFO[first.ore].hardness);
    const tFirst = m.arriveAt + Math.ceil((first.amount / rate) * HOUR);
    // Cambia el orden a mitad del primero: el segundo pasa a ser el último.
    const mid = m.arriveAt + Math.round((tFirst - m.arriveAt) / 2);
    const newOrder = [order[0]!, ...order.slice(2), order[1]!];
    const ch = setMiningPriority(g, m.id, newOrder, mid);
    expect(ch.ok).toBe(true);
    expect(m.mining!.cluster!.order).toEqual(newOrder);
    // Volver a fijar el orden guarda lo extraído hasta ahora.
    expect(setMiningPriority(g, m.id, newOrder, tFirst + 60_000).ok).toBe(true);
    const now = clusterAt(g, p.coords, 0, g.now);
    expect(now.asteroids[order[0]!]!.left).toBe(0);
    // El siguiente que se mina es el nuevo segundo, no el antiguo.
    expect(now.asteroids[order[1]!]!.left).toBe(now.asteroids[order[1]!]!.amount);
    m.tickAt = Math.min(m.tickAt ?? Infinity, m.mining!.fullAt);
    advance(g, m.mining!.fullAt + 1);
    expect(m.phase === "vuelta" || !g.missions.includes(m)).toBe(true);
    const rep = g.reports.find((r) => r.kind === "mineria" && r.cluster);
    expect(rep?.note).toContain("Se agotaron");
  });

  it("un cúmulo vacío desaparece y al tiempo llega otro distinto", () => {
    const g = ready();
    const p = g.planets[0]!;
    const key = clusterKey(p.coords, 0);
    const v = clusterAt(g, p.coords, 0);
    g.asteroids = { [key]: { gen: 0, taken: v.asteroids.map((a) => a.amount), emptyAt: T0, scannedGen: 0, scannedAt: T0 } };
    const empty = clusterAt(g, p.coords, 0, T0 + 1);
    expect(empty.empty).toBe(true);
    expect(planMission(g, "p1", "exploracion", { type: "cumulo", coords: { ...p.coords }, slot: 0 }, { sonda_minera: 1 }).ok).toBe(false);
    const later = clusterAt(g, p.coords, 0, T0 + respawnMs(g) + 1);
    expect(later.empty).toBe(false);
    expect(later.gen).toBe(1);
    expect(later.scanned).toBe(false);
    expect(later.left).toBeGreaterThan(0);
    expect(ASTEROIDS.respawnH).toBeGreaterThan(0);
  });

  it("de un planeta solo se recoge el helio-3 de un gigante gaseoso", () => {
    const g = ready();
    const p = g.planets[0]!;
    p.ships.nave_minera = 1;
    const rock = systemAt(g, p.coords).bodies.find((b) => !(b.kind === "planeta" && b.type === "gaseoso") && b.id !== p.body)!;
    const r = planMission(g, "p1", "mineria", { type: "cuerpo", coords: { ...p.coords, position: rock.position }, body: rock.id }, { nave_minera: 1 });
    expect(r.ok).toBe(false);
  });
});

describe("materiales avanzados", () => {
  it("las naves M+ piden placas de titanio; las L y XL, también componentes e imanes", () => {
    expect(unitGoods("fragata")).toEqual({});
    expect(unitGoods("destructor").placas_titanio).toBeGreaterThan(0);
    expect(unitGoods("acorazado").componentes).toBeGreaterThan(0);
    expect(unitGoods("titan").imanes).toBeGreaterThan(0);
    expect(unitGoods("colonizadora")).toEqual({});
    expect(unitGoods("lote_perforante").lingote_titanio).toBeGreaterThan(0);
  });

  it("sin placas no se encarga un destructor; con ellas se pagan al empezar y se devuelven al cancelar", () => {
    const g = ready();
    const p = g.planets[0]!;
    const need = unitGoods("destructor").placas_titanio!;
    p.goods.placas_titanio = 0;
    const no = canProduce(g, "p1", "destructor", 1);
    expect(no.ok).toBe(false);
    if (!no.ok) expect(no.reason).toContain("placas de titanio");
    p.goods.placas_titanio = need * 2;
    expect(enqueueProduction(g, "p1", "destructor", 2, T0).ok).toBe(true);
    expect(p.goods.placas_titanio).toBe(need);
    const idx = p.production.astillero_pequeno.findIndex((q) => q.unitId === "destructor");
    expect(cancelProduction(g, "p1", "astillero_pequeno", idx, T0 + 1000)).toBe(true);
    expect(p.goods.placas_titanio).toBe(need * 2);
  });

  it("la investigación avanzada pide materiales", () => {
    const g = ready();
    const p = g.planets[0]!;
    expect(researchGoods("electronica", 3)).toEqual({});
    expect(researchGoods("electronica", 4).componentes).toBeGreaterThan(0);
    p.goods.componentes = 0;
    expect(canResearch(g, "p1", "electronica").ok).toBe(false);
    p.goods.componentes = 10_000;
    expect(canResearch(g, "p1", "electronica").ok).toBe(true);
  });
});
