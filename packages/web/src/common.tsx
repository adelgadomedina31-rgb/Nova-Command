import { createContext, useContext, useRef, useState, type InputHTMLAttributes, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import { quickQty } from "./hud";
import * as RTooltip from "@radix-ui/react-tooltip";
import type { GameState, GoodId, Goods, Resources, Shortage } from "@nova/engine";
import { duration, num } from "./format";
import { Amt, ItemAmt, RES_NAME } from "./res";

export type Act = (fn: (g: GameState, now: number) => { ok: boolean; reason?: string } | boolean) => void;

/** Sección plegable (empieza plegada): la cabecera dice qué hay dentro. */
export function Fold({ head, children, className, open }: { head: ReactNode; children: ReactNode; className?: string; open?: boolean }) {
  return (
    <details className={`fold ${className ?? ""}`} open={open}>
      <summary><span className="fold-arrow" aria-hidden>▸</span>{head}</summary>
      <div className="fold-body">{children}</div>
    </details>
  );
}

/**
 * Campo de cantidad: al tocarlo se vacía (el valor anterior queda de guía en
 * gris) y en el móvil sale el teclado numérico. Si se deja vacío, vuelve el
 * valor que tenía.
 */
/**
 * Fase 10 · Botones rápidos de cantidad: +1, +10, la mitad y el máximo.
 * `max` es lo que se puede (disponibles o lo que alcanza a pagar).
 */
export function QuickQty({ value, onChange, max, min = 0, label }: { value: string | number; onChange: (s: string) => void; max: number; min?: number; label?: string }) {
  const cur = Number(value) || 0;
  const set = (k: "+1" | "+10" | "half" | "max") => onChange(String(quickQty(k, cur, max, min)));
  const top = Math.max(min, Math.floor(max));
  return (
    <span className="qq" role="group" aria-label={label ? `Cantidad rápida de ${label}` : "Cantidad rápida"}>
      <button type="button" className="qq-b" onClick={() => set("+1")} disabled={cur >= top}>+1</button>
      <button type="button" className="qq-b" onClick={() => set("+10")} disabled={cur >= top}>+10</button>
      <button type="button" className="qq-b" onClick={() => set("half")} disabled={top <= min}>50 %</button>
      <button type="button" className="qq-b max" onClick={() => set("max")} disabled={top <= min || cur === top}>MÁX</button>
    </span>
  );
}

export function NumInput({ value, onChange, decimal, max, placeholder, onFocus, onBlur, className, ...rest }: {
  value: string | number;
  onChange: (s: string) => void;
  decimal?: boolean;
  max?: number;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type" | "max">) {
  const [draft, setDraft] = useState<string | null>(null);
  const typed = useRef(false);
  const prev = String(value ?? "");
  return (
    <input
      {...rest}
      className={`num-in ${className ?? ""}`}
      type="text"
      inputMode={decimal ? "decimal" : "numeric"}
      pattern={decimal ? undefined : "[0-9]*"}
      autoComplete="off"
      enterKeyHint="done"
      value={draft ?? prev}
      placeholder={draft === "" && prev !== "" ? prev : placeholder}
      onFocus={(e) => { typed.current = false; setDraft(""); onFocus?.(e); }}
      onBlur={(e) => { setDraft(null); onBlur?.(e); }}
      onChange={(e) => {
        let s = e.target.value.replace(decimal ? /[^0-9.,]/g : /[^0-9]/g, "").replace(",", ".");
        if (s !== "" && max != null && Number(s) > max) s = String(max);
        setDraft(s);
        // Vacío sin haber escrito = conservar lo que había; borrar lo escrito = vaciar de verdad.
        if (s !== "" || typed.current) onChange(s);
        typed.current = true;
      }}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); rest.onKeyDown?.(e); }}
    />
  );
}

export function CostLine({ cost, have, goods, haveGoods, n = 1 }: { cost: Resources; have: Resources; goods?: Goods; haveGoods?: Goods; n?: number }) {
  const parts: (keyof Resources)[] = ["ferrita", "silicio", "helio3"];
  return (
    <div className="cost">
      {parts
        .filter((k) => cost[k] > 0)
        .map((k) => (
          <Amt key={k} r={k} n={cost[k]} bad={have[k] < cost[k]} />
        ))}
      {(Object.entries(goods ?? {}) as [GoodId, number][]).filter(([, x]) => x > 0).map(([g, x]) => (
        <ItemAmt key={g} item={g} n={x * n} bad={(haveGoods?.[g] ?? 0) < x * n} />
      ))}
    </div>
  );
}

/**
 * Lista de requisitos de algo bloqueado: todos a la vez, con lo que ya
 * cumples marcado, en vez de solo el primero que falta.
 */
export type GoToKind = "edificio" | "tecnologia";
/** Lleva a la tarjeta de un edificio o una tecnología (cambia de pestaña y la centra en pantalla). */
export const GoToCtx = createContext<((kind: GoToKind, id: string) => void) | null>(null);
export const useGoTo = () => useContext(GoToCtx);

type Req = { kind?: string; id?: string; label: string; ok: boolean; have?: number; need?: number };

export function ReqList({ reqs }: { reqs: Req[] }) {
  const go = useGoTo();
  const missing = reqs.filter((r) => !r.ok).length;
  if (reqs.length === 0) return null;
  return (
    <div className="reqs">
      <div className="reqs-head small">
        🔒 {missing === 1 ? "Falta 1 requisito" : `Faltan ${missing} requisitos`}
      </div>
      <ul>
        {reqs.map((r) => {
          const name = r.need !== undefined && r.label.endsWith(` ${r.need}`) ? r.label.slice(0, -String(r.need).length - 1) : r.label;
          const link = go && r.id && (r.kind === "edificio" || r.kind === "tecnologia");
          const body = (
            <>
              <span className="mark" aria-hidden>{r.ok ? "✓" : "✗"}</span>
              <span className="req-name">
                <span>{name}</span>
                {r.need !== undefined && r.have !== undefined && (
                  <span className="req-bar" title={`Tienes nivel ${r.have} de ${r.need}`}><span style={{ width: `${Math.min(100, (100 * r.have) / Math.max(1, r.need))}%` }} /></span>
                )}
              </span>
              {r.need !== undefined && r.have !== undefined && <span className="req-prog mono">{Math.min(r.have, r.need)}/{r.need}</span>}
              {link && <span className="req-go" aria-hidden>›</span>}
            </>
          );
          return (
            <li key={r.label} className={r.ok ? "ok" : "no"}>
              {link ? (
                <button className="req-link" onClick={() => go(r.kind as GoToKind, r.id!)} title={r.kind === "tecnologia" ? "Ir a Investigación" : "Ir al edificio"}>{body}</button>
              ) : <div className="req-row">{body}</div>}
            </li>
          );
        })}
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
  /** Materiales que faltan (placas, componentes, imanes): no llegan solos, hay que fabricarlos en la industria o traerlos. */
  goodsShort?: Goods;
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
  /** Cantidad editable de una orden de unidades: lo encargado y el mínimo (lo ya pagado o hecho). */
  qty?: { n: number; min: number };
}

export type QueueStatus = "run" | "wait" | "pause" | "turn" | "next";

const STATE_TEXT: Record<QueueStatus, string> = { run: "En marcha", wait: "Esperando", pause: "En pausa", turn: "Espera su turno", next: "En cola" };

/** Aviso en rojo de lo que falta para empezar, discreto pero claro. */
export function ShortageNote({ s, credits, goods }: { s?: Shortage | null; credits?: number; goods?: Goods }) {
  if (!s && !credits && !goods) return null;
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
          {(Object.entries(goods ?? {}) as [GoodId, number][]).map(([g, x]) => <ItemAmt key={g} item={g} n={x} />)}
        </span>
        {goods && !s && <span className="qwarn-eta">Fabrícalos en la Industria o tráelos de otro planeta</span>}
        {when && <span className="qwarn-eta">{s?.blocked ? when : `Listo en ${when}`}</span>}
      </span>
    </div>
  );
}

/**
 * Arrastrar para reordenar una cola: con el ratón, clic y mantener en
 * cualquier parte de la tarjeta; en pantallas táctiles, desde el asa ⋮⋮
 * (así el dedo sigue pudiendo desplazar la página). Lo que está en marcha no
 * se mueve ni se puede adelantar.
 */
function useQueueDrag(items: QueueEntry[], onMove: (from: number, to: number) => void, pastRunning = false) {
  const listRef = useRef<HTMLOListElement>(null);
  const st = useRef<{ from: number; y0: number; id: number; active: boolean; rects: DOMRect[] } | null>(null);
  const [view, setView] = useState<{ from: number; dy: number; over: number; active: boolean } | null>(null);
  const minIndex = pastRunning ? 0 : items.findIndex((it) => !(it.start !== null && it.end !== null));

  const overFor = (y: number, from: number, rects: DOMRect[]) => {
    let over = from;
    for (let j = 0; j < rects.length; j++) {
      const mid = rects[j]!.top + rects[j]!.height / 2;
      if (j > from && y > mid) over = j;
      if (j < from && y < mid && over === from) over = j;
    }
    return Math.max(minIndex < 0 ? 0 : minIndex, over);
  };

  const down = (e: RPointerEvent<HTMLLIElement>, i: number) => {
    const t = e.target as HTMLElement;
    if (t.closest("button, a, input, select")) return;
    if (e.pointerType !== "mouse" && !t.closest("[data-grip]")) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const lis = Array.from(listRef.current?.children ?? []) as HTMLElement[];
    st.current = { from: i, y0: e.clientY, id: e.pointerId, active: false, rects: lis.map((x) => x.getBoundingClientRect()) };
    e.currentTarget.setPointerCapture(e.pointerId);
    if (e.pointerType !== "mouse") e.preventDefault();
  };
  const move = (e: RPointerEvent<HTMLLIElement>) => {
    const d = st.current;
    if (!d || e.pointerId !== d.id) return;
    const dy = e.clientY - d.y0;
    if (!d.active && Math.abs(dy) < 5) return;
    d.active = true;
    e.preventDefault();
    const r = d.rects[d.from]!;
    const y = r.top + r.height / 2 + dy;
    setView({ from: d.from, dy, over: overFor(y, d.from, d.rects), active: true });
  };
  const finish = (commit: boolean) => {
    const d = st.current;
    st.current = null;
    if (commit && d?.active && view && view.over !== view.from) onMove(view.from, view.over);
    setView(null);
  };
  const styleFor = (i: number): React.CSSProperties | undefined => {
    if (!view?.active || !st.current) return undefined;
    const rects = st.current.rects;
    if (i === view.from) return { transform: `translateY(${view.dy}px)`, zIndex: 5 };
    const h = rects[view.from]!.height + 8;
    if (view.from < view.over && i > view.from && i <= view.over) return { transform: `translateY(${-h}px)` };
    if (view.from > view.over && i < view.from && i >= view.over) return { transform: `translateY(${h}px)` };
    return undefined;
  };
  return {
    listRef, styleFor, down, move,
    up: () => finish(true),
    cancel: () => finish(false),
    from: view?.from ?? -1,
    active: !!view?.active,
  };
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
  /** Se puede arrastrar por encima de lo que está en marcha (la prioridad de pago única lo pausa). */
  dragPastRunning?: boolean;
  /** Texto del botón quitar cuando está en marcha. */
  refundText?: string;
  /** Texto de ayuda bajo la lista. */
  hint?: string;
  /** Cambiar cuántas unidades tiene una orden (las que llevan `qty`). */
  onQty?: (index: number, n: number) => void;
}) {
  const { items, now } = props;
  const [confirm, setConfirm] = useState<string | null>(null);
  const drag = useQueueDrag(items, props.onMove, props.dragPastRunning);
  const waiting = items.some((it) => it.start === null && (it.shortage || it.creditsShort || it.goodsShort));
  return (
    <section className={`panel qpanel ${items.length === 0 ? "empty" : ""}`}>
      <div className="qhead">
        <div className="lbl">{props.title}</div>
        {props.max != null && items.length > 0 && <span className="qcount mono">{items.length}/{props.max}</span>}
      </div>
      {items.length === 0 && <div className="muted small">{props.empty ?? "Vacía."}</div>}
      {items.length > 0 && (
        <ol className={`qlist ${drag.active ? "dragging" : ""}`} ref={drag.listRef}>
          {items.map((it, i) => {
            const running = it.start !== null && it.end !== null;
            const lacking = !running && !!(it.shortage || it.creditsShort || it.goodsShort);
            const state: QueueStatus = it.status ?? (running ? "run" : lacking && i === 0 ? "wait" : "next");
            const pct = running ? Math.min(100, (100 * (now - it.start!)) / Math.max(1, it.end! - it.start!)) : 0;
            const canUp = it.canUp ?? (!running && i > 0 && !(i === 1 && items[0]!.start !== null && items[0]!.end !== null));
            const canDown = it.canDown ?? (!running && i < items.length - 1);
            const asking = confirm === it.key;
            return (
              <li
                key={it.key}
                className={`qitem ${state} ${lacking ? "lacking" : ""} ${running ? "" : "draggable"} ${drag.from === i && drag.active ? "lifted" : ""}`}
                style={drag.styleFor(i)}
                onPointerDown={(e) => !running && drag.down(e, i)}
                onPointerMove={drag.move}
                onPointerUp={drag.up}
                onPointerCancel={drag.cancel}
                title={running ? undefined : "Arrastra para cambiar la prioridad"}
              >
                <div className="qthumb">
                  {!running && (
                    <span className="qgrip" data-grip aria-hidden>
                      <svg viewBox="0 0 10 16"><circle cx="3" cy="3" r="1.4" /><circle cx="7" cy="3" r="1.4" /><circle cx="3" cy="8" r="1.4" /><circle cx="7" cy="8" r="1.4" /><circle cx="3" cy="13" r="1.4" /><circle cx="7" cy="13" r="1.4" /></svg>
                    </span>
                  )}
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
                  {it.qty && props.onQty && <QtyStepper qty={it.qty} onSet={(n) => props.onQty!(i, n)} />}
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
                    <ShortageNote s={it.shortage} credits={it.creditsShort} goods={it.goodsShort} />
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

/** − [número] + para cambiar la cantidad de una orden ya en la cola. */
function QtyStepper({ qty, onSet }: { qty: { n: number; min: number }; onSet: (n: number) => void }) {
  const [txt, setTxt] = useState<string | null>(null);
  const commit = (s: string | null) => {
    setTxt(null);
    if (s == null || s === "") return;
    const v = Math.max(qty.min, Math.floor(Number(s)));
    if (Number.isFinite(v) && v !== qty.n) onSet(v);
  };
  const step = qty.n >= 100 ? 10 : 1;
  return (
    <div className="qqty" onPointerDown={(e) => e.stopPropagation()}>
      <span className="muted small">Cantidad</span>
      <button className="qbtn" disabled={qty.n <= qty.min} onClick={() => onSet(Math.max(qty.min, qty.n - step))} aria-label="Quitar unidades">−</button>
      <NumInput
        className="qqty-in"
        value={txt ?? qty.n}
        onChange={(s) => setTxt(s)}
        onBlur={() => commit(txt)}
        aria-label="Cantidad encargada"
      />
      <button className="qbtn" onClick={() => onSet(qty.n + step)} aria-label="Añadir unidades">+</button>
      {qty.min > 1 && <span className="muted small">mín. {num(qty.min)}</span>}
    </div>
  );
}

/**
 * Ritmo de producción en % (planta de hélix, planta de baterías): un deslizador
 * libre de 0 a 100 (de 1 en 1) con atajos. Se aplica al soltar.
 */
export function PctSlider({ value, onCommit, label }: { value: number; onCommit: (v: number) => void; label: ReactNode }) {
  const [v, setV] = useState<number | null>(null);
  const shown = v ?? value;
  const commit = () => {
    if (v != null && v !== value) onCommit(v);
    setV(null);
  };
  return (
    <div className="pct">
      <div className="pct-head small">
        <span>{label}</span>
        <b className="mono">{shown} %</b>
      </div>
      <input
        type="range" min={0} max={100} step={1} value={shown}
        style={{ ["--p" as string]: `${shown}%` }}
        onChange={(e) => setV(Number(e.target.value))}
        onPointerUp={commit} onKeyUp={commit} onBlur={commit} onTouchEnd={commit}
        aria-label="Ritmo en %"
      />
      <div className="pct-quick">
        {[0, 25, 50, 75, 100].map((q) => (
          <button key={q} className={shown === q ? "on" : ""} onClick={() => { setV(null); onCommit(q); }}>{q}</button>
        ))}
      </div>
    </div>
  );
}

/**
 * Ventanita de información al pasar el ratón (Radix Tooltip). En táctil no se
 * abre: lo importante debe verse también sin ella.
 */
export function Tip({ content, children, side = "bottom" }: { content: ReactNode; children: ReactNode; side?: "top" | "bottom" | "left" | "right" }) {
  return (
    <RTooltip.Root delayDuration={150}>
      <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
      <RTooltip.Portal>
        <RTooltip.Content className="tip" side={side} sideOffset={6} collisionPadding={8}>
          {content}
          <RTooltip.Arrow className="tip-arrow" />
        </RTooltip.Content>
      </RTooltip.Portal>
    </RTooltip.Root>
  );
}

/** Filas «clave · valor» dentro de una ventanita. */
export function TipRows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <>
      {rows.map(([k, v]) => (
        <div key={k} className="tip-row"><span>{k}</span><span>{v}</span></div>
      ))}
    </>
  );
}

export const TipProvider = RTooltip.Provider;
