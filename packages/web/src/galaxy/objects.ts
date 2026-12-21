/**
 * Lo que vive en el mapa, sistema a sistema: tus flotas atracadas y trabajando,
 * nidos y señales piratas, mundos NPC y sucesos. Puro: sale del motor y respeta
 * lo que tus Sensores e informes te dejan ver (un nido sin descubrir es solo
 * una señal; una incursión sin detectar no aparece).
 *
 * Preparado para el multijugador: cada objeto lleva su bando. Lo de otro
 * jugador (planetas y flotas cuyo dueño no eres tú) sale como «jugador», con
 * su propio color, aunque hoy en la partida para uno no exista.
 */
import {
  DIPLO_STATUS, WORLD_EVENTS, diploStatus, eventReachable, eventShipsKnown, getPlanet, nestSignal, nestVisible, raidIntel, raidTitle, targetCoords, visibleRaids,
  type GameState, type MissionTarget, type Planet, type Raid, type StarSystem,
} from "@nova/engine";
import { debrisLeft } from "../reports-groups";
import { countShips as count, dockedFleet } from "./fleet-view";
import { UNKNOWN_FLEET, UNKNOWN_PIRATES, eventHulls, formation, missionHulls, type ModelId } from "./ships";

export type Side = "propio" | "jugador" | "aliado" | "enemigo" | "pirata" | "neutral";
export type MapObjectKind = "atracada" | "mineria" | "orbita" | "incursion" | "bloqueo" | "batalla" | "escombros" | "nido" | "senal" | "mundo" | "suceso" | "puesto";

export type MapRef =
  | { type: "planeta"; id: string }
  | { type: "mision"; id: number }
  | { type: "incursion"; id: number }
  | { type: "nido"; id: string }
  | { type: "senal"; id: string }
  | { type: "mundo"; id: string }
  | { type: "suceso"; id: number }
  | { type: "bloqueo"; id: number }
  | { type: "escombros"; site: "planeta" | "nido"; id: string }
  /** Un cuerpo del sistema: planeta, luna o asteroide grande (tuyo o libre). */
  | { type: "cuerpo"; galaxy: number; system: number; id: string }
  /** Un cúmulo de asteroides (hueco 0-2). */
  | { type: "cumulo"; galaxy: number; system: number; id: number };

/** Identidad de lo que señala una referencia (para saber qué está elegido). */
export const refKey = (r: MapRef): string =>
  r.type === "escombros" ? `${r.type}:${r.site}:${r.id}` : r.type === "cuerpo" || r.type === "cumulo" ? `${r.type}:${r.galaxy}:${r.system}:${r.id}` : `${r.type}:${r.id}`;

export interface MapObject {
  key: string;
  galaxy: number;
  system: number;
  kind: MapObjectKind;
  side: Side;
  ref: MapRef;
  label: string;
  /** Naves (si se sabe). */
  ships: number;
  /** Dónde está dentro del sistema. */
  spot: Spot;
  /** Naves 3D con las que se dibuja, si tiene. */
  hulls?: ModelId[];
}

/** Un sitio dentro de un sistema: una posición orbital (0: la estrella) y, si se sabe, el cuerpo, el cúmulo o el nido. */
export interface Spot {
  position: number;
  /** Cuerpo: p7, p7l1, a9-2. */
  body?: string;
  /** Hueco de un cúmulo de asteroides. */
  slot?: number;
  nest?: string;
}

/** Más allá de la última órbita (son 15): una señal sin confirmar no dice en qué posición está. */
const FAR = 16;

/** El sitio de un asentamiento tuyo (o de otro jugador). */
export const planetSpot = (p: Planet): Spot => ({ position: p.coords.position, body: p.body });

/** El sitio al que va una misión, dentro de su sistema. */
export function targetSpot(game: GameState, t: MissionTarget): Spot {
  if (t.type === "sistema") return { position: 0 };
  const { position } = targetCoords(game, t);
  if (t.type === "cuerpo") return { position, body: t.body };
  if (t.type === "cumulo") return { position, slot: t.slot };
  if (t.type === "nido") return { position, nest: t.nestId };
  if (t.type === "orbita" || t.type === "incursion") return planetSpot(getPlanet(game, t.planetId));
  return { position };
}

/** Flotas y escombros: en la región van en la etiqueta del sistema, no como iconos sueltos. */
const FLEET_KINDS: ReadonlySet<MapObjectKind> = new Set(["atracada", "mineria", "orbita", "incursion", "bloqueo"]);

/** Lo que se dibuja bajo cada estrella en la vista de la región: tus puestos, nidos, mundos y sucesos. */
export const regionIcons = (objects: MapObject[]): MapObject[] => objects.filter((o) => !FLEET_KINDS.has(o.kind) && o.kind !== "escombros");

/** Un dato de la etiqueta de un sistema: las flotas de un bando o que hay escombros. */
export interface SystemBadge {
  kind: "flota" | "ataque" | "bloqueo" | "escombros";
  side: Side;
  /** Naves (0: no se sabe). */
  ships: number;
  /** Lo que abre al tocarlo. */
  refs: MapRef[];
}

const BADGE_ORDER: SystemBadge["kind"][] = ["ataque", "bloqueo", "flota", "escombros"];

/** Qué flotas (sumadas por bando) y qué escombros hay en cada sistema, con lo urgente primero. */
export function systemBadges(objects: MapObject[]): Map<number, SystemBadge[]> {
  const out = new Map<number, SystemBadge[]>();
  for (const o of objects) {
    // Una patrulla o un convoy también es una flota si es de un bando claro.
    const escort = o.kind === "suceso" && !!o.hulls && o.side !== "neutral";
    if (!FLEET_KINDS.has(o.kind) && o.kind !== "escombros" && !escort) continue;
    const kind = o.kind === "incursion" ? "ataque" : o.kind === "bloqueo" ? "bloqueo" : o.kind === "escombros" ? "escombros" : "flota";
    const list = out.get(o.system) ?? [];
    out.set(o.system, list);
    const same = list.find((b) => b.kind === kind && b.side === o.side);
    if (same) {
      same.ships += o.ships;
      same.refs.push(o.ref);
    } else list.push({ kind, side: o.side, ships: o.ships, refs: [o.ref] });
  }
  for (const list of out.values()) list.sort((a, b) => BADGE_ORDER.indexOf(a.kind) - BADGE_ORDER.indexOf(b.kind));
  return out;
}

/** Quién ataca: pirata, salvo que tus Sensores ya sepan que es una civilización. */
export const raidSide = (r: Raid): Side => (r.worldId && raidIntel(r).source !== undefined ? "enemigo" : "pirata");

/** Las naves de un ataque: con pocos Sensores, unas cualesquiera. */
export const raidHulls = (r: Raid): ModelId[] => {
  const pirate = raidSide(r) === "pirata";
  if ((r.intelLevel ?? 0) < 4) return pirate ? UNKNOWN_PIRATES : UNKNOWN_FLEET;
  return formation(r.ships, pirate ? "pirata" : undefined);
};

/** ¿Es tuyo? (en multijugador, lo de otro jugador es «jugador»). */
export const sideOf = (game: GameState, owner: string | undefined): Side => (!owner || owner === game.player.id ? "propio" : "jugador");

/** Objetos del mapa en esos sistemas. */
export function regionObjects(game: GameState, systems: StarSystem[]): MapObject[] {
  const gal = systems[0]?.galaxy ?? 0;
  const inRegion = new Set(systems.map((s) => s.system));
  const here = (c: { galaxy: number; system: number }) => c.galaxy === gal && inRegion.has(c.system);
  const out: MapObject[] = [];

  for (const p of game.planets) {
    // Solo la flota que puede defender: mineras, cargueros y sondas aparcados no son una flota atracada.
    const n = count(dockedFleet(p).fleet);
    if (n > 0 && here(p.coords)) {
      out.push({ key: `p${p.id}`, galaxy: gal, system: p.coords.system, kind: "atracada", side: sideOf(game, p.owner), ref: { type: "planeta", id: p.id }, label: `Flota atracada en ${p.name}`, ships: n, spot: planetSpot(p), hulls: sideOf(game, p.owner) === "propio" ? formation(dockedFleet(p).fleet) : UNKNOWN_FLEET });
    }
  }
  for (const m of game.missions) {
    if (m.phase !== "orbita") continue;
    let c;
    try {
      c = targetCoords(game, m.target);
    } catch {
      continue;
    }
    if (!here(c)) continue;
    out.push({
      key: `o${m.id}`, galaxy: gal, system: c.system, kind: m.kind === "mineria" ? "mineria" : "orbita", side: sideOf(game, m.owner),
      ref: { type: "mision", id: m.id }, label: m.kind === "mineria" ? "Flota minera trabajando" : "Flota en órbita", ships: count(m.ships), spot: targetSpot(game, m.target), hulls: sideOf(game, m.owner) === "propio" ? missionHulls(m.kind, m.ships) : UNKNOWN_FLEET,
    });
  }
  // Incursiones que tus Sensores ya ven, sobre el sistema que atacan.
  for (const r of visibleRaids(game)) {
    const p = game.planets.find((x) => x.id === r.planetId);
    if (!p || !here(p.coords)) continue;
    out.push({ key: `r${r.id}`, galaxy: gal, system: p.coords.system, kind: "incursion", side: raidSide(r), ref: { type: "incursion", id: r.id }, label: raidTitle(r), ships: (r.intelLevel ?? 0) >= 4 ? count(r.ships) : 0, spot: planetSpot(p), hulls: raidHulls(r) });
  }
  // Bloqueos en marcha: la flota que se quedó en la órbita de tu mundo.
  for (const b of game.blockades ?? []) {
    const p = game.planets.find((x) => x.id === b.planetId);
    if (!p || !here(p.coords)) continue;
    out.push({ key: `b${b.id}`, galaxy: gal, system: p.coords.system, kind: "bloqueo", side: b.nestId ? "pirata" : "enemigo", ref: { type: "bloqueo", id: b.id }, label: `${p.name} bloqueado por ${b.name}`, ships: count(b.ships), spot: planetSpot(p), hulls: formation(b.ships, b.nestId ? "pirata" : undefined) });
  }
  // Tus puestos avanzados: uno por sistema, con la estación.
  const posts = new Set<number>();
  for (const p of game.planets) {
    if (p.kind !== "puesto" || !here(p.coords) || posts.has(p.coords.system) || sideOf(game, p.owner) !== "propio") continue;
    posts.add(p.coords.system);
    out.push({ key: `a${p.id}`, galaxy: gal, system: p.coords.system, kind: "puesto", side: "propio", ref: { type: "cuerpo", galaxy: gal, system: p.coords.system, id: p.body }, label: p.name, ships: 0, spot: planetSpot(p), hulls: ["estacion"] });
  }
  // Escombros de una batalla: en la órbita de un planeta o en un nido que conoces.
  for (const p of game.planets) {
    if (!here(p.coords)) continue;
    const d = debrisLeft(game, { site: "planeta", id: p.id });
    if (d) out.push({ key: `dp${p.id}`, galaxy: gal, system: p.coords.system, kind: "escombros", side: "neutral", ref: { type: "escombros", site: "planeta", id: p.id }, label: `Escombros en la órbita de ${p.name}`, ships: 0, spot: planetSpot(p) });
  }
  for (const n of game.nests) {
    if (n.gone || !here(n.coords)) continue;
    const d = debrisLeft(game, { site: "nido", id: n.id });
    if (d) out.push({ key: `dn${n.id}`, galaxy: gal, system: n.coords.system, kind: "escombros", side: "neutral", ref: { type: "escombros", site: "nido", id: n.id }, label: `Escombros en ${n.name}`, ships: 0, spot: { position: n.coords.position, nest: n.id } });
  }
  for (const n of game.nests) {
    if (n.destroyedAt !== null || n.gone || !here(n.coords)) continue;
    if (nestVisible(game, n)) out.push({ key: `n${n.id}`, galaxy: gal, system: n.coords.system, kind: "nido", side: "pirata", ref: { type: "nido", id: n.id }, label: n.name, ships: count(n.ships), spot: { position: n.coords.position, nest: n.id } });
    else if (nestSignal(game, n)) out.push({ key: `s${n.id}`, galaxy: gal, system: n.coords.system, kind: "senal", side: "pirata", ref: { type: "senal", id: n.id }, label: "Señal pirata sin confirmar", ships: 0, spot: { position: FAR, nest: n.id } });
  }
  const civs = game.world?.diplomacy?.civs ?? [];
  for (const w of game.world?.worlds ?? []) {
    if (!here(w.coords)) continue;
    const civ = civs.find((c) => c.name === w.group);
    const tone = civ ? DIPLO_STATUS[diploStatus(civ)].tone : "info";
    out.push({ key: `w${w.id}`, galaxy: gal, system: w.coords.system, kind: "mundo", side: tone === "good" ? "aliado" : tone === "bad" ? "enemigo" : "neutral", ref: { type: "mundo", id: w.id }, label: w.name, ships: count(w.ships), spot: { position: w.coords.position } });
  }
  for (const e of game.world?.events ?? []) {
    // Un suceso al que ya no llegas a tiempo sale del mapa.
    if (e.done || e.kind === "senales" || !here(e.coords) || !eventReachable(game, e)) continue;
    const side = WORLD_EVENTS[e.kind].side;
    out.push({ key: `e${e.id}`, galaxy: gal, system: e.coords.system, kind: e.sides || e.kind === "guerra_piratas" ? "batalla" : "suceso", side: side === "amiga" ? "aliado" : side === "enemiga" ? "pirata" : "neutral", ref: { type: "suceso", id: e.id }, label: e.title, ships: count(eventShipsKnown(e, game) ?? {}), spot: { position: e.coords.position }, hulls: eventHulls(e.kind, eventShipsKnown(e, game)) });
  }
  return out;
}

/** Sistemas con peligro a la vista: nido, señal, suceso enemigo o una incursión que viene hacia ti. */
export function dangerSystems(objects: MapObject[], raidTargets: Iterable<number>): Map<number, "rojo" | "ambar"> {
  const out = new Map<number, "rojo" | "ambar">();
  for (const s of raidTargets) out.set(s, "rojo");
  for (const o of objects) if (o.kind === "incursion" || o.kind === "bloqueo") out.set(o.system, "rojo");
  for (const o of objects) {
    if (o.kind === "nido" || ((o.kind === "suceso" || o.kind === "batalla") && o.side === "pirata")) out.set(o.system, "rojo");
    else if (o.kind === "senal" && !out.has(o.system)) out.set(o.system, "ambar");
  }
  return out;
}
