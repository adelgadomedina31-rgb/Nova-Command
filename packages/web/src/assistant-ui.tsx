/**
 * Fase 10 · Asistente del compositor de misiones: pone cisternas, embarca
 * cazas en los hangares, elige la munición especial contra lo que sabes del
 * enemigo y guarda o carga plantillas.
 */
import { useState } from "react";
import {
  deleteMissionTemplate, missionTemplatesOf, saveMissionTemplate, templateShips, SHIP_CLASSES,
  type AttackObjective, type Doctrine, type FireOrder, type FleetOrders, type GameState, type MissionKind, type MissionTarget, type MissionTemplate, type Planet,
} from "@nova/engine";
import { Wand2 } from "lucide-react";
import { ammoSlotsOf, optimalPicks, type AmmoPicks } from "./ammo-ui";
import { enemyProfile, hangarRoom, suggestFighters, suggestTankers } from "./assistant";
import { num } from "./format";
import type { Act } from "./common";

type Ships = Record<string, number>;

const shipsText = (s: Ships) => Object.entries(s).filter(([, n]) => n > 0).map(([id, n]) => `${num(n)} ${SHIP_CLASSES[id]?.name.toLowerCase() ?? id}`).join(", ");
const merge = (a: Ships, b: Ships): Ships => {
  const out = { ...a };
  for (const [id, n] of Object.entries(b)) out[id] = (out[id] ?? 0) + n;
  return out;
};

export interface AssistantApply {
  ships?: Ships;
  picks?: AmmoPicks;
  doctrine?: Doctrine;
  formation?: string;
  fireOrder?: FireOrder;
  objective?: AttackObjective;
  noQuarter?: boolean;
}

export function MissionAssistant(props: {
  game: GameState; planet: Planet; kind: MissionKind; target: MissionTarget; act: Act;
  ships: Ships; free: Ships; orders: FleetOrders;
  enemy?: { ships?: Ships; defenses?: Ships };
  current: { doctrine: Doctrine; formation: string; fireOrder: FireOrder; objective?: AttackObjective; noQuarter?: boolean };
  onApply: (a: AssistantApply) => void;
  /** Munición básica a bordo: baja o vacía, y cómo reponerla. */
  supply?: { low: boolean; pct: number; onRearm: () => void };
}) {
  const { game, planet, kind, target, ships, free, orders } = props;
  const [msg, setMsg] = useState("");
  const [name, setName] = useState("");
  const [opts, setOpts] = useState({ autoTankers: true, autoFighters: true, bestAmmo: true });
  const any = Object.values(ships).some((n) => n > 0);
  const fights = kind === "ataque" || kind === "escolta";
  const tank = any ? suggestTankers(game, planet.id, kind, target, ships, free, orders) : null;
  const room = hangarRoom(ships);
  const fighters = suggestFighters(ships, free);
  const nFighters = Object.values(fighters).reduce((a, n) => a + n, 0);
  const profile = enemyProfile(props.enemy?.ships, props.enemy?.defenses);
  const slots = ammoSlotsOf(ships);
  const templates = missionTemplatesOf(game);

  const doTankers = (base: Ships) => {
    const t = suggestTankers(game, planet.id, kind, target, base, free, orders);
    return { ships: merge(base, t.add), t };
  };
  const doAmmo = (base: Ships) => (fights && slots.length + ammoSlotsOf(base).length > 0 ? optimalPicks(planet, base, ammoSlotsOf(base), profile) : null);

  const tankers = () => {
    const r = doTankers(ships);
    props.onApply({ ships: r.ships });
    setMsg(Object.keys(r.t.add).length ? `Añadidas: ${shipsText(r.t.add)}.${r.t.notEnough ? " Aun así no alcanza: faltan cisternas libres." : ""}` : r.t.notEnough ? "No hay cisternas libres aquí." : "Los tanques ya alcanzan.");
  };
  const embark = () => {
    props.onApply({ ships: merge(ships, fighters) });
    setMsg(nFighters > 0 ? `Embarcados: ${shipsText(fighters)} (viajan en los hangares sin gastar hélix).` : "No hay sitio o cazas libres.");
  };
  const ammo = () => {
    const r = doAmmo(ships);
    if (!r) return setMsg("Esta flota no lleva armas con munición especial.");
    props.onApply({ picks: r.picks });
    const list = Object.entries(r.chosen).filter(([, n]) => n > 0);
    setMsg(list.length ? `Munición: ${list.map(([t, n]) => `${num(n)} ${t.replace(/_/g, " ")}`).join(", ")}${profile.known ? "" : " (sin escaneo: mezcla equilibrada)"}.` : "No hay munición especial en el polvorín para estas armas.");
  };
  const all = () => {
    let s = merge(ships, fighters);
    const t = doTankers(s);
    s = t.ships;
    const r = doAmmo(s);
    props.onApply({ ships: s, picks: r?.picks });
    if (props.supply?.low) props.supply.onRearm();
    const parts = [nFighters > 0 && `${num(nFighters)} cazas a bordo`, Object.keys(t.t.add).length > 0 && shipsText(t.t.add), r && Object.keys(r.chosen).length > 0 && "munición óptima", props.supply?.low && "munición básica repostada con lo que había en el depósito"].filter(Boolean);
    setMsg(parts.length ? `Listo: ${parts.join(" · ")}.` : "Nada que mejorar: la flota ya va bien.");
  };
  const load = (t: MissionTemplate) => {
    const s = templateShips(t, free);
    let shipsNow = s.ships;
    if (t.autoFighters) shipsNow = merge(shipsNow, suggestFighters(shipsNow, free));
    if (t.autoTankers) shipsNow = doTankers(shipsNow).ships;
    const r = t.bestAmmo ? doAmmo(shipsNow) : null;
    props.onApply({ ships: shipsNow, picks: r?.picks, doctrine: t.doctrine, formation: t.formation, fireOrder: t.fireOrder, objective: t.objective, noQuarter: t.noQuarter });
    const miss = Object.keys(s.missing).length > 0 ? ` Faltan aquí: ${shipsText(s.missing)}.` : "";
    setMsg(`Cargada «${t.name}».${miss}`);
  };
  const save = () => {
    let out = "";
    props.act((g) => {
      const r = saveMissionTemplate(g, { name: name || `Plantilla ${templates.length + 1}`, kind, ships, ...props.current, ...opts });
      out = r.ok ? `Guardada «${r.value.name}». Sirve desde cualquier planeta.` : r.reason;
      return r.ok ? { ok: true, value: undefined } : r;
    });
    setMsg(out);
    setName("");
  };
  const del = (t: MissionTemplate) => {
    props.act((g) => (deleteMissionTemplate(g, t.id) ? { ok: true, value: undefined } : { ok: false, reason: "No estaba" }));
    setMsg(`Borrada «${t.name}».`);
  };

  return (
    <div className="cmp-sec assist">
      <div className="am-head">
        <div className="lbl"><Wand2 size={14} className="ico-l" /> Asistente</div>
        <button className="btn small pri" onClick={all} disabled={!any}>Preparar la flota</button>
      </div>
      <div className="assist-grid">
        <div className={`assist-row ${tank && !tank.fine && !tank.blocked ? "todo" : "ok"}`}>
          <span><b>Cisternas</b><span className="small muted">
            {!any ? "elige naves primero" : tank?.blocked ? `antes: ${tank.blocked.charAt(0).toLowerCase()}${tank.blocked.slice(1)}` : !tank || tank.fine ? "los tanques alcanzan para ida, vuelta y reserva" : tank.notEnough && Object.keys(tank.add).length === 0 ? "faltaría hélix y no hay cisternas libres aquí" : `faltan tanques: ${shipsText(tank.add)}${tank.notEnough ? " (y aun así no basta)" : ""}`}
          </span></span>
          <button className="btn small" onClick={tankers} disabled={!any || !tank || tank.fine || Object.keys(tank.add).length === 0}>Poner</button>
        </div>
        <div className={`assist-row ${nFighters > 0 ? "todo" : "ok"}`}>
          <span><b>Cazas a bordo</b><span className="small muted">
            {room.bays === 0 ? "sin hangares en la flota (cruceros y más grandes los llevan)" : nFighters > 0 ? `caben ${num(room.room)} más: ${shipsText(fighters)} viajarían gratis` : `${num(Math.min(room.fighters, room.bays))} / ${num(room.bays)} plazas ocupadas`}
          </span></span>
          <button className="btn small" onClick={embark} disabled={nFighters === 0}>Embarcar</button>
        </div>
        {fights && props.supply && (
          <div className={`assist-row ${props.supply.low ? "bad" : "ok"}`}>
            <span><b>Munición básica</b><span className="small muted">
              {props.supply.low ? `van al ${props.supply.pct} %: sin ella las armas disparan a medio gas` : `a bordo: ${props.supply.pct} %`}
            </span></span>
            <button className="btn small" onClick={() => { props.supply!.onRearm(); setMsg("Repostada con lo que había en el depósito: si sigue baja, fabrica munición en el Arsenal."); }} disabled={!props.supply.low}>Repostar</button>
          </div>
        )}
        {fights && (
          <div className={`assist-row ${slots.length > 0 ? "todo" : "ok"}`}>
            <span><b>Munición</b><span className="small muted">
              {slots.length === 0 ? "sus armas no usan munición especial" : profile.known
                ? `según el escaneo: ${Math.round(profile.small * 100)} % cazas y ligeras, ${Math.round(profile.heavy * 100)} % pesadas y defensas`
                : "sin escaneo: mezcla equilibrada"}
            </span></span>
            <button className="btn small" onClick={ammo} disabled={slots.length === 0}>Elegir</button>
          </div>
        )}
      </div>
      {msg && <div className="small good assist-msg">{msg}</div>}
      <div className="assist-tpl">
        <div className="lbl">Plantillas</div>
        {templates.length === 0 && <div className="small muted">Guarda esta flota con sus órdenes para repetir el envío desde cualquier planeta.</div>}
        <div className="tpl-list">
          {templates.map((t) => {
            const r = templateShips(t, free);
            const lack = Object.keys(r.missing).length > 0;
            return (
              <span key={t.id} className={`tpl ${lack ? "lack" : ""}`} title={`${shipsText(t.ships)}${lack ? ` · faltan aquí: ${shipsText(r.missing)}` : ""}`}>
                <button className="tpl-load" onClick={() => load(t)}>{t.name}</button>
                <button className="tpl-x" onClick={() => del(t)} aria-label={`Borrar ${t.name}`}>×</button>
              </span>
            );
          })}
        </div>
        {any && (
          <div className="tpl-save">
            <input className="num-in" value={name} maxLength={40} placeholder="Nombre de la plantilla" onChange={(e) => setName(e.target.value)} aria-label="Nombre de la plantilla" />
            <label className="small"><input type="checkbox" checked={opts.autoTankers} onChange={(e) => setOpts({ ...opts, autoTankers: e.target.checked })} /> cisternas</label>
            <label className="small"><input type="checkbox" checked={opts.autoFighters} onChange={(e) => setOpts({ ...opts, autoFighters: e.target.checked })} /> cazas</label>
            {fights && <label className="small"><input type="checkbox" checked={opts.bestAmmo} onChange={(e) => setOpts({ ...opts, bestAmmo: e.target.checked })} /> munición</label>}
            <button className="btn small" onClick={save}>Guardar plantilla</button>
          </div>
        )}
      </div>
    </div>
  );
}
