/** Las etiquetas del interior de un sistema: el nombre de cada mundo, qué es y, debajo, lo que tiene junto a él. */
import type { RefObject } from "react";
import { Ban, Pickaxe, Radar, Skull, Sparkles, Swords } from "lucide-react";
import type { GameState } from "@nova/engine";
import { num } from "../format";
import { refKey, type MapObject, type MapRef, type Side, type SystemBadge } from "./objects";
import type { SysNode, SystemView } from "./system-view";

/** Formación de navecitas: tres, cinco o siete según cuántas naves sean, del color de su bando. La enemiga viene hacia ti. */
export function FleetGlyph({ side, ships = 0 }: { side: Side; ships?: number }) {
  const at = [[13, 6], [6, 12], [20, 12], ...(ships >= 10 ? [[-1, 18], [27, 18]] : []), ...(ships >= 100 ? [[13, 17], [13, 26]] : [])];
  const [w, h] = ships >= 100 ? [36, 34] : ships >= 10 ? [36, 26] : [26, 20];
  return (
    <svg className={`lg-fleet s-${side}`} viewBox={`${13 - w / 2} 0 ${w} ${h}`} width={(w * 13) / 20} height={(h * 13) / 20} aria-hidden>
      {at.map(([x, y]) => <path key={`${x}:${y}`} d={`M${x} ${y! - 6}l4 11-4-3-4 3z`} />)}
    </svg>
  );
}

/** Restos de una batalla: una nave partida en dos, la rotura al rojo y trozos sueltos. */
export function WreckIcon({ size = 15 }: { size?: number }) {
  return (
    <svg className="wreck-ico" viewBox="0 0 24 24" width={size} height={size} aria-hidden>
      <path className="w-hull" d="M1.6 13.4 8 7.6l3.3-.4-1.5 2.6 1.6 1.5-2.7 1.9.6 2.5-3.9.8z" />
      <path className="w-hull" d="m14 9.6 2.2-3.4 4.6-1.6 1.6 1.7-1.3 4.5-3.6 2.7-2.6-.3 1-1.8z" />
      <path className="w-hot" d="m11.3 7.2-1.5 2.6 1.6 1.5-2.7 1.9.6 2.5 1.3-2 2.6-1.3-1.5-2.2zM14 9.6l1.9 1.8-1 1.8-1.2-1.7z" />
      <path className="w-bit" d="m13.2 16 2.4-.6.7 2-2 1zM18.4 16.6l1.7.3-.6 1.7-1.5-.6zM6.2 18.6l1.9-.6.4 1.7-1.6.6zM10.6 19.6l1.2.4-.6 1.2-1-.4zM11.4 3.4l1.5-.5.3 1.4-1.2.3zM5.4 4.8l1.1.2-.5 1.1-.9-.4z" />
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
    case "atracada": return { icon: <FleetGlyph side={o.side} ships={o.ships} />, text: num(o.ships), tone: o.side };
    case "orbita": return { icon: <FleetGlyph side={o.side} ships={o.ships} />, text: `${num(o.ships)} en órbita`, tone: o.side };
    case "mineria": return { icon: <Pickaxe size={14} />, text: `${num(o.ships)} minando`, tone: o.side };
    case "incursion": {
      const at = game.raids.find((r) => o.ref.type === "incursion" && r.id === o.ref.id)?.arriveAt;
      return { icon: <FleetGlyph side={o.side} ships={o.ships} />, text: at ? `Ataque en ${soon(at - game.now)}` : "Ataque", tone: o.side };
    }
    case "bloqueo": return { icon: <Ban size={13} />, text: "Bloqueo", tone: o.side };
    case "batalla": return { icon: <Swords size={13} />, text: "Batalla", tone: "gold" };
    case "escombros": return { icon: <WreckIcon size={17} />, text: "Escombros", tone: "gray" };
    case "nido": return { icon: <Skull size={13} />, text: o.label, tone: "pirata" };
    case "senal": return { icon: <Radar size={13} />, text: "Señal", tone: "pirata" };
    default: return { icon: <Sparkles size={13} />, text: o.label, tone: o.side === "neutral" ? "gold" : o.side };
  }
}

const FLEET_NOUN: Record<Side, [string, string]> = {
  propio: ["nave", "naves"], aliado: ["aliada", "aliadas"], pirata: ["pirata", "piratas"], jugador: ["enemiga", "enemigas"], enemigo: ["enemiga", "enemigas"], neutral: ["nave", "naves"],
};
const FLEET_TITLE: Record<Side, string> = {
  propio: "Tus naves en este sistema. Toca para entrar", aliado: "Flota aliada", pirata: "Flota pirata", jugador: "Flota de otro jugador", enemigo: "Flota enemiga", neutral: "Flota neutral",
};

/** Lo que hay en un sistema, en la etiqueta de la región: icono del color de su bando y dos palabras. */
export function SystemBadges({ game, list, onPick }: { game: GameState; list: SystemBadge[]; onPick: (b: SystemBadge) => void }) {
  return (
    <div className="g3-badges">
      {list.map((b) => {
        const at = b.kind === "ataque" ? Math.min(...game.raids.filter((r) => b.refs.some((x) => x.type === "incursion" && x.id === r.id)).map((r) => r.arriveAt)) : Infinity;
        const many = b.refs.length;
        const noun = FLEET_NOUN[b.side][b.ships === 1 ? 0 : 1];
        const [icon, text, title] = b.kind === "escombros" ? [<WreckIcon key="i" size={19} />, "Escombros", "Restos de una batalla que puedes reciclar"]
          : b.kind === "bloqueo" ? [<Ban key="i" size={14} />, "Bloqueo", "Una flota bloquea tu mundo"]
          : b.kind === "ataque" ? [<FleetGlyph key="i" side={b.side} ships={b.ships} />, `${many > 1 ? `${many} ataques` : "Ataque"}${Number.isFinite(at) ? ` en ${soon(at - game.now)}` : ""}`, "Vienen a atacarte"]
          : [<FleetGlyph key="i" side={b.side} ships={b.ships} />, b.ships ? `${num(b.ships)} ${noun}` : noun, FLEET_TITLE[b.side]];
        return <button key={`${b.kind}${b.side}`} className={`sy-pill p-${b.kind === "escombros" ? "gray" : b.side}`} title={title} onClick={() => onPick(b)}>{icon}<span>{text}</span></button>;
      })}
    </div>
  );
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
