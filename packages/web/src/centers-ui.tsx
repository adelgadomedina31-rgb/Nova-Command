/**
 * Centro principal de una luna, colonia o puesto avanzado: qué abre cada
 * nivel y los envíos automáticos con sus propios cargueros. Va arriba en la
 * pantalla del asentamiento; la Logística enseña el resumen de todos.
 */
import { useState, type ReactNode } from "react";
import {
  BUILDINGS, BUILDING_IDS, CARGO_GROUPS, CARGO_GROUP_IDS, CENTER_EXPORTS, CENTER_OF, ROUTE_PAUSE_TEXT, SHIP_CLASSES, SETTLEMENT_NAMES, canHostFleet, centerFleet, centerLevel,
  centerReady, centerRouteOf, centerTier, exportNow, isCenter, isRouteEscort, placementLock, setExports,
  type ExportsPatch, type GameState, type Planet, type Route,
} from "@nova/engine";
import { NumInput, PctSlider, QuickQty, type Act } from "./common";
import { clock, num } from "./format";
import { RiskLine, shipsLine } from "./logistics-ui";
import { Amts, GoodsLine } from "./res";

/** Edificios que abre un nivel del centro en ese asentamiento. */
function opensAt(game: GameState, planet: Planet, level: number): string[] {
  return BUILDING_IDS.filter((b) => !isCenter(b) && centerTier(b) === level && !placementLock(planet, b, game)).map((b) => BUILDINGS[b].name);
}

/** Estado de los envíos de un centro en una palabra y su color. */
function exportStatus(game: GameState, r: Route): { cls: string; text: string; detail?: string } {
  const m = r.missionId != null ? game.missions.find((x) => x.id === r.missionId) : undefined;
  if (m) return { cls: "victoria", text: m.phase === "ida" ? "En viaje" : "De vuelta" };
  if (!r.center?.on) return { cls: "", text: "Parados" };
  if (r.pause && r.pause.reason !== "nada") return { cls: "derrota", text: ROUTE_PAUSE_TEXT[r.pause.reason], detail: r.pause.detail };
  return { cls: "", text: r.center.mode === "cantidad" ? "Juntando carga" : "Esperando", detail: r.pause?.detail };
}

/** Viaje en curso o próxima salida. */
function TripLine({ game, r }: { game: GameState; r: Route }) {
  const m = r.missionId != null ? game.missions.find((x) => x.id === r.missionId) : undefined;
  const s = exportStatus(game, r);
  if (m) {
    const from = m.phase === "ida" ? m.departAt : m.arriveAt;
    const to = m.phase === "ida" ? m.arriveAt : m.returnAt;
    const k = Math.max(0, Math.min(1, (game.now - from) / Math.max(1, to - from)));
    return (
      <div className="ctr-trip">
        <div className="small">
          {m.phase === "ida" ? <>Llegan {clock(m.arriveAt)} con <Amts res={m.cargo} /> {m.goods && <GoodsLine goods={m.goods} />}</> : <>Carga entregada. Vuelven {clock(m.returnAt)}</>}
        </div>
        <div className="convoy-bar"><i style={{ width: `${k * 100}%` }} /></div>
      </div>
    );
  }
  if (!r.center?.on) return null;
  return (
    <div className={`small ${s.cls === "derrota" ? "bad" : "muted"}`}>
      {s.detail ? `${s.detail}. ` : ""}{r.nextTryAt ? `${r.pause ? "Lo revisan otra vez" : "Próxima salida"} ${clock(r.nextTryAt)}` : ""}
    </div>
  );
}

export function CenterPanel({ game, planet, act, children }: { game: GameState; planet: Planet; act: Act; children: ReactNode }) {
  const level = centerLevel(planet);
  const name = BUILDINGS[CENTER_OF[planet.kind]].name;
  if (level <= 0) {
    const first = opensAt(game, planet, 1);
    return (
      <section className="panel ctr-first">
        <h2>Empieza por {name}</h2>
        <div className="small">
          Es el edificio principal de {planet.kind === "luna" ? "la luna" : planet.kind === "puesto" ? "el puesto avanzado" : "la colonia"}: hasta que esté en pie no se construye nada más aquí. No ocupa casilla.
        </div>
        <div className="cards ctr-card">{children}</div>
        <div className="small"><b>Al terminarlo podrás construir:</b> <span className="muted">{first.join(", ")}.</span></div>
        <div className="small"><b>Y tendrá cargueros propios:</b> <span className="muted">{shipsLine(centerFleet(1))}, que llevan solos lo que sobra a tu planeta natal.</span></div>
      </section>
    );
  }
  const more = opensAt(game, planet, level + 1);
  return (
    <section className="panel ctr-panel">
      <div className="cmd-row">
        <h2>{name}</h2>
        <span className="chip">Nivel {level}</span>
      </div>
      <div className="small muted">
        Nivel {level + 1}: {more.length > 0 ? <>abre {more.join(", ")}; </> : null}cargueros: {shipsLine(centerFleet(level + 1))}{planet.kind === "luna" ? "; 3 casillas más" : ""}.
      </div>
      <ExportsBox game={game} planet={planet} act={act} />
    </section>
  );
}

function ExportsBox({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const r = centerRouteOf(game, planet.id);
  const c = r?.center;
  const [amount, setAmount] = useState<string | null>(null);
  const [esc, setEsc] = useState<Record<string, string> | null>(null);
  if (!r || !c) return null;
  const set = (patch: ExportsPatch) => act((g, now) => setExports(g, planet.id, patch, now));
  const flying = r.missionId != null ? game.missions.find((m) => m.id === r.missionId) : undefined;
  const have = (id: string) => (planet.ships[id] ?? 0) + (flying?.ships[id] ?? 0);
  const escorts = Object.keys(SHIP_CLASSES).filter((id) => isRouteEscort(id) && (have(id) > 0 || (r.escort?.[id] ?? 0) > 0));
  const escVal = (id: string) => esc?.[id] ?? String(r.escort?.[id] ?? "");
  const to = game.planets.find((p) => p.id === r.to);
  const status = exportStatus(game, r);
  const lost = Object.values(c.lost).reduce((a, n) => a + n, 0);
  return (
    <div className="ctr-exports">
      <div className="ctr-head">
        <b>Envíos a {to?.name ?? "tu planeta natal"}</b>
        <span className={`pill ${status.cls}`}>{status.text}</span>
        <span className="spacer" />
        <button className="btn small" disabled={r.missionId != null} onClick={() => act((g, now) => exportNow(g, planet.id, now))}>Enviar ahora</button>
        <button className={`btn small ${c.on ? "ghost" : "pri"}`} onClick={() => set({ on: !c.on })}>{c.on ? "Parar envíos" : "Activar envíos"}</button>
      </div>
      <TripLine game={game} r={r} />
      <div className="small">
        En el hangar del centro: {shipsLine(centerReady(game, r)) || "ninguno, están de viaje"}
        {lost > 0 && <span className="warn"> · reponiendo {lost} {lost === 1 ? "perdido" : "perdidos"}{c.rebuildAt ? `, el próximo ${clock(c.rebuildAt)}` : ""}</span>}
        {r.trips > 0 && <span className="muted"> · {num(r.trips)} {r.trips === 1 ? "viaje" : "viajes"}, {num(r.sent ?? 0)} unidades enviadas</span>}
      </div>
      <RiskLine game={game} r={r} />

      <details className="ctr-config">
        <summary>Configurar envíos</summary>
        <div className="ctr-grid">
          <div className="ctr-field">
            <span className="small muted">Cuándo salen</span>
            <div className="seg">
              <button className={c.mode === "tiempo" ? "on" : ""} aria-pressed={c.mode === "tiempo"} onClick={() => set({ mode: "tiempo" })}>Cada cierto tiempo</button>
              <button className={c.mode === "cantidad" ? "on" : ""} aria-pressed={c.mode === "cantidad"} onClick={() => set({ mode: "cantidad" })}>Al juntar carga</button>
            </div>
            {c.mode === "tiempo" ? (
              <div className="ctr-hours" role="group" aria-label="Horas entre salidas">
                {CENTER_EXPORTS.everyChoices.map((h) => (
                  <button key={h} className={`btn small ${c.everyH === h ? "pri" : "ghost"}`} aria-pressed={c.everyH === h} onClick={() => set({ everyH: h })}>{h} h</button>
                ))}
              </div>
            ) : (
              <div className="row nomt">
                <NumInput min={CENTER_EXPORTS.minLoad} value={amount ?? String(c.amount)} onChange={setAmount} aria-label="Unidades que juntar" />
                <span className="small muted">unidades</span>
                <button className="btn small pri" disabled={amount == null || Number(amount) === c.amount} onClick={() => { set({ amount: Number(amount) }); setAmount(null); }}>Guardar</button>
              </div>
            )}
          </div>
          <label className="ctr-field">
            <span className="small muted">Destino</span>
            <select className="sel" value={r.to} onChange={(e) => set({ to: e.target.value })}>
              {game.planets.filter((p) => p.id !== planet.id).map((p) => <option key={p.id} value={p.id}>{p.name}{p.id === game.homeId ? " (natal)" : ""}</option>)}
            </select>
          </label>
          <div className="ctr-field">
            <PctSlider label="Reserva: parte de cada almacén que se queda aquí" value={c.keepPct} onCommit={(v) => set({ keepPct: v })} />
            <span className="small muted">Lo que espera tu próxima obra tampoco se envía.</span>
          </div>
        </div>
        <div className="ctr-field">
          <span className="small muted">Qué se envía</span>
          <div className="ctr-groups">
            {CARGO_GROUP_IDS.map((g) => (
              <button key={g} className={`ctr-group ${c.groups[g] ? "on" : ""}`} aria-pressed={!!c.groups[g]} onClick={() => set({ groups: { [g]: !c.groups[g] } })}>{CARGO_GROUPS[g].name}</button>
            ))}
          </div>
        </div>
        <div className="ctr-field">
          <span className="small muted">Escolta con tus naves (viaja, combate y vuelve aquí)</span>
          {escorts.length === 0 ? (
            <div className="small">
              {canHostFleet(planet)
                ? `No hay naves de guerra en ${planet.name}. Despliega algunas desde Flotas.`
                : `Para tener escolta aquí, construye antes ${planet.kind === "luna" ? "el Dique lunar" : "el Muelle de atraque"} y despliega naves de guerra.`}
            </div>
          ) : (
            <>
              <div className="picker">
                {escorts.map((id) => (
                  <label key={id} className="pick">
                    <span>{SHIP_CLASSES[id]!.name} <span className="muted small">(de {have(id)})</span></span>
                    <span className="row nomt">
                      <NumInput min={0} max={have(id)} placeholder="0" value={escVal(id)} onChange={(s) => setEsc({ ...esc, [id]: s })} />
                      <QuickQty value={escVal(id) || "0"} onChange={(s) => setEsc({ ...esc, [id]: s })} max={have(id)} label={SHIP_CLASSES[id]!.name} />
                    </span>
                  </label>
                ))}
              </div>
              <div className="row nomt">
                <button className="btn small pri" disabled={!esc} onClick={() => { set({ escort: Object.fromEntries(escorts.map((id) => [id, Number(escVal(id)) || 0])) }); setEsc(null); }}>Guardar escolta</button>
              </div>
            </>
          )}
        </div>
      </details>
    </div>
  );
}

/** Resumen de los cargueros de todos los centros (pantalla Logística). */
export function CentersLogistics({ game, onOpen }: { game: GameState; onOpen: (planetId: string) => void }) {
  const routes = game.routes.filter((r) => r.center);
  const waiting = game.planets.filter((p) => p.id !== game.homeId && centerLevel(p) <= 0);
  if (routes.length === 0 && waiting.length === 0) return null;
  return (
    <section className="panel">
      <div className="lbl">Cargueros de los centros principales ({routes.length})</div>
      <div className="small muted">Cada luna, colonia y puesto envía solo lo que le sobra con sus propios cargueros. No cuentan para el límite de rutas y el centro pone el hélix.</div>
      <div className="route-list">
        {routes.map((r) => {
          const p = game.planets.find((x) => x.id === r.from);
          if (!p) return null;
          const s = exportStatus(game, r);
          const c = r.center!;
          return (
            <div key={r.id} className="route-card">
              <div className="route-top">
                <span className={`pill ${s.cls}`}>{s.text}</span>
                <b>{p.name} → {game.planets.find((x) => x.id === r.to)?.name ?? "?"}</b>
                <span className="small muted">
                  {c.mode === "tiempo" ? `cada ${c.everyH} h` : `al juntar ${num(c.amount)}`} · {num(r.sent ?? 0)} enviados
                </span>
                <span className="spacer" />
                <button className="btn ghost small" onClick={() => onOpen(p.id)}>Configurar</button>
              </div>
              <TripLine game={game} r={r} />
              {r.escort && <div className="small">Escolta: {shipsLine(r.escort)}</div>}
              <RiskLine game={game} r={r} />
            </div>
          );
        })}
        {waiting.map((p) => (
          <div key={p.id} className="route-card">
            <div className="route-top">
              <span className="pill">Sin centro</span>
              <b>{p.name}</b>
              <span className="small muted">{SETTLEMENT_NAMES[p.kind]}: construye {BUILDINGS[CENTER_OF[p.kind]].name} para tener cargueros</span>
              <span className="spacer" />
              <button className="btn ghost small" onClick={() => onOpen(p.id)}>Abrir</button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
