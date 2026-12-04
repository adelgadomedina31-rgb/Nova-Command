import { useState, type ReactNode } from "react";
import type { GameState, Resources, Shortage } from "@nova/engine";
import { duration, num } from "./format";
import { Amt, RES_NAME } from "./res";

export type Act = (fn: (g: GameState, now: number) => { ok: boolean; reason?: string } | boolean) => void;

export function CostLine({ cost, have }: { cost: Resources; have: Resources }) {
  const parts: (keyof Resources)[] = ["ferrita", "silicio", "helio3"];
  return (
    <div className="cost">
      {parts
        .filter((k) => cost[k] > 0)
        .map((k) => (
          <Amt key={k} r={k} n={cost[k]} bad={have[k] < cost[k]} />
        ))}
    </div>
  );
}

/**
 * Lista de requisitos de algo bloqueado: todos a la vez, con lo que ya
 * cumples marcado, en vez de solo el primero que falta.
 */
export function ReqList({ reqs }: { reqs: { label: string; ok: boolean; have?: number; need?: number }[] }) {
  const missing = reqs.filter((r) => !r.ok).length;
  if (reqs.length === 0) return null;
  return (
    <div className="reqs">
      <div className="reqs-head small">
        🔒 {missing === 1 ? "Falta 1 requisito" : `Faltan ${missing} requisitos`}
      </div>
      <ul>
        {reqs.map((r) => (
          <li key={r.label} className={r.ok ? "ok" : "no"}>
            <span className="mark" aria-hidden>{r.ok ? "✓" : "✗"}</span>
            <span>{r.label}</span>
            {!r.ok && r.have !== undefined && <span className="have">tienes {r.have}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ───────────── Colas dinámicas ───────────── */

/** Texto del botón: la acción, o "Encolar" si aún faltan recursos (se hará al reunirlos). */
export function queueLabel(lacking: boolean, verb: string): string {
  return lacking ? "Encolar" : verb;
}

/** Un elemento de cualquier cola (obra, investigación, orden de astillero, curso). */
export interface QueueEntry {
  key: string;
  title: string;
  /** Nivel de destino, "3/10"… */
  detail?: string;
  /** Miniatura (arte del edificio o la nave). */
  thumb?: string;
  /** Si no hay miniatura: un símbolo. */
  glyph?: ReactNode;
  /** En marcha: tiene inicio y fin. */
  start: number | null;
  end: number | null;
  /** Lo que tardará cuando empiece (se muestra en espera). */
  duration?: number;
  /** Recursos que faltan para empezar (null si alcanza). */
  shortage?: Shortage | null;
  /** Créditos que faltan para empezar. */
  creditsShort?: number;
  /** Nota neutra (por ejemplo, "Hay recursos para 3 de 10"). */
  note?: string;
  /** Dónde se hace (Construcción, Hangar de cazas…), en la lista única del planeta. */
  where?: string;
  /** Estado explícito; si falta se deduce. */
  status?: QueueStatus;
  /** Avance guardado de una orden en pausa (0..1). */
  paused?: number;
  canUp?: boolean;
  canDown?: boolean;
  /** Texto al cancelar algo en marcha. */
  refundText?: string;
}

export type QueueStatus = "run" | "wait" | "pause" | "turn" | "next";

const STATE_TEXT: Record<QueueStatus, string> = { run: "En marcha", wait: "Esperando", pause: "En pausa", turn: "Espera su turno", next: "En cola" };

/** Aviso en rojo de lo que falta para empezar, discreto pero claro. */
export function ShortageNote({ s, credits }: { s?: Shortage | null; credits?: number }) {
  if (!s && !credits) return null;
  const res = s ? (Object.keys(s.missing) as (keyof Resources)[]) : [];
  let when = "";
  if (s?.blocked) {
    when = s.blocked.why === "almacen"
      ? `no cabe: amplía el almacén de ${RES_NAME[s.blocked.resource].toLowerCase()}`
      : `no produces ${RES_NAME[s.blocked.resource].toLowerCase()}`;
  } else if (s && Number.isFinite(s.etaMs)) when = `≈ ${duration(s.etaMs)}`;
  return (
    <div className="qwarn" role="status">
      <span className="qwarn-ico" aria-hidden>!</span>
      <span className="qwarn-txt">
        <span className="qwarn-need">
          <span>Faltan</span>
          {res.map((r) => <Amt key={r} r={r} n={s!.missing[r]!} />)}
          {credits ? <span className="amt">{num(credits)} créditos</span> : null}
        </span>
        {when && <span className="qwarn-eta">{s?.blocked ? when : `Listo en ${when}`}</span>}
      </span>
    </div>
  );
}

/**
 * Cola dinámica: lo que está en marcha arriba con su barra; el resto se puede
 * subir, bajar o quitar. Cada orden se paga al empezar; si faltan recursos lo
 * dice en rojo y arranca sola cuando los haya.
 */
export function QueuePanel(props: {
  title: ReactNode;
  items: QueueEntry[];
  now: number;
  empty?: string;
  /** Cuántos caben en la cola (se muestra "2/5"). */
  max?: number;
  onMove: (from: number, to: number) => void;
  onRemove: (index: number) => void;
  /** Texto del botón quitar cuando está en marcha. */
  refundText?: string;
  /** Texto de ayuda bajo la lista. */
  hint?: string;
}) {
  const { items, now } = props;
  const [confirm, setConfirm] = useState<string | null>(null);
  const waiting = items.some((it) => it.start === null && (it.shortage || it.creditsShort));
  return (
    <section className={`panel qpanel ${items.length === 0 ? "empty" : ""}`}>
      <div className="qhead">
        <div className="lbl">{props.title}</div>
        {props.max != null && items.length > 0 && <span className="qcount mono">{items.length}/{props.max}</span>}
      </div>
      {items.length === 0 && <div className="muted small">{props.empty ?? "Vacía."}</div>}
      {items.length > 0 && (
        <ol className="qlist">
          {items.map((it, i) => {
            const running = it.start !== null && it.end !== null;
            const lacking = !running && !!(it.shortage || it.creditsShort);
            const state: QueueStatus = it.status ?? (running ? "run" : lacking && i === 0 ? "wait" : "next");
            const pct = running ? Math.min(100, (100 * (now - it.start!)) / Math.max(1, it.end! - it.start!)) : 0;
            const canUp = it.canUp ?? (!running && i > 0 && !(i === 1 && items[0]!.start !== null && items[0]!.end !== null));
            const canDown = it.canDown ?? (!running && i < items.length - 1);
            const asking = confirm === it.key;
            return (
              <li key={it.key} className={`qitem ${state} ${lacking ? "lacking" : ""}`}>
                <div className="qthumb">
                  {it.thumb ? <img src={it.thumb} alt="" draggable={false} /> : <span className="qglyph">{it.glyph ?? "◆"}</span>}
                  <span className="qpos mono">{i + 1}</span>
                </div>
                <div className="qmain">
                  <div className="qtitle">
                    <span className="qname">{it.title}</span>
                    {it.detail && <span className="qdetail">{it.detail}</span>}
                  </div>
                  {it.where && <div className="qwhere">{it.where}</div>}
                  {running ? (
                    <div className="qprog">
                      <div className="bar"><span style={{ width: `${pct}%` }} /></div>
                      <span className="mono small">{duration(it.end! - now)}</span>
                    </div>
                  ) : (
                    <div className="qstate small">
                      <span className={`qchip ${state}`}>{STATE_TEXT[state]}{it.paused ? ` · ${Math.round(it.paused * 100)} %` : ""}</span>
                      {it.duration != null && <span className="muted">⏱ {duration(it.duration)}</span>}
                    </div>
                  )}
                  {it.note && !lacking && <div className="small muted">{it.note}</div>}
                </div>
                <div className="qctrl">
                  <button className="qbtn" disabled={!canUp} onClick={() => props.onMove(i, i - 1)} aria-label="Subir prioridad" title="Subir prioridad">
                    <svg viewBox="0 0 24 24" aria-hidden><path d="M6 15l6-6 6 6" /></svg>
                  </button>
                  <button className="qbtn" disabled={!canDown} onClick={() => props.onMove(i, i + 1)} aria-label="Bajar prioridad" title="Bajar prioridad">
                    <svg viewBox="0 0 24 24" aria-hidden><path d="M6 9l6 6 6-6" /></svg>
                  </button>
                  <button
                    className="qbtn del"
                    onClick={() => (running || asking ? setConfirm(asking ? null : it.key) : props.onRemove(i))}
                    aria-label="Quitar de la cola"
                    title="Quitar de la cola"
                  >
                    <svg viewBox="0 0 24 24" aria-hidden><path d="M7 7l10 10M17 7L7 17" /></svg>
                  </button>
                </div>
                {lacking && (
                  <div className="qwide">
                    <ShortageNote s={it.shortage} credits={it.creditsShort} />
                  </div>
                )}
                {asking && (
                  <div className="qwide qconfirm small">
                    <span>{running ? (it.refundText ?? props.refundText ?? "¿Cancelar? Se devuelve lo pagado.") : "¿Quitar de la cola?"}</span>
                    <button className="btn danger small" onClick={() => { setConfirm(null); props.onRemove(i); }}>Sí, quitar</button>
                    <button className="btn ghost small" onClick={() => setConfirm(null)}>No</button>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {(props.hint || waiting) && items.length > 0 && (
        <div className="qfoot small muted">{props.hint ?? "Lo que no tiene recursos espera su turno y empieza solo en cuanto los reúnas."}</div>
      )}
    </section>
  );
}
