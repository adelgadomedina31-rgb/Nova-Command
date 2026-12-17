/**
 * Ficha de lo que tocas en el mapa: una flota (tuya, de otro jugador, de un
 * suceso o una incursión), un nido, una señal, un mundo NPC o un suceso. Lo
 * esencial y sus acciones; «Detalle» abre la ventana completa de la flota.
 */
import type { ReactNode } from "react";
import { X } from "lucide-react";
import {
  DIPLO_STATUS, NPC_WORLD_KINDS, PIRATE_TIERS, WORLD_EVENTS, diploStatus, eventRoles, eventShipsKnown, eventTarget, missionName, raidTitle, seenFleet, seenNest,
  seenRaid, seenWorld, targetName, type GameState,
} from "@nova/engine";
import { unitName } from "../army";
import type { FleetRef } from "../fleetmodal";
import { duration, num } from "../format";
import type { Plan } from "../military";
import type { MapRef } from "./objects";
import { raidReadout } from "./model";
import { debrisLeft, recyclePlan, type DebrisSite } from "../reports-groups";
import { PowerTag } from "./power-tag";

const shipsLine = (ships: Record<string, number> | undefined) =>
  Object.entries(ships ?? {}).filter(([, n]) => n > 0).map(([id, n]) => `${unitName(id)} × ${num(n)}`).join(" · ");

export function MapCard({ game, at, onClose, onPlan, onDetail }: {
  game: GameState; at: MapRef; onClose: () => void; onPlan: (p: Plan) => void; onDetail: (f: FleetRef) => void;
}) {
  const left = (t: number) => duration(Math.max(0, t - game.now));
  let tone = "";
  let kicker = "";
  let title = "";
  let body: ReactNode = null;

  if (at.type === "planeta") {
    const p = game.planets.find((x) => x.id === at.id);
    if (!p) return null;
    const mine = !p.owner || p.owner === game.player.id;
    tone = mine ? "own" : "player";
    kicker = mine ? "Tu flota atracada" : "Flota de otro jugador";
    title = `${p.name} [${p.coords.galaxy}:${p.coords.system}:${p.coords.position}]`;
    body = (
      <>
        <div className="small">{shipsLine(p.ships) || "Sin naves"}</div>
        {mine && <PowerTag p={seenFleet(game, p.ships)} own />}
      </>
    );
  } else if (at.type === "mision") {
    const m = game.missions.find((x) => x.id === at.id);
    if (!m) return null;
    const mine = !m.owner || m.owner === game.player.id;
    tone = mine ? "own" : "player";
    kicker = `${mine ? "Tu flota" : "Flota de otro jugador"} · ${missionName(m.kind, m.target)}`;
    title = targetName(game, m.target);
    const from = game.planets.find((x) => x.id === m.planetId);
    body = (
      <>
        <div className="small muted">
          {m.phase === "ida" && <>De {from?.name ?? "?"} · llega en {left(m.arriveAt)}</>}
          {m.phase === "vuelta" && <>Vuelve a {from?.name ?? "?"} · en {left(m.returnAt)}</>}
          {m.phase === "orbita" && (m.kind === "mineria" && m.mining ? <>Minando · bodega llena en {left(m.mining.fullAt)}</> : <>En órbita trabajando</>)}
        </div>
        <div className="small">{shipsLine(m.ships)}</div>
        {mine && <PowerTag p={seenFleet(game, m.ships)} own />}
        <div className="row nomt"><button className="btn small" onClick={() => onDetail({ type: "mision", id: m.id })}>Detalle</button></div>
      </>
    );
  } else if (at.type === "incursion") {
    const r = (game.raids ?? []).find((x) => x.id === at.id);
    if (!r) return null;
    const target = game.planets.find((x) => x.id === r.planetId);
    const ro = raidReadout(game, r);
    tone = "bad";
    kicker = `${raidTitle(r)} · Sensores ${ro.level}`;
    title = `Hacia ${target?.name ?? "tu planeta"} · llega en ${left(r.arriveAt)}`;
    body = (
      <>
        <div className="small">
          {ro.source ? <>Ataca <b>{ro.source}</b>{ro.origin ? <> desde {ro.origin}</> : null}{ro.objective ? <> · busca <b>{ro.objective}</b></> : null}</> : <>Origen desconocido</>}
        </div>
        {ro.percent !== undefined && (
          <div className="small">
            Lleva el {ro.percent} % del viaje
            {ro.distanceLeft !== undefined && <> · le quedan {ro.distanceExact ? "" : "unas "}<b>{num(ro.distanceLeft)}</b> u de distancia</>}
          </div>
        )}
        {ro.size && <div className="small">Flota <b>{ro.size}</b></div>}
        {ro.ships !== undefined && <div className="small"><b>{num(ro.ships)} naves</b>: {shipsLine(r.ships)}</div>}
        <PowerTag p={seenRaid(game, r)} unknown="con Sensores 2 verías una estimación" />
        {ro.level < 2 && <div className="small muted">Tus Sensores solo dan la hora de llegada; la dirección del arco es aproximada.</div>}
        {ro.next && <div className="small muted">{ro.next}</div>}
        <div className="row nomt"><button className="btn small" onClick={() => onDetail({ type: "raid", id: r.id })}>Detalle e interceptar</button></div>
      </>
    );
  } else if (at.type === "escombros") {
    const site = { site: at.site, id: at.id } as DebrisSite;
    const d = debrisLeft(game, site);
    if (!d) return null;
    const where = at.site === "planeta" ? game.planets.find((p) => p.id === at.id) : game.nests.find((n) => n.id === at.id);
    tone = "info";
    kicker = "Escombros de una batalla";
    title = at.site === "planeta" ? `Órbita de ${where?.name ?? "tu planeta"}` : where?.name ?? "Nido";
    body = (
      <>
        <div className="small">Ferrita <b>{num(d.ferrita)}</b> · Silicio <b>{num(d.silicio)}</b></div>
        <div className="small muted">Recógelos con recicladores (Astillero pequeño 4).</div>
        <div className="row nomt"><button className="btn small pri" onClick={() => onPlan(recyclePlan(site))}>Reciclar</button></div>
      </>
    );
  } else if (at.type === "nido") {
    const n = game.nests.find((x) => x.id === at.id);
    if (!n) return null;
    tone = "bad";
    kicker = `Nido pirata · ${PIRATE_TIERS[n.tier - 1]?.name ?? `nivel ${n.tier}`}`;
    title = `${n.name} · posición ${n.coords.position}`;
    body = (
      <>
        <PowerTag p={seenNest(game, n)} unknown="espíalo con una sonda para medirlo" />
        <div className="row nomt">
          <button className="btn small" onClick={() => onPlan({ kind: "espionaje", target: { type: "nido", nestId: n.id } })}>Espiar</button>
          <button className="btn small pri" onClick={() => onPlan({ kind: "ataque", target: { type: "nido", nestId: n.id } })}>Atacar</button>
        </div>
      </>
    );
  } else if (at.type === "senal") {
    const n = game.nests.find((x) => x.id === at.id);
    if (!n) return null;
    tone = "warn";
    kicker = "Señal pirata sin confirmar";
    title = `Sistema [${n.coords.galaxy}:${n.coords.system}]`;
    body = (
      <>
        <div className="small">Algo pirata se mueve aquí. Explora el sistema para saber qué es.</div>
        <div className="row nomt">
          <button className="btn small pri" onClick={() => onPlan({ kind: "exploracion", target: { type: "sistema", coords: { galaxy: n.coords.galaxy, system: n.coords.system, position: 1 } } })}>Explorar con una sonda</button>
        </div>
      </>
    );
  } else if (at.type === "mundo") {
    const w = (game.world?.worlds ?? []).find((x) => x.id === at.id);
    if (!w) return null;
    const civ = (game.world?.diplomacy?.civs ?? []).find((c) => c.name === w.group);
    const st = civ ? DIPLO_STATUS[diploStatus(civ)] : null;
    tone = st?.tone === "good" ? "good" : st?.tone === "bad" ? "bad" : "info";
    kicker = `${NPC_WORLD_KINDS[w.kind].name} de ${w.group} · nivel ${w.level}`;
    title = `${w.name} · posición ${w.coords.position}`;
    body = (
      <>
      <PowerTag p={seenWorld(game, w)} />
      <div className="row nomt">
        {st && <span className={`chip dp-st t-${st.tone}`}>{st.name}</span>}
        <button className="btn small" onClick={() => onPlan({ kind: "espionaje", target: { type: "mundo", worldId: w.id } })}>Espiar</button>
        <button className="btn small danger" onClick={() => onPlan({ kind: "ataque", target: { type: "mundo", worldId: w.id } })}>Atacar</button>
      </div>
      </>
    );
  } else if (at.type === "suceso") {
    const e = (game.world?.events ?? []).find((x) => x.id === at.id);
    if (!e) return null;
    const def = WORLD_EVENTS[e.kind];
    tone = def.side === "amiga" ? "good" : def.side === "enemiga" ? "bad" : "gold";
    kicker = `Suceso · ${def.name}`;
    title = e.title;
    body = (
      <>
        <div className="small">{e.text}</div>
        <div className="small muted">{def.hint}{e.endAt > game.now ? ` Termina en ${left(e.endAt)}.` : ""}</div>
        {(() => {
          const known = eventShipsKnown(e, game);
          if (known) return <><div className="small">{shipsLine(known)}</div><PowerTag p={seenFleet(game, known)} /></>;
          return e.ships ? <PowerTag p={null} unknown="manda una sonda para ver qué lleva" /> : null;
        })()}
        {e.sides?.map((sd) => (
          <div key={sd.name} className="row nomt small"><b>{sd.name}</b><PowerTag p={seenFleet(game, { ...sd.ships, ...(sd.defenses ?? {}) })} /></div>
        ))}
        <div className="row nomt">
          {eventRoles(e).map((r) => (
            <button key={r.role} className="btn small" disabled={game.now > r.by} onClick={() => onPlan({ kind: r.kind, target: eventTarget(e, r.role) })}>{r.label}</button>
          ))}
          {e.from && <button className="btn small ghost" onClick={() => onDetail({ type: "npc", id: e.id })}>Detalle</button>}
        </div>
      </>
    );
  }

  return (
    <aside className={`g3-card glass t-${tone}`} aria-label={title}>
      <div className="g3-card-head">
        <div>
          <div className="lbl">{kicker}</div>
          <b>{title}</b>
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="Cerrar ficha"><X size={15} /></button>
      </div>
      {body}
    </aside>
  );
}
