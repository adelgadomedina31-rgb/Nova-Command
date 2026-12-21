/**
 * Mundos NPC al empezar la partida: planetas de grupos independientes
 * repartidos alrededor de tu sistema natal. Solo depende de datos y de la
 * semilla (sin lógica de partida), para poder crearlos en `newGame` y en las
 * migraciones.
 */
import { createRng } from "../rng";
import { generateSystem, isNatalHome, nearestNpcSystem, systemRole } from "./universe";
import { NPC_GROUPS, WORLD, type NpcWorld, type NpcWorldKind, type WCoords, type WorldState } from "./world";

const H = 3_600_000;
const KINDS: NpcWorldKind[] = ["minera", "comercial", "agricola", "industrial", "fortaleza"];

/** Guarnición de un mundo NPC según su clase y su nivel (1 a 5). */
export function npcGarrison(kind: NpcWorldKind, level: number): { ships: Record<string, number>; defenses: Record<string, number> } {
  const k = kind === "fortaleza" ? 2.2 : kind === "industrial" ? 1.3 : kind === "agricola" ? 0.6 : 1;
  const n = (x: number) => Math.max(0, Math.round(x * k * level));
  const ships: Record<string, number> = { caza_ligero: n(4), fragata_escolta: n(0.8) };
  if (level >= 3) ships.destructor = n(0.35);
  if (level >= 4) ships.crucero = n(0.2);
  const defenses: Record<string, number> = { centinela: n(2), enjambre: n(1) };
  if (level >= 2) defenses.avispa = n(0.8);
  if (level >= 4) defenses.bastion = n(0.3);
  for (const o of [ships, defenses]) for (const id of Object.keys(o)) if (!o[id]) delete o[id];
  return { ships, defenses };
}

/** Un planeta libre de un sistema para un mundo NPC. En el universo repartido, los sistemas natales son de los jugadores. */
export function npcBody(seed: number, home: WCoords, galaxy: number, system: number, rngNext: number): { position: number; name: string } | null {
  if (isNatalHome(seed, home) && systemRole({ galaxy, system }) === "natal") return null;
  const sys = generateSystem(seed, galaxy, system, home);
  const planets = sys.bodies.filter((b) => b.kind === "planeta");
  if (planets.length === 0) return null;
  const b = planets[Math.floor(rngNext * planets.length) % planets.length]!;
  return { position: b.position, name: b.name };
}

export function makeNpcWorld(
  id: string, name: string, group: string, kind: NpcWorldKind, coords: WCoords, level: number, nowMs: number, speed: number, parentId?: string,
): NpcWorld {
  const g = npcGarrison(kind, level);
  return {
    id, name, group, kind, coords, level, foundedAt: nowMs, ships: g.ships, defenses: g.defenses,
    growAt: nowMs + (WORLD.worldGrowH * H * (0.8 + ((level * 7919) % 40) / 100)) / speed, parentId,
  };
}

/** Mundos NPC iniciales: entre 3 y 70 sistemas del natal, en su galaxia. */
export function createNpcWorlds(seed: number, home: WCoords, nowMs: number, speed: number, taken: readonly number[] = []): NpcWorld[] {
  const rng = createRng(seed ^ 0x40a1d5);
  const out: NpcWorld[] = [];
  const used = new Set<number>([home.system, ...taken]);
  const shared = isNatalHome(seed, home);
  for (let i = 0; i < WORLD.startWorlds * 3 && out.length < WORLD.startWorlds; i++) {
    const d = 3 + rng.int(68);
    const sign = rng.next() < 0.5 ? -1 : 1;
    let system = home.system + sign * d;
    if (system < 1 || system > 499) system = home.system - sign * d;
    system = Math.max(1, Math.min(499, system));
    if (shared) system = nearestNpcSystem(home.galaxy, system, used);
    if (used.has(system)) continue;
    const body = npcBody(seed, home, home.galaxy, system, rng.next());
    if (!body) continue;
    used.add(system);
    const kind = KINDS[out.length % KINDS.length]!;
    const group = NPC_GROUPS[rng.int(NPC_GROUPS.length)]!;
    const level = 1 + rng.int(d > 40 ? 4 : 3);
    out.push(makeNpcWorld(`w${out.length + 1}`, body.name, group, kind, { galaxy: home.galaxy, system, position: body.position }, level, nowMs, speed));
  }
  return out;
}

export function createWorld(seed: number, home: WCoords, nowMs: number, speed: number, taken: readonly number[] = []): WorldState {
  return {
    events: [],
    worlds: createNpcWorlds(seed, home, nowMs, speed, taken),
    captives: [],
    nextSpawnAt: nowMs + (2 * H) / speed,
    spawnSeq: 0,
  };
}
