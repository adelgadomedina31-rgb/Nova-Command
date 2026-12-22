/**
 * Ficha de lo que tocas en el mapa: un planeta, una luna, un cúmulo, una flota (tuya, de otro jugador, de un
 * suceso o una incursión), un nido, una señal, un mundo NPC, un bloqueo, unos
 * escombros o un suceso. Enseña lo que de verdad sabes: lo que falta sale con
 * candado y dice qué lo abre. «Detalle» abre la ventana completa de la flota.
 */
import type { ReactNode } from "react";
import { Anchor, Ban, Globe, Moon, Mountain, Pickaxe, Radar, Rocket, Skull, Swords, X } from "lucide-react";
import {
  DIPLO_STATUS, EMBASSY, NPC_WORLD_KINDS, PIRATE_TIERS, WORLD_EVENTS, cargoCapacity, diploStatus, eventRoles, eventShipsKnown, eventTarget, fleetAllocation,
  fleetGroupsOf, groupMission, guardPreview, missionName, powerText, raidTitle, seenFleet, seenNest, seenRaid, seenWorld, targetName, visibleRaids,
  BIOMES, CLUSTER_SIZE_NAMES, MOON_SIZE_NAMES, SETTLEMENT_NAMES, habitability, isExplored, liveClusterAt, moonSize, natalReserved, ownerOf, systemAt, systemClusters, usedFields,
  type GameState, type Mission,
} from "@nova/engine";
import { OreBar } from "../asteroids-ui";
import type { FleetRef } from "../fleetmodal";
import { duration, num } from "../format";
import type { Plan } from "../military";
import { tabAllowed, type Tab } from "../nav";
import { Amt, Amts, GoodsLine, ResIcon } from "../res";
import { debrisLeft, recyclePlan, type DebrisSite } from "../reports-groups";
import { EV_ICON } from "../universe";
import { bodyOptions, bodyTypeName, bonusParts } from "./bodies";
import { Fact, Facts, FleetBreakdown, IntelSteps, Progress, Versus } from "./fleet-ui";
import { RAID_STEPS, countShips, dockedFleet, worldIntel, type Ships } from "./fleet-view";
import { raidReadout } from "./model";
import { raidSide, refKey, type MapObject, type MapRef } from "./objects";
import { WreckIcon } from "./system-ui";
import { worthText } from "./power-tag";

interface Card {
  tone: string;
  icon: ReactNode;
  kicker: ReactNode;
  title: string;
  body: ReactNode;
  actions?: ReactNode;
}

interface Props {
  game: GameState;
  at: MapRef;
  /** Lo demás que hay en el mismo sistema, para saltar de una ficha a otra. */
  others: MapObject[];
  /** Se mira el sistema por dentro. */
  inside?: boolean;
  onPick: (r: MapRef) => void;
  onClose: () => void;
  onPlan: (p: Plan) => void;
  onDetail: (f: FleetRef) => void;
  /** Abre una pantalla de un asentamiento tuyo. */
  onOpen: (planetId: string, tab: Tab) => void;
}

const at3 = (c: { galaxy: number; system: number; position: number }) => `[${c.galaxy}:${c.system}:${c.position}]`;

/** Requisitos para espiar, solo si no hay ninguna sonda lista. */
function probeNeed(game: GameState): string {
  return game.planets.some((p) => (p.ships.sonda ?? 0) > 0) ? "manda una sonda" : "fabrica una sonda: Astillero pequeño y Sensores 1";
}

function buildCard(props: Props): Card | null {
  const { game, at, onPlan, onDetail, onOpen } = props;
  const left = (t: number) => duration(Math.max(0, t - game.now));
  const hidden = <IntelSteps steps={[{ text: "Dónde está", ok: true }, { text: "Naves y fuerza", ok: false, need: "sin datos" }]} />;

  switch (at.type) {
    case "planeta": {
      const p = game.planets.find((x) => x.id === at.id);
      if (!p) return null;
      const where = `${p.name} ${at3(p.coords)}`;
      if (p.owner && p.owner !== game.player.id) {
        return { tone: "player", icon: <Anchor />, kicker: "Flota de otro jugador", title: where, body: hidden };
      }
      const { fleet, civil } = dockedFleet(p);
      const n = countShips(fleet);
      const force = seenFleet(game, fleet);
      const defending = Math.min(n, countShips(guardPreview(game, p).ships));
      const alloc = fleetAllocation(game, p.id);
      const groups = fleetGroupsOf(game, p.id).filter((g) => !groupMission(game, g.id) && countShips(alloc[g.id]) > 0);
      return {
        tone: "own", icon: <Anchor />, kicker: "Tu flota atracada", title: where,
        body: n === 0 ? <div className="small muted">Ya no hay naves de guerra ni de apoyo atracadas aquí.</div> : (
          <>
            <Facts>
              <Fact k="Naves" v={num(n)} />
              <Fact k="Fuerza" v={powerText(force.value)} sub={force.worth ? `${worthText(force.worth)} en naves` : undefined} />
              <Fact k="Defienden" v={defending === n ? "Todas" : `${num(defending)} de ${num(n)}`} tone={defending === n ? "good" : "warn"} />
            </Facts>
            {groups.length > 0 && (
              <section className="mc-sec">
                <div className="mc-h"><span>Flotas organizadas</span><span className="mono">{groups.length}</span></div>
                <div className="mc-models">{groups.map((g) => <span key={g.id} data-nolink>{g.name} <b className="mono">{num(countShips(alloc[g.id]))}</b></span>)}</div>
              </section>
            )}
            <FleetBreakdown ships={fleet} />
            {civil > 0 && <div className="mc-s">Aparte, {num(civil)} {civil === 1 ? "nave civil aparcada que no combate" : "naves civiles aparcadas que no combaten"}.</div>}
          </>
        ),
        actions: (
          <>
            {tabAllowed(p, "flotas", game.homeId) && <button className="btn small pri" onClick={() => onOpen(p.id, "flotas")}>Gestionar la flota</button>}
            {tabAllowed(p, "guardia", game.homeId) && <button className="btn small" onClick={() => onOpen(p.id, "guardia")}>Órdenes de defensa</button>}
          </>
        ),
      };
    }

    case "mision": {
      const m = game.missions.find((x) => x.id === at.id);
      if (!m) return null;
      const mine = !m.owner || m.owner === game.player.id;
      const title = targetName(game, m.target);
      const icon = m.kind === "mineria" ? <Pickaxe /> : <Rocket />;
      if (!mine) return { tone: "player", icon, kicker: "Flota de otro jugador", title, body: hidden };
      const from = game.planets.find((x) => x.id === m.planetId)?.name ?? "?";
      const ships: Ships = { ...m.ships };
      for (const d of m.damaged) ships[d.id] = (ships[d.id] ?? 0) + 1;
      const force = seenFleet(game, ships);
      const leg = Math.max(1, m.arriveAt - m.departAt);
      const cargo = m.cargo.ferrita + m.cargo.silicio + m.cargo.helio3 > 0 || countShips(m.goods as Ships | undefined) > 0;
      return {
        tone: "own", icon, kicker: `Tu flota · ${missionName(m.kind, m.target)}`, title,
        body: (
          <>
            {m.phase === "ida" && <Progress value={(game.now - m.departAt) / leg} from={from} to="Destino" />}
            {m.phase === "vuelta" && <Progress value={(game.now - (m.returnAt - leg)) / leg} from="Regreso" to={from} />}
            <Facts>
              {m.phase === "ida" && <Fact k="Llega en" v={left(m.arriveAt)} />}
              {m.phase === "vuelta" && <Fact k="Vuelve en" v={left(m.returnAt)} />}
              {m.phase === "orbita" && (m.mining ? <Fact k="Bodega llena en" v={left(m.mining.fullAt)} /> : <Fact k="Estado" v="En órbita" />)}
              <Fact k="Naves" v={num(countShips(ships))} />
              {force.value > 0 && <Fact k="Fuerza" v={powerText(force.value)} sub={force.worth ? `${worthText(force.worth)} en naves` : undefined} />}
            </Facts>
            {cargo && <section className="mc-sec"><div className="mc-h"><span>Carga</span></div><div><Amts res={m.cargo} /> {m.goods && <GoodsLine goods={m.goods} />}</div></section>}
            <FleetBreakdown ships={ships} />
          </>
        ),
        actions: <button className="btn small pri" onClick={() => onDetail({ type: "mision", id: m.id })}>Detalle y órdenes</button>,
      };
    }

    case "incursion": {
      const r = visibleRaids(game).find((x) => x.id === at.id);
      if (!r) return null;
      const ro = raidReadout(game, r);
      const force = seenRaid(game, r);
      const target = game.planets.find((x) => x.id === r.planetId)?.name ?? "tu planeta";
      return {
        tone: raidSide(r) === "pirata" ? "pirata" : "bad", icon: <Swords />, kicker: raidTitle(r), title: `Ataca ${target}`,
        body: (
          <>
            {ro.percent !== undefined && <Progress value={ro.percent / 100} from={ro.origin ?? "Origen"} to={target} />}
            <Facts>
              <Fact k="Llega en" v={left(r.arriveAt)} tone="bad" />
              {ro.ships !== undefined ? <Fact k="Naves" v={num(ro.ships)} /> : ro.size ? <Fact k="Tamaño" v={<span className="cap">{ro.size}</span>} /> : null}
              {ro.distanceLeft !== undefined && <Fact k="Distancia" v={`${ro.distanceExact ? "" : "≈ "}${num(ro.distanceLeft)}`} />}
            </Facts>
            {ro.source && <Facts><Fact k="Atacante" v={ro.source} />{ro.objective && <Fact k="Busca" v={ro.objective} />}</Facts>}
            {force && <Versus p={force} />}
            {ro.ships !== undefined && <FleetBreakdown ships={r.ships} />}
            {ro.next && (
              <IntelSteps
                steps={RAID_STEPS.map((s) => ({ text: s.text, ok: ro.level >= s.level, need: `Sensores ${s.level}` }))}
                note={`La detectaste con Sensores ${ro.level}. Subir el nivel mejora lo que verás de las próximas.`}
              />
            )}
          </>
        ),
        actions: <button className="btn small pri" onClick={() => onDetail({ type: "raid", id: r.id })}>Detalle de la incursión</button>,
      };
    }

    case "bloqueo": {
      const b = (game.blockades ?? []).find((x) => x.id === at.id);
      const p = b && game.planets.find((x) => x.id === b.planetId);
      if (!b || !p) return null;
      return {
        tone: b.nestId ? "pirata" : "bad", icon: <Ban />, kicker: "Bloqueo en curso", title: `${b.name} bloquea ${p.name}`,
        body: (
          <>
            <Facts>
              <Fact k="Se va en" v={left(b.until)} />
              <Fact k="Naves" v={num(countShips(b.ships))} />
              <Fact k="Convoyes parados" v={num(b.stopped ?? 0)} tone={(b.stopped ?? 0) > 0 ? "bad" : undefined} />
            </Facts>
            <Versus p={seenFleet(game, b.ships)} />
            <FleetBreakdown ships={b.ships} />
          </>
        ),
        actions: tabAllowed(p, "guardia", game.homeId) && <button className="btn small pri" onClick={() => onOpen(p.id, "guardia")}>Romper el bloqueo</button>,
      };
    }

    case "escombros": {
      const site = { site: at.site, id: at.id } as DebrisSite;
      const d = debrisLeft(game, site);
      if (!d) return null;
      const place = at.site === "planeta" ? game.planets.find((p) => p.id === at.id) : game.nests.find((n) => n.id === at.id);
      const need = Math.ceil((d.ferrita + d.silicio) / Math.max(1, cargoCapacity({ reciclador: 1 })));
      const have = game.planets.reduce((a, p) => a + (p.ships.reciclador ?? 0), 0);
      return {
        tone: "info", icon: <WreckIcon size={26} />, kicker: "Escombros de una batalla", title: at.site === "planeta" ? `Órbita de ${place?.name ?? "tu planeta"}` : place?.name ?? "Nido",
        body: (
          <>
            <Facts>
              <Fact k="Ferrita" v={<Amt r="ferrita" n={d.ferrita} />} />
              <Fact k="Silicio" v={<Amt r="silicio" n={d.silicio} />} />
              <Fact k="Recicladores" v={num(need)} sub={`tienes ${num(have)}`} tone={have >= need ? "good" : have > 0 ? "warn" : "bad"} />
            </Facts>
            <div className="mc-s">{have === 0 ? "No tienes recicladores: se fabrican con Astillero pequeño 4." : have < need ? "Con los que tienes harán falta varios viajes." : "Con los que tienes te lo llevas todo en un viaje."}</div>
          </>
        ),
        actions: <button className="btn small pri" onClick={() => onPlan(recyclePlan(site))}>Reciclar</button>,
      };
    }

    case "nido": {
      const n = game.nests.find((x) => x.id === at.id);
      if (!n) return null;
      const intel = n.intel;
      return {
        tone: "pirata", icon: <Skull />, kicker: `Nido pirata · ${PIRATE_TIERS[n.tier - 1]?.name ?? `nivel ${n.tier}`}`, title: `${n.name} ${at3(n.coords)}`,
        body: (
          <>
            {intel && (
              <Facts>
                <Fact k="Naves" v={num(countShips(intel.ships))} />
                <Fact k="Defensas" v={num(countShips(intel.defenses))} />
                <Fact k="Informe de hace" v={duration(game.now - intel.at)} />
              </Facts>
            )}
            <Versus p={seenNest(game, n)} />
            {intel ? (
              <>
                {intel.loot.ferrita + intel.loot.silicio + intel.loot.helio3 > 0 && <section className="mc-sec"><div className="mc-h"><span>Botín</span></div><Amts res={intel.loot} /></section>}
                <FleetBreakdown ships={intel.ships} title="Flota" />
                <FleetBreakdown ships={intel.defenses} title="Defensas" />
              </>
            ) : (
              <IntelSteps steps={[{ text: "Posición y nivel", ok: true }, { text: "Fuerza aproximada", ok: true }, { text: "Naves, defensas y botín", ok: false, need: probeNeed(game) }]} />
            )}
          </>
        ),
        actions: (
          <>
            <button className={`btn small ${intel ? "" : "pri"}`} onClick={() => onPlan({ kind: "espionaje", target: { type: "nido", nestId: n.id } })}>{intel ? "Volver a espiar" : "Espiar"}</button>
            <button className={`btn small ${intel ? "pri" : ""}`} onClick={() => onPlan({ kind: "ataque", target: { type: "nido", nestId: n.id } })}>Atacar</button>
          </>
        ),
      };
    }

    case "senal": {
      const n = game.nests.find((x) => x.id === at.id);
      if (!n) return null;
      return {
        tone: "warn", icon: <Radar />, kicker: "Señal pirata sin confirmar", title: `Sistema [${n.coords.galaxy}:${n.coords.system}]`,
        body: <IntelSteps steps={[{ text: "Algo pirata se mueve aquí", ok: true }, { text: "Qué banda es y su fuerza", ok: false, need: "explora el sistema" }]} />,
        actions: (
          <button className="btn small pri" onClick={() => onPlan({ kind: "exploracion", target: { type: "sistema", coords: { galaxy: n.coords.galaxy, system: n.coords.system, position: 1 } } })}>Explorar con una sonda</button>
        ),
      };
    }

    case "mundo": {
      const w = (game.world?.worlds ?? []).find((x) => x.id === at.id);
      if (!w) return null;
      const civ = (game.world?.diplomacy?.civs ?? []).find((c) => c.name === w.group);
      const st = civ ? DIPLO_STATUS[diploStatus(civ)] : null;
      const intel = worldIntel(game, w);
      return {
        tone: st?.tone === "good" ? "good" : st?.tone === "bad" ? "bad" : "info", icon: <Globe />,
        kicker: `${NPC_WORLD_KINDS[w.kind].name} de ${w.group}`, title: `${w.name} ${at3(w.coords)}`,
        body: (
          <>
            <Facts>
              <Fact k="Nivel" v={w.level} />
              {st && <Fact k="Relación" v={st.name} tone={st.tone === "info" ? undefined : st.tone} />}
              {intel && <Fact k="Guarnición" v={num(countShips(intel.ships))} sub={`${num(countShips(intel.defenses))} defensas · ${intel.at === null ? "Embajada" : `hace ${duration(game.now - intel.at)}`}`} />}
            </Facts>
            <Versus p={seenWorld(game, w)} />
            {intel ? (
              <>
                <FleetBreakdown ships={intel.ships} title="Naves" />
                <FleetBreakdown ships={intel.defenses} title="Defensas" />
              </>
            ) : (
              <IntelSteps
                steps={[{ text: "Dueño, nivel y poder", ok: true }, { text: "Naves y defensas", ok: false, need: probeNeed(game) }]}
                note={`Con Embajada ${EMBASSY.intelLevel} las ves siempre al día, sin sondas.`}
              />
            )}
          </>
        ),
        actions: (
          <>
            <button className="btn small" onClick={() => onPlan({ kind: "espionaje", target: { type: "mundo", worldId: w.id } })}>Espiar</button>
            <button className="btn small danger" onClick={() => onPlan({ kind: "ataque", target: { type: "mundo", worldId: w.id } })}>Atacar</button>
          </>
        ),
      };
    }

    case "cuerpo": {
      const sys = systemAt(game, at);
      const b = sys.bodies.find((x) => x.id === at.id);
      if (!b) return null;
      const coords = { galaxy: at.galaxy, system: at.system, position: b.position };
      const p = ownerOf(game, coords, b.id);
      const where = `${p?.name ?? b.name} ${at3(coords)}`;
      const icon = b.kind === "luna" ? <Moon /> : b.kind === "asteroide" ? <Mountain /> : <Globe />;
      const type = bodyTypeName(b.type);
      if (p?.owner && p.owner !== game.player.id) return { tone: "player", icon, kicker: "Asentamiento de otro jugador", title: where, body: hidden };
      const bonus = bonusParts(p?.bonus ?? b.bonus);
      const bonusRow = bonus.length > 0 && <section className="mc-sec"><div className="mc-h"><span>Bonos de producción</span></div><div className="mc-models">{bonus.map(([r, pct]) => <span key={r}><ResIcon r={r} size={14} /> <b className="mono">+{pct} %</b></span>)}</div></section>;
      if (p) {
        const { fleet, civil } = dockedFleet(p);
        const n = countShips(fleet);
        return {
          tone: p.id === game.homeId ? "own" : "good", icon, kicker: p.id === game.homeId ? "Tu capital" : `Tu ${SETTLEMENT_NAMES[p.kind].toLowerCase()}`, title: where,
          body: (
            <>
              <Facts>
                <Fact k="Tipo" v={type} />
                <Fact k="Casillas" v={`${num(usedFields(p))} / ${num(p.fields)}`} />
                <Fact k="Defensas" v={num(countShips(p.defenses))} />
                <Fact k="Flota" v={n > 0 ? num(n) : "Ninguna"} sub={civil > 0 ? `y ${num(civil)} civiles` : undefined} />
              </Facts>
              {p.biome && <div className="mc-s"><b>{BIOMES[p.biome].name}.</b> {BIOMES[p.biome].description}</div>}
              {bonusRow}
            </>
          ),
          actions: (
            <>
              <button className="btn small pri" onClick={() => onOpen(p.id, "planeta")}>Ir a {p.name}</button>
              {n > 0 && <button className="btn small" onClick={() => props.onPick({ type: "planeta", id: p.id })}>Ver la flota</button>}
            </>
          ),
        };
      }
      const o = bodyOptions(game, sys, b);
      const hab = b.kind === "planeta" ? habitability(game, coords, b) : null;
      const reserved = b.kind === "planeta" && natalReserved(game, sys, b.position);
      return {
        tone: reserved ? "player" : "info", icon, kicker: reserved ? "Planeta natal reservado" : b.kind === "luna" ? "Luna libre" : b.kind === "asteroide" ? "Asteroide libre" : "Planeta libre", title: where,
        body: (
          <>
            <Facts>
              <Fact k="Tipo" v={type} />
              {b.kind === "luna" ? <Fact k="Tamaño" v={<span className="cap">{MOON_SIZE_NAMES[moonSize(game.seed, at.galaxy, at.system, b.id)]}</span>} /> : <Fact k="Casillas" v={num(b.fields)} />}
              {hab !== null && <Fact k="Habitabilidad" v={hab} sub={hab !== b.habitability ? "terraformado" : undefined} tone={hab >= 60 ? "good" : undefined} />}
            </Facts>
            {b.biome && <div className="mc-s"><b>{BIOMES[b.biome].name}.</b> {BIOMES[b.biome].description}</div>}
            {bonusRow}
            {o.terraforming && <div className="small effect">Terraformadora en órbita</div>}
            {o.mining && <div className="small effect">Flota minera trabajando aquí</div>}
            {o.enRoute && <div className="small effect">Nave de asentamiento de camino</div>}
            {b.kind === "planeta" && o.why && <div className="mc-s">{o.why}</div>}
          </>
        ),
        actions: o.actions.length > 0 && !o.enRoute && (
          <>
            {o.actions.map((a) => <button key={a.kind} className={`btn small ${a.pri ? "pri" : ""}`} onClick={() => onPlan({ kind: a.kind, target: { type: "cuerpo", coords, body: b.id } })}>{a.label}</button>)}
          </>
        ),
      };
    }

    case "cumulo": {
      const sys = systemAt(game, at);
      if (at.id >= systemClusters(game, sys).length) return null;
      const c = liveClusterAt(game, sys, at.id);
      const explored = isExplored(game, sys);
      const target = { type: "cumulo" as const, coords: { ...c.coords }, slot: c.slot };
      const doing = (m: Mission) => m.target.type === "cumulo" && m.target.slot === c.slot && m.target.coords.galaxy === at.galaxy && m.target.coords.system === at.system;
      const probe = game.missions.some((m) => m.kind === "exploracion" && m.phase === "ida" && doing(m));
      const miners = game.missions.filter((m) => m.kind === "mineria" && doing(m)).length;
      return {
        tone: "gold", icon: <Pickaxe />, kicker: "Cúmulo de asteroides", title: c.name,
        body: (
          <>
            <Facts>
              <Fact k="Tamaño" v={CLUSTER_SIZE_NAMES[c.size]} />
              {c.empty ? <Fact k="Otro llega en" v={left(c.respawnAt ?? game.now)} /> : c.scanned && <Fact k="Mena" v={num(c.left)} sub={`${c.asteroids.filter((a) => a.left > 0).length} asteroides`} />}
              <Fact k="Tus mineras" v={miners > 0 ? num(miners) : "Ninguna"} sub={miners > 0 ? (miners === 1 ? "flota" : "flotas") : undefined} />
            </Facts>
            {c.scanned && !c.empty && <OreBar v={c} />}
            {!c.scanned && !c.empty && <IntelSteps steps={[{ text: "Tamaño y posición", ok: true }, { text: "Qué mena lleva cada asteroide", ok: false, need: explored ? "prospéctalo con una sonda" : "explora el sistema" }]} />}
          </>
        ),
        actions: explored && !c.empty && (
          <>
            <button className="btn small pri" onClick={() => onPlan({ kind: "mineria", target })}>Minar</button>
            <button className="btn small" disabled={probe} onClick={() => onPlan({ kind: "exploracion", target })}>{probe ? "Sonda en camino" : c.scanned ? "Reescanear" : "Prospectar"}</button>
          </>
        ),
      };
    }

    case "suceso": {
      const e = (game.world?.events ?? []).find((x) => x.id === at.id);
      if (!e) return null;
      const def = WORLD_EVENTS[e.kind];
      const known = eventShipsKnown(e, game);
      const flying = e.departAt != null && e.arriveAt != null && e.departAt <= game.now && e.arriveAt > game.now;
      return {
        tone: def.side === "amiga" ? "good" : def.side === "enemiga" ? "pirata" : "gold", icon: EV_ICON[e.kind], kicker: `Suceso · ${def.name}`, title: e.title,
        body: (
          <>
            <div className="small">{e.text}</div>
            {flying && <Progress value={(game.now - e.departAt!) / (e.arriveAt! - e.departAt!)} from={e.fromName ?? "Origen"} to={e.placeName} />}
            <Facts>
              {flying && <Fact k="Llega en" v={left(e.arriveAt!)} />}
              {e.battleAt != null && (e.battleAt > game.now ? <Fact k="Empieza en" v={left(e.battleAt)} tone="warn" /> : <Fact k="Batalla" v="En curso" tone="bad" />)}
              {!flying && e.endAt > game.now && <Fact k="Termina en" v={left(e.endAt)} />}
              {e.ships && <Fact k="Naves" v={num(countShips(e.ships))} />}
              {(e.reward ?? 0) > 0 && <Fact k="Pago" v={`${num(e.reward!)} cr`} tone="good" />}
            </Facts>
            {known ? <><Versus p={seenFleet(game, known)} /><FleetBreakdown ships={known} /></> : e.ships ? (
              <IntelSteps steps={[{ text: "Cuántas naves son", ok: true }, { text: "Qué naves lleva y su fuerza", ok: false, need: probeNeed(game) }]} />
            ) : null}
            {e.sides?.map((sd) => <Versus key={sd.name} name={sd.name} p={seenFleet(game, { ...sd.ships, ...(sd.defenses ?? {}) })} />)}
            <div className="mc-s">{def.hint}</div>
          </>
        ),
        actions: (
          <>
            {eventRoles(e).map((r) => (
              <button key={r.role} className="btn small" disabled={game.now > r.by} onClick={() => onPlan({ kind: r.kind, target: eventTarget(e, r.role) })}>{r.label}</button>
            ))}
            {e.ships && !known && <button className="btn small" onClick={() => onPlan({ kind: "espionaje", target: { type: "suceso", eventId: e.id, coords: { ...e.coords } } })}>Espiar</button>}
            {e.from && <button className="btn small ghost" onClick={() => onDetail({ type: "npc", id: e.id })}>Detalle</button>}
          </>
        ),
      };
    }
  }
}

export function MapCard(props: Props) {
  const card = buildCard(props);
  if (!card) return null;
  const here = refKey(props.at);
  const others = props.others.filter((o) => refKey(o.ref) !== here);
  return (
    <aside className={`g3-drawer g3-card glass t-${card.tone}`} aria-label={card.title}>
      <div className="g3-card-head">
        <span className="mc-ico" aria-hidden>{card.icon}</span>
        <div className="mc-title">
          <div className="lbl">{card.kicker}</div>
          <b>{card.title}</b>
        </div>
        <button className="icon-btn" onClick={props.onClose} aria-label="Cerrar ficha"><X size={15} /></button>
      </div>
      <div className="mc-body">{card.body}</div>
      {card.actions && <div className="row nomt mc-actions">{card.actions}</div>}
      {others.length > 0 && (
        <div className="mc-others">
          <span className="mc-k">{props.inside ? "También en el sistema" : "También aquí"}</span>
          {others.map((o) => <button key={o.key} className={`mc-other s-${o.side}`} onClick={() => props.onPick(o.ref)}>{o.label}</button>)}
        </div>
      )}
    </aside>
  );
}
