/**
 * Fase 5: panel de la capital. Capacidad de mando (cuántos asentamientos
 * gobiernas sin penalización), lo que gasta cada uno y el Astillero Capital.
 */
import {
  BIOMES, CAPITAL_YARD, COMMAND, ERAS, ERA_CAPS, ITEM_NAMES, POWER_TIERS, SETTLEMENT_NAMES, commandCapacity, commandCost, commandPenaltyFraction,
  commandUsed, eraCost, eraMilestones, erasOn, homePlanet, powerNow, powerText, powerTier, rememberedPower,
  type GameState, type GoodId,
} from "@nova/engine";
import { ReqList } from "./common";
import { compact, dec, duration, num } from "./format";

/**
 * Fase 5b: la era del imperio (nivel del Alto Mando) y el nivel de poder.
 * Muestra el rango, el poder con su desglose, la Gloria, los topes de la
 * era actual y lo que pide la siguiente.
 */
export function EraPanel({ game }: { game: GameState }) {
  const home = homePlanet(game);
  const am = home.buildings.alto_mando ?? 0;
  const era = ERAS[am - 1];
  const next = ERAS[am];
  const p = powerNow(game);
  const remembered = rememberedPower(game);
  const tier = powerTier(remembered);
  const nextTier = POWER_TIERS.find((t) => t.min > remembered);
  const on = erasOn(game);
  const ms = next ? eraMilestones(game, am + 1) : [];
  const c = next ? eraCost(am + 1) : null;
  const goods = c ? (Object.entries(c.goods) as [GoodId, number][]) : [];
  return (
    <section className="panel era-panel">
      <div className="cmd-row">
        <h2 style={{ margin: 0 }}>{era ? `Era ${am} · ${era.era}` : "Sin era: construye el Alto Mando"}</h2>
        {era && <span className="chip capital-chip">{era.rank}</span>}
      </div>
      <div className="era-power">
        <div>
          <div className="muted small">Nivel de poder</div>
          <div className="cmd-big mono">{powerText(remembered)}</div>
          <div className="small">
            {tier}
            {nextTier && <span className="muted"> · {nextTier.name} desde {num(nextTier.min)}</span>}
          </div>
        </div>
        <div className="small">
          <div>Base {powerText(p.base)} <span className="muted">(era {dec(p.era)}, tecnología {dec(p.tech)}, edificios {dec(p.buildings)}, asentamientos {dec(p.settlements)})</span></div>
          <div>Fuerza {powerText(p.force)} <span className="muted">(flota y defensas: {compact(p.value * 1000)} en coste, por su calidad)</span></div>
          {remembered > p.total + 0.05 && <div className="muted">Perdiste fuerza hace poco: el poder baja despacio (−3 % al día) hasta {powerText(p.total)}.</div>}
          <div>Gloria {dec(game.glory ?? 1000)} <span className="muted">(sube al ganar a otros jugadores; no cambia tu poder)</span></div>
        </div>
      </div>
      {on && (
        <div className="small muted">
          Topes de tu era: edificios hasta nivel {ERA_CAPS.buildingBase + ERA_CAPS.buildingPerLevel * am}, tecnologías hasta nivel{" "}
          {ERA_CAPS.techBase + ERA_CAPS.techPerLevel * am}, Fábrica de robots hasta {am + ERA_CAPS.robotsOver}.
          {era && <> Esta era abrió: {era.unlocks}.</>}
        </div>
      )}
      {next && c ? (
        <details open={am < 3}>
          <summary className="small">
            Siguiente: era {am + 1} · {next.era} ({next.rank}) · {duration(c.hours * 3_600_000)} de obra
          </summary>
          <div className="small">
            Cuesta {num(c.cost.ferrita)} ferrita, {num(c.cost.silicio)} silicio{c.cost.helio3 > 0 && <>, {num(c.cost.helio3)} helio-3</>}
            {goods.map(([g, n]) => <span key={g}>, {num(n)} {ITEM_NAMES[g].toLowerCase()}</span>)}
            {c.credits > 0 && <>, {num(c.credits)} créditos</>}. Abre: {next.unlocks}.
          </div>
          {ms.length > 0 && (ms.every((r) => r.ok) ? <div className="small good">✓ Hitos cumplidos</div> : <ReqList reqs={ms} />)}
          <div className="small muted">El tiempo es real: ni los robots ni la velocidad del universo lo acortan.</div>
        </details>
      ) : (
        am >= ERAS.length && <div className="small good">Has llegado a la última era.</div>
      )}
    </section>
  );
}

export function CommandPanel({ game }: { game: GameState }) {
  const home = homePlanet(game);
  const used = commandUsed(game);
  const cap = commandCapacity(game);
  const penalty = commandPenaltyFraction(game);
  const mando = home.buildings.alto_mando ?? 0;
  const yard = home.buildings.astillero_capital ?? 0;
  const own = game.planets.filter((p) => p.id !== home.id && (!p.owner || p.owner === game.player.id));
  const by = (k: "planeta" | "luna" | "puesto") => own.filter((p) => p.kind === k).length;
  const specialized = own.filter((p) => p.kind === "planeta" && p.biome);
  const pct = Math.min(100, (100 * used) / Math.max(1, cap));
  return (
    <section className="panel command-panel">
      <div className="cmd-row">
        <h2 style={{ margin: 0 }}>Capital del imperio</h2>
        <span className="chip capital-chip">Alto Mando {mando}</span>
        <span className="chip capital-chip">Astillero Capital {yard}</span>
      </div>
      <div className="cmd-row">
        <span className="cmd-big">{dec(used)} / {dec(cap)}</span>
        <span className="muted small">puntos de mando</span>
        {penalty > 0 ? (
          <span className="small warn">
            Te pasas en {dec(used - cap)}: tus colonias, lunas y puestos producen un {Math.round(penalty * 100)} % menos (la capital no). Sube el Alto Mando.
          </span>
        ) : (
          <span className="small good">Sin penalización · te quedan {dec(cap - used)} puntos</span>
        )}
      </div>
      <div className={`bar ${penalty > 0 ? (penalty >= COMMAND.maxPenalty ? "bad" : "over") : ""}`}>
        <span style={{ width: `${pct}%` }} />
      </div>
      <div className="small muted">
        {by("planeta")} {by("planeta") === 1 ? "colonia" : "colonias"} × {COMMAND.cost.planeta} · {by("luna")} {by("luna") === 1 ? "luna" : "lunas"} × {COMMAND.cost.luna} ·{" "}
        {by("puesto")} {by("puesto") === 1 ? "puesto" : "puestos"} × {dec(COMMAND.cost.puesto)}. Capacidad: {COMMAND.base} + {COMMAND.perLevel} por nivel de Alto Mando
        {(game.research.administracion_imperial ?? 0) > 0 && ` + ${COMMAND.perAdminLevel} por nivel de Administración imperial`}. Cada punto de más resta un{" "}
        {Math.round(COMMAND.penaltyPerPoint * 100)} % (hasta −{Math.round(COMMAND.maxPenalty * 100)} %).
      </div>
      <div className="small muted">
        Naves capitales (XL): {yard > 0 ? "las fabricas aquí, en la cola del Astillero orbital; cada nivel del Astillero Capital las acelera." : "necesitas el Astillero Capital en esta capital."} En una colonia, solo
        con Astillero orbital {CAPITAL_YARD.colonyOrbital} y Alto Mando {CAPITAL_YARD.colonyCommand} aquí, a coste ×{CAPITAL_YARD.colonyCostFactor}
        {mando >= CAPITAL_YARD.colonyCommand ? " (ya lo tienes)." : "."}
      </div>
      {own.length > 0 && (
        <details>
          <summary className="small">Asentamientos y su bioma</summary>
          <ul className="small">
            {own.map((p) => (
              <li key={p.id}>
                {p.name} · {SETTLEMENT_NAMES[p.kind]} · {dec(commandCost(game, p))} {commandCost(game, p) === 1 ? "punto" : "puntos"}
                {p.biome && <> · <span className={`chip biome-chip b-${p.biome}`}>{BIOMES[p.biome].name}</span></>}
              </li>
            ))}
          </ul>
          {specialized.length === 0 && <div className="small muted">Aún no tienes colonias: al explorar un sistema verás el bioma de cada planeta.</div>}
        </details>
      )}
    </section>
  );
}
