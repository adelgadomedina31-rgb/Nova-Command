/** Piezas de las fichas del mapa: datos en casillas, naves por clase, fuerza comparada y lo que falta por saber. */
import type { ReactNode } from "react";
import { Check, Lock } from "lucide-react";
import { REL_TEXT, powerText, type PowerSeen } from "@nova/engine";
import { unitName } from "../army";
import { num } from "../format";
import { CAT_NAMES, type BattleCat } from "../report-summary";
import { countShips, fleetCats, type Ships } from "./fleet-view";
import { worthText } from "./power-tag";

const CAT_COLOR: Record<BattleCat, string> = {
  cazas: "#7fd3ff", fragatas: "#35d0e6", destructores: "#4ea1ff", cruceros: "#8a8cff", acorazados: "#c07bff", titanes: "#ff7ac0", portanaves: "#ffb347",
  logistica: "#4fd18b", transporte: "#c9a27a", orbitales: "#ff9b6b", superficie: "#d6b25e",
};
/** Silueta de cada clase, de morro hacia arriba (24 × 24). */
const CAT_PATH: Record<BattleCat, string> = {
  cazas: "M12 5l4 13-4-3-4 3z",
  fragatas: "M12 3l3 8 3 7-6-2-6 2 3-7z",
  destructores: "M12 2l2.5 7v5l4 5-6.5-2-6.5 2 4-5V9z",
  cruceros: "M12 2l3 5v6l5 3v3l-8-1.5L4 19v-3l5-3V7z",
  acorazados: "M12 1.5l3.5 5v4l4 2v7l-4-1.5L12 21l-3.5-3L4.5 19.5v-7l4-2v-4z",
  titanes: "M12 1l3 4 1 4 5 2v8l-5-1-1.5 4h-5L8 18l-5 1v-8l5-2 1-4z",
  portanaves: "M8 2h8v15l4 2v2H4v-2l4-2z",
  logistica: "M9 3h6v4h4v11h-4v3H9v-3H5V7h4z",
  transporte: "M9 2h6l1 4v14l-2 2h-4l-2-2V6z",
  orbitales: "M12 3a5 5 0 0 1 5 5l4 2v4l-4 2a5 5 0 0 1-10 0l-4-2v-4l4-2a5 5 0 0 1 5-5z",
  superficie: "M3 20h18l-3-6h-3l5-9-2-1-6 10H6z",
};

export function CatIcon({ cat, size = 20 }: { cat: BattleCat; size?: number }) {
  return <svg className="mc-cat-ico" viewBox="0 0 24 24" width={size} height={size} aria-hidden><path d={CAT_PATH[cat]} fill={CAT_COLOR[cat]} /></svg>;
}

export function Facts({ children }: { children: ReactNode }) {
  return <div className="mc-facts">{children}</div>;
}
export function Fact({ k, v, sub, tone }: { k: string; v: ReactNode; sub?: ReactNode; tone?: "good" | "warn" | "bad" }) {
  return (
    <div className={`mc-fact ${tone ?? ""}`}>
      <span className="mc-k">{k}</span>
      <b className="mc-v">{v}</b>
      {sub && <span className="mc-s">{sub}</span>}
    </div>
  );
}

/** Naves por clase: reparto de un vistazo y, debajo, cada modelo con su cantidad. */
export function FleetBreakdown({ ships, title }: { ships: Ships; title?: ReactNode }) {
  const cats = fleetCats(ships);
  if (cats.length === 0) return null;
  return (
    <section className="mc-sec">
      <div className="mc-h"><span>{title ?? "Composición"}</span><span className="mono">{num(countShips(ships))}</span></div>
      <div className="mc-mix" aria-hidden>
        {cats.map((c) => <i key={c.cat} style={{ flexGrow: Math.max(0.02, c.share), background: CAT_COLOR[c.cat] }} title={CAT_NAMES[c.cat].many} />)}
      </div>
      <ul className="mc-cats">
        {cats.map((c) => (
          <li key={c.cat}>
            <CatIcon cat={c.cat} />
            <div>
              <div className="mc-cat"><b>{CAT_NAMES[c.cat].many}</b><b className="mono">{num(c.n)}</b></div>
              <div className="mc-models" data-nolink>
                {c.classes.map((x) => <span key={x.id}>{unitName(x.id)} <b className="mono">{num(x.n)}</b></span>)}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

const TONE: Record<PowerSeen["rel"], "good" | "warn" | "bad"> = {
  mucho_mas_debil: "good", mas_debil: "good", parejo: "warn", mas_fuerte: "bad", mucho_mas_fuerte: "bad",
};

/** Su fuerza (o poder) frente a la tuya, en dos barras. */
export function Versus({ p, name }: { p: PowerSeen; name?: string }) {
  const top = Math.max(p.value, p.mine, 1);
  const what = p.kind === "poder" ? "Poder" : "Fuerza";
  const row = (label: string, v: number, cls: string, approx = false) => (
    <div className="mc-vs-row">
      <span className="mc-vs-l">{label}</span>
      <span className="mc-vs-bar"><i className={cls} style={{ width: `${(100 * v) / top}%` }} /></span>
      <b className="mono">{approx ? "≈ " : ""}{powerText(v)}</b>
    </div>
  );
  return (
    <section className="mc-sec mc-vs">
      <div className="mc-h"><span>{name ?? what}</span><span className={`chip pw-rel t-${TONE[p.rel]}`}>{REL_TEXT[p.rel]}</span></div>
      {row("Suya", p.value, TONE[p.rel], p.approx)}
      {row("Tuya", p.mine, "own")}
      {p.worth ? <div className="mc-s">Sus naves{p.kind === "fuerza" ? "" : " y defensas"} valen {p.approx ? "unos " : ""}{worthText(p.worth)} de recursos.</div> : null}
    </section>
  );
}

export interface IntelStep { text: ReactNode; ok: boolean; need?: ReactNode }

/** Qué sabes ya y qué te falta (con la tecnología o el edificio que lo abre, que se puede tocar). */
export function IntelSteps({ steps, note }: { steps: IntelStep[]; note?: ReactNode }) {
  return (
    <section className="mc-sec">
      <div className="mc-h"><span>Lo que sabes</span><span className="mono">{steps.filter((s) => s.ok).length}/{steps.length}</span></div>
      <ul className="mc-intel">
        {steps.map((s, i) => (
          <li key={i} className={s.ok ? "ok" : ""}>
            {s.ok ? <Check size={14} aria-hidden /> : <Lock size={13} aria-hidden />}
            <span>{s.text}</span>
            {!s.ok && s.need && <span className="mc-need">{s.need}</span>}
          </li>
        ))}
      </ul>
      {note && <div className="mc-s">{note}</div>}
    </section>
  );
}

export function Progress({ value, from, to }: { value: number; from: ReactNode; to: ReactNode }) {
  return (
    <div className="mc-trip">
      <span>{from}</span>
      <span className="mc-trip-bar"><i style={{ width: `${Math.round(100 * Math.max(0, Math.min(1, value)))}%` }} /></span>
      <span>{to}</span>
    </div>
  );
}
