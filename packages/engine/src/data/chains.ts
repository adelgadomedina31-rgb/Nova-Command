/**
 * Fase 3 (industria): cadenas de producción en tres etapas.
 *
 *   menas y recursos → bienes intermedios → bienes finales
 *
 * Cada planta industrial es un edificio por niveles con varias líneas (una por
 * receta). Cada línea tiene su propio ritmo de 0 a 100 %: el nivel del
 * edificio acelera todas sus líneas, y cada línea encendida gasta energía
 * según su ritmo. Cada etapa pierde una parte de lo que procesa (merma) que
 * bajan las tecnologías, hasta un mínimo.
 */
import type { BuildingId } from "./buildings";
import type { GoodId, ItemId } from "./goods";
import { TECH_BONUS, type TechId } from "./research";

/** Plantas que tienen líneas de producción. */
export type PlantId = "fundicion" | "laminadora" | "planta_electromagnetica" | "fabrica_componentes";
export const PLANTS: readonly PlantId[] = ["fundicion", "planta_electromagnetica", "laminadora", "fabrica_componentes"];

export type LineId =
  // Fundición.
  | "f_lingote_titanio" | "f_lingote_cobre" | "f_aleacion_bruta"
  // Planta electromagnética.
  | "e_polvo_neodimio" | "e_imanes" | "e_circuito" | "e_celda_bruta" | "n_imanes"
  // Laminadora.
  | "l_aleaciones" | "l_placas_titanio" | "n_placas_titanio"
  // Fábrica de componentes.
  | "c_componentes_xenon" | "c_componentes_iridio" | "c_componentes_basico" | "n_componentes";

export interface ChainLine {
  id: LineId;
  plant: PlantId;
  output: GoodId;
  /** Lo que consume cada tanda (una tanda da una unidad antes de la merma). */
  inputs: Partial<Record<ItemId, number>>;
  /** Tandas por hora a x1 con la planta a nivel 1 y la línea al 100 %. */
  rate: number;
  /** Etapa de la cadena (1: de mena a intermedio; 2 y 3: hacia el bien final). */
  stage: 1 | 2 | 3;
  /** Merma de la etapa sin tecnologías (parte de cada tanda que se pierde). */
  loss: number;
  /** Tecnologías que bajan la merma de esta línea. */
  lossTechs: TechId[];
  /** Tecnologías necesarias para encender la línea. */
  tech: Partial<Record<TechId, number>>;
  /** Energía de la línea frente a una normal (Nano-fabricación gasta mucho más). */
  energy?: number;
  /** Créditos por tanda (Nano-fabricación). */
  credits?: number;
  name: string;
  description: string;
}

const line = (l: ChainLine) => l;

export const CHAIN_LINES: Record<LineId, ChainLine> = {
  f_lingote_titanio: line({
    id: "f_lingote_titanio", plant: "fundicion", output: "lingote_titanio", inputs: { titanita: 2 }, rate: 16, stage: 1,
    loss: 0.1, lossTechs: ["metalurgia", "refinado"], tech: { refinado: 1 },
    name: "Lingotes de titanio", description: "Funde 2 de titanita en un lingote de titanio: la base de las placas.",
  }),
  f_lingote_cobre: line({
    id: "f_lingote_cobre", plant: "fundicion", output: "lingote_cobre", inputs: { cobre: 2 }, rate: 14, stage: 1,
    loss: 0.08, lossTechs: ["metalurgia", "refinado"], tech: { refinado: 1 },
    name: "Lingotes de cobre", description: "Funde 2 de mena de cobre en un lingote: lo piden los circuitos y los imanes.",
  }),
  f_aleacion_bruta: line({
    id: "f_aleacion_bruta", plant: "fundicion", output: "aleacion_bruta", inputs: { ferrita: 4, silicio: 1 }, rate: 22, stage: 1,
    loss: 0.08, lossTechs: ["metalurgia", "refinado"], tech: { refinado: 1 },
    name: "Aleación bruta", description: "4 de ferrita y 1 de silicio por tanda: la Laminadora la convierte en aleaciones y en placas.",
  }),
  e_polvo_neodimio: line({
    id: "e_polvo_neodimio", plant: "planta_electromagnetica", output: "polvo_neodimio", inputs: { neodimio: 1 }, rate: 6, stage: 1,
    loss: 0.1, lossTechs: ["electronica", "refinado"], tech: { refinado: 2 },
    name: "Polvo de neodimio", description: "Muele y separa el neodimio: el polvo es lo que se magnetiza.",
  }),
  e_circuito: line({
    id: "e_circuito", plant: "planta_electromagnetica", output: "circuito_basico", inputs: { silicio: 2, lingote_cobre: 0.5 }, rate: 20, stage: 2,
    loss: 0.08, lossTechs: ["electronica", "refinado"], tech: { refinado: 2 },
    name: "Circuitos básicos", description: "2 de silicio y medio lingote de cobre por circuito. La Fábrica de componentes los monta.",
  }),
  e_imanes: line({
    id: "e_imanes", plant: "planta_electromagnetica", output: "imanes", inputs: { polvo_neodimio: 1, lingote_cobre: 0.5 }, rate: 5, stage: 2,
    loss: 0.1, lossTechs: ["electronica", "refinado"], tech: { refinado: 3, electronica: 4 },
    name: "Imanes de neodimio", description: "Polvo de neodimio prensado con bobinas de cobre: riel, plasma y motores avanzados.",
  }),
  e_celda_bruta: line({
    id: "e_celda_bruta", plant: "planta_electromagnetica", output: "celda_bruta", inputs: { silicio: 3 }, rate: 10, stage: 1,
    loss: 0.08, lossTechs: ["electronica", "refinado"], tech: { electronica: 2 },
    name: "Celdas brutas", description: "3 de silicio por celda. La Planta de baterías las carga (sin celdas, las hace a mano con 4 de silicio).",
  }),
  l_aleaciones: line({
    id: "l_aleaciones", plant: "laminadora", output: "aleaciones", inputs: { aleacion_bruta: 1 }, rate: 22, stage: 2,
    loss: 0.08, lossTechs: ["materiales_compuestos", "metalurgia"], tech: { refinado: 1 },
    name: "Aleaciones", description: "Lamina y templa la aleación bruta: lo que más vende un imperio minero.",
  }),
  l_placas_titanio: line({
    id: "l_placas_titanio", plant: "laminadora", output: "placas_titanio", inputs: { lingote_titanio: 1, ferrita: 1, aleacion_bruta: 0.5 }, rate: 8, stage: 3,
    loss: 0.12, lossTechs: ["materiales_compuestos", "metalurgia"], tech: { refinado: 2, materiales_compuestos: 2 },
    name: "Placas de titanio", description: "Lingote de titanio, ferrita y media aleación bruta por placa: el blindaje de las naves M, L y XL. El cuello de botella de los astilleros.",
  }),
  c_componentes_xenon: line({
    id: "c_componentes_xenon", plant: "fabrica_componentes", output: "componentes", inputs: { circuito_basico: 1, xenon: 0.05 }, rate: 12, stage: 3,
    loss: 0.08, lossTechs: ["electronica"], tech: { refinado: 2, electronica: 3 },
    name: "Componentes (con xenón)", description: "Un circuito y una pizca de xenón por componente: la mejor receta.",
  }),
  c_componentes_iridio: line({
    id: "c_componentes_iridio", plant: "fabrica_componentes", output: "componentes", inputs: { circuito_basico: 1, iridio: 0.05 }, rate: 12, stage: 3,
    loss: 0.08, lossTechs: ["electronica"], tech: { refinado: 2, electronica: 3 },
    name: "Componentes (con iridio)", description: "Un circuito y una pizca de iridio por componente: igual de buena, para quien tiene iridio.",
  }),
  c_componentes_basico: line({
    id: "c_componentes_basico", plant: "fabrica_componentes", output: "componentes", inputs: { circuito_basico: 1.4 }, rate: 12, stage: 3,
    loss: 0.12, lossTechs: ["electronica"], tech: { refinado: 2, electronica: 3 },
    name: "Componentes (sin raros)", description: "1,4 circuitos por componente, sin xenón ni iridio. Peor rendimiento, pero no depende de nadie.",
  }),
  n_placas_titanio: line({
    id: "n_placas_titanio", plant: "laminadora", output: "placas_titanio", inputs: { titanita: 2.2, ferrita: 1.5, silicio: 0.5 }, rate: 6, stage: 3,
    loss: 0.06, lossTechs: ["materiales_compuestos", "metalurgia"], tech: { nano_fabricacion: 1 }, energy: 3, credits: 4,
    name: "Placas por nano-fabricación", description: "Salta la Fundición: placas directas de titanita. Gasta el triple de energía y 4 créditos por tanda.",
  }),
  n_imanes: line({
    id: "n_imanes", plant: "planta_electromagnetica", output: "imanes", inputs: { neodimio: 1.1, cobre: 1.1 }, rate: 4, stage: 2,
    loss: 0.06, lossTechs: ["electronica", "refinado"], tech: { nano_fabricacion: 2 }, energy: 3, credits: 6,
    name: "Imanes por nano-fabricación", description: "Salta el polvo y los lingotes: imanes directos de neodimio y cobre. Triple de energía y 6 créditos por tanda.",
  }),
  n_componentes: line({
    id: "n_componentes", plant: "fabrica_componentes", output: "componentes", inputs: { silicio: 2.5, cobre: 1.1, xenon: 0.05 }, rate: 8, stage: 3,
    loss: 0.06, lossTechs: ["electronica"], tech: { nano_fabricacion: 3 }, energy: 3, credits: 3,
    name: "Componentes por nano-fabricación", description: "Salta lingotes y circuitos: componentes directos de silicio, cobre y xenón. Triple de energía y 3 créditos por tanda.",
  }),
};
export const LINE_IDS = Object.keys(CHAIN_LINES) as LineId[];
export const linesOf = (plant: PlantId): LineId[] => LINE_IDS.filter((id) => CHAIN_LINES[id].plant === plant);

export const CHAIN = {
  /** Merma mínima de cualquier etapa. */
  minLoss: 0.04,
  /** Merma que quita cada nivel de una tecnología de la lista de la línea. */
  lossPerLevel: 0.005,
  /** Producción extra por nivel de Refinado eficiente (como la antigua Refinería). */
  outputPerRefinado: TECH_BONUS.refineryPerLevel,
};

/**
 * Sobrecarga industrial: +25 % de producción en todas las plantas del
 * asentamiento, gastando hélix y componentes cada hora (por cada nivel de
 * planta con líneas encendidas, con la curva de los edificios). Si falta
 * hélix o componentes, el extra baja en proporción.
 */
export const OVERLOAD = { bonus: 0.25, helix: 4, componentes: 0.4, tech: { metalurgia: 2 } as Partial<Record<TechId, number>> };

/** Edificio de cada planta (son el mismo id). */
export const plantBuilding = (p: PlantId): BuildingId => p;
