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
}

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
  /** Días de suministro que lleva la propia nave. */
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
}

const ship = (s: ShipClass) => s;

export const SHIP_CLASSES: Record<string, ShipClass> = {
  caza_ligero: ship({
    id: "caza_ligero", name: "Caza ligero", tags: ["caza", "ligera"], sizePoints: 0.1, signature: 1,
    hull: 40, shield: 8, shieldType: "deflector", speed: 12500,
    weapons: [{ name: "Cañón 40 mm", damage: 22, shots: 1, type: "cinetico", prefers: ["caza", "apoyo"] }],
    cost: { ferrita: 3000, silicio: 1000, helio3: 0 }, supplyDays: 2, combatant: true, cargo: 100, fuel: 8,
  }),
  interceptor: ship({
    id: "interceptor", name: "Interceptor", tags: ["caza", "ligera"], sizePoints: 0.1, signature: 1,
    hull: 45, shield: 10, shieldType: "deflector", speed: 16000,
    weapons: [{ name: "Cañón doble 40 mm", damage: 16, shots: 2, type: "cinetico", prefers: ["caza", "apoyo"], rapidFire: { caza: 2, apoyo: 3 } }],
    cost: { ferrita: 4000, silicio: 1500, helio3: 200 }, supplyDays: 2, combatant: true, cargo: 80, fuel: 10,
  }),
  caza_bombardero: ship({
    id: "caza_bombardero", name: "Caza-bombardero", tags: ["caza", "ligera"], sizePoints: 0.1, signature: 1.5,
    hull: 55, shield: 10, shieldType: "deflector", speed: 10000,
    weapons: [{ name: "Torpedo ligero", damage: 220, shots: 1, type: "explosivo", explosionSize: 4, prefers: ["media", "grande"] }],
    cost: { ferrita: 5000, silicio: 2500, helio3: 500 }, supplyDays: 2, combatant: true, cargo: 120, fuel: 14,
  }),
  fragata: ship({
    id: "fragata", name: "Fragata", tags: ["ligera"], sizePoints: 1, signature: 3,
    hull: 600, shield: 60, shieldType: "deflector", speed: 10000,
    weapons: [{ name: "Cañón 120 mm", damage: 110, shots: 2, type: "cinetico" }],
    cost: { ferrita: 12000, silicio: 5000, helio3: 1000 }, supplyDays: 5, combatant: true, cargo: 1500, fuel: 40,
  }),
  fragata_escolta: ship({
    id: "fragata_escolta", name: "Fragata de escolta", tags: ["ligera"], sizePoints: 1, signature: 3,
    hull: 650, shield: 70, shieldType: "reactivo", speed: 10000,
    weapons: [{ name: "Antiaérea", damage: 30, shots: 6, type: "cinetico", prefers: ["caza"], rapidFire: { caza: 3 } }],
    cost: { ferrita: 13000, silicio: 6000, helio3: 1000 }, supplyDays: 5, combatant: true, cargo: 1500, fuel: 40,
  }),
  destructor: ship({
    id: "destructor", name: "Destructor", tags: ["media"], sizePoints: 2, signature: 5,
    hull: 1400, shield: 140, shieldType: "deflector", speed: 9000,
    weapons: [
      { name: "Láser ligero", damage: 180, shots: 3, type: "termico", prefers: ["ligera"], rapidFire: { ligera: 2 } },
      { name: "Antiaérea", damage: 25, shots: 4, type: "cinetico", prefers: ["caza"], rapidFire: { caza: 3 } },
    ],
    cost: { ferrita: 30000, silicio: 15000, helio3: 3000 }, supplyDays: 8, combatant: true, cargo: 2500, fuel: 90,
  }),
  crucero: ship({
    id: "crucero", name: "Crucero", tags: ["media"], sizePoints: 3, signature: 8,
    hull: 2600, shield: 260, shieldType: "disipador", speed: 8000,
    weapons: [
      { name: "Láser pesado", damage: 350, shots: 3, type: "termico", prefers: ["media"], rapidFire: { ligera: 2 } },
      { name: "Lanzamisiles", damage: 200, shots: 2, type: "explosivo", explosionSize: 6 },
    ],
    cost: { ferrita: 60000, silicio: 30000, helio3: 8000 }, supplyDays: 10, combatant: true, cargo: 5000, fuel: 180,
  }),
  crucero_batalla: ship({
    id: "crucero_batalla", name: "Crucero de batalla", tags: ["grande"], sizePoints: 4, signature: 10,
    hull: 3600, shield: 400, shieldType: "reactivo", speed: 8500,
    weapons: [
      { name: "Cañón de riel", damage: 700, shots: 3, type: "cinetico", prefers: ["media", "grande"], rapidFire: { media: 2 } },
    ],
    cost: { ferrita: 100000, silicio: 50000, helio3: 15000 }, supplyDays: 12, combatant: true, cargo: 8000, fuel: 300,
  }),
  acorazado: ship({
    id: "acorazado", name: "Acorazado", tags: ["grande"], sizePoints: 6, signature: 14,
    hull: 6500, shield: 650, shieldType: "deflector", speed: 6500,
    weapons: [
      { name: "Cañón de plasma", damage: 1100, shots: 3, type: "termico", prefers: ["grande", "media"] },
      { name: "Antiaérea", damage: 30, shots: 6, type: "cinetico", prefers: ["caza"], rapidFire: { caza: 3 } },
    ],
    cost: { ferrita: 180000, silicio: 90000, helio3: 30000 }, supplyDays: 15, combatant: true, cargo: 12000, fuel: 500,
  }),
  nave_suministro: ship({
    id: "nave_suministro", name: "Nave de suministro ligera", tags: ["apoyo"], sizePoints: 0, signature: 4,
    hull: 900, shield: 60, shieldType: "deflector", speed: 9000,
    weapons: [], cost: { ferrita: 8000, silicio: 6000, helio3: 1000 }, supplyDays: 30, combatant: false, cargo: 8000, fuel: 60,
  }),
  sonda: ship({
    id: "sonda", name: "Sonda de espionaje", tags: ["apoyo"], sizePoints: 0, signature: 0.5,
    hull: 10, shield: 0, shieldType: "deflector", speed: 100000,
    weapons: [], cost: { ferrita: 0, silicio: 1000, helio3: 0 }, supplyDays: 1, combatant: false, cargo: 5, fuel: 1,
  }),
  carguero_ligero: ship({
    id: "carguero_ligero", name: "Carguero ligero", tags: ["apoyo"], sizePoints: 0, signature: 3,
    hull: 400, shield: 10, shieldType: "deflector", speed: 7500,
    weapons: [], cost: { ferrita: 2000, silicio: 2000, helio3: 0 }, supplyDays: 5, combatant: false, cargo: 5000, fuel: 10,
  }),
  reciclador: ship({
    id: "reciclador", name: "Reciclador", tags: ["apoyo"], sizePoints: 0, signature: 5,
    hull: 1600, shield: 10, shieldType: "deflector", speed: 3000,
    weapons: [], cost: { ferrita: 10000, silicio: 6000, helio3: 2000 }, supplyDays: 10, combatant: false, cargo: 20000, fuel: 120,
  }),
  // Expansión (fase 3).
  colonizadora: ship({
    id: "colonizadora", name: "Nave colonizadora", tags: ["apoyo"], sizePoints: 0, signature: 6,
    hull: 3000, shield: 100, shieldType: "deflector", speed: 2500,
    weapons: [], cost: { ferrita: 10000, silicio: 20000, helio3: 10000 }, supplyDays: 30, combatant: false, cargo: 7500, fuel: 120,
  }),
  terraformadora: ship({
    id: "terraformadora", name: "Nave terraformadora", tags: ["apoyo"], sizePoints: 0, signature: 7,
    hull: 4000, shield: 150, shieldType: "deflector", speed: 2000,
    weapons: [], cost: { ferrita: 20000, silicio: 30000, helio3: 15000 }, supplyDays: 60, combatant: false, cargo: 0, fuel: 150,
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
    weapons: [{ name: "Cañón 40 mm", damage: 35, shots: 2, type: "cinetico" }],
    cost: { ferrita: 2000, silicio: 0, helio3: 0 }, supplyDays: 0, combatant: true, immobile: true, energyUse: 1,
  }),
  enjambre: ship({
    id: "enjambre", name: "Enjambre (antiaérea)", tags: ["defensa", "ligera"], sizePoints: 0.5, signature: 2,
    hull: 220, shield: 30, shieldType: "reactivo", speed: 0,
    weapons: [{ name: "Antiaérea", damage: 18, shots: 5, type: "cinetico", prefers: ["caza"], rapidFire: { caza: 3 } }],
    cost: { ferrita: 1500, silicio: 500, helio3: 0 }, supplyDays: 0, combatant: true, immobile: true, energyUse: 1,
  }),
  avispa: ship({
    id: "avispa", name: "Avispa (lanzamisiles)", tags: ["defensa", "ligera"], sizePoints: 0.5, signature: 2,
    hull: 300, shield: 40, shieldType: "deflector", speed: 0,
    weapons: [{ name: "Misiles ligeros", damage: 120, shots: 2, type: "explosivo", explosionSize: 4, prefers: ["ligera", "media"] }],
    cost: { ferrita: 3000, silicio: 1000, helio3: 0 }, supplyDays: 0, combatant: true, immobile: true, energyUse: 2,
  }),
};

export const totalCost = (c: ShipClass) => c.cost.ferrita + c.cost.silicio + c.cost.helio3;
