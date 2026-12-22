/**
 * Reparto de los edificios en pestañas (pantalla Planeta). Puro: cada
 * edificio sale en una sola pestaña y dentro de un apartado con nombre.
 */
import type { BuildingId } from "@nova/engine";
import type { Tab } from "./nav";

export type BuildingTabId = "extraccion" | "energia" | "industria" | "astilleros" | "municion" | "almacenes" | "mando" | "defensa";

export interface BuildingTab {
  id: BuildingTabId;
  label: string;
  text: string;
  /** Pantallas donde se trabaja con estos edificios (solo se ofrecen las que tenga el asentamiento). */
  screens: { tab: Tab; label: string }[];
  groups: { title: string; buildings: BuildingId[] }[];
}

export const BUILDING_TABS: BuildingTab[] = [
  {
    id: "extraccion", label: "Extracción", text: "Lo que sale del suelo: recursos básicos, menas y raros.",
    screens: [],
    groups: [
      { title: "Recursos básicos", buildings: ["mina_ferrita", "mina_silicio", "extractor_helio3"] },
      { title: "Menas y raros", buildings: ["extractor_menas", "extractor_raros"] },
    ],
  },
  {
    id: "energia", label: "Energía y hélix", text: "Centrales, baterías y el combustible de las naves.",
    screens: [{ tab: "energia", label: "Energía y hélix" }],
    groups: [
      { title: "Centrales", buildings: ["central_termica", "parque_eolico", "represa_hidro"] },
      { title: "Baterías", buildings: ["planta_baterias", "banco_baterias"] },
      { title: "Hélix", buildings: ["planta_helix", "refineria", "deposito_helix"] },
    ],
  },
  {
    id: "industria", label: "Industria", text: "Fábricas y ensambladoras: de la mena a los componentes, y los robots que levantan las obras.",
    screens: [{ tab: "industria", label: "Industria" }],
    groups: [
      { title: "Cadena de producción", buildings: ["fundicion", "planta_electromagnetica", "laminadora", "fabrica_componentes"] },
      { title: "Construcción", buildings: ["fabrica_robots"] },
    ],
  },
  {
    id: "astilleros", label: "Astilleros", text: "Donde se fabrican, atracan, reparan y desguazan las naves y los cazas.",
    screens: [{ tab: "astillero", label: "Astillero" }, { tab: "dique", label: "Reparaciones" }],
    groups: [
      { title: "Fabricación", buildings: ["hangar", "astillero_pequeno", "astillero_mediano", "astillero_orbital", "astillero_capital"] },
      { title: "Reparación y atraque", buildings: ["dique_reparacion", "dique_lunar", "muelle_atraque"] },
    ],
  },
  {
    id: "municion", label: "Munición y celdas", text: "Proyectiles, misiles y celdas de energía para tus flotas y defensas.",
    screens: [{ tab: "municion", label: "Munición y celdas" }],
    groups: [{ title: "Fabricación de munición", buildings: ["fabrica_municion", "cargador_celdas"] }],
  },
  {
    id: "almacenes", label: "Almacenes", text: "Cuánto cabe en el asentamiento y qué queda a salvo de un saqueo.",
    screens: [],
    groups: [
      { title: "Recursos básicos", buildings: ["almacen_ferrita", "almacen_silicio", "tanque_helio3"] },
      { title: "Bienes de la industria", buildings: ["almacen_menas", "almacen_intermedios", "almacen_refinados"] },
      { title: "A salvo de saqueos", buildings: ["boveda", "bunker_ferrita", "bunker_silicio", "bunker_helio3"] },
    ],
  },
  {
    id: "mando", label: "Mando y ciencia", text: "El gobierno del imperio, la investigación, los oficiales y las relaciones con los demás.",
    screens: [{ tab: "investigacion", label: "Investigación" }, { tab: "academia", label: "Academia" }],
    groups: [
      { title: "Mando y ciencia", buildings: ["alto_mando", "centro_colonial", "base_lunar", "centro_avanzada", "laboratorio", "academia"] },
      { title: "Comercio y diplomacia", buildings: ["puerto_comercial", "embajada"] },
    ],
  },
  {
    id: "defensa", label: "Defensa", text: "Defensas del asentamiento y vigilancia del espacio cercano.",
    screens: [{ tab: "defensa", label: "Centro de defensa" }],
    groups: [
      { title: "Defensas", buildings: ["centro_defensa"] },
      { title: "Vigilancia", buildings: ["phalanx_lunar", "antena_espacio"] },
    ],
  },
];

/** Pestaña donde está un edificio. */
export const tabOfBuilding = (id: BuildingId): BuildingTab | undefined => BUILDING_TABS.find((t) => t.groups.some((g) => g.buildings.includes(id)));
