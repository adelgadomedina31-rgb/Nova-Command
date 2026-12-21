/** Las etiquetas del interior de un sistema: el nombre de cada mundo, qué es y, debajo, lo que tiene junto a él. */
import type { RefObject } from "react";
import { Ban, Pickaxe, Radar, Recycle, Skull, Sparkles, Swords } from "lucide-react";
import type { GameState } from "@nova/engine";
import { num } from "../format";
import { refKey, type MapObject, type MapRef } from "./objects";
import type { SysNode, SystemView } from "./system-view";

/** Formación de navecitas: tres, cinco o siete según cuántas naves sean (la misma que dibuja la escena). */
export function FleetGlyph({ className, ships = 0 }: { className: string; ships?: number }) {
  const at = [[13, 6], [6, 12], [20, 12], ...(ships >= 10 ? [[-1, 18], [27, 18]] : []), ...(ships >= 100 ? [[13, 17], [13, 26]] : [])];
  const [w, h] = ships >= 100 ? [36, 34] : ships >= 10 ? [36, 26] : [26, 20];
  return (
    <svg className={`lg-fleet ${className}`} viewBox={`${13 - w / 2} 0 ${w} ${h}`} width={(w * 13) / 20} height={(h * 13) / 20} aria-hidden>
      {at.map(([x, y]) => <path key={`${x}:${y}`} d={`M${x} ${y! - 6}l4 11-4-3-4 3z`} />)}
    </svg>
  );
}

/** Tiempo corto para una etiqueta: 22 min, 3 h 5 min. */
function soon(ms: number): string {
  const m = Math.max(1, Math.ceil(ms / 60_000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
}

function pill(game: GameState, o: MapObject): { icon: React.ReactNode; text: string; tone: string } {
  switch (o.kind) {
    case "atracada": return { icon: <FleetGlyph className={o.side === "propio" ? "own" : "player"} ships={o.ships} />, text: num(o.ships), tone: "own" };
    case "orbita": return { icon: <FleetGlyph className="own" ships={o.ships} />, text: `${num(o.ships)} en órbita`, tone: "own" };
    case "mineria": return { icon: <Pickaxe size={13} />, text: num(o.ships), tone: "own" };
    case "incursion": {
      const at = game.raids.find((r) => o.ref.type === "incursion" && r.id === o.ref.id)?.arriveAt;
      return { icon: <FleetGlyph className="raid" ships={o.ships} />, text: at ? `Ataque en ${soon(at - game.now)}` : "Ataque", tone: "bad" };
    }
    case "bloqueo": return { icon: <Ban size={13} />, text: "Bloqueo", tone: "bad" };
    case "batalla": return { icon: <Swords size={13} />, text: "Batalla", tone: "gold" };
    case "escombros": return { icon: <Recycle size={13} />, text: "Escombros", tone: "gray" };
    case "nido": return { icon: <Skull size={13} />, text: o.label, tone: "bad" };
    case "senal": return { icon: <Radar size={13} />, text: "Señal", tone: "bad" };
    default: return { icon: <Sparkles size={13} />, text: o.label, tone: "gold" };
  }
}

const CHIP_SHORT: Record<string, string> = { "Puesto avanzado": "Puesto" };

/** 3: elegido o señalado; 2: tuyo o con algo; 1: planeta o cúmulo libre; 0: luna o asteroide libre. */
function priority(n: SysNode, on: boolean): number {
  if (on) return 3;
  if (n.tone !== "libre" || n.objects.length > 0 || n.kind === "punto") return 2;
  return n.look === "asteroide" || n.parent ? 0 : 1;
}

export function SystemLabels({ game, view, layer, picked, hover, onPick }: { game: GameState; view: SystemView; layer: RefObject<HTMLDivElement | null>; picked: string | null; hover: string | null; onPick: (r: MapRef) => void }) {
  return (
    <div className="g3-labels sy-labels" ref={layer}>
      {view.nodes.map((n) => {
        const on = refKey(n.ref) === picked;
        return (
          <div key={n.key} data-node={n.key} data-pri={priority(n, on || n.key === hover)} className={`sy-label t-${n.tone} ${on ? "on" : ""}`}>
            <i className="sy-lead" aria-hidden />
            <button className="sy-name" onClick={() => onPick(n.ref)}>
              {n.name}
              {n.chip && n.chip !== n.name && <span className="sy-chip">{CHIP_SHORT[n.chip] ?? n.chip}</span>}
            </button>
            {n.objects.length > 0 && (
              <div className="sy-objs">
                {n.objects.map((o) => {
                  const p = pill(game, o);
                  return <button key={o.key} className={`sy-pill p-${p.tone} ${refKey(o.ref) === picked ? "on" : ""}`} title={o.label} aria-label={o.label} onClick={() => onPick(o.ref)}>{p.icon}<span>{p.text}</span></button>;
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
