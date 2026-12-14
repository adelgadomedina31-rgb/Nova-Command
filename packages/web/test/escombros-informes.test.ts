import { describe, expect, it } from "vitest";
import { createGame, homePlanet, regionOf, regionSystems, type BattleReport } from "@nova/engine";
import { catCounts, debrisLeft, groupReports, recyclePlan, reportCat, reportDebrisSite } from "../src/reports-groups";
import { regionObjects } from "../src/galaxy/objects";

const T0 = Date.UTC(2026, 0, 10, 12);
const rep = (id: number, at: number, kind: BattleReport["kind"], extra: Partial<BattleReport> = {}): BattleReport =>
  ({ id, at, kind, title: `r${id}`, outcome: "informe", read: false, ...extra }) as BattleReport;
const battle = (fe: number, si: number) => ({ debris: { ferrita: fe, silicio: si } }) as never;

describe("informes ordenados", () => {
  it("cada tipo va a su grupo y se cuentan los no leídos", () => {
    const list = [rep(1, T0, "defensa"), rep(2, T0, "espionaje", { read: true }), rep(3, T0, "mineria"), rep(4, T0, "exploracion"), rep(5, T0, "suceso")];
    expect(list.map(reportCat)).toEqual(["combates", "espionaje", "recursos", "expansion", "sucesos"]);
    const c = catCounts(list);
    expect(c.todos).toEqual({ total: 5, unread: 4 });
    expect(c.espionaje).toEqual({ total: 1, unread: 0 });
  });

  it("agrupa por día, del más nuevo al más viejo, y filtra por tipo", () => {
    const list = [rep(1, T0 - 86_400_000, "ataque"), rep(2, T0, "defensa"), rep(3, T0 - 1000, "mineria")];
    const g = groupReports(list, "todos", T0);
    expect(g.map((x) => x.day)).toEqual(["Hoy", "Ayer"]);
    expect(g[0]!.items.map((r) => r.id)).toEqual([2, 3]);
    expect(groupReports(list, "combates", T0).flatMap((x) => x.items.map((r) => r.id))).toEqual([2, 1]);
  });
});

describe("escombros", () => {
  it("una defensa deja los escombros en tu planeta: se ven en el mapa y se reciclan desde el informe", () => {
    const g = createGame({ seed: 4, nowMs: T0 });
    const home = homePlanet(g);
    home.debris = { ferrita: 63_900, silicio: 23_850 };
    const r = rep(9, T0, "defensa", { planetId: home.id, battle: battle(63_900, 23_850) });
    const site = reportDebrisSite(r)!;
    expect(site).toEqual({ site: "planeta", id: home.id });
    expect(debrisLeft(g, site)).toEqual({ ferrita: 63_900, silicio: 23_850 });
    expect(recyclePlan(site)).toEqual({ kind: "reciclaje", target: { type: "orbita", planetId: home.id } });
    const systems = regionSystems(g.seed, home.coords.galaxy, regionOf(home.coords.system), home.coords);
    const o = regionObjects(g, systems).find((x) => x.kind === "escombros");
    expect(o?.system).toBe(home.coords.system);
    expect(o?.ref).toEqual({ type: "escombros", site: "planeta", id: home.id });
  });

  it("un informe viejo sin planeta lo saca de su munición; sin escombros no hay botón", () => {
    const g = createGame({ seed: 4, nowMs: T0 });
    const home = homePlanet(g);
    expect(reportDebrisSite(rep(1, T0, "defensa", { ammoUsed: { shots: 0, basic: 0, special: 0, planetId: home.id }, battle: battle(10, 0) }))).toEqual({ site: "planeta", id: home.id });
    expect(reportDebrisSite(rep(2, T0, "defensa", { planetId: home.id, battle: battle(0, 0) }))).toBeNull();
    expect(debrisLeft(g, { site: "planeta", id: home.id })).toBeNull();
  });
});
