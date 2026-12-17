/**
 * Investigación de las fases 1 a 4. El resto del árbol del documento
 * (energías avanzadas, salto estelar, guerra electrónica…) llega con sus fases.
 * Cada tecnología pide nivel de laboratorio y tecnologías previas.
 */
import type { Resources } from "./buildings";

export type TechId =
  | "ingenieria_energetica"
  | "mineria_profunda"
  | "automatizacion"
  | "quimica"
  | "ingenieria_estructural"
  | "electronica"
  | "propulsion_combustion"
  | "balistica"
  | "coheteria"
  | "quimica_municion"
  | "escudos"
  | "sensores"
  | "terraformacion"
  | "administracion_imperial"
  // Fase 4: ejército con calidad.
  | "materiales_compuestos"
  | "aleaciones_avanzadas"
  | "laseres"
  | "canones_riel"
  | "torpedos"
  | "plasma"
  | "ionica"
  | "motor_fusion"
  | "impulso_plasma"
  | "energia_fusion"
  | "logistica_flota"
  | "bombardeo_orbital"
  // Mejoras de jugabilidad: escudos, saltos y minería espacial.
  | "escudos_reactivos"
  | "escudos_disipadores"
  | "escudos_ionicos"
  | "escudos_planetarios"
  | "navegacion_warp"
  | "salto_hiperespacial"
  | "eficiencia_combustible"
  | "mineria_espacial"
  | "laseres_extraccion"
  | "bodegas_mineras"
  // Fase 5: economía profunda.
  | "comercio"
  | "refinado"
  | "reprocesado"
  | "catalisis_helix"
  // Fase 3 (industria).
  | "metalurgia"
  | "nano_fabricacion"
  // Mando de flotas: varias flotas a la vez y puestos por tipo.
  | "estado_mayor"
  | "mando_escuadras"
  | "intendencia"
  | "coordinacion_minera"
  // Fase 8: guerra electrónica.
  | "guerra_electronica";

export type TechBranch =
  | "Industria"
  | "Química y energía"
  | "Estructura y materiales"
  | "Sensores y guerra electrónica"
  | "Propulsión"
  | "Armas"
  | "Escudos"
  | "Doctrina y mando"
  | "Comercio y logística";

export interface TechDef {
  id: TechId;
  name: string;
  branch: TechBranch;
  /** Coste del nivel 1; el nivel N cuesta baseCost · 2^(N-1). */
  baseCost: Resources;
  costGrowth: number;
  /** Nivel de laboratorio necesario (en el planeta que investiga). */
  lab: number;
  requires?: Partial<Record<TechId, number>>;
  /** Qué hace, para la interfaz. */
  effect: string;
}

const t = (d: TechDef) => d;

export const TECHS = {
  ingenieria_energetica: t({
    id: "ingenieria_energetica", name: "Ingeniería energética", branch: "Química y energía",
    baseCost: { ferrita: 0, silicio: 800, helio3: 400 }, costGrowth: 2, lab: 1,
    effect: "+2 % de energía por nivel. Nivel 1: parque eólico. Nivel 2: represa hidroeléctrica.",
  }),
  mineria_profunda: t({
    id: "mineria_profunda", name: "Minería profunda", branch: "Industria",
    baseCost: { ferrita: 400, silicio: 300, helio3: 0 }, costGrowth: 2, lab: 1,
    effect: "+2 % de producción de las minas por nivel.",
  }),
  automatizacion: t({
    id: "automatizacion", name: "Automatización", branch: "Industria",
    baseCost: { ferrita: 600, silicio: 400, helio3: 200 }, costGrowth: 2, lab: 2,
    requires: { ingenieria_energetica: 1 },
    effect: "Las obras se construyen un 5 % más rápido por nivel.",
  }),
  quimica: t({
    id: "quimica", name: "Química", branch: "Química y energía",
    baseCost: { ferrita: 200, silicio: 600, helio3: 200 }, costGrowth: 2, lab: 1,
    effect: "Base de combustibles y munición.",
  }),
  ingenieria_estructural: t({
    id: "ingenieria_estructural", name: "Ingeniería estructural", branch: "Estructura y materiales",
    baseCost: { ferrita: 800, silicio: 200, helio3: 0 }, costGrowth: 2, lab: 2,
    effect: "Cascos de nave. Necesaria para el hangar y los astilleros.",
  }),
  electronica: t({
    id: "electronica", name: "Electrónica", branch: "Sensores y guerra electrónica",
    baseCost: { ferrita: 300, silicio: 600, helio3: 100 }, costGrowth: 2, lab: 2,
    effect: "Base de sensores, sondas y guerra electrónica. Nivel 2: Planta electromagnética y celdas brutas. Nivel 3: Fábrica de componentes. Nivel 4: imanes. −0,5 % de merma por nivel en la Planta electromagnética y la Fábrica de componentes.",
  }),
  propulsion_combustion: t({
    id: "propulsion_combustion", name: "Propulsión de combustión", branch: "Propulsión",
    baseCost: { ferrita: 400, silicio: 0, helio3: 600 }, costGrowth: 2, lab: 1,
    requires: { quimica: 1 },
    effect: "Motores de cazas, fragatas y cargueros. Cada nivel: +5 % de velocidad.",
  }),
  balistica: t({
    id: "balistica", name: "Balística", branch: "Armas",
    baseCost: { ferrita: 600, silicio: 200, helio3: 0 }, costGrowth: 2, lab: 1,
    requires: { ingenieria_estructural: 1 },
    effect: "Cañones cinéticos: cazas, fragatas, Centinela y Enjambre. +3 % de daño cinético por nivel.",
  }),
  coheteria: t({
    id: "coheteria", name: "Cohetería", branch: "Armas",
    baseCost: { ferrita: 800, silicio: 400, helio3: 200 }, costGrowth: 2, lab: 2,
    requires: { quimica: 1 },
    effect: "Misiles y torpedos: caza-bombardero y lanzamisiles Avispa. +3 % de daño explosivo por nivel.",
  }),
  quimica_municion: t({
    id: "quimica_municion", name: "Química de munición", branch: "Química y energía",
    baseCost: { ferrita: 400, silicio: 800, helio3: 400 }, costGrowth: 2, lab: 3,
    requires: { quimica: 2 },
    effect: "Cargas explosivas para torpedos. Base de la munición avanzada (fase 4).",
  }),
  escudos: t({
    id: "escudos", name: "Escudos", branch: "Escudos",
    baseCost: { ferrita: 200, silicio: 600, helio3: 0 }, costGrowth: 2, lab: 2,
    requires: { ingenieria_energetica: 2 },
    effect: "Escudos deflectores para fragatas y bombarderos. +3 % de escudo por nivel.",
  }),
  sensores: t({
    id: "sensores", name: "Sensores", branch: "Sensores y guerra electrónica",
    baseCost: { ferrita: 200, silicio: 800, helio3: 200 }, costGrowth: 2, lab: 2,
    requires: { electronica: 1 },
    effect: "Sondas de espionaje y alerta temprana. Ves venir las incursiones cuando les queda el 12 % del vuelo, +6 % por nivel (hasta el 55 %; +10 % si tienes una flota yendo a su sistema). Nivel 2: tamaño de la flota. Nivel 4: su composición. Nivel 6: quién ataca y qué busca. También amplía el alcance para ver nidos.",
  }),
  terraformacion: t({
    id: "terraformacion", name: "Terraformación", branch: "Industria",
    baseCost: { ferrita: 1000, silicio: 2000, helio3: 1000 }, costGrowth: 2, lab: 3,
    requires: { quimica: 2, ingenieria_energetica: 2 },
    effect: "Nave colonizadora. Nv 1: terraformar templados (habitabilidad 40 a 60). Nv 2: áridos y oceánicos, y más rápido. Nv 3: helados y volcánicos. Nv 4: cúpulas sin atmósfera. Nv 5: estaciones en gigantes gaseosos.",
  }),
  administracion_imperial: t({
    id: "administracion_imperial", name: "Administración imperial", branch: "Industria",
    baseCost: { ferrita: 2000, silicio: 4000, helio3: 2000 }, costGrowth: 2, lab: 4,
    requires: { terraformacion: 1 },
    effect: "Gobernar más asentamientos: +2 de capacidad de mando por nivel (una colonia gasta 3, una luna 1 y un puesto 0,5).",
  }),
} as Record<TechId, TechDef>;

// Fase 4. Los valores de coste siguen la curva de OGame (×2 por nivel) y se ajustan con el simulador.
Object.assign(TECHS, {
  materiales_compuestos: t({
    id: "materiales_compuestos", name: "Materiales compuestos", branch: "Estructura y materiales",
    baseCost: { ferrita: 1200, silicio: 600, helio3: 0 }, costGrowth: 2, lab: 4,
    requires: { ingenieria_estructural: 3, quimica: 2 },
    effect: "Blindaje de destructores y cruceros. +2 % de casco por nivel en todas las naves y defensas. Nivel 2: placas de titanio en la Laminadora. −0,5 % de merma por nivel en la Laminadora.",
  }),
  aleaciones_avanzadas: t({
    id: "aleaciones_avanzadas", name: "Aleaciones avanzadas", branch: "Estructura y materiales",
    baseCost: { ferrita: 8000, silicio: 4000, helio3: 2000 }, costGrowth: 2, lab: 7,
    requires: { materiales_compuestos: 6, quimica: 5 },
    effect: "Cascos de cruceros de batalla, acorazados y bombarderos de línea. +3 % de casco por nivel.",
  }),
  laseres: t({
    id: "laseres", name: "Láseres", branch: "Armas",
    baseCost: { ferrita: 400, silicio: 800, helio3: 0 }, costGrowth: 2, lab: 3,
    requires: { ingenieria_energetica: 2 },
    effect: "Armas térmicas: destructores, cruceros y defensas láser. +3 % de daño térmico por nivel.",
  }),
  canones_riel: t({
    id: "canones_riel", name: "Cañones de riel", branch: "Armas",
    baseCost: { ferrita: 4000, silicio: 2000, helio3: 1000 }, costGrowth: 2, lab: 5,
    requires: { balistica: 4, ingenieria_energetica: 4 },
    effect: "Proyectiles acelerados de largo alcance: crucero pesado, crucero de batalla, Ballesta y Tridente. +3 % de daño cinético por nivel.",
  }),
  torpedos: t({
    id: "torpedos", name: "Torpedos", branch: "Armas",
    baseCost: { ferrita: 6000, silicio: 4000, helio3: 2000 }, costGrowth: 2, lab: 6,
    requires: { coheteria: 5, quimica_municion: 3 },
    effect: "Torpedos pesados contra naves grandes: Leviatán y Kraken. +3 % de daño explosivo por nivel.",
  }),
  plasma: t({
    id: "plasma", name: "Plasma", branch: "Armas",
    baseCost: { ferrita: 8000, silicio: 8000, helio3: 4000 }, costGrowth: 2, lab: 7,
    requires: { laseres: 6, energia_fusion: 4 },
    effect: "Cañones de plasma: acorazados, Fragua, Volcán y Supernova. +3 % de daño térmico por nivel.",
  }),
  ionica: t({
    id: "ionica", name: "Iónica", branch: "Armas",
    baseCost: { ferrita: 2000, silicio: 4000, helio3: 1000 }, costGrowth: 2, lab: 5,
    requires: { laseres: 3, electronica: 4 },
    effect: "Armas EM que derriban escudos: Relámpago y Tempestad. +3 % de daño EM por nivel.",
  }),
  motor_fusion: t({
    id: "motor_fusion", name: "Motor de fusión", branch: "Propulsión",
    baseCost: { ferrita: 2000, silicio: 4000, helio3: 1000 }, costGrowth: 2, lab: 4,
    requires: { propulsion_combustion: 4, ingenieria_energetica: 3 },
    effect: "Motor de destructores y cruceros. +5 % de velocidad por nivel a las naves que lo usan.",
  }),
  impulso_plasma: t({
    id: "impulso_plasma", name: "Impulso de plasma", branch: "Propulsión",
    baseCost: { ferrita: 8000, silicio: 12000, helio3: 4000 }, costGrowth: 2, lab: 7,
    requires: { motor_fusion: 5, energia_fusion: 3 },
    effect: "Motor de las naves grandes. +5 % de velocidad por nivel a las naves que lo usan.",
  }),
  energia_fusion: t({
    id: "energia_fusion", name: "Energía de fusión", branch: "Química y energía",
    baseCost: { ferrita: 4000, silicio: 8000, helio3: 4000 }, costGrowth: 2, lab: 6,
    requires: { ingenieria_energetica: 6, quimica: 4 },
    effect: "Energía para armas pesadas y el impulso de plasma.",
  }),
  logistica_flota: t({
    id: "logistica_flota", name: "Logística de flota", branch: "Doctrina y mando",
    baseCost: { ferrita: 2000, silicio: 2000, helio3: 1000 }, costGrowth: 2, lab: 3,
    requires: { ingenieria_estructural: 2 },
    effect: "Flotas más grandes. Sin el nivel que pide cada astillero (pequeño 5: 1, mediano: 2, orbital: 3), la flota tiene 2 puestos militares menos por nivel que falte. Abre Mando de escuadras, Intendencia y Estado mayor.",
  }),
  bombardeo_orbital: t({
    id: "bombardeo_orbital", name: "Bombardeo orbital", branch: "Doctrina y mando",
    baseCost: { ferrita: 6000, silicio: 4000, helio3: 2000 }, costGrowth: 2, lab: 6,
    requires: { coheteria: 5, logistica_flota: 3 },
    effect: "Bombarderos de línea: bombas orbitales contra defensas. +5 % de daño contra defensas por nivel.",
  }),
} satisfies Partial<Record<TechId, TechDef>>);

// Escudos por tipo, saltos entre sistemas y galaxias, y naves mineras.
Object.assign(TECHS, {
  escudos_reactivos: t({
    id: "escudos_reactivos", name: "Escudos reactivos", branch: "Escudos",
    baseCost: { ferrita: 1000, silicio: 2000, helio3: 500 }, costGrowth: 2, lab: 4,
    requires: { escudos: 3, materiales_compuestos: 1 },
    effect: "Escudos que se endurecen con el impacto. +5 % de escudo por nivel a las naves y defensas con escudo reactivo (fuertes contra cañones y misiles).",
  }),
  escudos_disipadores: t({
    id: "escudos_disipadores", name: "Escudos disipadores", branch: "Escudos",
    baseCost: { ferrita: 1000, silicio: 2500, helio3: 800 }, costGrowth: 2, lab: 5,
    requires: { escudos: 4, laseres: 2 },
    effect: "Reparten el calor por todo el casco. +5 % de escudo por nivel a las unidades con escudo disipador (fuertes contra láser y plasma).",
  }),
  escudos_ionicos: t({
    id: "escudos_ionicos", name: "Escudos iónicos", branch: "Escudos",
    baseCost: { ferrita: 2000, silicio: 4000, helio3: 1500 }, costGrowth: 2, lab: 6,
    requires: { escudos: 5, ionica: 2 },
    effect: "Campo cargado que desvía las armas EM. +5 % de escudo por nivel a las unidades con escudo iónico, y +1 % al resto.",
  }),
  escudos_planetarios: t({
    id: "escudos_planetarios", name: "Escudos planetarios", branch: "Escudos",
    baseCost: { ferrita: 2000, silicio: 3000, helio3: 1000 }, costGrowth: 2, lab: 4,
    requires: { escudos: 3, ingenieria_energetica: 4 },
    effect: "Generadores en superficie para tus defensas. +5 % de escudo por nivel a todas las defensas de planetas y lunas.",
  }),
  navegacion_warp: t({
    id: "navegacion_warp", name: "Navegación warp", branch: "Propulsión",
    baseCost: { ferrita: 3000, silicio: 6000, helio3: 3000 }, costGrowth: 2, lab: 5,
    requires: { motor_fusion: 2, sensores: 3 },
    effect: "Burbuja warp para viajar entre sistemas. +8 % de velocidad por nivel en los viajes fuera del sistema (todas las naves).",
  }),
  salto_hiperespacial: t({
    id: "salto_hiperespacial", name: "Salto hiperespacial", branch: "Propulsión",
    baseCost: { ferrita: 10000, silicio: 20000, helio3: 10000 }, costGrowth: 2, lab: 7,
    requires: { navegacion_warp: 3, energia_fusion: 4 },
    effect: "Saltos entre galaxias: la distancia entre galaxias cuenta un 10 % menos por nivel (hasta −60 %).",
  }),
  eficiencia_combustible: t({
    id: "eficiencia_combustible", name: "Eficiencia de combustible", branch: "Propulsión",
    baseCost: { ferrita: 800, silicio: 1200, helio3: 1200 }, costGrowth: 2, lab: 3,
    requires: { propulsion_combustion: 3, quimica: 2 },
    effect: "Motores que queman mejor el hélix. −4 % de combustible por nivel en todos los viajes (hasta −40 %).",
  }),
  mineria_espacial: t({
    id: "mineria_espacial", name: "Minería espacial", branch: "Industria",
    baseCost: { ferrita: 1000, silicio: 800, helio3: 300 }, costGrowth: 2, lab: 2,
    requires: { mineria_profunda: 2, propulsion_combustion: 2 },
    effect: "Nave minera (nivel 1) y barcaza minera (nivel 4): extraen mena de asteroides, lunas y planetas sin colonizarlos.",
  }),
  laseres_extraccion: t({
    id: "laseres_extraccion", name: "Láseres de extracción", branch: "Industria",
    baseCost: { ferrita: 1200, silicio: 1600, helio3: 400 }, costGrowth: 2, lab: 3,
    requires: { mineria_espacial: 1, laseres: 1 },
    effect: "Las naves mineras extraen un 10 % más rápido por nivel: llenan antes la bodega y pasan menos tiempo expuestas.",
  }),
  bodegas_mineras: t({
    id: "bodegas_mineras", name: "Bodegas de mena", branch: "Industria",
    baseCost: { ferrita: 1500, silicio: 1000, helio3: 300 }, costGrowth: 2, lab: 3,
    requires: { mineria_espacial: 2, ingenieria_estructural: 3 },
    effect: "+10 % de bodega de mena por nivel en las naves mineras: traen más en cada viaje.",
  }),
} satisfies Partial<Record<TechId, TechDef>>);

Object.assign(TECHS, {
  // Fase 5: economía profunda.
  comercio: t({
    id: "comercio", name: "Comercio interestelar", branch: "Comercio y logística",
    baseCost: { ferrita: 1000, silicio: 2000, helio3: 500 }, costGrowth: 2, lab: 2,
    requires: { propulsion_combustion: 2 },
    effect: "Nivel 1: Puerto comercial, convoyes de comercio y contratos. Nivel 2: contratos que piden bienes. Nivel 3: rutas automáticas de cargueros. −0,5 % de impuesto en los mercados por nivel.",
  }),
  refinado: t({
    id: "refinado", name: "Refinado eficiente", branch: "Comercio y logística",
    baseCost: { ferrita: 2000, silicio: 2000, helio3: 1000 }, costGrowth: 2, lab: 3,
    requires: { quimica: 2 },
    effect: "Nivel 1: Refinería (hélix del tanque), Fundición (lingotes y aleación bruta) y Laminadora (aleaciones). Nivel 2: polvo de neodimio, circuitos, placas de titanio (con Materiales compuestos 2) y componentes (con Electrónica 3). Nivel 3: imanes (con Electrónica 4). +10 % de producción de la Refinería y de las plantas de la industria por nivel, y −0,5 % de merma por nivel en la Fundición y la Planta electromagnética.",
  }),
  reprocesado: t({
    id: "reprocesado", name: "Reprocesado", branch: "Comercio y logística",
    baseCost: { ferrita: 1500, silicio: 1500, helio3: 500 }, costGrowth: 2, lab: 2,
    requires: { refinado: 1 },
    effect: "Reprocesar naves y defensas en la refinería devuelve el 50 % de su coste, +5 % por nivel (como mucho, el 80 %).",
  }),
  catalisis_helix: t({
    id: "catalisis_helix", name: "Catálisis de hélix", branch: "Química y energía",
    baseCost: { ferrita: 800, silicio: 1600, helio3: 1200 }, costGrowth: 1.8, lab: 2,
    requires: { quimica: 3 },
    effect: "Cada nivel: la Planta de hélix gasta 0,05 menos de helio-3 por unidad (de 1,25 hasta 1) y refina un 10 % más deprisa.",
  }),
} satisfies Partial<Record<TechId, TechDef>>);

// Mando de flotas: flotas organizadas, varias a la vez y puestos por tipo.
Object.assign(TECHS, {
  estado_mayor: t({
    id: "estado_mayor", name: "Estado mayor", branch: "Doctrina y mando",
    baseCost: { ferrita: 3000, silicio: 4000, helio3: 1500 }, costGrowth: 2, lab: 4,
    requires: { logistica_flota: 2, electronica: 3 },
    effect: "+1 flota de combate (ataque o escolta) fuera a la vez por nivel, desde cada asentamiento. Varias flotas pueden atacar juntas el mismo nido.",
  }),
  mando_escuadras: t({
    id: "mando_escuadras", name: "Mando de escuadras", branch: "Doctrina y mando",
    baseCost: { ferrita: 2500, silicio: 2000, helio3: 800 }, costGrowth: 2, lab: 3,
    requires: { logistica_flota: 1 },
    effect: "+2 puestos militares por flota y nivel.",
  }),
  intendencia: t({
    id: "intendencia", name: "Intendencia", branch: "Doctrina y mando",
    baseCost: { ferrita: 1500, silicio: 2000, helio3: 1000 }, costGrowth: 2, lab: 3,
    requires: { logistica_flota: 1, propulsion_combustion: 2 },
    effect: "+1 puesto logístico y +1 de transporte por flota de combate y nivel.",
  }),
  coordinacion_minera: t({
    id: "coordinacion_minera", name: "Coordinación minera", branch: "Industria",
    baseCost: { ferrita: 1500, silicio: 1500, helio3: 800 }, costGrowth: 2, lab: 3,
    requires: { mineria_espacial: 2 },
    effect: "+5 % de extracción de las flotas de minería por nivel, coordinando los turnos de las naves mineras.",
  }),
  guerra_electronica: t({
    id: "guerra_electronica", name: "Guerra electrónica", branch: "Sensores y guerra electrónica",
    baseCost: { ferrita: 2000, silicio: 6000, helio3: 2000 }, costGrowth: 2, lab: 5,
    requires: { sensores: 3, electronica: 4 },
    effect: "Naves de guerra electrónica: nivel 1 fragata Púlsar (pinta blancos), nivel 2 fragata Horizonte (inhibe el salto), nivel 3 destructor Eclipse (ECM), nivel 5 destructor Singularidad (interdicción de área). +5 % de potencia de tu guerra electrónica por nivel. Cada nivel de Sensores resta un 4 % a la interferencia enemiga (hasta −40 %).",
  }),
} satisfies Partial<Record<TechId, TechDef>>);

Object.assign(TECHS, {
  // Fase 3 (industria).
  metalurgia: t({
    id: "metalurgia", name: "Metalurgia", branch: "Industria",
    baseCost: { ferrita: 3000, silicio: 2000, helio3: 1000 }, costGrowth: 2, lab: 4,
    requires: { refinado: 2 },
    effect: "−0,5 % de merma por nivel en la Fundición y la Laminadora (nunca baja del 4 %). Nivel 2: Sobrecarga industrial (+25 % de producción en las plantas gastando hélix y componentes).",
  }),
  nano_fabricacion: t({
    id: "nano_fabricacion", name: "Nano-fabricación", branch: "Estructura y materiales",
    baseCost: { ferrita: 8000, silicio: 12000, helio3: 4000 }, costGrowth: 2, lab: 8,
    requires: { metalurgia: 4, electronica: 6, materiales_compuestos: 5 },
    effect: "Líneas que se saltan una etapa de la cadena pagando el triple de energía y créditos por tanda. Nivel 1: placas directas de titanita. Nivel 2: imanes directos. Nivel 3: componentes directos.",
  }),
} satisfies Partial<Record<TechId, TechDef>>);

export const TECH_IDS = Object.keys(TECHS) as TechId[];

/** Bonos de las tecnologías por nivel. */
export const TECH_BONUS = {
  weaponPerLevel: 0.03,
  shieldPerLevel: 0.03,
  speedPerLevel: 0.05,
  energyPerLevel: 0.02,
  miningPerLevel: 0.02,
  automationPerLevel: 0.05,
  /** Casco extra por nivel de Materiales compuestos y de Aleaciones avanzadas. */
  compositeHullPerLevel: 0.02,
  alloyHullPerLevel: 0.03,
  /** Daño extra contra defensas por nivel de Bombardeo orbital. */
  bombardPerLevel: 0.05,
  /** Escudo extra por nivel de la tecnología de su tipo (reactivo, disipador, iónico). */
  shieldTypePerLevel: 0.05,
  /** Escudo extra de todas las unidades por nivel de Escudos iónicos. */
  ionicAllPerLevel: 0.01,
  /** Escudo extra de las defensas por nivel de Escudos planetarios. */
  planetaryShieldPerLevel: 0.05,
  /** Velocidad extra fuera del sistema por nivel de Navegación warp. */
  warpPerLevel: 0.08,
  /** Distancia entre galaxias que se ahorra por nivel de Salto hiperespacial (y su tope). */
  hyperjumpPerLevel: 0.1,
  hyperjumpMax: 0.6,
  /** Combustible que se ahorra por nivel de Eficiencia de combustible (y su tope). */
  fuelSavingPerLevel: 0.04,
  fuelSavingMax: 0.4,
  /** Extracción y bodega de las naves mineras por nivel. */
  miningRatePerLevel: 0.1,
  miningHoldPerLevel: 0.1,
  /** Producción extra de la Refinería por nivel de Refinado eficiente (las plantas de la industria usan CHAIN.outputPerRefinado, el mismo valor). */
  refineryPerLevel: 0.1,
};

/** Horas de investigación: (Fe + Si) / (1000 · (1 + laboratorio)), como en OGame. */
export const RESEARCH_DIVISOR = 1000;
export const MAX_RESEARCH_QUEUE = 5;
