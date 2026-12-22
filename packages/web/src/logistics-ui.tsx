/**
 * Fase 7: pantalla «Logística». Las rutas entre tus asentamientos con sus
 * reglas (exportar excedente, importar stock mínimo), su estado (en viaje o en
 * pausa con el motivo), los convoyes en vuelo y el formulario para crear o
 * cambiar una ruta.
 */
import { useState } from "react";
import {
  GOODS, ITEM_NAMES, LOGISTICS, RESOURCES, ROUTE_PAUSE_TEXT, SHIP_CLASSES, activeRoutes, createRoute, editRoute, isRouteCarrier, isRouteEscort,
  routeConvoys, routeItemName, routeLimit, routeLock, routePlan, routeRisk, stockOf, stopRoute,
  type GameState, type Planet, type Route, type RouteItem, type RouteRule, type ItemId,
} from "@nova/engine";
import { CentersLogistics } from "./centers-ui";
import { NumInput, QuickQty, type Act } from "./common";
import { clock, num } from "./format";
import { Amts, GoodsLine, ItemIcon } from "./res";

export const shipsLine = (ships: Record<string, number> | undefined) =>
  Object.entries(ships ?? {}).filter(([, n]) => n > 0).map(([id, n]) => `${num(n)} × ${(SHIP_CLASSES[id]?.name ?? id).toLowerCase()}`).join(", ");

const SECURITY_NAME = { alta: "seguridad alta", baja: "seguridad baja", sin_ley: "sin ley" } as const;

/** Fase 9: riesgo de emboscada pirata por viaje (seguridad del tramo, nidos cerca y escolta). */
export function RiskLine({ game, r }: { game: GameState; r: Pick<Route, "from" | "to" | "escort" | "ambushes"> }) {
  const risk = routeRisk(game, r);
  if (!risk) return null;
  const pct = Math.round(risk.chance * 1000) / 10;
  const tone = pct >= 10 ? "bad" : pct >= 4 ? "warn" : "good";
  return (
    <div className="small route-risk" title="Los piratas atacan los convoyes al llegar. Cuenta la peor región del tramo (origen, punto medio y destino), los nidos a pocos sistemas del tramo, las civilizaciones en guerra contigo y la escolta: dos fragatas de escolta lo dejan en la mitad, seis en la cuarta parte.">
      <span>Riesgo de emboscada por viaje: <b className={`mono t-${tone}`}>{pct.toLocaleString("es-ES")} %</b></span>
      <span className="risk-meter"><i style={{ width: `${Math.min(100, (risk.chance / 0.6) * 100)}%` }} /></span>
      <span className="muted">
        {SECURITY_NAME[risk.security]}{risk.nests > 0 ? ` · ${risk.nests} ${risk.nests === 1 ? "nido" : "nidos"} cerca` : ""}{risk.enemies.length > 0 ? ` · en guerra con ${risk.enemies.join(", ")}` : ""}
        {risk.escortPoints > 0 ? ` · escolta ×${risk.escort.toLocaleString("es-ES", { maximumFractionDigits: 2 })}` : " · sin escolta"}
        {(r.ambushes ?? 0) > 0 ? ` · ${r.ambushes} ${r.ambushes === 1 ? "emboscada" : "emboscadas"} hasta ahora` : ""}
      </span>
    </div>
  );
}

function ruleText(r: RouteRule): string {
  const name = routeItemName(r.item);
  if (r.mode === "importar") return `Importar ${name.toLowerCase()} hasta ${num(r.level)} en destino`;
  return r.level > 0 ? `Exportar ${name.toLowerCase()} por encima de ${num(r.level)}` : `Exportar ${name.toLowerCase()} (todo)`;
}

export function LogisticsView({ game, planet, act, onOpen }: { game: GameState; planet: Planet; act: Act; onOpen: (planetId: string) => void }) {
  const manual = game.routes.filter((r) => !r.center);
  const lock = routeLock(game);
  const limit = routeLimit(game);
  const used = activeRoutes(game);
  const [editing, setEditing] = useState<Route | "nueva" | null>(null);
  const convoys = routeConvoys(game);
  const name = (id: string) => game.planets.find((p) => p.id === id)?.name ?? "?";
  return (
    <>
      <section className="panel">
        <div className="lbl">Logística · rutas automáticas</div>
        <div className="log-head">
          <div>
            <span className="big">{used}</span> de {limit} rutas activas
            <div className="small muted">
              Límite: {LOGISTICS.baseRoutes} + niveles de Comercio interestelar por encima de {LOGISTICS.tech} + nivel del Alto Mando.
            </div>
          </div>
          {!lock && game.planets.length > 1 && (
            <button className="btn pri" disabled={used >= limit} onClick={() => setEditing("nueva")}>Nueva ruta</button>
          )}
        </div>
        <div className="small muted">
          Cada ruta une dos asentamientos tuyos y sigue sus reglas sola: <b>exportar</b> lo que sobra por encima de un umbral, o <b>importar</b> lo que
          le falta al destino para tener un mínimo. Si un viaje no puede salir, la ruta se pausa con el motivo y lo vuelve a intentar cada{" "}
          {LOGISTICS.retryH} h. Los convoyes vuelan de verdad: gastan hélix y pueden sufrir emboscadas (la escolta armada las hace menos probables y combate).
        </div>
        {lock && <div className="warn">{lock} para crear rutas.</div>}
        {!lock && game.planets.length < 2 && <div className="warn">Necesitas otro asentamiento (colonia, luna o puesto avanzado).</div>}
      </section>

      {editing && (
        <RouteForm
          key={editing === "nueva" ? "nueva" : editing.id}
          game={game}
          planet={planet}
          route={editing === "nueva" ? null : editing}
          act={act}
          onDone={() => setEditing(null)}
        />
      )}

      <CentersLogistics game={game} onOpen={onOpen} />

      <section className="panel">
        <div className="lbl">Rutas ({manual.length})</div>
        {manual.length === 0 && <div className="muted small">Aún no tienes rutas.</div>}
        <div className="route-list">
          {manual.map((r) => {
            const m = r.missionId != null ? game.missions.find((x) => x.id === r.missionId) : undefined;
            const status = !r.active ? { cls: "empate", text: "Parando" } : m ? { cls: "victoria", text: "En viaje" } : r.pause ? { cls: r.pause.reason === "nada" ? "" : "derrota", text: r.pause.reason === "nada" ? "Esperando" : `Pausa: ${ROUTE_PAUSE_TEXT[r.pause.reason].toLowerCase()}` } : { cls: "", text: "Lista" };
            return (
              <div key={r.id} className="route-card">
                <div className="route-top">
                  <span className={`pill ${status.cls}`}>{status.text}</span>
                  <b>{name(r.from)} → {name(r.to)}</b>
                  <span className="small muted">{r.trips} {r.trips === 1 ? "viaje" : "viajes"} · {num(r.sent ?? 0)} enviados</span>
                </div>
                <div className="route-rules">
                  {r.rules.map((x) => (
                    <span key={x.item} className={`rule-chip ${x.mode}`}>
                      {x.item !== "bienes" && <ItemIcon item={x.item} size={14} />} {ruleText(x)}
                    </span>
                  ))}
                </div>
                <div className="small">
                  Naves: {r.assign === "fijas" ? `fijas (${shipsLine(r.ships)})` : `automáticas, hasta ${num(r.maxShips ?? LOGISTICS.defaultMaxShips)} por viaje, reserva ${num(r.reserve ?? 0)}`}
                  {r.escort && Object.keys(r.escort).length > 0 && <> · Escolta: {shipsLine(r.escort)}</>}
                </div>
                <RiskLine game={game} r={r} />
                {m && (
                  <div className="small">
                    {m.phase === "ida" ? <>Llega {clock(m.arriveAt)} · lleva <Amts res={m.cargo} /> {m.goods && <GoodsLine goods={m.goods} />}</> : `Entregado: vuelve al origen ${clock(m.returnAt)}`}
                  </div>
                )}
                {!m && r.pause && r.active && (
                  <div className={`small ${r.pause.reason === "nada" ? "muted" : "bad"}`}>
                    {r.pause.detail}{r.nextTryAt ? ` · reintenta ${clock(r.nextTryAt)}` : ""}
                  </div>
                )}
                {r.active && (
                  <div className="row nomt">
                    <button className="btn ghost small" onClick={() => setEditing(r)}>Cambiar</button>
                    <button className="btn ghost small" onClick={() => act((g, now) => stopRoute(g, r.id, now))}>Parar</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section className="panel">
        <div className="lbl">Convoyes en vuelo ({convoys.length})</div>
        {convoys.length === 0 && <div className="muted small">Ningún convoy de ruta en el aire ahora mismo.</div>}
        {convoys.map(({ route, mission: m }) => {
          const from = m.phase === "ida" ? m.departAt : m.arriveAt;
          const to = m.phase === "ida" ? m.arriveAt : m.returnAt;
          const k = Math.max(0, Math.min(1, (game.now - from) / Math.max(1, to - from)));
          return (
            <div key={m.id} className="convoy-row">
              <div className="small">
                <b>{name(route.from)} → {name(route.to)}</b> · {m.phase === "ida" ? `ida, llega ${clock(m.arriveAt)}` : `vuelta, llega ${clock(m.returnAt)}`}
              </div>
              <div className="convoy-bar"><i style={{ width: `${k * 100}%` }} /></div>
              <div className="small muted">
                {shipsLine(m.ships)}
                {m.phase === "ida" && <> · <Amts res={m.cargo} /> {m.goods && <GoodsLine goods={m.goods} />}</>}
              </div>
            </div>
          );
        })}
      </section>
    </>
  );
}

const ITEM_CHOICES: RouteItem[] = [...RESOURCES, ...GOODS, "bienes"];

function RouteForm({ game, planet, route, act, onDone }: { game: GameState; planet: Planet; route: Route | null; act: Act; onDone: () => void }) {
  const [from, setFrom] = useState(route?.from ?? planet.id);
  const dests = game.planets.filter((p) => p.id !== from);
  const [to, setTo] = useState(route?.to ?? dests[0]?.id ?? "");
  const [rules, setRules] = useState<RouteRule[]>(route?.rules ?? [{ item: "ferrita", mode: "exportar", level: 0 }]);
  const [assign, setAssign] = useState<Route["assign"]>(route?.assign ?? "auto");
  const [sel, setSel] = useState<Record<string, string>>(Object.fromEntries(Object.entries(route?.ships ?? {}).map(([k, v]) => [k, String(v)])));
  const [esc, setEsc] = useState<Record<string, string>>(Object.fromEntries(Object.entries(route?.escort ?? {}).map(([k, v]) => [k, String(v)])));
  const [maxShips, setMaxShips] = useState(String(route?.maxShips ?? LOGISTICS.defaultMaxShips));
  const [reserve, setReserve] = useState(String(route?.reserve ?? 0));
  const origin = game.planets.find((p) => p.id === from)!;
  const dest = game.planets.find((p) => p.id === to);
  const flying = route?.missionId != null ? game.missions.find((m) => m.id === route.missionId) : undefined;
  const have = (id: string) => (origin.ships[id] ?? 0) + (flying?.ships[id] ?? 0);
  const carriers = Object.keys(SHIP_CLASSES).filter((id) => isRouteCarrier(id) && (have(id) > 0 || Number(sel[id]) > 0));
  const escorts = Object.keys(SHIP_CLASSES).filter((id) => isRouteEscort(id) && (have(id) > 0 || Number(esc[id]) > 0));
  const pick = (m: Record<string, string>) => {
    const out: Record<string, number> = {};
    for (const [id, s] of Object.entries(m)) if (Math.floor(Number(s) || 0) > 0) out[id] = Math.floor(Number(s));
    return out;
  };
  const spec = { rules, assign, ships: assign === "fijas" ? pick(sel) : {}, maxShips: Number(maxShips) || 0, reserve: Number(reserve) || 0, escort: pick(esc) };
  const used = new Set(rules.map((r) => r.item));
  const setRule = (i: number, patch: Partial<RouteRule>) => setRules(rules.map((r, j) => (j === i ? { ...r, ...patch, ...(patch.item === "bienes" ? { mode: "exportar" as const } : {}) } : r)));
  const preview = dest
    ? routePlan(game, { id: 0, owner: origin.owner, from, to, ...spec, active: true, missionId: null, nextTryAt: null, trips: 0 })
    : null;
  const submit = () =>
    act((g, now) => {
      const res = route ? editRoute(g, route.id, spec, now) : createRoute(g, { from, to, ...spec }, now);
      if (res.ok) onDone();
      return res;
    });
  return (
    <section className="panel route-form">
      <div className="lbl">{route ? "Cambiar ruta" : "Nueva ruta"}</div>
      <div className="orders">
        <label className="field">
          <span>Origen</span>
          <select className="sel" value={from} disabled={!!route} onChange={(e) => { setFrom(e.target.value); if (e.target.value === to) setTo(game.planets.find((p) => p.id !== e.target.value)?.id ?? ""); }}>
            {game.planets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Destino</span>
          <select className="sel" value={to} disabled={!!route} onChange={(e) => setTo(e.target.value)}>
            {dests.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      </div>

      <div className="lbl">Reglas</div>
      <div className="rule-edit">
        {rules.map((r, i) => (
          <div key={i} className="rule-row">
            <select className="sel" value={r.item} onChange={(e) => setRule(i, { item: e.target.value as RouteItem })}>
              {ITEM_CHOICES.filter((x) => x === r.item || !used.has(x)).map((x) => <option key={x} value={x}>{routeItemName(x)}</option>)}
            </select>
            <div className="seg">
              <button className={r.mode === "exportar" ? "on" : ""} onClick={() => setRule(i, { mode: "exportar" })}>Exportar</button>
              <button className={r.mode === "importar" ? "on" : ""} disabled={r.item === "bienes"} onClick={() => setRule(i, { mode: "importar" })}>Importar</button>
            </div>
            <label className="pick">
              <span className="small muted">{r.mode === "exportar" ? "Dejar en origen" : "Mínimo en destino"}</span>
              <NumInput min={0} value={String(r.level)} onChange={(s) => setRule(i, { level: Math.max(0, Math.floor(Number(s) || 0)) })} />
            </label>
            <span className="small muted">
              {r.item !== "bienes" && <>hay {num(stockOf(origin, r.item as ItemId))} → {dest ? num(stockOf(dest, r.item as ItemId)) : "?"}</>}
            </span>
            <button className="btn ghost small" onClick={() => setRules(rules.filter((_, j) => j !== i))} aria-label="Quitar regla">Quitar</button>
          </div>
        ))}
        <button
          className="btn ghost small"
          onClick={() => {
            const next = ITEM_CHOICES.find((x) => !used.has(x));
            if (next) setRules([...rules, { item: next, mode: "exportar", level: 0 }]);
          }}
        >
          Añadir regla
        </button>
      </div>

      <div className="lbl">Naves de carga</div>
      <div className="seg">
        <button className={assign === "auto" ? "on" : ""} onClick={() => setAssign("auto")}>Automáticas (las libres)</button>
        <button className={assign === "fijas" ? "on" : ""} onClick={() => setAssign("fijas")}>Fijas</button>
      </div>
      {assign === "auto" ? (
        <div className="orders">
          <label className="field">
            <span>Como mucho, naves por viaje</span>
            <NumInput min={1} value={maxShips} onChange={setMaxShips} />
          </label>
          <label className="field">
            <span>Reserva: naves de carga que no se tocan</span>
            <NumInput min={0} value={reserve} onChange={setReserve} />
          </label>
          <div className="small muted">Cada viaje coge de {origin.name} las naves de carga libres que hagan falta, sin bajar de la reserva.</div>
        </div>
      ) : carriers.length === 0 ? (
        <div className="muted small mt">No hay naves de carga en {origin.name}.</div>
      ) : (
        <div className="picker mt">
          {carriers.map((id) => (
            <label key={id} className="pick">
              <span>{SHIP_CLASSES[id]!.name} <span className="muted small">(de {have(id)})</span></span>
              <span className="row nomt">
                <NumInput min={0} max={have(id)} placeholder="0" value={sel[id] ?? ""} onChange={(s) => setSel({ ...sel, [id]: s })} />
                <QuickQty value={sel[id] ?? "0"} onChange={(s) => setSel({ ...sel, [id]: s })} max={have(id)} label={SHIP_CLASSES[id]!.name} />
              </span>
            </label>
          ))}
        </div>
      )}

      <div className="lbl mt">Escolta armada (opcional)</div>
      {escorts.length === 0 ? (
        <div className="muted small">No hay naves de guerra en {origin.name}.</div>
      ) : (
        <div className="picker">
          {escorts.map((id) => (
            <label key={id} className="pick">
              <span>{SHIP_CLASSES[id]!.name} <span className="muted small">(de {have(id)})</span></span>
              <span className="row nomt">
                <NumInput min={0} max={have(id)} placeholder="0" value={esc[id] ?? ""} onChange={(s) => setEsc({ ...esc, [id]: s })} />
                <QuickQty value={esc[id] ?? "0"} onChange={(s) => setEsc({ ...esc, [id]: s })} max={have(id)} label={SHIP_CLASSES[id]!.name} />
              </span>
            </label>
          ))}
        </div>
      )}

      {dest && <RiskLine game={game} r={{ from, to, escort: spec.escort }} />}
      {preview && rules.length > 0 && (
        <div className="small mt route-preview">
          {preview.ok ? (
            <>
              Próximo viaje: <Amts res={preview.cargo} /> <GoodsLine goods={preview.goods} /> · {shipsLine(preview.ships)} · hélix {num(preview.fuel)}
            </>
          ) : (
            <span className={preview.reason === "nada" ? "muted" : "bad"}>
              Ahora no saldría: {ROUTE_PAUSE_TEXT[preview.reason].toLowerCase()} ({preview.detail}).
              {route ? "" : " Puedes crearla igual: se pondrá en marcha sola."}
            </span>
          )}
        </div>
      )}
      <div className="row">
        <button className="btn pri" disabled={!dest || rules.length === 0} onClick={submit}>{route ? "Guardar cambios" : "Crear ruta"}</button>
        <button className="btn ghost" onClick={onDone}>Cancelar</button>
      </div>
      <div className="small muted">{ITEM_NAMES.helix}: siempre se deja en el origen el de este viaje y el del siguiente.</div>
    </section>
  );
}
