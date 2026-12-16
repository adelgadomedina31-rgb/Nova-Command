/**
 * Fase 3: pantalla Industria. Muestra la cadena de producción del
 * asentamiento en tres columnas (materias primas → intermedios → finales) con
 * lo que hay de cada bien y cuánto sube o baja por hora, y debajo las cuatro
 * plantas con sus líneas: ritmo de 0 a 100 %, lo que producen de verdad, su
 * merma y por qué se frenan. Al final, la Sobrecarga industrial.
 */
import {
  BUILDINGS, CHAIN_LINES, INTERMEDIATE_GOODS, ITEM_NAMES, OVERLOAD, PLANTS, STORE_CAT_NAMES, TECHS, goodsCapacity, isGood, lineLock, lineLoss, linePct,
  lineRate, linesOf, overloadCost, productionRates, setLinePct, setOverload, stockOf, storeCapacity, storeCatOf, storeFull, storeUsed,
  type GameState, type GoodId, type IndustryFlows, type ItemId, type LineId, type Planet, type PlantId, type TechId,
} from "@nova/engine";
import { PctSlider, type Act } from "./common";
import { duration, num, signed } from "./format";
import { StoreStock } from "./storage-ui";
import { ItemIcon } from "./res";

const RAW: ItemId[] = ["ferrita", "silicio", "titanita", "cobre", "neodimio", "xenon", "iridio"];
const FINAL: GoodId[] = ["aleaciones", "placas_titanio", "componentes", "imanes"];

const PLANT_TEXT: Record<PlantId, string> = {
  fundicion: "Etapa 1: de mena a lingote y aleación bruta.",
  planta_electromagnetica: "Etapas 1 y 2: polvo de neodimio, circuitos, imanes y celdas brutas.",
  laminadora: "Etapas 2 y 3: aleaciones y placas de titanio.",
  fabrica_componentes: "Etapa 3: componentes electrónicos.",
};

export function IndustryScreen({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const rates = productionRates(planet, { speed: game.speed, research: game.research, state: game });
  const flows = rates.industry;
  const ratio = rates.energy.ratio;
  if (!flows) return null;
  const built = PLANTS.filter((p) => (planet.buildings[p] ?? 0) > 0);
  return (
    <>
      <section className="panel">
        <div className="lbl">Industria · {planet.name}</div>
        <div className="small muted">
          La industria trabaja en tres etapas: las menas y los recursos se convierten en <b>bienes intermedios</b> (lingotes, aleación bruta,
          polvo de neodimio, circuitos y celdas), y estos en <b>bienes finales</b> (aleaciones, placas, componentes e imanes). Cada etapa pierde
          una parte (merma); la investigación la baja hasta el 4 %. Si un bien intermedio se acaba, la etapa siguiente va al ritmo al que llega;
          si un almacén se llena, la etapa que lo fabrica se frena.
        </div>
        {built.length === 0 && (
          <div className="small why mt">
            Todavía no tienes plantas aquí. Construye la Fundición en Planeta → Industria (pide Refinado eficiente 1 y Fábrica de robots 2).
          </div>
        )}
      </section>

      <ChainDiagram planet={planet} flows={flows} />

      <section className="panel">
        <div className="lbl">Almacenes de bienes</div>
        <div className="small muted">El tope es para toda la categoría. Al 100 %, lo que la llena se frena.</div>
        <StoreStock planet={planet} />
      </section>

      {PLANTS.map((pl) => (
        <PlantPanel key={pl} game={game} planet={planet} plant={pl} flows={flows} ratio={ratio} act={act} />
      ))}

      <OverloadPanel game={game} planet={planet} flows={flows} act={act} />
    </>
  );
}

/** Las tres columnas de la cadena: lo que hay de cada bien y cuánto cambia por hora. */
function ChainDiagram({ planet, flows }: { planet: Planet; flows: IndustryFlows }) {
  // Fase 4: cada columna de bienes muestra cómo va su almacén (el tope es de toda la categoría).
  const catLine = (items: ItemId[]) => {
    const g = items.find((x) => isGood(x) && storeCatOf(x));
    const cat = g && isGood(g) ? storeCatOf(g) : undefined;
    if (!cat) return null;
    const have = storeUsed(planet, cat);
    const cap = storeCapacity(planet, cat);
    return <span className={`mono ${have >= cap - 0.5 ? "bad" : "muted"}`}> · almacén {num(have)} / {num(cap)}</span>;
  };
  const col = (title: string, items: ItemId[]) => (
    <div className="chain-col">
      <div className="chain-title small">{title}{catLine(items)}</div>
      {items.map((it) => {
        const have = stockOf(planet, it);
        const net = isGood(it) ? (flows.net[it] ?? 0) : -(flows.used[it] ?? 0);
        const full = isGood(it) && Number.isFinite(goodsCapacity(planet, it)) && storeFull(planet, it);
        return (
          <div key={it} className="chain-item small" title={ITEM_NAMES[it]}>
            <ItemIcon item={it} size={18} />
            <span className="chain-name">{ITEM_NAMES[it]}</span>
            <span className={`mono ${have < 1 ? "bad" : ""}`}>{num(have)}</span>
            <span className={`mono ${net > 1e-6 ? "good" : net < -1e-6 ? "warn" : "muted"}`}>
              {Math.abs(net) > 1e-6 ? `${signed(net)}/h` : full ? "lleno" : "—"}
            </span>
          </div>
        );
      })}
    </div>
  );
  return (
    <section className="panel">
      <div className="lbl">Cadena de producción</div>
      <div className="chain">
        {col("Materias primas", RAW)}
        <div className="chain-arrow" aria-hidden>→</div>
        {col("Intermedios", [...INTERMEDIATE_GOODS])}
        <div className="chain-arrow" aria-hidden>→</div>
        {col("Finales", FINAL)}
      </div>
      <div className="small muted mt">En materias primas, lo que gasta la industria por hora (las minas y el extractor no se cuentan aquí).</div>
    </section>
  );
}

function lineStatus(game: GameState, planet: Planet, id: LineId, flows: IndustryFlows, ratio: number): { text: string; tone: string } {
  const l = CHAIN_LINES[id];
  const lock = lineLock(game, id);
  if (lock) return { text: lock, tone: "why" };
  if (linePct(planet, id) <= 0) return { text: "Apagada", tone: "muted" };
  if (l.credits && game.credits <= 1e-6) return { text: "Sin créditos: parada", tone: "bad" };
  const full = lineRate(game, planet, id, ratio) * (1 + (planet.industry?.overload ? OVERLOAD.bonus * flows.overload : 0));
  const real = flows.lines[id] ?? 0;
  if (real >= full * 0.999) return { text: ratio < 0.999 ? `A ${Math.round(ratio * 100)} % por falta de energía` : "A pleno", tone: ratio < 0.999 ? "warn" : "good" };
  for (const it of Object.keys(l.inputs) as ItemId[]) {
    if (stockOf(planet, it) <= 1e-6) return { text: `Falta ${ITEM_NAMES[it].toLowerCase()}: va al ritmo al que llega`, tone: "warn" };
  }
  const cat = isGood(l.output) ? storeCatOf(l.output) : undefined;
  if (cat && storeFull(planet, l.output)) return { text: `Almacén de ${STORE_CAT_NAMES[cat].toLowerCase()} lleno: solo repone lo que se gasta`, tone: "warn" };
  return { text: "Frenada", tone: "warn" };
}

function PlantPanel(props: { game: GameState; planet: Planet; plant: PlantId; flows: IndustryFlows; ratio: number; act: Act }) {
  const { game, planet, plant, flows, ratio, act } = props;
  const lvl = planet.buildings[plant] ?? 0;
  const d = BUILDINGS[plant];
  return (
    <section className="panel">
      <div className="lbl">{d.name} · nivel {lvl}</div>
      <div className="small muted">{PLANT_TEXT[plant]}</div>
      {lvl === 0 ? (
        <div className="small why mt">Sin construir. {buildHint(plant)}</div>
      ) : (
        <div className="cards">
          {linesOf(plant).map((id) => {
            const l = CHAIN_LINES[id];
            const st = lineStatus(game, planet, id, flows, ratio);
            const loss = lineLoss(game.research, id);
            const out = (flows.lines[id] ?? 0) * (1 - loss);
            return (
              <div key={id} className={`card recipe ${linePct(planet, id) > 0 ? "on" : ""} ${st.tone === "why" ? "locked" : ""}`}>
                <div className="card-title"><ItemIcon item={l.output} size={22} /> {l.name}</div>
                <div className="small recipe-io">
                  {(Object.entries(l.inputs) as [ItemId, number][]).map(([it, n], i) => (
                    <span key={it}>{i > 0 ? " + " : ""}{n.toLocaleString("es")} <ItemIcon item={it} size={14} /></span>
                  ))}
                  {" → "}1 <ItemIcon item={l.output} size={14} />
                  {l.credits ? <span className="muted"> · {l.credits} créditos</span> : null}
                </div>
                <InputTable game={game} planet={planet} id={id} flows={flows} ratio={ratio} />
                <div className="small muted">{l.description}</div>
                <div className="small">Merma {(loss * 100).toLocaleString("es", { maximumFractionDigits: 1 })} %{l.energy ? ` · energía ×${l.energy}` : ""}</div>
                {out > 0 && <div className="small effect">Produce {num(out)} {ITEM_NAMES[l.output].toLowerCase()}/h</div>}
                <div className={`small ${st.tone}`}>{st.text}</div>
                {st.tone !== "why" && (
                  <PctSlider label="Ritmo" value={Math.round(linePct(planet, id) * 100)} onCommit={(v) => act((g, now) => setLinePct(g, planet.id, id, v, now))} />
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

/**
 * Lo que hace falta para una línea, insumo por insumo: cuánto tienes, cuánto
 * pide la línea a pleno por hora, cuánto te dura y cuántas tandas salen con
 * lo que hay. Así se ve de un vistazo qué falta para fabricar.
 */
function InputTable({ game, planet, id, flows, ratio }: { game: GameState; planet: Planet; id: LineId; flows: IndustryFlows; ratio: number }) {
  const l = CHAIN_LINES[id];
  const pct = linePct(planet, id);
  // A pleno (al ritmo elegido o, si está apagada, al 100 %), sin frenos.
  const full = lineRate(game, { ...planet, industry: { ...planet.industry, lines: { ...planet.industry?.lines, [id]: pct > 0 ? pct * 100 : 100 } } }, id, ratio);
  const real = flows.lines[id] ?? 0;
  const inputs = Object.entries(l.inputs) as [ItemId, number][];
  const batches = Math.min(...inputs.map(([it, n]) => Math.floor(stockOf(planet, it) / n)));
  return (
    <div className="io-table small">
      {inputs.map(([it, n]) => {
        const have = stockOf(planet, it);
        const want = full * n;
        const net = isGood(it) ? (flows.net[it] ?? 0) : -(flows.used[it] ?? 0);
        const dur = net < -1e-9 ? (have / -net) * 3_600_000 : null;
        const tone = have < 1 ? "bad" : have < want ? "warn" : "good";
        return (
          <div key={it} className="io-item">
            <div className="io-row">
              <span className="io-name"><ItemIcon item={it} size={14} /> {ITEM_NAMES[it]}</span>
              <span className={`mono ${tone}`} title="Lo que tienes">{num(have)}</span>
            </div>
            <div className="io-sub muted">
              pide {num(want)}/h{have < 1 ? (real > 0 ? " · llega justo" : " · falta") : dur != null ? ` · dura ${duration(dur)}` : ""}
            </div>
          </div>
        );
      })}
      <div className="io-item io-foot">
        <div className="io-row">
          <span className="io-name"><ItemIcon item={l.output} size={14} /> {ITEM_NAMES[l.output]}</span>
          <span className="mono" title="Lo que tienes">{num(stockOf(planet, l.output))}</span>
        </div>
        <div className="io-sub muted">
          {real > 0 ? <span className="good">+{num(real * (1 - lineLoss(game.research, id)))}/h</span> : "parada"}
          {Number.isFinite(batches) ? ` · con lo que tienes salen ${num(batches)} tandas` : ""}
        </div>
      </div>
    </div>
  );
}

function buildHint(plant: PlantId): string {
  const d = BUILDINGS[plant];
  const reqs = [
    ...Object.entries(d.requires ?? {}).map(([b, n]) => `${BUILDINGS[b as PlantId]?.name ?? b} ${n}`),
    ...Object.entries(d.requiresTech ?? {}).map(([t, n]) => `${TECHS[t as TechId].name} ${n}`),
  ];
  return `Se construye en Planeta → Industria${reqs.length ? ` (pide ${reqs.join(", ")})` : ""}.`;
}

function OverloadPanel({ game, planet, flows, act }: { game: GameState; planet: Planet; flows: IndustryFlows; act: Act }) {
  const need = Object.entries(OVERLOAD.tech) as [TechId, number][];
  const lock = need.find(([t, l]) => (game.research[t] ?? 0) < l);
  const on = !!planet.industry?.overload;
  const cost = overloadCost(game, planet);
  return (
    <section className="panel">
      <div className="lbl">Sobrecarga industrial</div>
      <div className="small muted">
        +{Math.round(OVERLOAD.bonus * 100)} % de producción en todas las plantas de este asentamiento, a cambio de hélix y componentes cada hora
        (y un 25 % más de energía). Si faltan, el extra baja en proporción.
      </div>
      {lock ? (
        <div className="small why mt">Requiere {TECHS[lock[0]].name} {lock[1]}</div>
      ) : (
        <>
          <div className="small mt">
            Coste ahora: {num(cost.helix ?? 0)} de hélix y {num(cost.componentes ?? 0)} componentes por hora
            {on ? ` · funcionando al ${Math.round(flows.overload * 100)} %` : ""}
          </div>
          <button className={`btn small ${on ? "" : "pri"}`} onClick={() => act((g, now) => setOverload(g, planet.id, !on, now))}>
            {on ? "Apagar la Sobrecarga" : "Encender la Sobrecarga"}
          </button>
        </>
      )}
    </section>
  );
}
