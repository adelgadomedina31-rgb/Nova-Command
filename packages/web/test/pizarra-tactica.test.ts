import { describe, expect, it } from "vitest";
import { ewarReach } from "@nova/engine";
import { buildBoard, ewarCoverage, zoneOf, type BoardFleetInput } from "../src/tactical";

const fleet = (id: string, ships: Record<string, number>, extra: Partial<BoardFleetInput> = {}): BoardFleetInput =>
  ({ id, name: `Flota ${id}`, ships, fireOrder: "equilibrado", stance: "asaltar", editable: true, ...extra });

const enemy = { title: "Base enemiga", ships: { acorazado: 4, destructor: 6, caza_ligero: 30, cisterna: 2 }, defenses: {} };

describe("pizarra táctica (Fase 8C)", () => {
  it("reparte el objetivo en grupos con su parte del valor", () => {
    const b = buildBoard([fleet("d0", { destructor: 10 })], enemy);
    const keys = b.enemy.zones.map((z) => z.key);
    expect(keys).toContain("capitales");
    expect(keys).toContain("escoltas");
    expect(keys).toContain("cazas");
    expect(b.enemy.known).toBe(true);
    const share = b.enemy.zones.reduce((a, z) => a + z.share, 0);
    expect(share).toBeCloseTo(1, 5);
    expect(zoneOf("acorazado")).toBe("capitales");
    expect(zoneOf("fragata_faro")).toBe("escoltas");
  });

  it("cada orden de fuego apunta a su grupo y la guerra electrónica va al mismo", () => {
    const b = buildBoard([
      fleet("d0", { destructor: 10, destructor_bruma: 3 }, { fireOrder: "concentrado" }),
      fleet("d1", { fragata_escolta: 8, fragata_faro: 4 }, { fireOrder: "cazar_escoltas" }),
      fleet("d2", { destructor: 4 }, { fireOrder: "atacar_logistica" }),
      fleet("d3", { destructor: 4 }),
    ], enemy);
    const target = Object.fromEntries(b.fleets.map((f) => [f.id, f.target]));
    expect(target).toEqual({ d0: "capitales", d1: "escoltas", d2: "logistica", d3: "todo" });
    const ecm = b.links.find((l) => l.from === "d0" && l.kind === "ecm")!;
    const paint = b.links.find((l) => l.from === "d1" && l.kind === "paint")!;
    expect(ecm.to).toBe("capitales");
    expect(paint.to).toBe("escoltas");
    expect(ecm.share).toBeGreaterThan(0);
    expect(ecm.share).toBeLessThan(1);
  });

  it("la cobertura sigue la regla del motor: concentrar cubre más que repartir", () => {
    const b = buildBoard([fleet("d0", { destructor_bruma: 4 }, { fireOrder: "concentrado" }), fleet("d1", { destructor_bruma: 4 })], enemy);
    const focused = b.links.find((l) => l.from === "d0" && l.kind === "ecm")!.share!;
    const spread = b.links.find((l) => l.from === "d1" && l.kind === "ecm")!.share!;
    expect(focused).toBeGreaterThan(spread);
    // Sin naves grandes la interferencia no tiene a quién cubrir.
    expect(ewarCoverage("ecm", 10, "equilibrado", [])).toBe(0);
    expect(ewarReach(10, 10).coverage).toBeCloseTo(1 - Math.exp(-1), 5);
  });

  it("escoltas: enlace de protección con la parte desviada (máximo 40 %)", () => {
    const b = buildBoard([
      fleet("d0", { acorazado: 2, cisterna: 3 }),
      fleet("d1", { destructor: 40 }, { stance: "proteger", protects: "d0" }),
    ], enemy);
    const guard = b.links.find((l) => l.kind === "proteger")!;
    expect(guard).toMatchObject({ from: "d1", to: "d0" });
    expect(guard.share).toBeLessThanOrEqual(0.4);
    expect(guard.share).toBeGreaterThan(0);
    // La logística de d0 está protegida y sus destructores la cubren de los cazas: no hay avisos para d0.
    expect(b.notes.some((n) => n.fleet === "d0")).toBe(false);
  });

  it("avisa de logística sin escolta, falta de antiaérea y del flanqueo imposible", () => {
    const b = buildBoard([
      fleet("d0", { acorazado: 3, cisterna: 2 }),
      fleet("d1", { titan: 1 }, { stance: "flanquear" }),
    ], enemy);
    const texts = b.notes.map((n) => n.text).join("\n");
    expect(texts).toContain("Nadie protege la logística");
    expect(texts).toContain("sin escoltas antiaéreas");
    expect(texts).toContain("no podrá flanquear");
    expect(b.notes[0]!.level).toBe("peligro");
    expect(b.links.find((l) => l.from === "d1")!.kind).toBe("flanqueo");
  });

  it("flota rápida: el flanqueo sale como bueno", () => {
    const b = buildBoard([fleet("d0", { caza_ligero: 40 }, { stance: "flanquear" }), fleet("d1", { acorazado: 2 })], { title: "x", ships: { acorazado: 4 } });
    expect(b.notes.some((n) => n.level === "bien" && n.fleet === "d0")).toBe(true);
  });

  it("guerra electrónica enemiga y órdenes sin blanco", () => {
    const b = buildBoard([fleet("d0", { destructor: 5 }, { fireOrder: "atacar_logistica" })], { title: "x", ships: { destructor: 4, destructor_bruma: 2, fragata_cerrojo: 2 } });
    const texts = b.notes.map((n) => n.text).join("\n");
    expect(texts).toContain("Destructor Eclipse ×2");
    expect(texts).toContain("puede sujetarte");
    expect(texts).toContain("no lleva logística");
    expect(b.fleets[0]!.target).toBe("todo");
  });

  it("sin escaneo: un solo grupo desconocido y cobertura sin estimar", () => {
    const b = buildBoard([fleet("d0", { fragata_faro: 3 }, { fireOrder: "concentrado" })], { title: "x" });
    expect(b.enemy.known).toBe(false);
    expect(b.enemy.zones.map((z) => z.key)).toEqual(["todo"]);
    expect(b.links.find((l) => l.kind === "paint")!.share).toBeUndefined();
    expect(b.notes[0]!.text).toContain("Sin escaneo");
  });

  it("deja fuera las flotas vacías y da un color a cada una", () => {
    const b = buildBoard([fleet("d0", { destructor: 0 }), fleet("d1", { destructor: 2 }), fleet("r7", { fragata_escolta: 3 }, { origin: "Kepler" })], enemy);
    expect(b.fleets.map((f) => f.id)).toEqual(["d1", "r7"]);
    expect(new Set(b.fleets.map((f) => f.color)).size).toBe(2);
    expect(b.fleets[1]!.cats[0]!.cat).toBe("fragatas");
  });
});
