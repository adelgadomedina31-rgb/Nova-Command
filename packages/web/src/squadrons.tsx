/**
 * Escuadrones: grupos de naves dentro de una flota (o de la flota defensora
 * de un planeta) con su propia orden. Lo que no está en ningún escuadrón
 * ataca libre, como siempre.
 */
import {
  ESCORT_TARGETS, ESCORT_TARGET_TEXT, SHIP_CLASSES, SQUADRON_ORDERS, SQUADRON_ORDER_TEXT, SQUADRON_RETREATS, SQUADRON_TARGETS, SQUADRON_TARGET_TEXT,
  hullClassOf, type EscortTarget, type SideResult, type SquadronInput, type SquadronOrder, type SquadronTarget,
} from "@nova/engine";
import { unitName } from "./army";
import { sortShipIds } from "./fleetforce";

const isFighter = (id: string) => !!SHIP_CLASSES[id]?.tags.includes("caza");

/** Escuadrones de ejemplo para estas naves: los cazas escoltan, los bombarderos van a por lo grande. */
export function suggestSquadrons(classes: string[]): SquadronInput[] {
  const fighters = classes.filter((id) => isFighter(id) && !/bombardero/.test(id));
  const bombers = classes.filter((id) => isFighter(id) && /bombardero/.test(id));
  const hasS = classes.some((id) => !isFighter(id) && SHIP_CLASSES[id]?.combatant && hullClassOf(SHIP_CLASSES[id]!) === "S");
  const out: SquadronInput[] = [];
  if (fighters.length > 0) out.push({ name: "Escolta", classes: fighters, order: "escoltar", escort: hasS ? "S" : "flota", target: "cazas", retreatAt: 0.5 });
  if (bombers.length > 0) out.push({ name: "Ataque", classes: bombers, order: "reserva", target: "capitales", retreatAt: 0.5 });
  return out;
}

const RETREAT_TEXT = (r?: number) => (r === undefined ? "Hasta el final" : `Al perder el ${Math.round(r * 100)} %`);

export function SquadronEditor({ classes, value, onChange, title = "Escuadrones" }: {
  classes: string[];
  value: SquadronInput[] | undefined;
  onChange: (next: SquadronInput[]) => void;
  title?: string;
}) {
  const list = value ?? [];
  // Las clases de la flota y las que ya están en algún escuadrón (aunque ahora no haya naves de ellas atracadas).
  const ids = sortShipIds([...new Set([...classes, ...list.flatMap((s) => s.classes)])].filter((id) => SHIP_CLASSES[id] && !SHIP_CLASSES[id]!.immobile));
  const owner = (id: string) => list.findIndex((s) => s.classes.includes(id));
  const free = ids.filter((id) => owner(id) < 0);
  const put = (i: number, patch: Partial<SquadronInput>) => onChange(list.map((s, k) => (k === i ? { ...s, ...patch } : s)));
  const toggle = (i: number, id: string) => {
    const s = list[i]!;
    const has = s.classes.includes(id);
    onChange(list.map((x, k) => (k === i ? { ...x, classes: has ? x.classes.filter((c) => c !== id) : [...x.classes, id] } : { ...x, classes: x.classes.filter((c) => c !== id) })).filter((x, k) => k === i || x.classes.length > 0));
  };
  const add = () => {
    const pick = free.filter(isFighter);
    onChange([...list, { name: `Escuadrón ${list.length + 1}`, classes: pick.length > 0 ? pick : free.slice(0, 1), order: "escoltar", escort: "flota", retreatAt: 0.5 }]);
  };
  const suggestion = suggestSquadrons(ids);
  return (
    <div className="sq-editor">
      <div className="sq-head">
        <b>{title}</b>
        <span className="small muted">Agrupa naves y dales una orden propia. Lo que no esté en un escuadrón ataca libre.</span>
      </div>
      {list.length === 0 && <div className="small muted">Sin escuadrones: toda la flota combate libre.</div>}
      {list.map((s, i) => {
        const order = s.order ?? "atacar";
        return (
          <div key={i} className={`sq-card o-${order}`}>
            <div className="sq-row">
              <input key={`${i}:${s.name}`} className="sq-name" defaultValue={s.name} maxLength={30} aria-label="Nombre del escuadrón"
                onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== s.name) put(i, { name: v }); else e.target.value = s.name; }}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
              <button className="btn small ghost" onClick={() => onChange(list.filter((_, k) => k !== i))} aria-label={`Quitar ${s.name}`}>Quitar</button>
            </div>
            <div className="sq-chips" role="group" aria-label="Naves del escuadrón">
              {ids.map((id) => {
                const o = owner(id);
                const on = o === i;
                return (
                  <button key={id} className={`sq-chip ${on ? "on" : ""} ${o >= 0 && !on ? "taken" : ""}`} onClick={() => toggle(i, id)}
                    title={o >= 0 && !on ? `Ahora en ${list[o]!.name}: tócala para pasarla aquí` : on ? "Quitar del escuadrón" : "Añadir al escuadrón"}>
                    {unitName(id)}
                  </button>
                );
              })}
            </div>
            <div className="seg sq-orders">
              {SQUADRON_ORDERS.map((o) => (
                <button key={o} className={order === o ? "on" : ""} onClick={() => put(i, { order: o as SquadronOrder, ...(o === "escoltar" && !s.escort ? { escort: "flota" as EscortTarget } : {}) })}>
                  {SQUADRON_ORDER_TEXT[o].name}
                </button>
              ))}
            </div>
            <div className="small muted">{SQUADRON_ORDER_TEXT[order].text}</div>
            <div className="sq-row sq-fields">
              {order === "escoltar" && (
                <label className="field">
                  <span>Escolta a</span>
                  <select className="sel" value={s.escort ?? "flota"} onChange={(e) => put(i, { escort: e.target.value as EscortTarget })}>
                    {ESCORT_TARGETS.map((t) => <option key={t} value={t}>{ESCORT_TARGET_TEXT[t]}</option>)}
                  </select>
                </label>
              )}
              <label className="field">
                <span>Blanco preferido</span>
                <select className="sel" value={s.target ?? "auto"} onChange={(e) => put(i, { target: e.target.value as SquadronTarget })}>
                  {SQUADRON_TARGETS.map((t) => <option key={t} value={t}>{SQUADRON_TARGET_TEXT[t]}</option>)}
                </select>
              </label>
              <label className="field">
                <span>Retirada</span>
                <select className="sel" value={s.retreatAt === undefined ? "" : String(s.retreatAt)} onChange={(e) => put(i, { retreatAt: e.target.value === "" ? undefined : Number(e.target.value) })}>
                  <option value="">{RETREAT_TEXT()}</option>
                  {SQUADRON_RETREATS.map((r) => <option key={r} value={r}>{RETREAT_TEXT(r)}</option>)}
                </select>
              </label>
            </div>
          </div>
        );
      })}
      <div className="row nomt">
        {free.length > 0 && <button className="btn small" onClick={add}>+ Escuadrón</button>}
        {list.length === 0 && suggestion.length > 0 && (
          <button className="btn small ghost" onClick={() => onChange(suggestion)} title="Cazas escoltando a las fragatas (o a la flota) y retirada al perder la mitad">Sugerir</button>
        )}
      </div>
    </div>
  );
}

/** Lo que hizo cada escuadrón en una batalla (para el informe). */
export function SquadronReport({ side, fleetNames }: { side: SideResult; fleetNames?: string[] }) {
  const list = side.squadrons ?? [];
  if (list.length === 0) return null;
  const multi = new Set(list.map((s) => s.fleet)).size > 1;
  return (
    <section className="rb-card">
      <h2>Tus escuadrones</h2>
      <div className="sq-report">
        {list.map((s, i) => {
          const notes: string[] = [];
          if (s.order === "reserva") notes.push(s.enteredRound !== undefined ? `entró en la ronda ${s.enteredRound}` : "no llegó a entrar: no hubo ventaja");
          if (s.brokeOffRound !== undefined) notes.push(`se retiró en la ronda ${s.brokeOffRound}`);
          if (s.screened) notes.push(`se interpuso ${s.screened} ${s.screened === 1 ? "vez" : "veces"} ante cazas enemigos`);
          const kept = s.ships - s.lost;
          return (
            <div key={i} className={`sq-rep o-${s.order}`}>
              <div><b>{s.name}</b> <span className="small muted">· {SQUADRON_ORDER_TEXT[s.order].name}{multi && fleetNames?.[s.fleet] ? ` · ${fleetNames[s.fleet]}` : ""}</span></div>
              <div className="sq-bar" aria-hidden><i style={{ width: `${s.ships > 0 ? (kept / s.ships) * 100 : 0}%` }} /></div>
              <div className="small"><b className="mono">{kept}</b> de {s.ships} a salvo{s.escaped > 0 ? ` (${s.escaped} se retiraron a tiempo)` : ""}{notes.length > 0 ? ` · ${notes.join(" · ")}` : ""}</div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
