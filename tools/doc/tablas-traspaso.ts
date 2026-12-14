/**
 * Genera las tablas del Apéndice A de docs/TRASPASO.md a partir de los datos del motor.
 * Uso: npx tsx tools/doc/tablas-traspaso.ts > tablas.md
 */
import * as E from "../../packages/engine/src/index";
const out: string[] = [];
const p = (s = "") => out.push(s);
const res = (r: any) => r ? [r.ferrita && `${r.ferrita} Fe`, r.silicio && `${r.silicio} Si`, r.helio3 && `${r.helio3} He3`].filter(Boolean).join(" · ") || "0" : "";
const rec = (r: any) => r ? Object.entries(r).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(", ") : "";
const esc = (s: any) => String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");

p("### A1. Edificios (`data/buildings.ts`)");
p("Coste del nivel N = coste base · crecimiento^(N−1). «Dónde»: planeta/luna/puesto (sin dato = solo planeta). «Luna máx.»: nivel máximo en luna pequeña/mediana/grande.");
p();
p("| id | Nombre | Tipo | Coste base | Crec. | Requisitos | Dónde | Luna máx. | Efecto numérico | Casillas |");
p("|---|---|---|---|---|---|---|---|---|---|");
for (const b of Object.values(E.BUILDINGS) as any[]) {
  const reqs = [rec(b.requires), b.requiresTech && "tec: " + rec(b.requiresTech), b.requiresTrait && "rasgo: " + b.requiresTrait].filter(Boolean).join("; ");
  const eff = [b.produces && `produce ${b.produces.resource} f=${b.produces.factor}`, b.energyUse && `consume ${b.energyUse}`, b.energyOut && `energía +${b.energyOut}`, b.battery && `baterías f=${b.battery}`, b.stores && `almacena ${b.stores}`, b.protects && `protege ${b.protects.resource} f=${b.protects.factor}`].filter(Boolean).join("; ");
  p(`| \`${b.id}\` | ${b.name} | ${b.kind} | ${res(b.baseCost)} | ${b.costGrowth} | ${esc(reqs)} | ${(b.onlyOn ?? ["planeta"]).join("/")} | ${b.moonMax ? b.moonMax.join("/") : ""} | ${eff} | ${b.fields ?? 1} |`);
}
p();
p("### A2. Investigaciones (`data/research.ts`)");
p("Coste del nivel N = base · crecimiento^(N−1). «Lab»: nivel de laboratorio del planeta que investiga. «Materiales»: bienes que pide desde el nivel indicado (`data/materials.ts`, TECH_MATERIALS).");
p();
p("| id | Nombre | Rama | Coste base | Crec. | Lab | Requisitos | Materiales | Efecto (texto del juego) |");
p("|---|---|---|---|---|---|---|---|---|");
for (const t of Object.values(E.TECHS) as any[]) {
  const tm = (E as any).TECH_MATERIALS[t.id];
  p(`| \`${t.id}\` | ${t.name} | ${t.branch} | ${res(t.baseCost)} | ${t.costGrowth} | ${t.lab} | ${rec(t.requires)} | ${tm ? `desde nv ${tm.from}: ${rec(tm.goods)}` : ""} | ${esc(t.effect)} |`);
}
p();
const wsum = (c: any) => (c.weapons ?? []).map((w: any) => `${w.shots}× ${w.name} (${E.sizeOf(w)}, ${w.damage} ${w.type}${w.onlyTags ? ", solo " + w.onlyTags.join("/") : ""}${w.round1Only ? ", ronda 1" : ""})`).join("; ");
const specials = (c: any, pd: any) => [
  c.cargo && `bodega ${c.cargo}`, c.fuel && `consumo ${c.fuel}/1000`, c.mining && `minería ${c.mining.rate}/h bodega ${c.mining.hold}${c.mining.rare ? " raros " + c.mining.rare : ""}${c.mining.focus ? " foco " + c.mining.focus : ""}`,
  c.logistics && `logística ${JSON.stringify(c.logistics)}`, c.holds && `bodegas ${JSON.stringify(c.holds)}`, c.repair && `reparación ${JSON.stringify(c.repair)}`,
  E.hangarOf(c.id) && `hangar ${E.hangarOf(c.id)}`, c.energyOut && `energía +${c.energyOut}`, c.energyUse && `consume ${c.energyUse}`, c.civil && "civil", pd?.maxPerPlanet && `máx ${pd.maxPerPlanet}/planeta`, c.section && `sección ${c.section}`, c.immobile && "fija",
].filter(Boolean).join("; ");
p("### A3. Naves (`data/ships.ts` + `data/production.ts`)");
p("Clase S/M/L/XL según `hullClassOf`. Blindaje según `armorOf`. Materiales según `unitGoodsCost` (`data/materials.ts`). Velocidad base sin tecnologías.");
p();
p("| id | Nombre | Instalación nv | Tecnologías | Clase | Etiquetas | Coste | Materiales | Casco | Escudo | Blindaje | Vel. | Puntos | Armas | Otros |");
p("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|");
for (const pd of E.PRODUCTION as any[]) {
  if (pd.facility === "centro_defensa" || pd.facility === "fabrica_municion") continue;
  const c = (E.SHIP_CLASSES as any)[pd.id]; if (!c) { p(`| \`${pd.id}\` | (sin clase) |`); continue; }
  p(`| \`${c.id}\`${c.variantOf ? ` (var. de ${c.variantOf})` : ""} | ${c.name} | ${pd.facility} ${pd.level} | ${rec(pd.tech)} | ${E.hullClassOf(c)} | ${c.tags.join(",")} | ${res(c.cost)} | ${rec(E.unitGoodsCost(c.id, c.cost))} | ${c.hull} | ${c.shield} ${c.shieldType} | ${E.armorOf(c)} | ${c.speed} | ${c.sizePoints} | ${esc(wsum(c))} | ${esc(specials(c, pd))} |`);
}
p();
p("### A4. Defensas (`centro_defensa`)");
p();
p("| id | Nombre | Centro nv | Tecnologías | Coste | Casco | Escudo | Blindaje | Armas | Otros |");
p("|---|---|---|---|---|---|---|---|---|---|");
for (const pd of E.PRODUCTION as any[]) {
  if (pd.facility !== "centro_defensa") continue;
  const c = (E.SHIP_CLASSES as any)[pd.id];
  p(`| \`${c.id}\` | ${c.name} | ${pd.level} | ${rec(pd.tech)} | ${res(c.cost)} | ${c.hull} | ${c.shield} ${c.shieldType} | ${E.armorOf(c)} | ${esc(wsum(c))} | ${esc(specials(c, pd))} |`);
}
p();
p("Clases de nave que existen en `SHIP_CLASSES` pero no se fabrican (solo NPC/piratas o restos):");
const prodIds = new Set((E.PRODUCTION as any[]).map((x) => x.id));
p(Object.keys(E.SHIP_CLASSES).filter((k) => !prodIds.has(k)).map((k) => "`" + k + "`").join(", ") || "(ninguna)");
p();
p("### A5. Munición especial (lotes de 50 cargas, `data/ammo.ts` + `data/damage.ts`)");
p();
p("| Tipo | Lote | Fábrica nv | Tecnologías | Coste del lote | Materiales | Daño | Penetr. | Puntería | armorPen | Otros | Familias |");
p("|---|---|---|---|---|---|---|---|---|---|---|---|");
for (const r of E.AMMO_RECIPES as any[]) {
  const a = (E.AMMO_TYPES as any)[r.type];
  p(`| ${a.name} (\`${r.type}\`) | \`${r.lotId}\` | ${r.factory} | ${rec(r.tech)} | ${res(r.cost)} | ${rec((E as any).AMMO_MATERIALS[r.lotId] ?? (E as any).AMMO_MATERIALS[r.type])} | ${a.damage} | ${a.penetration} | ${a.accuracy} | ${a.armorPen ?? 1} | ${[a.vsHull && "vsCasco " + a.vsHull, a.vsShield && "vsEscudo " + a.vsShield, a.damageType && "→" + a.damageType].filter(Boolean).join(", ")} | ${(E.ammoFamilies(a)).join(", ")} |`);
}
p();
p("### A6. Bienes, precios de referencia, volúmenes y recetas (`data/goods.ts`)");
p();
p("| Bien | Nombre | Precio ref. (créditos) | Volumen | Bodega |");
p("|---|---|---|---|---|");
for (const i of E.ITEMS as any[]) p(`| \`${i}\` | ${(E.ITEM_NAMES as any)[i]} | ${(E.REF_PRICE as any)[i]} | ${(E.ITEM_VOLUME as any)[i]} | ${E.holdOf(i)} |`);
p();
p("| Receta refinería | Entradas por unidad | Ritmo/h a x1 nv1 | Tecnología |");
p("|---|---|---|---|");
for (const r of Object.values(E.RECIPES) as any[]) p(`| \`${r.id}\` | ${rec(r.inputs)} | ${r.rate} | ${rec(r.tech)} |`);
p();
p("### A7. Piratas");
p();
p("| Nivel | Nombre | Naves | Defensas | Pilotos | Jefe | Botín | Recompensa | Incursiones desde día (x1) |");
p("|---|---|---|---|---|---|---|---|---|");
for (const t of E.PIRATE_TIERS as any[]) p(`| ${t.tier} | ${t.name} | ${rec(t.ships)} | ${rec(t.defenses)} | ${t.pilots} | ${t.commander} | ${res(t.loot)} | ${t.bounty} | ${t.raidsFromDay} |`);
p();
p("| Clase de banda | Naves × | Defensas × | Botín × | Intervalo incursiones × | Cazas extra/fragata | Objetivos |");
p("|---|---|---|---|---|---|---|");
for (const n of Object.values(E.NEST_TYPES) as any[]) p(`| ${n.name} (\`${n.id}\`) | ${n.ships} | ${n.defenses} | ${n.loot} | ${n.raidEvery} | ${n.fighters ?? ""} | ${rec(n.objectives)} |`);
p();
p("### A8. Constantes de equilibrio (valores exactos del código)");
const consts: Record<string, any> = {
  "UNIVERSE_SPEED (game/state.ts)": E.UNIVERSE_SPEED, "SCHEMA_VERSION": E.SCHEMA_VERSION,
  "PASSIVE_PRODUCTION / BASE_STORAGE / MINE_BONUS / HOME_FIELDS / START_CREDITS / MAX_QUEUE": { PASSIVE_PRODUCTION: E.PASSIVE_PRODUCTION, BASE_STORAGE: E.BASE_STORAGE, MINE_BONUS: E.MINE_BONUS, HOME_FIELDS: E.HOME_FIELDS, START_CREDITS: E.START_CREDITS, MAX_QUEUE: E.MAX_QUEUE, BUILD_TIME_DIVISOR: E.BUILD_TIME_DIVISOR },
  "TECH_BONUS / RESEARCH_DIVISOR": { ...E.TECH_BONUS, RESEARCH_DIVISOR: E.RESEARCH_DIVISOR, MAX_RESEARCH_QUEUE: E.MAX_RESEARCH_QUEUE },
  "Producción (data/production.ts)": { UNIT_TIME_DIVISOR: E.UNIT_TIME_DIVISOR, MAX_PRODUCTION_QUEUE: E.MAX_PRODUCTION_QUEUE, DEFENSE_REBUILD: E.DEFENSE_REBUILD, REPAIR_COST_FRACTION: E.REPAIR_COST_FRACTION, SATELLITE_LOSSES: E.SATELLITE_LOSSES, BUILDING_REPAIR_FRACTION: E.BUILDING_REPAIR_FRACTION },
  "COMBAT (combat/battle.ts)": E.COMBAT, "SIEGE": E.SIEGE, "SPACE_APPROACH": E.SPACE_APPROACH,
  "Armas: FAMILIES": E.FAMILIES, "SIZES": E.SIZES, "EVASION": E.EVASION, "PEN_TABLE": E.PEN_TABLE, "ARMOR_RULES": E.ARMOR_RULES, "ARMOR (por clase)": E.ARMOR, "HANGAR": E.HANGAR, "COMBAT_BURN": E.COMBAT_BURN, "VARIANT_COST": E.VARIANT_COST,
  "SHIELD_TYPES / ARMOR_RESISTS / SHIELD_MULT / HULL_MULT": { SHIELD_TYPES: E.SHIELD_TYPES, ARMOR_RESISTS: E.ARMOR_RESISTS, SHIELD_MULT: E.SHIELD_MULT, HULL_MULT: E.HULL_MULT },
  "TERRAINS / DOCTRINE_MATRIX": { TERRAINS: E.TERRAINS, DOCTRINE_MATRIX: E.DOCTRINE_MATRIX },
  "Formaciones: ROWS / DEFAULT_FORMATIONS": { ROWS: E.ROWS, DEFAULT_FORMATIONS: E.DEFAULT_FORMATIONS },
  "Munición básica: BASIC_AMMO / SUPPLY_DEPOT / AMMO_LOT / MAGAZINE_PER_LEVEL / CELL_DISCHARGE": { BASIC_AMMO: E.BASIC_AMMO, SUPPLY_DEPOT: E.SUPPLY_DEPOT, AMMO_LOT: E.AMMO_LOT, MAGAZINE_PER_LEVEL: E.MAGAZINE_PER_LEVEL, CELL_DISCHARGE: E.CELL_DISCHARGE },
  "Hélix / baterías / almacén de bienes": { HELIX: E.HELIX, BATTERY: E.BATTERY, GOODS_STORE: E.GOODS_STORE, STORED_GOODS: E.STORED_GOODS, RARE_FACTOR: E.RARE_FACTOR, RARE_YIELD: E.RARE_YIELD },
  "Viajes y combustible (game/fleet.ts)": { FUEL_RATE: E.FUEL_RATE, FUEL_TANK_KM: E.FUEL_TANK_KM, DRIFT_SLOWDOWN: E.DRIFT_SLOWDOWN, WARSHIP_AMMO_HOLD: E.WARSHIP_AMMO_HOLD, CARGO_MISSIONS: E.CARGO_MISSIONS, INTERCEPT: E.INTERCEPT, DOCKED_LOSS: E.DOCKED_LOSS, SALVAGE_PER_POINT: E.SALVAGE_PER_POINT },
  "Puestos de flota": { SLOT_TECH: E.SLOT_TECH, SLOT_PROFILES: E.SLOT_PROFILES, FLAGSHIP_BONUS: E.FLAGSHIP_BONUS },
  "MINING (game/fleet.ts)": E.MINING,
  "Asteroides (data/asteroids.ts)": { ASTEROIDS: E.ASTEROIDS, ORE_INFO: E.ORE_INFO },
  "Materiales (data/materials.ts)": { SHIP_MATERIAL_SHARE: E.SHIP_MATERIAL_SHARE, CIVIL_MATERIAL_SHARE: E.CIVIL_MATERIAL_SHARE, MATERIALS_GRANT: E.MATERIALS_GRANT },
  "Ejército (game/army.ts)": { BATTLE_XP: E.BATTLE_XP, OFFICERS: E.OFFICERS, OFFICER_TRAITS: E.OFFICER_TRAITS },
  "Experiencia (experience.ts)": { STARS_PER_LEVEL: E.STARS_PER_LEVEL, XP_BASE: E.XP_BASE, XP_GROWTH: E.XP_GROWTH, PILOT_RANKS: E.PILOT_RANKS, OFFICER_RANKS: E.OFFICER_RANKS },
  "PIRATES": E.PIRATES, "OBJECTIVES": E.OBJECTIVES,
  "Colonias (game/colonies.ts)": E.COLONIES,
  "Comercio: TRADE / ROUTE_TECH": { TRADE: E.TRADE, ROUTE_TECH: E.ROUTE_TECH },
  "Universo vivo: WORLD / WORLD_EVENTS / TANKER": { WORLD: E.WORLD, WORLD_EVENTS: E.WORLD_EVENTS, TANKER: E.TANKER, NPC_GROUPS: E.NPC_GROUPS, NPC_WORLD_KINDS: E.NPC_WORLD_KINDS },
  "Diplomacia: TEMPERS / GROUP_TEMPER / DIPLO / BARTER / EMBASSY / PACTS / RARITY": { TEMPERS: E.TEMPERS, GROUP_TEMPER: E.GROUP_TEMPER, DIPLO: E.DIPLO, BARTER: E.BARTER, EMBASSY: E.EMBASSY, EMBASSY_MILESTONES: E.EMBASSY_MILESTONES, PACTS: E.PACTS, RARITY: E.RARITY, NEW_CIVS: E.NEW_CIVS },
  "Universo: PLANET_TYPES / MOON_TYPES / STAR_TYPES": { PLANET_TYPES: E.PLANET_TYPES, MOON_TYPES: E.MOON_TYPES, STAR_TYPES: E.STAR_TYPES },
};
for (const [k, v] of Object.entries(consts)) {
  p(); p(`**${k}**`); p(); p("```json"); p(JSON.stringify(v, (_k, x) => (x === Infinity ? "Infinity" : x), 1).replace(/\n\s*/g, " ").replace(/\{ /g, "{").slice(0, 100000)); p("```");
}
console.log(out.join("\n"));
