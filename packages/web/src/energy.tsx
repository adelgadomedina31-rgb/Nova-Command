/**
 * Vista de Energía y hélix de un asentamiento: cuánta energía se produce y
 * se gasta, cuántas baterías hay (y su tope), el ritmo de la Planta de
 * baterías, y el hélix guardado frente a la capacidad del depósito.
 */
import {
  BATTERY, BUILDINGS, SHIP_CLASSES, cellChargeRate, cellChargerMax, setCellPct, batteriesOf, batteryCapacity, batteryPlantMax, energyBreakdown, helixCapacity, helixPlantCap, helixRatioOn, batteryInputs, productionRates,
  setBatteryPct, setHelixPct, setHelixFromStock, TANKER, type GameState, type Planet,
} from "@nova/engine";
import { PctSlider, type Act } from "./common";
import { dec, duration, num, signed } from "./format";
import { EnergyIcon, GoodIcon } from "./res";

const HOUR = 3_600_000;

const label = (id: string) => (id === "defensas" ? "Defensas instaladas" : BUILDINGS[id as keyof typeof BUILDINGS]?.name ?? SHIP_CLASSES[id]?.name ?? id);

/** Una batería dibujada por segmentos (10), que se llena con la carga. */
function BatteryGauge({ have, cap, state }: { have: number; cap: number; state: "carga" | "descarga" | "quieta" }) {
  const pct = cap > 0 ? Math.min(1, have / cap) : 0;
  const lit = Math.round(pct * 10);
  return (
    <div className={`bgauge ${state}`} aria-label={`${Math.round(pct * 100)} %`}>
      <div className="bgauge-body">
        {Array.from({ length: 10 }, (_, i) => <span key={i} className={i < lit ? "on" : ""} />)}
      </div>
      <div className="bgauge-cap" />
    </div>
  );
}

function Tile({ k, v, sub, tone }: { k: string; v: string; sub?: string; tone?: "good" | "bad" | "warn" }) {
  return (
    <div className={`etile ${tone ?? ""}`}>
      <div className="small muted">{k}</div>
      <div className="etile-v">{v}</div>
      {sub && <div className="small muted">{sub}</div>}
    </div>
  );
}

export function EnergyView({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const ctx = { speed: game.speed, research: game.research, state: game };
  const rates = productionRates(planet, ctx);
  const e = rates.energy;
  const bal = e.produced - e.consumed;
  const bat = batteriesOf(planet);
  const cap = batteryCapacity(planet);
  const plant = planet.buildings.planta_baterias ?? 0;
  const bank = planet.buildings.banco_baterias ?? 0;
  const rate = rates.batteries;
  const state = rate > 0 ? "carga" : rate < 0 ? "descarga" : "quieta";
  const plantMax = batteryPlantMax(planet, game.speed);
  const { sources, consumers } = energyBreakdown(planet, game.research);
  const cellRate = cellChargeRate(planet, e, game.speed);
  const cellMax = cellChargerMax(planet, game.speed);
  const charger = planet.buildings.cargador_celdas ?? 0;

  const hx = planet.goods?.helix ?? 0;
  const hxCap = helixCapacity(planet);
  const hxPlant = planet.buildings.planta_helix ?? 0;
  const hxDepot = planet.buildings.deposito_helix ?? 0;
  const ratio = helixRatioOn(planet, game.research);
  const plantCap = helixPlantCap(planet, ctx) * e.ratio * ((planet.helixPct ?? 100) / 100);
  const fresh = productionRates({ ...planet, buildings: { ...planet.buildings, planta_helix: 0 } }, ctx).perHour.helio3;

  let batNote: string;
  if (rate > 0) batNote = `Cargando ${num(rate)} baterías/h · llenas en ${duration(((cap - bat) / rate) * HOUR)} · gasta ${num(rate * batteryInputs(planet).silicio)} de silicio/h`;
  else if (rate < 0) batNote = `Cubriendo un déficit: gasta ${num(-rate)} baterías/h · vacías en ${duration((bat / -rate) * HOUR)}`;
  else if (plant === 0) batNote = "Sin Planta de baterías: no se fabrican. Constrúyela en Planeta → Energía.";
  else if (bat >= cap) batNote = "Banco lleno: la planta espera. Amplía el Banco de baterías para guardar más.";
  else if ((planet.batteryPct ?? 100) === 0) batNote = "Planta parada (ritmo 0 %).";
  else if (bal <= 0) batNote = "No sobra energía: la planta solo carga con la energía sobrante.";
  else batNote = "En espera.";

  return (
    <>
      <section className="panel intro">
        <div className="lbl">Energía y hélix · {planet.name}</div>
        <div className="small muted">
          Las centrales y los satélites dan energía. El Cargador de celdas carga las celdas de munición con la energía que sobra
          (sale en el consumo mientras carga; nunca gasta baterías ni frena las minas). Lo que queda lo convierte en baterías la Planta de baterías
          (al ritmo que elijas) y se guardan en el Banco de baterías hasta su tope. Si falta energía, el planeta gasta baterías y no pierde producción hasta vaciarlas. Las baterías se venden
          en el mercado y las llevan los transportes.
        </div>
      </section>

      <section className="panel">
        <div className="lbl"><EnergyIcon /> Red eléctrica</div>
        <div className="etiles">
          <Tile k="Producida" v={num(e.produced)} sub="por hora" />
          <Tile k="Consumida" v={num(e.consumed)} sub="por hora" />
          <Tile k="Balance" v={signed(bal)} tone={bal >= 0 ? "good" : e.fromBattery ? "warn" : "bad"} sub={bal >= 0 ? "sobra para baterías" : e.fromBattery ? "tirando de baterías" : "falta energía"} />
          <Tile k="Rendimiento" v={`${Math.round(e.ratio * 100)} %`} tone={e.ratio < 1 ? "bad" : "good"} sub="minas y fábricas" />
        </div>
      </section>

      <section className="panel">
        <div className="lbl">Cargador de celdas · nivel {charger}</div>
        <div className="etiles">
          <Tile k="Cargando" v={`${num(cellRate)}/h`} sub={`hasta ${num(cellMax)} celdas/h`} tone={cellRate > 0 ? "good" : undefined} />
          <Tile k="Energía que usa" v={num(e.cells ?? 0)} sub="solo de la que sobra" />
          <Tile k="Depósito de celdas" v={`${num(planet.depot?.celda ?? 0)}`} sub="munición de láser, plasma e iónicas" />
        </div>
        <PctSlider label="Ritmo del Cargador de celdas" value={planet.cellPct ?? 100} onCommit={(v) => act((g, now) => setCellPct(g, planet.id, v, now))} />
        <div className="small muted">
          {charger === 0 ? "Sin Cargador: solo la armería del planeta carga unas pocas por hora. Constrúyelo en Planeta → Energía (pide Arsenal 1)." : "Cada celda gasta 2 de energía y 3 de silicio. Con el depósito lleno no gasta nada."}
        </div>
      </section>

      <section className="panel">
        <div className="lbl">Baterías</div>
        <div className="bat-main">
          <BatteryGauge have={bat} cap={cap} state={state} />
          <div className="bat-txt">
            <div className="bat-count"><b>{num(Math.floor(bat))}</b><span className="muted"> / {num(cap)} baterías</span></div>
            <div className="small muted">{num(bat * BATTERY.energy)} de energía guardada · {BATTERY.energy} por batería</div>
            <div className={`small ${state === "descarga" ? "warn" : state === "carga" ? "good" : "muted"}`}>{batNote}</div>
          </div>
        </div>
        <div className="etiles">
          <Tile k="Planta de baterías" v={`Nv ${plant}`} sub={plant > 0 ? `hasta ${num(plantMax)}/h a este ritmo` : "sin construir"} />
          <Tile k="Banco de baterías" v={`Nv ${bank}`} sub={`tope ${num(cap)}`} />
          <Tile k="Coste" v={`${dec(batteryInputs(planet).celdas)} celda bruta`} sub={`o ${dec(batteryInputs(planet).silicio)} de silicio sin celdas · + ${BATTERY.energy} de energía cada una${planet.kind === "luna" ? " · refinado lunar: −25 %" : ""}`} />
        </div>
        {plant > 0 && (
          <PctSlider
            label="Ritmo de la Planta de baterías"
            value={planet.batteryPct ?? 100}
            onCommit={(v) => act((g, now) => setBatteryPct(g, planet.id, v, now))}
          />
        )}
      </section>

      <section className="panel">
        <div className="lbl"><GoodIcon g="helix" size={18} /> Hélix · combustible de las naves</div>
        <div className="card-head">
          <div><b>{num(hx)}</b><span className="muted"> / {num(hxCap)}</span></div>
          <div className={`small ${rates.helix > 0 ? "good" : "muted"}`}>{signed(rates.helix)}/h</div>
        </div>
        <div className="bar helixbar"><span style={{ width: `${hxCap > 0 ? Math.min(100, (100 * hx) / hxCap) : 0}%` }} /></div>
        <div className="small muted">
          {hx >= hxCap
            ? "Almacén lleno: la Planta de hélix se detiene y el helio-3 se queda como materia prima. Amplía el Almacén de hélix (Planeta → Almacenes)."
            : rates.helix > 0
              ? `Lleno en ${duration(((hxCap - hx) / rates.helix) * HOUR)} · consume ${num(rates.helix * ratio)} de helio-3/h`
              : hxPlant === 0
                ? "Sin Planta de hélix: constrúyela en Planeta → Extracción."
                : "La planta no refina ahora (ritmo 0 % o sin helio-3 recién extraído)."}
        </div>
        <div className="etiles">
          <Tile k="Planta de hélix" v={`Nv ${hxPlant}`} sub={hxPlant > 0 ? `hasta ${num(plantCap / ratio)} hélix/h · ${ratio.toFixed(2)} de helio-3 cada uno` : "sin construir"} />
          <Tile k="Almacén de hélix" v={`Nv ${hxDepot}`} sub={`capacidad ${num(hxCap)}`} />
          <Tile k="Helio-3 extraído" v={`${num(Math.max(0, fresh))}/h`} sub={fresh < plantCap ? "el extractor limita la planta" : "la planta va al tope"} tone={fresh < plantCap ? "warn" : "good"} />
        </div>
        {hxPlant > 0 && (
          <>
            <PctSlider label="Ritmo de la Planta de hélix" value={planet.helixPct ?? 100} onCommit={(v) => act((g, now) => setHelixPct(g, planet.id, v, now))} />
            <label className="toggle-row">
              <input type="checkbox" checked={!!planet.helixFromStock} onChange={(ev) => act((g, now) => setHelixFromStock(g, planet.id, ev.target.checked, now))} />
              <span>
                <b>Refinar también el helio-3 del tanque</b>
                <span className="small muted"> · la planta trabaja a tope ({num(plantCap)} helio-3/h) aunque el extractor dé menos, gastando lo guardado ({num(planet.resources.helio3)} ahora). Se para sola al vaciarlo.</span>
              </span>
            </label>
          </>
        )}
        <details className="hx-sources">
          <summary>Cómo conseguir más hélix</summary>
          <ul className="small">
            <li><b>Planta de hélix</b>: sube el Extractor de helio-3 a la par; si el extractor se queda corto, activa «refinar del tanque».</li>
            <li><b>Catálisis de hélix</b> (investigación, Química 3): menos helio-3 por unidad (hasta 1:1) y +10 % de planta por nivel.</li>
            <li><b>Refinería</b>: receta «Hélix» con el helio-3 del tanque (1,5 por unidad), aparte de la planta.</li>
            <li><b>Gigantes gaseosos</b>: las naves mineras sacan sobre todo helio-3 de su atmósfera.</li>
            <li><b>Cisternas de hélix</b> (Universo → Sucesos): escóltalas y pagan el {Math.round(TANKER.escortShare * 100)} % de su carga en hélix; o asáltalas con cisternas propias.</li>
            <li><b>Botín</b>: nidos saqueados, convoyes, restos a la deriva y las incursiones que rechazas dejan hélix.</li>
            <li><b>Mercado y mercader ambulante</b>: el mercader casi siempre trae hélix barato.</li>
          </ul>
        </details>
      </section>

      <section className="panel">
        <div className="lbl">De dónde sale y a dónde va</div>
        <div className="eflow">
          <div>
            <div className="small muted">Fuentes</div>
            {sources.length === 0 && <div className="small muted">Nada produce energía.</div>}
            {sources.map((s) => (
              <div key={s.id} className="eflow-row">
                <span>{label(s.id)}</span>
                <span className="bar thin"><span style={{ width: `${e.produced > 0 ? (100 * s.value) / e.produced : 0}%` }} /></span>
                <b className="good mono">+{num(s.value)}</b>
              </div>
            ))}
          </div>
          <div>
            <div className="small muted">Consumo</div>
            {consumers.length === 0 && <div className="small muted">Nada consume energía.</div>}
            {consumers.map((s) => (
              <div key={s.id} className="eflow-row">
                <span>{label(s.id)}</span>
                <span className="bar thin use"><span style={{ width: `${e.consumed > 0 ? (100 * s.value) / e.consumed : 0}%` }} /></span>
                <b className="bad mono">−{num(s.value)}</b>
              </div>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
