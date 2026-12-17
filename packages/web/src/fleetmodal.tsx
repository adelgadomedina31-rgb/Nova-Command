/**
 * Ficha de una flota en movimiento (Movimientos): la tuya con todo su
 * detalle, una incursión pirata o una flota NPC. Si no sabes qué lleva una
 * flota ajena, ofrece mandar una sonda.
 */
import { useEffect, useState, type ReactNode } from "react";
import { MiningPriorityModal } from "./asteroids-ui";
import {
  AMMO_TYPES, MISSION_NAMES, missionName, OBJECTIVES, SUPPLY, SUPPLY_IDS, WORLD_EVENTS, eventById, formationById, minedSoFar, missionFleetName, missionLoads,
  recallMission, scanAdvice, sendMission, targetName,
  type GameState, type MissionTarget, type Planet,
  raidIntel, raidTitle, visibleRaids, eventShipsKnown, seenFleet, seenRaid,
} from "@nova/engine";
import { PowerTag } from "./galaxy/power-tag";
import type { Act } from "./common";
import { clock, duration, num } from "./format";
import { Amts, GoodsLine, ItemAmt } from "./res";
import { ForceCard, ShipChips } from "./fleetforce";
import { RaidIntelBlock, ScanPanel } from "./defense";
import { DOCTRINE_TEXT, MissionComposer } from "./military";
import { AmmoIcon } from "./ammo-ui";

export type FleetRef = { type: "mision"; id: number } | { type: "raid"; id: number } | { type: "npc"; id: number };

function Modal({ title, sub, onClose, children }: { title: ReactNode; sub: ReactNode; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="modal-scrim" onClick={onClose}>
      <section className="modal fleet-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="card-head">
          <div>
            <div className="lbl">{sub}</div>
            <h2 className="reph">{title}</h2>
          </div>
          <button className="btn ghost small" onClick={onClose}>Cerrar</button>
        </div>
        {children}
      </section>
    </div>
  );
}

const Fact = ({ k, v }: { k: string; v: ReactNode }) => (
  <div className="fm-fact"><span className="small muted">{k}</span><b>{v}</b></div>
);

/** Planeta propio desde el que se puede mandar una sonda (el actual, o el primero que tenga). */
function probeHome(game: GameState, planet: Planet): Planet | undefined {
  if ((planet.ships.sonda ?? 0) > 0) return planet;
  return game.planets.find((p) => (p.ships.sonda ?? 0) > 0);
}

function ProbeOffer({ game, planet, act, target, what }: { game: GameState; planet: Planet; act: Act; target: MissionTarget; what: string }) {
  const home = probeHome(game, planet);
  const flying = game.missions.some((m) => m.kind === "espionaje" && JSON.stringify(m.target) === JSON.stringify(target));
  return (
    <div className="scan enemy-unknown">
      <div className="lbl">Sin información</div>
      <div className="small">No sabes qué naves lleva {what}. Una sonda lo averigua al llegar.</div>
      {flying ? <div className="small good">Ya hay una sonda de camino.</div> : home ? (
        <button className="btn small pri" onClick={() => act((g, now) => sendMission(g, home.id, "espionaje", target, { sonda: 1 }, now))}>
          Mandar una sonda desde {home.name}
        </button>
      ) : <div className="small muted">No tienes sondas atracadas: fabrícalas en el Astillero (Sensores 1).</div>}
    </div>
  );
}

export function FleetModal({ game, planet, act, at, onClose }: { game: GameState; planet: Planet; act: Act; at: FleetRef; onClose: () => void }) {
  const name = (id: string) => game.planets.find((p) => p.id === id)?.name ?? id;
  const [prio, setPrio] = useState(false);
  const [reinforce, setReinforce] = useState(false);

  if (at.type === "mision") {
    const m = game.missions.find((x) => x.id === at.id);
    if (!m) return <Modal title="Ya no está en vuelo" sub="Flota" onClose={onClose}><div className="small muted">Esta flota ya ha vuelto o ha terminado su misión.</div></Modal>;
    const all: Record<string, number> = { ...m.ships };
    for (const d of m.damaged) all[d.id] = (all[d.id] ?? 0) + 1;
    const nest = m.target.type === "nido" ? game.nests.find((n) => n.id === (m.target as { nestId: string }).nestId) : undefined;
    const ev = m.target.type === "suceso" ? eventById(game, m.target.eventId) : undefined;
    const enemy = nest?.intel ? scanAdvice(nest.intel.ships, nest.intel.defenses) : ev?.intel ? scanAdvice(ev.intel.ships) : undefined;
    const loads = Object.entries(missionLoads(m)).filter(([, n]) => n > 0);
    const partners = m.jointId != null ? game.missions.filter((x) => x.jointId === m.jointId && x.id !== m.id) : [];
    const officer = m.officerId != null ? game.officers.find((o) => o.id === m.officerId) : undefined;
    const status = m.phase === "ida" ? "De camino" : m.phase === "vuelta" ? "Volviendo" : m.kind === "mineria" ? "Extrayendo" : "En órbita";
    const hasCargo = m.cargo.ferrita + m.cargo.silicio + m.cargo.helio3 > 0 || (m.goods && Object.keys(m.goods).length > 0);
    return (
      <Modal title={missionFleetName(game, m)} sub={`${missionName(m.kind, m.target)} · ${targetName(game, m.target)}`} onClose={onClose}>
        <div className="fm-facts">
          <Fact k="Estado" v={status} />
          <Fact k="Salió de" v={`${name(m.planetId)} · ${clock(m.departAt)}`} />
          {m.phase === "ida" && <Fact k="Llega" v={`en ${duration(m.arriveAt - game.now)} (${clock(m.arriveAt)})`} />}
          {m.phase !== "orbita" && <Fact k="Vuelve" v={`${m.returnTo ? `a ${name(m.returnTo)} · ` : ""}${clock(m.returnAt)}${m.drift ? " · a la deriva" : ""}`} />}
          {officer && <Fact k="Oficial" v={officer.name} />}
          {m.doctrine && <Fact k="Doctrina" v={DOCTRINE_TEXT[m.doctrine].name} />}
          {m.formation && <Fact k="Formación" v={formationById(game, m.formation)?.name ?? m.formation} />}
          {m.objective && m.kind === "ataque" && <Fact k="Objetivo" v={OBJECTIVES[m.objective].name} />}
        </div>
        {partners.length > 0 && <div className="note-hint small">⚔ Ataque conjunto con {partners.map((x) => missionFleetName(game, x)).join(", ")}: llegan a la vez y combaten juntas.</div>}
        <div className="fm-cols">
          <div>
            <div className="lbl">Naves ({num(Object.values(all).reduce((a, n) => a + n, 0))})</div>
            <ShipChips ships={all} flagship={m.flagship} />
            <PowerTag p={seenFleet(game, all)} own />
            {m.damaged.length > 0 && <div className="small bad">{m.damaged.length} dañadas (casco medio {Math.round((100 * m.damaged.reduce((a, d) => a + d.hull, 0)) / m.damaged.length)} %).</div>}
            <div className="lbl mt">Munición a bordo</div>
            <div className="fm-ammo">
              {SUPPLY_IDS.filter((l) => (m.loaded?.[l] ?? 0) > 0).map((l) => <span key={l} className="chip">{num(m.loaded![l])} {SUPPLY[l].unit}</span>)}
              {loads.map(([t, n]) => <span key={t} className="chip am-chip"><AmmoIcon type={t} size={16} /> {num(n)} {AMMO_TYPES[t]?.name.toLowerCase()}</span>)}
              {loads.length === 0 && SUPPLY_IDS.every((l) => (m.loaded?.[l] ?? 0) <= 0) && <span className="small muted">Nada.</span>}
            </div>
            {m.fuelLoaded !== undefined && (
              <div className="small">Hélix en los tanques <ItemAmt item="helix" n={Math.round(m.fuelLoaded)} />{m.fuelNeed ? ` · el viaje necesita ${num(m.fuelNeed)}` : ""}</div>
            )}
            {hasCargo && <div className="small">Carga: <Amts res={m.cargo} /> {m.goods && <GoodsLine goods={m.goods} />}</div>}
            {m.mining && m.phase === "orbita" && (
              <div className="small">Mena {num(minedSoFar(m, game.now, game))} / {num(m.mining.hold)} · {num(m.mining.perHour)}/h · {m.mining.stance === "huir" ? "huye si hay piratas" : "combate si hay piratas"}</div>
            )}
          </div>
          <ForceCard ships={all} enemy={enemy} flagship={m.flagship} />
        </div>
        {enemy && <ScanPanel advice={enemy} title={`Objetivo · escaneo ${clock(nest?.intel?.at ?? ev?.intel?.at ?? game.now)}`} />}
        {!enemy && nest && m.kind === "ataque" && <ProbeOffer game={game} planet={planet} act={act} target={{ type: "nido", nestId: nest.id }} what={nest.name} />}
        {prio && <MiningPriorityModal game={game} m={m} act={act} onClose={() => setPrio(false)} />}
        {reinforce && <MissionComposer game={game} planet={planet} plan={{ kind: "ataque", target: m.target, reinforce: m.id }} act={act} onClose={() => { setReinforce(false); onClose(); }} />}
        {m.phase !== "vuelta" && (
          <div className="row">
            {m.kind === "ataque" && m.phase === "ida" && (
              <button className="btn pri" onClick={() => setReinforce(true)} title={`Manda más flotas desde ${planet.name} (o flotas organizadas de otros planetas) para que lleguen a la misma batalla.`}>
                Reforzar
              </button>
            )}
            {m.kind === "mineria" && m.mining?.cluster && (
              <button className="btn pri" onClick={() => setPrio(true)}>Prioridades de minado</button>
            )}
            <button className="btn" onClick={() => { act((g, now) => recallMission(g, m.id, now)); onClose(); }}>
              {m.kind === "mineria" && m.phase === "orbita" ? "Cortar la extracción y volver" : "Hacer volver"}
            </button>
          </div>
        )}
      </Modal>
    );
  }

  if (at.type === "raid") {
    const r = visibleRaids(game).find((x) => x.id === at.id);
    if (!r) return <Modal title="Ya no está en vuelo" sub="Incursión" onClose={onClose}><div className="small muted">La incursión ya llegó o se deshizo.</div></Modal>;
    const nest = game.nests.find((n) => n.id === r.nestId);
    return (
      <Modal title={raidTitle(r)} sub={`Hostil · hacia ${name(r.planetId)}`} onClose={onClose}>
        <div className="fm-facts">
          <Fact k="Llega" v={`en ${duration(r.arriveAt - game.now)} (${clock(r.arriveAt)})`} />
          {raidIntel(r).objective && <Fact k="Buscan" v={OBJECTIVES[raidIntel(r).objective!].name} />}
          <Fact k="Detectada" v={clock(r.detectedAt ?? r.launchAt)} />
        </div>
        <RaidIntelBlock raid={r} chips game={game} />
        <PowerTag p={seenRaid(game, r)} unknown="con Sensores 2 verías una estimación" />
        {nest && raidIntel(r).source && !nest.intel && <ProbeOffer game={game} planet={planet} act={act} target={{ type: "nido", nestId: nest.id }} what={`su nido (${nest.name})`} />}
      </Modal>
    );
  }

  const e = eventById(game, at.id);
  if (!e || e.done) return <Modal title="Ya no está en vuelo" sub="Flota" onClose={onClose}><div className="small muted">Esta flota ya llegó a su destino.</div></Modal>;
  const def = WORLD_EVENTS[e.kind];
  const friendly = def.side === "amiga";
  const ships = eventShipsKnown(e, game);
  const count = Object.values(e.ships ?? {}).reduce((a, n) => a + n, 0);
  return (
    <Modal title={e.title} sub={`${def.side === "enemiga" ? "Hostil" : friendly ? "Amiga" : "Neutral"} · ${def.name}`} onClose={onClose}>
      <div className="fm-facts">
        {e.fromName && <Fact k="De" v={e.fromName} />}
        <Fact k="A" v={e.placeName} />
        {e.arriveAt != null && <Fact k="Llega" v={`en ${duration(e.arriveAt - game.now)} (${clock(e.arriveAt)})`} />}
        <Fact k="Señal" v={`${count} ${count === 1 ? "nave" : "naves"}`} />
      </div>
      <div className="small">{e.text}</div>
      <div className="small muted">{def.hint}</div>
      {ships ? (
        <>
          <ShipChips ships={ships} />
          <PowerTag p={seenFleet(game, ships)} />
          <ScanPanel advice={scanAdvice(ships)} title={e.intel ? `Escaneo de tu sonda · ${clock(e.intel.at)}` : "Te comparten su composición"} />
        </>
      ) : (
        <ProbeOffer game={game} planet={planet} act={act} target={{ type: "suceso", eventId: e.id, coords: { ...e.coords } }} what="esta flota" />
      )}
    </Modal>
  );
}
