/** Fase 9: bloqueos orbitales sobre tus mundos (aviso arriba y panel en Defensa). */
import {
  ORBITAL_LAYER, breakBlockade, defenseLayer, isWarship, seenFleet, type Blockade, type GameState, type Planet,
} from "@nova/engine";
import type { Act } from "./common";
import { duration, num } from "./format";
import { PowerTag } from "./galaxy/power-tag";
import { ShipList } from "./military";

/** Lo que podría romper el bloqueo ahora mismo desde ese mundo. */
function breakers(p: Planet) {
  const war = Object.entries(p.ships).filter(([id, n]) => n > 0 && isWarship(id)).reduce((a, [, n]) => a + n, 0);
  const orbital = Object.entries(p.defenses).filter(([id, n]) => n > 0 && defenseLayer(id) === ORBITAL_LAYER).reduce((a, [, n]) => a + n, 0);
  return { war, orbital };
}

function BlockadeCard({ game, b, act, compact }: { game: GameState; b: Blockade; act: Act; compact?: boolean }) {
  const p = game.planets.find((x) => x.id === b.planetId);
  if (!p) return null;
  const { war, orbital } = breakers(p);
  const can = war + orbital > 0;
  const routes = game.routes.filter((r) => r.active && (r.from === p.id || r.to === p.id)).length;
  return (
    <div className={compact ? "blockade-row" : "panel alert-panel blockade-panel"}>
      <div className="card-head">
        <div className="lbl">⛔ {p.name} bloqueado por {b.name}</div>
        <span className="pill derrota">se va en {duration(b.until - game.now)}</span>
      </div>
      <div className="small">
        Su flota se quedó en la órbita tras vencer. Mientras siga ahí, {routes === 1 ? `tu ruta de ${p.name} está parada, ` : routes > 1 ? `tus ${routes} rutas de ${p.name} están paradas, ` : "las rutas de este mundo se paran, "}
        de {p.name} no salen naves civiles y todo convoy que llegue tendrá que pelear con el bloqueo.
        {(b.stopped ?? 0) > 0 && <> Ya ha detenido {num(b.stopped!)} {b.stopped === 1 ? "convoy" : "convoyes"}.</>}
      </div>
      {!compact && (
        <>
          <PowerTag p={seenFleet(game, b.ships)} />
          <ShipList ships={b.ships} />
        </>
      )}
      <div className="row">
        <button className="btn pri small" disabled={!can} onClick={() => act((g, now) => breakBlockade(g, p.id, now))}>Romper el bloqueo</button>
        <span className="small muted">
          {can
            ? `Atacan tus ${war} naves de guerra atracadas en ${p.name}${orbital > 0 ? ` y ${orbital} defensas orbitales` : ""}.`
            : `No hay naves de guerra ni defensas orbitales en ${p.name}.`}{" "}
          También lo rompe una flota de guerra que mandes en despliegue desde otro mundo.
        </span>
      </div>
    </div>
  );
}

/** Aviso arriba: los bloqueos de todos tus mundos. */
export function BlockadeBanner({ game, act, hide }: { game: GameState; act: Act; hide?: string }) {
  const list = (game.blockades ?? []).filter((b) => b.planetId !== hide);
  if (list.length === 0) return null;
  return (
    <div className="banner alert-banner blockade-banner">
      <div className="grow">
        {list.map((b) => <BlockadeCard key={b.id} game={game} b={b} act={act} compact />)}
      </div>
    </div>
  );
}

/** Panel en la Defensa planetaria del mundo bloqueado. */
export function BlockadePanel({ game, planet, act }: { game: GameState; planet: Planet; act: Act }) {
  const b = (game.blockades ?? []).find((x) => x.planetId === planet.id);
  return b ? <BlockadeCard game={game} b={b} act={act} /> : null;
}
