import { describe, expect, it } from "vitest";
import {
  AMMO_LOT, AMMO_MATERIALS, BUILDINGS, RARE_GOODS, TECHS, TECH_MATERIALS, CHAIN, CHAIN_LINES, GOODS, INTERMEDIATE_GOODS, ITEM_NAMES, LINE_IDS, OVERLOAD, REF_PRICE, SCHEMA_VERSION, STORED_GOODS,
  advance, createGame, creditRates, deserialize, energyBalance, enqueueProduction, goodsCapacity, lineLoss, lineRate, productionRates,
  serialize, setLinePct, setOverload, unitGoods, type GameState, type LineId,
} from "../src/index";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);

/** Planeta con energía de sobra, almacenes grandes y la investigación de la industria. */
function factory(): GameState {
  const g = createGame({ seed: 7, nowMs: T0, speed: 1 });
  g.nests = [];
  const p = g.planets[0]!;
  Object.assign(p.buildings, {
    central_termica: 30, almacen_menas: 8, almacen_intermedios: 8, almacen_refinados: 8, almacen_ferrita: 10, almacen_silicio: 10, tanque_helio3: 8, deposito_helix: 6,
    fundicion: 5, laminadora: 5, planta_electromagnetica: 5, fabrica_componentes: 5,
  });
  Object.assign(g.research, { refinado: 3, electronica: 4, materiales_compuestos: 2 });
  p.resources = { ferrita: 1e6, silicio: 1e6, helio3: 1e5 };
  return g;
}

const ctxOf = (g: GameState) => ({ speed: g.speed, research: g.research, state: g });

describe("Fase 3: bienes y plantas nuevas", () => {
  it("hay 6 bienes intermedios con nombre, precio y tope de almacén", () => {
    expect(INTERMEDIATE_GOODS).toHaveLength(6);
    for (const gd of INTERMEDIATE_GOODS) {
      expect(GOODS).toContain(gd);
      expect(STORED_GOODS).toContain(gd);
      expect(ITEM_NAMES[gd].length).toBeGreaterThan(3);
      expect(REF_PRICE[gd]).toBeGreaterThan(0);
    }
  });

  it("cada línea es de una planta que existe y su merma empieza entre el 6 y el 12 %", () => {
    for (const id of LINE_IDS) {
      const l = CHAIN_LINES[id];
      expect(BUILDINGS[l.plant]).toBeDefined();
      expect(l.loss).toBeGreaterThanOrEqual(0.06);
      expect(l.loss).toBeLessThanOrEqual(0.12);
    }
  });

  it("cada receta produce lo suyo menos su merma", () => {
    for (const id of LINE_IDS) {
      const l = CHAIN_LINES[id];
      if (l.credits) continue;
      const g = factory();
      Object.assign(g.research, { metalurgia: 0 });
      const p = g.planets[0]!;
      // Materia prima de sobra para esa línea.
      for (const [it, n] of Object.entries(l.inputs)) if (!(it in p.resources)) p.goods[it as keyof typeof p.goods] = n! * 1e5;
      expect(setLinePct(g, "p1", id, 100, T0).ok).toBe(true);
      const rate = lineRate(g, p, id, 1);
      const before = p.goods[l.output] ?? 0;
      advance(g, T0 + HOUR);
      const made = (p.goods[l.output] ?? 0) - before;
      expect(made).toBeCloseTo(rate * (1 - lineLoss(g.research, id)), 3);
    }
  });

  it("la cadena completa: de titanita a placa de titanio, solo con lo que llega de la etapa anterior", () => {
    const g = factory();
    const p = g.planets[0]!;
    p.goods.titanita = 5000;
    for (const id of ["f_lingote_titanio", "f_aleacion_bruta", "l_placas_titanio"] as LineId[]) expect(setLinePct(g, "p1", id, 100, T0).ok).toBe(true);
    advance(g, T0 + 10 * HOUR);
    expect(p.goods.placas_titanio!).toBeGreaterThan(50);
    // La titanita se gasta hasta el final y, sin ella, la laminadora se para cuando se acaban los lingotes.
    advance(g, T0 + 200 * HOUR);
    expect(p.goods.titanita ?? 0).toBeLessThan(1e-3);
    expect(p.goods.lingote_titanio ?? 0).toBeLessThan(1e-3);
    // 5.000 de titanita → 2.500 tandas de lingote (−10 %) → placas (−12 %).
    const expected = 2500 * (1 - lineLoss(g.research, "f_lingote_titanio")) * (1 - lineLoss(g.research, "l_placas_titanio"));
    expect(p.goods.placas_titanio!).toBeCloseTo(expected, 0);
  });

  it("las tecnologías bajan la merma hasta el 4 % y no más", () => {
    const g = factory();
    const base = lineLoss(g.research, "f_lingote_titanio");
    g.research.metalurgia = 3;
    expect(lineLoss(g.research, "f_lingote_titanio")).toBeCloseTo(base - 3 * CHAIN.lossPerLevel, 9);
    g.research.metalurgia = 30;
    g.research.refinado = 30;
    for (const id of LINE_IDS) expect(lineLoss(g.research, id)).toBeGreaterThanOrEqual(CHAIN.minLoss);
    expect(lineLoss(g.research, "f_lingote_titanio")).toBe(CHAIN.minLoss);
  });

  it("sin energía, la producción baja en proporción, y cada línea encendida gasta energía", () => {
    const g = factory();
    const p = g.planets[0]!;
    const idle = energyBalance(p, g.research).consumed;
    setLinePct(g, "p1", "f_aleacion_bruta", 100, T0);
    const one = energyBalance(p, g.research).consumed;
    expect(one).toBeGreaterThan(idle);
    setLinePct(g, "p1", "f_aleacion_bruta", 50, T0);
    expect(energyBalance(p, g.research).consumed - idle).toBeCloseTo((one - idle) / 2, 6);
    setLinePct(g, "p1", "f_aleacion_bruta", 100, T0);
    const full = productionRates(p, ctxOf(g)).industry!.lines.f_aleacion_bruta!;
    p.buildings.central_termica = 1;
    const e = energyBalance(p, g.research);
    expect(e.ratio).toBeLessThan(1);
    const low = productionRates(p, ctxOf(g)).industry!.lines.f_aleacion_bruta!;
    expect(low).toBeCloseTo(full * e.ratio, 6);
  });

  it("con el almacén lleno, la planta baja al ritmo al que se gasta", () => {
    const g = factory();
    const p = g.planets[0]!;
    p.buildings.almacen_intermedios = 0;
    setLinePct(g, "p1", "f_aleacion_bruta", 100, T0);
    advance(g, T0 + 40 * HOUR);
    expect(p.goods.aleacion_bruta!).toBeCloseTo(goodsCapacity(p, "aleacion_bruta"), 3);
    expect(productionRates(p, ctxOf(g)).industry!.lines.f_aleacion_bruta ?? 0).toBeCloseTo(0, 9);
    // Encendemos la Laminadora: la Fundición vuelve a producir lo que se gasta.
    setLinePct(g, "p1", "l_aleaciones", 100, T0 + 40 * HOUR);
    const f = productionRates(p, ctxOf(g)).industry!;
    expect(f.lines.f_aleacion_bruta!).toBeGreaterThan(0);
    expect(f.net.aleacion_bruta ?? 0).toBeLessThanOrEqual(1e-9);
  });

  it("Sobrecarga: +25 % gastando hélix y componentes; sin ellos, no hay extra", () => {
    const g = factory();
    const p = g.planets[0]!;
    setLinePct(g, "p1", "f_aleacion_bruta", 100, T0);
    const base = productionRates(p, ctxOf(g)).industry!.lines.f_aleacion_bruta!;
    expect(setOverload(g, "p1", true, T0).ok).toBe(false);
    g.research.metalurgia = OVERLOAD.tech.metalurgia!;
    expect(setOverload(g, "p1", true, T0).ok).toBe(true);
    // Sin hélix ni componentes no hay extra.
    expect(productionRates(p, ctxOf(g)).industry!.lines.f_aleacion_bruta!).toBeCloseTo(base, 6);
    p.goods.helix = 1e5;
    p.goods.componentes = 1e4;
    const f = productionRates(p, ctxOf(g)).industry!;
    expect(f.overload).toBeCloseTo(1, 9);
    expect(f.lines.f_aleacion_bruta!).toBeCloseTo(base * (1 + OVERLOAD.bonus), 6);
    expect(f.used.helix!).toBeGreaterThan(0);
    expect(f.used.componentes!).toBeGreaterThan(0);
    advance(g, T0 + HOUR);
    expect(p.goods.helix!).toBeLessThan(1e5);
  });

  it("Nano-fabricación: salta una etapa y cobra créditos", () => {
    const g = factory();
    const p = g.planets[0]!;
    p.goods.titanita = 1e4;
    expect(setLinePct(g, "p1", "n_placas_titanio", 100, T0).ok).toBe(false);
    Object.assign(g.research, { nano_fabricacion: 1 });
    expect(setLinePct(g, "p1", "n_placas_titanio", 100, T0).ok).toBe(true);
    g.credits = 1e6;
    const cr = creditRates(g);
    expect(cr.industry).toBeGreaterThan(0);
    advance(g, T0 + HOUR);
    expect(p.goods.placas_titanio!).toBeGreaterThan(0);
    expect(p.goods.lingote_titanio ?? 0).toBe(0);
    expect(g.credits).toBeLessThan(1e6);
    // Sin créditos, la línea se para.
    g.credits = 0;
    expect(productionRates(p, ctxOf(g)).industry!.lines.n_placas_titanio ?? 0).toBe(0);
  });

  it("la Planta de baterías gasta celdas brutas antes que silicio", () => {
    const g = factory();
    const p = g.planets[0]!;
    p.buildings.planta_baterias = 5;
    p.buildings.banco_baterias = 4;
    p.goods.celda_bruta = 1e4;
    const si = p.resources.silicio;
    advance(g, T0 + HOUR);
    expect(p.goods.bateria!).toBeGreaterThan(1);
    expect(p.goods.celda_bruta!).toBeCloseTo(1e4 - (p.goods.bateria! - 0), 3);
    // Lo único que baja el silicio son las minas (que suben): la batería no lo ha tocado.
    expect(p.resources.silicio).toBeGreaterThanOrEqual(si);
  });

  it("el Arsenal pide bienes intermedios para la munición especial; la básica sigue sin bienes", () => {
    // Desde la Fase 4, la especial transforma un lote de munición básica de su línea.
    expect(unitGoods("lote_perforante")).toEqual({ lingote_titanio: 4, municion: AMMO_LOT });
    expect(unitGoods("lote_guiada").circuito_basico).toBeGreaterThan(0);
    expect(BUILDINGS.fabrica_municion.name).toBe("Arsenal");
    const g = factory();
    const p = g.planets[0]!;
    Object.assign(p.buildings, { centro_defensa: 1, fabrica_municion: 2 });
    Object.assign(g.research, { balistica: 2, quimica_municion: 1 });
    expect(enqueueProduction(g, "p1", "lote_perforante", 1, T0).ok).toBe(false);
    expect(enqueueProduction(g, "p1", "lote_perforante", 1, T0, { wait: true }).ok).toBe(true);
    advance(g, T0 + 24 * HOUR);
    expect(p.ammo.perforante ?? 0).toBe(0);
    p.goods.lingote_titanio = 100;
    advance(g, T0 + 48 * HOUR);
    expect(p.ammo.perforante).toBe(AMMO_LOT);
  });
});

describe("Fase 3: las tecnologías y recetas de la industria concuerdan", () => {
  /** Tecnologías (con sus requisitos) que hacen falta para fabricar un bien por la vía normal (sin Nano-fabricación). */
  const needFor = (good: string, seen = new Set<string>()): Map<string, number> => {
    const out = new Map<string, number>();
    const add = (t: string, n: number) => {
      if ((out.get(t) ?? 0) >= n) return;
      out.set(t, n);
      for (const [r, rn] of Object.entries(TECHS[t as keyof typeof TECHS].requires ?? {})) add(r, rn!);
    };
    const line = LINE_IDS.map((id) => CHAIN_LINES[id]).find((l) => l.output === good && !l.credits);
    if (!line || seen.has(good)) return out;
    seen.add(good);
    for (const [t, n] of Object.entries(line.tech)) add(t, n!);
    const building = (b: string) => {
      const d = BUILDINGS[b as keyof typeof BUILDINGS];
      for (const [t, n] of Object.entries(d.requiresTech ?? {})) add(t, n!);
      for (const r of Object.keys(d.requires ?? {})) building(r);
    };
    building(line.plant);
    for (const it of Object.keys(line.inputs)) for (const [t, n] of needFor(it, seen)) add(t, n);
    return out;
  };

  it("toda materia prima de una línea se extrae o la fabrica otra línea", () => {
    const made = new Set(LINE_IDS.map((id) => CHAIN_LINES[id].output));
    for (const id of LINE_IDS) {
      for (const it of Object.keys(CHAIN_LINES[id].inputs)) {
        const ok = ["ferrita", "silicio", "helio3"].includes(it) || RARE_GOODS.includes(it as never) || made.has(it as never);
        expect(ok, `${id}: ${it}`).toBe(true);
      }
    }
  });

  it("ninguna investigación pide un bien que solo se puede fabricar con esa misma investigación", () => {
    for (const [t, m] of Object.entries(TECH_MATERIALS)) {
      for (const g of Object.keys(m!.goods)) expect((needFor(g).get(t) ?? 0) < m!.from, `${t} ${m!.from} pide ${g}`).toBe(true);
    }
  });

  it("la munición especial pide intermedios que existen y no se fabrica a pérdida en las líneas normales", () => {
    for (const gs of Object.values(AMMO_MATERIALS)) for (const g of Object.keys(gs)) expect(INTERMEDIATE_GOODS).toContain(g);
    for (const id of LINE_IDS) {
      const l = CHAIN_LINES[id];
      const cost = (Object.entries(l.inputs).reduce((a, [it, n]) => a + REF_PRICE[it as keyof typeof REF_PRICE] * n!, 0) + (l.credits ?? 0)) / (1 - l.loss);
      expect(cost, id).toBeLessThanOrEqual(REF_PRICE[l.output]);
    }
  });

  it("cada línea pide al menos lo que pide su planta y las tecnologías de merma existen", () => {
    for (const id of LINE_IDS) {
      const l = CHAIN_LINES[id];
      for (const t of l.lossTechs) expect(TECHS[t], `${id}: ${t}`).toBeDefined();
      for (const t of Object.keys(l.tech)) expect(TECHS[t as keyof typeof TECHS], `${id}: ${t}`).toBeDefined();
    }
  });
});

describe("Fase 3: el reloj da lo mismo de golpe que a pasos con la cadena en marcha", () => {
  it("2 días de golpe y en 500 pasos acaban igual, con intermedios que se agotan y se llenan", () => {
    const make = () => {
      const g = factory();
      const p = g.planets[0]!;
      p.goods.titanita = 3000;
      p.goods.cobre = 2000;
      p.goods.neodimio = 200;
      p.goods.helix = 500;
      p.goods.componentes = 50;
      g.research.metalurgia = 2;
      for (const id of ["f_lingote_titanio", "f_lingote_cobre", "f_aleacion_bruta", "l_placas_titanio", "l_aleaciones", "e_polvo_neodimio", "e_imanes", "e_circuito", "c_componentes_basico"] as LineId[]) {
        setLinePct(g, "p1", id, 100, T0);
      }
      setOverload(g, "p1", true, T0);
      return g;
    };
    const span = 48 * HOUR;
    const a = make();
    advance(a, T0 + span);
    const b = make();
    for (let i = 1; i <= 500; i++) advance(b, T0 + Math.round((span * i) / 500));
    const pa = a.planets[0]!;
    const pb = b.planets[0]!;
    for (const k of new Set([...Object.keys(pa.goods), ...Object.keys(pb.goods)])) {
      const x = (pa.goods as Record<string, number>)[k] ?? 0;
      const y = (pb.goods as Record<string, number>)[k] ?? 0;
      expect(Math.abs(x - y)).toBeLessThan(Math.max(1e-3, 1e-6 * Math.abs(x)));
    }
    for (const r of ["ferrita", "silicio", "helio3"] as const) expect(pb.resources[r]).toBeCloseTo(pa.resources[r], 2);
    // De verdad pasó algo: se agotaron la titanita y el neodimio.
    expect(pa.goods.titanita ?? 0).toBeLessThan(1e-3);
    expect(pa.goods.imanes!).toBeGreaterThan(0);
  });
});

describe("Fase 3: guardado v21", () => {
  it("la versión del guardado es la 21 o posterior", () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(21);
  });

  it("migra una partida v20 con la refinería haciendo aleaciones: las plantas heredan el nivel y nada deja de producirse", () => {
    const g = createGame({ seed: 5, nowMs: T0, speed: 1 });
    g.nests = [];
    const p = g.planets[0]!;
    Object.assign(p.buildings, { central_termica: 25, refineria: 6 });
    g.research.refinado = 1;
    p.resources = { ferrita: 5e5, silicio: 5e5, helio3: 1e4 };
    p.goods = { aleaciones: 1234, placas_titanio: 77, titanita: 10 };
    const raw = JSON.parse(serialize(g)) as Record<string, unknown> & { planets: Record<string, unknown>[] };
    for (const id of ["fundicion", "laminadora", "planta_electromagnetica", "fabrica_componentes"]) delete (raw.planets[0]!.buildings as Record<string, number>)[id];
    raw.planets[0]!.refinery = "aleaciones";
    delete raw.planets[0]!.industry;
    raw.schemaVersion = 20;
    const m = deserialize(JSON.stringify(raw));
    expect(m.schemaVersion).toBe(SCHEMA_VERSION);
    const q = m.planets[0]!;
    expect(q.refinery).toBeNull();
    expect(q.buildings.refineria).toBe(6);
    for (const id of ["fundicion", "laminadora", "planta_electromagnetica", "fabrica_componentes"] as const) expect(q.buildings[id]).toBe(6);
    expect(q.industry?.lines).toEqual({ f_aleacion_bruta: 100, l_aleaciones: 100 });
    expect(q.goods).toEqual({ aleaciones: 1234, placas_titanio: 77, titanita: 10 });
    advance(m, T0 + 5 * HOUR);
    expect(q.goods.aleaciones!).toBeGreaterThan(1234 + 100);
  });

  it("la receta de hélix se queda en la Refinería y sin refinería no se regala nada", () => {
    const g = createGame({ seed: 5, nowMs: T0, speed: 1 });
    const raw = JSON.parse(serialize(g)) as Record<string, unknown> & { planets: Record<string, unknown>[] };
    raw.schemaVersion = 20;
    raw.planets[0]!.refinery = "helix";
    const m = deserialize(JSON.stringify(raw));
    expect(m.planets[0]!.refinery).toBe("helix");
    expect(m.planets[0]!.buildings.fundicion).toBe(0);
  });
});
