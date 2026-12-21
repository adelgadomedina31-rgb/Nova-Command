/** Un cuerpo del sistema (planeta, luna o asteroide) contado para la interfaz: su nombre de tipo, sus bonos y qué puedes hacer con él. */
import {
  MOON_TYPES, PLANET_TYPES, colonyCheck, outpostCheck, ownerOf, terraformCheck,
  type Body, type GameState, type MissionKind, type MoonType, type PlanetType, type StarSystem,
} from "@nova/engine";

const RES_SHORT = { ferrita: "Fe", silicio: "Si", helio3: "He3" } as const;

export function bodyTypeName(type: string): string {
  if (type === "asteroide") return "Asteroide grande";
  if (type in PLANET_TYPES) return PLANET_TYPES[type as PlanetType].name;
  if (type in MOON_TYPES) return MOON_TYPES[type as MoonType].name;
  return type;
}

export function bonusParts(bonus: Partial<Record<keyof typeof RES_SHORT, number>>): [keyof typeof RES_SHORT, number][] {
  return (Object.keys(RES_SHORT) as (keyof typeof RES_SHORT)[])
    .filter((r) => (bonus[r] ?? 0) > 0)
    .map((r) => [r, Math.round((bonus[r] ?? 0) * 100)]);
}

export interface BodyOptions {
  actions: { kind: MissionKind; label: string; pri?: boolean }[];
  /** Por qué no se puede colonizar (si no se puede). */
  why: string;
  mining: boolean;
  terraforming: boolean;
  /** Una nave de asentamiento va de camino. */
  enRoute: boolean;
}

/** Lo que puedes hacer con un cuerpo y lo que ya está pasando en él. */
export function bodyOptions(game: GameState, sys: StarSystem, body: Body): BodyOptions {
  const coords = { galaxy: sys.galaxy, system: sys.system, position: body.position };
  const actions: BodyOptions["actions"] = [];
  let why = "";
  const free = !ownerOf(game, coords, body.id);
  if (free && body.kind === "planeta") {
    const col = colonyCheck(game, coords, body.id);
    if (col.ok) actions.push({ kind: "colonizacion", label: "Colonizar", pri: true });
    else why = col.reason;
    if (outpostCheck(game, coords, body.id).ok) actions.push({ kind: "puesto", label: "Puesto avanzado" });
    if (terraformCheck(game, coords, body.id).ok) actions.push({ kind: "terraformacion", label: "Terraformar" });
    // De un planeta solo se recoge el helio-3 de un gigante gaseoso; la mena, de los cúmulos.
    if (body.type === "gaseoso") actions.push({ kind: "mineria", label: "Recoger helio-3" });
  } else if (free) {
    const o = outpostCheck(game, coords, body.id);
    if (o.ok) actions.push({ kind: "puesto", label: o.kind === "luna" ? "Ocupar la luna" : "Puesto avanzado", pri: o.kind === "luna" });
  }
  const doing = (...kinds: MissionKind[]) =>
    game.missions.some((m) => kinds.includes(m.kind) && m.target.type === "cuerpo" && m.target.body === body.id && m.target.coords.system === sys.system && m.target.coords.galaxy === sys.galaxy);
  return { actions, why, mining: doing("mineria"), terraforming: doing("terraformacion"), enRoute: doing("colonizacion", "puesto") };
}
