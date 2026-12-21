/**
 * Dique de reparaciones de un planeta: plazas ocupadas, naves dañadas que se
 * pueden reparar y desguace de naves (sanas o dañadas) a cambio de recursos.
 */
import { useState } from "react";
import {
  FACILITY_NAMES, SHIP_CLASSES, dockBays, dockBaysOf, dockLevelFor, dockWorkMs, energyBalance, enqueueRepair, enqueueScrap, fitsRepairDock,
  repairFacility, repairQuote, reprocessYield, scrapQuote, type GameState, type Planet,
} from "@nova/engine";
import { CostLine, NumInput, QuickQty, useGoTo, type Act } from "./common";
import { duration, num } from "./format";
import { unitName } from "./army";
import { Amts } from "./res";
import { HullChip } from "./production";

const BAY_LEGEND: [string, string][] = [["Caza", "caza_ligero"], ["Ligera", "fragata_escolta"], ["Mediana", "crucero"], ["Grande", "acorazado"], ["Capital", "dreadnought"]];

export function RepairDockView({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const go = useGoTo();
  const lvl = planet.buildings.dique_reparacion ?? 0;
  const bays = dockBays(lvl);
  const ratio = energyBalance(planet, game.research).ratio;
  const queue = planet.production.dique_reparacion;
  const running = queue.filter((q) => q.nextAt !== null);
  const cells = running.flatMap((q) => Array.from({ length: (q.batch ?? 1) * dockBaysOf(q.unitId) }, () => q.kind));
  const damaged = [...new Set(planet.damaged.map((d) => d.id))];
  return (
    <>
      <section className="panel intro">
        <div className="lbl">Dique de reparaciones · {planet.name} · nivel {lvl}</div>
        {lvl === 0 ? (
          <>
            <div className="small">
              Todavía no hay dique aquí. Mientras tanto, cada astillero repara sus naves de una en una y sin poder fabricar a la vez. El dique
              repara varias a la vez, deja libres los astilleros y desguaza lo que ya no quieras.
            </div>
            <div><button className="btn pri" onClick={() => go?.("edificio", "dique_reparacion")}>Ir a construirlo</button></div>
          </>
        ) : (
          <>
            <div className="card-head">
              <b>Plazas</b>
              <span className="level">{cells.length} / {bays} ocupadas</span>
            </div>
            <div className="bays" role="img" aria-label={`${cells.length} de ${bays} plazas ocupadas`}>
              {Array.from({ length: bays }, (_, i) => <span key={i} className={cells[i] ?? ""} />)}
            </div>
            {running.length > 0 && (
              <ul className="shiplist">
                {running.map((q) => (
                  <li key={q.prio}>
                    <span>{q.kind === "desguace" ? "Desguazando" : "Reparando"} {q.batch ?? 1} × {unitName(q.unitId)}</span>
                    <span className="mono">{duration(q.nextAt! - game.now)}</span>
                  </li>
                ))}
              </ul>
            )}
            {ratio < 1 && <div className="small bad">Falta energía: trabaja al {Math.round(ratio * 100)} %.</div>}
          </>
        )}
        <div className="small muted">
          Plazas por nave: {BAY_LEGEND.map(([n, id]) => `${n.toLowerCase()} ${dockBaysOf(id)}`).join(" · ")}. Cada nivel da una plaza más y acelera el trabajo.
        </div>
      </section>

      <section className="panel">
        <div className="lbl">Naves dañadas</div>
        {damaged.length === 0 && <div className="small muted">Ninguna: toda la flota atracada está en buen estado.</div>}
        {damaged.map((id) => {
          const hulls = planet.damaged.filter((d) => d.id === id).map((d) => d.hull);
          const q = repairQuote(planet, id);
          const inDock = fitsRepairDock(planet, id);
          const f = repairFacility(planet, id);
          const avg = hulls.reduce((a, h) => a + h, 0) / hulls.length;
          const atOnce = Math.min(hulls.length, Math.floor(bays / dockBaysOf(id)));
          return (
            <div key={id} className="dock-row">
              <div className="dock-main">
                <span><HullChip id={id} /> <b>{unitName(id)}</b> × {num(hulls.length)}</span>
                <span className="small muted">
                  Casco medio {Math.round(avg * 100)} % ·{" "}
                  {inDock
                    ? `${num(atOnce)} a la vez, hasta ${duration(dockWorkMs("reparacion", id, Math.min(...hulls), lvl, game.speed, ratio))} por tanda`
                    : `va ${f ? `al ${FACILITY_NAMES[f]}` : "a su astillero"}, de una en una${lvl > 0 ? ` (aquí cabe desde el nivel ${dockLevelFor(id)})` : ""}`}
                </span>
              </div>
              <CostLine cost={q.cost} have={planet.resources} />
              <button className="btn small pri" disabled={!f} onClick={() => act((g, now) => enqueueRepair(g, planet.id, id, now, { wait: true }))}>Reparar</button>
            </div>
          );
        })}
      </section>

      {lvl > 0 && <ScrapPanel game={game} planet={planet} act={act} />}
    </>
  );
}

function ScrapPanel({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const lvl = planet.buildings.dique_reparacion;
  const total: Record<string, number> = {};
  for (const [id, n] of Object.entries(planet.ships)) if (n > 0 && !SHIP_CLASSES[id]!.immobile) total[id] = n;
  for (const d of planet.damaged) total[d.id] = (total[d.id] ?? 0) + 1;
  const ids = Object.keys(total);
  const [pick, setPick] = useState("");
  const [qty, setQty] = useState("1");
  // Pide confirmar: lo que entra al dique no vuelve una vez desguazado.
  const [sure, setSure] = useState(false);
  const id = total[pick] ? pick : ids[0] ?? "";
  const have = total[id] ?? 0;
  const n = Math.min(have, Math.max(0, Math.floor(Number(qty) || 0)));
  const fits = !!id && fitsRepairDock(planet, id);
  const hurt = planet.damaged.filter((d) => d.id === id).length;
  const ratio = energyBalance(planet, game.research).ratio;
  return (
    <section className="panel">
      <div className="lbl">Desguace</div>
      <div className="small muted">
        Devuelve el {Math.round(reprocessYield(game) * 100)} % de la ferrita, el silicio y el helio-3 de una nave sana, y menos cuanto más dañada
        esté (la mitad con el casco a cero). Los materiales (placas, componentes, imanes) se pierden. Entran primero las más dañadas. Sube con la investigación Reprocesado.
      </div>
      {ids.length === 0 ? <div className="small muted">No hay naves atracadas aquí.</div> : (
        <>
          <div className="order-form">
            <select className="sel" value={id} onChange={(e) => { setPick(e.target.value); setSure(false); }} aria-label="Nave que desguazar">
              {ids.map((u) => <option key={u} value={u}>{unitName(u)} ({num(total[u]!)})</option>)}
            </select>
            <NumInput min={1} value={qty} onChange={(s) => { setQty(s); setSure(false); }} aria-label="Cantidad" />
            <QuickQty value={qty} onChange={(s) => { setQty(s); setSure(false); }} min={1} max={have} label={unitName(id)} />
          </div>
          {fits ? (
            <div className="dock-row">
              <div className="dock-main">
                <span>Recuperas <Amts res={scrapQuote(game, planet, id, n).gain} /></span>
                <span className="small muted">
                  {num(Math.min(Math.max(1, n), Math.floor(dockBays(lvl) / dockBaysOf(id))))} a la vez · {duration(dockWorkMs("desguace", id, 1, lvl, game.speed, ratio))} por tanda
                  {hurt > 0 ? ` · ${num(Math.min(n, hurt))} de ellas dañadas` : ""}
                </span>
              </div>
              {sure ? (
                <>
                  <button className="btn small ghost" onClick={() => setSure(false)}>No</button>
                  <button className="btn small pri" disabled={n < 1} onClick={() => { setSure(false); act((g, now) => enqueueScrap(g, planet.id, id, n, now)); }}>Sí, desguazar {num(n)}</button>
                </>
              ) : <button className="btn small" disabled={n < 1} onClick={() => setSure(true)}>Desguazar</button>}
            </div>
          ) : <div className="small why">No cabe: hace falta el dique a nivel {dockLevelFor(id)}.</div>}
        </>
      )}
    </section>
  );
}
