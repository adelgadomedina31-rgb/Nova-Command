/**
 * Vista general de sistemas (estilo EVE): tabla con pestañas y columnas que se
 * ordenan, para ver de un vistazo qué exploraste, qué hay en cada sistema y
 * dónde hay piratas, sin depender de la memoria. Al tocar una fila la cámara
 * vuela al sistema y se abre su panel.
 */
import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronUp, Globe, House, List, Satellite, Skull, Sparkles } from "lucide-react";
import { REL_TEXT, TERRAINS, generateSystem, homePlanet, powerText, SYSTEMS_PER_GALAXY, type Coords, type GameState, type StarSystem } from "@nova/engine";
import { num } from "../format";
import { ResIcon } from "../res";
import { OVERVIEW_TABS, inTab, overviewRows, sortRows, type OverviewRow, type OverviewSort, type OverviewTab } from "./overview";

export type OverviewScope = "region" | "galaxia";

const STATE_TEXT = { explorado: "Explorado", sonda: "Sonda en camino", sin_explorar: "Sin explorar" } as const;
const OWN_TEXT = { natal: "Natal", colonia: "Colonia", puesto: "Puesto" } as const;

export function SystemOverview(props: {
  game: GameState;
  galaxy: number;
  regionSystems: StarSystem[];
  /** Nombre del alcance corto: «Esta región» o el cúmulo enfocado. */
  scopeName?: string;
  from: Coords;
  selected: { galaxy: number; system: number } | null;
  open: boolean;
  onToggle: () => void;
  onPick: (galaxy: number, system: number) => void;
  onHover: (system: number) => void;
  onProbe: (galaxy: number, system: number) => void;
}) {
  const { game, galaxy, regionSystems, from, selected, open } = props;
  const [tab, setTab] = useState<OverviewTab>("todos");
  const [scope, setScope] = useState<OverviewScope>("region");
  const [sort, setSort] = useState<{ by: OverviewSort; dir: 1 | -1 }>({ by: "dist", dir: 1 });

  const home = homePlanet(game).coords;
  const systems = useMemo(
    () => (scope === "region" ? regionSystems : Array.from({ length: SYSTEMS_PER_GALAXY }, (_, i) => generateSystem(game.seed, galaxy, i + 1, home))),
    [scope, regionSystems, game.seed, galaxy, home.galaxy, home.system], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // El juego cambia en sitio: se recalcula cuando cambia algo que se ve en la lista (y como mucho cada 10 s por el reloj).
  const tick = Math.floor(game.now / 10_000);
  const rows = useMemo(
    () => overviewRows(game, systems, from),
    [game, systems, from.galaxy, from.system, tick, game.explored.length, game.missions.length, game.planets.length, game.nests.length], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const counts = useMemo(() => {
    const out = {} as Record<OverviewTab, number>;
    for (const t of OVERVIEW_TABS) out[t.id] = rows.filter((r) => inTab(r, t.id)).length;
    return out;
  }, [rows]);
  const shown = useMemo(() => sortRows(rows.filter((r) => inTab(r, tab)), sort.by, sort.dir), [rows, tab, sort]);
  const explored = rows.filter((r) => r.state === "explorado").length;

  const sortBy = (by: OverviewSort) => setSort((s) => (s.by === by ? { by, dir: s.dir === 1 ? -1 : 1 } : { by, dir: by === "hab" || by === "planets" || by === "clusters" ? -1 : 1 }));
  const head = (by: OverviewSort, label: string, cls = "") => (
    <button className={`ov-h ${cls} ${sort.by === by ? "on" : ""}`} onClick={() => sortBy(by)} title={`Ordenar por ${label.toLowerCase()}`}>
      {label}
      {sort.by === by && (sort.dir === 1 ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
    </button>
  );

  return (
    <section className={`g3-ov glass ${open ? "open" : "closed"}`} aria-label="Vista general de sistemas">
      <button className="ov-top" onClick={props.onToggle} aria-expanded={open}>
        <List size={15} aria-hidden />
        <span className="ov-title">Vista general</span>
        <span className="ov-count mono">{explored}/{rows.length} explorados</span>
        {open ? <ChevronDown size={16} aria-hidden /> : <ChevronUp size={16} aria-hidden />}
      </button>
      {open && (
        <>
          <div className="ov-controls">
            <div className="seg ov-scope" role="group" aria-label="Alcance">
              <button className={scope === "region" ? "on" : ""} onClick={() => setScope("region")}>{props.scopeName ?? "Esta región"}</button>
              <button className={scope === "galaxia" ? "on" : ""} onClick={() => setScope("galaxia")}>Galaxia {galaxy}</button>
            </div>
          </div>
          <div className="ov-tabs" role="tablist">
            {OVERVIEW_TABS.map((t) => (
              <button key={t.id} role="tab" aria-selected={tab === t.id} className={`chip-btn ${tab === t.id ? "on" : ""}`} onClick={() => setTab(t.id)} title={t.hint}>
                {t.label} <span className="mono muted">{counts[t.id]}</span>
              </button>
            ))}
          </div>
          <div className="ov-head">
            {head("state", "Estado", "c-st")}
            {head("name", "Sistema", "c-name")}
            {head("dist", "Dist.", "c-dist")}
            {head("planets", "Contenido", "c-body")}
            {head("hab", "Hab.", "c-hab")}
            {head("clusters", "Ast.", "c-ast")}
            <span className="ov-h c-act" />
          </div>
          <div className="ov-rows" role="list">
            {shown.length === 0 && <div className="ov-empty small muted">Ningún sistema en esta pestaña.</div>}
            {shown.map((r) => (
              <OverviewLine
                key={`${r.galaxy}:${r.system}`}
                r={r}
                selected={selected?.galaxy === r.galaxy && selected.system === r.system}
                onPick={() => props.onPick(r.galaxy, r.system)}
                onHover={(on) => props.onHover(on ? r.system : -1)}
                onProbe={() => props.onProbe(r.galaxy, r.system)}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function OverviewLine({ r, selected, onPick, onHover, onProbe }: { r: OverviewRow; selected: boolean; onPick: () => void; onHover: (on: boolean) => void; onProbe: () => void }) {
  // Solo la mayor bonificación, para que quepa; el resto se ve en el panel del sistema.
  const bonus = r.bonus ? (Object.entries(r.bonus) as [keyof NonNullable<OverviewRow["bonus"]>, number][]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 1) : [];
  return (
    <div
      role="listitem"
      className={`ov-row st-${r.state} ${selected ? "sel" : ""} ${r.own ? "own" : ""}`}
      onClick={onPick}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
      tabIndex={0}
      onKeyDown={(e) => { if (e.key === "Enter") onPick(); }}
    >
      <span className="c-st" title={STATE_TEXT[r.state]} aria-label={STATE_TEXT[r.state]}>
        {r.state === "explorado" ? <Check size={14} /> : r.state === "sonda" ? <Satellite size={14} /> : <b>?</b>}
      </span>
      <span className="c-name">
        <span className="ov-name">
          <span className="star-dot" style={{ background: r.starColor, boxShadow: `0 0 6px ${r.starColor}` }} aria-hidden />
          <b>{r.name}</b>
          <span className="mono muted"> {r.galaxy}:{r.system}</span>
        </span>
        <span className="ov-tags">
          {r.own && <span className={`ov-tag own-${r.own}`}><House size={11} /> {OWN_TEXT[r.own]}</span>}
          {r.nest && <span className="ov-tag bad" title={r.nestPower ? `Nido pirata · poder ${powerText(r.nestPower.value)} (solo flotas y defensas) · ${REL_TEXT[r.nestPower.rel].toLowerCase()}` : "Nido pirata"}><Skull size={11} /> Nido{r.nestPower && <b className="mono"> {r.nestPower.approx ? "≈" : ""}{powerText(r.nestPower.value)}</b>}</span>}
          {r.signal && <span className="ov-tag warn" title="Señal pirata sin confirmar">? Señal</span>}
          {r.world && <span className="ov-tag good" title={r.worldPower ? `Mundo NPC · poder ${powerText(r.worldPower.value)} · ${REL_TEXT[r.worldPower.rel].toLowerCase()}` : "Mundo NPC"}><Globe size={11} /> NPC{r.worldPower && <b className="mono"> {powerText(r.worldPower.value)}</b>}</span>}
          {r.event && <span className="ov-tag gold" title="Suceso activo"><Sparkles size={11} /> Suceso</span>}
          {r.terrainId && r.terrainId !== "abierto" && <span className="ov-tag muted" title="Terreno de combate">{TERRAINS[r.terrainId]?.name ?? r.terrainId}</span>}
        </span>
      </span>
      <span className="c-dist mono">{num(r.dist)}</span>
      <span className="c-body">
        {r.planets === null ? (
          <span className="muted">—</span>
        ) : (
          <>
            <span className="ov-pl" title={`${r.planets} planetas y ${r.moons} lunas`}>{r.planets} pl · {r.moons} lu</span>
            <span className="small muted ov-free">
              {r.free === 0 ? "sin libres" : <>{r.free}<span className="ov-word"> libre{r.free === 1 ? "" : "s"}</span><span className="ov-word-sm"> lib.</span></>}
              {bonus.map(([res, pct]) => (
                <span key={res} className="ov-bonus" title={`Hasta +${pct} % de producción`}> +{pct}%<ResIcon r={res} size={12} /></span>
              ))}
            </span>
          </>
        )}
      </span>
      <span className={`c-hab mono ${r.bestHab !== null && r.bestHab >= 60 ? "good" : ""}`}>{r.bestHab ?? "—"}</span>
      <span className="c-ast mono" title={r.clusters ? `${r.clusters} cúmulos · ${r.clustersScanned} escaneados` : "Sin cúmulos"}>
        {r.clusters ? <>{r.clusters}{r.clustersScanned > 0 && <span className="muted">/{r.clustersScanned}</span>}</> : <span className="muted">—</span>}
      </span>
      <span className="c-act">
        {r.state === "sin_explorar" && (
          <button className="btn small" onClick={(e) => { e.stopPropagation(); onProbe(); }} title="Mandar una sonda a explorarlo">Sonda</button>
        )}
      </span>
    </div>
  );
}
