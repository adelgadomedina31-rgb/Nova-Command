/**
 * Fase 2 · El terreno cuenta en todas las batallas.
 *
 * - Asedio a un planeta: el terreno natural sale del sistema y del cuerpo
 *   (determinista con la semilla), y la postura orbital de la defensa lo cambia.
 * - Intercepciones, emboscadas a convoyes y batallas de sucesos en el espacio:
 *   el terreno depende de la seguridad de la región (ver INTERCEPT_TERRAIN).
 *
 * Las reglas son para "un atacante y un defensor": valen igual cuando el
 * atacante sea otro jugador (multijugador).
 */
import { createRng } from "../rng";
import { findBody, moonSize, region, regionOf, type Security } from "../data/universe";
import { POSTURES, interceptTerrain, type OrbitalPosture } from "../data/terrain";
import { garrisonOfficer } from "./army";
import { systemAt } from "./colonies";
import { homePlanet, type Coords, type GameState, type Planet, type Raid } from "./state";

const mix = (...xs: number[]) => {
  let h = 0x811c9dc5;
  for (const x of xs) {
    h ^= x >>> 0;
    h = Math.imul(h, 0x01000193) >>> 0;
    h ^= h >>> 13;
  }
  return h >>> 0;
};

/** Seguridad de la región de unas coordenadas. */
export function regionSecurityAt(state: GameState, c: { galaxy: number; system: number }): Security {
  return region(state.seed, c.galaxy, regionOf(c.system), homePlanet(state).coords).security;
}

/** ¿Hay un cinturón con asteroides grandes en el sistema? */
function hasBelt(state: GameState, c: { galaxy: number; system: number }): boolean {
  return systemAt(state, c).bodies.some((b) => b.kind === "asteroide");
}

/**
 * Terreno natural del asedio a un cuerpo: estrella azul o blanca → estrella;
 * cinturón en el sistema o luna grande junto al cuerpo → asteroides; gigante
 * gaseoso o seguridad baja / sin ley → nebulosa; el resto → abierto.
 */
export function siegeTerrainAt(state: GameState, c: { galaxy: number; system: number }, bodyId: string): string {
  const sys = systemAt(state, c);
  if (sys.star.id === "azul" || sys.star.id === "blanca") return "estrella";
  const body = findBody(sys, bodyId);
  // El planeta del cuerpo (si es una luna, su planeta) y sus lunas.
  const planetId = body?.parent ?? bodyId;
  const largeMoon = sys.bodies.some((b) => b.kind === "luna" && b.parent === planetId && moonSize(state.seed, c.galaxy, c.system, b.id) === "grande");
  if (hasBelt(state, c) || largeMoon) return "asteroides";
  const planetType = findBody(sys, planetId)?.type;
  if (planetType === "gaseoso" || regionSecurityAt(state, c) !== "alta") return "nebulosa";
  return "abierto";
}

export function siegeTerrain(state: GameState, p: Planet): string {
  return siegeTerrainAt(state, p.coords, p.body);
}

/** La postura orbital se puede elegir con Sensores 1 o con un oficial en el planeta. */
export function postureAvailable(state: GameState, p: Planet): boolean {
  return (state.research.sensores ?? 0) >= 1 || !!garrisonOfficer(state, p.id);
}

/** Postura que manda de verdad (sin Sensores ni oficial, media). */
export function effectivePosture(state: GameState, p: Planet): OrbitalPosture {
  const want = p.guard?.orbitalPosture ?? "media";
  return postureAvailable(state, p) ? want : "media";
}

/**
 * Terreno del asedio con la postura: alta fuerza espacio abierto; media deja
 * el natural; baja busca cobertura (asteroides si hay cinturón o ya los había,
 * si no nebulosa).
 */
export function siegeTerrainFor(state: GameState, p: Planet): { terrainId: string; natural: string; posture: OrbitalPosture } {
  const natural = siegeTerrain(state, p);
  const posture = effectivePosture(state, p);
  let terrainId = natural;
  if (posture === "alta") terrainId = "abierto";
  else if (posture === "baja" && natural !== "asteroides" && natural !== "nebulosa") terrainId = hasBelt(state, p.coords) ? "asteroides" : "nebulosa";
  return { terrainId, natural, posture };
}

export const postureEffects = (posture: OrbitalPosture) => POSTURES[posture];

/** Terreno de un combate en el espacio (intercepción, emboscada, suceso), determinista con la semilla. */
export function spaceTerrain(state: GameState, c: Coords | { galaxy: number; system: number }, salt: number): string {
  const roll = createRng(mix(state.seed, 0x7e44a1, salt)).next();
  return interceptTerrain(regionSecurityAt(state, c), roll);
}

/** Terreno en el que te encontrará una incursión (con Sensores 4+ lo sabes de antemano; si no, null). */
export function raidTerrain(state: GameState, raid: Raid): { terrainId: string; natural: string; posture: OrbitalPosture } | null {
  if ((raid.intelLevel ?? 0) < 4) return null;
  const p = state.planets.find((x) => x.id === raid.planetId);
  return p ? siegeTerrainFor(state, p) : null;
}
