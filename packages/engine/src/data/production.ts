/**
 * Qué se puede fabricar en cada instalación de la fase 2, con sus requisitos
 * (documento: "Requisitos de las naves de combate", "Naves civiles" y
 * "Defensa planetaria y lunas"). Las naves mayores llegan en la fase 4.
 */
import type { BuildingId, Resources } from "./buildings";
import type { TechId } from "./research";
import { AMMO_RECIPES } from "./ammo";
import { SHIP_CLASSES, VARIANTS } from "./ships";

export type FacilityId = "hangar" | "astillero_pequeno" | "astillero_mediano" | "astillero_orbital" | "centro_defensa" | "fabrica_municion" | "dique_lunar" | "dique_reparacion";
export const FACILITIES: FacilityId[] = ["hangar", "astillero_pequeno", "astillero_mediano", "astillero_orbital", "centro_defensa", "fabrica_municion", "dique_lunar", "dique_reparacion"];

export const FACILITY_NAMES: Record<FacilityId, string> = {
  hangar: "Hangar de cazas",
  astillero_pequeno: "Astillero pequeño",
  astillero_mediano: "Astillero mediano",
  astillero_orbital: "Astillero orbital",
  centro_defensa: "Centro de defensa",
  fabrica_municion: "Arsenal",
  dique_lunar: "Dique lunar",
  dique_reparacion: "Dique de reparaciones",
};

export interface ProductionDef {
  /** Id de la clase en SHIP_CLASSES. */
  id: string;
  facility: FacilityId;
  /** Nivel mínimo de la instalación. */
  level: number;
  tech: Partial<Record<TechId, number>>;
  /** Papel en una frase, para la interfaz. */
  role: string;
  /** Como mucho estas unidades por planeta (escudos planetarios, Supernova). */
  maxPerPlanet?: number;
}

export const PRODUCTION: ProductionDef[] = [
  { id: "caza_ligero", facility: "hangar", level: 1, tech: { ingenieria_estructural: 1, balistica: 1, propulsion_combustion: 1 }, role: "Barato y rápido; enjambre contra cazas y naves de apoyo." },
  { id: "interceptor", facility: "hangar", level: 3, tech: { ingenieria_estructural: 2, balistica: 2, propulsion_combustion: 4, electronica: 2 }, role: "Caza veloz con disparo encadenado contra cazas y cargueros." },
  { id: "caza_bombardero", facility: "hangar", level: 5, tech: { ingenieria_estructural: 3, coheteria: 3, quimica_municion: 2, escudos: 1, propulsion_combustion: 3 }, role: "Torpedos ligeros contra defensas y fragatas." },
  { id: "fragata_escolta", facility: "astillero_pequeno", level: 1, tech: { ingenieria_estructural: 2, balistica: 2, escudos: 1, propulsion_combustion: 3 }, role: "La fragata de combate: caza cazas y bombarderos y protege a la flota de ellos." },
  { id: "satelite_solar", facility: "astillero_pequeno", level: 1, tech: {}, role: "Energía sin límite: cada uno da 30. Se queda en órbita baja: cae una parte si se pelea en órbita baja o si el enemigo vence a tu flota y llega a la órbita." },
  { id: "sonda", facility: "astillero_pequeno", level: 1, tech: { sensores: 1 }, role: "Espía nidos piratas y planetas." },
  { id: "sonda_minera", facility: "astillero_pequeno", level: 1, tech: { sensores: 1, mineria_espacial: 1 }, role: "Prospecta un cúmulo de asteroides: vuelve con qué mena lleva cada asteroide y cuánta, para elegir el orden de minado antes de mandar la flota." },
  { id: "carguero_ligero", facility: "astillero_pequeno", level: 1, tech: { propulsion_combustion: 2 }, role: "Lleva 5.000 de carga: botín y transporte." },
  { id: "reciclador", facility: "astillero_pequeno", level: 4, tech: { escudos: 2 }, role: "Recoge escombros después de una batalla." },
  { id: "colonizadora", facility: "astillero_pequeno", level: 4, tech: { ingenieria_estructural: 2, terraformacion: 1 }, role: "Funda una colonia (habitabilidad 60 o más) u ocupa una luna (base lunar). Se queda allí." },
  { id: "nave_avanzada", facility: "astillero_pequeno", level: 2, tech: { ingenieria_estructural: 1 }, role: "Monta un puesto avanzado (asteroide, luna ajena o planeta no habitable). Se queda allí." },
  { id: "nave_minera", facility: "astillero_pequeno", level: 2, tech: { mineria_espacial: 1, propulsion_combustion: 2 }, role: "Extrae mena de los cúmulos de asteroides (y helio-3 de los gigantes gaseosos) y vuelve con la bodega llena. Torretas solo contra cazas." },
  { id: "barcaza_minera", facility: "astillero_mediano", level: 1, tech: { mineria_espacial: 4, laseres_extraccion: 2, motor_fusion: 2 }, role: "Minera pesada: cinco veces la bodega de una nave minera. Lenta y muy valiosa: llévala con escolta." },
  { id: "terraformadora", facility: "astillero_mediano", level: 2, tech: { terraformacion: 1, quimica: 3 }, role: "Se queda en órbita de un planeta hostil y sube su habitabilidad poco a poco. Gasta recursos cada hora." },
  // ── Fase 5: naves civiles completas ──
  { id: "carguero_pesado", facility: "astillero_pequeno", level: 6, tech: { motor_fusion: 1, ingenieria_estructural: 3 }, role: "El caballo de batalla del comercio: 25.000 de carga." },
  { id: "transporte_rapido", facility: "astillero_mediano", level: 2, tech: { impulso_plasma: 1 }, role: "Muy veloz y poca bodega: para mercancía cara (raros y refinados)." },
  { id: "transporte_blindado", facility: "astillero_mediano", level: 3, tech: { materiales_compuestos: 3, escudos: 3 }, role: "Escudo y blindaje para rutas peligrosas: aguanta una emboscada mientras la escolta pelea." },
  { id: "granelero", facility: "astillero_orbital", level: 1, tech: { aleaciones_avanzadas: 2 }, role: "Enorme y lento: 80.000 de carga para mover minerales a granel." },
  { id: "dron_minero", facility: "astillero_pequeno", level: 1, tech: { electronica: 1, mineria_espacial: 1 }, role: "Minero barato y pequeño, sin armas: para cuerpos cercanos y seguros." },
  { id: "minero_profundidad", facility: "astillero_mediano", level: 4, tech: { mineria_profunda: 3, materiales_compuestos: 3, mineria_espacial: 2 }, role: "Perfora la mena dura (titanita, neodimio) al mismo ritmo que la blanda; en un gigante gaseoso saca además raros." },
  { id: "nave_suministro", facility: "astillero_pequeno", level: 4, tech: { propulsion_combustion: 4, quimica_municion: 1 }, role: "Logística S de munición: 3.000 cargas de proyectiles, 300 misiles y 1.200 celdas de reserva para la flota." },
  { id: "cisterna_ligera", facility: "astillero_pequeno", level: 4, tech: { propulsion_combustion: 4, quimica: 2 }, role: "Logística S de hélix: 8.000 de hélix en sus tanques para que una flota pequeña llegue más lejos y vuelva." },
  { id: "carguero_mediano", facility: "astillero_pequeno", level: 3, tech: { propulsion_combustion: 4, ingenieria_estructural: 2 }, role: "Carguero M: 12.000 de carga, el paso entre el ligero y el pesado." },
  { id: "cisterna", facility: "astillero_mediano", level: 1, tech: { motor_fusion: 2 }, role: "Logística M de hélix: 30.000 de hélix en sus tanques para que la flota llegue más lejos y vuelva." },
  { id: "draga_gas", facility: "astillero_mediano", level: 2, tech: { mineria_espacial: 3, motor_fusion: 2, quimica: 3 }, role: "Minera M especializada: el 70 % de lo que extrae es helio-3, saque lo que saque el cuerpo." },
  { id: "nave_suministro_media", facility: "astillero_mediano", level: 2, tech: { motor_fusion: 3, quimica_municion: 2 }, role: "Logística M de munición: 10.000 cargas de proyectiles, 1.200 misiles y 4.000 celdas para una flota mediana." },
  { id: "mercante_armado", facility: "astillero_mediano", level: 4, tech: { materiales_compuestos: 4, escudos: 4, balistica: 4, motor_fusion: 3 }, role: "Carguero L armado: 35.000 de carga, blindaje y armas S propias contra cazas. Cuenta como nave de apoyo." },
  { id: "minero_pesado", facility: "astillero_orbital", level: 1, tech: { mineria_espacial: 6, laseres_extraccion: 4, aleaciones_avanzadas: 2 }, role: "Minera L: extrae como tres barcazas, con cañones rotativos y cañones M para defenderse sola de piratas pequeños." },
  { id: "nodriza_logistica", facility: "astillero_orbital", level: 3, tech: { aleaciones_avanzadas: 3, quimica_municion: 3, motor_fusion: 5 }, role: "Logística L mixta: munición (30.000 proyectiles, 3.500 misiles, 10.000 celdas) y 60.000 de hélix en una sola nave." },
  { id: "nave_arsenal", facility: "astillero_orbital", level: 2, tech: { aleaciones_avanzadas: 2, quimica_municion: 3, motor_fusion: 4 }, role: "Logística L de munición: 45.000 cargas de proyectiles, 5.500 misiles y 16.000 celdas para una gran flota." },
  { id: "cisterna_pesada", facility: "astillero_orbital", level: 2, tech: { aleaciones_avanzadas: 2, motor_fusion: 4 }, role: "Logística L de hélix: 130.000 de hélix, el combustible de toda una flota de línea en campaña." },
  { id: "carguero_colosal", facility: "astillero_orbital", level: 5, tech: { aleaciones_avanzadas: 4, impulso_plasma: 3 }, role: "Carguero XL: 250.000 de carga. Lentísimo: un blanco gordo que pide escolta." },
  { id: "nodriza_minera", facility: "astillero_orbital", level: 6, tech: { mineria_espacial: 8, laseres_extraccion: 6, bodegas_mineras: 5, mineria_profunda: 5, impulso_plasma: 4 }, role: "Minera XL: una refinería volante que extrae a escala industrial y saca algo de raros. Armada, pero no es de combate." },
  { id: "nodriza_flota", facility: "astillero_orbital", level: 7, tech: { aleaciones_avanzadas: 5, quimica_municion: 4, impulso_plasma: 5, logistica_flota: 3 }, role: "Logística XL mixta: 120.000 proyectiles, 15.000 misiles, 45.000 celdas y 220.000 de hélix. La base volante de una flota de capitales." },
  { id: "centinela", facility: "centro_defensa", level: 1, tech: { balistica: 1 }, role: "Cañón barato; absorbe disparos." },
  { id: "enjambre", facility: "centro_defensa", level: 2, tech: { balistica: 3 }, role: "Cañones rotativos S con disparo encadenado contra cazas." },
  { id: "avispa", facility: "centro_defensa", level: 3, tech: { coheteria: 2 }, role: "Salvas de misiles contra fragatas." },

  // ── Fase 4: naves de línea (documento: "Requisitos de las naves de combate") ──
  { id: "destructor", facility: "astillero_pequeno", level: 5, tech: { ingenieria_estructural: 4, materiales_compuestos: 1, laseres: 2, escudos: 3, motor_fusion: 1 }, role: "El destructor de combate: caza fragatas y otros destructores, y su torpedo daña cruceros. Contra cazas, mejor fragatas de escolta." },
  { id: "crucero", facility: "astillero_mediano", level: 1, tech: { ingenieria_estructural: 5, materiales_compuestos: 3, laseres: 4, escudos: 4, motor_fusion: 3 }, role: "Centurión: equilibrado, el más barato de su clase. Láser pesado y misiles." },
  { id: "crucero_pesado", facility: "astillero_mediano", level: 4, tech: { materiales_compuestos: 5, canones_riel: 3, escudos: 5, motor_fusion: 4 }, role: "Cañones de riel de largo alcance contra cruceros y naves grandes." },
  { id: "crucero_batalla", facility: "astillero_orbital", level: 1, tech: { aleaciones_avanzadas: 3, materiales_compuestos: 6, canones_riel: 5, escudos: 7, impulso_plasma: 2 }, role: "Gladiador: riel pesado con disparo encadenado contra naves medianas. El más fiable." },
  { id: "bombardero_linea", facility: "astillero_orbital", level: 2, tech: { bombardeo_orbital: 3, aleaciones_avanzadas: 2, escudos: 6 }, role: "Bombas orbitales: destroza defensas, apenas daña naves. Necesita escolta." },
  { id: "acorazado", facility: "astillero_orbital", level: 4, tech: { aleaciones_avanzadas: 5, materiales_compuestos: 8, plasma: 4, coheteria: 6, escudos: 8, impulso_plasma: 4, energia_fusion: 6 }, role: "Plasma pesado y antiaérea. La columna de una flota." },
  { id: "dreadnought", facility: "astillero_orbital", level: 6, tech: { aleaciones_avanzadas: 6, materiales_compuestos: 9, canones_riel: 7, torpedos: 4, escudos: 9, impulso_plasma: 5 }, role: "Capital XL: riel pesado y torpedos contra naves grandes y capitales, y una muralla de antiaéreas. Lento y carísimo." },
  { id: "portanaves", facility: "astillero_orbital", level: 7, tech: { aleaciones_avanzadas: 5, electronica: 6, coheteria: 6, escudos: 8, impulso_plasma: 5 }, role: "Capital XL: lanza alas de drones y bombarderos. Muchísimos disparos contra cazas y naves ligeras; los bombarderos castigan a las medianas." },
  { id: "titan", facility: "astillero_orbital", level: 10, tech: { aleaciones_avanzadas: 8, materiales_compuestos: 10, plasma: 8, energia_fusion: 9, escudos: 10, impulso_plasma: 7 }, role: "Capital XL definitiva: la lanza de plasma parte capitales de un golpe. Una flota entera gira a su alrededor." },

  // ── Fase 4: todas las defensas (documento: "Defensa planetaria y lunas") ──
  { id: "bastion", facility: "centro_defensa", level: 4, tech: { balistica: 4 }, role: "Cañón de uso general." },
  { id: "abrojo", facility: "centro_defensa", level: 4, tech: { coheteria: 3 }, role: "Minas de contacto: dañan a la llegada (solo en la ronda 1)." },
  { id: "egida", facility: "centro_defensa", level: 4, tech: { escudos: 3 }, role: "Escudo planetario pequeño: un blanco enorme que aguanta muchos disparos. Uno por planeta.", maxPerPlanet: 1 },
  { id: "lanza", facility: "centro_defensa", level: 3, tech: { laseres: 2 }, role: "Láser básico, barato en energía." },
  { id: "granizo", facility: "centro_defensa", level: 5, tech: { coheteria: 4, electronica: 3 }, role: "Muchos micromisiles contra enjambres de cazas." },
  { id: "aurora", facility: "centro_defensa", level: 6, tech: { laseres: 5 }, role: "Láser de pulso: muchos disparos contra naves ligeras y medianas." },
  { id: "halcon", facility: "centro_defensa", level: 7, tech: { coheteria: 5 }, role: "Misiles contra fragatas, destructores y cruceros." },
  { id: "tormenta_acero", facility: "centro_defensa", level: 8, tech: { balistica: 6, electronica: 4 }, role: "Antiaérea pesada: barre escuadrones y cazas-bombarderos." },
  { id: "ballesta", facility: "centro_defensa", level: 8, tech: { canones_riel: 3 }, role: "Riel de largo alcance: apunta mejor que nadie." },
  { id: "relampago", facility: "centro_defensa", level: 8, tech: { ionica: 3 }, role: "Iónico: derriba escudos." },
  { id: "martillo", facility: "centro_defensa", level: 9, tech: { balistica: 7, materiales_compuestos: 4 }, role: "Cañón pesado contra cruceros y acorazados." },
  { id: "alabarda", facility: "centro_defensa", level: 10, tech: { laseres: 8, energia_fusion: 4 }, role: "Láser pesado contra naves medianas y grandes." },
  { id: "condor", facility: "centro_defensa", level: 11, tech: { coheteria: 8, quimica_municion: 5 }, role: "Misiles pesados contra cruceros de batalla y acorazados." },
  { id: "tridente", facility: "centro_defensa", level: 13, tech: { canones_riel: 7 }, role: "Riel pesado de largo alcance contra naves grandes." },
  { id: "fragua", facility: "centro_defensa", level: 13, tech: { plasma: 3 }, role: "Plasma: daño muy alto." },
  { id: "baluarte", facility: "centro_defensa", level: 13, tech: { escudos: 8 }, role: "Gran escudo planetario: mucho más resistente que la Égida. Uno por planeta.", maxPerPlanet: 1 },
  { id: "leviatan", facility: "centro_defensa", level: 14, tech: { torpedos: 5 }, role: "Torpedos contra acorazados." },
  { id: "tempestad", facility: "centro_defensa", level: 14, tech: { ionica: 6 }, role: "Iónico pesado: derriba escudos de naves grandes." },
  { id: "volcan", facility: "centro_defensa", level: 17, tech: { plasma: 6 }, role: "La defensa más fuerte de un planeta normal." },
  { id: "kraken", facility: "centro_defensa", level: 19, tech: { torpedos: 8 }, role: "Torpedos capitales contra naves capitales; muy lenta." },
  { id: "supernova", facility: "centro_defensa", level: 21, tech: { plasma: 10, energia_fusion: 10 }, role: "Plasma capital. Una por planeta o luna.", maxPerPlanet: 1 },
];

/**
 * Tecnología de énfasis de cada variante: pide un nivel más que la base
 * (documento: "Variantes de las naves de línea").
 */
const VARIANT_TECH: Record<string, TechId> = {
  crucero_vigia: "electronica", crucero_paladin: "materiales_compuestos",
  crucero_pesado_pretor: "canones_riel", crucero_pesado_templario: "materiales_compuestos", crucero_pesado_hostigador: "coheteria",
  crucero_batalla_corsario: "canones_riel", crucero_batalla_vendaval: "coheteria",
  acorazado_ciudadela: "aleaciones_avanzadas", acorazado_atronador: "plasma", acorazado_heraldo: "plasma",
  bombardero_linea_ariete: "bombardeo_orbital", bombardero_linea_yunque: "aleaciones_avanzadas",
  bombardero_linea_guardian: "balistica", bombardero_linea_saeta: "impulso_plasma",
  fragata_faro: "guerra_electronica", fragata_cerrojo: "guerra_electronica", destructor_bruma: "guerra_electronica", destructor_red: "guerra_electronica",
};

/** Fase 8: nivel de Guerra electrónica que pide cada variante de guerra electrónica. */
const EWAR_TECH_LEVEL: Record<string, number> = { fragata_faro: 1, fragata_cerrojo: 2, destructor_bruma: 3, destructor_red: 5 };

for (const [baseId, specs] of Object.entries(VARIANTS)) {
  const base = PRODUCTION.find((p) => p.id === baseId)!;
  for (const v of specs) {
    const t = VARIANT_TECH[v.id]!;
    const tech = { ...base.tech, [t]: EWAR_TECH_LEVEL[v.id] ?? (base.tech[t] ?? 0) + 1 };
    PRODUCTION.push({ id: v.id, facility: base.facility, level: base.level, tech, role: `${v.emphasis}: ${v.changes}.` });
  }
}

// Naves de reparación.
PRODUCTION.push(
  { id: "nave_taller", facility: "astillero_pequeno", level: 6, tech: { ingenieria_estructural: 4, electronica: 3, materiales_compuestos: 1 }, role: "Reparación M: sus drones reparan 450 de casco por ronda en las naves dañadas de la flota, en plena batalla." },
  { id: "proyector_escudos", facility: "astillero_mediano", level: 2, tech: { escudos: 4, electronica: 4 }, role: "Reparación M: proyecta 900 de escudo extra por ronda sobre la primera línea (hasta +50 % de cada nave)." },
  { id: "nodriza_reparacion", facility: "astillero_mediano", level: 6, tech: { escudos: 6, materiales_compuestos: 4, logistica_flota: 2 }, role: "Reparación L: repara 1.800 de casco y proyecta 1.800 de escudo por ronda. Trae antiaéreas." },
);

// Munición: lotes de la Fábrica de munición.
for (const r of AMMO_RECIPES) PRODUCTION.push({ id: r.lotId, facility: "fabrica_municion", level: r.factory, tech: r.tech, role: r.role });

/** Es un lote de munición (no una nave ni una defensa). */
export const isAmmoLot = (id: string) => PRODUCTION_BY_ID[id]?.facility === "fabrica_municion";

export const PRODUCTION_BY_ID: Record<string, ProductionDef> = Object.fromEntries(PRODUCTION.map((p) => [p.id, p]));

/** Naves que se pueden tener en un planeta (todas menos las defensas y la munición). */
export const SHIP_IDS = PRODUCTION.filter((p) => p.facility !== "centro_defensa" && p.facility !== "fabrica_municion").map((p) => p.id);
export const DEFENSE_IDS = PRODUCTION.filter((p) => p.facility === "centro_defensa").map((p) => p.id);

/** Horas por unidad: (Fe + Si) / (2500 · (1 + nivel de la instalación)), como en OGame. */
export const UNIT_TIME_DIVISOR = 2500;
/** Órdenes como máximo en la cola de cada instalación. */
export const MAX_PRODUCTION_QUEUE = 5;
/** Las defensas destruidas se reconstruyen solas con esta probabilidad (OGame: 70 %). */
export const DEFENSE_REBUILD = 0.7;
/** Reparar en el astillero cuesta esta fracción del coste por cada 100 % de casco perdido. */
export const REPAIR_COST_FRACTION = 0.3;
/**
 * Dique de reparaciones: plazas = base + nivel; cada nave ocupa según su casco.
 * Como trabaja en varias a la vez, cada una tarda más que en su astillero.
 */
export const REPAIR_DOCK = {
  baseBays: 3,
  baysPerLevel: 1,
  bays: { caza: 1, S: 2, M: 3, L: 6, XL: 12 },
  /** Tiempo de una reparación completa, en parte de lo que tarda fabricarla (en el astillero, 0,5). */
  repairTime: 0.75,
  /** Tiempo de un desguace, en parte de lo que tarda fabricarla. */
  scrapTime: 0.5,
  /** Una nave con el casco a 0 devuelve esta parte de lo que daría sana. */
  scrapWreck: 0.5,
} as const;
/**
 * Satélites solares destruidos en cada ataque al planeta (fracción de los que hay,
 * mínimo 1): entre min y max según el resultado. Están expuestos en órbita.
 */
export const SATELLITE_LOSSES = {
  victoria: { min: 0.1, max: 0.2 },
  empate: { min: 0.2, max: 0.35 },
  derrota: { min: 0.3, max: 0.5 },
} as const;

/** Coste de una unidad de la cola (nave, defensa o lote de munición). */
export function unitBaseCost(id: string): Resources {
  const c = SHIP_CLASSES[id]?.cost;
  if (c) return c;
  const r = AMMO_RECIPES.find((x) => x.lotId === id);
  if (!r) throw new Error(`Unidad desconocida: ${id}`);
  return r.cost;
}

/** Edificio de cada instalación (son el mismo id). */
export const facilityBuilding = (f: FacilityId): BuildingId => f;
