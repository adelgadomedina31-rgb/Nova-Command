/**
 * Pestaña Mercado (fase 5): precios de la región, compra y venta en el
 * puerto, órdenes, convoyes a otros mercados, contratos, rutas automáticas,
 * refinería, reprocesado y comerciante de recursos.
 */
import { useState } from "react";
import {
  GOODS, ITEMS, ITEM_NAMES, RECIPES, RECIPE_IDS, REF_PRICE, SHIP_CLASSES, TRADE, abandonContract, acceptContract, activeContracts, cancelOrder,
  contractBoard, createRoute, creditRates, distance, estimate, localStation, merchantQuote, merchantTrade, missionAllows, placeOrder, portLock,
  portTrade, quote, rareRates, recipeLock, refineryRate, reprocess, reprocessQuote, reprocessYield, routeLock, routeLoad, setRecipe, stationById,
  stationCoords, stations, stockOf, stopRoute, taxRate, unpaid, energyBalance,
  type GameState, type ItemId, type Planet, type RecipeId, type Resources, type Station,
} from "@nova/engine";
import { type Act } from "./common";
import { clock, duration, num, signed } from "./format";
import { MissionComposer, type Plan } from "./military";
import { Amts, GoodsLine, ItemAmt, ItemIcon } from "./res";
import { SECURITY_TEXT } from "./galaxy";

type Sub = "mercado" | "comercio" | "industria";

const price = (n: number) => (n >= 100 ? num(n) : n.toLocaleString("es", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const pct = (x: number) => `${(x * 100).toLocaleString("es", { maximumFractionDigits: 1 })} %`;

export function MarketView({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const [sub, setSub] = useState<Sub>("mercado");
  const cr = creditRates(game);
  const local = localStation(game, planet);
  const lock = portLock(game, planet);
  return (
    <>
      <section className="panel market-head">
        <div>
          <div className="lbl">Mercado · {local.regionName} · {SECURITY_TEXT[local.security]}</div>
          <div className="market-credits">
            <span className="big">{num(game.credits)}</span> créditos
            <span className={`small ${cr.net < 0 ? "bad" : "good"}`}> {signed(cr.net)}/h</span>
          </div>
          <div className="small muted">
            Impuestos de tus planetas {signed(cr.taxes)}/h · mantenimiento de puestos avanzados {signed(-cr.upkeep)}/h
          </div>
          {unpaid(game) && (
            <div className="danger-note">Sin créditos para el mantenimiento: tus puestos avanzados rinden la mitad. Vende algo o cumple un contrato.</div>
          )}
        </div>
        <div className="seg">
          {(
            [
              ["mercado", "Precios y puerto"],
              ["comercio", "Convoyes y contratos"],
              ["industria", "Industria"],
            ] as [Sub, string][]
          ).map(([id, label]) => (
            <button key={id} className={sub === id ? "on" : ""} onClick={() => setSub(id)}>{label}</button>
          ))}
        </div>
      </section>
      {sub === "mercado" && <PricesView game={game} planet={planet} act={act} lock={lock} />}
      {sub === "comercio" && <TradeView game={game} planet={planet} act={act} />}
      {sub === "industria" && <IndustryView game={game} planet={planet} act={act} />}
    </>
  );
}

/* ───────────── Precios, puerto y órdenes ───────────── */

function PricesView({ game, planet, act, lock }: { game: GameState; planet: Planet; act: Act; lock: string | null }) {
  const local = localStation(game, planet);
  const others = stations(game).filter((s) => s.galaxy === planet.coords.galaxy && s.id !== local.id);
  const [cmp, setCmp] = useState(others.find((s) => s.vanguard)?.id ?? others[0]!.id);
  const [qty, setQty] = useState<Partial<Record<ItemId, string>>>({});
  const tax = taxRate(game, local.id, planet);
  const cmpSt = stationById(game, cmp)!;
  return (
    <>
      {lock && <div className="panel warn">{lock} para comprar y vender desde aquí. Mientras tanto puedes mandar convoyes con cargueros (Convoyes y contratos).</div>}
      <section className="panel">
        <div className="card-head wrap-head">
          <div>
            <div className="lbl">Precios en {local.name} · impuesto {pct(tax)}</div>
            <div className="small muted">Compras al precio de compra y vendes al de venta. Operar mucho mueve el precio; el efecto se va en un día o dos.</div>
          </div>
          <label className="field nomt">
            <span>Comparar con</span>
            <select className="sel" value={cmp} onChange={(e) => setCmp(e.target.value)}>
              {others.map((s) => (
                <option key={s.id} value={s.id}>{s.name}{s.vanguard ? "" : ` · ${SECURITY_TEXT[s.security]}`}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="tblwrap">
          <table className="tbl market-tbl">
            <thead>
              <tr>
                <th>Bien</th><th>Tienes</th><th>Compra</th><th>Venta</th><th>{cmpSt.vanguard ? "Vanguardia" : cmpSt.regionName} (venta)</th>
                <th className="hide-sm">Ref.</th><th>Operar aquí</th>
              </tr>
            </thead>
            <tbody>
              {ITEMS.map((it) => {
                const q = quote(game, local.id, it);
                const o = quote(game, cmp, it);
                const n = Math.max(0, Math.floor(Number(qty[it]) || 0));
                const have = stockOf(planet, it);
                const margin = (o.sell * (1 - taxRate(game, cmp))) / (q.buy * (1 + tax)) - 1;
                const vsRef = q.mid / REF_PRICE[it] - 1;
                return (
                  <tr key={it}>
                    <td><span className="item"><ItemIcon item={it} size={22} /> {ITEM_NAMES[it]}</span></td>
                    <td className="mono">{num(have)}</td>
                    <td className="mono">{price(q.buy)}</td>
                    <td className="mono">{price(q.sell)} <span className={`small ${vsRef > 0.08 ? "good" : vsRef < -0.08 ? "bad" : "muted"}`}>{vsRef >= 0 ? "▲" : "▼"}{Math.round(Math.abs(vsRef) * 100)} %</span></td>
                    <td className="mono">
                      {price(o.sell)} {margin > 0.05 && <span className="pill victoria">+{Math.round(margin * 100)} %</span>}
                    </td>
                    <td className="mono muted hide-sm">{price(REF_PRICE[it])}</td>
                    <td>
                      <div className="trade-cell">
                        <input type="number" min={0} inputMode="numeric" placeholder="0" value={qty[it] ?? ""} onChange={(e) => setQty({ ...qty, [it]: e.target.value })} />
                        <button className="btn small" disabled={!!lock || n <= 0} title={n > 0 ? `≈ ${num(n * estimate(game, local.id, it, n) * (1 + tax))} créditos` : undefined}
                          onClick={() => act((g, now) => portTrade(g, planet.id, it, "compra", n, now))}>Comprar</button>
                        <button className="btn small" disabled={!!lock || n <= 0 || have < 1} title={n > 0 ? `≈ ${num(Math.min(n, have) * estimate(game, local.id, it, -Math.min(n, have)) * (1 - tax))} créditos` : undefined}
                          onClick={() => act((g, now) => portTrade(g, planet.id, it, "venta", n, now))}>Vender</button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="small muted">El margen en verde ya descuenta los impuestos de los dos mercados; no cuenta el viaje ni el riesgo.</div>
      </section>
      <OrdersPanel game={game} planet={planet} act={act} lock={lock} />
    </>
  );
}

function OrdersPanel({ game, planet, act, lock }: { game: GameState; planet: Planet; act: Act; lock: string | null }) {
  const local = localStation(game, planet);
  const [item, setItem] = useState<ItemId>("aleaciones");
  const [side, setSide] = useState<"venta" | "compra">("venta");
  const q = quote(game, local.id, item);
  const [qty, setQty] = useState("1000");
  const [pr, setPr] = useState("");
  const p = Number(pr) || (side === "venta" ? q.sell * 1.05 : q.buy * 0.95);
  const n = Math.max(0, Math.floor(Number(qty) || 0));
  const orders = game.market.orders;
  return (
    <section className="panel">
      <div className="lbl">Órdenes a precio fijo · {orders.length}/{TRADE.maxOrders}</div>
      <div className="small muted">
        Pon un precio mejor que el de hoy y espera: cada hora de partida, si el mercado llega a tu precio, se cruza una parte. La venta aparta la
        mercancía y la compra aparta los créditos hasta que se cruza o la retiras.
      </div>
      <div className="order-form">
        <div className="seg">
          <button className={side === "venta" ? "on" : ""} onClick={() => setSide("venta")}>Vender</button>
          <button className={side === "compra" ? "on" : ""} onClick={() => setSide("compra")}>Comprar</button>
        </div>
        <select className="sel" value={item} onChange={(e) => setItem(e.target.value as ItemId)}>
          {ITEMS.map((it) => <option key={it} value={it}>{ITEM_NAMES[it]}</option>)}
        </select>
        <label className="field nomt"><span>Cantidad</span><input type="number" min={0} inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} /></label>
        <label className="field nomt">
          <span>Precio (hoy {price(side === "venta" ? q.sell : q.buy)})</span>
          <input type="number" min={0} step="0.01" inputMode="decimal" placeholder={price(p)} value={pr} onChange={(e) => setPr(e.target.value)} />
        </label>
        <button className="btn pri" disabled={!!lock || n <= 0} onClick={() => act((g, now) => placeOrder(g, planet.id, item, side, n, p, now))}>
          Dejar orden · {num(n * p)} cr
        </button>
      </div>
      {orders.length > 0 && (
        <div className="order-list">
          {orders.map((o) => {
            const at = game.planets.find((x) => x.id === o.planetId);
            const done = o.filled / o.qty;
            return (
              <div key={o.id} className="order-row">
                <span className={`pill ${o.side === "venta" ? "victoria" : "empate"}`}>{o.side === "venta" ? "Venta" : "Compra"}</span>
                <span className="item"><ItemIcon item={o.item} /> {num(o.qty)} {ITEM_NAMES[o.item].toLowerCase()} a {price(o.price)}</span>
                <span className="small muted">{at?.name} · {stationById(game, o.stationId)?.name}</span>
                <div className="bar thin"><span style={{ width: `${Math.round(done * 100)}%` }} /></div>
                <span className="small mono">{Math.round(done * 100)} %</span>
                <button className="btn ghost small" onClick={() => act((g, now) => cancelOrder(g, o.id, now))}>Retirar</button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

/* ───────────── Convoyes, contratos y rutas ───────────── */

function TradeView({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const local = localStation(game, planet);
  const list = stations(game)
    .filter((s) => s.galaxy === planet.coords.galaxy || s.vanguard)
    .map((s) => ({ s, d: distance(planet.coords, stationCoords(s)) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 8);
  const tradeReady = (game.research.comercio ?? 0) >= 1;
  return (
    <>
      {plan && <MissionComposer key={JSON.stringify(plan)} game={game} planet={planet} plan={plan} act={act} onClose={() => setPlan(null)} />}
      <section className="panel">
        <div className="lbl">Mandar un convoy de comercio</div>
        <div className="small muted">
          Llena cargueros, véndelo en otra región y vuelve con lo que compres allí. Cuanto menos segura la región, mejores precios y más piratas.
          Los centros de Vanguardia son zona segura y tienen el impuesto más bajo ({pct(TRADE.vanguardTax)}).
        </div>
        {!tradeReady && <div className="warn">Investiga Comercio interestelar 1 para mandar convoyes y aceptar contratos.</div>}
        <div className="station-list">
          {list.map(({ s, d }) => (
            <div key={s.id} className={`station ${s.vanguard ? "vanguard" : ""}`}>
              <div>
                <div className="card-title">{s.name}{s.id === local.id ? " · tu región" : ""}</div>
                <div className="small muted">
                  [{s.galaxy}:{s.system}] · {s.vanguard ? "zona segura" : SECURITY_TEXT[s.security]} · emboscadas {s.vanguard ? "0" : Math.round(TRADE.ambushChance[s.security] * 100)} % ·
                  distancia {num(d)}
                </div>
                <BestDeals game={game} planet={planet} st={s} />
              </div>
              <button className="btn small pri" disabled={!tradeReady} onClick={() => setPlan({ kind: "comercio", target: { type: "estacion", stationId: s.id } })}>
                Mandar convoy
              </button>
            </div>
          ))}
        </div>
      </section>
      <ContractsPanel game={game} act={act} onDeliver={(stationId) => setPlan({ kind: "comercio", target: { type: "estacion", stationId } })} />
      <RoutesPanel game={game} planet={planet} act={act} />
    </>
  );
}

/** Los dos bienes que más ganan llevándolos de aquí a esa estación. */
function BestDeals({ game, planet, st }: { game: GameState; planet: Planet; st: Station }) {
  const local = localStation(game, planet);
  if (st.id === local.id) return null;
  const t0 = taxRate(game, local.id, planet);
  const t1 = taxRate(game, st.id);
  const deals = ITEMS.map((it) => ({ it, k: (quote(game, st.id, it).sell * (1 - t1)) / (quote(game, local.id, it).buy * (1 + t0)) - 1 }))
    .filter((x) => x.k > 0.03)
    .sort((a, b) => b.k - a.k)
    .slice(0, 3);
  if (deals.length === 0) return <div className="small muted">Ahora no hay nada que deje margen llevándolo desde aquí.</div>;
  return (
    <div className="deals small">
      Se paga más:{" "}
      {deals.map((d) => (
        <span key={d.it} className="deal"><ItemIcon item={d.it} /> {ITEM_NAMES[d.it]} <b className="good">+{Math.round(d.k * 100)} %</b></span>
      ))}
    </div>
  );
}

function ContractsPanel({ game, act, onDeliver }: { game: GameState; act: Act; onDeliver: (stationId: string) => void }) {
  const board = contractBoard(game);
  const active = activeContracts(game);
  const past = game.contracts.filter((c) => c.status !== "activo").slice(-4).reverse();
  const full = active.length >= TRADE.maxContracts;
  return (
    <section className="panel">
      <div className="lbl">Contratos · {active.length}/{TRADE.maxContracts} aceptados · el tablón cambia cada día de partida</div>
      {active.length > 0 && (
        <div className="cards">
          {active.map((c) => (
            <div key={c.id} className="card contract on">
              <div className="card-title">{c.title}</div>
              {c.kind === "entrega" && c.item && <div className="small">Lleva <ItemAmt item={c.item} n={c.qty!} /> en un convoy</div>}
              {c.kind === "caza" && <div className="small">Destruye el nido antes del plazo</div>}
              <div className="small effect">Paga {num(c.reward)} créditos</div>
              <div className={`small ${c.deadline! - game.now < c.durationMs * 0.2 ? "bad" : "muted"}`}>Vence en {duration(Math.max(0, c.deadline! - game.now))}</div>
              <div className="row nomt">
                {c.kind === "entrega" && <button className="btn small pri" onClick={() => onDeliver(c.stationId!)}>Mandar convoy</button>}
                <button className="btn ghost small" onClick={() => act((g, now) => abandonContract(g, c.id, now))}>Abandonar</button>
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="cards">
        {board.map((c) => (
          <div key={c.id} className="card contract">
            <div className="card-title">{c.title}</div>
            {c.kind === "entrega" && c.item && (
              <div className="small">
                <ItemAmt item={c.item} n={c.qty!} /> · vale {num(c.qty! * REF_PRICE[c.item])} en el mercado
              </div>
            )}
            {c.kind === "caza" && <div className="small">Recompensa extra por destruir este nido pirata</div>}
            <div className="small effect">Paga {num(c.reward)} créditos · plazo {duration(c.durationMs)}</div>
            <button className="btn small" disabled={full} onClick={() => act((g, now) => acceptContract(g, c.id, now))}>Aceptar</button>
          </div>
        ))}
      </div>
      {past.length > 0 && (
        <div className="small muted mt">
          {past.map((c) => (
            <div key={c.id}>{c.status === "cumplido" ? "✓" : "✗"} {c.title} · {c.status} {c.doneAt ? clock(c.doneAt) : ""}</div>
          ))}
        </div>
      )}
    </section>
  );
}

function RoutesPanel({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const lock = routeLock(game);
  const dests = game.planets.filter((p) => p.id !== planet.id);
  const [to, setTo] = useState(dests[0]?.id ?? "");
  const carriers = Object.keys(planet.ships).filter((id) => missionAllows("transporte", id) && (planet.ships[id] ?? 0) > 0);
  const [sel, setSel] = useState<Record<string, string>>({});
  const [keepHe, setKeepHe] = useState("2000");
  const [goods, setGoods] = useState(true);
  const ships: Record<string, number> = {};
  for (const id of carriers) {
    const n = Math.min(planet.ships[id] ?? 0, Math.floor(Number(sel[id]) || 0));
    if (n > 0) ships[id] = n;
  }
  const keep: Resources = { ferrita: 0, silicio: 0, helio3: Math.max(0, Number(keepHe) || 0) };
  const name = (id: string) => game.planets.find((p) => p.id === id)?.name ?? "?";
  return (
    <section className="panel">
      <div className="lbl">Rutas automáticas de cargueros</div>
      <div className="small muted">
        Los cargueros van y vuelven solos llevando lo que sobra de este asentamiento a otro tuyo (por ejemplo, de un puesto avanzado o una colonia al
        planeta natal). Si no hay nada que llevar, esperan y lo vuelven a intentar.
      </div>
      {game.routes.length > 0 && (
        <div className="order-list">
          {game.routes.map((r) => {
            const m = r.missionId != null ? game.missions.find((x) => x.id === r.missionId) : undefined;
            return (
              <div key={r.id} className="order-row">
                <span className={`pill ${r.active ? "victoria" : "empate"}`}>{r.active ? "Activa" : "Parando"}</span>
                <span>{name(r.from)} → {name(r.to)}</span>
                <span className="small muted">
                  {Object.entries(r.ships).map(([id, n]) => `${n} ${SHIP_CLASSES[id]!.name.toLowerCase()}`).join(", ")} · {r.trips} viajes ·{" "}
                  {m ? (m.phase === "ida" ? `llega ${clock(m.arriveAt)}` : `vuelve ${clock(m.returnAt)}`) : r.nextTryAt ? `reintenta ${clock(r.nextTryAt)}` : ""}
                </span>
                {r.active && <button className="btn ghost small" onClick={() => act((g, now) => stopRoute(g, r.id, now))}>Parar</button>}
              </div>
            );
          })}
        </div>
      )}
      {lock ? (
        <div className="warn">{lock} para crear rutas.</div>
      ) : dests.length === 0 ? (
        <div className="muted small">Necesitas otro asentamiento (colonia, luna o puesto avanzado).</div>
      ) : carriers.length === 0 ? (
        <div className="muted small">No hay cargueros atracados en {planet.name}.</div>
      ) : (
        <div className="orders">
          <label className="field">
            <span>De {planet.name} a</span>
            <select className="sel" value={to} onChange={(e) => setTo(e.target.value)}>
              {dests.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <div className="picker">
            {carriers.map((id) => (
              <label key={id} className="pick">
                <span>{SHIP_CLASSES[id]!.name} <span className="muted small">(de {planet.ships[id]})</span></span>
                <input type="number" min={0} inputMode="numeric" placeholder="0" value={sel[id] ?? ""} onChange={(e) => setSel({ ...sel, [id]: e.target.value })} />
              </label>
            ))}
          </div>
          <label className="field">
            <span>Dejar siempre de helio-3 (para el combustible)</span>
            <input type="number" min={0} inputMode="numeric" value={keepHe} onChange={(e) => setKeepHe(e.target.value)} />
          </label>
          <label className="small row nomt"><input type="checkbox" checked={goods} onChange={(e) => setGoods(e.target.checked)} /> Llevar también raros y refinados</label>
          {Object.keys(ships).length > 0 && (() => {
            const preview = routeLoad(game, { id: 0, from: planet.id, to, ships, keep, goods, active: true, missionId: null, nextTryAt: null, trips: 0 });
            return <div className="small">Primer viaje: <Amts res={preview.cargo} /> <GoodsLine goods={preview.goods} /> · bodega {num(preview.capacity)}</div>;
          })()}
          <button className="btn pri" disabled={Object.keys(ships).length === 0} onClick={() => act((g, now) => createRoute(g, planet.id, to, ships, keep, goods, now))}>
            Crear ruta
          </button>
        </div>
      )}
    </section>
  );
}

/* ───────────── Industria: raros, refinería, reprocesado y comerciante ───────────── */

function IndustryView({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const ratio = energyBalance(planet, game.research).ratio;
  const rare = rareRates(game, planet, ratio);
  const refLvl = planet.buildings.refineria ?? 0;
  const rate = refineryRate(game, planet, ratio);
  const stock = GOODS.filter((g) => (planet.goods?.[g] ?? 0) >= 1);
  return (
    <>
      <section className="panel">
        <div className="lbl">Bienes en {planet.name}</div>
        {stock.length === 0 ? <div className="small muted">Todavía no hay raros ni refinados aquí.</div> : <GoodsLine goods={planet.goods} />}
        <div className="small mt">
          Extractor de recursos raros nivel {planet.buildings.extractor_raros ?? 0}:{" "}
          {Object.keys(rare).length === 0
            ? "este cuerpo no tiene raros (búscalos en volcánicos, gigantes gaseosos, helados, lunas y asteroides)."
            : (Object.entries(rare) as [ItemId, number][]).map(([g, r]) => `${ITEM_NAMES[g]} ${signed(r)}/h`).join(" · ")}
        </div>
      </section>

      <section className="panel">
        <div className="lbl">Refinería · nivel {refLvl}</div>
        {refLvl === 0 ? (
          <div className="small muted">Construye una Refinería (Planeta → Industria; pide Refinado eficiente 1 y Fábrica de robots 2).</div>
        ) : (
          <>
            <div className="small muted">Una receta a la vez; se cambia al momento. Produce mientras haya materia prima en el asentamiento.</div>
            <div className="cards">
              <div className={`card recipe ${planet.refinery === null ? "on" : ""}`}>
                <div className="card-title">Parada</div>
                <div className="small muted">No gasta nada.</div>
                <button className="btn small" disabled={planet.refinery === null} onClick={() => act((g, now) => setRecipe(g, planet.id, null, now))}>Parar</button>
              </div>
              {RECIPE_IDS.map((id) => {
                const r = RECIPES[id];
                const l = recipeLock(game, id);
                const on = planet.refinery === id;
                const perUnit = Object.entries(r.inputs).reduce((a, [it, n]) => a + REF_PRICE[it as ItemId] * n!, 0);
                return (
                  <div key={id} className={`card recipe ${on ? "on" : ""} ${l ? "locked" : ""}`}>
                    <div className="card-title"><ItemIcon item={id} size={22} /> {ITEM_NAMES[id]}</div>
                    <div className="small">{r.description}</div>
                    <div className="small muted">Valor: {price(REF_PRICE[id])} por unidad frente a {price(perUnit)} de materia prima</div>
                    {on && <div className="small effect">Produciendo hasta {num(rate)}/h</div>}
                    {l ? <div className="small why">{l}</div> : (
                      <button className={`btn small ${on ? "" : "pri"}`} disabled={on} onClick={() => act((g, now) => setRecipe(g, planet.id, id as RecipeId, now))}>
                        {on ? "En uso" : "Usar esta receta"}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>

      {refLvl > 0 && <ReprocessPanel game={game} planet={planet} act={act} />}
      <MerchantPanel game={game} planet={planet} act={act} />
    </>
  );
}

function ReprocessPanel({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const units = [...Object.entries(planet.ships), ...Object.entries(planet.defenses)].filter(([, n]) => n > 0);
  const [id, setId] = useState(units[0]?.[0] ?? "");
  const [n, setN] = useState("1");
  const k = Math.max(0, Math.floor(Number(n) || 0));
  return (
    <section className="panel">
      <div className="lbl">Reprocesar naves y defensas · devuelve el {Math.round(reprocessYield(game) * 100)} % del coste</div>
      {units.length === 0 ? (
        <div className="small muted">No hay naves ni defensas en buen estado aquí.</div>
      ) : (
        <div className="order-form">
          <select className="sel" value={id} onChange={(e) => setId(e.target.value)}>
            {units.map(([u, c]) => <option key={u} value={u}>{SHIP_CLASSES[u]?.name ?? u} ({c})</option>)}
          </select>
          <input type="number" min={1} inputMode="numeric" value={n} onChange={(e) => setN(e.target.value)} />
          <span className="small">Recuperas <Amts res={reprocessQuote(game, id, k)} /></span>
          <button className="btn" disabled={k <= 0} onClick={() => act((g, now) => reprocess(g, planet.id, id, k, now))}>Reprocesar</button>
        </div>
      )}
    </section>
  );
}

function MerchantPanel({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const [from, setFrom] = useState<keyof Resources>("ferrita");
  const [to, setTo] = useState<keyof Resources>("silicio");
  const [n, setN] = useState("1000");
  const k = Math.max(0, Math.floor(Number(n) || 0));
  const res = ["ferrita", "silicio", "helio3"] as (keyof Resources)[];
  return (
    <section className="panel">
      <div className="lbl">Comerciante de recursos · en cualquier asentamiento</div>
      <div className="small muted">Cambia un recurso básico por otro al precio de referencia, perdiendo un {Math.round(TRADE.merchantFee * 100)} %. Caro, pero al momento y sin puerto.</div>
      <div className="order-form">
        <input type="number" min={1} inputMode="numeric" value={n} onChange={(e) => setN(e.target.value)} />
        <select className="sel" value={from} onChange={(e) => setFrom(e.target.value as keyof Resources)}>
          {res.map((r) => <option key={r} value={r}>{ITEM_NAMES[r]}</option>)}
        </select>
        <span>→</span>
        <select className="sel" value={to} onChange={(e) => setTo(e.target.value as keyof Resources)}>
          {res.map((r) => <option key={r} value={r}>{ITEM_NAMES[r]}</option>)}
        </select>
        <span className="small">Recibes <ItemAmt item={to} n={merchantQuote(from, to, k)} /></span>
        <button className="btn" disabled={k <= 0 || from === to || planet.resources[from] < k} onClick={() => act((g, now) => merchantTrade(g, planet.id, from, to, k, now))}>
          Cambiar
        </button>
      </div>
    </section>
  );
}


