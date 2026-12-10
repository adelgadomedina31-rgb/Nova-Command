/**
 * Gráficos grandes del envío de flotas: el hélix del viaje (ida, combate y
 * vuelta frente a lo que cabe en los tanques) y las bodegas de la flota (qué
 * cabe en cada una, quién la aporta y para qué sirve en esa misión).
 */
import {
  DRIFT_SLOWDOWN, HOLD_IDS, HOLD_NAMES, ITEM_VOLUME, SHIP_CLASSES, fuelTank, hangarOf, shipHolds,
  type HoldId, type Holds, type MissionKind,
} from "@nova/engine";
import { num } from "./format";
import { ItemIcon } from "./res";
import { unitName } from "./army";

/** Cisterna de referencia para decir cuántas hacen falta. */
const TANKER = "cisterna_ligera";

export interface FuelInfo {
  tank: number;
  fuelNeed: number;
  fuelOneWay: number;
  fuel: number;
  combatReserve?: number;
}

/**
 * Hélix del viaje: barra con la ida, el combate y la vuelta frente a la
 * capacidad de los tanques (propios y de las cisternas). Debajo, la carga.
 */
export function FuelGauge({ info, ships, damaged, load, setLoad, oneWay, fights }: {
  info: FuelInfo; ships: Record<string, number>; damaged: { id: string }[];
  load: number | null; setLoad: (n: number | null) => void; oneWay: boolean; fights: boolean;
}) {
  const own = fuelTank(ships, damaged, false);
  const tankers = Math.max(0, info.tank - own);
  const reserve = fights ? info.combatReserve ?? 0 : 0;
  const ida = info.fuelOneWay;
  const vuelta = oneWay ? 0 : Math.max(0, info.fuelNeed - info.fuelOneWay);
  const ideal = ida + reserve + vuelta;
  const scale = Math.max(info.tank, ideal) * 1.04 || 1;
  const x = (n: number) => `${Math.min(100, (100 * n) / scale)}%`;
  const cur = load ?? info.fuel;
  const short = Math.max(0, ideal - info.tank);
  const tankerCap = (SHIP_CLASSES[TANKER]?.logistics?.fuel ?? 0) || 1;
  const usePct = Math.round((100 * Math.min(ideal, info.tank)) / Math.max(1, info.tank));
  const tooFar = ida > info.tank;
  const segs = [
    { k: "ida", n: ida, label: "Ida" },
    ...(reserve > 0 ? [{ k: "combate", n: reserve, label: "Combate" }] : []),
    ...(vuelta > 0 ? [{ k: "vuelta", n: vuelta, label: "Vuelta" }] : []),
  ];
  let bays = 0, cazas = 0;
  for (const [id, n] of Object.entries(ships)) { bays += n * hangarOf(id); if (SHIP_CLASSES[id]?.tags.includes("caza")) cazas += n; }
  const aboard = Math.min(bays, cazas);
  let at = 0;
  return (
    <div className="fuel-gauge">
      <div className="fg-head">
        <span className="fg-title"><ItemIcon item="helix" /> Hélix del viaje</span>
        <span className="fg-big mono">{num(ideal)} <small>de {num(info.tank)}</small></span>
      </div>
      <div className="fg-bar">
        {segs.map((s) => {
          const left = at;
          at += s.n;
          return <span key={s.k} className={`fg-seg ${s.k}`} style={{ left: x(left), width: x(s.n) }} title={`${s.label}: ${num(s.n)}`} />;
        })}
        {short > 0 && <span className="fg-short" style={{ left: x(info.tank), width: x(short) }} title="No cabe en los tanques" />}
        {tankers > 0 && <i className="fg-own" style={{ left: x(own) }} title="Hasta aquí, tanques propios; el resto, cisternas" />}
        <i className="fg-cap" style={{ left: x(info.tank) }} title="Capacidad de los tanques" />
        <i className="fg-load" style={{ left: x(cur) }} title={`Carga: ${num(cur)}`} />
      </div>
      <input
        className="fg-range" type="range" min={0} max={info.tank} step={1} value={cur}
        style={{ width: x(info.tank) }}
        onChange={(e) => setLoad(Number(e.target.value))} aria-label="Hélix que se carga"
      />
      <div className="fg-legend">
        {segs.map((s) => (
          <span key={s.k}><i className={`fg-dot ${s.k}`} /> {s.label} <b className="mono">{num(s.n)}</b></span>
        ))}
        <span><i className="fg-dot cap" /> Tanques <b className="mono">{num(info.tank)}</b>{tankers > 0 ? <span className="muted"> ({num(own)} propios + {num(tankers)} en cisternas)</span> : <span className="muted"> propios</span>}</span>
      </div>
      {aboard > 0 && <div className="fg-foot small muted">{aboard} de {cazas} cazas viajan en los hangares sin gastar hélix (en combate sí gastan).</div>}
      <div className="fg-foot small">
        Carga <b className="mono">{num(cur)}</b> ({Math.round((100 * cur) / Math.max(1, info.tank))} % de los tanques) · el viaje usa el {usePct} %.
        {" "}<button className="btn ghost small" onClick={() => setLoad(null)}>Lo justo</button>
        <button className="btn ghost small" onClick={() => setLoad(info.tank)}>Llenar</button>
      </div>
      {tooFar ? (
        <div className="danger-note">Demasiado lejos: ni con los tanques llenos llegan. Faltan {num(ida - info.tank)} de hélix: añade unas {Math.ceil((ida - info.tank) / tankerCap)} cisternas ligeras o naves de suministro con hélix.</div>
      ) : cur < ida ? (
        <div className="danger-note">Con menos de {num(ida)} no llegan al destino.</div>
      ) : !oneWay && cur < info.fuelNeed ? (
        <div className="warn">La vuelta no está cubierta: volverán a la deriva, hasta {DRIFT_SLOWDOWN} veces más lentas.</div>
      ) : short > 0 ? (
        <div className="warn">
          Los tanques no llegan para combatir y volver: faltan {num(short)} de hélix. Si el combate es largo, la vuelta será a la deriva.
          Con {Math.ceil(short / tankerCap)} cisterna{Math.ceil(short / tankerCap) === 1 ? "" : "s"} ligera{Math.ceil(short / tankerCap) === 1 ? "" : "s"} irían cubiertas.
        </div>
      ) : null}
    </div>
  );
}

const BUSY_TEXT: Record<HoldId, string> = { general: "ocupadas", combustible: "con el hélix del viaje", municion: "con la munición de repuesto" };
const HOLD_ICON: Record<HoldId, "ferrita" | "helix" | "municion"> = { general: "ferrita", combustible: "helix", municion: "municion" };

function purpose(h: HoldId, kind: MissionKind): string {
  const fights = kind === "ataque" || kind === "escolta";
  if (h === "general") return fights ? "Botín de mena y materiales. Solo los cargueros: sin ellos, el botín se queda allí." : kind === "mineria" ? "Más mena antes de volver." : "Mena, materiales y baterías.";
  if (h === "combustible") return fights ? "Hélix extra para el viaje y el hélix que se recoja. Solo cisternas y naves de suministro." : "Hélix extra para el viaje o para llevar. Solo cisternas y naves de suministro.";
  return fights
    ? "Munición de repuesto (naves de suministro, 1 carga = 1 hueco) y la que se recoja en los pañoles de las naves de guerra."
    : "Munición para llevar: naves de suministro y pañoles de los cargueros grandes.";
}

/** Bodegas de la flota, grandes: capacidad, quién la aporta y para qué sirve. */
export function HoldsOverview({ ships, damaged, kind, free, used }: {
  ships: Record<string, number>; damaged: { id: string }[]; kind: MissionKind; free?: Holds; used?: Holds;
}) {
  const all = { ...ships };
  for (const d of damaged) all[d.id] = (all[d.id] ?? 0) + 1;
  const by: Record<HoldId, { id: string; n: number; v: number }[]> = { general: [], combustible: [], municion: [] };
  const cap: Holds = { general: 0, combustible: 0, municion: 0 };
  for (const [id, n] of Object.entries(all)) {
    if (n <= 0) continue;
    const h = shipHolds(id);
    for (const k of HOLD_IDS) if (h[k] > 0) { by[k].push({ id, n, v: h[k] * n }); cap[k] += h[k] * n; }
  }
  const unit = (h: HoldId) => (h === "combustible" ? ITEM_VOLUME.helix : 1);
  return (
    <div className="holds-overview">
      <div className="lbl">Bodegas de la flota</div>
      <div className="ho-grid">
        {HOLD_IDS.map((h) => {
          const c = cap[h] / unit(h);
          const left = free ? free[h] / unit(h) : c;
          const busy = Math.max(0, c - left);
          const own = used ? used[h] / unit(h) : 0;
          const pct = c > 0 ? (100 * busy) / c : 0;
          const pctOwn = c > 0 ? (100 * Math.min(own, c)) / c : 0;
          return (
            <div key={h} className={`ho-card h-${h} ${c <= 0 ? "off" : ""}`}>
              <div className="ho-top">
                <span className="ho-ico"><ItemIcon item={HOLD_ICON[h]} /></span>
                <div className="ho-name">{HOLD_NAMES[h]}</div>
              </div>
              <div className="ho-num mono">{c > 0 ? num(c) : "—"}<small>{h === "combustible" ? " hélix" : h === "municion" ? " de volumen" : ""}</small></div>
              <div className="ho-bar">
                <span className="busy" style={{ width: `${pct}%` }} />
                {pctOwn > 0 && <span className="load" style={{ width: `${pctOwn}%`, left: `${pct}%` }} />}
              </div>
              <div className="small">
                {c <= 0 ? <span className="muted">Ninguna nave de esta flota la tiene.</span> : (
                  <>
                    <b className="mono">{num(Math.max(0, left - own))}</b> libres
                    {busy > 0 ? <span className="muted"> · {num(busy)} {BUSY_TEXT[h]}</span> : null}
                    {own > 0 ? <span className="muted"> · {num(own)} con tu carga</span> : null}
                  </>
                )}
              </div>
              <div className="ho-who small muted">
                {by[h].sort((a, b) => b.v - a.v).slice(0, 4).map((x) => `${x.n}× ${unitName(x.id)}`).join(" · ")}
              </div>
              <div className="ho-why small">{purpose(h, kind)}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
