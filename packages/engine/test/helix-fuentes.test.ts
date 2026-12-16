import { describe, expect, it } from "vitest";
import {
  GOODS_STORE, HELIX, MINING, advance, createGame, deserialize, findBody, goodsCapacity, helixRatio, miningMix, productionRates, serialize,
  setHelixFromStock, setLinePct, setRecipe, storageCapacity, systemAt, type GameState,
} from "../src/index";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);

function game(): GameState {
  const g = createGame({ seed: 9, nowMs: T0, speed: 1 });
  g.nests = [];
  const p = g.planets[0]!;
  p.buildings.extractor_helio3 = 4;
  p.buildings.central_termica = 18;
  p.buildings.planta_helix = 10;
  p.buildings.deposito_helix = 6;
  p.resources = { ferrita: 1e5, silicio: 1e5, helio3: 5000 };
  return g;
}

describe("más formas de conseguir hélix", () => {
  it("la planta puede tirar del helio-3 guardado hasta vaciar el tanque", () => {
    const g = game();
    const p = g.planets[0]!;
    const ctx = { speed: g.speed, research: g.research };
    const fresh = productionRates(p, ctx);
    setHelixFromStock(g, p.id, true, T0);
    const stock = productionRates(p, ctx);
    expect(stock.helix).toBeGreaterThan(fresh.helix);
    expect(stock.perHour.helio3).toBeLessThan(0);
    advance(g, T0 + 200 * HOUR);
    expect(p.resources.helio3).toBeGreaterThanOrEqual(0);
    expect(p.resources.helio3).toBeLessThan(1);
    // Con el tanque vacío vuelve a refinar solo lo que sale del extractor.
    expect(productionRates(p, ctx).helix).toBeCloseTo(fresh.helix, 3);
  });

  it("Catálisis de hélix baja el helio-3 por unidad y acelera la planta", () => {
    const g = game();
    expect(helixRatio(g.research)).toBe(HELIX.ratio);
    g.research.catalisis_helix = 3;
    expect(helixRatio(g.research)).toBeCloseTo(HELIX.ratio - 0.15, 6);
    g.research.catalisis_helix = 20;
    expect(helixRatio(g.research)).toBe(HELIX.minRatio);
  });

  it("la refinería tiene receta de hélix que gasta el tanque", () => {
    const g = game();
    g.research.refinado = 1;
    const p = g.planets[0]!;
    p.buildings.refineria = 6;
    p.buildings.planta_helix = 0;
    p.resources.helio3 = 50_000;
    expect(setRecipe(g, p.id, "helix", T0).ok).toBe(true);
    advance(g, T0 + 5 * HOUR);
    expect(p.goods.helix ?? 0).toBeGreaterThan(0);
  });

  it("en un gigante gaseoso las mineras recogen sobre todo helio-3", () => {
    const g = game();
    for (let s = 1; s < 60; s++) {
      const c = { galaxy: 1, system: s, position: 1 };
      const sys = systemAt(g, c);
      const gas = sys.bodies.find((b) => b.kind === "planeta" && b.type === "gaseoso");
      if (!gas) continue;
      expect(findBody(sys, gas.id)).toBeTruthy();
      const mix = miningMix(g, { ...c, position: gas.position }, gas.id);
      expect(mix.helio3).toBeGreaterThan(0.85);
      expect(MINING.mixGas.helio3).toBe(0.9);
      return;
    }
    throw new Error("sin gigantes gaseosos");
  });
});

describe("almacén de refinados", () => {
  it("los refinados tienen tope de categoría; la Laminadora se para al llenarlo", () => {
    const g = game();
    g.research.refinado = 1;
    const p = g.planets[0]!;
    expect(goodsCapacity(p, "aleaciones")).toBe(GOODS_STORE.refinados.base);
    p.buildings.almacen_refinados = 6;
    expect(goodsCapacity(p, "aleaciones")).toBe(Math.floor(storageCapacity(6) * GOODS_STORE.refinados.share));
    expect(goodsCapacity(p, "bateria")).toBe(Infinity);
    p.buildings.almacen_refinados = 0;
    p.buildings.fundicion = 12;
    p.buildings.laminadora = 12;
    p.resources = { ferrita: 1e6, silicio: 1e6, helio3: 1e6 };
    expect(setLinePct(g, p.id, "f_aleacion_bruta", 100, T0).ok).toBe(true);
    expect(setLinePct(g, p.id, "l_aleaciones", 100, T0).ok).toBe(true);
    advance(g, T0 + 100 * HOUR);
    expect(p.goods.aleaciones).toBeLessThanOrEqual(GOODS_STORE.refinados.base + 1e-6);
    expect(p.goods.aleaciones).toBeGreaterThan(GOODS_STORE.refinados.base - 1);
  });

  it("una partida guardada sin el edificio nuevo lo recibe a nivel 0", () => {
    const g = game();
    const raw = JSON.parse(serialize(g));
    delete raw.planets[0].buildings.almacen_menas;
    const back = deserialize(JSON.stringify(raw));
    expect(back.planets[0]!.buildings.almacen_menas).toBe(0);
    delete raw.research.catalisis_helix;
    expect(deserialize(JSON.stringify(raw)).research.catalisis_helix).toBe(0);
  });
});
