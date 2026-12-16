/**
 * Fase 5: panel de la capital. Capacidad de mando (cuántos asentamientos
 * gobiernas sin penalización), lo que gasta cada uno y el Astillero Capital.
 */
import {
  BIOMES, CAPITAL_YARD, COMMAND, SETTLEMENT_NAMES, commandCapacity, commandCost, commandPenaltyFraction, commandUsed, homePlanet,
  type GameState,
} from "@nova/engine";
import { dec } from "./format";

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
