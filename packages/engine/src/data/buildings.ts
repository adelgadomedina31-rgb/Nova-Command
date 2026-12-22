import type { TechId } from "./research";
/**
 * Edificios de las fases 0 a 4. El resto de edificios del documento
 * (astillero capital, refinerías, centrales avanzadas…) se añaden en sus fases. Fórmulas de OGame; se ajustan con
 * `npm run sim:economia`.
 */
export type ResourceId = "ferrita" | "silicio" | "helio3";
export const RESOURCES: readonly ResourceId[] = ["ferrita", "silicio", "helio3"];
export type Resources = Record<ResourceId, number>;

export const emptyResources = (): Resources => ({ ferrita: 0, silicio: 0, helio3: 0 });

export type BuildingId =
  | "mina_ferrita"
  | "mina_silicio"
  | "extractor_helio3"
  | "central_termica"
  | "parque_eolico"
  | "almacen_ferrita"
  | "almacen_silicio"
  | "tanque_helio3"
  | "represa_hidro"
  | "fabrica_robots"
  | "laboratorio"
  | "hangar"
  | "astillero_pequeno"
  | "centro_defensa"
  | "astillero_mediano"
  | "base_lunar"
  // Fase 4.
  | "academia"
  | "fabrica_municion"
  | "astillero_orbital"
  // Lunas: atraque, reabastecimiento y reparación.
  | "dique_lunar"
  // Fase 6: Red Phalanx lunar (aviso de incursiones y vigilancia de sistemas vecinos).
  | "phalanx_lunar"
  // Fase 5: economía profunda.
  | "extractor_raros"
  | "refineria"
  | "puerto_comercial"
  // Energía almacenada.
  | "banco_baterias"
  // Búnkeres: recursos a salvo de saqueos.
  | "bunker_ferrita"
  | "bunker_silicio"
  | "bunker_helio3"
  // Combustible: el helio-3 se refina en hélix y se guarda en su depósito.
  | "planta_helix"
  | "deposito_helix"
  // Fase 4: almacenes de bienes por categoría y Bóveda subterránea.
  | "almacen_menas"
  | "almacen_intermedios"
  | "almacen_refinados"
  | "boveda"
  // Fase 4: el Cargador de celdas carga las celdas de energía con energía de la red.
  | "cargador_celdas"
  // Baterías: se fabrican con la energía que sobra.
  | "planta_baterias"
  // Diplomacia con las civilizaciones vecinas.
  | "embajada"
  // Fase 3 (industria): plantas de las cadenas de producción.
  | "fundicion"
  | "laminadora"
  | "planta_electromagnetica"
  | "fabrica_componentes"
  // Fase 5: capital y colonias especializadas.
  | "alto_mando"
  | "astillero_capital"
  | "extractor_menas"
  // Puestos avanzados: radar de espacio profundo y muelle de atraque.
  | "antena_espacio"
  | "muelle_atraque"
  // Dique de reparaciones: repara varias naves a la vez y desguaza.
  | "dique_reparacion"
  // Centro principal de colonias y puestos (el de las lunas es la Base lunar).
  | "centro_colonial"
  | "centro_avanzada";

export type BuildingKind = "mina" | "energia" | "almacen" | "industria" | "astillero" | "municion" | "ciencia" | "defensa" | "diplomacia";

/** Rasgos del planeta que condicionan algunos edificios. */
export type PlanetTrait = "atmosfera" | "agua";

export interface BuildingDef {
  id: BuildingId;
  name: string;
  kind: BuildingKind;
  /** Coste del nivel 1; el nivel N cuesta baseCost · costGrowth^(N-1). */
  baseCost: Resources;
  costGrowth: number;
  /** Mina: recurso y factor de producción por hora (P = factor · N · 1.1^N · MINE_BONUS · velocidad). */
  produces?: { resource: ResourceId; factor: number };
  /** Consumo de energía: factor · N · 1.1^N (en las plantas de la industria, por cada línea al 100 %). */
  energyUse?: number;
  /** Central: energía producida = factor · N · 1.1^N. */
  energyOut?: number;
  /** Banco de baterías: baterías que guarda (factor · N · 1.1^N). */
  battery?: number;
  /** Almacén: recurso cuya capacidad amplía. */
  stores?: ResourceId;
  /** Búnker: recurso que protege de los saqueos (capacidad = factor · N · 1.1^N). */
  protects?: { resource: ResourceId; factor: number };
  /** Requisitos: otros edificios con nivel mínimo. */
  requires?: Partial<Record<BuildingId, number>>;
  /** Requisitos de investigación. */
  requiresTech?: Partial<Record<TechId, number>>;
  /** Rasgo del planeta necesario (agua para la represa, etc.). */
  requiresTrait?: PlanetTrait;
  /** Casillas que ocupa cada nivel (1 por defecto). */
  fields?: number;
  /** Dónde se puede construir (por defecto, solo en planetas). */
  onlyOn?: BodyOwnership[];
  /** Nivel máximo en una luna según su tamaño (pequeña, mediana, grande). */
  moonMax?: [number, number, number];
  /** Fase 5: solo se construye en la capital (el planeta natal). */
  onlyCapital?: boolean;
  /** Al revés: en cualquier asentamiento menos en la capital. */
  notCapital?: boolean;
  /** Texto corto para la interfaz. */
  description: string;
}

/** Tipos de asentamiento propio: planeta (natal o colonia), luna y puesto avanzado. */
export type BodyOwnership = "planeta" | "luna" | "puesto";
const EVERYWHERE: BodyOwnership[] = ["planeta", "luna", "puesto"];

const def = (d: BuildingDef) => d;

export const BUILDINGS = {
  mina_ferrita: def({
    id: "mina_ferrita", name: "Mina de ferrita", kind: "mina",
    baseCost: { ferrita: 60, silicio: 15, helio3: 0 }, costGrowth: 1.5,
    produces: { resource: "ferrita", factor: 30 }, energyUse: 10, onlyOn: EVERYWHERE,
    description: "Extrae ferrita, el metal de cascos y estructuras.",
  }),
  mina_silicio: def({
    id: "mina_silicio", name: "Mina de silicio", kind: "mina",
    baseCost: { ferrita: 48, silicio: 24, helio3: 0 }, costGrowth: 1.6,
    produces: { resource: "silicio", factor: 20 }, energyUse: 10,
    onlyOn: EVERYWHERE,
    description: "Extrae silicio para electrónica y escudos.",
  }),
  extractor_helio3: def({
    id: "extractor_helio3", name: "Extractor de helio-3", kind: "mina",
    baseCost: { ferrita: 225, silicio: 75, helio3: 0 }, costGrowth: 1.5,
    produces: { resource: "helio3", factor: 10 }, energyUse: 20,
    requires: { mina_ferrita: 3, central_termica: 2 },
    onlyOn: EVERYWHERE,
    description: "Extrae helio-3, la materia prima del hélix (el combustible de las naves), de la investigación y de las naves avanzadas.",
  }),
  central_termica: def({
    id: "central_termica", name: "Central térmica", kind: "energia",
    baseCost: { ferrita: 75, silicio: 30, helio3: 0 }, costGrowth: 1.5,
    energyOut: 22,
    onlyOn: EVERYWHERE,
    description: "La central básica: energía barata en cualquier planeta.",
  }),
  parque_eolico: def({
    id: "parque_eolico", name: "Parque eólico", kind: "energia",
    baseCost: { ferrita: 150, silicio: 90, helio3: 0 }, costGrowth: 1.55,
    energyOut: 18, requiresTech: { ingenieria_energetica: 1 }, requiresTrait: "atmosfera",
    description: "Energía limpia y modesta. No gasta nada.",
  }),
  represa_hidro: def({
    id: "represa_hidro", name: "Represa hidroeléctrica", kind: "energia",
    baseCost: { ferrita: 400, silicio: 200, helio3: 0 }, costGrowth: 1.6,
    energyOut: 34, requiresTech: { ingenieria_energetica: 2 }, requiresTrait: "agua", fields: 2,
    description: "Más energía que el viento, pero ocupa 2 casillas.",
  }),
  almacen_ferrita: def({
    id: "almacen_ferrita", name: "Almacén de ferrita", kind: "almacen",
    baseCost: { ferrita: 1000, silicio: 0, helio3: 0 }, costGrowth: 2, stores: "ferrita",
    onlyOn: EVERYWHERE,
    description: "Más capacidad de ferrita. Lo que no cabe se pierde.",
  }),
  almacen_silicio: def({
    id: "almacen_silicio", name: "Almacén de silicio", kind: "almacen",
    baseCost: { ferrita: 1000, silicio: 500, helio3: 0 }, costGrowth: 2, stores: "silicio",
    onlyOn: EVERYWHERE,
    description: "Más capacidad de silicio.",
  }),
  tanque_helio3: def({
    id: "tanque_helio3", name: "Tanque de helio-3", kind: "almacen",
    baseCost: { ferrita: 1000, silicio: 1000, helio3: 0 }, costGrowth: 2, stores: "helio3",
    onlyOn: EVERYWHERE,
    description: "Más capacidad de helio-3.",
  }),
  fabrica_robots: def({
    id: "fabrica_robots", name: "Fábrica de robots", kind: "industria",
    baseCost: { ferrita: 400, silicio: 120, helio3: 200 }, costGrowth: 2,
    requires: { mina_ferrita: 4, mina_silicio: 2 }, energyUse: 8,
    description: "Acelera las obras: el tiempo se divide entre 1 + nivel (el nivel 1 ya construye el doble de rápido).",
  }),
  laboratorio: def({
    id: "laboratorio", name: "Laboratorio", kind: "ciencia",
    baseCost: { ferrita: 200, silicio: 400, helio3: 200 }, costGrowth: 2, energyUse: 12,
    requires: { mina_silicio: 2 },
    description: "Investiga tecnologías. Más nivel, investigación más rápida.",
  }),
  hangar: def({
    id: "hangar", name: "Hangar de cazas", kind: "astillero",
    baseCost: { ferrita: 400, silicio: 200, helio3: 100 }, costGrowth: 2, energyUse: 10,
    requiresTech: { ingenieria_estructural: 1 },
    description: "Construye cazas. Cada nivel acelera su producción.",
  }),
  astillero_pequeno: def({
    id: "astillero_pequeno", name: "Astillero pequeño", kind: "astillero",
    baseCost: { ferrita: 800, silicio: 400, helio3: 200 }, costGrowth: 2, energyUse: 15,
    requires: { hangar: 2 }, requiresTech: { ingenieria_estructural: 2 },
    description: "Fragatas, sondas, cargueros y recicladores.",
  }),
  centro_defensa: def({
    id: "centro_defensa", name: "Centro de defensa", kind: "defensa",
    baseCost: { ferrita: 600, silicio: 300, helio3: 0 }, costGrowth: 2, energyUse: 10,
    requires: { laboratorio: 1 }, requiresTech: { balistica: 1 },
    onlyOn: EVERYWHERE,
    description: "Construye las defensas del planeta. Su nivel limita cuáles.",
  }),
  astillero_mediano: def({
    id: "astillero_mediano", name: "Astillero mediano", kind: "astillero",
    baseCost: { ferrita: 6000, silicio: 4000, helio3: 1500 }, costGrowth: 2, energyUse: 25,
    requires: { astillero_pequeno: 4 }, requiresTech: { ingenieria_estructural: 3 },
    description: "Cruceros, cruceros pesados y sus variantes, y la nave terraformadora.",
  }),
  base_lunar: def({
    id: "base_lunar", name: "Base lunar", kind: "industria",
    baseCost: { ferrita: 1500, silicio: 1500, helio3: 300 }, costGrowth: 2.2, energyOut: 20,
    onlyOn: ["luna"],
    description: "El centro principal de la luna y lo primero que se construye. No ocupa casilla y da 3 por nivel. Da algo de energía, y cada nivel abre más edificios y trae más cargueros propios, que llevan solos a tu planeta natal lo que sobra.",
  }),
  // Fase 4: ejército con calidad.
  academia: def({
    id: "academia", name: "Academia espacial", kind: "ciencia",
    baseCost: { ferrita: 1000, silicio: 2000, helio3: 500 }, costGrowth: 2, energyUse: 15,
    requires: { laboratorio: 2, hangar: 1 },
    description: "Forma oficiales que mandan las flotas y entrena tripulaciones. Cada nivel: un oficial más; entrena oficiales hasta el nivel de academia ÷ 2 (máx. 4) y pilotos hasta Experimentado.",
  }),
  fabrica_municion: def({
    id: "fabrica_municion", name: "Arsenal", kind: "municion",
    baseCost: { ferrita: 1500, silicio: 800, helio3: 400 }, costGrowth: 2, energyUse: 12,
    requires: { centro_defensa: 1 }, requiresTech: { quimica_municion: 1 },
    onlyOn: EVERYWHERE,
    moonMax: [2, 4, 6],
    description: "Repone solo el depósito de munición básica con ferrita y silicio (las flotas cargan de ahí al salir) y fabrica munición especial en su propia cola, que pide bienes intermedios: lingotes de titanio, circuitos básicos y polvo de neodimio. En una luna es más pequeño: la mitad de depósito.",
  }),
  astillero_orbital: def({
    id: "astillero_orbital", name: "Astillero orbital", kind: "astillero",
    baseCost: { ferrita: 40000, silicio: 25000, helio3: 10000 }, costGrowth: 2, energyUse: 40,
    requires: { astillero_mediano: 8 }, requiresTech: { materiales_compuestos: 4 },
    description: "Dique en órbita para naves grandes: cruceros de batalla, acorazados y bombarderos de línea.",
  }),
  dique_lunar: def({
    id: "dique_lunar", name: "Dique lunar", kind: "astillero",
    baseCost: { ferrita: 5000, silicio: 3000, helio3: 1000 }, costGrowth: 2, energyUse: 8,
    requires: { base_lunar: 1 }, onlyOn: ["luna"], moonMax: [3, 6, 10],
    description: "Muelle de atraque: las flotas pueden estacionarse en la luna, volver aquí de sus misiones y repostar hélix y munición de la luna. Nivel 2: repara cazas y fragatas. Nivel 4 en lunas medianas o grandes: también destructores y cruceros. Nivel 6 (muelle avanzado, lunas medianas o grandes): también naves grandes. No fabrica naves.",
  }),
  phalanx_lunar: def({
    id: "phalanx_lunar", name: "Red Phalanx lunar", kind: "ciencia",
    baseCost: { ferrita: 20000, silicio: 40000, helio3: 20000 }, costGrowth: 2, energyUse: 20,
    requires: { base_lunar: 2 }, requiresTech: { sensores: 3 }, onlyOn: ["luna"], moonMax: [3, 6, 10],
    description: "Vigila los sistemas a tantos saltos como su nivel (en esta galaxia). Las incursiones contra tus mundos bajo su cobertura se ven venir antes: +5 % del vuelo por nivel (con el tope de los Sensores, 55 %). Y ves las naves de los sucesos a su alcance sin mandar sondas.",
  }),
} as Record<BuildingId, BuildingDef>;

Object.assign(BUILDINGS, {
  // Fase 5: economía profunda.
  extractor_raros: def({
    id: "extractor_raros", name: "Extractor de recursos raros", kind: "mina",
    baseCost: { ferrita: 3000, silicio: 3000, helio3: 1000 }, costGrowth: 1.8, energyUse: 20,
    requiresTech: { mineria_profunda: 4 }, onlyOn: EVERYWHERE, moonMax: [4, 7, 10],
    description: "Saca iridio, xenón o cristal de plasma, según el cuerpo: volcánicos, metálicos y asteroides dan iridio; gigantes gaseosos y mundos helados, xenón. En un planeta templado no hay nada que sacar.",
  }),
  refineria: def({
    id: "refineria", name: "Refinería", kind: "industria",
    baseCost: { ferrita: 4000, silicio: 2500, helio3: 1000 }, costGrowth: 1.8, energyUse: 15,
    requires: { fabrica_robots: 2 }, requiresTech: { refinado: 1 }, onlyOn: ["planeta", "luna"], moonMax: [3, 5, 8],
    description: "Química de combustible: refina en hélix el helio-3 que tienes guardado en el tanque, y permite reprocesar defensas (las naves se desguazan en el Dique de reparaciones). Las aleaciones, los componentes, las placas y los imanes ya no salen de aquí: salen de la Fundición, la Laminadora, la Planta electromagnética y la Fábrica de componentes.",
  }),
  puerto_comercial: def({
    id: "puerto_comercial", name: "Puerto comercial", kind: "almacen",
    baseCost: { ferrita: 2000, silicio: 2000, helio3: 500 }, costGrowth: 1.8, energyUse: 5,
    requiresTech: { comercio: 1 }, onlyOn: ["planeta", "luna"], moonMax: [2, 4, 6],
    description: "Conecta el planeta con el mercado de su región: compra y vende al momento y deja órdenes de compra y venta. Cada nivel baja el impuesto un 0,3 %.",
  }),
  banco_baterias: def({
    id: "banco_baterias", name: "Banco de baterías", kind: "energia",
    baseCost: { ferrita: 2000, silicio: 3000, helio3: 500 }, costGrowth: 1.7, battery: 160,
    requires: { central_termica: 4 }, requiresTech: { ingenieria_energetica: 2 }, onlyOn: EVERYWHERE, moonMax: [3, 6, 10],
    description: "Central blindada donde se guardan las baterías que fabrica la Planta de baterías: cada nivel amplía el tope. Si las centrales se dañan o caen los satélites, el planeta gasta baterías y no pierde producción hasta vaciarlas.",
  }),
} satisfies Partial<Record<BuildingId, BuildingDef>>);

Object.assign(BUILDINGS, {
  // Búnkeres: lo guardado aquí no se lo lleva un saqueo, para poder reconstruir tras una derrota.
  bunker_ferrita: def({
    id: "bunker_ferrita", name: "Búnker de ferrita", kind: "almacen",
    baseCost: { ferrita: 2000, silicio: 1000, helio3: 0 }, costGrowth: 1.7, protects: { resource: "ferrita", factor: 4000 },
    requires: { almacen_ferrita: 2, centro_defensa: 1 }, onlyOn: EVERYWHERE, moonMax: [2, 4, 6],
    description: "Cámara blindada bajo tierra. La ferrita que cabe aquí no se la lleva un saqueo: es la reserva para reparar y reconstruir si pierdes el planeta.",
  }),
  bunker_silicio: def({
    id: "bunker_silicio", name: "Búnker de silicio", kind: "almacen",
    baseCost: { ferrita: 2000, silicio: 1500, helio3: 0 }, costGrowth: 1.7, protects: { resource: "silicio", factor: 3000 },
    requires: { almacen_silicio: 2, centro_defensa: 1 }, onlyOn: EVERYWHERE, moonMax: [2, 4, 6],
    description: "Silicio a salvo de saqueos y bombardeos, para levantar el planeta tras un ataque.",
  }),
  bunker_helio3: def({
    id: "bunker_helio3", name: "Búnker de helio-3", kind: "almacen",
    baseCost: { ferrita: 2500, silicio: 1500, helio3: 0 }, costGrowth: 1.7, protects: { resource: "helio3", factor: 1500 },
    requires: { tanque_helio3: 2, centro_defensa: 1 }, onlyOn: EVERYWHERE, moonMax: [2, 4, 6],
    description: "Depósito criogénico enterrado: el helio-3 que guarda no se lo llevan, y siempre queda materia prima para obras e investigación tras un saqueo.",
  }),
  planta_helix: def({
    id: "planta_helix", name: "Planta de hélix", kind: "industria",
    baseCost: { ferrita: 400, silicio: 200, helio3: 0 }, costGrowth: 1.5, energyUse: 10,
    requires: { extractor_helio3: 1 }, onlyOn: EVERYWHERE, moonMax: [5, 8, 12],
    description: "Refina helio-3 en hélix, el único combustible que queman las naves: 1,25 de helio-3 por unidad (menos con Catálisis de hélix). Tira del helio-3 recién extraído y, si lo activas, también del que tienes guardado en el tanque. Puedes bajar el ritmo para guardar helio-3 para obras. Se para cuando el Almacén de hélix está lleno.",
  }),
  deposito_helix: def({
    id: "deposito_helix", name: "Almacén de hélix", kind: "almacen",
    baseCost: { ferrita: 1000, silicio: 1000, helio3: 0 }, costGrowth: 2,
    requires: { planta_helix: 1 }, onlyOn: EVERYWHERE,
    description: "Tanques blindados y enterrados para el hélix refinado. Cada nivel amplía cuánto hélix cabe en el asentamiento; con el almacén lleno, la Planta de hélix se detiene.",
  }),
  // Fase 4: un almacén por categoría de bienes. Los tres comparten una sola
  // casilla (son naves del mismo complejo), como antes el Almacén de bienes.
  almacen_menas: def({
    id: "almacen_menas", name: "Almacén de menas", kind: "almacen",
    baseCost: { ferrita: 1500, silicio: 1000, helio3: 0 }, costGrowth: 2,
    requires: { almacen_ferrita: 1 }, onlyOn: EVERYWHERE, moonMax: [4, 7, 10],
    description: "Silos para las menas y los raros: cobre, titanita, neodimio, iridio, xenón y cristal de plasma. El tope es para todos juntos; al 100 %, el extractor de raros se para y no puedes mandar mineros a un cúmulo hasta hacer sitio. Lo que traen tus flotas o compras se guarda aunque se pase.",
  }),
  almacen_intermedios: def({
    id: "almacen_intermedios", name: "Almacén de intermedios", kind: "almacen",
    baseCost: { ferrita: 1500, silicio: 1200, helio3: 0 }, costGrowth: 2,
    requires: { almacen_ferrita: 1 }, onlyOn: EVERYWHERE, moonMax: [4, 7, 10],
    description: "Naves para lo que sale de la Fundición y la Planta electromagnética: lingotes, aleación bruta, polvo de neodimio, circuitos y celdas brutas. El tope es para todos juntos; al 100 %, las líneas que los fabrican se frenan hasta que la cadena gaste.",
  }),
  almacen_refinados: def({
    id: "almacen_refinados", name: "Almacén de refinados", kind: "almacen",
    baseCost: { ferrita: 1500, silicio: 1500, helio3: 0 }, costGrowth: 2,
    requires: { almacen_ferrita: 1 }, onlyOn: EVERYWHERE, moonMax: [4, 7, 10],
    description: "Naves climatizadas para los productos acabados: aleaciones, componentes, placas de titanio e imanes. El tope es para todos juntos; al 100 %, la Laminadora, la Fábrica de componentes y la línea de imanes se frenan.",
  }),
  cargador_celdas: def({
    id: "cargador_celdas", name: "Cargador de celdas", kind: "municion",
    baseCost: { ferrita: 1200, silicio: 1800, helio3: 300 }, costGrowth: 1.7,
    requires: { fabrica_municion: 1 }, requiresTech: { ingenieria_energetica: 1 }, onlyOn: EVERYWHERE, moonMax: [2, 4, 6],
    description: "Carga las celdas de energía del depósito de munición (la munición básica de láseres, plasma y armas iónicas) con energía de la red, al ritmo que elijas: gasta 2 de energía de la red y 3 de silicio por celda, solo mientras carga. No toca las baterías. Sin él, la armería de un planeta carga unas pocas por hora. Comparte casilla con el Arsenal.",
  }),
  boveda: def({
    id: "boveda", name: "Bóveda subterránea", kind: "almacen",
    baseCost: { ferrita: 3000, silicio: 2000, helio3: 500 }, costGrowth: 1.7,
    requires: { centro_defensa: 1, fabrica_robots: 2 }, onlyOn: EVERYWHERE, moonMax: [2, 4, 6],
    description: "Cámara blindada bajo la corteza. Lo que cabe en ella no se lo lleva un saqueo: repartes su capacidad entre refinados, intermedios, menas y energía (hélix y baterías). Además aparta una reserva de munición básica que solo pueden gastar las defensas. Los búnkeres siguen protegiendo la ferrita, el silicio y el helio-3.",
  }),
  planta_baterias: def({
    id: "planta_baterias", name: "Planta de baterías", kind: "energia",
    baseCost: { ferrita: 1500, silicio: 2500, helio3: 300 }, costGrowth: 1.6,
    requires: { central_termica: 2 }, requiresTech: { ingenieria_energetica: 1 }, onlyOn: EVERYWHERE, moonMax: [3, 6, 10],
    description: "Fabrica baterías con la energía que sobra (25 de energía y una celda bruta cada una; sin celdas, 4 de silicio) al ritmo que elijas. Se guardan en el Banco de baterías, se venden en el mercado y las llevan los transportes. Sin energía sobrante no carga.",
  }),
  embajada: def({
    id: "embajada", name: "Embajada", kind: "diplomacia",
    baseCost: { ferrita: 2000, silicio: 3000, helio3: 500 }, costGrowth: 1.8, energyUse: 15,
    requires: { laboratorio: 1 },
    description: "Casa de embajadores y traductores. Abre la Diplomacia con las civilizaciones vecinas: ver su actitud, declarar la guerra, firmar la paz, regalos y trueques de recursos por hora. Cada nivel da más trueques a la vez, más volumen y menos comisión; nivel 2 mejora la actitud de las no belicosas, 3 te deja ver su fuerza y sus planes, 4 permite pactos de no agresión y 6 alianzas. Sirve una para todo el imperio (cuenta la de mayor nivel).",
  }),
} satisfies Partial<Record<BuildingId, BuildingDef>>);

Object.assign(BUILDINGS, {
  // Fase 3 (industria): cada planta tiene varias líneas, cada una con su ritmo
  // de 0 a 100 %. El nivel acelera todas las líneas; cada línea encendida
  // gasta energía según su ritmo.
  fundicion: def({
    id: "fundicion", name: "Fundición", kind: "industria",
    baseCost: { ferrita: 3000, silicio: 1500, helio3: 500 }, costGrowth: 1.8, energyUse: 8,
    requires: { fabrica_robots: 2 }, requiresTech: { refinado: 1 }, onlyOn: ["planeta", "luna"], moonMax: [3, 5, 8],
    description: "Primera etapa de la industria: funde titanita en lingotes de titanio, mena de cobre en lingotes de cobre, y ferrita con silicio en aleación bruta. Cada línea con su ritmo.",
  }),
  laminadora: def({
    id: "laminadora", name: "Laminadora", kind: "industria",
    baseCost: { ferrita: 3500, silicio: 2000, helio3: 500 }, costGrowth: 1.8, energyUse: 8,
    requires: { fundicion: 1 }, requiresTech: { refinado: 1 }, onlyOn: ["planeta", "luna"], moonMax: [3, 5, 8],
    description: "Lamina la aleación bruta en aleaciones y, con lingotes de titanio y ferrita, en placas de titanio: el cuello de botella de las naves M, L y XL.",
  }),
  planta_electromagnetica: def({
    id: "planta_electromagnetica", name: "Planta electromagnética", kind: "industria",
    baseCost: { ferrita: 3000, silicio: 3500, helio3: 800 }, costGrowth: 1.8, energyUse: 8,
    requires: { fundicion: 1 }, requiresTech: { electronica: 2 }, onlyOn: ["planeta", "luna"], moonMax: [3, 5, 8],
    description: "Muele el neodimio en polvo y lo prensa en imanes; imprime circuitos básicos con silicio y lingotes de cobre; y moldea celdas brutas para la Planta de baterías.",
  }),
  fabrica_componentes: def({
    id: "fabrica_componentes", name: "Fábrica de componentes", kind: "industria",
    baseCost: { ferrita: 4000, silicio: 4000, helio3: 1500 }, costGrowth: 1.8, energyUse: 8,
    requires: { planta_electromagnetica: 2 }, requiresTech: { electronica: 3, refinado: 2 }, onlyOn: ["planeta", "luna"], moonMax: [3, 5, 8],
    description: "Monta componentes electrónicos con circuitos básicos y una pizca de xenón o iridio (o, peor, solo con circuitos): naves L y XL, munición guiada e investigación avanzada.",
  }),
} satisfies Partial<Record<BuildingId, BuildingDef>>);

Object.assign(BUILDINGS, {
  // Fase 5: el planeta natal como capital.
  alto_mando: def({
    id: "alto_mando", name: "Complejo de Alto Mando", kind: "ciencia",
    baseCost: { ferrita: 300, silicio: 200, helio3: 0 }, costGrowth: 1.8, energyUse: 12,
    onlyCapital: true,
    description: "El corazón del imperio, solo en la capital: cada nivel es una nueva era. Lo primero que se construye; sin él no hay laboratorio ni astilleros. Cada era pide hitos (minas, colonias, lunas, tecnologías), cuesta mucho y tarda horas reales (los robots no lo aceleran). Marca el tope de nivel de edificios (5 + 3 por era) y de tecnologías (2 + 2 por era), qué naves puedes fabricar, tu rango y tu capacidad de mando: 10 puntos y 4 más por nivel (colonia 3, luna 1, puesto avanzado 0,5). Con nivel 8 deja fabricar naves capitales en colonias con Astillero orbital 8, a coste ×4.",
  }),
  astillero_capital: def({
    id: "astillero_capital", name: "Astillero Capital", kind: "astillero",
    baseCost: { ferrita: 60000, silicio: 40000, helio3: 20000 }, costGrowth: 2, energyUse: 45,
    requires: { astillero_orbital: 4 }, requiresTech: { aleaciones_avanzadas: 5 }, onlyCapital: true,
    description: "Gradas gigantes en órbita de la capital: imprescindible para las naves XL (dreadnought, portanaves, titán, nodrizas y carguero colosal), que salen de la cola del Astillero orbital. Cada nivel acelera esas naves. Sin él, solo una colonia con Astillero orbital 8 y la capital con Alto Mando 8 las fabrica, a coste ×4.",
  }),
  extractor_menas: def({
    id: "extractor_menas", name: "Extractor de menas", kind: "mina",
    baseCost: { ferrita: 2500, silicio: 1500, helio3: 500 }, costGrowth: 1.7, energyUse: 15,
    requires: { mina_ferrita: 6 }, requiresTech: { mineria_espacial: 2 },
    description: "Perfora la corteza de los planetas de bioma férrico, silíceo o equilibrado y saca un poco de mena (titanita, cobre o neodimio, según el bioma) a ritmo bajo. Se para con el Almacén de menas lleno. Los cúmulos de asteroides siguen siendo la fuente grande.",
  }),
} satisfies Partial<Record<BuildingId, BuildingDef>>);

Object.assign(BUILDINGS, {
  // Puestos avanzados: vigilancia del espacio profundo y muelle de carga.
  antena_espacio: def({
    id: "antena_espacio", name: "Antena de espacio profundo", kind: "ciencia",
    baseCost: { ferrita: 3000, silicio: 5000, helio3: 1500 }, costGrowth: 1.8, energyUse: 12,
    requiresTech: { sensores: 1 }, onlyOn: ["puesto"],
    description: "Solo en puestos avanzados. Vigila los sistemas a tantos saltos como su nivel (en esta galaxia). Las flotas que salen de esa zona contra cualquiera de tus asentamientos se detectan antes: +5 % del vuelo por nivel (con el tope de los Sensores, 55 %). Los nidos piratas a su alcance dejan de estar ocultos.",
  }),
  muelle_atraque: def({
    id: "muelle_atraque", name: "Muelle de atraque", kind: "astillero",
    baseCost: { ferrita: 2000, silicio: 1500, helio3: 500 }, costGrowth: 1.8, energyUse: 5,
    onlyOn: ["puesto"],
    description: "Solo en puestos avanzados. Atraque para flotas: tus naves pueden tener base aquí, volver aquí de sus misiones y salir en rutas logísticas hacia la capital o tus colonias. No fabrica ni repara naves.",
  }),
} satisfies Partial<Record<BuildingId, BuildingDef>>);

Object.assign(BUILDINGS, {
  // Dique de reparaciones: ver data/production.ts (REPAIR_DOCK) para plazas y tiempos.
  dique_reparacion: def({
    id: "dique_reparacion", name: "Dique de reparaciones", kind: "astillero",
    baseCost: { ferrita: 2000, silicio: 1200, helio3: 400 }, costGrowth: 2, energyUse: 15,
    requires: { hangar: 2 }, requiresTech: { ingenieria_estructural: 2 },
    description: "Repara y desguaza naves y cazas sin ocupar los astilleros. Trabaja en varias a la vez: tiene 3 plazas y una más por nivel. Un caza ocupa 1, una nave ligera 2, una mediana 3, una grande 6 y una capital 12. Cada nivel también acelera el trabajo.",
  }),
} satisfies Partial<Record<BuildingId, BuildingDef>>);

Object.assign(BUILDINGS, {
  // Centros principales: ver data/centers.ts para lo que abren y sus cargueros.
  centro_colonial: def({
    id: "centro_colonial", name: "Centro colonial", kind: "industria",
    baseCost: { ferrita: 1500, silicio: 1500, helio3: 300 }, costGrowth: 2.2, energyOut: 20, notCapital: true,
    description: "El centro principal de la colonia y lo primero que se construye. No ocupa casilla. Da algo de energía, y cada nivel abre más edificios y trae más cargueros propios, que llevan solos a tu planeta natal lo que sobra.",
  }),
  centro_avanzada: def({
    id: "centro_avanzada", name: "Centro de avanzada", kind: "industria",
    baseCost: { ferrita: 1500, silicio: 1500, helio3: 300 }, costGrowth: 2.2, energyOut: 20, onlyOn: ["puesto"],
    description: "El centro principal del puesto avanzado y lo primero que se construye. No ocupa casilla. Da algo de energía, y cada nivel abre más edificios y trae más cargueros propios, que llevan solos a tu planeta natal lo que se extrae.",
  }),
} satisfies Partial<Record<BuildingId, BuildingDef>>);

export const BUILDING_IDS = Object.keys(BUILDINGS) as BuildingId[];

/** Producción mínima del planeta (por hora), sin minas ni energía. */
export const PASSIVE_PRODUCTION: Resources = { ferrita: 30, silicio: 15, helio3: 0 };
/** Capacidad base de cada almacén. */
export const BASE_STORAGE = 10_000;
/** Horas de obra: (Fe + Si) / (2500 · max(4 − N/2, 1) · (1 + robots)), como en OGame. */
export const BUILD_TIME_DIVISOR = 2500;
/** Las minas producen un 25 % más que en OGame (como la clase Recolector). */
export const MINE_BONUS = 1.25;
/** Casillas de un planeta natal (todos empiezan igual). */
export const HOME_FIELDS = 163;
/** Créditos iniciales. */
export const START_CREDITS = 1000;
/** Tamaño máximo de la cola de construcción de un planeta. */
export const MAX_QUEUE = 5;
