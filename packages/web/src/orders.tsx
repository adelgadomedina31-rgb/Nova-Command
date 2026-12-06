/**
 * Órdenes del planeta: una sola lista con todo lo que está en cola (obras,
 * investigación que paga este planeta, astilleros, defensa, munición, dique y
 * academia), en orden de prioridad de pago. Lo de arriba se paga primero.
 */
import {
  BUILDINGS, FACILITY_NAMES, TECHS, academyLabel, advance, buildTimeMs, cancelAcademy, cancelBuild, cancelProduction, cancelResearch,
  energyBalance, fundedUnits, maxAffordable, moveOrder, orderNeed, planetOrders, researchTimeMs, shortageOf, unitTimeMs,
  type GameState, type Order, type Planet,
} from "@nova/engine";
import { QueuePanel, type QueueEntry, type QueueStatus } from "./common";
import { num } from "./format";
import { BUILDING_RES, RES_ICON, buildingArt, unitArt, unitIcon } from "./res";
import { unitName } from "./army";
import type { Act } from "./common";

function buildingThumb(id: string, kind: string): string | undefined {
  const r = BUILDING_RES[id];
  return buildingArt(id, kind) ?? (r ? RES_ICON[r] : undefined);
}

function entryOf(game: GameState, planet: Planet, o: Order, i: number, n: number): QueueEntry {
  const need = orderNeed(o);
  const short = o.running ? null : shortageOf(game, planet, need.cost);
  const creditsShort = !o.running && game.credits < need.credits ? Math.ceil(need.credits - game.credits) : undefined;
  const startable = o.head && !o.running;
  const paused = o.item.progress;
  const status: QueueStatus = o.running
    ? "run"
    : startable && (short || creditsShort)
      ? "wait"
      : paused
        ? "pause"
        : startable
          ? "turn"
          : "next";
  const base = { canUp: i > 0, canDown: i < n - 1, shortage: short, creditsShort, status, paused };
  const ratio = energyBalance(planet, game.research).ratio;
  if (o.q === "obra") {
    const q = o.item;
    return {
      ...base, key: `o-${q.prio}`, title: BUILDINGS[q.building].name, detail: `Nv ${q.targetLevel}`, where: "Construcción",
      thumb: buildingThumb(q.building, planet.kind), start: q.startedAt, end: q.finishAt,
      duration: buildTimeMs(q.building, q.targetLevel, planet.buildings.fabrica_robots, game.speed, game.research.automatizacion),
      refundText: "¿Cancelar la obra? Se devuelve todo lo pagado.",
    };
  }
  if (o.q === "investigacion") {
    const q = o.item;
    return {
      ...base, key: `i-${q.prio}`, title: TECHS[q.tech].name, detail: `Nv ${q.targetLevel}`, where: "Investigación",
      glyph: <span className="qatom" aria-hidden>⚛</span>, start: q.startedAt, end: q.finishAt,
      duration: researchTimeMs(q.tech, q.targetLevel, planet.buildings.laboratorio, game.speed, ratio),
      refundText: "¿Cancelar la investigación? Se devuelve todo lo pagado.",
    };
  }
  if (o.q === "academia") {
    const q = o.item;
    return {
      ...base, key: `a-${q.prio}`, title: academyLabel(game, q), where: "Academia",
      glyph: <span aria-hidden>{q.kind === "oficial" ? "★" : "⛭"}</span>, start: q.startedAt, end: q.finishAt,
      refundText: "¿Cancelar el curso? Se devuelve todo lo cobrado.",
    };
  }
  const q = o.item;
  const running = q.nextAt !== null && q.unitMs !== null;
  const unpaid = q.count - fundedUnits(q);
  const afford = q.kind === "unidad" ? maxAffordable(planet, q.unitId) : 0;
  return {
    ...base, key: `f-${q.prio}`, title: `${q.kind === "reparacion" ? "Reparar " : ""}${unitName(q.unitId)}`,
    detail: `${num(q.done)}/${num(q.count)}`, where: FACILITY_NAMES[o.facility],
    thumb: unitIcon(q.unitId) ?? unitArt(q.unitId), glyph: <span aria-hidden>{q.kind === "reparacion" ? "🔧" : "▲"}</span>,
    start: running ? q.nextAt! - q.unitMs! : null, end: running ? q.nextAt : null,
    duration: q.kind === "unidad" ? unitTimeMs(q.unitId, Math.max(1, planet.buildings[o.facility] ?? 1), game.speed, ratio) * (q.count - q.done) : undefined,
    note: q.kind === "unidad" && unpaid > 1 && afford < unpaid ? `Hay recursos para ${num(afford)} de ${num(unpaid)}; el resto, al llegar` : undefined,
    refundText: "¿Cancelar la orden? Se devuelve lo pagado de lo que falta.",
  };
}

function cancelOrder(g: GameState, planetId: string, o: Order, now: number): boolean {
  const p = g.planets.find((x) => x.id === planetId)!;
  if (o.q === "obra") return cancelBuild(g, planetId, p.queue.indexOf(o.item), now);
  if (o.q === "investigacion") return cancelResearch(g, g.researchQueue.indexOf(o.item), now);
  if (o.q === "academia") return cancelAcademy(g, planetId, p.academy.indexOf(o.item), now, advance);
  return cancelProduction(g, planetId, o.facility, p.production[o.facility].indexOf(o.item), now);
}

export function OrdersPanel({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const orders = planetOrders(game, planet);
  const items = orders.map((o, i) => entryOf(game, planet, o, i, orders.length));
  const others = game.researchQueue.filter((r) => r.planetId !== planet.id).length;
  return (
    <QueuePanel
      title={<>Órdenes · {planet.name}</>}
      items={items}
      now={game.now}
      empty="Nada en cola. Construye, investiga o fabrica y aparecerá aquí."
      dragPastRunning
      onMove={(from, to) =>
        act((g, now) => {
          // Arrastrar varias posiciones = varios pasos seguidos (cada paso aplica sus reglas de pausa).
          const dir = to < from ? -1 : 1;
          let moved = false;
          for (let i = from; i !== to; i += dir) {
            if (!moveOrder(g, planet.id, i, dir, now, advance).ok) break;
            moved = true;
          }
          return moved;
        })
      }
      onRemove={(i) => {
        const key = items[i]?.key;
        act((g, now) => {
          const p = g.planets.find((x) => x.id === planet.id)!;
          const list = planetOrders(g, p);
          const o = list.find((x, j) => entryOf(g, p, x, j, list.length).key === key);
          return o ? cancelOrder(g, planet.id, o, now) : false;
        });
      }}
      hint={
        items.length > 1
          ? `Se paga de arriba abajo: si lo de arriba espera recursos, lo de abajo espera también. Cada instalación hace una cosa a la vez.${others ? ` Hay ${others} investigación(es) más que paga otro planeta.` : ""}`
          : undefined
      }
    />
  );
}
