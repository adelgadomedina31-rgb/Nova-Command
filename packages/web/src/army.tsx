import { useState } from "react";
import {
  AMMO_BY_LOT, AMMO_TYPES, OFFICERS, PILOT_RANKS, SHIP_CLASSES, academyLabel, cancelAcademy, moveAcademy, shortageOf, courseCheck, courseQuote, crewOf,
  crewRank, crewTrainingCheck, enqueueCourse, enqueueCrewTraining, moveOfficer, officerBusy, officerExp, officerLimit, officerTitle,
  recruitCheck, recruitOfficer, xpForStar, advance, dismissOfficer,
  type Experience, type GameState, type Officer, type Planet,
} from "@nova/engine";
import { CostLine, QueuePanel, ShortageNote, type Act, type QueueEntry } from "./common";
import { duration, num } from "./format";

/** Nombre de cualquier unidad de las colas (nave, defensa o lote de munición). */
export function unitName(id: string): string {
  const c = SHIP_CLASSES[id];
  if (c) return c.name;
  const lot = AMMO_BY_LOT[id];
  if (lot) return `lotes de munición ${AMMO_TYPES[lot.type]!.name.toLowerCase()}`;
  return id;
}

/** ★★★☆☆☆ */
export function Stars({ e }: { e: Pick<Experience, "stars"> }) {
  return (
    <span className="stars" aria-label={`${e.stars} de 6 estrellas`}>
      {"★".repeat(e.stars)}
      <span className="off">{"★".repeat(6 - e.stars)}</span>
    </span>
  );
}

/** Rango de la tripulación de una clase, para listas. */
export function CrewBadge({ planet, id }: { planet: Planet; id: string }) {
  const c = SHIP_CLASSES[id];
  if (!c || c.immobile || !c.combatant) return null;
  const e = crewOf(planet, id);
  return (
    <span className={`crew lv${e.level}`} title="Tripulación: sube con batallas y con la academia">
      {crewRank(e)} <Stars e={e} />
    </span>
  );
}

const hoursMs = (game: GameState, planet: Planet, h: number) => (h * 3_600_000) / game.speed / (1 + 0.1 * (planet.buildings.academia ?? 0));

/** Progreso hacia la próxima estrella (0..1). */
function starProgress(e: Experience, maxLevel: number): number {
  if (e.level >= maxLevel && e.stars >= 6) return 1;
  return Math.min(1, e.xp / xpForStar(e.level, e.stars + 1));
}

/* ───────────── Pestaña Academia ───────────── */

export function AcademyView({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const lvl = planet.buildings.academia ?? 0;
  const limit = officerLimit(game);
  const recruit = recruitCheck(game, planet.id);
  const combat = Object.keys({ ...planet.ships, ...Object.fromEntries(planet.damaged.map((d) => [d.id, 1])), ...planet.crews }).filter(
    (id) => SHIP_CLASSES[id]?.combatant && !SHIP_CLASSES[id]?.immobile,
  );
  return (
    <>
      <section className="panel intro">
        <div className="lbl">Academia espacial · {planet.name} · nivel {lvl}</div>
        {lvl === 0 ? (
          <div>
            Aquí no hay academia. Constrúyela en Planeta → Ciencia (pide Laboratorio 2 y Hangar 1). Forma a los oficiales que mandan tus
            flotas y entrena a las tripulaciones hasta Experimentado.
          </div>
        ) : (
          <div className="small">
            Un oficial más por nivel ({game.officers.length}/{limit}). Cursos de oficial hasta el nivel {Math.min(4, Math.floor(lvl / 2))}; pilotos
            hasta {PILOT_RANKS[Math.min(2, lvl)]}. Lo demás solo se gana combatiendo, y la experiencia se pierde con las naves.
          </div>
        )}
      </section>

      <h2 className="branch">Oficiales ({game.officers.length}/{limit})</h2>
      <div className="cards">
        {game.officers.map((o) => (
          <OfficerCard key={o.id} o={o} game={game} planet={planet} act={act} />
        ))}
        <div className={`card ${lvl === 0 ? "locked" : ""}`}>
          <div className="card-title">Formar un oficial</div>
          <div className="muted small">Sale como Líder de escuadrón (nivel 1). Su nivel es el del comandante en combate: más daño, más naves sin perder cohesión, más moral y mejor retirada.</div>
          <CostLine cost={OFFICERS.recruitCost} have={planet.resources} />
          <div className="small">{num(OFFICERS.recruitCredits)} créditos</div>
          <button className={`btn ${recruit.ok ? "pri" : ""}`} disabled={!recruit.ok} onClick={() => act((g, now) => recruitOfficer(g, planet.id, now, advance))}>
            Formar
          </button>
          {!recruit.ok && <div className="small why">{recruit.reason}</div>}
        </div>
      </div>

      <h2 className="branch">Tripulaciones en {planet.name}</h2>
      {combat.length === 0 ? (
        <div className="panel muted small">No hay naves de combate en este planeta.</div>
      ) : (
        <div className="cards">
          {combat.map((id) => (
            <CrewCard key={id} id={id} game={game} planet={planet} act={act} />
          ))}
        </div>
      )}
    </>
  );
}

function OfficerCard({ o, game, planet, act }: { o: Officer; game: GameState; planet: Planet; act: Act }) {
  const [confirm, setConfirm] = useState(false);
  const e = officerExp(o);
  const busy = officerBusy(game, o);
  const mission = o.missionId != null ? game.missions.find((m) => m.id === o.missionId) : undefined;
  const inCourse = game.planets.some((p) => p.academy.some((a) => a.kind === "oficial" && a.officerId === o.id));
  const course = courseCheck(game, planet.id, o.id, { wait: true });
  const strictCourse = courseCheck(game, planet.id, o.id);
  const next = courseQuote(e.level + 1);
  const base = game.planets.find((p) => p.id === o.planetId);
  return (
    <div className="card officer">
      <div className="card-head">
        <div className="card-title">{o.name}</div>
        <div className="level">Nivel {e.level}</div>
      </div>
      <div className="small">
        <b>{officerTitle(o)}</b> <Stars e={e} /> <span className="muted">· {o.trait}</span>
      </div>
      <div className="bar thin"><span style={{ width: `${Math.round(starProgress(e, 10) * 100)}%` }} /></div>
      <div className="small muted">
        {o.battles} {o.battles === 1 ? "batalla" : "batallas"} · {o.victories} {o.victories === 1 ? "victoria" : "victorias"} · manda hasta{" "}
        {num(8 + 6 * (e.level + e.stars / 6))} puntos sin perder cohesión
      </div>
      <div className="small">
        {mission ? <span className="good">En misión</span> : inCourse ? <span className="good">En un curso</span> : <>Libre en {base?.name ?? "?"}</>}
      </div>
      {!busy && game.planets.length > 1 && (
        <label className="small row nomt">
          Base
          <select className="sel" value={o.planetId} onChange={(ev) => act((g) => moveOfficer(g, o.id, ev.target.value))}>
            {game.planets.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </label>
      )}
      {!busy && o.planetId === planet.id && (planet.buildings.academia ?? 0) > 0 && (
        <>
          {course.ok && <CostLine cost={next.cost} have={planet.resources} />}
          {course.ok && <div className="small muted">{num(next.credits)} créditos · ⏱ {duration(hoursMs(game, planet, next.hours))}</div>}
          {course.ok && <ShortageNote s={shortageOf(game, planet, next.cost)} credits={Math.max(0, Math.ceil(next.credits - game.credits))} />}
          <button
            className={`btn ${course.ok ? (strictCourse.ok ? "pri" : "queue") : ""}`}
            disabled={!course.ok}
            onClick={() => act((g, now) => enqueueCourse(g, planet.id, o.id, now, advance, { wait: true }))}
          >
            {course.ok && !strictCourse.ok ? "Encolar curso" : "Curso"} → nivel {e.level + 1}
          </button>
          {!course.ok && <div className="small why">{course.reason}</div>}
        </>
      )}
      {!busy &&
        (!confirm ? (
          <button className="btn ghost small" onClick={() => setConfirm(true)}>Dar de baja…</button>
        ) : (
          <div className="row nomt">
            <button className="btn danger small" onClick={() => act((g) => dismissOfficer(g, o.id))}>Sí, dar de baja</button>
            <button className="btn ghost small" onClick={() => setConfirm(false)}>No</button>
          </div>
        ))}
    </div>
  );
}

function CrewCard({ id, game, planet, act }: { id: string; game: GameState; planet: Planet; act: Act }) {
  const e = crewOf(planet, id);
  const ships = (planet.ships[id] ?? 0) + planet.damaged.filter((d) => d.id === id).length;
  const check = crewTrainingCheck(game, planet.id, id, { wait: true });
  const strict = crewTrainingCheck(game, planet.id, id);
  return (
    <div className="card">
      <div className="card-head">
        <div className="card-title">{SHIP_CLASSES[id]!.name}</div>
        <div className="level">{num(ships)} naves</div>
      </div>
      <div className="small">
        <b>{crewRank(e)}</b> <Stars e={e} />
      </div>
      <div className="bar thin"><span style={{ width: `${Math.round(starProgress(e, 5) * 100)}%` }} /></div>
      <div className="small muted">Puntería y aguante de la moral: +7 % por nivel. Las naves nuevas llegan con reclutas y bajan la media.</div>
      {check.ok ? (
        <>
          <CostLine cost={check.value.cost} have={planet.resources} />
          <div className="small muted">{num(check.value.credits)} créditos · ⏱ {duration(hoursMs(game, planet, check.value.hours))}</div>
          <ShortageNote s={shortageOf(game, planet, check.value.cost)} credits={Math.max(0, Math.ceil(check.value.credits - game.credits))} />
          <button className={`btn ${strict.ok ? "pri" : "queue"}`} onClick={() => act((g, now) => enqueueCrewTraining(g, planet.id, id, now, advance, { wait: true }))}>
            {strict.ok ? "Entrenar" : "Encolar"} → {PILOT_RANKS[check.value.target]}
          </button>
        </>
      ) : (
        <div className="small why">{check.reason}</div>
      )}
    </div>
  );
}

export function AcademyQueue({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  if (planet.academy.length === 0) return null;
  const items: QueueEntry[] = planet.academy.map((it, i) => ({
    key: `${i}-${it.kind}-${it.kind === "oficial" ? it.officerId : it.classId}`,
    title: academyLabel(game, it),
    glyph: <span aria-hidden>{it.kind === "oficial" ? "★" : "⛭"}</span>,
    start: it.startedAt,
    end: it.finishAt,
    shortage: it.startedAt === null ? shortageOf(game, planet, it.cost) : null,
    creditsShort: it.startedAt === null && game.credits < it.creditCost ? Math.ceil(it.creditCost - game.credits) : undefined,
  }));
  return (
    <QueuePanel
      title={`Academia · ${planet.name}`}
      items={items}
      now={game.now}
      max={OFFICERS.maxQueue}
      onMove={(from, to) => act((g, now) => moveAcademy(g, planet.id, from, to, now, advance))}
      onRemove={(i) => act((g, now) => cancelAcademy(g, planet.id, i, now, advance))}
      refundText="¿Cancelar el curso? Se devuelve todo lo cobrado."
    />
  );
}
