/**
 * Escenarios de combate a escala realista (5–30 posiciones militares por
 * flota). Los usan el simulador (`npm run sim:combate`) y las pruebas.
 */
import type { BattleInput, FleetInput, SkillLevel } from "../../packages/engine/src/index";

const lv = (level: number, stars = 0): SkillLevel => ({ level, stars });

/** Grupo de batalla estándar de unas 12 posiciones (≈ 24 puntos de tamaño). */
export function grupoDeBatalla(name: string, pilots: SkillLevel, commander: SkillLevel, doctrine: FleetInput["doctrine"]): FleetInput {
  return {
    name, commander, doctrine,
    groups: [
      { classId: "acorazado", count: 1, pilots },
      { classId: "crucero", count: 2, pilots },
      { classId: "destructor", count: 3, pilots },
      { classId: "fragata_escolta", count: 2, pilots },
      { classId: "fragata", count: 2, pilots },
      { classId: "caza_ligero", count: 12, pilots }, // 1 escuadrón
      { classId: "caza_bombardero", count: 8, pilots }, // 1 escuadrón
      { classId: "nave_suministro", count: 1, pilots },
    ],
  };
}

/** Flota de unas 21 posiciones (≈ 42 puntos): grande pero mal coordinada con un comandante novato. */
export function flotaGrande(name: string, pilots: SkillLevel, commander: SkillLevel, doctrine: FleetInput["doctrine"]): FleetInput {
  return {
    name, commander, doctrine,
    groups: [
      { classId: "acorazado", count: 2, pilots },
      { classId: "crucero_batalla", count: 1, pilots },
      { classId: "crucero", count: 3, pilots },
      { classId: "destructor", count: 5, pilots },
      { classId: "fragata", count: 6, pilots },
      { classId: "caza_ligero", count: 24, pilots }, // 2 escuadrones
      { classId: "caza_bombardero", count: 10, pilots }, // 1 escuadrón
      { classId: "nave_suministro", count: 2, pilots },
    ],
  };
}

export interface Escenario {
  id: string;
  titulo: string;
  esperado: string;
  input: Omit<BattleInput, "seed">;
}

const regular = lv(1);
const veterano = lv(3, 2);
const comandanteNovato = lv(2);
const comandanteExperto = lv(8);

export const ESCENARIOS: Escenario[] = [
  {
    id: "igualdad",
    titulo: "Dos grupos de batalla iguales, espacio abierto",
    esperado: "Cerca de 50/50",
    input: {
      attacker: { name: "Liga Sarn", fleets: [grupoDeBatalla("1.ª Flota Sarn", regular, comandanteNovato, "asalto")] },
      defender: { name: "Tú", fleets: [grupoDeBatalla("3.ª Flota", regular, comandanteNovato, "asalto")] },
      terrainId: "abierto",
    },
  },
  {
    id: "doble",
    titulo: "Atacante con el doble de puntos, misma calidad, espacio abierto",
    esperado: "Gana casi siempre el atacante",
    input: {
      attacker: { name: "Liga Sarn", fleets: [flotaGrande("1.ª Flota Sarn", regular, comandanteNovato, "asalto")] },
      defender: { name: "Tú", fleets: [grupoDeBatalla("3.ª Flota", regular, comandanteNovato, "defensa")] },
      terrainId: "abierto",
    },
  },
  {
    id: "veteranos_abierto",
    titulo: "Veteranos (12 posiciones) contra 3,5× en espacio abierto",
    esperado: "Gana el atacante la mayoría de las veces: sin terreno la calidad no basta",
    input: {
      attacker: {
        name: "Liga Sarn",
        fleets: [
          flotaGrande("1.ª Flota Sarn", regular, comandanteNovato, "asalto"),
          flotaGrande("2.ª Flota Sarn", regular, comandanteNovato, "asalto"),
        ],
      },
      defender: { name: "Tú", fleets: [grupoDeBatalla("3.ª Flota", veterano, comandanteExperto, "defensa")] },
      terrainId: "abierto",
    },
  },
  {
    id: "veteranos_asteroides",
    titulo: "Veteranos (12 posiciones) en emboscada en asteroides contra 3,5×",
    esperado: "Defensor gana o empata a menudo (objetivo de diseño: 40–70 %)",
    input: {
      attacker: {
        name: "Liga Sarn",
        fleets: [
          flotaGrande("1.ª Flota Sarn", regular, comandanteNovato, "asalto"),
          flotaGrande("2.ª Flota Sarn", regular, comandanteNovato, "asalto"),
        ],
      },
      defender: { name: "Tú", fleets: [grupoDeBatalla("3.ª Flota", veterano, comandanteExperto, "emboscada")] },
      terrainId: "asteroides",
    },
  },
  {
    id: "veteranos_asteroides_4x",
    titulo: "Lo mismo contra 4,4× (tres flotas grandes)",
    esperado: "El atacante debería empezar a imponerse",
    input: {
      attacker: {
        name: "Liga Sarn",
        fleets: [
          flotaGrande("1.ª Flota Sarn", regular, comandanteNovato, "asalto"),
          flotaGrande("2.ª Flota Sarn", regular, comandanteNovato, "asalto"),
          grupoDeBatalla("3.ª Flota Sarn", regular, comandanteNovato, "asalto"),
        ],
      },
      defender: { name: "Tú", fleets: [grupoDeBatalla("3.ª Flota", veterano, comandanteExperto, "emboscada")] },
      terrainId: "asteroides",
    },
  },
];
