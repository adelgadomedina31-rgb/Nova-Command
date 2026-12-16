import { useEffect, useMemo, useState } from "react";
import { ROWS, SHIP_CLASSES, TERRAINS, defenseLayer, ORBITAL_LAYER, type BattleReport, type Row, type SideKey, type SideResult } from "@nova/engine";
import { compact, num } from "./format";
import { UnitIcon, unitIcon } from "./res";
import { unitName } from "./army";

type Counts = Record<string, number>;

/** Unidades de cada clase al empezar cada ronda (y al final). */
function timeline(side: SideResult, rounds: NonNullable<BattleReport["battle"]>["rounds"], key: SideKey): Counts[] {
  const start: Counts = {};
  // La reserva que nunca entró en combate se muestra aparte.
  for (const [id, c] of Object.entries(side.byClass)) start[id] = c.destroyed + c.disabled + c.lostInRetreat + c.survived - (side.idle?.[id] ?? 0);
  const out: Counts[] = [{ ...start }];
  let cur = { ...start };
  for (const r of rounds.slice(1)) {
    cur = { ...cur };
    for (const [id, n] of Object.entries(r.lost?.[key] ?? {})) cur[id] = Math.max(0, (cur[id] ?? 0) - n);
    out.push(cur);
  }
  return out;
}

/** Grupos de una columna: filas de la formación para las naves; órbita y superficie para las defensas. */
function groupsOf(side: SideResult): { title: string; ids: string[]; cls: string }[] {
  const all = (id: string) => { const c = side.byClass[id]!; return c.destroyed + c.disabled + c.lostInRetreat + c.survived; };
  const ids = Object.keys(side.byClass).filter((id) => all(id) > (side.idle?.[id] ?? 0));
  const mobile = ids.filter((id) => !SHIP_CLASSES[id]?.immobile);
  const fixed = ids.filter((id) => SHIP_CLASSES[id]?.immobile);
  const rowOf = (id: string): Row => side.rows?.[id] ?? (SHIP_CLASSES[id]?.combatant ? "linea" : "retaguardia");
  const out: { title: string; ids: string[]; cls: string }[] = [];
  for (const r of ["vanguardia", "linea", "retaguardia"] as Row[]) {
    const g = mobile.filter((id) => rowOf(id) === r);
    if (g.length > 0) out.push({ title: ROWS[r].name, ids: g, cls: `row-${r}` });
  }
  const orbit = fixed.filter((id) => defenseLayer(id) === ORBITAL_LAYER);
  const ground = fixed.filter((id) => defenseLayer(id) !== ORBITAL_LAYER);
  if (orbit.length > 0) out.push({ title: "Órbita", ids: orbit, cls: "row-orbit" });
  if (ground.length > 0) out.push({ title: "Superficie", ids: ground, cls: "row-ground" });
  return out;
}

/** Siglas para las unidades que aún no tienen arte. */
const abbr = (name: string) => {
  const w = name.replace(/\(.*?\)/g, "").trim().split(/\s+/).filter((x) => x.length > 2);
  if (w.length === 0) return name.slice(0, 2);
  return w.length === 1 ? w[0]!.slice(0, 2) : (w[0]![0]! + w[1]![0]!).toUpperCase();
};

/** Pseudoaleatorio estable para colocar los trazadores. */
const jitter = (a: number, b: number) => {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

function Column({ title, side, counts, lost, hp, mine }: { title: string; side: SideResult; counts: Counts; lost: Counts; hp: number; mine: boolean }) {
  return (
    <div className={`bv-col ${mine ? "mine" : "them"}`}>
      <div className="bv-colhead">
        <b>{title}</b>
        <div className="bv-hp"><span style={{ width: `${Math.max(0, Math.min(100, hp * 100))}%` }} /></div>
        <span className="small mono">{Math.round(hp * 100)} %</span>
      </div>
      {groupsOf(side).map((g) => (
        <div key={g.title} className={`bv-row ${g.cls}`}>
          <span className="bv-rowname">{g.title}</span>
          <div className="bv-units">
            {g.ids.map((id) => {
              const n = counts[id] ?? 0;
              const l = lost[id] ?? 0;
              return (
                <div key={id} className={`bv-unit ${n === 0 ? "gone" : ""} ${l > 0 ? "hit" : ""}`} title={unitName(id)}>
                  {unitIcon(id) ? <UnitIcon id={id} size={30} /> : <span className="bv-glyph">{abbr(unitName(id))}</span>}
                  <span className="bv-n mono">{num(n)}</span>
                  {l > 0 && <span className="bv-loss mono">−{l}</span>}
                </div>
              );
            })}
          </div>
        </div>
      ))}
      {side.idle && (
        <div className="bv-row row-reserve">
          <span className="bv-rowname">Reserva · no entró en combate</span>
          <div className="bv-units">
            {Object.entries(side.idle).map(([id, n]) => (
              <div key={id} className="bv-unit idle" title={`${unitName(id)}: esperó atracada; la flota defensora aguantó`}>
                {unitIcon(id) ? <UnitIcon id={id} size={30} /> : <span className="bv-glyph">{abbr(unitName(id))}</span>}
                <span className="bv-n mono">{num(n)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Visor de batalla: la batalla ronda a ronda, con trazadores, explosiones y fases. */
export function BattleViewer({ report }: { report: BattleReport }) {
  const b = report.battle!;
  const meKey: SideKey = report.playerSide === "defensor" ? "defensor" : "atacante";
  const themKey: SideKey = meKey === "atacante" ? "defensor" : "atacante";
  const tl = useMemo(() => ({ atacante: timeline(b.atacante, b.rounds, "atacante"), defensor: timeline(b.defensor, b.rounds, "defensor") }), [b]);
  const last = b.rounds.length - 1;
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  useEffect(() => {
    setStep(0);
    setPlaying(false);
  }, [report.id]);
  useEffect(() => {
    if (!playing) return;
    if (step >= last) {
      setPlaying(false);
      return;
    }
    const t = setTimeout(() => setStep((s) => Math.min(last, s + 1)), 1500 / speed);
    return () => clearTimeout(t);
  }, [playing, step, last, speed]);
  const r = b.rounds[step]!;
  const pts = (k: SideKey) => (b.rounds[0]![k].points > 0 ? r[k].points / b.rounds[0]![k].points : 0);
  const tracers = (from: SideKey) => {
    const shots = r.fire?.[from].shots ?? 0;
    const n = shots <= 0 ? 0 : Math.min(26, 3 + Math.round(Math.log2(1 + shots) * 2));
    return Array.from({ length: n }, (_, i) => ({ i, top: 8 + jitter(step * 7 + i, from === "atacante" ? 1 : 2) * 84, delay: jitter(i, step) * 0.9 }));
  };
  const lostMe = r.lost?.[meKey] ?? {};
  const lostThem = r.lost?.[themKey] ?? {};
  // Sin playerSide es una batalla entre NPC: cada bando lleva su nombre y ninguno es "tus fuerzas".
  const npc = !report.playerSide;
  const meLeft = npc || report.playerSide === "atacante";
  const title = (k: SideKey) => (npc ? b.names?.[k] ?? (k === "atacante" ? "Atacante" : "Defensor") : k === meKey ? "Tus fuerzas" : "Enemigo");
  const fireTitle = (k: SideKey) => (npc ? `Fuego de ${title(k)}` : k === meKey ? "Tu fuego" : "Fuego enemigo");
  const finished = step === last;
  return (
    <div className={`bviewer ${npc ? "npc" : ""}`}>
      <div className="bv-top">
        <div className="bv-phase">
          <span className="bv-round mono">{step === 0 ? "INICIO" : `RONDA ${r.round}`}</span>
          <span>{step === 0 ? "Las flotas se avistan" : r.phase ?? "Combate"}</span>
          {b.terrainId && TERRAINS[b.terrainId] && <span className={`chip terrain t-${b.terrainId}`}>{TERRAINS[b.terrainId]!.name}</span>}
        </div>
        <div className="bv-ctrl">
          <button className="btn small" onClick={() => setStep(0)} aria-label="Al inicio">⏮</button>
          <button className="btn small" onClick={() => setStep((s) => Math.max(0, s - 1))} aria-label="Ronda anterior">◀</button>
          <button className="btn small pri" onClick={() => { if (finished) setStep(0); setPlaying((p) => !p); }}>{playing ? "⏸ Pausa" : finished ? "↻ Repetir" : "▶ Reproducir"}</button>
          <button className="btn small" onClick={() => setStep((s) => Math.min(last, s + 1))} aria-label="Ronda siguiente">▶</button>
          <button className="btn small ghost" onClick={() => setSpeed((v) => (v >= 4 ? 1 : v * 2))}>×{speed}</button>
        </div>
      </div>
      <div className="bv-progress">
        {b.rounds.map((x, i) => (
          <button key={i} className={`bv-tick ${i <= step ? "on" : ""} ${x.phase?.startsWith("Aproximación") ? "ap" : ""}`} onClick={() => setStep(i)} title={i === 0 ? "Inicio" : `Ronda ${x.round}${x.phase ? ` · ${x.phase}` : ""}`} />
        ))}
      </div>
      <div className="bv-field" key={step}>
        <Column title={title(meLeft ? meKey : themKey)} side={meLeft ? b[meKey] : b[themKey]} counts={tl[meLeft ? meKey : themKey][step]!} lost={meLeft ? lostMe : lostThem} hp={pts(meLeft ? meKey : themKey)} mine={meLeft} />
        <div className="bv-space" aria-hidden>
          {step > 0 && tracers("atacante").map((t) => <i key={`a${t.i}`} className={`tracer ${meLeft ? "ltr mine" : "ltr them"}`} style={{ top: `${t.top}%`, animationDelay: `${t.delay}s` }} />)}
          {step > 0 && tracers("defensor").map((t) => <i key={`d${t.i}`} className={`tracer ${meLeft ? "rtl them" : "rtl mine"}`} style={{ top: `${t.top}%`, animationDelay: `${t.delay}s` }} />)}
          {step > 0 && ((r.intercepted?.atacante ?? 0) + (r.intercepted?.defensor ?? 0)) > 0 && <span className="bv-flak">✶ defensa de punto</span>}
        </div>
        <Column title={title(meLeft ? themKey : meKey)} side={meLeft ? b[themKey] : b[meKey]} counts={tl[meLeft ? themKey : meKey][step]!} lost={meLeft ? lostThem : lostMe} hp={pts(meLeft ? themKey : meKey)} mine={!meLeft} />
      </div>
      {step > 0 && r.fire && (
        <div className="bv-stats">
          {([meKey, themKey] as SideKey[]).map((k) => (
            <div key={k} className={k === meKey ? "mine" : "them"}>
              <b>{fireTitle(k)}</b>
              <span className="mono">{num(r.fire![k].hits)} / {num(r.fire![k].shots)} impactos · {compact(r.fire![k].damage)} daño</span>
              {(r.intercepted?.[k] ?? 0) > 0 && <span className="small">✶ {num(r.intercepted![k])} misiles derribados</span>}
              {((r.repaired?.[k]?.hull ?? 0) + (r.repaired?.[k]?.shield ?? 0)) > 0 && (
                <span className="small">✚ {compact(r.repaired![k].hull)} casco · {compact(r.repaired![k].shield)} escudo</span>
              )}
              <span className="small muted">Moral {Math.round(r[k].morale)}</span>
            </div>
          ))}
        </div>
      )}
      {finished && <div className={`bv-result ${report.outcome}`}>{b.reason}</div>}
    </div>
  );
}
