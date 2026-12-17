import { describe, expect, it } from "vitest";
import { battleCat, battleSummary, sideTally, unitValue } from "../src/report-summary";
import { weightTier } from "../src/report-battle";
import { BIG_BATTLES, HUGE, bigReport } from "./batallas-grandes";

const rep = (id: string) => bigReport(BIG_BATTLES.find((b) => b.id === id)!, 1, Date.UTC(2026, 11, 17));

describe("informe de batalla: clases y peso", () => {
  it("cada nave va a su clase y las defensas aparte", () => {
    expect(["caza_ligero", "interceptor", "caza_bombardero"].map(battleCat)).toEqual(["cazas", "cazas", "cazas"]);
    expect(battleCat("fragata_escolta")).toBe("fragatas");
    expect(battleCat("crucero_batalla")).toBe("cruceros");
    expect(battleCat("dreadnought")).toBe("acorazados");
    expect(battleCat("titan")).toBe("titanes");
    expect(battleCat("portanaves")).toBe("portanaves");
    expect(battleCat("nodriza_reparacion")).toBe("logistica");
    expect(battleCat("carguero_pesado")).toBe("transporte");
    expect(battleCat("tridente")).toBe("orbitales");
    expect(battleCat("lanza")).toBe("superficie");
  });

  it("un destructor pesa más que un caza y un titán lo máximo", () => {
    expect(unitValue("destructor")).toBeGreaterThan(5 * unitValue("caza_ligero"));
    const t = ["caza_ligero", "fragata", "destructor", "crucero", "acorazado", "titan"].map((id) => weightTier(unitValue(id)));
    expect(t[0]).toBe(1);
    expect(t[5]).toBe(5);
    for (let i = 1; i < t.length; i++) expect(t[i]!).toBeGreaterThanOrEqual(t[i - 1]!);
  });
});

describe("informe de batalla: batallas grandes", () => {
  it("grupo de 3 flotas: cuenta por clase y por flota sin perder naves", () => {
    const r = rep("tres_contra_uno");
    const s = battleSummary(r)!;
    expect(s.me.fleets.map((f) => f.name)).toEqual(r.fleetNames);
    const byCat = s.me.ships.reduce((a, c) => a + c.total, 0);
    const byFleet = s.me.fleets.reduce((a, f) => a + f.total, 0);
    expect(byCat).toBe(byFleet);
    expect(s.me.alive + s.me.out + s.me.lost).toBe(s.me.total);
    expect(s.me.ships.map((c) => c.cat)).toEqual(["cazas", "fragatas", "destructores", "cruceros", "acorazados", "portanaves", "logistica"]);
  });

  it("el veredicto y las razones van con el resultado", () => {
    for (const b of BIG_BATTLES) {
      const s = battleSummary(bigReport(b, 1, 0))!;
      expect(s.reasons.length).toBeGreaterThan(0);
      if (s.outcome === "victoria") expect(s.reasons.every((x) => x.tone === "good")).toBe(true);
      if (s.outcome === "derrota") expect(s.reasons.every((x) => x.tone === "bad")).toBe(true);
      expect(s.moments.at(-1)!.label).toBe("FINAL");
      expect(s.moments.length).toBeLessThanOrEqual(5);
      expect(s.sentence).not.toMatch(/undefined|NaN/);
    }
  });

  it("asedio perdido: defensas en su cuadro y te dice qué faltó", () => {
    const s = battleSummary(rep("asedio"))!;
    expect(s.outcome).toBe("derrota");
    expect(s.them.defenses.map((c) => c.cat)).toEqual(["orbitales", "superficie"]);
    expect(s.them.ships.some((c) => c.cat === "orbitales" || c.cat === "superficie")).toBe(false);
    expect(s.them.fleets).toEqual([]); // la guardia es una sola flota; las capas de defensas no cuentan como flotas
    expect(s.reasons.map((x) => x.title)).toContain("Te dispararon desde lejos");
    expect(s.advice?.title).toBe("Qué te faltó");
  });

  it("victoria a muerte con muchas bajas: 'muy cara'", () => {
    const s = battleSummary(rep("duelo"))!;
    expect(s.outcome).toBe("victoria");
    expect(s.tag).toBe("MUY CARA");
    expect(s.moments.some((m) => /a muerte/i.test(m.text))).toBe(true);
  });

  it("miles de naves por bando: el recuerdo cabe en pocas filas", () => {
    const r = bigReport(HUGE, 9, 0);
    const s = battleSummary(r)!;
    expect(s.me.total).toBeGreaterThan(1900);
    expect(s.them.total).toBeGreaterThan(1500);
    expect(s.me.ships.length).toBeLessThanOrEqual(9);
    expect(sideTally(r.battle!.atacante, r.fleetNames).fleets).toHaveLength(4);
  });
});
