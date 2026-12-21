/**
 * Fase 10 · Botón «Simular combate» del compositor de misiones: repite la
 * batalla contra lo que sabes del enemigo y deja ver una batalla de muestra en
 * el visor ronda a ronda.
 */
import { useEffect, useMemo, useState } from "react";
import { TERRAINS, simulateAttack, type BattleReport, type GameState, type MissionTarget, type SimEnemy, type SimLaunch, type SimResult } from "@nova/engine";
import { BattleViewer } from "./battleviewer";
import { unitName } from "./army";
import { num } from "./format";

const RUNS = 60;
const pct = (x: number) => `${Math.round(x * 100)} %`;

function verdict(r: SimResult): { text: string; cls: string } {
  if (r.win >= 0.9 && r.myLoss < 0.25) return { text: "Victoria casi segura", cls: "good" };
  if (r.win >= 0.7) return { text: r.myLoss > 0.5 ? "Ganas, pero caro" : "Buenas opciones", cls: "good" };
  if (r.win >= 0.4) return { text: "Muy igualado", cls: "warn" };
  if (r.draw >= 0.5) return { text: "Lo más probable: empate", cls: "warn" };
  return { text: "Lo más probable: derrota", cls: "bad" };
}

export function SimulatePanel({ game, launches, target, enemy }: { game: GameState; launches: SimLaunch[]; target: MissionTarget; enemy: SimEnemy | null }) {
  const key = useMemo(() => JSON.stringify([launches, target, enemy]), [launches, target, enemy]);
  const [res, setRes] = useState<{ key: string; r: ReturnType<typeof simulateAttack> } | null>(null);
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  useEffect(() => { setShow(false); }, [key]);
  const stale = res !== null && res.key !== key;
  const run = () => {
    if (!enemy) return;
    setBusy(true);
    // Deja pintar el «Simulando…» antes de las batallas.
    setTimeout(() => {
      setRes({ key, r: simulateAttack(game, launches, target, enemy, RUNS) });
      setBusy(false);
    }, 30);
  };
  const r = res?.r;
  const v = r?.ok ? r.value : null;
  const report: BattleReport | null = v
    ? ({
        id: -1, at: game.now, kind: "ataque", title: "Simulación", read: true, playerSide: "atacante",
        outcome: v.sample.winner === "atacante" ? "victoria" : v.sample.winner === "defensor" ? "derrota" : "empate",
        battle: v.sample,
      } as unknown as BattleReport)
    : null;
  const lost = v ? Object.entries(v.myLostByClass).filter(([, n]) => n >= 0.1).sort((a, b) => b[1] - a[1]).slice(0, 5) : [];
  return (
    <div className="sim-card">
      <div className="am-head">
        <div className="lbl">Simular combate</div>
        <button className="btn small pri" onClick={run} disabled={busy || !enemy || launches.every((l) => Object.values(l.ships).every((n) => n <= 0))}>
          {busy ? "Simulando…" : v && !stale ? "Repetir" : "Simular"}
        </button>
      </div>
      {!enemy && <div className="small muted">Sin escaneo no hay contra qué simular: espía el objetivo primero.</div>}
      {enemy && !res && !busy && <div className="small muted">Repite la batalla {RUNS} veces contra lo que sabes del enemigo, con tus órdenes, munición y formación.</div>}
      {r && !r.ok && <div className="small why">{r.reason}</div>}
      {v && (
        <div className={stale ? "sim-stale" : ""}>
          {stale && <div className="small warn-text">Cambiaste la flota u órdenes: vuelve a simular.</div>}
          <div className={`sim-verdict ${verdict(v).cls}`}>{verdict(v).text}</div>
          <div className="sim-odds" aria-label={`Victoria ${pct(v.win)}, empate ${pct(v.draw)}, derrota ${pct(v.loss)}`}>
            <span className="w" style={{ width: `${v.win * 100}%` }} /><span className="d" style={{ width: `${v.draw * 100}%` }} /><span className="l" style={{ width: `${v.loss * 100}%` }} />
          </div>
          <div className="sim-legend"><span className="w">Victoria {pct(v.win)}</span><span>Empate {pct(v.draw)}</span><span className="l">Derrota {pct(v.loss)}</span></div>
          <div className="small">
            Pierdes de media el <b>{pct(v.myLoss)}</b> del valor de tu flota; el enemigo, el <b>{pct(v.enemyLoss)}</b>. Unas {num(Math.round(v.avgRounds))} rondas
            {v.siege ? " (asedio)" : ""} · {TERRAINS[v.terrainId]?.name ?? v.terrainId}.
          </div>
          {lost.length > 0 && <div className="small muted">Bajas típicas: {lost.map(([id, n]) => `${n.toLocaleString("es-ES", { maximumFractionDigits: 1 })} ${unitName(id).toLowerCase()}`).join(" · ")}</div>}
          <div className="small muted">Estimación con lo que sabes: si el enemigo trae más de lo escaneado, el resultado será peor.</div>
          <button className="btn small ghost" onClick={() => setShow(true)}>Ver una batalla de muestra ronda a ronda</button>
        </div>
      )}
      {show && report && (
        <div className="modal-scrim" onClick={() => setShow(false)}>
          <section className="modal sim-modal" role="dialog" aria-modal="true" aria-label="Batalla simulada" onClick={(e) => e.stopPropagation()}>
            <div className="card-head">
              <h2 className="reph">Batalla de muestra · simulación</h2>
              <button className="btn ghost small" onClick={() => setShow(false)}>Cerrar</button>
            </div>
            <BattleViewer report={report} />
          </section>
        </div>
      )}
    </div>
  );
}
