/**
 * Guardado de partidas. El motor solo sabe convertir la partida a texto y
 * de vuelta; dónde se guarda lo decide un `StorageAdapter` (memoria en las
 * pruebas, localStorage en el navegador, almacenamiento nativo en la app y,
 * más adelante, el servidor). Así el paso de navegador a app no toca el motor.
 */
import { advance } from "./economy";
import { BUILDING_IDS, HOME_FIELDS, RESOURCES, START_CREDITS, type BodyOwnership, type BuildingId, type Resources } from "../data/buildings";
import { CENTER_OF, CENTER_SUPPLIES, centerTier } from "../data/centers";
import { findBody, generateSystem, systemKey } from "../data/universe";
import { BUILDING_ERA, COMMAND, ERAS, biomeOf } from "../data/capital";
import { altoMandoFor, unitEra } from "./capital";
import { FACILITIES } from "../data/production";
import { RETIRED_TO_FAMILY, SHIP_FAMILIES } from "../data/ships";
import { basicStockCapacity, depotCapacity, dockedSupplyCapacity, fleetAmmoCapacity, fleetSupplyCapacity, storeSupply } from "./army";
import { emptySupplies, type Supplies } from "../data/weapons";
import { COLONIES, rollMoonSize } from "./colonies";
import { createWorld } from "../data/worldgen";
import { PLAYER_ID, SCHEMA_VERSION, defaultGuard, spreadNest, type PirateNest, emptyProduction, homeMoon, type Planet, UNIVERSE_SPEED, createNests, emptyBuildings, emptyMilitary, emptyResearch, type Coords, type GameSpeed, type GameState } from "./state";
import { PIRATES, PIRATE_NAMES } from "../data/pirates";
import { createRng } from "../rng";
import { BATTERY, HELIX } from "../data/goods";

export interface StorageAdapter {
  load(key: string): Promise<string | null>;
  save(key: string, data: string): Promise<void>;
  remove(key: string): Promise<void>;
  list(): Promise<string[]>;
}

export class MemoryStorage implements StorageAdapter {
  private data = new Map<string, string>();
  async load(key: string) {
    return this.data.get(key) ?? null;
  }
  async save(key: string, data: string) {
    this.data.set(key, data);
  }
  async remove(key: string) {
    this.data.delete(key);
  }
  async list() {
    return [...this.data.keys()];
  }
}

type Raw = Record<string, unknown>;

/** Migraciones: de la versión N a la N+1. */
const MIGRATIONS: Record<number, (raw: Raw) => Raw> = {
  // v1 → v2 (fase 1): créditos, investigación, casillas, rasgos del planeta y edificios nuevos.
  1: (raw) => {
    const planets = (raw.planets as Raw[]).map((p) => ({
      ...p,
      fields: HOME_FIELDS,
      traits: ["atmosfera", "agua"],
      buildings: { ...emptyBuildings(), ...(p.buildings as Raw) },
    }));
    return { ...raw, schemaVersion: 2, credits: START_CREDITS, research: emptyResearch(), researchQueue: [], planets };
  },
  // v2 → v3 (fase 2): naves, defensas, instalaciones, misiones, nidos piratas e informes.
  // Los nidos se crean al cargar: la protección de novato cuenta desde la creación de la partida.
  2: (raw) => {
    const planets = (raw.planets as Raw[]).map((p) => ({
      ...p,
      buildings: { ...emptyBuildings(), ...(p.buildings as Raw) },
      ...emptyMilitary(),
    }));
    const research = { ...emptyResearch(), ...(raw.research as Raw) };
    const home = (planets[0] as Raw).coords as Coords;
    const now = raw.now as number;
    const nests = createNests(raw.seed as number, home, Math.max(now, raw.createdAt as number), raw.speed as GameSpeed);
    // Si la partida ya pasó la protección, los nidos empiezan con su crecimiento a cero y la primera incursión tarda un poco.
    return { ...raw, schemaVersion: 3, planets, research, missions: [], nests, raids: [], reports: [], nextId: 1 };
  },
  // v3 → v4: sin combustible fósil y una sola velocidad de universo (como OGame).
  // Las partidas antiguas pasan a la velocidad del universo; lo ya programado (obras, vuelos, piratas) termina como estaba.
  3: (raw) => {
    const planets = (raw.planets as Raw[]).map(({ fossilReserve: _f, ...p }) => ({
      ...p,
      traits: ((p.traits as string[]) ?? []).filter((t) => t !== "fosil"),
    }));
    const log = ((raw.log as Raw[]) ?? []).filter((e) => e.type !== "reservas_fosiles_agotadas");
    return { ...raw, schemaVersion: 4, speed: UNIVERSE_SPEED, planets, log };
  },
  // v4 → v5 (fase 3): universo, tipos de asentamiento, luna natal, astillero mediano, exploración y terraformación.
  4: (raw) => {
    const planets = (raw.planets as Raw[]).map((p, i) => {
      const coords = p.coords as Coords;
      return {
        ...p,
        kind: "planeta",
        body: `p${coords.position}`,
        bodyType: "templado",
        maxFields: i === 0 ? HOME_FIELDS : (p.fields as number),
        bonus: {},
        foundedAt: raw.createdAt as number,
        deposit: null,
        buildings: { ...emptyBuildings(), ...(p.buildings as Raw) },
        production: { astillero_mediano: [], ...(p.production as Raw) },
      };
    });
    const home = planets[0] as unknown as Planet;
    planets.push(homeMoon(raw.seed as number, home, raw.now as number) as unknown as (typeof planets)[number]);
    const explored = [systemKey(home.coords.galaxy, home.coords.system)];
    return { ...raw, schemaVersion: 5, planets, research: { ...emptyResearch(), ...(raw.research as Raw) }, explored, terraform: {} };
  },
  // v5 → v6 (fase 4): tripulaciones, munición, academia, astillero orbital, oficiales y tecnologías nuevas.
  5: (raw) => {
    const planets = (raw.planets as Raw[]).map((p) => ({
      crews: {},
      ammo: {},
      defenseAmmo: "estandar",
      academy: [],
      ...p,
      buildings: { ...emptyBuildings(), ...(p.buildings as Raw) },
      production: { ...emptyProduction(), ...(p.production as Raw) },
    }));
    return { ...raw, schemaVersion: 6, planets, research: { ...emptyResearch(), ...(raw.research as Raw) }, officers: [] };
  },
  // v6 → v7 (mejoras de jugabilidad): depósito de munición básica, dique lunar, tamaño de las lunas,
  // tecnologías nuevas, y las flotas en vuelo salen con la munición básica llena.
  6: (raw) => {
    const planets = (raw.planets as Raw[]).map((p) => {
      const q = {
        ...p,
        buildings: { ...emptyBuildings(), ...(p.buildings as Raw) },
        production: { ...emptyProduction(), ...(p.production as Raw) },
        ammoAuto: true,
      } as unknown as Planet;
      if (q.kind === "luna" && !q.size) q.size = rollMoonSize(raw.seed as number, q);
      (q as unknown as Raw).ammoStock = basicStockCapacity(q);
      return q;
    });
    const missions = ((raw.missions as Raw[]) ?? []).map((m) => {
      const ships = { ...(m.ships as Record<string, number>) };
      const cap = fleetAmmoCapacity(ships, (m.damaged as { id: string }[]) ?? []);
      return m.kind === "ataque" ? { ...m, basicLoaded: Math.max(0, cap - ((m.ammoLoaded as number) ?? 0)) } : m;
    });
    return { ...raw, schemaVersion: 7, planets, missions, research: { ...emptyResearch(), ...(raw.research as Raw) } };
  },
  // v7 → v8 (colas dinámicas): todo se paga al empezar. Lo que esperaba turno ya
  // pagado se devuelve al planeta (se volverá a cobrar al empezar); las órdenes de
  // los astilleros ya pagadas quedan pagadas, y los cursos guardan su precio.
  7: (raw) => {
    type Res = Record<"ferrita" | "silicio" | "helio3", number>;
    const zero = (): Res => ({ ferrita: 0, silicio: 0, helio3: 0 });
    const planets = raw.planets as Raw[];
    const byId = new Map(planets.map((p) => [p.id as string, p]));
    const refund = (p: Raw | undefined, paid: Res | undefined) => {
      if (!p || !paid) return;
      const res = p.resources as Res;
      for (const r of ["ferrita", "silicio", "helio3"] as const) res[r] = (res[r] ?? 0) + (paid[r] ?? 0);
    };
    for (const p of planets) {
      for (const q of (p.queue as Raw[]) ?? []) {
        if (q.startedAt == null) {
          refund(p, q.paid as Res);
          q.paid = zero();
        }
      }
      for (const list of Object.values((p.production as Record<string, Raw[]>) ?? {})) {
        for (const it of list) it.funded = it.count;
      }
      for (const a of (p.academy as Raw[]) ?? []) {
        a.cost = { ...zero(), ...(a.paid as Res) };
        a.creditCost = (a.credits as number) ?? 0;
        if (a.startedAt == null) {
          refund(p, a.paid as Res);
          raw.credits = ((raw.credits as number) ?? 0) + ((a.credits as number) ?? 0);
          a.paid = zero();
          a.credits = 0;
        }
      }
    }
    for (const q of (raw.researchQueue as Raw[]) ?? []) {
      if (q.startedAt == null) {
        refund(byId.get(q.planetId as string), q.paid as Res);
        q.paid = zero();
      }
    }
    return { ...raw, schemaVersion: 8 };
  },
  // v8 → v9 (prioridad de pago por planeta): cada orden recibe su número de
  // prioridad, en el orden en que se pagaban antes (obras, investigación, astilleros, academia).
  8: (raw) => {
    let seq = 0;
    const planets = raw.planets as Raw[];
    for (const p of planets) for (const q of (p.queue as Raw[]) ?? []) q.prio = ++seq;
    for (const q of (raw.researchQueue as Raw[]) ?? []) q.prio = ++seq;
    for (const p of planets) {
      const prod = (p.production as Record<string, Raw[]>) ?? {};
      for (const f of FACILITIES) for (const it of prod[f] ?? []) it.prio = ++seq;
      for (const a of (p.academy as Raw[]) ?? []) a.prio = ++seq;
    }
    return { ...raw, schemaVersion: 9, prioSeq: seq };
  },
  // v9 → v10 (fase 5, economía profunda): bienes y refinería en cada asentamiento,
  // mercado, contratos y rutas; edificios y tecnologías nuevos a 0.
  // La munición básica que pasaba del máximo del depósito se desmonta y devuelve sus recursos.
  9: (raw) => {
    const planets = (raw.planets as Raw[]).map((p) => {
      const q = {
        ...p,
        goods: (p.goods as Raw) ?? {},
        refinery: (p.refinery as string) ?? null,
        buildings: { ...emptyBuildings(), ...(p.buildings as Raw) },
        resources: { ...(p.resources as Raw) },
      } as unknown as Planet;
      // Lo que no cabe se desmonta (storeSupply devuelve sus recursos).
      const stock = ((q as unknown as Raw).ammoStock as number) ?? 0;
      q.depot = emptySupplies();
      storeSupply(q, "proyectil", stock);
      (q as unknown as Raw).ammoStock = q.depot.proyectil;
      delete (q as Partial<Planet>).depot;
      return q;
    });
    return {
      ...raw, schemaVersion: 10, planets,
      research: { ...emptyResearch(), ...(raw.research as Raw) },
      market: (raw.market as Raw) ?? { impact: {}, orders: [], lastTick: (raw.now as number) ?? 0 },
      contracts: (raw.contracts as Raw[]) ?? [],
      routes: (raw.routes as Raw[]) ?? [],
    };
  },
  // v10 → v11 (armamento S/M/L, munición por línea, combustible, baterías): el depósito
  // pasa a tres líneas (proyectiles, misiles y celdas; las dos nuevas, llenas), las
  // naves atracadas tienen su munición a bordo llena, las flotas en vuelo también
  // (los proyectiles, lo que llevaban) y las baterías empiezan vacías.
  10: (raw) => {
    const planets = (raw.planets as Raw[]).map((p) => {
      const q = { ...p, buildings: { ...emptyBuildings(), ...(p.buildings as Raw) } } as unknown as Planet;
      const stock = ((p.ammoStock as number) ?? 0);
      delete (q as unknown as Raw).ammoStock;
      q.depot = { proyectil: Math.min(stock, depotCapacity(q, "proyectil")), misil: depotCapacity(q, "misil"), celda: depotCapacity(q, "celda") };
      q.aboard = dockedSupplyCapacity(q);
      (q as unknown as Raw).battery = 0;
      return q;
    });
    const missions = ((raw.missions as Raw[]) ?? []).map((m) => {
      const cap: Supplies = fleetSupplyCapacity({ ...(m.ships as Record<string, number>) }, (m.damaged as { id: string }[]) ?? []);
      const basic = m.basicLoaded as number | undefined;
      const { basicLoaded: _b, ...rest } = m;
      return { ...rest, loaded: { ...cap, proyectil: basic === undefined ? cap.proyectil : Math.min(cap.proyectil, basic) } };
    });
    return { ...raw, schemaVersion: 11, planets, missions };
  },
  // v11 → v12 (defensa planetaria por capas): flota defensora por defecto (toda la
  // flota de combate, 100 % de munición y 50 % de helio-3), búnkeres a 0, sin
  // defensas derribadas ni edificios dañados. Los nidos pasan a ser de
  // saqueadores, guardan el nombre del jefe y aparecen nidos nuevos repartidos por la galaxia.
  11: (raw) => {
    const planets = (raw.planets as Raw[]).map((p) => ({
      ...p, buildings: { ...emptyBuildings(), ...(p.buildings as Raw) },
      guard: (p.guard as Raw) ?? defaultGuard(), wrecked: (p.wrecked as Raw) ?? {}, buildingDamage: (p.buildingDamage as Raw) ?? {},
    })) as unknown as Planet[];
    const nests = ((raw.nests as Raw[]) ?? []).map((n) => ({
      ...n, type: (n.type as string) ?? "saqueadores", boss: (n.boss as string) ?? String(n.name).split(" de ").slice(1).join(" de "),
    })) as unknown as PirateNest[];
    const home = planets.find((p) => p.kind === "planeta")?.coords ?? planets[0]!.coords;
    const rng = createRng(((raw.seed as number) ^ 0x12ab34) >>> 0);
    const used = new Set(nests.map((n) => n.boss));
    let nextId = (raw.nextId as number) ?? 1;
    const now = (raw.now as number) ?? 0;
    for (let i = nests.length; i < 3 + PIRATES.extraNests; i++) {
      const free = PIRATE_NAMES.filter((x) => !used.has(x));
      const boss = free.length > 0 ? free[rng.int(free.length)]! : `Pirata ${nextId}`;
      used.add(boss);
      nests.push(spreadNest(raw.seed as number, rng, `n${nextId++}`, home, boss, now, raw.speed as GameSpeed));
    }
    return { ...raw, schemaVersion: 12, planets, nests, nextId };
  },
  // v12 → v13 (hélix): el helio-3 deja de ser combustible; las naves queman hélix,
  // que se refina en la Planta de hélix. Los asentamientos con extractor reciben la
  // planta al mismo nivel, la mitad del helio-3 guardado pasa a hélix y el antiguo
  // combustible de salto se convierte en hélix (en almacenes, misiones y mercados).
  12: (raw) => {
    const r = JSON.parse(JSON.stringify(raw).split('"combustible_salto"').join('"helix"')) as Raw;
    const planets = (r.planets as Raw[]).map((p) => {
      const b = { ...emptyBuildings(), ...(p.buildings as Raw) } as Record<string, number>;
      b.planta_helix = b.planta_helix || b.extractor_helio3 || 0;
      const res = { ...(p.resources as Record<string, number>) };
      const goods = { ...((p.goods as Record<string, number>) ?? {}) };
      const conv = Math.floor(Math.max(0, res.helio3 ?? 0) * 0.5 / HELIX.ratio);
      res.helio3 = Math.max(0, (res.helio3 ?? 0) - conv * HELIX.ratio);
      if (conv > 0) goods.helix = (goods.helix ?? 0) + conv;
      return { ...p, buildings: b, resources: res, goods, helixPct: (p.helixPct as number) ?? 100, refinery: p.refinery === "helix" ? null : p.refinery };
    });
    return { ...r, schemaVersion: 13, planets };
  },
  // v13 → v14 (baterías, depósito de hélix y logística): la energía guardada pasa a
  // baterías (25 de energía cada una) en los bienes del asentamiento; quien tenía
  // Banco de baterías recibe la Planta de baterías al mismo nivel, y quien tenía
  // tanque de helio-3, el Depósito de hélix al mismo nivel. Las flotas dejan de
  // tener víveres (sin límite de autonomía).
  13: (raw) => {
    const planets = (raw.planets as Raw[]).map((p) => {
      const b = { ...emptyBuildings(), ...(p.buildings as Raw) } as Record<string, number>;
      b.planta_baterias = b.planta_baterias || b.banco_baterias || 0;
      b.deposito_helix = b.deposito_helix || b.tanque_helio3 || 0;
      const goods = { ...((p.goods as Record<string, number>) ?? {}) };
      const bat = Math.floor(Math.max(0, (p.battery as number) ?? 0) / BATTERY.energy);
      if (bat > 0) goods.bateria = (goods.bateria ?? 0) + bat;
      const { battery: _b, ...rest } = p;
      return { ...rest, buildings: b, goods, batteryPct: (p.batteryPct as number) ?? 100 };
    });
    const missions = ((raw.missions as Raw[]) ?? []).map((m) => {
      const { suppliedUntil: _s, ...rest } = m;
      return rest;
    });
    return { ...raw, schemaVersion: 14, planets, missions };
  },
  // v14 → v15 (universo vivo): sucesos, mundos NPC y cautivos. Los nidos que ya
  // conocías siguen a la vista (la niebla de guerra solo tapa los nuevos).
  14: (raw) => {
    const planets = raw.planets as Raw[];
    const home = ((planets.find((p) => (p.kind ?? "planeta") === "planeta") ?? planets[0]) as Raw).coords as Coords;
    const nests = ((raw.nests as Raw[]) ?? []).map((n) => ({ ...n, seen: true }));
    const world = createWorld(raw.seed as number, home, raw.now as number, (raw.speed as number) ?? UNIVERSE_SPEED);
    return { ...raw, schemaVersion: 15, nests, world };
  },
  // v15 → v16 (minería por cúmulos y materiales): las naves grandes, la munición
  // especial y la investigación avanzada piden placas de titanio, componentes e
  // imanes. El planeta principal recibe una reserva para no quedarse parado
  // mientras monta la cadena (sonda minera → cúmulo → refinería).
  15: (raw) => {
    const planets = (raw.planets as Raw[]).map((p, i) => {
      if (i !== 0) return p;
      const goods = { ...((p.goods as Record<string, number>) ?? {}) };
      for (const [g, n] of Object.entries(MATERIALS_GRANT)) goods[g] = (goods[g] ?? 0) + n;
      return { ...p, goods };
    });
    return { ...raw, schemaVersion: 16, planets };
  },
  // v16 → v17 (cimientos): el planeta natal deja de ser «el primero de la
  // lista» y se guarda su id; y todo lo que es de un imperio (asentamientos,
  // misiones, rutas) guarda su dueño, preparando el multijugador.
  16: (raw) => {
    const planets = raw.planets as Raw[];
    const home = planets.find((p) => p.id === "p1") ?? planets.find((p) => p.kind === "planeta") ?? planets[0]!;
    const player = { ...((raw.player as Raw) ?? {}), id: PLAYER_ID } as Raw;
    if (typeof player.name !== "string") player.name = "Comandante";
    const own = (x: Raw) => ({ ...x, owner: PLAYER_ID });
    return {
      ...raw,
      schemaVersion: 17,
      player,
      homeId: home.id,
      planets: planets.map(own),
      missions: ((raw.missions as Raw[]) ?? []).map(own),
      routes: ((raw.routes as Raw[]) ?? []).map(own),
    };
  },
  // v17 → v18 (sensores): las incursiones ya no se ven al salir. Las que están
  // en vuelo ya las veías: se marcan detectadas al salir, con tu nivel actual
  // de Sensores, y su aviso ya salió.
  17: (raw) => {
    const level = ((raw.research as Raw)?.sensores as number) ?? 0;
    const nests = (raw.nests as Raw[]) ?? [];
    const civs = ((((raw.world as Raw)?.diplomacy as Raw)?.civs as Raw[]) ?? []);
    const raids = ((raw.raids as Raw[]) ?? []).map((r) => {
      const civ = civs.find((c) => c.id === r.civId);
      const nest = nests.find((n) => n.id === r.nestId);
      const source = (civ?.name ?? nest?.name) as string | undefined;
      return { ...r, detectedAt: r.launchAt, intelLevel: level, announced: true, ...(source ? { source } : {}), ...(r.civId ? { civ: true } : {}) };
    });
    return { ...raw, schemaVersion: 18, raids };
  },
  // v18 → v19 (terreno): postura orbital "media" en todas las defensas
  // planetarias. Media deja el terreno natural: nada cambia hasta que la toques.
  18: (raw) => {
    const planets = ((raw.planets as Raw[]) ?? []).map((p) => (p.guard ? { ...p, guard: { ...(p.guard as Raw), orbitalPosture: "media" } } : p));
    return { ...raw, schemaVersion: 19, planets };
  },
  // v19 → v20 (escombros): los informes de defensa guardan el planeta atacado,
  // para poder reciclar desde el informe. Los viejos lo sacan de su munición.
  19: (raw) => {
    const reports = ((raw.reports as Raw[]) ?? []).map((r) => {
      const pid = (r.ammoUsed as Raw | undefined)?.planetId;
      return r.kind === "defensa" && !r.planetId && typeof pid === "string" ? { ...r, planetId: pid } : r;
    });
    return { ...raw, schemaVersion: 20, reports };
  },
  // v20 → v21 (industria): la Refinería se queda solo con el hélix. Si tenía
  // nivel, la Fundición, la Laminadora, la Planta electromagnética y la Fábrica
  // de componentes heredan ese nivel (decisión 6), y la receta que usaba pasa
  // a las líneas equivalentes de la cadena: nada deja de producirse. Los
  // bienes guardados se conservan intactos.
  20: (raw) => {
    const planets = ((raw.planets as Raw[]) ?? []).map((p) => {
      const b = { ...((p.buildings as Raw) ?? {}) } as Record<string, number>;
      const lvl = b.refineria ?? 0;
      const recipe = p.refinery as string | null | undefined;
      const out: Raw = { ...p, refinery: recipe === "helix" ? "helix" : null };
      if (lvl <= 0) return out;
      for (const id of ["fundicion", "laminadora", "planta_electromagnetica", "fabrica_componentes"]) b[id] = Math.max(b[id] ?? 0, lvl);
      out.buildings = b;
      const lines = REFINERY_TO_LINES[recipe ?? ""];
      if (lines) out.industry = { lines: { ...lines } };
      return out;
    });
    return { ...raw, schemaVersion: 21, planets };
  },
  // v21 → v22 (almacenes por categoría y Bóveda): el Almacén de bienes se
  // divide en los almacenes de menas, intermedios y refinados, que heredan su
  // nivel (decisión 10) y comparten su casilla; el combustible sigue en el
  // Almacén de hélix, con su nivel. Las obras en cola del Almacén de bienes
  // pasan al de refinados y su daño de bombardeo, a los tres. Los bienes
  // guardados se conservan aunque superen el tope nuevo. Sin Bóveda todavía.
  // Las celdas de energía pasan a cargarse en el Cargador de celdas (con
  // energía de la red, no con baterías): lo recibe al nivel del Arsenal.
  21: (raw) => {
    const planets = ((raw.planets as Raw[]) ?? []).map((p) => {
      const b = { ...((p.buildings as Raw) ?? {}) } as Record<string, number>;
      const lvl = b.almacen_bienes ?? 0;
      delete b.almacen_bienes;
      for (const id of GOODS_STORE_IDS) b[id] = Math.max(b[id] ?? 0, lvl);
      // Las celdas ya no se cargan con baterías: quien tenía Arsenal recibe el Cargador de celdas a su nivel.
      b.cargador_celdas = Math.max(b.cargador_celdas ?? 0, b.fabrica_municion ?? 0);
      const queue = ((p.queue as Raw[]) ?? []).map((q) => (q.building === "almacen_bienes" ? { ...q, building: "almacen_refinados" } : q));
      const out: Raw = { ...p, buildings: b, queue };
      const dmg = p.buildingDamage as Record<string, number> | undefined;
      if (dmg && dmg.almacen_bienes !== undefined) {
        const d = { ...dmg };
        for (const id of GOODS_STORE_IDS) d[id] = Math.max(d[id] ?? 0, dmg.almacen_bienes);
        delete d.almacen_bienes;
        out.buildingDamage = d;
      }
      return out;
    });
    return { ...raw, schemaVersion: 22, planets };
  },
  // v22 → v23 (capital y colonias especializadas): cada planeta recibe su
  // bioma (de la semilla; el natal, equilibrado). La capital recibe el Alto
  // Mando al nivel que cubre los asentamientos que ya tienes (ninguna
  // penalización nada más cargar) y el Astillero Capital al nivel de su
  // Astillero orbital. Las naves capitales que ya tengas se quedan.
  22: (raw) => {
    const seed = raw.seed as number;
    const homeId = (raw.homeId as string) ?? ((raw.planets as Raw[])?.[0]?.id as string);
    const list = (raw.planets as Raw[]) ?? [];
    const home = list.find((p) => p.id === homeId);
    const hc = home?.coords as Coords | undefined;
    let used = 0;
    for (const p of list) {
      if (p.id === homeId) continue;
      used += COMMAND.cost[(p.kind as "planeta" | "luna" | "puesto") ?? "planeta"] ?? 0;
    }
    const admin = ((raw.research as Raw)?.administracion_imperial as number) ?? 0;
    const planets = list.map((p) => {
      const out: Raw = { ...p };
      if ((p.kind ?? "planeta") === "planeta" && !p.biome) {
        if (p.id === homeId) out.biome = "equilibrado";
        else {
          const c = p.coords as Coords;
          const body = findBody(generateSystem(seed, c.galaxy, c.system, hc), p.body as string);
          const biome = body?.biome ?? biomeOf(seed, c.galaxy, c.system, p.body as string, p.bodyType as string);
          if (biome) out.biome = biome;
        }
      }
      if (p.id === homeId) {
        const b = { ...((p.buildings as Raw) ?? {}) } as Record<string, number>;
        b.alto_mando = Math.max(b.alto_mando ?? 0, altoMandoFor(used, admin));
        b.astillero_capital = Math.max(b.astillero_capital ?? 0, b.astillero_orbital ?? 0);
        out.buildings = b;
      }
      return out;
    });
    return { ...raw, schemaVersion: 23, planets };
  },
  // v23 → v24 (eras del Alto Mando y nivel de poder): la capital sube el Alto
  // Mando hasta la era que ya abre todo lo que tienes construido y las naves
  // que ya tienes (nada deja de funcionar). Los topes de nivel por era no se
  // regalan: lo que ya pasa del tope se queda, pero no se mejora hasta subir
  // de era. El poder empieza a recordarse al cargar y la Gloria en 1.000.
  23: (raw) => {
    const list = (raw.planets as Raw[]) ?? [];
    const homeId = (raw.homeId as string) ?? (list[0]?.id as string);
    let need = 0;
    const units = (r: unknown) => { for (const id of Object.keys((r as Record<string, number>) ?? {})) need = Math.max(need, unitEra(id)); };
    for (const p of list) {
      for (const [b, n] of Object.entries((p.buildings as Record<string, number>) ?? {})) if (n > 0) need = Math.max(need, BUILDING_ERA[b as keyof typeof BUILDING_ERA] ?? 0);
      units(p.ships);
      for (const d of (p.damaged as { id: string }[]) ?? []) need = Math.max(need, unitEra(d.id));
    }
    for (const m of (raw.missions as Raw[]) ?? []) units(m.ships);
    const planets = list.map((p) => {
      if (p.id !== homeId) return p;
      const b = { ...((p.buildings as Raw) ?? {}) } as Record<string, number>;
      b.alto_mando = Math.min(ERAS.length, Math.max(b.alto_mando ?? 0, need));
      return { ...p, buildings: b };
    });
    return { ...raw, schemaVersion: 24, planets, glory: (raw.glory as number) ?? 1000 };
  },
  // v24 → v25 (Fase 6, bases lunares estratégicas): la Red Phalanx lunar empieza
  // a 0 en todos los asentamientos. Las lunas de gigantes gaseosos que ya eran
  // puestos avanzados se quedan como están; el refinado lunar y el muelle
  // avanzado no guardan nada.
  24: (raw) => {
    const planets = ((raw.planets as Raw[]) ?? []).map((p) => {
      const b = { ...((p.buildings as Raw) ?? {}) } as Record<string, number>;
      b.phalanx_lunar = b.phalanx_lunar ?? 0;
      return { ...p, buildings: b };
    });
    return { ...raw, schemaVersion: 25, planets };
  },
  // v25 → v26 (Fase 7, rutas logísticas v2): cada ruta pasa a tener reglas.
  // Lo que dejaba en el origen (`keep`) es el umbral de una regla de
  // «exportar» por recurso, y si llevaba bienes, una regla «exportar todos los
  // bienes». Las naves siguen siendo las mismas (fijas).
  25: (raw) => {
    const routes = ((raw.routes as Raw[]) ?? []).map((r) => {
      const keep = (r.keep as Record<string, number>) ?? {};
      const rules: Raw[] = ["ferrita", "silicio", "helio3"].map((item) => ({ item, mode: "exportar", level: Math.max(0, Math.floor(keep[item] ?? 0)) }));
      if (r.goods) rules.push({ item: "bienes", mode: "exportar", level: 0 });
      const { keep: _k, goods: _g, ...rest } = r;
      return { ...rest, rules, assign: "fijas", ships: (r.ships as Raw) ?? {}, pause: null, sent: 0 };
    });
    return { ...raw, schemaVersion: 26, routes };
  },
  // v26 → v27 (puestos avanzados): Antena de espacio profundo y Muelle de atraque
  // a 0; los puestos que ya estaban en un planeta toman el bioma del planeta
  // (marca qué industria admiten). Lo demás sigue igual: las colonizadoras en
  // camino a montar un puesto lo siguen montando.
  26: (raw) => {
    const seed = raw.seed as number;
    const list = (raw.planets as Raw[]) ?? [];
    const homeId = (raw.homeId as string) ?? (list[0]?.id as string);
    const home = list.find((p) => p.id === homeId)?.coords as { galaxy: number; system: number; position: number } | undefined;
    const planets = list.map((p) => {
      const b = { ...((p.buildings as Raw) ?? {}) } as Record<string, number>;
      b.antena_espacio = b.antena_espacio ?? 0;
      b.muelle_atraque = b.muelle_atraque ?? 0;
      const out: Raw = { ...p, buildings: b };
      if (p.kind === "puesto" && !p.biome) {
        const c = p.coords as { galaxy: number; system: number };
        const body = findBody(generateSystem(seed, c.galaxy, c.system, home), p.body as string);
        if (body?.kind === "planeta" && body.biome) out.biome = body.biome;
      }
      return out;
    });
    return { ...raw, schemaVersion: 27, planets };
  },
  // v27 → v28 (Fase 8 · combate): investigación Guerra electrónica a 0. Las
  // órdenes de fuego, papeles entre flotas y bienes en los escombros son
  // campos nuevos opcionales: sin ellos, «equilibrado», «asaltar» y escombros
  // sin bienes (las misiones en vuelo y los informes viejos no cambian).
  27: (raw) => {
    const research = { ...((raw.research as Raw) ?? {}) } as Record<string, number>;
    research.guerra_electronica = research.guerra_electronica ?? 0;
    return { ...raw, schemaVersion: 28, research };
  },
  // v28 → v29 (Fase 8B): tres tipos de fragata y tres de destructor. Las tuyas de
  // los tipos retirados (y los destructores de antes, rediseñados) se reparten a
  // partes iguales entre los tres tipos nuevos de su familia; las de piratas y
  // mundos NPC pasan al tipo de combate. Fuerzas de tarea: lista vacía.
  28: (raw) => ({ ...redistributeRetired(raw), schemaVersion: 29, taskForces: (raw.taskForces as unknown[]) ?? [] }),
  // v29 → v30: las flotas ya no tienen puestos; se limita cuántas flotas de
  // combate hay fuera a la vez (Estado mayor, que no pasa del Alto Mando).
  // Mando de escuadras e Intendencia (que solo daban puestos) desaparecen: lo
  // invertido en ellas (y lo pagado si estaban en cola) vuelve a la capital.
  29: (raw) => {
    const research = { ...((raw.research as Raw) ?? {}) } as Record<string, number>;
    const refund = { ferrita: 0, silicio: 0, helio3: 0 };
    for (const [tech, def] of Object.entries(RETIRED_TECHS)) {
      for (let lvl = 1; lvl <= (research[tech] ?? 0); lvl++) {
        const k = def.growth ** (lvl - 1);
        for (const r of ["ferrita", "silicio", "helio3"] as const) refund[r] += Math.floor(def.base[r] * k);
      }
      delete research[tech];
    }
    const queue = ((raw.researchQueue as Raw[]) ?? []).filter((q) => {
      if (!RETIRED_TECHS[q.tech as string]) return true;
      const paid = (q.paid as Record<string, number>) ?? {};
      for (const r of ["ferrita", "silicio", "helio3"] as const) refund[r] += paid[r] ?? 0;
      return false;
    });
    const planets = ((raw.planets as Raw[]) ?? []).map((p) => {
      if (p.id !== raw.homeId) return p;
      const res = { ...((p.resources as Record<string, number>) ?? {}) };
      for (const r of ["ferrita", "silicio", "helio3"] as const) res[r] = (res[r] ?? 0) + refund[r];
      return { ...p, resources: res };
    });
    return { ...raw, schemaVersion: 30, research, researchQueue: queue, planets };
  },
  // v30 → v31: escuadrones con órdenes dentro de las flotas, las misiones y la
  // defensa del planeta. Son opcionales: sin escuadrones todo ataca como antes.
  30: (raw) => ({ ...raw, schemaVersion: 31 }),
  // v31 → v32 (Fase 9): bloqueos orbitales. Nidos y civilizaciones empiezan
  // sin recordar nada de tu flota (IA adaptativa): aprenden en las próximas batallas.
  31: (raw) => ({ ...raw, schemaVersion: 32, blockades: (raw.blockades as unknown[]) ?? [] }),
  // v32 → v33 (Fase 10): plantillas de misión del asistente. Empiezan vacías.
  32: (raw) => ({ ...raw, schemaVersion: 33, missionTemplates: (raw.missionTemplates as unknown[]) ?? [] }),
  // v33 → v34: Dique de reparaciones, con su propia cola. El edificio empieza a
  // nivel 0 y lo que ya se reparaba en los astilleros termina allí.
  33: (raw) => ({
    ...raw, schemaVersion: 34,
    planets: ((raw.planets as Raw[]) ?? []).map((p) => ({ ...p, production: { ...emptyProduction(), ...((p.production as Raw) ?? {}) } })),
  }),
  // v34 → v35 (tregua pirata): los nidos ya no atacan cada uno por su cuenta.
  // Las incursiones en vuelo siguen su camino; tras la última empieza una tregua entera.
  34: (raw) => {
    const last = ((raw.raids as Raw[]) ?? []).filter((r) => !r.civId).reduce((a, r) => Math.max(a, r.arriveAt as number), raw.now as number);
    return { ...raw, schemaVersion: 35, piratesCalmUntil: last + (PIRATES.calmH * 3_600_000) / ((raw.speed as number) ?? UNIVERSE_SPEED) };
  },
  // v35 → v36 (centros principales): lo que ya tenía edificios recibe gratis su
  // centro, al nivel que piden los edificios que hay. Así nada se bloquea (ni la
  // luna con su única casilla ocupada). Una luna vacía recibe los suministros
  // con los que se paga la Base lunar. Los envíos se crean solos al avanzar.
  35: (raw) => ({
    ...raw, schemaVersion: 36,
    planets: ((raw.planets as Raw[]) ?? []).map((p) => {
      if (p.id === raw.homeId) return p;
      const kind = (p.kind as BodyOwnership) ?? "planeta";
      const center = CENTER_OF[kind];
      const buildings = { ...(p.buildings as Record<string, number>) };
      const queue = (p.queue as { building: BuildingId }[] | undefined) ?? [];
      const has = [...BUILDING_IDS.filter((b) => (buildings[b] ?? 0) > 0), ...queue.map((q) => q.building)].filter((b) => b !== center);
      const need = has.length > 0 ? Math.max(1, ...has.map(centerTier)) : 0;
      buildings[center] = Math.max(buildings[center] ?? 0, need);
      const res = p.resources as Resources;
      const resources = buildings[center]! > 0 ? res : Object.fromEntries(RESOURCES.map((r) => [r, Math.max(res[r] ?? 0, CENTER_SUPPLIES[r])]));
      return { ...p, buildings, resources, ...(kind === "luna" ? { fields: COLONIES.moonFieldsPerLevel * buildings[center]! } : {}) };
    }),
  }),
};

/** Investigaciones retiradas en la v30 (solo daban puestos de flota) y su coste, para devolverlo. */
export const RETIRED_TECHS: Record<string, { base: { ferrita: number; silicio: number; helio3: number }; growth: number }> = {
  mando_escuadras: { base: { ferrita: 2500, silicio: 2000, helio3: 800 }, growth: 2 },
  intendencia: { base: { ferrita: 1500, silicio: 2000, helio3: 1000 }, growth: 2 },
};

/** Partes de la partida que son tuyas: ahí las naves retiradas se reparten entre los tres tipos. */
const PLAYER_PARTS = new Set(["planets", "missions", "fleetGroups", "routes", "taskForces"]);

/**
 * Migración v28 → v29: cambia los tipos retirados de fragata y destructor por
 * los nuevos. En lo tuyo, cada grupo de naves se reparte a partes iguales entre
 * los tres tipos de su familia (lo que sobra, primero al de combate); en lo
 * ajeno, todo va al tipo de combate. Los informes no se tocan.
 */
export function redistributeRetired(raw: Raw): Raw {
  const out: Raw = { ...raw };
  for (const [k, v] of Object.entries(raw)) {
    if (k === "reports") continue;
    out[k] = retireNode(v, PLAYER_PARTS.has(k));
  }
  return out;
}

function familyOf(id: unknown, share: boolean): "fragata" | "destructor" | undefined {
  if (typeof id !== "string") return undefined;
  return RETIRED_TO_FAMILY[id] ?? (share && id === "destructor" ? "destructor" : undefined);
}

function retireNode(node: unknown, share: boolean): unknown {
  if (Array.isArray(node)) {
    const turn: Record<string, number> = {};
    return node.map((x) => {
      if (x && typeof x === "object" && !Array.isArray(x)) {
        const o = x as Raw;
        const fam = familyOf(o.id, share);
        if (fam && typeof o.hull === "number") {
          // Una nave dañada: por turnos entre los tres tipos.
          const types = SHIP_FAMILIES[fam];
          const i = share ? (turn[fam] = (turn[fam] ?? -1) + 1) % types.length : 0;
          return retireNode({ ...o, id: types[i] }, share);
        }
      }
      return retireNode(x, share);
    });
  }
  if (!node || typeof node !== "object") return node;
  const o: Raw = { ...(node as Raw) };
  for (const key of ["flagship", "unitId", "classId"]) {
    const fam = familyOf(o[key], share);
    if (fam && !(key === "flagship" && o[key] === "destructor")) o[key] = SHIP_FAMILIES[fam][0];
  }
  if (o.crews && typeof o.crews === "object") o.crews = retireCrews(o.crews as Record<string, number>, share);
  const pools: Partial<Record<"fragata" | "destructor", number>> = {};
  for (const [k, v] of Object.entries(o)) {
    const fam = typeof v === "number" ? familyOf(k, share) : undefined;
    if (!fam) continue;
    pools[fam] = (pools[fam] ?? 0) + (v as number);
    delete o[k];
  }
  for (const [fam, pool] of Object.entries(pools) as ["fragata" | "destructor", number][]) {
    const types = SHIP_FAMILIES[fam];
    if (!share) {
      o[types[0]!] = ((o[types[0]!] as number) ?? 0) + pool;
      continue;
    }
    const each = Math.floor(pool / types.length);
    let rest = pool - each * types.length;
    for (const t of types) {
      const n = each + (rest > 0 ? 1 : 0);
      if (rest > 0) rest--;
      if (n > 0) o[t] = ((o[t] as number) ?? 0) + n;
    }
  }
  for (const [k, v] of Object.entries(o)) if (k !== "crews" && v && typeof v === "object") o[k] = retireNode(v, share);
  return o;
}

/** Tripulaciones: cada tipo nuevo hereda el mejor nivel de los de su familia. */
function retireCrews(crews: Record<string, number>, share: boolean): Record<string, number> {
  const out = { ...crews };
  for (const [fam, types] of Object.entries(SHIP_FAMILIES)) {
    const ids = Object.keys(crews).filter((id) => familyOf(id, true) === fam);
    if (ids.length === 0) continue;
    const best = Math.max(...ids.map((id) => crews[id] ?? 0));
    for (const t of share ? types : types.slice(0, 1)) out[t] = Math.max(out[t] ?? 0, best);
    for (const id of ids) if (RETIRED_TO_FAMILY[id]) delete out[id];
  }
  return out;
}

/** Almacenes que heredan el nivel del Almacén de bienes (migración v21 → v22). */
const GOODS_STORE_IDS = ["almacen_menas", "almacen_intermedios", "almacen_refinados"];

/** Líneas de la cadena que sustituyen a cada receta antigua de la Refinería (migración v20 → v21). */
export const REFINERY_TO_LINES: Record<string, Record<string, number>> = {
  aleaciones: { f_aleacion_bruta: 100, l_aleaciones: 100 },
  componentes: { f_lingote_cobre: 100, e_circuito: 100, c_componentes_basico: 100 },
  placas_titanio: { f_lingote_titanio: 100, f_aleacion_bruta: 50, l_placas_titanio: 100 },
  imanes: { f_lingote_cobre: 100, e_polvo_neodimio: 100, e_imanes: 100 },
};

/** Reserva de materiales que reciben las partidas de antes de la v16. */
export const MATERIALS_GRANT: Record<string, number> = { placas_titanio: 300, componentes: 200, imanes: 60, cobre: 500, titanita: 400, neodimio: 80 };

export function serialize(state: GameState): string {
  return JSON.stringify(state);
}

export function deserialize(json: string): GameState {
  let raw = JSON.parse(json) as Record<string, unknown>;
  let v = raw.schemaVersion as number;
  if (typeof v !== "number") throw new Error("Partida no válida: falta schemaVersion");
  if (v > SCHEMA_VERSION) throw new Error(`La partida es de una versión más nueva (${v}) que el juego (${SCHEMA_VERSION})`);
  while (v < SCHEMA_VERSION) {
    const m = MIGRATIONS[v];
    if (!m) throw new Error(`No hay migración desde la versión ${v}`);
    raw = m(raw);
    v = raw.schemaVersion as number;
  }
  if (!Array.isArray(raw.planets) || typeof raw.now !== "number") throw new Error("Partida no válida");
  // Edificios nuevos dentro de la misma versión: empiezan a nivel 0.
  for (const p of raw.planets as Raw[]) p.buildings = { ...emptyBuildings(), ...(p.buildings as Raw) };
  // Y las investigaciones nuevas, a nivel 0.
  raw.research = { ...emptyResearch(), ...((raw.research as Raw) ?? {}) };
  return raw as unknown as GameState;
}

const slotKey = (slot: string) => `nova-command/partida/${slot}`;

export async function saveGame(storage: StorageAdapter, slot: string, state: GameState): Promise<void> {
  await storage.save(slotKey(slot), serialize(state));
}

/** Carga una partida y la pone al día con el reloj real (lo que pasó sin conexión). */
export async function loadGame(storage: StorageAdapter, slot: string, nowMs: number): Promise<GameState | null> {
  const json = await storage.load(slotKey(slot));
  if (json === null) return null;
  return advance(deserialize(json), nowMs);
}
