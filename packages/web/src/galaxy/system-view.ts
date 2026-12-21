/**
 * El interior de un sistema, listo para dibujar: la estrella en el centro, cada
 * órbita con sus planetas, lunas, asteroides y cúmulos, y junto a cada uno lo
 * que tiene (flotas atracadas, incursiones, escombros…). Puro: sale del motor
 * y enseña solo lo que sabes (sin explorar, solo lo tuyo y lo que ya conoces).
 * Se prueba en test/vista-sistema.test.ts.
 */
import {
  NPC_WORLD_KINDS, SETTLEMENT_NAMES, WORLD_EVENTS, eventReachable, isExplored, liveClusterAt, natalReserved, ownerOf, raidIntel, systemClusters, targetCoords, visibleRaids, worldById,
  type Body, type ClusterView, type GameState, type NpcWorld, type Planet, type StarSystem,
} from "@nova/engine";
import { entryAngle, eventLook, missionLook, raidLook, type Flight, type Vec3 } from "./model";
import { planetSpot, regionObjects, targetSpot, type MapObject, type MapRef, type Side, type Spot } from "./objects";
import type { ModelId } from "./ships";

export type NodeTone = "natal" | "colonia" | "puesto" | "luna" | "jugador" | "mundo" | "pirata" | "libre";

export interface SysNode {
  key: string;
  kind: "cuerpo" | "cumulo" | "punto";
  pos: Vec3;
  /** Radio con el que se dibuja. */
  r: number;
  /** Tipo de planeta, de luna, «asteroide», «cumulo», «nido» o «suceso». */
  look: string;
  name: string;
  /** Qué es, si es de alguien: Capital, Colonia, Puesto avanzado… */
  chip: string | null;
  tone: NodeTone;
  position: number;
  /** Planeta al que orbita (lunas). */
  parent?: string;
  /** Qué ficha abre. */
  ref: MapRef;
  /** Naves 3D de un punto suelto (un convoy, una banda…), si tiene. */
  hulls?: ModelId[];
  /** De quién es ese punto. */
  side?: Side;
  /** Lo que hay junto a él: cada cosa con su propia ficha. */
  objects: MapObject[];
}

export interface SysOrbit { position: number; r: number; belt: boolean }

/** Un vuelo que entra, sale o cruza el sistema, con sus dos extremos ya colocados. */
export interface SysFlight extends Flight { a: Vec3; b: Vec3 }

export interface SystemView {
  explored: boolean;
  nodes: SysNode[];
  orbits: SysOrbit[];
  flights: SysFlight[];
  /** Radio de la última órbita. */
  extent: number;
}

const FIRST = 13;
const GAP = 9;
/** Ángulo áureo: dos órbitas seguidas nunca caen del mismo lado. */
const TURN = 2.399963;
const round = (x: number) => Math.round(x * 100) / 100;
const polar = (r: number, a: number): Vec3 => [round(Math.cos(a) * r), 0, round(Math.sin(a) * r)];

const bodyRadius = (b: Body) => (b.kind === "luna" ? 0.8 : b.kind === "asteroide" ? 0.85 : b.type === "gaseoso" ? 3.3 : Math.min(2.7, 1.6 + b.fields / 180));

function settlement(game: GameState, p: Planet): { chip: string; tone: NodeTone } {
  if (p.owner && p.owner !== game.player.id) return { chip: "Otro jugador", tone: "jugador" };
  if (p.id === game.homeId) return { chip: "Capital", tone: "natal" };
  return { chip: SETTLEMENT_NAMES[p.kind], tone: p.kind === "luna" ? "luna" : p.kind === "puesto" ? "puesto" : "colonia" };
}

/** Radio y ángulo de cada posición orbital. Las que tienen algo fijo van en fila; una vacía queda entre sus vecinas. */
function orbitMap(fixed: number[]): (position: number) => { r: number; a: number } {
  return (position) => {
    const i = fixed.indexOf(position);
    const rank = i >= 0 ? i : fixed.filter((p) => p < position).length - 0.5;
    return { r: FIRST + rank * GAP, a: 0.7 + rank * TURN };
  };
}

export function systemView(game: GameState, sys: StarSystem): SystemView {
  const explored = isExplored(game, sys);
  const c = (position: number) => ({ galaxy: sys.galaxy, system: sys.system, position });
  const worlds = (game.world?.worlds ?? []).filter((w) => w.coords.galaxy === sys.galaxy && w.coords.system === sys.system);
  const clusters: ClusterView[] = systemClusters(game, sys).map((k) => liveClusterAt(game, sys, k.slot));
  // Sin explorar solo se ve lo tuyo, los mundos con dueño conocido y los cúmulos (se ven desde lejos).
  const mine = new Set(game.planets.filter((p) => p.coords.galaxy === sys.galaxy && p.coords.system === sys.system).map((p) => p.body));
  const bodies = sys.bodies.filter((b) => explored || mine.has(b.id) || sys.bodies.some((m) => m.parent === b.id && mine.has(m.id)) || (b.kind === "planeta" && worlds.some((w) => w.coords.position === b.position)));

  const fixed = [...new Set([...bodies.map((b) => b.position), ...clusters.map((k) => k.position), ...worlds.map((w) => w.coords.position)])].sort((x, y) => x - y);
  const at = orbitMap(fixed);
  const nodes = new Map<string, SysNode>();
  const add = (n: SysNode) => nodes.set(n.key, n);

  for (const position of fixed) {
    const { r, a } = at(position);
    const planet = bodies.find((b) => b.kind === "planeta" && b.position === position);
    const world = worlds.find((w) => w.coords.position === position);
    // En la misma órbita: el planeta (o el mundo), los asteroides grandes y los cúmulos, repartidos en círculo.
    const ring: ((pos: Vec3) => void)[] = [];
    if (planet) ring.push((pos) => add(bodyNode(planet, pos, world)));
    else if (world) ring.push((pos) => add(worldNode(world, pos)));
    for (const b of bodies.filter((x) => x.kind === "asteroide" && x.position === position)) ring.push((pos) => add(bodyNode(b, pos)));
    for (const k of clusters.filter((x) => x.position === position)) {
      ring.push((pos) => add({
        key: `c${k.slot}`, kind: "cumulo", pos, r: 1.6, look: "cumulo", name: k.name, chip: k.empty ? "Vacío" : null, tone: "libre", position,
        ref: { type: "cumulo", galaxy: sys.galaxy, system: sys.system, id: k.slot }, objects: [],
      }));
    }
    ring.forEach((put, i) => put(polar(r, a + (i * Math.PI * 2) / ring.length)));
    // Lunas: en abanico hacia fuera de la estrella, para no taparse con el planeta ni con sus vecinas.
    if (planet) {
      const p = nodes.get(planet.id)!;
      bodies.filter((b) => b.parent === planet.id).forEach((m, i, all) => {
        const d = p.r + 3 + (i % 2) * 1.4;
        const dir = a + (i - (all.length - 1) / 2) * 1.1;
        add({ ...bodyNode(m, [round(p.pos[0] + Math.cos(dir) * d), 0, round(p.pos[2] + Math.sin(dir) * d)]), parent: planet.id });
      });
    }
  }

  function bodyNode(b: Body, pos: Vec3, world?: NpcWorld): SysNode {
    const owner = ownerOf(game, c(b.position), b.id);
    const base = { key: b.id, kind: "cuerpo" as const, pos, r: bodyRadius(b), look: b.type, position: b.position, objects: [] };
    if (world) return { ...base, ...worldFace(world) };
    const own = owner ? settlement(game, owner) : null;
    const reserved = !owner && b.kind === "planeta" && natalReserved(game, sys, b.position);
    return {
      ...base, name: owner?.name ?? b.name, chip: own?.chip ?? (reserved ? "Natal reservado" : null), tone: own?.tone ?? (reserved ? "jugador" : "libre"),
      ref: { type: "cuerpo", galaxy: sys.galaxy, system: sys.system, id: b.id },
    };
  }
  function worldFace(w: NpcWorld) {
    return { name: w.name, chip: NPC_WORLD_KINDS[w.kind].name, tone: "mundo" as const, ref: { type: "mundo", id: w.id } as MapRef };
  }
  function worldNode(w: NpcWorld, pos: Vec3): SysNode {
    return { key: `p${w.coords.position}`, kind: "cuerpo", pos, r: 2.2, look: "arido", position: w.coords.position, objects: [], ...worldFace(w) };
  }

  /** El nodo de un sitio, si ya existe. */
  const nodeOf = (s: Spot): SysNode | undefined => {
    if (s.nest !== undefined) return nodes.get(`n${s.nest}`);
    if (s.slot !== undefined) return nodes.get(`c${s.slot}`);
    return (s.body !== undefined ? nodes.get(s.body) : undefined) ?? nodes.get(`p${s.position}`) ?? nodes.get(`o${s.position}`);
  };

  // Los nidos primero: sus escombros y las flotas que van a él cuelgan de su nodo.
  const objects = regionObjects(game, [sys]);
  const first = (o: MapObject) => (o.kind === "nido" || o.kind === "senal" ? 0 : 1);
  const still = [...nodes.values()].map((n) => n.pos);
  /** El lado más despejado de una órbita (entre lo que no se mueve de sitio, para que no salte de un lado a otro). */
  const clearSide = (r: number, skip: number): Vec3 => {
    const dist = (p: Vec3) => Math.min(...still.map((q) => Math.hypot(p[0] - q[0], p[2] - q[2])));
    const sides = Array.from({ length: 16 }, (_, i) => polar(r, (i * Math.PI) / 8)).sort((x, y) => dist(y) - dist(x));
    return sides[skip % sides.length]!;
  };
  let extra = 0;
  for (const o of [...objects].sort((x, y) => first(x) - first(y))) {
    if (o.kind === "mundo" || o.kind === "puesto") continue; // ya están: son un planeta o un asteroide
    const node = nodeOf(o.spot);
    if (node) {
      node.objects.push(o);
      continue;
    }
    // Un sitio propio en su órbita: un nido, o un suceso en mitad del espacio.
    const { r } = at(o.spot.position);
    const nest = o.spot.nest !== undefined;
    const taken = fixed.includes(o.spot.position);
    add({
      key: nest ? `n${o.spot.nest}` : `o${o.spot.position}`, kind: "punto", pos: clearSide(r + (taken ? GAP / 2 : 0), extra * 3), r: 1.3,
      look: o.kind === "nido" || o.kind === "senal" ? "nido" : "suceso", name: o.label, chip: o.kind === "nido" ? "Nido pirata" : null, tone: o.side === "pirata" || o.side === "enemigo" ? "pirata" : "libre",
      position: o.spot.position, ref: o.ref, hulls: o.hulls, side: o.side, objects: [],
    });
    extra++;
  }

  const orbits = fixed.map((position) => ({ position, r: at(position).r, belt: bodies.some((b) => b.kind === "asteroide" && b.position === position) }));
  const extent = Math.max(FIRST + GAP, ...orbits.map((o) => o.r));
  const place = (s: Spot): Vec3 => {
    if (s.position <= 0) return [0, 0, 0];
    const n = nodeOf(s);
    if (n) return n.pos;
    const { r, a } = at(s.position);
    return polar(r, a);
  };
  return { explored, nodes: [...nodes.values()], orbits, flights: systemFlights(game, sys, place, extent), extent };
}

/**
 * Vuelos que tocan el sistema: los que van de un planeta a otro y los que
 * entran o salen por el borde. Una incursión de origen desconocido entra por un
 * lado cualquiera, sin delatar de dónde viene (igual que en la región).
 */
function systemFlights(game: GameState, sys: StarSystem, place: (s: Spot) => Vec3, extent: number): SysFlight[] {
  const out: SysFlight[] = [];
  const here = (x: { galaxy: number; system: number } | undefined) => !!x && x.galaxy === sys.galaxy && x.system === sys.system;
  const push = (f: Omit<Flight, "from" | "to">, id: number, from: Spot | null, to: Spot | null) => {
    if (!from && !to) return;
    const edge = polar(extent * 1.45, entryAngle(id));
    out.push({ ...f, from: from ? sys.system : -1, to: to ? sys.system : -1, a: from ? place(from) : edge, b: to ? place(to) : edge });
  };
  const part = (start: number, end: number) => Math.max(0, Math.min(1, (game.now - start) / Math.max(1, end - start)));

  for (const m of game.missions) {
    if (m.phase === "orbita") continue;
    const p = game.planets.find((x) => x.id === m.planetId);
    if (!p) continue;
    let dest: Spot | null;
    try {
      dest = here(targetCoords(game, m.target)) ? targetSpot(game, m.target) : null;
    } catch {
      continue;
    }
    const base = here(p.coords) ? planetSpot(p) : null;
    const leg = Math.max(1, m.arriveAt - m.departAt);
    const kind = !m.owner || m.owner === game.player.id ? "propia" : "jugador";
    const ref: MapRef = { type: "mision", id: m.id };
    const look = missionLook(game, m);
    if (m.phase === "ida") push({ key: `m${m.id}`, progress: part(m.departAt, m.arriveAt), kind, ref, ...look }, m.id, base, dest);
    else push({ key: `m${m.id}`, progress: part(m.returnAt - leg, m.returnAt), kind, ref, ...look }, m.id, dest, base);
  }
  for (const r of visibleRaids(game)) {
    const p = game.planets.find((x) => x.id === r.planetId);
    if (!p) continue;
    const nest = game.nests.find((n) => n.id === r.nestId);
    const src = raidIntel(r).source !== undefined ? (r.worldId ? worldById(game, r.worldId)?.coords : nest?.coords) : undefined;
    const from: Spot | null = src && here(src) ? { position: src.position, ...(r.worldId ? {} : { nest: r.nestId }) } : null;
    push({ key: `r${r.id}`, progress: part(r.launchAt, r.arriveAt), kind: "incursion", ref: { type: "incursion", id: r.id }, ...raidLook(r) }, r.id, from, here(p.coords) ? planetSpot(p) : null);
  }
  for (const e of game.world?.events ?? []) {
    if (e.done || !e.from || e.departAt == null || e.arriveAt == null || e.departAt > game.now || !eventReachable(game, e)) continue;
    const side = WORLD_EVENTS[e.kind].side;
    push(
      { key: `e${e.id}`, progress: part(e.departAt, e.arriveAt), kind: side === "enemiga" ? "enemiga" : side === "amiga" ? "aliada" : "neutral", ref: { type: "suceso", id: e.id }, ...eventLook(game, e) },
      e.id, here(e.from) ? { position: e.from.position } : null, here(e.coords) ? { position: e.coords.position } : null,
    );
  }
  return out;
}
