/**
 * Mapa del universo: las 9 galaxias con sus regiones, los sectores natales
 * (uno por jugador), la frontera y la galaxia en disputa. Tocar un sector o
 * una región lleva la vista de la galaxia hasta allí.
 */
import { useEffect } from "react";
import {
  CONTESTED_GALAXY, GALAXIES, SYSTEMS_PER_GALAXY, homePlanet, isNatalRegion, natalSlots, region, regionOf, sectorStatus,
  type GameState, type SectorStatus, type Security,
} from "@nova/engine";

const REGIONS = regionOf(SYSTEMS_PER_GALAXY);
const SEC: Record<Security, string> = { alta: "Segura", baja: "Frontera", sin_ley: "Sin ley" };
const STATUS: Record<SectorStatus, string> = { tuyo: "Tu sector", ocupado: "Sector ocupado", libre: "Sector libre, reservado para un jugador nuevo" };

export function UniverseMap({ game, galaxy, onGo, onClose }: { game: GameState; galaxy: number; onGo: (galaxy: number, system: number) => void; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const home = homePlanet(game).coords;
  const colonies = game.planets.filter((p) => p.kind === "planeta" && p.id !== game.homeId);
  // La tuya, la primera.
  const galaxies = Array.from({ length: GALAXIES }, (_, i) => i + 1).sort((a, b) => Number(b === home.galaxy) - Number(a === home.galaxy) || a - b);
  const free = galaxies.flatMap((g) => natalSlots(game.seed, g)).filter((s) => sectorStatus(game, s) === "libre").length;
  return (
    <div className="modal-scrim" onClick={onClose}>
      <section className="modal um-modal" role="dialog" aria-modal="true" aria-label="Mapa del universo" onClick={(e) => e.stopPropagation()}>
        <div className="card-head">
          <div>
            <div className="lbl">9 galaxias · {free} sectores libres para jugadores</div>
            <h2 className="reph">Mapa del universo</h2>
          </div>
          <button className="btn ghost small" onClick={onClose}>Cerrar</button>
        </div>
        <p className="small muted um-intro">
          Cada jugador nuevo recibe un sector propio de 20 sistemas en una región segura. Entre las regiones seguras hay frontera, y la galaxia {CONTESTED_GALAXY} no
          tiene planetas natales: es para quien la conquiste.
        </p>
        <div className="um-grid">
          {galaxies.map((g) => {
            const slots = natalSlots(game.seed, g);
            return (
              <article key={g} className={`um-gal ${g === home.galaxy ? "mine" : ""} ${g === CONTESTED_GALAXY ? "war" : ""} ${g === galaxy ? "here" : ""}`}>
                <header>
                  <b>Galaxia {g}</b>
                  {g === home.galaxy ? <span className="chip own-chip">Tu galaxia</span> : g === CONTESTED_GALAXY ? <span className="chip sec-sin_ley">En disputa</span> : null}
                </header>
                {Array.from({ length: REGIONS }, (_, i) => i + 1).map((r) => {
                  const info = region(game.seed, g, r, home);
                  const cols = colonies.filter((p) => p.coords.galaxy === g && regionOf(p.coords.system) === r).length;
                  return (
                    <div key={r} className={`um-reg s-${info.security}`}>
                      <button className="um-name" onClick={() => onGo(g, Math.round((info.firstSystem + info.lastSystem) / 2))} title={`Ir a ${info.name} (sistemas ${info.firstSystem}–${info.lastSystem})`}>
                        <span>{info.name}</span>
                        <small>{SEC[info.security]}{cols > 0 ? ` · ${cols} ${cols === 1 ? "colonia" : "colonias"}` : ""}</small>
                      </button>
                      <div className="um-slots">
                        {isNatalRegion(g, r) && slots.filter((s) => s.region === r).map((s) => {
                          const st = sectorStatus(game, s);
                          const at = st === "tuyo" ? home.system : s.system;
                          const text = `${STATUS[st]} [${g}:${at}]`;
                          return <button key={s.sector} className={`um-slot ${st}`} title={text} aria-label={text} onClick={() => onGo(g, at)} />;
                        })}
                      </div>
                    </div>
                  );
                })}
              </article>
            );
          })}
        </div>
        <div className="um-legend small muted">
          <span><i className="um-slot tuyo" /> Tu sector</span>
          <span><i className="um-slot libre" /> Libre para un jugador</span>
          <span><i className="um-slot ocupado" /> Ocupado</span>
          <span><i className="um-key s-alta" /> Segura</span>
          <span><i className="um-key s-baja" /> Frontera</span>
          <span><i className="um-key s-sin_ley" /> Sin ley</span>
        </div>
      </section>
    </div>
  );
}
