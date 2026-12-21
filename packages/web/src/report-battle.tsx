/**
 * Informe de batalla: resumen para todos (veredicto, por qué, cómo quedaron las
 * flotas, cara a cara y momentos clave) y el informe detallado para quien quiera
 * los números. Los cálculos están en report-summary.ts.
 */
import { Fragment, useState, type ReactNode } from "react";
import { FAMILIES, ITEM_NAMES, type BattleReport, type SideResult, type WeaponFamily } from "@nova/engine";
import { compact, num } from "./format";
import { unitName } from "./army";
import { SquadronReport } from "./squadrons";
import {
  CAT_NAMES, battleSummary, catCount, roundLosses,
  type BattleSummary, type CatTally, type ClassTally, type FleetTally, type SideTally, type Tally, type VersusRow,
} from "./report-summary";

/** Texto con **negritas**. */
export function Rich({ text }: { text: string }) {
  const parts = text.split("**");
  return <>{parts.map((p, i) => (i % 2 === 1 ? <b key={i}>{p}</b> : <Fragment key={i}>{p}</Fragment>))}</>;
}

const pct = (x: number) => `${Math.round(x * 100)} %`;
const fmt = (v: number, f: VersusRow["fmt"]) => (f === "pct" ? pct(v) : f === "big" ? compact(v) : num(v));

/** Peso de una unidad (1–5 rayas): cuánto vale frente a un caza. Un titán pesa 5, un caza 1. */
export function weightTier(value: number): number {
  if (value <= 0) return 0;
  return Math.max(1, Math.min(5, Math.floor(1 + Math.log(value / 4) / Math.log(4.2))));
}
function Weight({ value }: { value: number }) {
  const t = weightTier(value);
  if (t === 0) return null;
  return (
    <span className="rb-weight" title={`Peso por unidad: ${t} de 5 (lo que cuesta construir una)`} aria-label={`Peso ${t} de 5`}>
      {[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= t ? "on" : ""} style={{ height: 4 + i * 2 }} />)}
    </span>
  );
}

function TurretIcon() {
  return (
    <svg className="rb-turret" width="18" height="18" viewBox="0 0 14 14" fill="currentColor" aria-hidden>
      <path d="M1 13h12v-2H1Z" /><path d="M3 11a4 4 0 0 1 8 0Z" /><path d="M6.5 7.5 12.5 3.2l.8 1.1-6 4.3Z" />
    </svg>
  );
}

/** Barra de una fila: en pie, fuera de combate y destruidas, en proporción. */
function StateBar({ t, side }: { t: Tally; side: "me" | "them" }) {
  const w = (x: number) => `${t.total > 0 ? (100 * x) / t.total : 0}%`;
  return (
    <div className="rb-state" aria-hidden>
      <span className={`alive ${side}`} style={{ width: w(t.alive) }} />
      <span className="out" style={{ width: w(t.out) }} />
      <span className="lost" style={{ width: w(t.lost) }} />
    </div>
  );
}

/**
 * Barra de valor del bando: cada clase ocupa lo que vale (no cuántas naves son),
 * así 300 cazas perdidos no tapan a un titán. Dentro, lo que sigue en pie y lo que cayó.
 */
function ValueStrip({ cats, total, side }: { cats: CatTally[]; total: number; side: "me" | "them" }) {
  if (total <= 0) return null;
  return (
    <div className="rb-strip-wrap">
      <div className="rb-strip">
        {cats.filter((c) => c.value > 0).map((c) => {
          const share = c.value / total;
          const left = c.value > 0 ? (c.value - c.valueLost) / c.value : 0;
          return (
            <div key={c.cat} className="rb-seg" style={{ flexGrow: share }} title={`${CAT_NAMES[c.cat].many}: ${pct(share)} del valor · queda ${pct(left)}`}>
              <span className={`fill ${side}`} style={{ width: `${left * 100}%` }} />
              {share >= 0.09 && <em>{CAT_NAMES[c.cat].many}</em>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ClassRow({ c, side }: { c: ClassTally; side: "me" | "them" }) {
  return (
    <div className="rb-row sub">
      <span className="rb-name">{unitName(c.id)}</span>
      <span className="mono rb-count">{num(c.alive)}<span className="muted"> / {num(c.total)}</span></span>
      <StateBar t={c} side={side} />
      <span className="mono rb-loss">{c.lost + c.out > 0 ? <span className="bad">−{num(c.lost + c.out)}</span> : <span className="muted">—</span>}</span>
    </div>
  );
}

function CatRow({ c, total, side }: { c: CatTally; total: number; side: "me" | "them" }) {
  const [open, setOpen] = useState(false);
  const perUnit = c.total > 0 ? c.value / c.total : 0;
  const lossShare = total > 0 ? c.valueLost / total : 0;
  const many = c.classes.length > 1;
  const name = many ? CAT_NAMES[c.cat].many : unitName(c.classes[0]!.id);
  return (
    <>
      <button className="rb-row cat" onClick={() => many && setOpen(!open)} aria-expanded={many ? open : undefined} title={many ? "Ver cada clase" : CAT_NAMES[c.cat].many}>
        <span className="rb-name">{many ? <span className={`rb-caret ${open ? "open" : ""}`} aria-hidden>›</span> : <span className="rb-caret" aria-hidden />}{name}<Weight value={perUnit} /></span>
        <span className="mono rb-count">{num(c.alive)}<span className="muted"> / {num(c.total)}</span></span>
        <StateBar t={c} side={side} />
        <span className="mono rb-loss">
          {c.lost + c.out > 0 ? <><span className="bad">−{num(c.lost + c.out)}</span> <span className="muted">· {lossShare >= 0.005 ? pct(lossShare) : "<1 %"} del valor</span></> : <span className="good">sin bajas</span>}
        </span>
      </button>
      {open && c.classes.map((x) => <ClassRow key={x.id} c={x} side={side} />)}
    </>
  );
}

function FleetRow({ f, side }: { f: FleetTally; side: "me" | "them" }) {
  const role = [
    f.dealt ? `hizo ${compact(f.dealt)} de daño` : "",
    f.screened ? `cubrió ${compact(f.screened)}` : "",
    f.flankedFrom != null ? `flanqueó desde la ronda ${f.flankedFrom}` : "",
  ].filter(Boolean).join(" · ");
  return (
    <div className="rb-row cat static" title={role || undefined}>
      <span className="rb-name">{f.name}{role && <span className="small muted"> · {role}</span>}</span>
      <span className="mono rb-count">{num(f.alive)}<span className="muted"> / {num(f.total)}</span></span>
      <StateBar t={f} side={side} />
      <span className="mono rb-loss">{f.value > 0 ? <span className={f.valueLost / f.value >= 0.5 ? "bad" : "muted"}>pierde {pct(f.valueLost / f.value)} del valor</span> : ""}</span>
    </div>
  );
}

function SideBox({ title, t, side, defenses }: { title: string; t: SideTally; side: "me" | "them"; defenses?: boolean }) {
  const [by, setBy] = useState<"clase" | "flota">("clase");
  const cats = defenses ? t.defenses : t.ships;
  const tot = defenses ? t.defenseTotal : t.shipTotal;
  if (cats.length === 0) return null;
  const left = tot.value > 0 ? (tot.value - tot.valueLost) / tot.value : 0;
  return (
    <div className={`rb-box ${side}`}>
      <div className="rb-boxhead">
        <h3>{defenses && <TurretIcon />}{title}</h3>
        <span className="mono">{num(tot.alive)} de {num(tot.total)} en pie</span>
      </div>
      <div className="rb-boxsub small">
        <span>Queda el <b className={`mono ${side}`}>{pct(left)}</b> del valor</span>
        {!defenses && t.fleets.length > 1 && (
          <span className="rb-toggle" role="group" aria-label="Agrupar">
            <button className={by === "clase" ? "on" : ""} onClick={() => setBy("clase")}>Por clase</button>
            <button className={by === "flota" ? "on" : ""} onClick={() => setBy("flota")}>Por flota ({t.fleets.length})</button>
          </span>
        )}
      </div>
      <ValueStrip cats={cats} total={tot.value} side={side} />
      <div className="rb-rows">
        <div className="rb-row head small"><span>{by === "flota" ? "Flota" : "Clase"}</span><span>En pie</span><span /><span>Bajas</span></div>
        {by === "flota" && !defenses
          ? t.fleets.map((f) => <FleetRow key={f.name} f={f} side={side} />)
          : cats.map((c) => <CatRow key={c.cat} c={c} total={tot.value} side={side} />)}
      </div>
      {!defenses && t.idle > 0 && <div className="rb-idle small">Reserva: {num(t.idle)} {t.idle === 1 ? "unidad esperó" : "unidades esperaron"} atracadas y no entraron en combate.</div>}
    </div>
  );
}

function Legend() {
  return (
    <div className="rb-legend small">
      <span><i className="sw me" />tuyas en pie</span>
      <span><i className="sw them" />enemigas en pie</span>
      <span><i className="sw out" />fuera de combate (vuelven dañadas)</span>
      <span><i className="sw lost" />destruidas</span>
      <span><span className="rb-weight demo">{[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= 3 ? "on" : ""} style={{ height: 4 + i * 2 }} />)}</span>peso de cada nave</span>
      <span className="muted">La barra grande reparte el valor de la flota por clases: lo que más vale ocupa más.</span>
    </div>
  );
}

function Versus({ s }: { s: BattleSummary }) {
  return (
    <section className="rb-card rb-versus">
      <div className="rb-vhead"><b className="me">{s.meName}</b><h2>Cara a cara</h2><b className="them">{s.themName}</b></div>
      {s.versus.map((v) => {
        const m = Math.max(v.me, v.them, 1e-9);
        return (
          <div key={v.label} className="rb-vrow">
            <span className="mono me">{fmt(v.me, v.fmt)}</span>
            <div className="rb-vbar left"><span className={v.me >= v.them ? "win" : ""} style={{ width: `${(100 * v.me) / m}%` }} /></div>
            <span className="rb-vlabel">{v.label}</span>
            <div className="rb-vbar right"><span className={v.them >= v.me ? "win" : ""} style={{ width: `${(100 * v.them) / m}%` }} /></div>
            <span className="mono them">{fmt(v.them, v.fmt)}</span>
          </div>
        );
      })}
    </section>
  );
}

export interface DebrisInfo { debris: { ferrita: number; silicio: number }; left: { ferrita: number; silicio: number } | null; where?: string; onRecycle?: () => void }

export function BattleSummaryView({ report: r, kind, when, debris, chips = [] }: { report: BattleReport; kind: string; when: string; debris?: DebrisInfo; chips?: string[] }) {
  const s = battleSummary(r);
  if (!s) return null;
  const won = s.outcome === "victoria";
  const lost = s.outcome === "derrota";
  const totalDebris = debris ? debris.debris.ferrita + debris.debris.silicio : 0;
  // Fase 8: los cascos hundidos dejan también bienes industriales que recogen los recicladores.
  const goodsLine = Object.entries(r.battle?.debrisGoods ?? {}).filter(([, q]) => (q ?? 0) >= 1)
    .map(([id, q]) => `${compact(q!)} ${ITEM_NAMES[id as keyof typeof ITEM_NAMES].toLowerCase()}`).join(" · ");
  const shipCards: [string, ReactNode, string, string][] = [
    [s.npc ? `Bajas de ${s.meName}` : "Unidades perdidas", <>{num(s.me.lost + s.me.out)} <small>de {num(s.me.total)}</small></>, s.me.out > 0 ? `${num(s.me.out)} fuera de combate, vuelven dañadas` : "contando naves y defensas", "bad"],
    [s.npc ? `Bajas de ${s.themName}` : "Enemigos abatidos", <>{num(s.them.lost + s.them.out)} <small>de {num(s.them.total)}</small></>, `les queda el ${pct(s.them.value > 0 ? 1 - s.them.valueLost / s.them.value : 0)} del valor`, "good"],
    [s.npc ? `Valor que le queda a ${s.meName}` : "Valor que te queda", pct(s.me.value > 0 ? 1 - s.me.valueLost / s.me.value : 0), "de lo que costó tu flota al empezar", s.me.valueLost / Math.max(1, s.me.value) > 0.5 ? "bad" : "acc"],
  ];
  return (
    <div className="rb">
      <section className={`rb-hero ${won ? "win" : lost ? "loss" : "draw"}`}>
        <div className="rb-hero-ico" aria-hidden>
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            {won ? <path d="M5 19 19 5M15 5h4v4M9 19H5v-4M14.5 14.5 19 19M5 5l4.5 4.5" /> : lost ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M5 9h14M5 15h14" />}
          </svg>
        </div>
        <div className="rb-hero-body">
          <div className="lbl">{kind} · {when}{s.terrain ? ` · ${s.terrain.toLowerCase()}` : ""}</div>
          <div className="rb-verdict">
            <h2>{won ? "Victoria" : lost ? "Derrota" : "Empate"}{s.npc ? ` de ${won ? s.meName : lost ? s.themName : "nadie"}` : ""}</h2>
            {s.tag && <span className="rb-tag">{s.tag}</span>}
          </div>
          <p><Rich text={s.sentence} /></p>
          <div className="rb-chips">
            <span>{s.rounds} {s.rounds === 1 ? "ronda" : "rondas"}</span>
            {chips.map((c) => <span key={c}>{c}</span>)}
          </div>
        </div>
      </section>

      {s.reasons.length > 0 && (
        <section className="rb-card">
          <h2>{s.reasonsTitle}</h2>
          <div className="rb-reasons">
            {s.reasons.map((x) => (
              <div key={x.title} className={`rb-reason ${x.tone}`}>
                <span className="rb-dot" aria-hidden>{x.tone === "good" ? "✓" : "✕"}</span>
                <div><b>{x.title}</b><span>{x.text}</span></div>
              </div>
            ))}
          </div>
          {s.advice && (
            <div className="rb-advice">
              <span aria-hidden>⚠</span>
              <div><b>{s.advice.title}</b><span><Rich text={s.advice.text} /></span></div>
            </div>
          )}
        </section>
      )}

      <div className="rb-cards">
        {shipCards.map(([l, v, sub, tone]) => (
          <div key={l} className="rb-stat"><span className="small muted">{l}</span><b className={`mono ${tone}`}>{v}</b><span className="small">{sub}</span></div>
        ))}
        <div className="rb-stat">
          <span className="small muted">Escombros</span>
          <b className="mono gold">{totalDebris > 0 ? compact(totalDebris) : "—"}</b>
          <span className="small">{debris && totalDebris > 0 ? `${compact(debris.debris.ferrita)} ferrita · ${compact(debris.debris.silicio)} silicio` : "no quedaron restos"}</span>
          {goodsLine && <span className="small">+ {goodsLine}</span>}
          {debris && totalDebris > 0 && (debris.onRecycle && debris.left
            ? <button className="btn small pri" onClick={debris.onRecycle}>Reciclar</button>
            : <span className="small muted">{debris.where ?? "Ya se recogieron"}</span>)}
        </div>
      </div>

      <section className="rb-forces">
        <h2>Cómo quedaron las flotas</h2>
        <Legend />
        <div className={`rb-boxes n${1 + 1 + (s.them.defenses.length > 0 ? 1 : 0) + (s.me.defenses.length > 0 ? 1 : 0)}`}>
          <SideBox title={s.npc ? s.meName : "Tus naves"} t={s.me} side="me" />
          {s.me.defenses.length > 0 && <SideBox title={s.npc ? `Defensas de ${s.meName}` : "Tus defensas planetarias"} t={s.me} side="me" defenses />}
          <SideBox title={s.npc ? s.themName : `Naves de ${s.themName}`} t={s.them} side="them" />
          {s.them.defenses.length > 0 && <SideBox title="Defensas planetarias" t={s.them} side="them" defenses />}
        </div>
      </section>

      <Versus s={s} />

      {!s.npc && r.battle && <SquadronReport side={r.battle[s.meKey]} fleetNames={r.fleetNames} />}

      <section className="rb-card">
        <h2>Momentos clave</h2>
        <ol className="rb-moments">
          {s.moments.map((m) => <li key={m.label + m.text} className={m.tone}><span className="mono">{m.label}</span><span>{m.text}</span></li>)}
        </ol>
      </section>
    </div>
  );
}

/* ───────────── Informe detallado ───────────── */

const TABS = [["rondas", "Rondas"], ["armas", "Armas"], ["apoyo", "Defensa y apoyo"], ["bajas", "Bajas por clase"]] as const;
type Tab = (typeof TABS)[number][0];

function ForceChart({ r, meKey, themKey }: { r: BattleReport; meKey: "atacante" | "defensor"; themKey: "atacante" | "defensor" }) {
  const rounds = r.battle!.rounds;
  if (rounds.length < 2) return null;
  const W = 900;
  const H = 230;
  const pad = 38;
  const mx = Math.max(...rounds.map((x) => Math.max(x[meKey].points, x[themKey].points)), 1) * 1.08;
  const X = (i: number) => pad + (i * (W - pad - 14)) / (rounds.length - 1);
  const Y = (v: number) => 12 + (H - 42) * (1 - v / mx);
  const line = (k: "atacante" | "defensor") => rounds.map((x, i) => `${X(i).toFixed(1)},${Y(x[k].points).toFixed(1)}`).join(" ");
  const reg = r.battle!.regroupedAfter;
  const apr = rounds.filter((x) => /aproximaci/i.test(x.phase ?? "")).map((x) => x.round);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(mx * f));
  return (
    <svg className="rb-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Fuerza de combate de cada bando ronda a ronda">
      {apr.length > 0 && <><rect x={X(0)} y={6} width={X(Math.max(...apr)) - X(0)} height={H - 36} className="band apr" /><text x={X(0) + 6} y={20} className="bandtxt">Aproximación</text></>}
      {reg != null && <><rect x={X(reg)} y={6} width={X(rounds.length - 1) - X(reg)} height={H - 36} className="band muerte" /><text x={(X(reg) + X(rounds.length - 1)) / 2} y={20} textAnchor="middle" className="bandtxt muerte">¡A muerte!</text></>}
      {ticks.map((v) => <g key={v}><line x1={pad} x2={W - 14} y1={Y(v)} y2={Y(v)} className="grid" /><text x={pad - 6} y={Y(v) + 4} textAnchor="end" className="tick">{compact(v)}</text></g>)}
      {rounds.map((x, i) => <text key={i} x={X(i)} y={H - 10} textAnchor="middle" className="tick">{i === 0 ? "Ini" : x.round}</text>)}
      <polyline points={line(themKey)} className="ln them" />
      <polyline points={line(meKey)} className="ln me" />
      {rounds.map((x, i) => <circle key={`a${i}`} cx={X(i)} cy={Y(x[themKey].points)} r={3.5} className="pt them" />)}
      {rounds.map((x, i) => <circle key={`b${i}`} cx={X(i)} cy={Y(x[meKey].points)} r={3.5} className="pt me" />)}
    </svg>
  );
}

function LossChips({ lost }: { lost?: Record<string, number> }) {
  const l = roundLosses(lost);
  if (l.length === 0) return <span className="muted">—</span>;
  return <span className="rb-losschips">{l.map((x) => <span key={x.cat}>{catCount(x.cat, x.n)}</span>)}</span>;
}

function FireBars({ side, title, cls }: { side: SideResult; title: string; cls: "me" | "them" }) {
  const rows = (Object.entries(side.fire ?? {}) as [WeaponFamily, NonNullable<SideResult["fire"]>[WeaponFamily]][]).filter(([, f]) => f && f.shots > 0);
  if (rows.length === 0) return <div><h3 className={cls}>{title}</h3><div className="small muted">No disparó.</div></div>;
  const mx = Math.max(...rows.map(([, f]) => f!.shield + f!.hull), 1);
  return (
    <div className="rb-fire">
      <h3 className={cls}>{title}</h3>
      {rows.sort((a, b) => b[1]!.shield + b[1]!.hull - (a[1]!.shield + a[1]!.hull)).map(([fam, f]) => {
        const t = f!.shield + f!.hull;
        return (
          <div key={fam} className="rb-fire-row">
            <div className="small"><span>{FAMILIES[fam]?.name ?? fam}</span><span className="mono muted">{compact(t)} daño · {pct(f!.hits / f!.shots)} acierto · {num(f!.shots)} disparos</span></div>
            <div className="rb-firebar"><span className={cls} style={{ width: `${(100 * t) / mx}%` }}><i style={{ width: `${t > 0 ? (100 * f!.shield) / t : 0}%` }} /></span></div>
          </div>
        );
      })}
      <div className="small muted">Parte clara: daño a escudos. Parte fuerte: daño al casco (el que hunde naves).</div>
    </div>
  );
}

function Tile({ label, a, b, text }: { label: string; a: string; b: string; text: string }) {
  return <div className="rb-tile"><span className="small muted">{label}</span><div className="mono"><b className="me">{a}</b> <small>vs</small> <b className="them">{b}</b></div><span className="small">{text}</span></div>;
}

/** Informe detallado: rondas, armas, apoyo y bajas por unidad. `extra` va en Defensa y apoyo; `losses` en Bajas. */
export function BattleDetails({ report: r, extra, losses, notes }: { report: BattleReport; extra?: ReactNode; losses?: ReactNode; notes?: ReactNode }) {
  const [tab, setTab] = useState<Tab>("rondas");
  const b = r.battle!;
  const meKey = r.playerSide === "defensor" ? "defensor" : "atacante";
  const themKey = meKey === "atacante" ? "defensor" : "atacante";
  const A = b[meKey];
  const B = b[themKey];
  const npc = !r.playerSide;
  const meT = npc ? b.names?.[meKey] ?? "Atacante" : "Tú";
  const themT = b.names?.[themKey] ?? "Enemigo";
  const subs = (s: SideResult) => Object.values(s.subsystems ?? {}).reduce((a, x) => a + x.motores + x.armas + x.escudos, 0);
  return (
    <div className="rb-details">
      <div className="rb-tabs" role="tablist">
        {TABS.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>{label}</button>)}
      </div>
      {notes}
      {tab === "rondas" && (
        <div className="rb-card flat">
          <div className="rb-chartlegend small"><span><i className="me" />{meT}</span><span><i className="them" />{themT}</span><span className="muted">Fuerza de combate al terminar cada ronda</span></div>
          <ForceChart r={r} meKey={meKey} themKey={themKey} />
          <div className="tblwrap">
            <table className="tbl rounds rb-rtable">
              <thead><tr><th>Ronda</th><th>{meT}</th><th>Cayeron</th><th>{themT}</th><th>Cayeron</th><th>Puntería</th><th>Moral</th></tr></thead>
              <tbody>
                {b.rounds.slice(1).map((x) => (
                  <tr key={x.round}>
                    <td className="nowrap">{x.round}{x.phase && <div className="small muted">{x.phase}</div>}</td>
                    <td className="mono">{num(x[meKey].ships)}</td>
                    <td className="small"><LossChips lost={x.lost?.[meKey]} /></td>
                    <td className="mono">{num(x[themKey].ships)}</td>
                    <td className="small"><LossChips lost={x.lost?.[themKey]} /></td>
                    <td className="mono nowrap small">{x.fire ? `${pct(x.fire[meKey].hits / Math.max(1, x.fire[meKey].shots))} · ${pct(x.fire[themKey].hits / Math.max(1, x.fire[themKey].shots))}` : "—"}</td>
                    <td className="mono nowrap small">{Math.round(x[meKey].morale)} · {Math.round(x[themKey].morale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {tab === "armas" && (
        <div className="rb-card flat rb-two">
          <FireBars side={A} title={npc ? `Fuego de ${meT}` : "Tu fuego"} cls="me" />
          <FireBars side={B} title={`Fuego de ${themT}`} cls="them" />
        </div>
      )}
      {tab === "apoyo" && (
        <div className="rb-card flat">
          <div className="rb-tiles">
            <Tile label="Misiles derribados" a={compact(A.intercepted ?? 0)} b={compact(B.intercepted ?? 0)} text={`${npc ? meT : "Tu"} defensa de punto paró el ${pct((A.intercepted ?? 0) / Math.max(1, A.missilesFaced ?? 0))} de los misiles que ${npc ? "recibió" : "te lanzaron"}.`} />
            <Tile label="Casco reparado" a={compact(A.repaired?.hull ?? 0)} b={compact(B.repaired?.hull ?? 0)} text="Lo que recuperaron las naves de reparación durante la batalla." />
            <Tile label="Escudo proyectado" a={compact(A.repaired?.shield ?? 0)} b={compact(B.repaired?.shield ?? 0)} text="Escudo extra puesto sobre naves dañadas." />
            <Tile label="Subsistemas dañados" a={num(subs(A))} b={num(subs(B))} text="Motores, armas o escudos tocados en las naves grandes." />
          </div>
          {extra}
        </div>
      )}
      {tab === "bajas" && <div className="rb-card flat">{losses}</div>}
    </div>
  );
}
