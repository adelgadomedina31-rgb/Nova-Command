import { describe, expect, it } from "vitest";
import {
  AMMO_RECIPES, AMMO_TYPES, FAMILIES, SHIP_CLASSES, ammoFamilies, evasionOf, fleetAmmoCapacity, resolveBattle, shotHitChance, usesAmmoType,
  type BattleInput, type FleetInput,
} from "../src/index";

const fleet = (name: string, groups: Record<string, number>, ammo?: string): FleetInput => ({
  name, commander: { level: 0, stars: 0 }, doctrine: "asalto",
  groups: Object.entries(groups).map(([classId, count]) => ({ classId, count, pilots: { level: 1, stars: 0 }, ammo })),
});
const battle = (a: Record<string, number>, d: Record<string, number>, seed = 1, ammo?: string): BattleInput => ({
  attacker: { name: "A", fleets: [fleet("A", a, ammo)] }, defender: { name: "D", fleets: [fleet("D", d)] }, terrainId: "abierto", seed,
});
const weapon = (cls: string, i = 0) => SHIP_CLASSES[cls]!.weapons[i]!;

describe("fallos y esquiva", () => {
  it("los cazas esquivan; las defensas fijas no", () => {
    expect(evasionOf(SHIP_CLASSES.caza_ligero!)).toBeGreaterThan(evasionOf(SHIP_CLASSES.acorazado!));
    expect(evasionOf(SHIP_CLASSES.centinela!)).toBe(0);
  });

  it("un torpedo casi nunca acierta a un caza; una antiaérea, mucho más", () => {
    const caza = SHIP_CLASSES.caza_ligero!;
    const torpedo = shotHitChance(weapon("caza_bombardero", 1), caza, 0.65);
    const flak = shotHitChance(weapon("fragata_escolta"), caza, 0.65);
    expect(torpedo).toBeLessThan(0.3);
    expect(flak).toBeGreaterThan(torpedo * 1.8);
    // Contra un acorazado el torpedo acierta casi siempre.
    expect(shotHitChance(weapon("caza_bombardero", 1), SHIP_CLASSES.acorazado!, 0.65)).toBeGreaterThan(0.55);
  });
});

describe("ráfagas y detalle del fuego", () => {
  it("cada disparo es una ráfaga de muchos proyectiles; se cuentan impactos y fallos", () => {
    const r = resolveBattle(battle({ fragata: 10 }, { caza_ligero: 40 }));
    const f = r.atacante.fire!.proyectil!;
    expect(f.shots).toBeGreaterThanOrEqual(r.atacante.kineticShots! * FAMILIES.proyectil.burst);
    expect(f.hits).toBeGreaterThan(0);
    expect(f.hits).toBeLessThan(f.shots * 0.7); // los cazas esquivan buena parte
    expect(f.shield + f.hull).toBeGreaterThan(0);
    const row = r.rounds[1]!.fire!;
    expect(row.atacante.shots).toBeGreaterThan(0);
    expect(row.defensor.hits).toBeLessThanOrEqual(row.defensor.shots);
  });

  it("los láseres, los misiles y el plasma también gastan munición", () => {
    expect(fleetAmmoCapacity({ crucero: 1 })).toBeGreaterThan(0);
    const r = resolveBattle(battle({ crucero: 4 }, { fragata: 6 }));
    expect(r.atacante.kineticShots).toBeGreaterThan(0);
    expect(r.atacante.fire!.laser!.shots).toBeGreaterThan(0);
    expect(r.atacante.fire!.misil!.shots).toBeGreaterThan(0);
  });
});

describe("munición para cada arma", () => {
  it("hay munición especial para láser, plasma, iónico, riel, misiles y torpedos", () => {
    const fams = new Set(AMMO_RECIPES.flatMap((x) => ammoFamilies(AMMO_TYPES[x.type]!)));
    for (const f of ["proyectil", "riel", "laser", "plasma", "ionico", "misil", "torpedo"] as const) expect(fams.has(f)).toBe(true);
  });

  it("cada tipo solo sirve a las armas de su familia", () => {
    expect(usesAmmoType("destructor", "infrarrojo")).toBe(true);
    expect(usesAmmoType("fragata", "infrarrojo")).toBe(false);
    expect(usesAmmoType("fragata", "perforante")).toBe(true);
    expect(usesAmmoType("caza_bombardero", "termobarico")).toBe(true);
    expect(usesAmmoType("destructor_daga", "torpedo_guiado")).toBe(true);
  });

  it("la célula infrarroja hace que los láseres acierten más (y no cambia los cañones rotativos)", () => {
    let base = 0;
    let ir = 0;
    let flakBase = 0;
    let flakIr = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const a = resolveBattle(battle({ destructor: 6 }, { fragata: 30 }, seed));
      const b = resolveBattle(battle({ destructor: 6 }, { fragata: 30 }, seed, "infrarrojo"));
      base += a.atacante.fire!.laser!.hits / a.atacante.fire!.laser!.shots;
      ir += b.atacante.fire!.laser!.hits / b.atacante.fire!.laser!.shots;
      flakBase += a.atacante.fire!.rotativo!.hits / a.atacante.fire!.rotativo!.shots;
      flakIr += b.atacante.fire!.rotativo!.hits / b.atacante.fire!.rotativo!.shots;
    }
    expect(ir).toBeGreaterThan(base * 1.08);
    expect(Math.abs(flakIr - flakBase) / flakBase).toBeLessThan(0.05);
  });
});
