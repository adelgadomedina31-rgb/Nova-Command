/**
 * Mapa del universo: las 9 galaxias con sus 5 regiones y, de la región elegida,
 * sus 100 sistemas (de jugadores, libres, de NPC y de frontera). Tocar un
 * sistema lleva la vista de la galaxia hasta allí.
 */
import { useEffect, useState } from "react";
import {
  GALAXIES, NEUTRAL, NEUTRAL_GALAXY, SYSTEMS_PER_GALAXY, generateSystem, homePlanet, inNeutralZone, isNatalHome, region, regionOf, systemRole,
  type GameState, type SystemRole,
} from "@nova/engine";
import { dec } from "../format";

const REGIONS = regionOf(SYSTEMS_PER_GALAXY);
const PER_REGION = 50;
const ROLES: Record<SystemRole, { name: string; text: string }> = {
  natal: { name: "Jugadores", text: "Un sistema para cada jugador" },
  libre: { name: "Libres", text: "Para colonizar, minar y montar puestos" },
  npc: { name: "Mundos NPC y piratas", text: "Para comerciar o atacar" },
  frontera: { name: "Frontera", text: "Sin ley: más riesgo y mejor mena" },
};
const ROLE_IDS = Object.keys(ROLES) as SystemRole[];

export function UniverseMap({ game, galaxy, regionId, onGo, onClose }: {
  game: GameState; galaxy: number; regionId: number; onGo: (galaxy: number, system: number) => void; onClose: () => void;
}) {
  const [at, setAt] = useState({ g: galaxy, r: regionId });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const home = homePlanet(game).coords;
  const mine = new Set(game.planets.filter((p) => p.coords.galaxy === at.g).map((p) => p.coords.system));
  const shared = isNatalHome(game.seed, home);
  const info = region(game.seed, at.g, at.r, home);
  const systems = Array.from({ length: info.lastSystem - info.firstSystem + 1 }, (_, i) => info.firstSystem + i);
  const count = (role: SystemRole) => systems.filter((system) => systemRole({ galaxy: at.g, system }) === role).length;
  return (
    <div className="modal-scrim" onClick={onClose}>
      <section className="modal um-modal" role="dialog" aria-modal="true" aria-label="Mapa del universo" onClick={(e) => e.stopPropagation()}>
        <div className="card-head">
          <div>
            <div className="lbl">9 galaxias · sitio para 2.000 jugadores</div>
            <h2 className="reph">Mapa del universo</h2>
          </div>
          <button className="btn ghost small" onClick={onClose}>Cerrar</button>
        </div>
        {!shared && (
          <p className="small um-note">
            Tu partida empezó antes de este reparto: conserva tu sistema, tus colonias y tus vecinos; solo cambia la galaxia 5. Aquí ves dónde irán los demás jugadores en el universo compartido.
          </p>
        )}
        <div className="um-cols">
          <div className="um-grid">
            {Array.from({ length: GALAXIES }, (_, i) => i + 1).map((g) => (
              <article key={g} className={`um-gal ${g === home.galaxy ? "mine" : ""} ${g === NEUTRAL_GALAXY ? "war" : ""}`}>
                <b>Galaxia {g}</b>
                <div className="um-regs">
                  {Array.from({ length: REGIONS }, (_, i) => i + 1).map((r) => {
                    const here = home.galaxy === g && regionOf(home.system) === r;
                    return (
                      <button key={r} className={`um-reg ${at.g === g && at.r === r ? "on" : ""} ${here ? "home" : ""}`} aria-pressed={at.g === g && at.r === r} onClick={() => setAt({ g, r })}
                        aria-label={`Galaxia ${g}, región ${r}${here ? " (la tuya)" : ""}`}>{r}</button>
                    );
                  })}
                </div>
                <small>{g === NEUTRAL_GALAXY ? "Tierra de nadie" : `${PER_REGION * REGIONS} jugadores`}{g === home.galaxy ? " · la tuya" : ""}</small>
              </article>
            ))}
          </div>
          <div className="um-detail">
            <div>
              <div className="lbl">Galaxia {at.g} · región {at.r} · sistemas {info.firstSystem}–{info.lastSystem}</div>
              <h3 className="reph">{info.name}</h3>
            </div>
            <div className="um-sys">
              {systems.map((system) => {
                const role = systemRole({ galaxy: at.g, system });
                const isHome = at.g === home.galaxy && system === home.system;
                const label = `${generateSystem(game.seed, at.g, system, home).name} [${at.g}:${system}] · ${isHome ? "tu capital" : mine.has(system) ? "tienes un asentamiento" : ROLES[role].name}`;
                return <button key={system} className={`um-dot r-${role} ${isHome ? "home" : mine.has(system) ? "own" : ""}`} title={label} aria-label={label} onClick={() => onGo(at.g, system)} />;
              })}
            </div>
            {inNeutralZone(at.g, home) && (
              <p className="small um-note war">
                Tierra de nadie. Los asteroides traen {dec(NEUTRAL.oreK)} veces más mena y más titanita y neodimio, y los sucesos dan el doble de botín.
                A cambio, los convoyes sufren el doble de emboscadas. Tus defensores también pueden emboscar aquí sin Sensores 4.
              </p>
            )}
            <ul className="um-roles">
              {ROLE_IDS.filter((r) => count(r) > 0).map((r) => (
                <li key={r}><i className={`um-dot r-${r}`} /><span><b>{count(r)} · {ROLES[r].name}</b><small>{ROLES[r].text}</small></span></li>
              ))}
              {mine.size > 0 && <li><i className="um-dot r-libre own" /><span><b>Con aro azul</b><small>Tu capital y tus asentamientos</small></span></li>}
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
}
