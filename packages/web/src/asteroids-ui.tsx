/**
 * Cúmulos de asteroides en la interfaz: la lista de un sistema (prospectar o
 * minar), el editor del orden de minado y la ventana para cambiarlo mientras
 * la flota extrae.
 */
import { useEffect, useState } from "react";
import {
  CLUSTER_SIZE_NAMES, ORE_INFO, ORES, defaultOrder, isRawGood, liveClusterAt, oreRate, regionOf, regionVein, setMiningPriority, systemClusters,
  type AsteroidView, type ClusterView, type GameState, type Mission, type OreId, type StarSystem,
} from "@nova/engine";
import type { Act } from "./common";
import { duration, num } from "./format";
import { ItemIcon } from "./res";
import type { Plan } from "./military";

export function OreIcon({ ore, size = 16 }: { ore: OreId; size?: number }) {
  return <ItemIcon item={ore} size={size} />;
}

/** Barra con la mena que queda por tipo. */
export function OreBar({ v }: { v: Pick<ClusterView, "asteroids"> }) {
  const by = new Map<OreId, number>();
  for (const a of v.asteroids) if (a.left > 0) by.set(a.ore, (by.get(a.ore) ?? 0) + a.left);
  const total = [...by.values()].reduce((a, n) => a + n, 0) || 1;
  const list = ORES.filter((o) => by.has(o));
  return (
    <div className="ore-mix">
      <div className="ore-bar">
        {list.map((o) => <i key={o} style={{ width: `${(100 * by.get(o)!) / total}%`, background: ORE_INFO[o].color }} title={ORE_INFO[o].name} />)}
      </div>
      <div className="ore-legend small">
        {list.map((o) => (
          <span key={o}><OreIcon ore={o} size={14} /> {ORE_INFO[o].name} <b className="mono">{num(by.get(o)!)}</b></span>
        ))}
      </div>
    </div>
  );
}

/** Cúmulos de un sistema. Desde el planeta se ven solo su tamaño y dónde están; lo que llevan, al prospectarlos. */
export function ClusterList({ game, sys, explored, onPlan }: { game: GameState; sys: StarSystem; explored: boolean; onPlan: (p: Plan) => void }) {
  const list = systemClusters(game, sys).map((c) => liveClusterAt(game, sys, c.slot));
  const vein = regionVein(game.seed, sys.galaxy, regionOf(sys.system));
  const here = (m: Mission, slot: number) => m.target.type === "cumulo" && m.target.slot === slot && m.target.coords.galaxy === sys.galaxy && m.target.coords.system === sys.system;
  return (
    <div className="clusters">
      <div className="lbl">
        Cúmulos de asteroides ({list.length}) · región rica en <OreIcon ore={vein} size={14} /> {ORE_INFO[vein].name.toLowerCase()}
      </div>
      {list.map((c) => {
        const miners = game.missions.filter((m) => m.kind === "mineria" && here(m, c.slot));
        const probe = game.missions.some((m) => m.kind === "exploracion" && m.phase === "ida" && here(m, c.slot));
        const alive = c.asteroids.filter((a) => a.left > 0).length;
        return (
          <div key={c.key} className={`cluster-card ${c.empty ? "empty" : ""}`}>
            <div className="cluster-head">
              <span className="cluster-ico" aria-hidden>☄</span>
              <div>
                <b>{c.name}</b> <span className="small muted">posición {c.position} · {CLUSTER_SIZE_NAMES[c.size].toLowerCase()}</span>
                <div className="small">
                  {c.empty
                    ? `Vacío: llegará otro cúmulo en ${duration(Math.max(0, (c.respawnAt ?? game.now) - game.now))}.`
                    : c.scanned
                      ? `${alive} asteroides · ${num(c.left)} de mena`
                      : "Sin escanear: no se sabe qué mena lleva cada asteroide."}
                </div>
              </div>
              {!c.empty && (
                <div className="row nomt">
                  {explored && <button className="btn small" disabled={probe} onClick={() => onPlan({ kind: "exploracion", target: { type: "cumulo", coords: { ...c.coords }, slot: c.slot } })}>{probe ? "Sonda en camino" : c.scanned ? "Reescanear" : "Prospectar"}</button>}
                  {explored && <button className="btn small pri" onClick={() => onPlan({ kind: "mineria", target: { type: "cumulo", coords: { ...c.coords }, slot: c.slot } })}>Minar</button>}
                </div>
              )}
            </div>
            {c.scanned && !c.empty && <OreBar v={c} />}
            {miners.length > 0 && <div className="small effect">{miners.length === 1 ? "Una flota minera" : `${miners.length} flotas mineras`} {miners.some((m) => m.phase === "orbita") ? "trabajando aquí" : "de camino"}.</div>}
          </div>
        );
      })}
      {!explored && <div className="small muted">Explora el sistema con una sonda para prospectar y minar sus cúmulos.</div>}
    </div>
  );
}

/**
 * Orden de minado: la flota agota el primero y pasa al siguiente. Los que se
 * quitan de la lista no se tocan.
 */
export function PriorityEditor({ asteroids, order, setOrder, perHour, deep }: {
  asteroids: AsteroidView[]; order: number[]; setOrder: (o: number[]) => void; perHour?: number; deep?: number;
}) {
  const byIdx = new Map(asteroids.map((a) => [a.index, a]));
  const inList = order.filter((i) => (byIdx.get(i)?.left ?? 0) > 0);
  const out = asteroids.filter((a) => a.left > 0 && !inList.includes(a.index));
  const move = (pos: number, d: -1 | 1) => {
    const o = [...inList];
    const j = pos + d;
    if (j < 0 || j >= o.length) return;
    [o[pos], o[j]] = [o[j]!, o[pos]!];
    setOrder(o);
  };
  const firstOf = (ore: OreId) => {
    const a = inList.filter((i) => byIdx.get(i)!.ore === ore);
    setOrder([...a, ...inList.filter((i) => !a.includes(i))]);
  };
  const ores = ORES.filter((o) => asteroids.some((a) => a.ore === o && a.left > 0));
  return (
    <div className="prio-editor">
      <div className="row nomt prio-quick">
        <button className="btn small" onClick={() => setOrder(defaultOrder({ asteroids }))}>Lo más valioso primero</button>
        {ores.map((o) => (
          <button key={o} className="btn small ghost" onClick={() => firstOf(o)}><OreIcon ore={o} size={14} /> {ORE_INFO[o].name} primero</button>
        ))}
      </div>
      <ol className="prio-list">
        {inList.map((i, pos) => {
          const a = byIdx.get(i)!;
          const rate = perHour ? oreRate(perHour, a.ore, deep ?? 0) : 0;
          return (
            <li key={i} className="prio-row">
              <span className="prio-n mono">{pos + 1}</span>
              <OreIcon ore={a.ore} />
              <span className="prio-name"><b>{a.label}</b> {ORE_INFO[a.ore].name}{isRawGood(a.ore) ? <span className="small muted"> (se refina)</span> : null}</span>
              <span className="prio-left mono">{num(a.left)}</span>
              <span className="prio-time small muted">{rate > 0 ? duration((a.left / rate) * 3_600_000) : ""}</span>
              <span className="prio-btns">
                <button className="btn ghost small" aria-label="Subir" disabled={pos === 0} onClick={() => move(pos, -1)}>▲</button>
                <button className="btn ghost small" aria-label="Bajar" disabled={pos === inList.length - 1} onClick={() => move(pos, 1)}>▼</button>
                <button className="btn ghost small" aria-label="Quitar" disabled={inList.length <= 1} onClick={() => setOrder(inList.filter((x) => x !== i))}>✕</button>
              </span>
            </li>
          );
        })}
      </ol>
      {out.length > 0 && (
        <div className="prio-out small">
          Fuera de la lista (no se minan):{" "}
          {out.map((a) => (
            <button key={a.index} className="chip prio-add" onClick={() => setOrder([...inList, a.index])}>
              <OreIcon ore={a.ore} size={14} /> {a.label} {num(a.left)} ＋
            </button>
          ))}
        </div>
      )}
      {asteroids.some((a) => a.left <= 0) && (
        <div className="prio-out small">
          Agotados:{" "}
          {asteroids.filter((a) => a.left <= 0).map((a) => <span key={a.index} className="cr-ast gone"><OreIcon ore={a.ore} size={14} /> {a.label}</span>)}
        </div>
      )}
      <div className="small muted">
        La flota agota un asteroide y pasa al siguiente. La titanita y el neodimio son duros: se extraen más despacio, salvo con mineros de profundidad.
      </div>
    </div>
  );
}

/** Ventana para cambiar el orden de minado de una flota que ya está en el cúmulo (o de camino). */
export function MiningPriorityModal({ game, m, act, onClose }: { game: GameState; m: Mission; act: Act; onClose: () => void }) {
  const t = m.target as { type: "cumulo"; coords: { galaxy: number; system: number }; slot: number };
  const v = liveClusterAt(game, t.coords, t.slot);
  const [order, setOrder] = useState<number[]>(() => (m.mining?.cluster?.order.length ? m.mining.cluster.order : defaultOrder(v)));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const scanning = m.phase === "orbita" && (m.mining?.cluster?.scanUntil ?? 0) > game.now;
  const known = v.scanned && !scanning;
  return (
    <div className="modal-scrim" onClick={onClose}>
      <section className="modal prio-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="card-head">
          <div>
            <div className="lbl">Prioridades de minado</div>
            <h2 className="reph">{v.name}</h2>
          </div>
          <button className="btn ghost small" onClick={onClose}>Cerrar</button>
        </div>
        {!known ? (
          <div className="small">
            {scanning
              ? `La flota está escaneando el cúmulo: en ${duration((m.mining!.cluster!.scanUntil) - game.now)} sabrás qué lleva cada asteroide. Mientras, minará lo más valioso primero.`
              : "El cúmulo no está escaneado: la flota lo escaneará al llegar y minará lo más valioso primero. Prospéctalo antes con una sonda minera para elegir el orden."}
          </div>
        ) : (
          <>
            <OreBar v={v} />
            <PriorityEditor asteroids={v.asteroids} order={order} setOrder={setOrder} perHour={m.mining?.perHour} deep={m.mining?.cluster?.deep} />
            <div className="row">
              <button className="btn pri" onClick={() => { act((g, now) => setMiningPriority(g, m.id, order, now)); onClose(); }}>Guardar el orden</button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
