import { useEffect, useMemo, useState } from "react";
import { FAMILIES, ROWS, SHIP_CLASSES, TERRAINS, defenseLayer, ORBITAL_LAYER, type BattleReport, type Row, type SideKey, type SideResult, type Terrain, type WeaponFamily } from "@nova/engine";
import { FAMILY_COLOR } from "./ammo-ui";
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

/** Fase 10: qué cambia el terreno en la batalla, en frases cortas. */
export function terrainEffects(t: Terrain): string[] {
  const out: string[] = [];
  if (Number.isFinite(t.frontage)) out.push(`frente estrecho: como mucho ${t.frontage} puntos de nave en primera línea`);
  if (t.defenderCover > 0) out.push(`el defensor se cubre (−${Math.round(t.defenderCover * 100)} % de daño recibido)`);
  if (t.sharedCover > 0) out.push(`cobertura para todos (−${Math.round(t.sharedCover * 100)} % de daño)`);
  if (t.accuracyMod !== 0) out.push(`puntería ${t.accuracyMod > 0 ? "+" : "−"}${Math.round(Math.abs(t.accuracyMod) * 100)} %`);
  if (t.heavyAccuracyMod) out.push(`armas pesadas y torpedos ×${(1 + t.heavyAccuracyMod).toFixed(2).replace(".", ",")} de puntería`);
  if (t.shieldMod !== 1) out.push(`escudos al ${Math.round(t.shieldMod * 100)} %`);
  if (t.guidedRecover) out.push("los misiles guiados recuperan parte de la puntería");
  if (t.xlPerFrontage) out.push(`cabe una nave XL por cada ${t.xlPerFrontage} puntos de frente`);
  if (t.allowsAmbush) out.push("se puede emboscar");
  if (t.cellCost && t.cellCost !== 1) out.push(`las armas de energía gastan ×${String(t.cellCost).replace(".", ",")} células`);
  return out.length > 0 ? out : ["sin efectos: combate limpio"];
}

type FireRow = NonNullable<NonNullable<BattleReport["battle"]>["rounds"][number]["fire"]>[SideKey];

/** Fase 10: el daño de una ronda (o acumulado) repartido entre escudo y casco y por familia de armas. */
function DamageSplit({ f, title, mine }: { f: FireRow; title: string; mine: boolean }) {
  const dmg = f.damage;
  const sh = f.shield ?? 0;
  const hu = f.hull ?? 0;
  const fams = (Object.entries(f.byFamily ?? {}) as [WeaponFamily, number][]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const hit = f.shots > 0 ? Math.round((100 * f.hits) / f.shots) : 0;
  return (
    <div className={`bv-dmg ${mine ? "mine" : "them"}`}>
      <div className="bv-dmg-head"><b>{title}</b><span className="mono">{compact(dmg)} daño · {hit} % acierto</span></div>
      {sh + hu > 0 && (
        <div className="bv-split" title={`Escudo ${compact(sh)} · casco ${compact(hu)}`}>
          <span className="sh" style={{ width: `${(100 * sh) / (sh + hu)}%` }} />
          <span className="hu" style={{ width: `${(100 * hu) / (sh + hu)}%` }} />
        </div>
      )}
      {sh + hu > 0 && <div className="small muted bv-split-lbl"><span>▮ escudo {compact(sh)}</span><span>▮ casco {compact(hu)}</span></div>}
      {fams.length > 0 && (
        <div className="bv-fams">
          {fams.map(([fam, n]) => (
            <span key={fam} className="bv-fam" style={{ ["--c" as string]: FAMILY_COLOR[fam] ?? "#9fb0cf" }}>
              <i style={{ width: `${Math.max(4, (100 * n) / Math.max(1, dmg))}%` }} />
              <span>{FAMILIES[fam].name}</span><span className="mono">{Math.round((100 * n) / Math.max(1, dmg))} %</span>
            </span>
          ))}
        </div>
      )}
      {dmg <= 0 && <div className="small muted">Sin daño esta ronda.</div>}
    </div>
  );
}

/** Suma el fuego de las rondas hasta `step` (incluida). */
function sumFire(rounds: NonNullable<BattleReport["battle"]>["rounds"], step: number, k: SideKey): FireRow {
  const out: FireRow = { shots: 0, hits: 0, damage: 0, shield: 0, hull: 0, byFamily: {} };
  for (const r of rounds.slice(1, step + 1)) {
    const f = r.fire?.[k];
    if (!f) continue;
    out.shots += f.shots; out.hits += f.hits; out.damage += f.damage;
    out.shield! += f.shield ?? 0; out.hull! += f.hull ?? 0;
    for (const [fam, n] of Object.entries(f.byFamily ?? {}) as [WeaponFamily, number][]) out.byFamily![fam] = (out.byFamily![fam] ?? 0) + n;
  }
  return out;
}

/** Fase 10: armas de toda la batalla (acierto, daño a escudo y casco) y munición gastada. */
function WeaponsTable({ side, title }: { side: SideResult; title: string }) {
  const rows = (Object.entries(side.fire ?? {}) as [WeaponFamily, NonNullable<SideResult["fire"]>[WeaponFamily]][]).filter(([, v]) => v && v.shots > 0)
    .sort((a, b) => (b[1]!.shield + b[1]!.hull) - (a[1]!.shield + a[1]!.hull));
  if (rows.length === 0) return null;
  const used = side.supplyUsed;
  return (
    <div className="bv-wtab">
      <div className="lbl">{title}</div>
      <table className="mono small">
        <thead><tr><th></th><th>Disparos</th><th>Acierto</th><th>A escudo</th><th>A casco</th></tr></thead>
        <tbody>
          {rows.map(([fam, v]) => (
            <tr key={fam}>
              <td><span className="fam-dot" style={{ background: FAMILY_COLOR[fam] ?? "#9fb0cf" }} />{FAMILIES[fam].name}</td>
              <td>{num(v!.shots)}</td>
              <td>{Math.round((100 * v!.hits) / Math.max(1, v!.shots))} %</td>
              <td>{compact(v!.shield)}</td>
              <td>{compact(v!.hull)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {used && (used.proyectil + used.misil + used.celda > 0 || (side.specialUsed ?? 0) > 0) && (
        <div className="small muted">Munición gastada: {num(used.proyectil)} proyectiles · {num(used.misil)} misiles · {num(used.celda)} células{(side.specialUsed ?? 0) > 0 ? ` · ${num(side.specialUsed!)} especiales` : ""}</div>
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
  const [cumulative, setCumulative] = useState(false);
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
      {b.terrainId && TERRAINS[b.terrainId] && (
        <div className="bv-terrain small"><b>{TERRAINS[b.terrainId]!.name}:</b> {terrainEffects(TERRAINS[b.terrainId]!).join(" · ")}</div>
      )}
      <div className={`bv-field bg-${b.terrainId ?? "abierto"}`} key={step}>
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
      {step > 0 && r.fire && (r.fire.atacante.byFamily || r.fire.defensor.byFamily) && (
        <div className="bv-dmgs">
          <div className="bv-dmgs-head">
            <span className="lbl">Desglose de daño</span>
            <div className="seg small">
              <button className={!cumulative ? "on" : ""} onClick={() => setCumulative(false)}>Esta ronda</button>
              <button className={cumulative ? "on" : ""} onClick={() => setCumulative(true)}>Hasta aquí</button>
            </div>
          </div>
          <div className="bv-dmgs-grid">
            {([meKey, themKey] as SideKey[]).map((k) => (
              <DamageSplit key={k} f={cumulative ? sumFire(b.rounds, step, k) : r.fire![k]} title={fireTitle(k)} mine={k === meKey} />
            ))}
          </div>
        </div>
      )}
      {finished && <div className={`bv-result ${report.outcome}`}>{b.reason}</div>}
      {finished && (
        <div className="bv-wtabs">
          <WeaponsTable side={b[meKey]} title={npc ? title(meKey) : "Tus armas en toda la batalla"} />
          <WeaponsTable side={b[themKey]} title={npc ? title(themKey) : "Armas enemigas"} />
        </div>
      )}
    </div>
  );
}
