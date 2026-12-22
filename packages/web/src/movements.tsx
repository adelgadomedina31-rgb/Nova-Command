/**
 * Movimientos: cada flota en vuelo se dibuja en su ruta, de dónde sale a
 * dónde va, con un icono que avanza con el reloj. Al llegar muestra lo que
 * hace allí: combate, extracción, terraformación o comercio.
 */
import { useState, type ReactNode } from "react";
import {
  MISSION_NAMES, SHIP_CLASSES, cancelTaskForceFleet, incomingRaids, minedSoFar, missionFleetName, pendingTaskForceFleets, recallMission, targetName,
  type BattleReport, type GameState, type Mission, type MissionKind, type Planet,
  RAID_SIZE_NAMES, raidIntel, raidTitle, raidWho,
} from "@nova/engine";
import type { Act } from "./common";
import { duration, num } from "./format";
import { Amts, GoodsLine } from "./res";
import { FleetModal, type FleetRef } from "./fleetmodal";

/** Cuánto dura (ms reales) el destello de una batalla recién terminada. */
const AFTERGLOW = 90_000;

const sv = (children: ReactNode, vb = "0 0 24 24") => (
  <svg viewBox={vb} aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
);

/** Icono de cada tipo de misión (va en la nave que se mueve). */
const KIND_ICON: Record<MissionKind, ReactNode> = {
  ataque: sv(<><path d="M5 19L19 5M15 5h4v4" /><path d="M19 19L5 5M5 9V5h4" /></>),
  espionaje: sv(<><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z" /><circle cx="12" cy="12" r="2.6" /></>),
  reciclaje: sv(<path d="M7 7l3-4 3 4M17 10l3 5h-5M7 17H3l2.5-5M10 3l7 12M13 21H6M20 15l-4 6" />),
  exploracion: sv(<><circle cx="12" cy="12" r="8.5" /><path d="M12 12l5-3M12 3.5v3M12 17.5v3" /></>),
  colonizacion: sv(<path d="M6 21V4M6 4h11l-2.5 4L17 12H6" />),
  puesto: sv(<path d="M6 21V4M6 4h11l-2.5 4L17 12H6" />),
  terraformacion: sv(<><circle cx="12" cy="12" r="8" /><path d="M5 9c3 1 4-2 7-1s3 4 7 3M6 16c3-1 5 1 7 0" /></>),
  mineria: sv(<path d="M4 20l9-9M11 4c4 0 7 2 9 5-3-1-6-1-8 1M12 10l2 2" />),
  despliegue: sv(<path d="M4 12h13M13 7l5 5-5 5M20 4v16" />),
  transporte: sv(<><path d="M3 8l9-5 9 5v8l-9 5-9-5z" /><path d="M3 8l9 5 9-5M12 13v8" /></>),
  comercio: sv(<><circle cx="12" cy="12" r="8.5" /><path d="M14.8 9.2a3.2 3.2 0 1 0 0 5.6M8 11h5M8 13.5h5" /></>),
  escolta: sv(<><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" /><path d="M9 12l2 2 4-4" /></>),
};

const KIND_CLASS: Record<MissionKind, string> = {
  ataque: "war", espionaje: "spy", reciclaje: "eco", exploracion: "spy", colonizacion: "civ", puesto: "civ", terraformacion: "civ",
  mineria: "eco", despliegue: "war", transporte: "civ", comercio: "gold", escolta: "war",
};

const ICON = {
  planet: sv(<><circle cx="12" cy="12" r="6" /><ellipse cx="12" cy="12" rx="10.5" ry="3.3" transform="rotate(-20 12 12)" /></>),
  skull: sv(<><path d="M5 11a7 7 0 1 1 14 0v3l-2 1v3H7v-3l-2-1z" /><circle cx="9.3" cy="11.5" r="1.6" /><circle cx="14.7" cy="11.5" r="1.6" /><path d="M10.5 18v-2M13.5 18v-2" /></>),
  rock: sv(<path d="M4 14l3-7 6-2 6 4 1 6-5 5-7-1z M9 11l3 2 4-2" />),
  star: sv(<><circle cx="12" cy="12" r="3" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l2.5 2.5M16.5 16.5L19 19M5 19l2.5-2.5M16.5 7.5L19 5" /></>),
  station: sv(<><circle cx="12" cy="12" r="3.2" /><path d="M12 3v5.8M12 15.2V21M3 12h5.8M15.2 12H21" /><rect x="2" y="10" width="4" height="4" rx="1" /><rect x="18" y="10" width="4" height="4" rx="1" /></>),
  swords: sv(<><path d="M5 19L19 5M15 5h4v4" /><path d="M19 19L5 5M5 9V5h4" /></>),
  pirate: sv(<path d="M3 13l9-8 9 8-4 1-5-3-5 3z M12 11v9" />),
};

function targetIcon(m: Mission): ReactNode {
  const t = m.target;
  if (t.type === "nido") return ICON.skull;
  if (t.type === "suceso") return ICON.star;
  if (t.type === "estacion") return ICON.station;
  if (t.type === "sistema") return ICON.star;
  if (t.type === "cuerpo") return t.body.startsWith("a") ? ICON.rock : ICON.planet;
  return ICON.planet;
}

/** El informe de lo que pasó al llegar (batalla, comercio, minería), si es reciente. */
function arrivalReport(game: GameState, m: Mission): BattleReport | undefined {
  const at = m.legStart ?? m.arriveAt;
  return game.reports.find((r) => (r.at === at || r.at === m.arriveAt) && (r.battle || r.trade));
}

function legProgress(game: GameState, m: Mission): number {
  if (m.phase === "ida") return (game.now - m.departAt) / Math.max(1, m.arriveAt - m.departAt);
  if (m.phase === "vuelta") {
    const start = m.legStart ?? m.arriveAt;
    return (game.now - start) / Math.max(1, m.returnAt - start);
  }
  return 1;
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));

/** La ruta: origen ── nave ── destino, con lo que pasa en el destino. */
function Track(props: {
  from: string; to: string; toIcon: ReactNode; pos: number; back?: boolean; kind: string; ship: ReactNode;
  event?: "combate" | "mineria" | "terraformacion" | "comercio" | "llegando" | null; outcome?: string; enemy?: boolean;
}) {
  const left = `${(props.back ? 1 - props.pos : props.pos) * 100}%`;
  return (
    <div className={`track ${props.kind} ${props.enemy ? "enemy" : ""}`}>
      <div className="node from" title={props.from}>{props.enemy ? ICON.skull : ICON.planet}<span>{props.from}</span></div>
      <div className="lane">
        <div className="lane-line" />
        <div className="lane-done" style={props.back ? { left, right: 0 } : { left: 0, width: left }} />
        {props.event !== "mineria" && props.event !== "terraformacion" && (
          <div className={`ship ${props.back ? "back" : ""}`} style={{ left }}>
            <span className="trail" />
            <span className="hull">{props.ship}</span>
          </div>
        )}
      </div>
      <div className={`node to ${props.event ?? ""}`} title={props.to}>
        {props.toIcon}
        <span>{props.to}</span>
        {props.event === "combate" && (
          <span className={`fx clash ${props.outcome ?? ""}`}>{ICON.swords}<i /><i /><i /></span>
        )}
        {props.event === "llegando" && <span className="fx alarm">{ICON.swords}</span>}
        {props.event === "mineria" && (
          <span className="fx drill">
            <span className="hull">{props.ship}</span>
            <b className="beam" /><i /><i /><i /><i />
          </span>
        )}
        {props.event === "terraformacion" && <span className="fx terra"><i /><i /></span>}
        {props.event === "comercio" && <span className="fx coins"><i>¢</i><i>¢</i><i>¢</i></span>}
      </div>
    </div>
  );
}

const OUTCOME_TEXT: Record<string, string> = { victoria: "Victoria", derrota: "Derrota", empate: "Empate", informe: "" };

/** Props para que una tarjeta de movimiento abra su ficha al pulsarla. */
export const openable = (open: () => void) => ({
  role: "button" as const, tabIndex: 0, onClick: open,
  onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } },
});

export function Movements({ game, planet, act, all }: { game: GameState; planet: Planet; act: Act; all?: boolean }) {
  const [open, setOpen] = useState<FleetRef | null>(null);
  const raids = all ? game.planets.flatMap((p) => incomingRaids(game, p.id)) : incomingRaids(game, planet.id);
  const missions = all ? game.missions : game.missions.filter((m) => m.planetId === planet.id || m.returnTo === planet.id);
  const name = (id: string) => game.planets.find((p) => p.id === id)?.name ?? id;
  // Fase 8B: flotas que esperan atracadas su hora de salida (llegada sincronizada).
  const waiting = pendingTaskForceFleets(game, all ? undefined : planet.id);
  if (raids.length === 0 && missions.length === 0 && waiting.length === 0)
    return all ? (
      <section className="panel">
        <div className="lbl">Movimientos</div>
        <div className="muted small">No hay flotas en vuelo. Envíalas desde Flotas (piratas, despliegues, transportes), Galaxia (explorar, colonizar y minar) o Mercado (convoyes).</div>
      </section>
    ) : null;
  return (
    <div className={`panel moves ${all ? "big" : ""}`}>
      <div className="lbl">Movimientos{all ? " del imperio" : ""} <span className="muted small">· pulsa una flota para ver su ficha</span></div>
      {open && <FleetModal game={game} planet={planet} act={act} at={open} onClose={() => setOpen(null)} />}
      {waiting.map(({ tf, fleet }) => {
        const n = Object.values(fleet.ships).reduce((a, k) => a + k, 0);
        const fname = String(fleet.orders.fleetName ?? "Flota");
        return (
          <div key={`tf${tf.id}-${tf.fleets.indexOf(fleet)}`} className="move tf-wait">
            <div className="small">
              <b>{fname}</b> · {num(n)} naves en {name(fleet.planetId)} · espera para salir con la fuerza de tarea hacia {targetName(game, tf.target)}:
              sale en {duration(Math.max(0, fleet.launchAt - game.now))} y llega a la vez que las demás (en {duration(Math.max(0, tf.arriveAt - game.now))}).
            </div>
            <button className="btn ghost small" onClick={() => act((g) => cancelTaskForceFleet(g, tf.id, tf.fleets.indexOf(fleet)))}>No salir</button>
          </div>
        );
      })}
      {raids.map((r) => {
        const nest = game.nests.find((n) => n.id === r.nestId);
        const pos = clamp((game.now - r.launchAt) / Math.max(1, r.arriveAt - r.launchAt));
        const soon = r.arriveAt - game.now < 60_000;
        return (
          <div key={`r${r.id}`} className="move raid clickable" {...openable(() => setOpen({ type: "raid", id: r.id }))}>
            <div className="qline">
              <span>⚠ {raidTitle(r)}{all ? ` → ${name(r.planetId)}` : ""}</span>
              <span className="mono">{duration(r.arriveAt - game.now)}</span>
            </div>
            <Track
              from={raidWho(r)} to={name(r.planetId)} toIcon={ICON.planet} pos={pos} kind="war" enemy ship={ICON.pirate}
              event={soon ? "llegando" : null}
            />
            <div className="small muted">{(() => {
              const k = raidIntel(r);
              if (k.ships) return Object.entries(k.ships).map(([id, n]) => `${n} ${SHIP_CLASSES[id]?.name.toLowerCase() ?? id}`).join(", ");
              return k.size ? `Flota ${RAID_SIZE_NAMES[k.size]}` : "Composición desconocida";
            })()}</div>
          </div>
        );
      })}
      {missions.map((m) => {
        const at = m.phase === "ida" ? m.arriveAt : m.phase === "vuelta" ? m.returnAt : m.mining ? m.mining.fullAt : m.tickAt ?? game.now;
        const n = Object.values(m.ships).reduce((a, x) => a + x, 0) + m.damaged.length;
        const mined = m.kind === "mineria" && m.phase === "orbita" ? minedSoFar(m, game.now, game) : 0;
        const rep = m.phase === "vuelta" ? arrivalReport(game, m) : undefined;
        const fresh = rep && game.now - (m.legStart ?? m.arriveAt) < AFTERGLOW;
        const arriving = m.phase === "ida" && (m.kind === "ataque" || m.kind === "comercio") && m.arriveAt - game.now < 20_000;
        let event: "combate" | "mineria" | "terraformacion" | "comercio" | "llegando" | null = null;
        const onEvent = m.target.type === "suceso";
        if (m.phase === "orbita") event = onEvent ? null : m.kind === "mineria" ? "mineria" : "terraformacion";
        else if (fresh && rep?.battle) event = "combate";
        else if (fresh && rep?.trade) event = "comercio";
        else if (arriving && m.kind === "ataque") event = "llegando";
        const status =
          m.phase === "ida"
            ? "De camino"
            : m.phase === "vuelta"
              ? `Volviendo${m.returnTo ? ` a ${name(m.returnTo)}` : ""}`
              : onEvent
                ? m.kind === "escolta" ? "Escoltando / de guardia" : "Esperando en el punto de encuentro"
                : m.kind === "mineria"
                  ? "Extrayendo"
                  : "En órbita, terraformando";
        const target = targetName(game, m.target);
        return (
          <div key={m.id} className={`move ${KIND_CLASS[m.kind]} clickable`} {...openable(() => setOpen({ type: "mision", id: m.id }))}>
            <div className="qline">
              <span className="mv-title"><span className={`mv-ico ${KIND_CLASS[m.kind]}`}>{KIND_ICON[m.kind]}</span>{m.routeId != null ? (m.center ? "Envío automático" : "Ruta logística") : MISSION_NAMES[m.kind]} · {target}{(m.fleetName || m.jointId != null) && <span className="mv-fleet"> · {missionFleetName(game, m)}{m.jointId != null ? " ⚔" : ""}</span>}</span>
              <span className="mono">{Number.isFinite(at) ? `${m.mining && m.phase === "orbita" ? "llena en " : ""}${duration(at - game.now)}` : "—"}</span>
            </div>
            <Track
              from={name(m.returnTo && m.phase === "vuelta" ? m.returnTo : m.planetId)} to={target} toIcon={targetIcon(m)} pos={clamp(legProgress(game, m))}
              back={m.phase === "vuelta"} kind={KIND_CLASS[m.kind]} ship={KIND_ICON[m.kind]} event={event}
              outcome={rep?.outcome}
            />
            <div className="small muted">
              {all ? `Desde ${name(m.planetId)} · ` : ""}
              {status} · {n} {n === 1 ? "nave" : "naves"}
              {event === "combate" && rep && <b className={`mv-out ${rep.outcome}`}> · {OUTCOME_TEXT[rep.outcome] || "Combate"}</b>}
              {m.cargo.ferrita + m.cargo.silicio + m.cargo.helio3 > 0 && <> · lleva <Amts res={m.cargo} /></>}
              {m.goods && Object.keys(m.goods).length > 0 && <> <GoodsLine goods={m.goods} /></>}
            </div>
            {m.kind === "mineria" && m.phase === "orbita" && m.mining && (
              <>
                <div className="bar dep"><span style={{ width: `${(100 * mined) / Math.max(1, m.mining.hold)}%` }} /></div>
                <div className="small muted">
                  Mena {num(mined)} / {num(m.mining.hold)} · {m.mining.stance === "huir" ? "huye si hay piratas" : "combate si hay piratas"}
                </div>
              </>
            )}
            {m.phase !== "vuelta" && (
              <button className="btn ghost small" onClick={(e) => { e.stopPropagation(); act((g, now) => recallMission(g, m.id, now)); }} onKeyDown={(e) => e.stopPropagation()}>
                {m.kind === "mineria" && m.phase === "orbita" ? "Cortar la extracción y volver" : "Hacer volver"}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
