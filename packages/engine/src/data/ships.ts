import type { DamageType, ShieldType } from "./damage";

/**
 * Clases de nave para la fase 0. Valores de equilibrio iniciales: se ajustan
 * con el simulador (npm run sim:combate). Escala realista: las naves de línea
 * se cuentan una a una y los cazas van en escuadrones.
 */
export interface Weapon {
  name: string;
  damage: number; // daño por disparo
  shots: number; // disparos por ronda
  type: DamageType;
  /** Radio de explosión (solo explosivo): contra firmas menores el daño se reduce. */
  explosionSize?: number;
  /** Disparo encadenado: contra estas etiquetas, prob. de volver a disparar = 1 - 1/r. */
  rapidFire?: Partial<Record<ShipTag, number>>;
  /** Etiquetas preferidas al elegir objetivo (peso ×3). */
  prefers?: ShipTag[];
  /**
   * Multiplicador de daño según el objetivo (variantes y bombarderos). Si el
   * objetivo tiene varias etiquetas de la lista, vale la mayor.
   */
  vsTags?: Partial<Record<ShipTag, number>>;
  /** Solo dispara en la ronda 1 (minas de contacto). */
  round1Only?: boolean;
  /** Tamaño S, M o L (si falta, se deduce del nombre). */
  size?: "S" | "M" | "L";
  /** Penetración de blindaje (mm equivalentes). Si falta, sale del calibre o de la familia y el tamaño (penOf). */
  pen?: number;
  /** Solo puede disparar a blancos con alguna de estas etiquetas (las bombas, solo a defensas). */
  onlyTags?: ShipTag[];
}

/** Motor: decide qué tecnología de propulsión acelera la nave. */
export type Drive = "combustion" | "fusion" | "plasma";

export type ShipTag = "caza" | "ligera" | "media" | "grande" | "capital" | "apoyo" | "defensa";

export interface ShipClass {
  id: string;
  name: string;
  tags: ShipTag[];
  /** Puntos de tamaño (frente y límite de mando). Un caza suelto vale 1/10: un escuadrón de 10 = 1. */
  sizePoints: number;
  /** Firma: tamaño físico para el daño explosivo. */
  signature: number;
  hull: number;
  shield: number;
  shieldType: ShieldType;
  speed: number;
  weapons: Weapon[];
  /** Coste en Ferrita, Silicio y Helio-3 (para escombros y reparación). */
  cost: { ferrita: number; silicio: number; helio3: number };
  /** Días de víveres de la propia nave. Sin uso por ahora: las tripulaciones aún no gastan víveres. */
  supplyDays: number;
  /** Combate en la línea (false: naves de apoyo en retaguardia). */
  combatant: boolean;
  /** Bodega: recursos que puede llevar. */
  cargo?: number;
  /** Helio-3 que gasta por cada 1.000 unidades de distancia. */
  fuel?: number;
  /** Defensa fija: no viaja, no huye y no deja escombros. */
  immobile?: boolean;
  /** Energía que consume cada unidad instalada (defensas). */
  energyUse?: number;
  /** Energía que produce cada unidad (satélite solar). */
  energyOut?: number;
  /** Motor (por defecto, combustión). */
  drive?: Drive;
  /** Precisión extra (alcance largo, sensores mejores). */
  accuracy?: number;
  /** Variante de una clase de línea: id de la clase base. */
  variantOf?: string;
  /**
   * Fase 8B: tipo retirado (ya no se fabrica). Se conserva solo para leer
   * informes antiguos; las naves que había se repartieron entre los tipos nuevos.
   */
  retired?: boolean;
  /** Plazas de hangar para cazas (si no, `HANGAR` o la base). */
  hangar?: number;
  /** Variante: nombre corto (Lince, Muralla…) y en qué se distingue. */
  variant?: { name: string; emphasis: string; changes: string };
  /** Defensas: dónde se instala. */
  section?: "planetaria" | "orbital" | "espacial";
  /**
   * Nave minera: mena que extrae por hora (a x1) y bodega de mena. Lleva
   * torretas contra cazas, pero cuenta como nave de apoyo en la flota.
   */
  mining?: { rate: number; hold: number; rare?: number; focus?: "ferrita" | "silicio" | "helio3" };
  /** Clase de casco S, M, L o XL (si no, se deduce de sus etiquetas). */
  hullClass?: HullClass;
  /**
   * Blindaje (mm equivalentes). Un arma cuya penetración no llega apenas hace
   * daño al casco: cien cañones de 20 mm no le hacen cosquillas a un crucero
   * pesado. Si falta, sale de su tamaño (armorOf).
   */
  armor?: number;
  /** Nave civil armada: lleva armas pero cuenta como nave de apoyo. */
  civil?: boolean;
  /**
   * Nave logística: munición de reserva para toda la flota (por línea) y hélix
   * en sus tanques. Solo eso: nada de mena ni víveres. Las S y M llevan una cosa
   * (naves de munición o cisternas); desde la L también las hay de ambas.
   */
  logistics?: { ammo?: { proyectil?: number; misil?: number; celda?: number }; fuel?: number };
  /**
   * Bodegas separadas de los transportes grandes (L y XL), en volumen: hélix y
   * munición, aparte de la bodega de carga (`cargo`). Las naves de suministro
   * llevan el hélix y la munición de `logistics`; los demás transportes solo
   * llevan mena y materiales.
   */
  holds?: { combustible?: number; municion?: number };
  /**
   * Nave de reparación: casco que reparan sus drones en las naves aliadas cada
   * ronda y escudo extra que proyecta sobre las de primera línea (hasta +50 %).
   */
  repair?: { hull?: number; shield?: number };
  /**
   * Fase 8: guerra electrónica. Cada número es la potencia de la nave: los
   * puntos de tamaño enemigo que puede cubrir ella sola. Varias del mismo tipo
   * suman potencia, pero la cobertura crece cada vez más despacio (nunca toda
   * una flota grande). `paint` pinta blancos, `ecm` interfiere el control de
   * tiro y `web` sujeta naves para que no puedan saltar. `interdict`: además
   * acierta más a las naves de guerra electrónica enemigas.
   */
  ewar?: { paint?: number; ecm?: number; web?: number; interdict?: boolean };
}

export type HullClass = "S" | "M" | "L" | "XL";

/** Clase de casco de una nave: la suya o la de sus etiquetas. */
export function hullClassOf(c: ShipClass): HullClass {
  if (c.hullClass) return c.hullClass;
  if (c.tags.includes("capital")) return "XL";
  if (c.tags.includes("grande")) return "L";
  if (c.tags.includes("media")) return "M";
  return "S";
}

/**
 * Hélix de maniobra en combate por clase (multiplica `COMBAT.fuelPerRound`):
 * los cazas queman postcombustión, las fragatas maniobran mucho; una nave
 * grande apenas corrige rumbo, así que pelear le cuesta menos que el viaje.
 */
export const COMBAT_BURN: Record<"caza" | HullClass, number> = { caza: 1.6, S: 1, M: 0.4, L: 0.2, XL: 0.12 };
export const combatBurnOf = (c: ShipClass): number => (c.tags.includes("caza") ? COMBAT_BURN.caza : COMBAT_BURN[hullClassOf(c)]);

const ship = (s: ShipClass) => s;

export const SHIP_CLASSES: Record<string, ShipClass> = {
  caza_ligero: ship({
    id: "caza_ligero", name: "Caza ligero", tags: ["caza", "ligera"], sizePoints: 0.1, signature: 1,
    hull: 40, shield: 8, shieldType: "deflector", speed: 12500,
    weapons: [{ name: "Cañón 20 mm", size: "S", damage: 6, shots: 4, type: "cinetico", prefers: ["caza", "apoyo"] }],
    cost: { ferrita: 3000, silicio: 1000, helio3: 0 }, supplyDays: 2, combatant: true, cargo: 100, fuel: 8,
  }),
  interceptor: ship({
    id: "interceptor", name: "Interceptor", tags: ["caza", "ligera"], sizePoints: 0.1, signature: 1,
    hull: 45, shield: 10, shieldType: "deflector", speed: 16000,
    weapons: [{ name: "Cañón 20 mm", size: "S", damage: 5.5, shots: 6, type: "cinetico", prefers: ["caza", "apoyo"], rapidFire: { caza: 2, apoyo: 3 } }],
    cost: { ferrita: 4000, silicio: 1500, helio3: 200 }, supplyDays: 2, combatant: true, cargo: 80, fuel: 10,
  }),
  caza_bombardero: ship({
    id: "caza_bombardero", name: "Caza-bombardero", tags: ["caza", "ligera"], sizePoints: 0.1, signature: 1.5,
    hull: 55, shield: 10, shieldType: "deflector", speed: 10000,
    weapons: [
      { name: "Cañón 20 mm", size: "S", damage: 5, shots: 3, type: "cinetico", prefers: ["caza"] },
      // Solo contra defensas: bombas guiadas que caen sobre la órbita y la superficie.
      { name: "Bombas guiadas", size: "M", damage: 70, shots: 3, type: "explosivo", explosionSize: 2, prefers: ["defensa"], onlyTags: ["defensa"] },
      // Fase 8: el contra de las capitales. Torpedo ligero que se suelta a quemarropa sobre firmas grandes (la antiaérea y la defensa de punto lo frenan).
      { name: "Torpedo ligero", size: "M", damage: 150, shots: 1, type: "explosivo", explosionSize: 10, prefers: ["capital", "grande"], onlyTags: ["grande", "capital"] },
    ],
    cost: { ferrita: 5000, silicio: 2500, helio3: 500 }, supplyDays: 2, combatant: true, cargo: 120, fuel: 14,
  }),
  fragata: ship({
    id: "fragata", name: "Fragata", tags: ["ligera"], sizePoints: 1, signature: 3,
    hull: 600, shield: 60, shieldType: "deflector", speed: 10000,
    weapons: [
      { name: "Cañón 120 mm", size: "M", damage: 55, shots: 2, type: "cinetico" },
      { name: "Cañón 30 mm", size: "S", damage: 10, shots: 6, type: "cinetico", prefers: ["caza", "ligera"] },
      { name: "Lanzamisiles ligero", size: "S", damage: 25, shots: 2, type: "explosivo", explosionSize: 4, prefers: ["ligera"] },
    ],
    cost: { ferrita: 12000, silicio: 5000, helio3: 1000 }, supplyDays: 5, combatant: true, cargo: 1500, fuel: 40,
  }),
  fragata_escolta: ship({
    id: "fragata_escolta", name: "Fragata de escolta", tags: ["ligera"], sizePoints: 1, signature: 3,
    hull: 650, shield: 70, shieldType: "reactivo", speed: 10000,
    weapons: [
      { name: "Cañón rotativo 20 mm", size: "S", damage: 15, shots: 8, type: "cinetico", prefers: ["caza"], rapidFire: { caza: 3 } },
      { name: "Cañón 76 mm", size: "M", damage: 20, shots: 2, type: "cinetico" },
      { name: "Micromisiles", size: "S", damage: 10, shots: 2, type: "explosivo", explosionSize: 1, prefers: ["caza"] },
    ],
    cost: { ferrita: 13000, silicio: 6000, helio3: 1000 }, supplyDays: 5, combatant: true, cargo: 1500, fuel: 40,
  }),
  destructor: ship({
    // Fase 8B: el destructor de combate. Caza fragatas y otros destructores y aún muerde a los cruceros;
    // los cazas son cosa de la fragata de escolta (solo lleva antiaérea para defenderse).
    id: "destructor", name: "Destructor de escolta", tags: ["media"], sizePoints: 2, signature: 5,
    hull: 1400, shield: 140, shieldType: "deflector", speed: 9000,
    weapons: [
      { name: "Láser medio", size: "M", damage: 90, shots: 4, type: "termico", prefers: ["ligera", "media"], rapidFire: { ligera: 2 } },
      { name: "Lanzamisiles ligero", size: "S", damage: 46, shots: 4, type: "explosivo", explosionSize: 4, prefers: ["ligera", "media"] },
      { name: "Lanzatorpedos", size: "M", damage: 120, shots: 1, type: "explosivo", explosionSize: 8, prefers: ["media", "grande"] },
      { name: "Cañón rotativo 20 mm", size: "S", damage: 8, shots: 8, type: "cinetico", prefers: ["caza"], rapidFire: { caza: 3 } },
    ],
    cost: { ferrita: 30000, silicio: 15000, helio3: 3000 }, supplyDays: 8, combatant: true, cargo: 2500, fuel: 90, drive: "fusion",
  }),
  crucero: ship({
    id: "crucero", name: "Crucero", tags: ["media"], sizePoints: 3, signature: 8,
    hull: 2600, shield: 260, shieldType: "disipador", speed: 8000,
    weapons: [
      { name: "Láser pesado", size: "L", damage: 160, shots: 4, type: "termico", prefers: ["media"], rapidFire: { ligera: 2 } },
      { name: "Cañón 120 mm", size: "M", damage: 50, shots: 8, type: "cinetico" },
      { name: "Lanzamisiles", size: "M", damage: 52, shots: 4, type: "explosivo", explosionSize: 6 },
      { name: "Cañón rotativo 20 mm", size: "S", damage: 10, shots: 20, type: "cinetico", prefers: ["caza"], rapidFire: { caza: 2 } },
    ],
    cost: { ferrita: 60000, silicio: 30000, helio3: 8000 }, supplyDays: 10, combatant: true, cargo: 5000, fuel: 180, drive: "fusion",
  }),
  crucero_batalla: ship({
    id: "crucero_batalla", name: "Crucero de batalla", tags: ["grande"], sizePoints: 4, signature: 10,
    hull: 3600, shield: 400, shieldType: "reactivo", speed: 8500,
    weapons: [
      { name: "Cañón de riel pesado", size: "L", damage: 230, shots: 6, type: "cinetico", prefers: ["media", "grande"], rapidFire: { media: 2 } },
      { name: "Cañón 120 mm", size: "M", damage: 45, shots: 10, type: "cinetico" },
      { name: "Cañón rotativo 20 mm", size: "S", damage: 11, shots: 24, type: "cinetico", prefers: ["caza"], rapidFire: { caza: 2 } },
    ],
    cost: { ferrita: 100000, silicio: 50000, helio3: 15000 }, supplyDays: 12, combatant: true, cargo: 8000, fuel: 300, drive: "plasma",
  }),
  acorazado: ship({
    id: "acorazado", name: "Acorazado", tags: ["grande"], sizePoints: 6, signature: 14,
    hull: 6500, shield: 650, shieldType: "deflector", speed: 6500,
    weapons: [
      { name: "Cañón de plasma pesado", size: "L", damage: 280, shots: 8, type: "termico", prefers: ["grande", "media"] },
      { name: "Láser medio", size: "M", damage: 60, shots: 12, type: "termico", prefers: ["ligera", "media"] },
      { name: "Cañón rotativo 20 mm", size: "S", damage: 8, shots: 16, type: "cinetico", prefers: ["caza"], rapidFire: { caza: 3 } },
      { name: "Lanzamisiles", size: "M", damage: 50, shots: 4, type: "explosivo", explosionSize: 6 },
    ],
    cost: { ferrita: 180000, silicio: 90000, helio3: 30000 }, supplyDays: 15, combatant: true, cargo: 12000, fuel: 500, drive: "plasma",
  }),
  nave_suministro: ship({
    id: "nave_suministro", name: "Nave de munición ligera", tags: ["apoyo"], sizePoints: 0, signature: 4,
    hull: 900, shield: 60, shieldType: "deflector", speed: 9000,
    weapons: [], cost: { ferrita: 8000, silicio: 6000, helio3: 1000 }, supplyDays: 30, combatant: false, cargo: 0, fuel: 60,
    logistics: { ammo: { proyectil: 3000, misil: 300, celda: 1200 } },
  }),
  cisterna_ligera: ship({
    id: "cisterna_ligera", name: "Cisterna ligera", tags: ["apoyo"], sizePoints: 0, signature: 4,
    hull: 800, shield: 50, shieldType: "deflector", speed: 9500,
    weapons: [], cost: { ferrita: 6000, silicio: 4000, helio3: 1000 }, supplyDays: 20, combatant: false, cargo: 0, fuel: 30,
    logistics: { fuel: 8000 },
  }),
  sonda: ship({
    id: "sonda", name: "Sonda de espionaje", tags: ["apoyo"], sizePoints: 0, signature: 0.5,
    hull: 10, shield: 0, shieldType: "deflector", speed: 100000,
    weapons: [], cost: { ferrita: 0, silicio: 1000, helio3: 0 }, supplyDays: 1, combatant: false, cargo: 5, fuel: 1,
  }),
  sonda_minera: ship({
    id: "sonda_minera", name: "Sonda minera", tags: ["apoyo"], sizePoints: 0, signature: 0.6,
    hull: 20, shield: 0, shieldType: "deflector", speed: 60000,
    weapons: [], cost: { ferrita: 400, silicio: 1200, helio3: 100 }, supplyDays: 1, combatant: false, cargo: 0, fuel: 2,
  }),
  carguero_ligero: ship({
    id: "carguero_ligero", name: "Carguero ligero", tags: ["apoyo"], sizePoints: 0, signature: 3,
    hull: 400, shield: 10, shieldType: "deflector", speed: 7500,
    weapons: [], cost: { ferrita: 2000, silicio: 2000, helio3: 0 }, supplyDays: 5, combatant: false, cargo: 5000, fuel: 10,
  }),
  reciclador: ship({
    id: "reciclador", name: "Reciclador", tags: ["apoyo"], hullClass: "M", sizePoints: 0, signature: 5,
    hull: 1600, shield: 10, shieldType: "deflector", speed: 3000,
    weapons: [], cost: { ferrita: 10000, silicio: 6000, helio3: 2000 }, supplyDays: 10, combatant: false, cargo: 20000, fuel: 120,
  }),
  // Expansión (fase 3).
  colonizadora: ship({
    id: "colonizadora", name: "Nave colonizadora", tags: ["apoyo"], hullClass: "L", sizePoints: 0, signature: 6,
    hull: 3000, shield: 100, shieldType: "deflector", speed: 2500,
    weapons: [], cost: { ferrita: 10000, silicio: 20000, helio3: 10000 }, supplyDays: 30, combatant: false, cargo: 7500, fuel: 120,
  }),
  // Puestos avanzados: nave pequeña y barata que monta el puesto y se queda allí.
  nave_avanzada: ship({
    id: "nave_avanzada", name: "Nave de avanzada", tags: ["apoyo"], hullClass: "M", sizePoints: 0, signature: 4,
    hull: 1500, shield: 50, shieldType: "deflector", speed: 3000,
    weapons: [], cost: { ferrita: 4000, silicio: 6000, helio3: 2000 }, supplyDays: 20, combatant: false, cargo: 3000, fuel: 80,
  }),
  terraformadora: ship({
    id: "terraformadora", name: "Nave terraformadora", tags: ["apoyo"], hullClass: "L", sizePoints: 0, signature: 7,
    hull: 4000, shield: 150, shieldType: "deflector", speed: 2000,
    weapons: [], cost: { ferrita: 20000, silicio: 30000, helio3: 15000 }, supplyDays: 60, combatant: false, cargo: 0, fuel: 150,
  }),
  // Minería espacial: extraen mena de cuerpos sin colonizarlos.
  nave_minera: ship({
    id: "nave_minera", name: "Nave minera", tags: ["apoyo", "ligera"], sizePoints: 0.5, signature: 4,
    hull: 900, shield: 40, shieldType: "deflector", speed: 6000,
    weapons: [{ name: "Torreta 20 mm", size: "S", damage: 10, shots: 4, type: "cinetico", prefers: ["caza"] }],
    cost: { ferrita: 6000, silicio: 3000, helio3: 500 }, supplyDays: 10, combatant: true, cargo: 0, fuel: 30,
    mining: { rate: 1500, hold: 5000 },
  }),
  barcaza_minera: ship({
    id: "barcaza_minera", name: "Barcaza minera", tags: ["apoyo", "media"], sizePoints: 1.5, signature: 9,
    hull: 4000, shield: 150, shieldType: "reactivo", speed: 4000,
    weapons: [{ name: "Torreta 20 mm", size: "S", damage: 13.5, shots: 8, type: "cinetico", prefers: ["caza"], rapidFire: { caza: 2 } }],
    cost: { ferrita: 30000, silicio: 15000, helio3: 4000 }, supplyDays: 20, combatant: true, cargo: 0, fuel: 110, drive: "fusion",
    mining: { rate: 6000, hold: 25000 },
  }),
  // Fase 5: naves civiles completas (documento: "Naves civiles").
  carguero_pesado: ship({
    id: "carguero_pesado", name: "Carguero pesado", tags: ["apoyo"], hullClass: "L", sizePoints: 0, signature: 6,
    hull: 1500, shield: 25, shieldType: "deflector", speed: 7500, drive: "fusion",
    weapons: [], cost: { ferrita: 6000, silicio: 6000, helio3: 0 }, supplyDays: 10, combatant: false, cargo: 33000, holds: { municion: 8000 }, fuel: 50,
  }),
  transporte_rapido: ship({
    id: "transporte_rapido", name: "Transporte rápido", tags: ["apoyo"], sizePoints: 0, signature: 2,
    hull: 500, shield: 40, shieldType: "deflector", speed: 22000, drive: "plasma",
    weapons: [], cost: { ferrita: 5000, silicio: 5000, helio3: 1500 }, supplyDays: 5, combatant: false, cargo: 3000, fuel: 30,
  }),
  transporte_blindado: ship({
    id: "transporte_blindado", name: "Transporte blindado", tags: ["apoyo"], hullClass: "M", sizePoints: 0, signature: 7,
    hull: 6000, shield: 450, shieldType: "reactivo", speed: 8000, drive: "fusion",
    weapons: [], cost: { ferrita: 20000, silicio: 12000, helio3: 3000 }, supplyDays: 15, combatant: false, cargo: 12000, fuel: 80,
  }),
  granelero: ship({
    id: "granelero", name: "Granelero", tags: ["apoyo"], hullClass: "L", sizePoints: 0, signature: 16,
    hull: 8000, shield: 100, shieldType: "deflector", speed: 4000, drive: "fusion",
    weapons: [], cost: { ferrita: 40000, silicio: 20000, helio3: 5000 }, supplyDays: 20, combatant: false, cargo: 100000, holds: { municion: 20000 }, fuel: 200,
  }),
  dron_minero: ship({
    id: "dron_minero", name: "Dron minero", tags: ["apoyo"], sizePoints: 0, signature: 1,
    hull: 250, shield: 5, shieldType: "deflector", speed: 5000,
    weapons: [], cost: { ferrita: 2000, silicio: 1500, helio3: 0 }, supplyDays: 3, combatant: false, cargo: 0, fuel: 8,
    mining: { rate: 500, hold: 1500 },
  }),
  minero_profundidad: ship({
    id: "minero_profundidad", name: "Minero de profundidad", tags: ["apoyo", "media"], sizePoints: 1, signature: 7,
    hull: 2200, shield: 90, shieldType: "reactivo", speed: 5000, drive: "fusion",
    weapons: [{ name: "Torreta 20 mm", size: "S", damage: 12, shots: 4, type: "cinetico", prefers: ["caza"] }],
    cost: { ferrita: 15000, silicio: 10000, helio3: 3000 }, supplyDays: 15, combatant: true, cargo: 0, fuel: 70,
    mining: { rate: 1200, hold: 4000, rare: 0.05 },
  }),
  // Satélite solar (astillero pequeño): da energía, no sale del planeta y no combate.
  // Está expuesto en órbita: cada ataque al planeta destruye una parte, aunque ganes.
  satelite_solar: ship({
    id: "satelite_solar", name: "Satélite solar", tags: ["apoyo"], sizePoints: 0, signature: 2,
    hull: 200, shield: 1, shieldType: "deflector", speed: 0,
    weapons: [], cost: { ferrita: 0, silicio: 2000, helio3: 500 }, supplyDays: 0, combatant: false, immobile: true, energyOut: 30,
  }),
  // Defensas ligeras (Centro de defensa). Fijas: combaten en la órbita del planeta.
  centinela: ship({
    id: "centinela", name: "Centinela (cañón 40 mm)", tags: ["defensa", "ligera"], sizePoints: 0.5, signature: 2,
    hull: 260, shield: 25, shieldType: "deflector", speed: 0,
    weapons: [{ name: "Cañón 40 mm", size: "S", damage: 35, shots: 2, type: "cinetico" }],
    cost: { ferrita: 2000, silicio: 0, helio3: 0 }, supplyDays: 0, combatant: true, immobile: true, energyUse: 1, section: "planetaria",
  }),
  enjambre: ship({
    id: "enjambre", name: "Enjambre (cañones rotativos)", tags: ["defensa", "ligera"], sizePoints: 0.5, signature: 2,
    hull: 220, shield: 30, shieldType: "reactivo", speed: 0,
    weapons: [{ name: "Cañón rotativo 20 mm", size: "S", damage: 18, shots: 5, type: "cinetico", prefers: ["caza"], rapidFire: { caza: 3 } }],
    cost: { ferrita: 1500, silicio: 500, helio3: 0 }, supplyDays: 0, combatant: true, immobile: true, energyUse: 1, section: "planetaria",
  }),
  avispa: ship({
    id: "avispa", name: "Avispa (lanzamisiles)", tags: ["defensa", "ligera"], sizePoints: 0.5, signature: 2,
    hull: 300, shield: 40, shieldType: "deflector", speed: 0,
    weapons: [{ name: "Misiles ligeros", size: "S", damage: 120, shots: 2, type: "explosivo", explosionSize: 4, prefers: ["ligera", "media"] }],
    cost: { ferrita: 3000, silicio: 1000, helio3: 0 }, supplyDays: 0, combatant: true, immobile: true, energyUse: 2, section: "planetaria",
  }),
};

// ───────────── Fase 4: naves de línea nuevas, variantes y todas las defensas ─────────────

Object.assign(SHIP_CLASSES, {
  crucero_pesado: ship({
    id: "crucero_pesado", name: "Crucero pesado", tags: ["media"], sizePoints: 3, signature: 9,
    hull: 3200, shield: 300, shieldType: "reactivo", speed: 7500,
    weapons: [
      { name: "Cañón de riel", size: "L", damage: 200, shots: 4, type: "cinetico", prefers: ["media", "grande"] },
      { name: "Cañón de riel medio", size: "M", damage: 50, shots: 8, type: "cinetico", prefers: ["media"] },
      { name: "Cañón 30 mm", size: "S", damage: 10, shots: 20, type: "cinetico", prefers: ["caza", "ligera"] },
    ],
    cost: { ferrita: 80000, silicio: 40000, helio3: 12000 }, supplyDays: 10, combatant: true, cargo: 4000, fuel: 220, drive: "fusion", accuracy: 0.05,
  }),
  bombardero_linea: ship({
    id: "bombardero_linea", name: "Bombardero de línea", tags: ["grande"], sizePoints: 6, signature: 14,
    hull: 5500, shield: 500, shieldType: "deflector", speed: 5500,
    weapons: [
      // Muchas bahías de bombas, solo contra defensas (órbita y superficie), y su propia antiaérea.
      { name: "Bombas orbitales", size: "M", damage: 200, shots: 24, type: "explosivo", explosionSize: 2, prefers: ["defensa"], onlyTags: ["defensa"] },
      { name: "Cañón rotativo 20 mm", size: "S", damage: 8, shots: 16, type: "cinetico", prefers: ["caza"], rapidFire: { caza: 2 } },
      { name: "Láser de pulso ligero", size: "S", damage: 14, shots: 6, type: "termico", prefers: ["caza", "ligera"] },
    ],
    cost: { ferrita: 140000, silicio: 80000, helio3: 30000 }, supplyDays: 15, combatant: true, cargo: 10000, fuel: 450, drive: "plasma",
  }),
  // Capitales XL (astillero orbital avanzado).
  dreadnought: ship({
    id: "dreadnought", name: "Dreadnought", tags: ["capital"], sizePoints: 12, signature: 24,
    hull: 22000, shield: 2200, shieldType: "deflector", speed: 4500,
    weapons: [
      { name: "Cañón de riel pesado", size: "L", damage: 260, shots: 17, type: "cinetico", prefers: ["grande", "capital"], rapidFire: { media: 2 } },
      { name: "Lanzatorpedos pesado", size: "L", damage: 350, shots: 6, type: "explosivo", explosionSize: 14, prefers: ["grande", "capital"] },
      { name: "Cañón 120 mm", size: "M", damage: 45, shots: 20, type: "cinetico" },
      // Fase 8: poca antiaérea propia: las capitales necesitan escoltas.
      { name: "Cañón rotativo 20 mm", size: "S", damage: 9, shots: 20, type: "cinetico", prefers: ["caza"], rapidFire: { caza: 3 } },
    ],
    cost: { ferrita: 420000, silicio: 210000, helio3: 70000 }, supplyDays: 20, combatant: true, cargo: 20000, fuel: 900, drive: "plasma",
  }),
  portanaves: ship({
    id: "portanaves", name: "Portanaves", tags: ["capital"], sizePoints: 10, signature: 22,
    hull: 16000, shield: 1600, shieldType: "deflector", speed: 5000,
    weapons: [
      { name: "Ala de drones de combate", size: "S", damage: 12, shots: 96, type: "cinetico", prefers: ["caza", "ligera"], rapidFire: { caza: 2 } },
      { name: "Ala de bombarderos", size: "M", damage: 90, shots: 8, type: "explosivo", explosionSize: 5, prefers: ["media", "grande"] },
      { name: "Cañón rotativo 20 mm", size: "S", damage: 9, shots: 40, type: "cinetico", prefers: ["caza"], rapidFire: { caza: 3 } },
    ],
    cost: { ferrita: 350000, silicio: 220000, helio3: 60000 }, supplyDays: 25, combatant: true, cargo: 15000, fuel: 800, drive: "plasma",
  }),
  titan: ship({
    id: "titan", name: "Titán", tags: ["capital"], sizePoints: 20, signature: 36,
    hull: 45000, shield: 5000, shieldType: "deflector", speed: 3000,
    weapons: [
      { name: "Lanza de plasma", size: "L", damage: 1000, shots: 6, type: "termico", prefers: ["capital", "grande"] },
      { name: "Cañón de plasma pesado", size: "L", damage: 300, shots: 16, type: "termico", prefers: ["grande", "media"] },
      { name: "Láser medio", size: "M", damage: 60, shots: 24, type: "termico", prefers: ["ligera", "media"] },
      { name: "Cañón rotativo 20 mm", size: "S", damage: 9, shots: 24, type: "cinetico", prefers: ["caza"], rapidFire: { caza: 3 } },
    ],
    cost: { ferrita: 1200000, silicio: 700000, helio3: 250000 }, supplyDays: 30, combatant: true, cargo: 40000, fuel: 1600, drive: "plasma",
  }),
  // Minería M, L y XL.
  draga_gas: ship({
    id: "draga_gas", name: "Draga de gas", tags: ["apoyo", "media"], sizePoints: 1, signature: 8,
    hull: 3000, shield: 120, shieldType: "reactivo", speed: 4500, drive: "fusion",
    weapons: [{ name: "Torreta 20 mm", size: "S", damage: 12, shots: 6, type: "cinetico", prefers: ["caza"] }],
    cost: { ferrita: 18000, silicio: 12000, helio3: 2000 }, supplyDays: 20, combatant: true, cargo: 0, fuel: 80,
    mining: { rate: 5000, hold: 20000, focus: "helio3" },
  }),
  minero_pesado: ship({
    id: "minero_pesado", name: "Plataforma minera", tags: ["apoyo", "grande"], sizePoints: 3, signature: 16,
    hull: 12000, shield: 700, shieldType: "reactivo", speed: 3000, drive: "fusion",
    weapons: [
      { name: "Cañón rotativo 20 mm", size: "S", damage: 10, shots: 16, type: "cinetico", prefers: ["caza"], rapidFire: { caza: 2 } },
      { name: "Cañón 120 mm", size: "M", damage: 45, shots: 4, type: "cinetico" },
    ],
    cost: { ferrita: 90000, silicio: 50000, helio3: 12000 }, supplyDays: 30, combatant: true, cargo: 0, fuel: 300,
    mining: { rate: 16000, hold: 80000 },
  }),
  nodriza_minera: ship({
    id: "nodriza_minera", name: "Nodriza minera", tags: ["apoyo", "capital"], sizePoints: 6, signature: 30,
    hull: 30000, shield: 2000, shieldType: "reactivo", speed: 2000, drive: "plasma",
    weapons: [
      { name: "Cañón rotativo 20 mm", size: "S", damage: 10, shots: 40, type: "cinetico", prefers: ["caza"], rapidFire: { caza: 2 } },
      { name: "Láser medio", size: "M", damage: 60, shots: 8, type: "termico" },
      { name: "Lanzamisiles", size: "M", damage: 50, shots: 6, type: "explosivo", explosionSize: 6 },
    ],
    cost: { ferrita: 300000, silicio: 180000, helio3: 50000 }, supplyDays: 45, combatant: true, cargo: 0, fuel: 800,
    mining: { rate: 45000, hold: 250000, rare: 0.03 },
  }),
  // Transporte M, L y XL.
  carguero_mediano: ship({
    id: "carguero_mediano", name: "Carguero mediano", tags: ["apoyo"], hullClass: "M", sizePoints: 0, signature: 4,
    hull: 900, shield: 20, shieldType: "deflector", speed: 8000,
    weapons: [], cost: { ferrita: 4000, silicio: 3500, helio3: 0 }, supplyDays: 8, combatant: false, cargo: 12000, fuel: 25,
  }),
  mercante_armado: ship({
    id: "mercante_armado", name: "Mercante armado", tags: ["apoyo", "grande"], sizePoints: 0, signature: 12, civil: true,
    hull: 9000, shield: 500, shieldType: "reactivo", speed: 6500, drive: "fusion",
    weapons: [
      { name: "Cañón rotativo 20 mm", size: "S", damage: 10, shots: 12, type: "cinetico", prefers: ["caza"], rapidFire: { caza: 2 } },
      { name: "Cañón 120 mm", size: "M", damage: 45, shots: 2, type: "cinetico" },
    ],
    cost: { ferrita: 45000, silicio: 25000, helio3: 6000 }, supplyDays: 20, combatant: true, cargo: 45000, holds: { municion: 10000 }, fuel: 160,
  }),
  carguero_colosal: ship({
    id: "carguero_colosal", name: "Carguero colosal", tags: ["apoyo"], hullClass: "XL", sizePoints: 0, signature: 40,
    hull: 25000, shield: 400, shieldType: "deflector", speed: 2500, drive: "plasma",
    weapons: [], cost: { ferrita: 150000, silicio: 80000, helio3: 20000 }, supplyDays: 30, combatant: false, cargo: 310000, holds: { municion: 60000 }, fuel: 600,
  }),
  // Logística: munición y hélix para flotas lejos de casa (nada más). S y M: de una cosa; desde L, también mixtas.
  nave_suministro_media: ship({
    id: "nave_suministro_media", name: "Nave de munición mediana", tags: ["apoyo"], hullClass: "M", sizePoints: 0, signature: 8,
    hull: 3500, shield: 200, shieldType: "reactivo", speed: 7000, drive: "fusion",
    weapons: [], cost: { ferrita: 25000, silicio: 18000, helio3: 5000 }, supplyDays: 40, combatant: false, cargo: 0, fuel: 120,
    logistics: { ammo: { proyectil: 10000, misil: 1200, celda: 4000 } },
  }),
  cisterna: ship({
    id: "cisterna", name: "Cisterna mediana", tags: ["apoyo"], hullClass: "M", sizePoints: 0, signature: 7,
    hull: 2500, shield: 80, shieldType: "deflector", speed: 7500, drive: "fusion",
    weapons: [], cost: { ferrita: 12000, silicio: 8000, helio3: 2000 }, supplyDays: 20, combatant: false, cargo: 0, fuel: 40,
    logistics: { fuel: 30000 },
  }),
  nave_arsenal: ship({
    id: "nave_arsenal", name: "Nave arsenal", tags: ["apoyo"], hullClass: "L", sizePoints: 0, signature: 16,
    hull: 12000, shield: 800, shieldType: "reactivo", speed: 5500, drive: "fusion",
    weapons: [], cost: { ferrita: 80000, silicio: 50000, helio3: 12000 }, supplyDays: 50, combatant: false, cargo: 0, fuel: 240,
    logistics: { ammo: { proyectil: 45000, misil: 5500, celda: 16000 } },
  }),
  cisterna_pesada: ship({
    id: "cisterna_pesada", name: "Cisterna pesada", tags: ["apoyo"], hullClass: "L", sizePoints: 0, signature: 16,
    hull: 10000, shield: 500, shieldType: "deflector", speed: 6000, drive: "fusion",
    weapons: [], cost: { ferrita: 55000, silicio: 35000, helio3: 8000 }, supplyDays: 40, combatant: false, cargo: 0, fuel: 160,
    logistics: { fuel: 130000 },
  }),
  nodriza_logistica: ship({
    id: "nodriza_logistica", name: "Nodriza logística", tags: ["apoyo"], hullClass: "L", sizePoints: 0, signature: 18,
    hull: 14000, shield: 900, shieldType: "reactivo", speed: 5000, drive: "fusion",
    weapons: [], cost: { ferrita: 110000, silicio: 70000, helio3: 20000 }, supplyDays: 60, combatant: false, cargo: 0, fuel: 300,
    logistics: { ammo: { proyectil: 30000, misil: 3500, celda: 10000 }, fuel: 60000 },
  }),
  nodriza_flota: ship({
    id: "nodriza_flota", name: "Nodriza de flota", tags: ["apoyo"], hullClass: "XL", sizePoints: 0, signature: 36,
    hull: 40000, shield: 3000, shieldType: "reactivo", speed: 3000, drive: "plasma",
    weapons: [
      { name: "Cañón rotativo 20 mm", size: "S", damage: 9, shots: 24, type: "cinetico", prefers: ["caza"], rapidFire: { caza: 2 } },
      { name: "Láser de pulso ligero", size: "S", damage: 14, shots: 12, type: "termico", prefers: ["caza", "ligera"] },
    ],
    cost: { ferrita: 320000, silicio: 200000, helio3: 60000 }, supplyDays: 90, combatant: false, cargo: 0, fuel: 700,
    logistics: { ammo: { proyectil: 120000, misil: 15000, celda: 45000 }, fuel: 220000 },
  }),
} satisfies Record<string, ShipClass>);

/** Defensas de la fase 4 (Centro de defensa). Documento: "Defensa planetaria y lunas". */
const def = (d: Omit<ShipClass, "speed" | "supplyDays" | "combatant" | "immobile" | "shieldType"> & { shieldType?: ShipClass["shieldType"] }): ShipClass => ({
  shieldType: "deflector", ...d, speed: 0, supplyDays: 0, combatant: true, immobile: true,
});

Object.assign(SHIP_CLASSES, {
  bastion: def({ id: "bastion", name: "Bastión (cañón 120 mm)", tags: ["defensa", "media"], sizePoints: 1, signature: 4, hull: 1000, shield: 100,
    weapons: [{ name: "Cañón 120 mm", size: "M", damage: 160, shots: 2, type: "cinetico" }], cost: { ferrita: 6000, silicio: 2000, helio3: 0 }, energyUse: 2, section: "planetaria" }),
  martillo: def({ id: "martillo", name: "Martillo (cañón 400 mm)", tags: ["defensa", "grande"], sizePoints: 2, signature: 8, hull: 4600, shield: 450,
    weapons: [{ name: "Cañón 400 mm", size: "L", damage: 650, shots: 2, type: "cinetico", prefers: ["grande", "media"] }], cost: { ferrita: 25000, silicio: 12000, helio3: 2000 }, energyUse: 5, section: "planetaria" }),
  tormenta_acero: def({ id: "tormenta_acero", name: "Tormenta de Acero (rotativos pesados)", tags: ["defensa", "media"], sizePoints: 1, signature: 4, hull: 2200, shield: 250, shieldType: "reactivo",
    weapons: [{ name: "Cañón rotativo 40 mm", size: "M", damage: 30, shots: 16, type: "cinetico", prefers: ["caza"], rapidFire: { caza: 4 } }], cost: { ferrita: 12000, silicio: 6000, helio3: 1000 }, energyUse: 4, section: "planetaria" }),
  lanza: def({ id: "lanza", name: "Lanza (láser de pulso)", tags: ["defensa", "ligera"], sizePoints: 0.5, signature: 2, hull: 500, shield: 50, shieldType: "disipador",
    weapons: [{ name: "Láser de pulso ligero", size: "S", damage: 70, shots: 2, type: "termico" }], cost: { ferrita: 2500, silicio: 1500, helio3: 0 }, energyUse: 3, section: "planetaria" }),
  aurora: def({ id: "aurora", name: "Aurora (láser de pulso)", tags: ["defensa", "media"], sizePoints: 1, signature: 4, hull: 1500, shield: 200, shieldType: "disipador",
    weapons: [{ name: "Láser de pulso", size: "M", damage: 60, shots: 8, type: "termico", prefers: ["ligera", "media"], rapidFire: { ligera: 2 } }], cost: { ferrita: 6000, silicio: 6000, helio3: 1000 }, energyUse: 5, section: "planetaria" }),
  alabarda: def({ id: "alabarda", name: "Alabarda (láser pesado)", tags: ["defensa", "grande"], sizePoints: 2, signature: 8, hull: 5000, shield: 600, shieldType: "disipador",
    weapons: [{ name: "Láser pesado", size: "L", damage: 700, shots: 2, type: "termico", prefers: ["media", "grande"] }], cost: { ferrita: 20000, silicio: 20000, helio3: 4000 }, energyUse: 10, section: "planetaria" }),
  ballesta: def({ id: "ballesta", name: "Ballesta (riel)", tags: ["defensa", "media"], sizePoints: 1, signature: 4, hull: 2900, shield: 300, shieldType: "reactivo", accuracy: 0.1,
    weapons: [{ name: "Cañón de riel", size: "M", damage: 500, shots: 2, type: "cinetico", prefers: ["media"] }], cost: { ferrita: 15000, silicio: 8000, helio3: 2000 }, energyUse: 6, section: "orbital" }),
  tridente: def({ id: "tridente", name: "Tridente (riel pesado)", tags: ["defensa", "grande"], sizePoints: 2, signature: 8, hull: 8700, shield: 900, shieldType: "reactivo", accuracy: 0.1,
    weapons: [{ name: "Cañón de riel pesado", size: "L", damage: 1600, shots: 2, type: "cinetico", prefers: ["grande"] }], cost: { ferrita: 45000, silicio: 25000, helio3: 6000 }, energyUse: 12, section: "orbital" }),
  granizo: def({ id: "granizo", name: "Granizo (salvas de misiles)", tags: ["defensa", "ligera"], sizePoints: 0.5, signature: 2, hull: 700, shield: 60,
    weapons: [{ name: "Micromisiles", size: "S", damage: 40, shots: 6, type: "explosivo", explosionSize: 1, prefers: ["caza"], rapidFire: { caza: 2 } }], cost: { ferrita: 3000, silicio: 2500, helio3: 500 }, energyUse: 2, section: "planetaria" }),
  halcon: def({ id: "halcon", name: "Halcón (misiles medios)", tags: ["defensa", "media"], sizePoints: 1, signature: 4, hull: 1750, shield: 180,
    weapons: [{ name: "Misiles medios", size: "M", damage: 400, shots: 2, type: "explosivo", explosionSize: 5, prefers: ["ligera", "media"] }], cost: { ferrita: 9000, silicio: 5000, helio3: 1000 }, energyUse: 4, section: "planetaria" }),
  condor: def({ id: "condor", name: "Cóndor (misiles pesados)", tags: ["defensa", "grande"], sizePoints: 2, signature: 8, hull: 5600, shield: 600,
    weapons: [{ name: "Misiles pesados", size: "L", damage: 1500, shots: 2, type: "explosivo", explosionSize: 10, prefers: ["grande"] }], cost: { ferrita: 30000, silicio: 15000, helio3: 5000 }, energyUse: 7, section: "orbital" }),
  leviatan: def({ id: "leviatan", name: "Leviatán (torpedos)", tags: ["defensa", "grande"], sizePoints: 2, signature: 9, hull: 10000, shield: 1000,
    weapons: [{ name: "Torpedo pesado", damage: 4500, shots: 1, type: "explosivo", explosionSize: 14, prefers: ["grande", "capital"] }], cost: { ferrita: 50000, silicio: 30000, helio3: 10000 }, energyUse: 9, section: "orbital" }),
  kraken: def({ id: "kraken", name: "Kraken (torpedos capitales)", tags: ["defensa", "capital"], sizePoints: 4, signature: 16, hull: 25000, shield: 2500,
    weapons: [{ name: "Torpedo capital", damage: 14000, shots: 1, type: "explosivo", explosionSize: 25, prefers: ["capital", "grande"] }], cost: { ferrita: 120000, silicio: 80000, helio3: 30000 }, energyUse: 18, section: "orbital" }),
  relampago: def({ id: "relampago", name: "Relámpago (iónico)", tags: ["defensa", "media"], sizePoints: 1, signature: 4, hull: 1750, shield: 400, shieldType: "ionico",
    weapons: [{ name: "Cañón iónico", size: "M", damage: 220, shots: 2, type: "em", prefers: ["media"] }], cost: { ferrita: 6000, silicio: 8000, helio3: 2000 }, energyUse: 8, section: "planetaria" }),
  tempestad: def({ id: "tempestad", name: "Tempestad (iónico pesado)", tags: ["defensa", "grande"], sizePoints: 2, signature: 8, hull: 6900, shield: 1200, shieldType: "ionico",
    weapons: [{ name: "Cañón iónico pesado", damage: 900, shots: 2, type: "em", prefers: ["grande"] }], cost: { ferrita: 25000, silicio: 30000, helio3: 8000 }, energyUse: 15, section: "orbital" }),
  fragua: def({ id: "fragua", name: "Fragua (plasma)", tags: ["defensa", "grande"], sizePoints: 2, signature: 8, hull: 10000, shield: 1000, shieldType: "disipador",
    weapons: [{ name: "Cañón de plasma", size: "L", damage: 2800, shots: 1, type: "termico", prefers: ["media", "grande"] }], cost: { ferrita: 40000, silicio: 40000, helio3: 15000 }, energyUse: 15, section: "planetaria" }),
  volcan: def({ id: "volcan", name: "Volcán (plasma pesado)", tags: ["defensa", "grande"], sizePoints: 3, signature: 12, hull: 20000, shield: 2000, shieldType: "disipador",
    weapons: [{ name: "Plasma pesado", damage: 6000, shots: 1, type: "termico", prefers: ["grande"] }], cost: { ferrita: 80000, silicio: 80000, helio3: 30000 }, energyUse: 25, section: "planetaria" }),
  supernova: def({ id: "supernova", name: "Supernova (plasma capital)", tags: ["defensa", "capital"], sizePoints: 5, signature: 20, hull: 75000, shield: 8000, shieldType: "disipador",
    weapons: [{ name: "Plasma capital", damage: 20000, shots: 2, type: "termico", prefers: ["capital", "grande"] }], cost: { ferrita: 300000, silicio: 300000, helio3: 120000 }, energyUse: 60, section: "planetaria" }),
  abrojo: def({ id: "abrojo", name: "Abrojo (minas de contacto)", tags: ["defensa", "ligera"], sizePoints: 0.2, signature: 1, hull: 150, shield: 0,
    weapons: [{ name: "Mina", damage: 300, shots: 1, type: "explosivo", explosionSize: 3, round1Only: true }], cost: { ferrita: 1000, silicio: 500, helio3: 0 }, section: "espacial" }),
  egida: def({ id: "egida", name: "Égida (escudo planetario)", tags: ["defensa", "grande"], sizePoints: 2, signature: 30, hull: 2000, shield: 2500,
    weapons: [], cost: { ferrita: 10000, silicio: 10000, helio3: 0 }, energyUse: 8, section: "orbital" }),
  baluarte: def({ id: "baluarte", name: "Baluarte (gran escudo planetario)", tags: ["defensa", "grande"], sizePoints: 4, signature: 60, hull: 10000, shield: 12000,
    weapons: [], cost: { ferrita: 50000, silicio: 50000, helio3: 0 }, energyUse: 20, section: "orbital" }),
} satisfies Record<string, ShipClass>);

/** Variantes de las naves de línea (documento: "Variantes de las naves de línea"). Cuestan un 10 % más que la base. */
export interface VariantSpec {
  id: string;
  name: string;
  /** Nombre completo si no es «base + nombre» (Fragata Púlsar en vez de «Fragata de escolta Púlsar»). */
  fullName?: string;
  emphasis: string;
  changes: string;
  atk?: number;
  /** Multiplicador por arma (en el orden de la clase base), además de `atk`. */
  weaponMult?: number[];
  hull?: number;
  shield?: number;
  speed?: number;
  accuracy?: number;
  vs?: Partial<Record<ShipTag, number>>;
  rapidFire?: Partial<Record<ShipTag, number>>;
  /** Sustituye las armas de la base. */
  weapons?: Weapon[];
  /** Fase 8: guerra electrónica de la variante. */
  ewar?: ShipClass["ewar"];
}

export const VARIANT_COST = 1.1;

export function makeVariant(base: ShipClass, v: VariantSpec): ShipClass {
  const weapons = (v.weapons ?? base.weapons).map((w, i) => {
    const vsTags = v.vs ? { ...(w.vsTags ?? {}) } : w.vsTags;
    if (v.vs && vsTags) for (const [t, m] of Object.entries(v.vs) as [ShipTag, number][]) vsTags[t] = (vsTags[t] ?? 1) * m;
    return {
      ...w,
      damage: Math.round(w.damage * (v.atk ?? 1) * (v.weaponMult?.[i] ?? 1)),
      vsTags,
      rapidFire: v.rapidFire && i === 0 ? { ...(w.rapidFire ?? {}), ...v.rapidFire } : w.rapidFire,
    };
  });
  return {
    ...base,
    id: v.id,
    name: v.fullName ?? `${base.name} ${v.name}`,
    hull: Math.round(base.hull * (v.hull ?? 1)),
    shield: Math.round(base.shield * (v.shield ?? 1)),
    speed: Math.round(base.speed * (v.speed ?? 1)),
    accuracy: (base.accuracy ?? 0) + (v.accuracy ?? 0),
    weapons,
    cost: {
      ferrita: Math.round(base.cost.ferrita * VARIANT_COST),
      silicio: Math.round(base.cost.silicio * VARIANT_COST),
      helio3: Math.round(base.cost.helio3 * VARIANT_COST),
    },
    variantOf: base.id,
    variant: { name: v.name, emphasis: v.emphasis, changes: v.changes },
    ...(v.ewar ? { ewar: { ...v.ewar } } : {}),
  };
}

// Armas que se repiten en las variantes (cada variante lleva su propio armamento).
const rot = (shots: number, damage = 9): Weapon => ({ name: "Cañón rotativo 20 mm", size: "S", damage, shots, type: "cinetico", prefers: ["caza"], rapidFire: { caza: 3 } });
const pulso = (shots: number, damage = 30): Weapon => ({ name: "Láser de pulso ligero", size: "S", damage, shots, type: "termico", prefers: ["caza", "ligera"], rapidFire: { caza: 2 } });
const micro = (shots: number, damage = 12): Weapon => ({ name: "Micromisiles", size: "S", damage, shots, type: "explosivo", explosionSize: 1, prefers: ["caza"] });
const c30 = (shots: number, damage = 10): Weapon => ({ name: "Cañón 30 mm", size: "S", damage, shots, type: "cinetico", prefers: ["caza", "ligera"] });
const c76 = (shots: number, damage = 30): Weapon => ({ name: "Cañón 76 mm", size: "M", damage, shots, type: "cinetico" });
const c120 = (shots: number, damage = 50): Weapon => ({ name: "Cañón 120 mm", size: "M", damage, shots, type: "cinetico" });
const misLig = (shots: number, damage = 25): Weapon => ({ name: "Lanzamisiles ligero", size: "S", damage, shots, type: "explosivo", explosionSize: 4, prefers: ["ligera"] });
const mis = (shots: number, damage = 52): Weapon => ({ name: "Lanzamisiles", size: "M", damage, shots, type: "explosivo", explosionSize: 6 });
const lasM = (shots: number, damage = 90): Weapon => ({ name: "Láser medio", size: "M", damage, shots, type: "termico", prefers: ["ligera"], rapidFire: { ligera: 2 } });
const lasL = (shots: number, damage = 160): Weapon => ({ name: "Láser pesado", size: "L", damage, shots, type: "termico", prefers: ["media"], rapidFire: { ligera: 2 } });
const rielM = (shots: number, damage = 50): Weapon => ({ name: "Cañón de riel medio", size: "M", damage, shots, type: "cinetico", prefers: ["media"] });
const rielL = (shots: number, damage = 200): Weapon => ({ name: "Cañón de riel", size: "L", damage, shots, type: "cinetico", prefers: ["media", "grande"] });
const rielP = (shots: number, damage = 230): Weapon => ({ name: "Cañón de riel pesado", size: "L", damage, shots, type: "cinetico", prefers: ["media", "grande"], rapidFire: { media: 2 } });
const plasL = (shots: number, damage = 280): Weapon => ({ name: "Cañón de plasma pesado", size: "L", damage, shots, type: "termico", prefers: ["grande", "media"] });
const bombas = (shots: number, damage = 200): Weapon => ({
  name: "Bombas orbitales", size: "M", damage, shots, type: "explosivo", explosionSize: 2, prefers: ["defensa"], onlyTags: ["defensa"],
});

/**
 * Variantes: cada una lleva su propio armamento según su especialidad (un
 * Lebrel caza cazas, así que cambia láseres medios por armas S), además de
 * cambios de casco, escudo, velocidad o puntería.
 */
export const VARIANTS: Record<string, VariantSpec[]> = {
  // Fase 8B: tres tipos de fragata (Escolta, que es la base, y dos de guerra electrónica)
  // y tres de destructor (Escolta, que es la base, y dos de guerra electrónica).
  fragata_escolta: [
    { id: "fragata_faro", name: "Púlsar", fullName: "Fragata Púlsar", emphasis: "Pintora de blanco", changes: "Radar de tiro: pinta blancos enemigos para que toda la flota les acierte más (sobre todo las armas pesadas). Cañones de 76 mm y 30 mm; casco −10 %",
      hull: 0.9, accuracy: 0.04, weapons: [c76(2, 30), c30(4)], ewar: { paint: 4 } },
    { id: "fragata_cerrojo", name: "Horizonte", fullName: "Fragata Horizonte", emphasis: "Inhibidora de salto", changes: "Proyector de inhibición: las naves enemigas sujetas no pueden saltar al huir y la persecución las castiga el doble. Sin misiles",
      hull: 1.05, speed: 0.95, weapons: [c76(2, 30), rot(6)], ewar: { web: 5 } },
  ],
  destructor: [
    { id: "destructor_bruma", name: "Eclipse", fullName: "Destructor Eclipse", emphasis: "Bloqueadora ECM", changes: "Interfiere el control de tiro de cruceros y naves mayores enemigas (aciertan menos). Menos láseres y sin torpedo; escudo +10 %",
      shield: 1.1, weapons: [lasM(2, 80), rot(10), micro(2)], ewar: { ecm: 6 } },
    { id: "destructor_red", name: "Singularidad", fullName: "Destructor Singularidad", emphasis: "Interdicción de área", changes: "Inhibidor de área (sujeta mucho más que una Horizonte) y control de tiro que acierta un 30 % más a las naves de guerra electrónica enemigas. Sin torpedo; casco +15 %, velocidad −10 %",
      hull: 1.15, speed: 0.9, weapons: [lasM(3, 80), rot(10)], ewar: { web: 16, interdict: true } },
  ],
  crucero: [
    { id: "crucero_vigia", name: "Vigía", emphasis: "Largo alcance", changes: "Sensores +2 (más puntería), seis láseres pesados y menos armas S; casco −10 %", accuracy: 0.1, hull: 0.9,
      weapons: [lasL(6), c120(6), mis(4), rot(12, 10)] },
    { id: "crucero_paladin", name: "Paladín", emphasis: "Blindado", changes: "Casco +25 %, velocidad −15 %; menos láseres pesados y más cañones rotativos", hull: 1.25, speed: 0.85,
      weapons: [lasL(3), c120(8), rot(24, 10)] },
  ],
  crucero_pesado: [
    { id: "crucero_pesado_pretor", name: "Pretor", emphasis: "Artillería de riel", changes: "Seis rieles L, más puntería; escudo −10 % y menos armas S", accuracy: 0.08, shield: 0.9,
      weapons: [rielL(6, 210), rielM(6), c30(12)] },
    { id: "crucero_pesado_templario", name: "Templario", emphasis: "Blindado", changes: "Casco +30 %, escudo +10 %; tres rieles L y cañones rotativos en vez de 30 mm", hull: 1.3, shield: 1.1,
      weapons: [rielL(3), rielM(8), rot(24, 10)] },
    {
      id: "crucero_pesado_hostigador", name: "Hostigador", emphasis: "Misiles", changes: "Cambia el riel por misiles L y M; casco −15 %", hull: 0.85,
      weapons: [
        { name: "Lanzamisiles pesado", size: "L", damage: 260, shots: 4, type: "explosivo", explosionSize: 6, prefers: ["media", "grande"] },
        mis(8, 60),
        c30(20),
      ],
    },
  ],
  crucero_batalla: [
    { id: "crucero_batalla_corsario", name: "Corsario", emphasis: "Rápido y agresivo", changes: "Más rieles pesados y cañones M; velocidad +15 %, casco −20 %, menos armas S", speed: 1.15, hull: 0.8,
      weapons: [rielP(7, 240), c120(14, 45), rot(16, 11)] },
    { id: "crucero_batalla_vendaval", name: "Vendaval", emphasis: "Salvas", changes: "Doce lanzamisiles M en salvas contra naves medianas; escudo −15 %", shield: 0.85,
      weapons: [rielP(4), { ...mis(12, 55), prefers: ["media"], rapidFire: { media: 3 } }, rot(24, 11)] },
  ],
  acorazado: [
    { id: "acorazado_ciudadela", name: "Ciudadela", emphasis: "Fortaleza", changes: "Casco y escudo +35 %, velocidad −10 %; menos plasma y más defensa de punto", hull: 1.35, shield: 1.35, speed: 0.9,
      weapons: [plasL(6), lasM(10, 60), rot(50, 8), pulso(10, 14)] },
    { id: "acorazado_atronador", name: "Atronador", emphasis: "Potencia de fuego", changes: "Once cañones de plasma pesados y más láseres M; casco −15 %, menos armas S", hull: 0.85,
      weapons: [plasL(11), lasM(14, 60), rot(24, 8), mis(4, 50)] },
    { id: "acorazado_heraldo", name: "Heraldo", emphasis: "Artillería pesada", changes: "Añade rieles pesados de largo alcance y más puntería; menos armas S", accuracy: 0.1,
      weapons: [plasL(8), rielP(4, 240), lasM(8, 60), rot(28, 8)] },
  ],
  bombardero_linea: [
    { id: "bombardero_linea_ariete", name: "Ariete", emphasis: "Máximo bombardeo", changes: "30 bahías de bombas; casco −15 %, menos antiaérea", hull: 0.85,
      weapons: [bombas(30, 210), rot(10, 8)] },
    { id: "bombardero_linea_yunque", name: "Yunque", emphasis: "Blindado", changes: "Casco +35 %, escudo +10 %, velocidad −15 %; 20 bahías algo más flojas", hull: 1.35, shield: 1.1, speed: 0.85,
      weapons: [bombas(20, 190), rot(14, 8)] },
    { id: "bombardero_linea_guardian", name: "Guardián", emphasis: "Autodefensa", changes: "24 cañones rotativos y 10 láseres de pulso; 18 bahías",
      weapons: [bombas(18), rot(24, 8), pulso(10, 14)] },
    { id: "bombardero_linea_saeta", name: "Saeta", emphasis: "Rápido", changes: "Velocidad +30 %, casco −10 %; 18 bahías y poca antiaérea", speed: 1.3, hull: 0.9,
      weapons: [bombas(18, 195), rot(12, 8)] },
  ],
};

for (const [baseId, specs] of Object.entries(VARIANTS)) {
  const base = SHIP_CLASSES[baseId]!;
  for (const v of specs) SHIP_CLASSES[v.id] = makeVariant(base, v);
}

/**
 * Fase 8B: tipos retirados. Ya no se fabrican; se conservan para leer informes
 * antiguos. Las naves que había se repartieron a partes iguales entre los tres
 * tipos nuevos de su familia (migración a la versión 29).
 */
const RETIRED_VARIANTS: Record<string, VariantSpec[]> = {
  fragata: [
    { id: "fragata_lince", name: "Lince", emphasis: "Ataque", changes: "Retirada", hull: 0.9, shield: 0.9, weapons: [c120(3, 55), misLig(3), c30(4)] },
    { id: "fragata_muralla", name: "Muralla", emphasis: "Blindada", changes: "Retirada", hull: 1.25, speed: 0.9, weapons: [c120(2, 48), c30(5)] },
    { id: "fragata_zorro", name: "Zorro", emphasis: "Exploración", changes: "Retirada", accuracy: 0.06, speed: 1.2, weapons: [c76(2, 32), c30(4), misLig(1)] },
  ],
  destructor: [
    { id: "destructor_lebrel", name: "Lebrel", fullName: "Destructor Lebrel", emphasis: "Caza cazas", changes: "Retirado", weapons: [lasM(2), pulso(8), rot(20), micro(6)] },
    { id: "destructor_daga", name: "Daga", fullName: "Destructor Daga", emphasis: "Torpedero", changes: "Retirado",
      weapons: [lasM(2), { name: "Lanzatorpedos", size: "M", damage: 260, shots: 4, type: "explosivo", explosionSize: 8, prefers: ["media", "grande", "capital"] }, rot(6)] },
    { id: "destructor_broquel", name: "Broquel", fullName: "Destructor Broquel", emphasis: "Escolta", changes: "Retirado", shield: 1.3, hull: 1.1, weapons: [lasM(3, 80), rot(16), pulso(6, 24)] },
  ],
};
SHIP_CLASSES.fragata!.retired = true;
for (const [baseId, specs] of Object.entries(RETIRED_VARIANTS)) {
  const base = SHIP_CLASSES[baseId]!;
  for (const v of specs) SHIP_CLASSES[v.id] = { ...makeVariant(base, v), retired: true };
}

/** Fase 8B: los tres tipos de cada familia (el de combate primero) y a cuál va cada tipo retirado. */
export const SHIP_FAMILIES: Record<"fragata" | "destructor", readonly string[]> = {
  fragata: ["fragata_escolta", "fragata_faro", "fragata_cerrojo"],
  destructor: ["destructor", "destructor_bruma", "destructor_red"],
};
/** Tipos que se reparten en la migración a la v29 (el destructor de antes se rediseñó: también se reparte). */
export const RETIRED_TO_FAMILY: Record<string, "fragata" | "destructor"> = {
  fragata: "fragata", fragata_lince: "fragata", fragata_muralla: "fragata", fragata_zorro: "fragata",
  destructor_lebrel: "destructor", destructor_daga: "destructor", destructor_broquel: "destructor",
};

/**
 * Blindaje por clase (mm equivalentes). Los cazas casi no llevan; una fragata
 * aguanta cañones S; los cruceros pesados y las naves de línea solo temen a
 * las armas M grandes, las L, los torpedos y el riel.
 */
export const ARMOR: Record<string, number> = {
  caza_ligero: 2, interceptor: 2, caza_bombardero: 4,
  fragata: 10, fragata_escolta: 12, destructor: 28, crucero: 42, crucero_pesado: 60, crucero_batalla: 70, acorazado: 90, bombardero_linea: 75,
  dreadnought: 130, portanaves: 100, titan: 160,
  mercante_armado: 40, nodriza_flota: 80, nodriza_reparacion: 50, transporte_blindado: 45, minero_pesado: 50, nodriza_minera: 80,
  // Defensas fijas: las ligeras van casi al descubierto; las pesadas, en casamatas.
  centinela: 10, enjambre: 8, avispa: 10, lanza: 10, granizo: 10, abrojo: 4,
  bastion: 35, tormenta_acero: 35, aurora: 30, ballesta: 45, halcon: 35, relampago: 35,
  martillo: 70, alabarda: 65, tridente: 85, condor: 70, leviatan: 90, tempestad: 75, fragua: 85, volcan: 110,
  kraken: 130, supernova: 150, egida: 60, baluarte: 100,
};
/** Blindaje por clase de casco para las que no están en la tabla (las civiles, algo menos). */
const ARMOR_BY_CLASS: Record<HullClass, number> = { S: 10, M: 28, L: 55, XL: 90 };

/** Blindaje de una clase: el suyo, el de la tabla, el de su base (variantes, según su casco) o el de su tamaño. */
export function armorOf(c: ShipClass): number {
  if (c.armor !== undefined) return c.armor;
  const own = ARMOR[c.id];
  if (own !== undefined) return own;
  if (c.variantOf) {
    const base = SHIP_CLASSES[c.variantOf];
    if (base) return Math.round(armorOf(base) * Math.sqrt(c.hull / base.hull));
  }
  if (c.tags.includes("caza")) return 2;
  const k = c.combatant && !c.civil ? 1 : 0.7;
  return Math.round(ARMOR_BY_CLASS[hullClassOf(c)] * k);
}

/**
 * Hangares: cuántos cazas lleva dentro cada nave de crucero para arriba.
 * En el viaje los cazas que caben van a bordo y no gastan hélix (en combate sí).
 */
export const HANGAR: Record<string, number> = {
  crucero: 2, crucero_pesado: 4, crucero_batalla: 6, acorazado: 8, bombardero_linea: 4,
  dreadnought: 12, titan: 30, portanaves: 60, nodriza_flota: 10,
};
/** Plazas de hangar de una clase (las variantes usan las de su base). */
export function hangarOf(id: string): number {
  const c = SHIP_CLASSES[id];
  if (!c) return 0;
  return c.hangar ?? HANGAR[c.id] ?? (c.variantOf ? hangarOf(c.variantOf) : 0);
}

export const totalCost = (c: ShipClass) => c.cost.ferrita + c.cost.silicio + c.cost.helio3;

// ───────────── Naves de reparación (combate espacial) ─────────────

Object.assign(SHIP_CLASSES, {
  nave_taller: ship({
    id: "nave_taller", name: "Nave taller (reparación de casco)", tags: ["apoyo"], hullClass: "M", sizePoints: 0, signature: 6,
    hull: 2400, shield: 200, shieldType: "deflector", speed: 8000,
    weapons: [{ name: "Torreta 20 mm", size: "S", damage: 6, shots: 2, type: "cinetico", prefers: ["caza"] }],
    cost: { ferrita: 14000, silicio: 9000, helio3: 2000 }, supplyDays: 25, combatant: false, cargo: 2000, fuel: 50,
    repair: { hull: 450 },
  }),
  proyector_escudos: ship({
    id: "proyector_escudos", name: "Proyector de escudos", tags: ["apoyo"], hullClass: "M", sizePoints: 0, signature: 6,
    hull: 1800, shield: 600, shieldType: "disipador", speed: 8500,
    weapons: [], cost: { ferrita: 10000, silicio: 14000, helio3: 3000 }, supplyDays: 25, combatant: false, cargo: 500, fuel: 55,
    repair: { shield: 900 },
  }),
  nodriza_reparacion: ship({
    id: "nodriza_reparacion", name: "Nodriza de reparación", tags: ["apoyo", "grande"], hullClass: "L", sizePoints: 0, signature: 14,
    hull: 9000, shield: 1200, shieldType: "reactivo", speed: 6000,
    weapons: [{ name: "Cañón rotativo 20 mm", size: "S", damage: 18, shots: 4, type: "cinetico", prefers: ["caza"], rapidFire: { caza: 2 } }],
    cost: { ferrita: 50000, silicio: 40000, helio3: 10000 }, supplyDays: 40, combatant: false, cargo: 6000, fuel: 120,
    repair: { hull: 1800, shield: 1800 },
  }),
} satisfies Record<string, ShipClass>);

// ───────────── Fase 5b: coste de las naves grandes ─────────────

/**
 * Las flotas poderosas salían baratas frente a OGame (un titán costaba menos
 * de la cuarta parte que una Estrella de la Muerte). Las naves de combate y
 * las defensas encarecen según su casco: S igual, M ×1,5, L ×2,5 y XL ×4 (las
 * defensas, algo menos: L ×1,5 y XL ×2,5). El tiempo de fabricación crece con
 * el coste. Las naves civiles y de apoyo no cambian.
 */
export const HULL_COST_FACTOR: Record<HullClass, number> = { S: 1, M: 1.5, L: 2.5, XL: 4 };
export const DEFENSE_COST_FACTOR: Record<HullClass, number> = { S: 1, M: 1, L: 1.5, XL: 2.5 };

for (const c of Object.values(SHIP_CLASSES)) {
  const k = c.immobile ? (c.tags.includes("defensa") ? DEFENSE_COST_FACTOR[hullClassOf(c)] : 1) : c.combatant && !c.tags.includes("apoyo") ? HULL_COST_FACTOR[hullClassOf(c)] : 1;
  if (k === 1) continue;
  c.cost = { ferrita: Math.round(c.cost.ferrita * k), silicio: Math.round(c.cost.silicio * k), helio3: Math.round(c.cost.helio3 * k) };
}
