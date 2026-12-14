# Nova Command · Documento de traspaso

Documento para que otro proyecto de Claude (u otra persona) pueda seguir desarrollando Nova Command y publicar versiones nuevas sin tener que preguntar nada. Describe el juego **tal como está en el código**, incluidas las partes con errores, incompletas o que no tienen mucho sentido (van marcadas con ⚠️ y reunidas en la sección 9).

- **Fecha de la foto:** 2026-12-14.
- **Código revisado:** rama `main` en el commit `5300d74` (PR #31, «Minería por cúmulos de asteroides y materiales avanzados»).
- **Versión del guardado:** `SCHEMA_VERSION = 16`.
- **Estado de la base:** `npm test` 281 pruebas en verde (23 archivos), `npm run typecheck` y `npm run build` sin errores.
- **Fuente de verdad:** el repositorio. Las notas de memoria del proyecto y los archivos compartidos solo se usaron como contexto; si algo de aquí no cuadra con el código, manda el código.
- **Sin secretos:** aquí no hay contraseñas, tokens ni claves. Se dice dónde está cada acceso y quién lo tiene.

> ⚠️ **El repositorio es público** (GitHub lo marca como `public`). Todo lo que se suba a él (código, documentos, imágenes) lo puede ver cualquiera. No subas nunca claves `service_role`, tokens ni datos personales.

---

## Índice

1. Qué es Nova Command
2. Accesos y credenciales (dónde viven)
3. Cómo trabajar y publicar una versión nueva (paso a paso)
4. Arquitectura y estructura del código
5. Guardado, versiones del formato y migraciones
6. Nube: Supabase, artefacto de claude.ai y enlace de partida
7. Interfaz web
8. Mecánicas y sistemas, uno por uno
9. Problemas conocidos: errores, incoherencias y cosas a medio hacer
10. Trabajo pendiente y decisiones abiertas
11. Forma de trabajar con AD
12. Glosario
- Apéndice A: tablas de datos generadas del código (edificios, investigaciones, naves, defensas, munición, bienes, piratas, constantes)

---

## 1. Qué es Nova Command

Juego de estrategia espacial para navegador, en español, **para un jugador contra la IA**. Mezcla:

- **OGame:** construir minas y edificios con fórmulas de coste y tiempo de OGame, colas, flotas que viajan con tiempo real, batallas por rondas, nidos piratas, escombros, lunas.
- **EVE Online:** economía con bienes refinados, mercados regionales, contratos, rutas de carga, bodegas por tipo con volumen, combustible refinado, munición por calibre y tipo, guerra con blindaje y penetración.

Reglas de fondo que AD fijó y que el código respeta:

- **Universo eterno y reloj real.** No hay turnos ni pausa. Todo avanza con la hora del reloj, también sin conexión.
- **Una sola velocidad de universo: x8** (`UNIVERSE_SPEED`). Multiplica la producción y divide todos los tiempos (obras, investigación, astilleros, vuelos, piratas, sucesos). «Un día de partida a x1» son **3 horas reales**.
- **Inicio idéntico para todos:** mina de ferrita 1, mina de silicio 1, central térmica 1, 500 de ferrita y 500 de silicio, 800 de hélix, 1.000 créditos, depósito de munición básica y una luna natal.
- **El motor no sabe nada de pantallas** (se podrá llevar a app con Capacitor y a un servidor para multijugador).
- **Todo en español**: textos del juego, código (nombres de datos en español sin tildes) y la conversación con AD.

Historia breve por PR (todas fusionadas en `main` salvo la #26):

| PR | Qué trajo | Guardado |
|---|---|---|
| #1 | Fase 0: motor de reglas, reloj real, guardado, simulador de combate | v1 |
| #2 | Fase 1: economía del planeta, investigación, casillas, créditos | v2 |
| #3 | Fase 2: hangar, astilleros, Centro de defensa, naves, misiones, 3 nidos piratas, informes | v3 |
| #4 | Sin combustible fósil, universo x8, tiempos de OGame, minas +25 % | v4 |
| #5 | Satélite solar | — |
| #6 | Fase 3: 9 galaxias, exploración, colonias, puestos, lunas, terraformación, mapa 3D | v5 |
| #7 | Arte de recursos (iconos de AD) | — |
| #8 | Partida en varios dispositivos (nube del artefacto y enlace de partida) | — |
| #9 | Fase 4: oficiales, tripulaciones, academia, munición especial, naves grandes, 21 defensas | v6 |
| #10 | Menú lateral, minería con naves, munición básica, lunas con dique | v7 |
| #11 | Icono de cápsula del helio-3 | — |
| #12 | Arte nuevo y colas dinámicas (se paga al empezar) | v8 |
| #13 | Prioridad de pago única por planeta | v9 |
| #14 | Fase 5: bienes, refinería, mercado, contratos, rutas, impuestos | v10 |
| #15 | Combate realista, armas S/M/L, munición por línea, combustible, baterías, naves nuevas | v11 |
| #16 | Asedio por capas, flota defensora, formaciones, visor de batalla | v12 |
| #17 | Hélix como combustible, bodegas por tipo, fichas de detalle | v13 |
| #18 | Baterías como bien, almacén de hélix, logística, armas por variante | v14 |
| #19 | Cargueros y logística en todas las misiones | — |
| #20 | Universo vivo: piratas con niebla, sucesos, mundos vecinos | v15 |
| #21 | Arreglo: investigaciones nuevas a nivel 0 (salía NaN) | — |
| #22–#24 | Flotas organizadas, puestos por rol, munición mezclada, reparto de naves | — |
| #25 | Guardado en la nube con Supabase (cuenta por correo) | — |
| #26 | **Abierta, sin fusionar:** pegar código de partida en la pantalla de inicio (AD pidió no publicarla) | — |
| #27 | Civilizaciones, diplomacia, trueque, «Sin cuartel», casillas | — |
| #28 | Combate con blindaje y penetración, defensa por flotas, interceptar incursiones, balance PvE | — |
| #29 | Interfaz: cola en ventana, campos numéricos, árbol de requisitos | — |
| #30 | Bodegas y hélix: naves de guerra sin carga, hélix solo en cisternas | — |
| #31 | Minería por cúmulos, sonda minera, cobre/titanita/neodimio, placas/imanes en costes | v16 |

---

## 2. Accesos y credenciales (dónde viven)

| Servicio | Qué es | Dónde está el acceso | Quién lo tiene |
|---|---|---|---|
| GitHub | Repositorio `adelgadomedina31-rgb/Nova-Command` (el remoto git suele escribirse en minúsculas, `nova-command`; GitHub acepta las dos). Rama principal `main`. **Público.** | Cuenta de GitHub de AD. | AD. Claude entraba con la integración de GitHub de claude.ai (app de Claude instalada en el repo). Otra herramienta necesitaría que AD le dé acceso (por ejemplo un token de acceso personal *fine-grained* solo para este repo con permisos Contents y Pull requests de lectura y escritura). El token nunca va en el código ni en un commit. |
| GitHub Actions | CI (`.github/workflows/ci.yml`) y publicación (`.github/workflows/pages.yml`). | Ajustes del repo. No usan ningún secreto: Pages publica con el `GITHUB_TOKEN` automático. | — |
| GitHub Pages | El juego publicado: https://adelgadomedina31-rgb.github.io/Nova-Command/ | Ajustes del repo → Pages (fuente: GitHub Actions). | Se publica solo con cada push a `main`. |
| Supabase | Base de datos y cuentas (correo + contraseña) para guardar la partida fuera de claude.ai. Plan gratuito. | Panel de Supabase con la cuenta de AD (organización y proyecto propios de AD). | AD. La **URL del proyecto y la clave publicable** están en el código (`packages/web/src/supabase-config.ts`): son públicas por diseño, lo que protege cada partida es el login y la RLS. La clave `service_role` y el token de acceso de Supabase **no están en ningún sitio del repo** y no deben estarlo; si algún día hacen falta (multijugador con Edge Functions), irían como secreto de GitHub Actions. |
| Artefacto de claude.ai | Copia jugable dentro de claude.ai con guardado en la base de datos del artefacto. | Lo publica Claude con las herramientas de artefactos de claude.ai de la cuenta de AD. | Solo desde una sesión de Claude de AD. Desde otra herramienta se puede ignorar: la versión principal es GitHub Pages. |
| Arte | Imágenes que AD genera con Gemini a partir de prompts en inglés. | Archivos del proyecto de Claude: `nova-command/arte/` (prompts v2 y v3, y los scripts del generador). Las imágenes que ya están en el juego viven en `packages/web/src/img/`. | AD genera; Claude recorta, convierte a webp y las mete en el código. |

Lo que necesita un proyecto nuevo para continuar:

1. Acceso de escritura al repo (ramas y pull requests). Para publicar basta con fusionar en `main`.
2. Node.js 22 (el CI usa 22; `package.json` acepta ≥ 20).
3. Nada de Supabase para desarrollar: sin red hacia supabase.co el juego funciona igual en local (la nube simplemente no conecta). Solo hace falta el panel de Supabase si se cambia la tabla, la autenticación o se quiere multijugador.

---

## 3. Cómo trabajar y publicar una versión nueva (paso a paso)

### 3.1 Comandos

```bash
npm ci                 # instala (usa package-lock.json)
npm run dev            # juego en http://localhost:5173 (Vite)
npm test               # pruebas del motor (vitest, packages/*/test/**/*.test.ts)
npm run typecheck      # tsc del motor+herramientas y de la web
npm run build          # versión para publicar en packages/web/dist
npm run sim:combate    # Monte Carlo de batallas (tools/sim/combate.ts)
npm run sim:economia   # 60 días con el bot económico
npm run sim:campana    # bot de campaña (14 días): cazas, defensas, piratas, colonia
```

Escenas de muestra (crean una partida en un JSON para probar la interfaz): `npx tsx tools/sim/escena-combate.ts salida.json` (también `escena-flotas`, `escena-mineria`, `escena-diplomacia`, `asedio-ad` reproduce una batalla de AD). El JSON se carga en el juego desde la pestaña **Partida** («Pega aquí el código o el enlace de partida» acepta también JSON) o escribiéndolo en `localStorage` con la clave `nova-command/partida/principal` antes de abrir la página (así se hacían las capturas con Playwright).

### 3.2 Flujo de publicación

No hay etiquetas ni números de versión del juego: **una versión nueva = un merge a `main`**. El número que importa es `SCHEMA_VERSION` (formato del guardado).

1. Crea una rama desde `main` (los hilos de Claude usaban `claude/<tema>-<número>`).
2. Haz el cambio. Si cambia la forma del estado de la partida, sube `SCHEMA_VERSION` y añade la migración (sección 5).
3. Pasa en local `npm test`, `npm run typecheck` y `npm run build`.
4. Abre un pull request contra `main`. El CI (`ci.yml`) corre en cada PR: `npm ci → typecheck → test → build`.
5. **Espera la aprobación explícita de AD.** Fusionar en `main` es publicar: AD lo pide siempre (antes con una tarjeta de decisión o un mensaje claro tipo «publícalo»).
6. Al fusionar, `pages.yml` corre solo: `npm ci → npm test → npm run build → sube packages/web/dist → deploy`. En uno o dos minutos está en https://adelgadomedina31-rgb.github.io/Nova-Command/.
7. Comprueba la página publicada. Las partidas de los jugadores se migran solas al abrir.
8. (Opcional) Republica el artefacto de claude.ai (sección 6.3). Desde fuera de Claude no se puede.
9. Actualiza la documentación (`docs/ARQUITECTURA.md`, este documento) si cambió algo de fondo.

Detalles prácticos:

- `vite.config.ts` usa `base: "./"`: el `dist` funciona en cualquier carpeta (Pages, app empaquetada, archivo suelto).
- Si `pages.yml` falla en `npm test`, no se publica nada: la versión anterior sigue en línea.
- Si una rama de Claude ya se fusionó, no se puede reutilizar con push forzado (el sistema lo rechaza): se abre otra rama.
- Hay muchas ramas viejas en el remoto (`fase-*`, `claude/*`, `sync-dispositivos`, `combate-realista`…). Todas están fusionadas salvo `claude/pegar-codigo-1796664593` (PR #26). Se pueden borrar si AD quiere.

### 3.3 Cómo añadir cosas sin romper nada

- **Edificio nuevo:** añádelo a `BuildingId` y a `BUILDINGS` en `data/buildings.ts`. `deserialize` rellena con 0 los edificios que falten en partidas viejas, así que no hace falta migración. Si tiene arte, ver `web/src/res.tsx`.
- **Investigación nueva:** `TechId` y `TECHS` en `data/research.ts`. `deserialize` también rellena con 0 (lección del PR #21: antes salía NaN).
- **Nave o defensa nueva:** clase en `SHIP_CLASSES` (`data/ships.ts`), fila en `PRODUCTION` (`data/production.ts`) con instalación, nivel y tecnologías. Si es variante, en `VARIANTS`. Revisa `ARMOR`, `HANGAR`, materiales (`data/materials.ts`) y las pruebas de `logistica.test.ts` (cada nave debe servir para alguna misión).
- **Campo nuevo en el estado:** si es opcional y tiene un valor por defecto razonable, se puede leer con `?? valor` sin migración (así se hicieron PR #22 y #27). Si no, migración.
- **Aleatoriedad:** siempre con `createRng(semilla)` (`rng.ts`). Nada de `Math.random()` en el motor: rompe el determinismo y las pruebas.
- **Equilibrio:** los números viven en `src/data/*` y en constantes en mayúsculas (`COMBAT`, `PIRATES`, `TRADE`…). Ajusta con los simuladores.

---

## 4. Arquitectura y estructura del código

### 4.1 Principios

1. **Motor puro.** `packages/engine` es TypeScript sin DOM ni red. La web solo lee el estado y llama a funciones del motor (`enqueueBuild`, `sendMission`…). El mismo motor podría correr en un servidor.
2. **Determinista.** Toda la aleatoriedad sale de `createRng(semilla)` (mulberry32). Las batallas usan semillas derivadas del estado (`battleSeed`).
3. **Reloj real por sucesos.** `advance(estado, ahoraMs)` integra la partida a saltos entre sucesos (fin de obra, de investigación, llegada de flota, incursión, suceso del mundo, recursos suficientes para una orden en espera, baterías vacías, yacimiento agotado…). Da igual llamarla cada segundo o una vez tras días sin conexión.
4. **Datos separados de reglas.** `src/data/` = tablas de equilibrio; `src/game/` = reglas; `src/combat/` = batallas.
5. **Órdenes del jugador = funciones que primero llaman a `advance`** con la hora actual y luego cambian el estado. Marcan `actedAt` (para sincronizar dispositivos).

### 4.2 Árbol

```
package.json            workspaces npm: packages/*; scripts dev/build/test/typecheck/sim:*
tsconfig.json           tsc del motor, sus pruebas y tools/
vitest.config.ts        pruebas en packages/*/test/**/*.test.ts (timeout 30 s)
.github/workflows/      ci.yml (PR y main) y pages.yml (publicar main)
docs/ARQUITECTURA.md    notas técnicas por fase (⚠️ desactualizado desde la v15, ver 9)
supabase/partidas.sql   tabla y RPC del guardado en la nube
tools/sim/              simuladores y escenas de muestra (tsx)
packages/engine/        motor (@nova/engine), main = src/index.ts (sin compilar: lo importa Vite)
  src/rng.ts            generador con semilla
  src/experience.ts     niveles con estrellas, XP, rangos de piloto y oficial
  src/data/             tablas: buildings, research, ships, production, weapons, damage, ammo,
                        goods, materials, asteroids, universe, terrain, formations, pirates,
                        world, worldgen, diplomacy
  src/combat/           battle.ts (resolveBattle, simulateMany), types.ts
  src/game/             state.ts (tipos y createGame), economy.ts (advance, producción, colas),
                        orders.ts (prioridad de pago), fleet.ts (3.600 líneas: astilleros, misiones,
                        viajes, piratas, asedios, intercepción), army.ts (oficiales, tripulaciones,
                        munición), colonies.ts, industry.ts (créditos, raros, refinería),
                        market.ts (mercados, contratos, rutas), world.ts (universo vivo),
                        diplomacy.ts, asteroids.ts (cúmulos), intel.ts (escaneos y fichas),
                        techtree.ts (árbol de requisitos), save.ts (guardado y migraciones)
  src/ai/               economyBot.ts, militaryBot.ts (para simuladores y pruebas)
  test/                 23 archivos de pruebas
packages/web/           juego en el navegador (@nova/web): React 18 + Vite 5
  src/main.tsx          arranque
  src/App.tsx           raíz: carga/guardado, pestañas, pantalla Planeta, Investigación, Partida
  src/nav.tsx           menú lateral por grupos (cajón en móvil)
  src/production.tsx    Astillero, Centro de defensa, Munición, Dique
  src/military.tsx      Flotas, compositor de misiones, Informes, Movimientos (1.500 líneas)
  src/fleetmodal.tsx, fleetforce.tsx, fleetdock.tsx, formations.tsx, holds-ui.tsx, ammo-ui.tsx
  src/defense.tsx       Defensa planetaria (flota defensora, órdenes)
  src/galaxy.tsx        mapa 3D en canvas sin librerías, panel de sistema
  src/universe.tsx      Piratas, Sucesos, Mundos vecinos
  src/diplomacy.tsx     Diplomacia
  src/market.tsx        Mercado, contratos, rutas, comerciante, reprocesar
  src/army.tsx          Academia
  src/energy.tsx        Energía y hélix (baterías)
  src/asteroids-ui.tsx  cúmulos y prioridades de minería
  src/battleviewer.tsx  visor de batalla ronda a ronda
  src/info.tsx, lore.ts fichas de detalle e historia de cada cosa
  src/tree.tsx          árbol de requisitos por elemento
  src/orders.tsx        ventana de la cola (botón redondo abajo a la izquierda)
  src/common.tsx        componentes compartidos (NumInput, Fold, ReqList, QueuePanel…)
  src/res.tsx           iconos de recursos y arte de edificios y naves
  src/storage.ts        guardado local (localStorage, o memoria si no se puede)
  src/sync.ts           sincronización con la nube (claude.ai o Supabase)
  src/cloud.ts          nube del artefacto de claude.ai
  src/supabase.ts, supabase-config.ts, account.tsx   cuenta y nube de Supabase
  src/transfer.ts       código/enlace de partida (gzip + base64url)
  src/img/              arte webp (edificios, unidades, iconos; municion/ para la munición)
```

### 4.3 El bucle `advance` (`game/economy.ts`)

En cada paso:

1. `processEventsAt(t)`: reparte recursos por prioridad (`allocate`), termina obras e investigaciones, procesa flotas (`processFleetEventsAt`: astilleros, academia, llegadas, minería, terraformación, vueltas, incursiones, crecimiento y reaparición de nidos), mercado (`processMarketAt`) y universo vivo (`processWorldAt`, que incluye la diplomacia). Repite hasta que nada cambie.
2. Busca el **próximo suceso**: fin de obra o investigación, `fleetNextEvent`, `marketNextEvent`, `worldNextEvent`, créditos a cero, cuándo se podrá pagar la orden que bloquea cada planeta (`affordableAt`), yacimientos que se agotan, baterías que se vacían o se llenan, tanques de helio-3 que se vacían, almacén de hélix lleno.
3. Integra la producción hasta ese instante en todos los asentamientos (`integrate`, hélix, `industryStep`, `stepBattery`, `refillDepot`) y los créditos.
4. Repite. Si en un solo avance hay más de 1.000.000 de pasos lanza un error (protección).

### 4.4 Estado de la partida (`GameState`, `game/state.ts`)

Campos de primer nivel: `schemaVersion`, `seed`, `speed` (8 en partidas reales; las pruebas usan otras), `createdAt`, `now` (hasta dónde está calculada), `player`, `credits`, `research` (global), `researchQueue` (global, una a la vez), `planets` (todos los asentamientos: planeta natal `p1`, luna natal `l1`, colonias, lunas y puestos `c<n>`), `missions`, `nests`, `raids`, `reports` (máx. 40), `nextId`, `prioSeq`, `log` (máx. 200), `explored`, `asteroids` (cúmulos tocados), `terraform`, `officers`, `market`, `contracts`, `routes`, `world` (sucesos, mundos NPC, cautivos, diplomacia), `formations`, `fleetGroups`, `actedAt`.

Cada `Planet` guarda: tipo (`kind`: planeta/luna/puesto), cuerpo y tipo de cuerpo, tamaño de luna, casillas, bonos, yacimiento, edificios, recursos, cola de obras, naves sanas y dañadas, defensas, colas de producción por instalación, escombros, tripulaciones, munición especial (polvorín), depósito básico por línea (`depot`), munición a bordo (`aboard`, `specialAboard`), último gasto (`lastSupply`), bienes (`goods`, incluye hélix y baterías), receta de refinería, ritmos de planta de hélix y de baterías, defensa (`guard`), defensas derribadas (`wrecked`) y daño de edificios (`buildingDamage`).

---

## 5. Guardado, versiones del formato y migraciones

- `serialize` = `JSON.stringify(state)`. `deserialize` lee `schemaVersion`, rechaza versiones más nuevas que el juego, aplica las migraciones `MIGRATIONS[v]` una a una hasta la actual y **rellena con 0 los edificios e investigaciones que falten**.
- `loadGame` deserializa y llama a `advance(ahora)`.
- Clave local: `nova-command/partida/principal` en `localStorage` (`web/src/storage.ts`; si el navegador no deja, guarda en memoria y avisa).
- La web guarda cada 15 s, al cambiar de pestaña y tras cada orden. Pone la partida al día cada segundo.

| Versión | Migración desde la anterior |
|---|---|
| 1 | Formato inicial (fase 0). |
| 2 | Créditos (1.000), investigación vacía, 163 casillas, rasgos atmósfera y agua, edificios nuevos a 0. |
| 3 | Naves, defensas, instalaciones, misiones; se crean los nidos (la protección cuenta desde la creación). |
| 4 | Quita el yacimiento fósil y el rasgo «fósil»; la partida pasa a velocidad x8. |
| 5 | Tipo de asentamiento, cuerpo, bonos, yacimiento; se añade la luna natal; sistemas explorados; terraformación. |
| 6 | Tripulaciones, polvorín, munición de defensas, academia, oficiales, astillero orbital. |
| 7 | Depósito de munición básica lleno, tamaño de luna, relleno automático; las flotas en vuelo salen con munición llena. |
| 8 | Colas que se pagan al empezar: lo que esperaba turno ya pagado se devuelve. |
| 9 | Número de prioridad de pago en cada orden (`prio`, `prioSeq`). |
| 10 | Bienes, refinería, mercado, contratos, rutas. La munición básica que pasaba del tope se desmonta y devuelve recursos. |
| 11 | Depósito en tres líneas (proyectil, misil, celda), munición a bordo llena, baterías a 0. |
| 12 | Flota defensora por defecto, búnkeres, defensas derribadas, daño de edificios; nidos con clase y jefe; nidos nuevos repartidos. |
| 13 | Hélix: `combustible_salto` pasa a `helix` en todo el JSON; Planta de hélix al nivel del extractor; la mitad del helio-3 guardado se convierte en hélix (1,25:1). |
| 14 | Energía guardada → baterías (25 de energía cada una); Planta de baterías al nivel del banco; Almacén de hélix al nivel del tanque de helio-3; fuera los víveres. |
| 15 | Universo vivo (`world`); los nidos ya conocidos siguen visibles. |
| 16 | Materiales en costes: el **primer asentamiento de la lista** recibe 300 placas de titanio, 200 componentes, 60 imanes, 500 cobre, 400 titanita y 80 neodimio. |

**Cómo añadir la versión 17:** sube `SCHEMA_VERSION` en `game/state.ts`, añade `16: (raw) => ({ ...raw, schemaVersion: 17, ... })` en `MIGRATIONS` (trabaja sobre JSON crudo, no sobre tipos), y añade una prueba en `test/save.test.ts` que cargue una partida v16. Nunca rompas las partidas de AD: él juega de verdad con su progreso.

Sincronización: al comparar dos copias gana la de `actedAt` más reciente (la última orden del jugador), no la de `now`.

---

## 6. Nube: Supabase, artefacto de claude.ai y enlace de partida

`web/src/sync.ts` elige el «backend» al arrancar:

1. Si la página corre dentro de claude.ai (`window.claude.use` existe) → nube del artefacto.
2. Si no, y hay URL y clave de Supabase → Supabase.
3. Si no → solo local.

Reglas comunes: sube la partida comprimida (código de partida) poco después de cada orden del jugador, como mucho una vez cada 20 s (`MIN_GAP_MS`), y al salir (con `fetch keepalive`). Solo escribe si hay órdenes nuevas: el resto lo recalcula el motor. Si otra copia tiene `actedAt` más nuevo, la carga y la pone al día con `advance`. Si la copia de la nube es de un formato más nuevo que el juego, no la abre.

### 6.1 Supabase (GitHub Pages)

- **Tabla `public.partidas`** (`supabase/partidas.sql`, también en archivos del proyecto `nova-command/supabase/partidas.sql`): una fila por jugador (`user_id` = `auth.users.id`), con `schema_version`, `created_at`, `acted_at`, `saved_at`, `device`, `code` (partida comprimida) y `updated_at`.
- **RLS activada:** cada jugador solo lee, crea y cambia su fila. `anon` sin permisos.
- **RPC `guardar_partida(...)`:** inserta o actualiza **solo si** `acted_at` de la nube es menor o igual que el que llega (un dispositivo atrasado no pisa lo jugado en otro). Devuelve el `acted_at` que queda.
- El SQL se puede ejecutar varias veces sin romper nada (SQL Editor → Run).
- **Autenticación:** correo + contraseña, «Confirm email» activado, Site URL y URL de redirección = la URL de Pages. Hay recuperación de contraseña (`sendPasswordReset`, `setNewPassword`).
- **Configuración en el juego:** `packages/web/src/supabase-config.ts` (URL y clave publicable, públicas por diseño) o variables `VITE_SUPABASE_URL` y `VITE_SUPABASE_KEY` al compilar. Si se dejan vacías, la función se apaga.
- La librería `@supabase/supabase-js` se carga solo cuando hace falta (import dinámico). Sesión en `localStorage` (`nova-command/sesion`).
- Mientras la pestaña está a la vista mira cada 30 s si otro dispositivo guardó algo más nuevo.
- `account.tsx`: pantalla de entrada, elegir partida (la de la nube o la local), seguir **sin cuenta** (se recuerda en `nova-command/sin-cuenta`) y **candado entre pestañas** con `BroadcastChannel("nova-command/pestanas")` para no jugar la misma partida en dos pestañas.
- ⚠️ El correo por defecto de Supabase solo llega a miembros de la organización: otros jugadores no recibirán el correo de confirmación. Opciones pendientes de AD: SMTP propio (se propuso Brevo) o quitar «Confirm email».
- ⚠️ Los entornos en la nube de Claude no llegan a `supabase.co` (el proxy lo bloquea): las pruebas reales de la nube las hace AD en su navegador.

### 6.2 Enlace / código de partida

`web/src/transfer.ts`: la partida en JSON se comprime con gzip (`CompressionStream`) y se codifica en base64url. «Crear enlace de partida» (pestaña Partida) da `https://…/Nova-Command/#partida=<código>`; al abrirlo, el juego ofrece cargarla. También se puede pegar el código o el JSON en la pestaña Partida. El PR #26 (sin fusionar) añadía pegar el código en la pantalla de inicio.

### 6.3 Artefacto de claude.ai

- Dentro del artefacto, `cloud.ts` usa la base de datos del artefacto: documento privado `data/users/<id>/partida` por jugador, con `watch` en vivo. El artefacto tiene que estar publicado con las capacidades `{ db: {}, user: {} }`; al republicar hay que **omitir** las capacidades para conservarlas.
- Se republicaba desde `packages/web/dist` tras `npm run build`: un `index.html` sin `<!doctype>` (fragmento) más la carpeta `assets/`. La herramienta de publicación no acepta archivos bajo `/tmp`.
- ⚠️ La última republicación anotada es la del PR #27 (2026-12-08). Los PR #28 a #31 probablemente **no** están en el artefacto: GitHub Pages es la versión al día.

---

## 7. Interfaz web

- **Menú lateral** plegable (en el móvil, cajón deslizable) con grupos que dependen del asentamiento elegido (`nav.tsx`):
  - Planeta: Planeta, Energía y hélix, Investigación. Luna/puesto: sin Investigación.
  - Producción: planeta → Astillero, Centro de defensa, Munición, Academia; luna → Dique lunar, Centro de defensa, Munición; puesto → Centro de defensa, Munición.
  - Flotas: Flotas, Defensa planetaria (solo planetas), Movimientos.
  - Universo: Galaxia, Piratas, Sucesos, Mundos vecinos, Diplomacia.
  - Imperio: Mercado, Informes, Partida.
- **Cabecera fija** con la barra de recursos y el selector de asentamiento.
- **Cola:** botón redondo abajo a la izquierda en todas las pantallas (`QueueFab`), con contador y punto rojo; abre una ventana con la lista única de órdenes del planeta por prioridad (`orders.tsx`). Se reordena arrastrando (ratón y táctil) o con flechas; las unidades encargadas tienen − / + / cantidad.
- **Tarjetas** de edificios, investigaciones, naves, defensas y munición: el título abre una **ficha** (`info.tsx` + `lore.ts`) con imagen, historia, estadísticas, armamento, eficacia por blanco, fortalezas y debilidades, y rendimiento por nivel. Requisitos completos con lo que falta (`ReqList`), clicables (llevan a la tarjeta), y botón de **árbol de requisitos** (`tree.tsx`).
- **NumInput:** los campos numéricos se vacían al tocarlos, muestran el valor anterior en gris y abren el teclado numérico.
- **Fold:** las secciones por clase (Flota, Astillero) empiezan plegadas.
- **Compositor de misiones** en ventana: naves por tipo y clase, carga por bodegas, munición especial por tipo de arma, hélix, formación, doctrina, oficial, varias flotas en pestañas, resumen de fuerza propia contra el escaneo enemigo (semáforo).
- **Movimientos:** flotas propias, incursiones y tráfico NPC animados, con ficha al tocar.
- **Galaxia:** mapa 3D de una región en canvas (arrastrar gira, rueda o pellizco acerca, toque elige sistema), marcadores de nidos, sucesos, mundos vecinos y rutas NPC; panel del sistema con cuerpos y cúmulos.
- **Visor de batalla** animado ronda a ronda (`battleviewer.tsx`). Hay una propuesta de rediseño con 25 ideas pendiente de elección de AD (sección 10).
- **Arte:** `res.tsx` define `BUILDING_ART` (escenas 9:16), `unitArt()` (tarjetas 16:9, archivos `u_<id>.webp`; las variantes usan el de su clase), `unitIcon()` (iconos recortados `i_<id>.webp`), `EnergyIcon`; la munición se toma sola de `img/municion/<tipo>.webp` o `basica_<línea>.webp` (con `import.meta.glob`), con SVG de reserva. Arte que existe: central térmica, parque eólico, hangar, astillero pequeño, centro de defensa, fábrica de munición, minas de ferrita y silicio, extractor de helio-3 **solo en lunas**, iconos de ferrita, silicio, helio-3 y energía; unidades fragata, nave minera, centinela, enjambre, satélite solar; icono pequeño solo de la fragata. Créditos y población siguen con SVG provisional.

---

## 8. Mecánicas y sistemas, uno por uno

Notación: «a x1» = valor base antes de multiplicar por la velocidad del universo (x8). `curva(N) = N · 1,1^N`. Las tablas completas con todos los números están en el Apéndice A.

### 8.1 Tiempo

- Producción por hora real = valor a x1 × 8. Tiempos reales = tiempo a x1 ÷ 8.
- «Día de partida» en piratas, sucesos y diplomacia = 24 h a x1 = **3 h reales**. Ejemplos: protección de novato 7 días = 21 h reales; sin guerras de civilizaciones contra ti 40 días = 5 días reales; gran incursión no antes de 60 días = 7,5 días reales.
- ⚠️ La x8 comprime todo y choca con la idea original de AD de «meses para llegar a naves capitales». Se le avisó; no se cambió.

### 8.2 Recursos

- **Básicos:** ferrita, silicio, helio-3 (`Resources`). Se guardan en almacenes con tope.
- **Créditos:** globales del imperio.
- **Energía:** no se guarda; es un balance producido/consumido por asentamiento (se puede guardar en baterías, ver 8.6).
- **Bienes** (`goods` de cada asentamiento): raros (iridio, xenón, cristal de plasma), menas (cobre, titanita, neodimio), refinados (aleaciones, componentes, placas de titanio, imanes, hélix), baterías y munición comerciable (proyectiles, misiles, celdas). Ver tabla A6.
- **Población:** solo informativa, `1000 · (1 + suma de niveles de edificios)^1,3`. Sirve para los impuestos.

### 8.3 Producción de minas y almacenes (`productionRates`)

- Mina: `factor · curva(N) · eficiencia energética · (1 + 2 % · Minería profunda) · 1,25 · factor del sitio · (1 + bono del cuerpo) · parte intacta` por hora a x1. Factores: ferrita 30, silicio 20, helio-3 10. Factor del sitio: planeta 1, luna 0,6, puesto 1.
- Producción pasiva **solo en planetas** (natal y colonias): 30 ferrita y 15 silicio por hora a x1.
- Puestos avanzados: tienen un **yacimiento** (asteroide 3 M, luna 2 M, planeta 4 M de recursos en total) que se descuenta con lo extraído; al agotarse dejan de producir.
- Sin créditos y con saldo negativo, los puestos rinden la mitad (mantenimiento impagado).
- **Almacén:** `5.000 · ⌊2,5 · e^(20·N/33)⌋` (nivel 0 = 10.000). Lo que no cabe no se produce; lo que llega de fuera (botín, flotas, compras) se guarda aunque pase del tope.
- Trueques con civilizaciones se suman o restan a la producción por hora (8.19).

### 8.4 Energía (`energyBalance`)

- Centrales: `energía · curva(N) · (1 + 2 % · Ingeniería energética) · parte intacta`. Térmica 22 (sin combustible), eólica 18 (requiere atmósfera), represa 34 (requiere agua, ocupa 2 casillas).
- Satélites solares: 30 por unidad (con el mismo bono), sin tope. Se fabrican en el astillero pequeño y caen en cada ataque al planeta (10–20 % si ganas, 20–35 % si empatas, 30–50 % si pierdes, mínimo 1).
- Consumo: `consumo · curva(N)` por edificio (la Planta de hélix según su ritmo) más el de las defensas instaladas.
- Eficiencia = producido / consumido (máx. 1). Afecta a minas, refinería, extractor de raros, astilleros, investigación (el tiempo se divide por la eficiencia, con mínimo 0,05).
- Si falta energía pero **hay baterías**, la eficiencia es 1 y se gastan baterías hasta vaciarlas.

### 8.5 Edificios, obras y casillas

- Coste del nivel N = base · crecimiento^(N−1) (tabla A1). Los edificios del juego: minas, energía, almacenes, búnkeres, industria (fábrica de robots, astilleros, hangar, fábrica de munición, refinería, plantas), ciencia (laboratorio, academia), diplomacia (embajada), base lunar y dique lunar.
- **Tiempo de obra (OGame):** `(Fe + Si) / (2500 · max(4 − N/2, 1) · (1 + nivel de Fábrica de robots) · (1 + 5 % · Automatización))` horas a x1, ÷ 8, mínimo 1 s. ⚠️ La descripción de la Fábrica de robots dice «+10 % por nivel», pero la fórmula divide por (1 + nivel): el nivel 1 ya duplica la velocidad.
- Cola de obras: hasta 5 por asentamiento.
- **Casillas:** cada edificio ocupa sus casillas **una sola vez**, sea cual sea su nivel (subir de nivel no gasta casillas; la represa ocupa 2). Planeta natal 163 fijas. Colonia: `min(casillas del planeta, 30 + 2 · suma de niveles)`. Luna: `1 + 3 · nivel de Base lunar`. Puesto: asteroide 8–14 según el asteroide, luna 10, planeta 16. ⚠️ Con «una casilla por edificio», las colonias casi nunca se quedan sin sitio: el límite de casillas apenas importa ya.
- **Dónde se construye:** cada edificio tiene `onlyOn` (por defecto solo planetas). Puestos: minas, almacenes, energía, búnkeres, defensa y poco más. Lunas: tope de nivel según su tamaño (`moonMax`, pequeña/mediana/grande).
- **Daño por bombardeo:** un edificio dañado rinde `1 − daño`. Se repara al momento pagando el 25 % de su coste por cada 100 % de daño (`repairBuilding`). Ningún edificio se pierde del todo.
- **Búnkeres** (ferrita, silicio, helio-3): protegen `factor · curva(N)` del saqueo. ⚠️ No hay búnker para bienes, hélix ni munición.

### 8.6 Baterías y Planta de baterías

- Una batería = 25 de energía. La Planta de baterías carga hasta `4 · curva(N) · ritmo` baterías/h a x1 usando **solo la energía sobrante** y pagando 4 de silicio por batería. Ritmo libre 0–100 % (`batteryPct`).
- Tope: 20 sin banco (solo planetas) + `160 · curva(N)` del Banco de baterías.
- Con déficit de energía se gastan `déficit · 8 / 25` baterías por hora real.
- Las baterías son un bien: se comercian y viajan en la bodega general.

### 8.7 Hélix (combustible)

- **Todas las naves queman hélix**, refinado del helio-3. El helio-3 es solo materia prima (obras, investigación, naves).
- **Planta de hélix:** consume hasta `16 · curva(N)` helio-3/h a x1 (× eficiencia × ritmo `helixPct`), a 1,25 de helio-3 por hélix. Catálisis de hélix baja la proporción 0,05 por nivel (mínimo 1) y sube la capacidad un 10 % por nivel. Por defecto solo tira del helio-3 recién extraído; con `helixFromStock` también del tanque (gasto neto negativo del helio-3). Se para con el Almacén de hélix lleno.
- **Almacén de hélix:** misma curva que los almacenes.
- Otras fuentes: receta «hélix» de la refinería (1,5 helio-3 por unidad), minería en gigantes gaseosos (90 % helio-3), convoyes cisterna de los sucesos (pagan en hélix), mercader ambulante, mercado.

### 8.8 Colas y prioridad de pago (`game/orders.ts`)

- Obras, investigación, astilleros/defensa/munición/dique y academia **aceptan órdenes sin recursos**. Todo se **paga al empezar**: un astillero paga unidad a unidad.
- **Una sola prioridad por planeta** para todas sus colas. `allocate` paga de arriba abajo y se detiene en la primera orden que espera recursos (salvo las que no se podrán pagar nunca: no caben en el almacén, no se producen, faltan créditos sin ingresos). El reloj arranca la orden en cuanto se reúnen los recursos (es un suceso de `advance`).
- Mover una orden sin recursos (o de la misma cola) por encima de una en marcha **pausa** la de abajo: devuelve lo pagado y guarda el avance (`progress`). Cancelar algo en marcha devuelve todo.
- Los materiales (placas, componentes, imanes) se pagan al empezar y se devuelven al cancelar o pausar; **si faltan, no bloquean la cola** (la orden espera, el resto sigue).
- La investigación es una cola global (una a la vez, hasta 5 encargadas), pagada por el planeta elegido.

### 8.9 Investigación

- Coste del nivel N = base · crecimiento^(N−1) (normalmente ×2). Tiempo = `(Fe + Si) / (1000 · (1 + laboratorio))` h a x1, ÷ 8, ÷ eficiencia energética. Requisitos: nivel de laboratorio **del planeta que investiga** y tecnologías previas. Algunas piden materiales desde cierto nivel (tabla A2).
- 44 tecnologías en 9 ramas. Efectos reales en el código (`TECH_BONUS` y usos):
  - Armas: +3 % de daño por nivel al tipo (cinético: Balística y Cañones de riel; explosivo: Cohetería y Torpedos; térmico: Láseres y Plasma; EM: Iónica).
  - Escudos: +3 %/nivel a todo; reactivos/disipadores/iónicos +5 %/nivel a su tipo; iónicos +1 % al resto; planetarios +5 %/nivel a las defensas.
  - Casco y blindaje: Materiales compuestos +2 %/nivel, Aleaciones avanzadas +3 %/nivel.
  - Bombardeo orbital: +5 %/nivel contra defensas.
  - Propulsión: +5 %/nivel a la velocidad de las naves con ese motor (combustión, fusión, plasma). Navegación warp +8 %/nivel fuera del sistema. Salto hiperespacial −10 %/nivel de distancia entre galaxias (máx. −60 %). Eficiencia de combustible −4 %/nivel de hélix (máx. −40 %).
  - Economía: Minería profunda +2 %/nivel a minas y extractor de raros; Ingeniería energética +2 %/nivel de energía; Automatización +5 %/nivel de velocidad de obras; Refinado +10 %/nivel de refinería; Reprocesado +5 %/nivel (50 % → máx. 80 %); Catálisis de hélix; Comercio −0,5 % de impuesto/nivel.
  - Minería espacial (naves mineras), Láseres de extracción +10 %/nivel de ritmo, Bodegas de mena +10 %/nivel de bodega minera, Coordinación minera +5 %/nivel de extracción.
  - Mando: Logística de flota (evita perder puestos militares en los hitos de astillero), Mando de escuadras +2 puestos militares/nivel, Intendencia +1 logístico y +1 de transporte/nivel, Estado mayor +1 flota de combate fuera a la vez/nivel.
  - Sensores: alcance de sensores para ver nidos (10 + 3 por nivel sistemas).
  - Administración imperial: +1 colonia cada 2 niveles.
  - Terraformación: niveles para terraformar y colonizar tipos de planeta (8.11).
  - Solo requisito (sin efecto propio): Química, Electrónica, Ingeniería estructural, Química de munición, Energía de fusión, Logística de flota (además del efecto de arriba).

### 8.10 Universo y galaxia (`data/universe.ts`)

- 9 galaxias × 499 sistemas × 15 posiciones. Cada galaxia: 5 regiones de 100 sistemas; cada región 10 constelaciones de 10 sistemas. Regiones con seguridad alta, baja o sin ley; la región natal es siempre de seguridad alta.
- `generateSystem(semilla, galaxia, sistema)` es determinista y se guarda en caché: la partida solo guarda lo que cambia (`explored`, `terraform`, `asteroids`). Cada sistema: estrella, posición 3D, de 3 a 12 planetas, lunas (rocosa, helada, volcánica, metálica; tamaño pequeña/mediana/grande) y cinturones con asteroides grandes.
- 7 tipos de planeta con habitabilidad, rasgos y bonos (tabla en A8 «Universo»).
- Sistema natal garantizado: natal templado habitabilidad 100 con luna rocosa, otro templado colonizable (habitabilidad 62–81, ≥120 casillas, con luna) y un cinturón con 2 asteroides grandes.
- **Distancia (OGame):** misma posición 5; mismo sistema `1000 + 5·Δposición`; mismo galaxia `2700 + 95·Δsistema`; otra galaxia `20.000 · Δgalaxia`.
- **Tiempo de viaje:** `10 + 3500 · √(10 · distancia / velocidad)` s, ÷ 8. Velocidad = la de la nave más lenta con su tecnología de motor.

### 8.11 Asentamientos (`game/colonies.ts`)

- **Exploración:** una sonda va a un sistema y lo marca como explorado. Sin explorar no se ven sus planetas ni se puede colonizar, minar ni hacer puestos.
- **Colonia** (con nave colonizadora, que se gasta): planeta con habitabilidad ≥ 60, o sin atmósfera con Terraformación 4 (cúpulas), o gaseoso con Terraformación 5 (estaciones flotantes). Límite: 10 colonias + 1 cada 2 niveles de Administración imperial. Arranca con 2.000 Fe, 2.000 Si, 500 He3.
- **Puesto avanzado** (también con colonizadora): planeta hostil (habitabilidad < 60), luna libre o asteroide grande. Sin límite. Pocas casillas, yacimiento finito, mantenimiento de 12 créditos/h a x1. ⚠️ El texto dice que solo admite «minas, almacenes, energía y defensas»; en la práctica admite todo lo marcado `EVERYWHERE` (también Planta de hélix, Fábrica de munición, Centro de defensa, extractor de raros, almacén de bienes, plantas y bancos de baterías…). No puede recibir flotas.
- **Lunas:** la natal es tuya desde el principio (al menos mediana). La luna de una colonia tuya se ocupa con una colonizadora como «luna» (no puesto). Minas al 60 %, sin investigación ni astilleros de guerra. Base lunar da casillas; Dique lunar permite atracar flotas, repostar, cargar munición y reparar (nivel 2: cazas, fragatas y apoyo; nivel 4 en luna mediana o grande: también naves medianas; nunca grandes ni capitales).
- **Terraformación:** la terraformadora se queda en órbita y sube 1 punto de habitabilidad cada `24 h / 4` a x1 (×1,5 con Terraformación 2), pagando 400 Si y 300 He3 por punto desde su planeta. Requisitos por tipo de planeta (`terraformLevel`). Con Terraformación 1 solo templados con habitabilidad ≥ 40. Vuelve al llegar a 100.

### 8.12 Naves, defensas y astilleros

- 66 naves fabricables (contando las 20 variantes) y 24 defensas. Instalaciones: Hangar (cazas), Astillero pequeño (fragatas, sondas, cargueros, satélite, logística S/M…), Astillero mediano (destructores, cruceros, minería M, transportes…), Astillero orbital (L y XL: crucero de batalla, acorazado, bombardero de línea, dreadnought, portanaves, titán, granelero…), Centro de defensa (defensas), Fábrica de munición (lotes) y Dique lunar (solo reparación). Lista completa con requisitos en A3 y A4.
- **Tiempo por unidad:** `(Fe + Si) / (2500 · (1 + nivel de la instalación))` h a x1, ÷ 8, ÷ eficiencia. Hasta 5 órdenes por instalación.
- **Clase de casco** S/M/L/XL (por etiquetas: caza/ligera → S, media → M, grande → L, capital → XL) y **blindaje** por clase (`ARMOR`).
- **Variantes:** 20 variantes de las naves de línea (`VARIANTS`): un énfasis (nivel extra en una tecnología), su propio armamento y +10 % de coste.
- **Materiales en el coste** (desde la v16): naves de guerra M+ piden placas de titanio; L además componentes; XL además imanes. Civiles solo las XL. Munición especial y algunas investigaciones también (A3, A5, A2).
- **Reparación:** las naves vuelven con su casco; vuelan dañadas o se reparan en su instalación (o dique lunar) pagando el 30 % del coste por cada 100 % de casco perdido, en la mitad del tiempo de fabricación proporcional.
- **Defensas:** 24 tipos en secciones planetaria (superficie), orbital y minas. Algunas con máximo por planeta (escudos planetarios, Égida, Baluarte, Supernova). Consumen energía. Las derribadas quedan en `wrecked` y se reparan en el Centro de defensa por una parte de su coste.
- **Satélite solar:** se fabrica en el astillero pequeño 1, da energía, no sale del planeta.
- **Hangares:** algunas naves llevan cazas (`HANGAR`: crucero 2 … portanaves 60): los cazas que caben no gastan hélix en el viaje.
- Clases que existen pero no se fabrican: ver lista al final de A4 (naves de piratas y NPC).

### 8.13 Flotas, puestos y misiones (`game/fleet.ts`)

**Puestos por rol.** Cada flota tiene puestos militares, logísticos, de transporte y mineros (`slotRole`). Las sondas no ocupan. Los cazas cuentan por escuadrones de `min(12, 5 + nivel de hangar)`.

Puestos base por hitos del planeta de salida (`fleetLimits`):

| Hito | Militares | Apoyo | Flotas de combate fuera | Logística de flota que pide |
|---|---|---|---|---|
| Inicio | 2 | 0 | 1 | — |
| Hangar 3 | +1 | | | |
| Astillero pequeño 1 | +1 | 1 | | |
| Hangar 5 y astillero pequeño 3 | +2 | 2 | | |
| Astillero pequeño 5 | ≥ 10 | ≥ 3 | 2 | 1 |
| Astillero mediano 1 | 15 | 4 | 3 | 2 |
| Astillero orbital 1 | 20 | 6 | 4 | 3 |

Sin la Logística de flota pedida: −2 militares por nivel que falte (mínimo 6). Logísticos = transporte = `1 + apoyo + Intendencia`. Mando de escuadras +2 militares/nivel. Estado mayor +1 flota fuera/nivel.

Perfiles por misión: **combate** (ataque, escolta) = todos los puestos militares, logísticos y de transporte, 0 mineros. **Extracción** (minería) = mitad de militares (redondeo arriba), mineros, transportes y logísticos sin límite. Otras misiones sin límite de puestos. La **nave insignia** suma puestos de su rol: M +1, L +2, XL +3 (mineras el doble).

**Flotas organizadas** (`fleetGroups`): plantillas con nombre, insignia, naves, formación, doctrina y oficial. Cada nave pertenece a una sola flota (`fleetAllocation`). Se envían solas o varias a la vez (`sendFleets`): «juntas» (llegan a la vez; contra un nido combaten en la misma batalla) o «en paralelo».

**Misiones** (`MissionKind`) y quién puede ir (`missionAllows`). Cargueros de cualquier clase, naves logísticas y de reparación pueden acompañar **cualquier** misión.

| Misión | Destino | Nave clave | Qué hace |
|---|---|---|---|
| ataque | nido, mundo vecino, incursión en camino, suceso | naves de guerra (no mineras) | Batalla; según objetivo: saqueo, destruir defensas, bombardeo, «Sin cuartel» (solo nidos y mundos pequeños) |
| espionaje | nido, mundo, suceso | sonda | Informe con naves, defensas, botín y consejo (`scanAdvice`) |
| exploracion | sistema / cúmulo | sonda / sonda minera | Explora el sistema / prospecta el cúmulo («Prospección») |
| reciclaje | órbita con escombros, nido | reciclador | Recoge escombros |
| colonizacion / puesto | cuerpo | colonizadora | Funda colonia / puesto / luna |
| terraformacion | planeta | terraformadora | Se queda en órbita subiendo habitabilidad |
| mineria | cúmulo o gigante gaseoso | nave minera | Extrae hasta llenar la bodega y vuelve (8.20) |
| transporte | asentamiento propio | nave con bodega | Entrega carga y vuelve |
| despliegue | asentamiento propio (planeta o luna con dique) | cualquiera | Se queda allí |
| comercio | estación de mercado | con bodega o de guerra | Vende, cumple contratos y compra |
| escolta | suceso | naves de guerra | Escolta convoyes, mineros o colonos |

Reglas comunes del envío (`planMission`): hay que tener las naves (sanas primero, luego dañadas con más casco); sistema explorado cuando toca; límite de flotas de combate fuera; puestos; oficial libre y con base en ese planeta; vuelta al planeta de salida o a otro asentamiento que pueda recibir flotas (`returnTo`); carga por bodegas; hélix.

**Hélix del viaje** (`fuelCost`): ida y vuelta = `Σ consumo de cada nave · (d / 1000) · 0,5`, con d = media entre la distancia de ida y la de vuelta (la ida sola cuesta la mitad); los cazas que caben en hangares no cuentan; −4 % por nivel de Eficiencia de combustible; mínimo 1. Tanques propios = `consumo · 7` por nave, más los tanques de carga de cisternas y transportes L/XL (con 20 sistemas y un combate se gastan unos 2/3 del tanque; para ~100 sistemas hacen falta cisternas). Reglas: si la ida no cabe en los tanques, no se puede; si llevas menos que ida y vuelta, la vuelta va **a la deriva** (el tramo sin hélix 4 veces más lento); las misiones que pueden combatir cargan además una reserva para maniobrar y huir. El hélix sobrante vuelve al planeta al aterrizar.

**Bodegas** (EVE): general (mena, raros, refinados, baterías; volumen 1, baterías 2), tanques de carga (hélix, volumen 2) y pañol de munición (proyectil 2, misil 6, celda 2). Las **naves de guerra no llevan carga**: su bodega es solo pañol para munición rescatada (50 % de su `cargo`). El hélix y la munición solo viajan en cisternas, naves de suministro y transportes L/XL con bodegas separadas.

**Volver antes** (`recallMission`): una flota que va de camino vuelve tardando lo que llevaba volado.

### 8.14 Munición (`game/army.ts`, `data/ammo.ts`)

- **Munición básica en tres líneas** por asentamiento (`depot`): proyectiles (cañones, rotativos, riel), misiles (misiles, torpedos, bombas) y celdas (láser, plasma, iónico). Cada línea tiene una armería sin fábrica y crece con la Fábrica de munición; se repone sola a un ritmo lento pagando cada carga (celdas con energía de baterías). Valores en `SUPPLY_DEPOT` (A8). En lunas, la mitad. Relleno automático apagable (`ammoAuto`).
- Cada arma gasta por ráfaga 1 carga (S), 3 (M) u 8 (L). Las naves llevan a bordo `8 cargas × disparo por ronda` (unas 8 rondas).
- **A bordo:** las naves atracadas tienen su munición (`aboard`). Una flota sale con su parte; al volver la devuelve a las atracadas (lo que sobra, al depósito). **Rearmar es manual** (`rearmFleet` con porcentaje), como reparar. Las naves nuevas salen del astillero armadas desde el depósito.
- **Munición especial:** lotes de 50 cargas en la Fábrica de munición (19 tipos, tabla A5), guardados en el polvorín (2.000 por nivel de fábrica; mitad en lunas). Se cargan por tipo de arma; se pueden mezclar varios tipos en las mismas armas y en combate cada arma usa la que más daño esperado hace (`bestAmmo`). Vuelve a bordo con la flota (o al polvorín si se elige `specialToMagazine`).
- Sin bastante munición, el arma dispara «escasa» (60 % de daño) o «agotada» (20 %).
- ⚠️ `BASIC_AMMO` en `data/ammo.ts` conserva valores viejos (coste 4 Fe + 2 Si, armería 1.500, +1.000/nivel, reposición 25 + 60/nivel) que ya solo se usan en parte (`moonFactor`, `perShotSlot`); los valores reales están en `SUPPLY_DEPOT`.

### 8.15 Combate (`combat/battle.ts`)

Batalla espacial por rondas (6 normales; asedio hasta 15; «¡A muerte!» hasta 40 extra). Cada ronda:

1. **Escudos:** llenos en la ronda 1; después recargan el 35 % del máximo (defensas 25 %), mitad de tope si el generador está dañado, más lo que proyecten las naves de reparación. El terreno los modifica.
2. **Multiplicador por flota:** `(1 + 4 % · nivel del oficial) · cohesión · eficiencia`. Cohesión: límite de mando `8 + 6 · nivel`; lo que pasa del límite rinde al 40 %. Doctrina contra doctrina (matriz en A8) y golpe inicial ×1,5 si embosca donde el terreno lo permite. Sin hélix: ×0,75 y no puede huir.
3. **Quién combate:** las naves que caben en el frente del terreno (puntos de tamaño); contra defensas fijas entra toda la flota. En asedio el atacante solo alcanza la capa más baja que siga en pie; las defensas fijas disparan siempre que tengan alcance. **Aproximación:** primeras rondas solo armas de largo alcance, luego largo y medio (asedio 2 rondas, espacio 1).
4. **Disparos:** simultáneos, salvo superioridad ×3 en puntos (el bando fuerte dispara antes y lo que destruye no dispara). Cada arma elige blanco por idoneidad de tamaño (`SUIT`), prefiere rematar dañados y filas expuestas. Disciplina de fuego: armas M/L, torpedos y bombas no disparan a blancos con < 20 % de acierto.
   - **Acierto contra naves:** `clamp(0,65 + 0,07 · (experiencia propia − del blanco) + munición + terreno, 0,15, 0,95) × (1 − evasión · (1 − seguimiento del arma)) × factor contra cazas` (torpedos/bombas 0,12, armas L 0,4, M 0,75; la munición guiada recupera la mitad).
   - **Contra defensas fijas:** casi seguro, 85–98 %.
   - **Daño:** `daño · munición · multiplicador · (1 − cobertura) · (1 + bono de tecnología) · multiplicador por etiqueta`; explosivos se reducen contra firmas menores que su radio. **Escudo:** resiste según su tipo (deflector, reactivo, disipador, iónico) y la penetración de la munición; EM ×1,5 contra escudo; rebota si el disparo no llega al 1 % del escudo máximo. **Casco:** resistencia del blindaje por tipo de daño, EM ×0,5, y **blindaje contra penetración:** `max(0,03, (penetración / blindaje)^1,5)` (máx. 1). La penetración sale del calibre (mm × 0,4) o de `PEN_TABLE` por familia y tamaño, por el `armorPen` de la munición.
   - **Defensa de punto:** cañones rotativos y láseres S derriban misiles (45 %) y torpedos (30 %).
   - **Subsistemas:** las naves L y XL pueden perder motores, armas (−50 % de daño) o escudos (−50 %).
5. **Bajas:** casco 0 = destruida; < 20 % = inutilizada. Las naves de reparación reparan casco.
6. **Moral:** empieza en 60 + 5 · nivel del oficial; baja con las pérdidas (menos con pilotos veteranos) y 5 más si pierdes más del doble que el enemigo. Por debajo de 25 el bando se retira; la persecución le cuesta naves (más si están dañadas, son lentas o tienen motores dañados; menos con buen oficial).
7. **Fin:** 3 rondas seguidas sin hacer daño (sin munición o sin perforar) → el atacante se retira (empate). Con «¡A muerte!» (`noQuarter`), tras un empate se reagrupa (moral 50) y sigue.

Además: maniobrar gasta hélix por ronda (`0,125 · consumo · COMBAT_BURN` por clase: cazas 1,6, S 1, M 0,4, L 0,2, XL 0,12). **Escombros:** 30 % del coste (solo ferrita y silicio) de lo destruido que no es fijo. **Botín de restos** (`salvageFrom`): hélix de sus tanques, su munición, componentes y aleaciones, a veces raros; sube a las bodegas que tengan sitio.

**Experiencia:** cada batalla da `1500 · clamp(puntos enemigos / propios, 0,25, 4)` × 1 (victoria), 0,6 (empate) o 0,35 (derrota) a las clases que sobreviven y al oficial.

### 8.16 Asedio a tus planetas y defensa planetaria

Cuando llega una incursión (pirata o de una civilización) a un planeta:

1. **Capas del defensor:** 0 flota defensora, 1 reserva, 2 órbita (minas, escudos planetarios, defensas orbitales), 3 superficie.
2. **Flota defensora** (`Planet.guard`, pestaña Defensa planetaria): las flotas organizadas elegidas (y, si se quiere, las naves sueltas). Sale con el % de munición elegido (se completa del depósito al sonar la alarma) y el % de hélix (mínimo un combate completo; lo que sobra vuelve). Doctrina y formación propias. Pueden defender las naves de combate y las de apoyo (reparación, escudos, logística); cargueros y mineras no.
3. **Resto de naves atracadas**, según la orden: quedarse atracadas (si cae todo, se pierde el 40–80 % en los astilleros), reserva, huir y volver (pagan el salto) o refugiarse en la luna con dique.
4. Si la flota defensora se desmoraliza y tiene hélix, huye; las defensas siguen sin moral.
5. Si el atacante rompe todas las capas («breached»): según su objetivo, **saqueo** (se lleva el 40 % de cada recurso no protegido por búnkeres hasta llenar bodegas, y además hélix, baterías y bienes), **destruir defensas** o **bombardeo** (daña edificios, destruye el 15 % de lo expuesto y daña el Centro de defensa).
6. Tus defensas destruidas no desaparecen: **todas** pasan a derribadas (`wrecked`) y se reparan pagando en el Centro de defensa (la reconstrucción automática del 70 % de OGame, `DEFENSE_REBUILD`, solo se aplica a las defensas de los nidos piratas). Satélites: siempre caen algunos.
7. Si ganas, recuperas todo lo que había entre los restos del enemigo.

⚠️ Los piratas **solo atacan planetas** (nunca lunas ni puestos) y siempre el planeta más cercano al nido. Todas las batallas de asedio, intercepción y emboscada se libran en terreno «abierto»; el terreno solo cuenta en los nidos y en la minería.

### 8.17 Interceptar incursiones

Objetivo `{ type: "incursion" }` con misión ataque: la flota sale al encuentro y se cruza con la incursión en el tramo que le queda (`interceptLeg`, más cerca de tu planeta cuanto más lenta sea tu flota; margen 60 s). Batalla en el espacio con 1 ronda de aproximación. Si ganas o los piratas se retiran, la **incursión se cancela** y los supervivientes vuelven al nido. Las patrullas de la Vanguardia también pueden cortar incursiones en zonas de seguridad alta (40 %) o baja (12 %).

### 8.18 Piratas (`data/pirates.ts`, `game/fleet.ts`, `game/world.ts`)

- Al empezar: 3 nidos de saqueadores cerca del natal (Guarida nivel 1 en el mismo sistema, Nido nivel 2 a 2 sistemas, Fortín nivel 3 a 5) y 6 más repartidos a 6–60 sistemas (cuanto más lejos, más nivel, de 4 clases). Máximo 16 nidos.
- 5 niveles (Guarida, Nido, Fortín, Bastión, Ciudadela) × 4 clases (contrabandistas, saqueadores, corsarios, señor de la guerra) que escalan naves, defensas, botín, frecuencia y objetivos (A7).
- **Protección de novato:** no atacan antes de `max(7, día de su nivel)` días a x1 (nivel 1: 7, 2: 14, 3: 21, 4: 28, 5: 35).
- **Crecen** un 15 % cada 72 h a x1 hasta ×2,5 (solo después de empezar sus incursiones).
- **Incursiones** cada 60 h a x1 ×(0,75–1,25) × factor de la clase, con la mitad de sus naves, contra tu planeta más cercano. Se ven nada más salir.
- **Destruido** (saqueo): paga la recompensa (`bounty`) y reaparece a las 48 h a x1 un nivel más fuerte (hasta 5). **«Sin cuartel»** (destrucción total): botín y recompensa, el nido desaparece para siempre y otra banda un nivel más fuerte se instala en otro sistema.
- **Niebla de guerra:** un nido solo se ve si ya lo viste (incursión, sonda, señales), si su sistema está explorado o si está en el alcance de tus sensores (10 + 3 · Sensores sistemas). Si no, aparece como «señal».
- «Se busca» (recompensa extra que crece con el daño que te hace), jefes de élite, rescate de oficiales capturados, emboscadas a transportes y despliegues según la seguridad de la zona.

### 8.19 Civilizaciones y diplomacia (`data/diplomacy.ts`, `game/diplomacy.ts`)

- Los **mundos vecinos** (NPC) pertenecen a civilizaciones con carácter: pacífica, mercantil, neutral, expansionista o belicosa (14 grupos con nombre y otras que llegan nuevas). Empiezan 9 mundos (máx. 22 en el generador; la diplomacia permite hasta 36). Tipos de mundo: minero, comercial, agrícola, industrial, fortaleza.
- Cada 6 h a x1 piensan: la actitud tiende a un objetivo (base del carácter + buena voluntad de la embajada + 8 por trueque activo + favor de regalos + pactos − roces de frontera). Se expanden, ofrecen trueques, te declaran la guerra si la actitud baja de −50 (belicosas empiezan en −56). Nunca antes de 40 días a x1. Con la guerra se cansan y piden la paz.
- **Embajada** (cuenta la de mayor nivel del imperio): trueques a la vez `1 + nivel/2`, volumen, comisión 20 % − 2 %/nivel (mín. 4 %). Nivel 2 buena voluntad, 3 inteligencia (ver fuerza y planes), 4 pactos de no agresión, 6 alianzas (sin comisión, +25 % de volumen, regalos).
- **Trueque:** acuerdo continuo por hora aplicado en la producción (das un recurso, recibes otro). Tasa = rareza (Fe 1, Si 1,5, He3 3) × necesidades de la civilización (rotan cada ~4 días) × actitud × confianza (+2 %/día, máx. 15 %) × (1 − comisión). Encender y apagar es gratis; apagarlo reinicia la confianza.
- Acciones: declarar la guerra, proponer la paz (con tributo), pactos, regalos (600 créditos), aceptar o rechazar ofertas. Atacar o espiar un mundo (`{ type: "mundo" }`); atacarlo declara la guerra al salir. «Sin cuartel» contra un mundo de nivel ≤ 2 lo borra.
- Guerras entre civilizaciones (batallas cercanas como sucesos, puedes ayudar a un bando; los mundos de nivel 1 cambian de manos) y civilizaciones nuevas que llegan con colonos (protegidas 20 días).

### 8.20 Minería (`data/asteroids.ts`, `game/asteroids.ts`)

- Cada sistema tiene 1–3 **cúmulos** de asteroides (pequeño, mediano, grande) con 4–9 asteroides de 40.000–400.000 de mena. Menas: ferrita, silicio, hielo de helio-3, cobre, titanita, neodimio. Cada región tiene una «veta» dominante; las menas raras abundan más en zonas sin ley.
- **Prospección:** misión exploración con **sonda minera** a un cúmulo: ves sus asteroides y su mena (el escaneo dura 30 min a x1).
- **Minería:** misión minería con naves mineras (cargueros suman bodega). Extrae por **orden de prioridad** de asteroides (por defecto lo más valioso por hora; editable antes y durante la misión con `setMiningPriority`). La mena dura (titanita 0,5, neodimio 0,35, cobre 0,8) se extrae más despacio, salvo con mineros de profundidad. Ritmo: `ritmo de la nave · (1 + 10 % Láseres de extracción + 5 % Coordinación minera) · 8`; bodega `· (1 + 10 % Bodegas de mena)`. Vuelve con la bodega llena o el cúmulo agotado.
- Un cúmulo vaciado se regenera (otro nuevo) a las 36 h a x1.
- **Gigantes gaseosos:** se minan como cuerpo: 90 % helio-3. Ya no se minan otros planetas ni lunas.
- **Piratas:** probabilidad por seguridad (alta 12 %, baja 40 %, sin ley 70 %). Postura «huir» (corta y vuelve con lo extraído) o «combatir» (pelean las escoltas). Si pierde, se pierde la mitad de la mena.
- Draga de gas: el 70 % de lo que extrae es su recurso. Minero de profundidad: saca raros.

### 8.21 Industria, bienes y créditos

- **Extractor de recursos raros:** `1,5 · curva(N) · peso del cuerpo` por hora a x1 (pesos en `RARE_YIELD`: volcánicos y asteroides iridio, gaseosos y helados xenón…; templados nada).
- **Refinería:** una receta a la vez (aleaciones, componentes, placas de titanio, imanes, hélix), `ritmo · curva(N) · eficiencia · (1 + 10 % Refinado) · 8` por hora, si hay materia prima. Se para con el almacén de bienes lleno.
- **Almacén de bienes:** tope por bien 2.000 sin almacén; con almacén, `max(2.000, ⌊capacidad de almacén(N) · 0,2⌋)`.
- **Créditos:** entran por impuestos (`población · 0,0001` por hora a x1 en planetas y colonias), recompensas de nidos, contratos, escoltas, ventas y sucesos. Salen por mantenimiento de puestos (12/h a x1 cada uno), compras, cursos de la academia, regalos y rescates.

### 8.22 Mercado, contratos y rutas (`game/market.ts`)

- **Estaciones:** 54 en total: un mercado regional por región (45) y un centro de la Vanguardia por galaxia (9). Precios de referencia en A6, con prima por seguridad (alta ×1, baja ×1,08, sin ley ×1,2), diferencia compra/venta 3 % y efecto de tus operaciones que se desvanece a la mitad cada 24 h a x1.
- **Puerto comercial** (Comercio 1): compra y venta al momento en el mercado regional y órdenes a precio fijo (máx. 6) que se cruzan cada hora de partida (hasta el 12 % del volumen cada vez). Impuesto regional 5 % − 0,5 %/nivel de Comercio − 0,3 %/nivel de puerto (mín. 1 %); centros de la Vanguardia 1 %.
- **Convoyes de comercio** (misión comercio): venden la carga, cumplen contratos de esa estación y compran lo pedido. Emboscada al llegar según seguridad (4 %, 18 %, 40 %); si pierden, se llevan el 60 % de la carga.
- **Contratos:** tablón de 3 cada día de partida (entrega de un bien en una estación o caza de un nido), máx. 3 aceptados a la vez, con plazo. Con Comercio 2 los contratos pueden pedir bienes, no solo recursos (⚠️ el texto de la tecnología no lo dice).
- **Rutas automáticas** (Comercio 3): origen → destino con cargueros fijos; lleva lo que sobra por encima de lo que se deja en el origen (y bienes si se pide); reintenta a las 2 h a x1 si no hay nada; gastan hélix de verdad.
- **Comerciante** (en cualquier asentamiento): cambia un recurso básico por otro a precio de referencia perdiendo el 20 %.
- **Reprocesar** naves sanas y defensas en la refinería: 50 % del coste + 5 %/nivel de Reprocesado (máx. 80 %).

### 8.23 Universo vivo (`data/world.ts`, `game/world.ts`)

- Cada 6 h a x1 hay un 80 % de que nazca un **suceso** (máx. 10 activos). Los hostiles no salen los 3 primeros días; la gran incursión no antes de 60.
- 14 tipos: convoy mercante (escolta o asalto; a veces cisterna que paga en hélix), convoy de botín pirata, patrulla de la Vanguardia, mineros independientes, mercader ambulante, colonos en ruta, petición de reparación en el dique lunar, batalla cercana, guerra entre bandas, restos a la deriva, bloqueo pirata de un mercado, señales de nido nuevo, jefe pirata de élite, gran incursión.
- Para participar: misión con objetivo `{ type: "suceso", eventId, side }` o escolta; `eventRoles` dice qué papeles hay y hasta cuándo. Las batallas solo entre NPC se guardan en el suceso, no en Informes.
- `NewGameOptions.livingWorld`: encendido en el juego, apagado en las pruebas que fijan `speed`.

### 8.24 Ejército: oficiales y tripulaciones (`game/army.ts`, `experience.ts`)

- **Oficiales:** se forman en la Academia (uno por nivel de la mejor academia; coste 2.000 Fe, 2.000 Si, 1.000 He3 y 300 créditos). Niveles 1–10 con 6 estrellas. Cursos hasta nivel `academia ÷ 2` (máx. 4); más arriba, solo combatiendo. Mandan la flota en la que van (bono de daño, mando, moral, persecución). El mejor oficial libre de un planeta manda su guarnición. Si cae toda su flota, 50 % de perderse (o quedar cautivo de los piratas, con rescate). El rasgo del oficial es solo descriptivo.
- **Tripulaciones:** XP por clase de nave y planeta (Recluta, Regular, Experimentado, Veterano, Élite, As). Una nave nueva diluye la XP del grupo; sin naves vuelve a 0. La academia entrena hasta Experimentado. Cola de la academia: 3.
- La experiencia afecta al acierto (0,07 por nivel de diferencia) y a la resistencia de la moral.

### 8.25 Formaciones, doctrinas, terrenos e inteligencia

- **Formaciones** (`data/formations.ts`): cada hueco (S, M, L, XL, apoyo) va en vanguardia (recibe ×1,6, pega +10 %), línea o retaguardia (recibe ×0,35 mientras aguante lo de delante; sus armas de corto alcance no llegan). 5 de serie editables y propias, por misión y en la flota defensora.
- **Doctrinas:** asalto, defensa, emboscada, flanqueo, con matriz de ventajas (A8).
- **Terrenos:** abierto, asteroides, nebulosa, estrella (frente, cobertura, precisión, escudos, si permite emboscada) (A8).
- **Escaneos** (`game/intel.ts`): `scanAdvice` resume al enemigo por clase, fuego por alcance y familia, amenazas y qué llevar; `fleetBrief` valora tu flota contra él (semáforo); `unitProfile` alimenta las fichas.

### 8.26 Informes, registro y balance

- Informes (máx. 40, papelera por uno, leídos o todos) de batallas, espionajes, exploraciones, minería, comercio, etc., con botín, robado, rescatado, munición gastada, hélix, asedio por capas y formaciones.
- `operationBalance`: balance de un ataque en créditos a precio de referencia (botín + bienes + recompensa − munición − hélix − naves perdidas − reparaciones). Se muestra en el informe.
- Registro de sucesos (`log`, máx. 200) para notificaciones y el resumen de «lo que pasó mientras no estabas».

### 8.27 Bots (`src/ai/`)

`economyBot` juega la economía sin pantallas (`sim:economia`); `militaryBot` hace una campaña (economía, cazas, defensas, ataques a nidos, colonia) para `sim:campana` y pruebas. No hay IA rival del jugador más allá de piratas, sucesos y civilizaciones.

---

## 9. Problemas conocidos: errores, incoherencias y cosas a medio hacer

Revisados en el código a fecha de este documento. Cada punto dice dónde mirar. Ninguno está arreglado: es trabajo para el siguiente proyecto (pregunta a AD antes de cambiar reglas de juego).

### 9.1 Errores

1. **La carga que acompaña a una colonizadora se rechaza.** `CARGO_MISSIONS` incluye `colonizacion` y `puesto`, la interfaz ofrece el panel de carga y una prueba (`logistica.test.ts`) dice que «los cargueros que van con la colonizadora dejan su carga en la nueva colonia», pero `planMission` (`game/fleet.ts`, bloque «Bodegas») devuelve «Esta misión no lleva carga» para cualquier misión que no sea transporte, despliegue o comercio. Comprobado ejecutando `planMission`: sin carga = ok, con 1.000 de ferrita = error. Arreglo probable: añadir `colonizacion` y `puesto` a esa condición y revisar que `settle` entregue la carga.
2. **Sensores no adelanta el aviso de incursiones.** La tecnología dice «ves antes las incursiones que se acercan», pero toda incursión se ve en el instante en que sale (`launchRaid` registra `incursion_detectada` al lanzarla). Sensores solo sube el alcance para ver nidos.
3. **Primer asentamiento = planeta natal, a fuego.** `homeOf` usa `state.planets[0]`, `fieldsFor` reconoce el natal por `id === "p1"`, la migración v16 da los materiales a `planets[0]` y varias funciones (contratos, seguridad de minería) toman `planets[0].coords`. Hoy funciona porque el natal nunca se pierde ni se reordena, pero cualquier cambio que lo permita romperá cosas.

### 9.2 Textos del juego que no cuadran con las reglas

4. **Fábrica de robots:** dice «+10 % por nivel», la fórmula de OGame divide el tiempo por (1 + nivel) (nivel 1 = el doble de rápido).
5. **Restos del helio-3 como combustible** (desde la v13 el combustible es el hélix): textos de Búnker de helio-3 («siempre queda combustible para que la flota escape»), Dique lunar («repostar helio-3»), Eficiencia de combustible («queman mejor el helio-3»), comentarios de `PlanetGuard.fuelPct`, `fuelCost`, `combatFuelReserve`, `missionFuelLeft`, `burnFuel` y del asedio.
6. **«Combustible de salto»** (sustituido por el hélix en la v13) sigue en los textos de la Refinería y del Extractor de recursos raros. La Refinería dice «aleaciones, componentes o combustible de salto», pero hoy tiene cinco recetas.
7. **Promesas de cosas que no existen:** Energía de fusión («la central de fusión llega en la fase 5»), Química («Química 4 abre la energía nuclear»), Ingeniería estructural («fase 2»), comentario de `isLogistics` («víveres»).
8. **Comercio interestelar 2** permite contratos con bienes (`contractBoard`), pero el texto de la tecnología solo menciona los niveles 1 y 3.
9. **Puesto avanzado:** el aviso dice que solo admite «minas, almacenes, energía y defensas», pero admite todo edificio marcado para cualquier sitio (`EVERYWHERE`): Planta de hélix, Fábrica de munición, Centro de defensa, extractor de raros, plantas y bancos de baterías, búnkeres…
10. **`docs/ARQUITECTURA.md` desactualizado:** se para en la v15; no habla de combate con blindaje, diplomacia, minería por cúmulos ni materiales. Además da cifras viejas: saqueo pirata 25 % (el código usa 40 %), munición básica a 2 Fe + 1 Si con depósito 1.500 + 5.000 por nivel (el código: `SUPPLY_DEPOT`), y `save.ts` habla de IndexedDB (la web usa `localStorage`).
11. **Comentario de `PIRATES.respawnH`:** «un nivel más fuerte, hasta el 3»; el código sube hasta el 5.

### 9.3 Reglas raras o sin mucho sentido

12. **Casillas casi irrelevantes:** desde el PR #27 cada edificio ocupa casillas una sola vez, pero las colonias siguen ganando 2 casillas por **nivel** construido. Una colonia casi nunca se queda sin sitio.
13. **Terreno solo en nidos y minería:** asedios a tus planetas, intercepciones, emboscadas a convoyes y batallas de sucesos se libran siempre en «abierto».
14. **Los piratas solo atacan planetas**, y siempre el más cercano al nido: lunas y puestos avanzados nunca reciben incursiones (ni hace falta defenderlos).
15. **Baterías todo o nada:** con cualquier cantidad de baterías la eficiencia energética es 1 hasta que se vacían; no hay estado intermedio.
16. **Coordinación minera** suma 3 puestos mineros por nivel en `fleetLimits`, pero la minería ya tiene puestos mineros sin límite: esa parte no hace nada (su efecto real es +5 % de extracción).
17. **Campos que no se usan:** `ShipClass.supplyDays` (víveres, quitados en la v14), `Officer.trait` (solo descriptivo), población (solo para impuestos), constantes viejas de `BASIC_AMMO` (coste, armería, reposición) sustituidas por `SUPPLY_DEPOT`.
18. **Investigación global, laboratorio local:** una sola investigación a la vez para todo el imperio, pero el nivel de laboratorio que cuenta es el del planeta que la paga (no hay red de laboratorios).
19. **Velocidad x8** contra el diseño de «meses hasta las capitales» (8.1).
20. **Sin bóveda para bienes, hélix ni munición:** un saqueo puede llevárselos; los búnkeres solo protegen ferrita, silicio y helio-3 (es la decisión D12 del rediseño).

### 9.4 A medio hacer o pendiente de verificar

21. **El artefacto de claude.ai** seguramente no tiene los PR #28 a #31.
22. **Correo de Supabase:** sin SMTP propio, otros jugadores no reciben la confirmación (6.1).
23. **PR #26** abierto y sin fusionar por decisión de AD.
24. **Arte que falta:** sonda minera, la mayoría de naves y defensas, edificios nuevos (refinería, plantas, embajada…), créditos y población (SVG provisional), munición especial (cae a SVG).
25. **Visor de batalla:** el motor solo guarda totales por ronda y bando (no quién disparó a quién), así que no se puede contar la batalla disparo a disparo sin cambiar `RoundSnapshot`.
26. **Ramas viejas** en el remoto (3.2).

---

## 10. Trabajo pendiente y decisiones abiertas

### 10.1 Rediseño en 4 fases (esperando a AD)

AD pidió el 2026-12-10 un rediseño grande. Hay un plan (archivo del proyecto `nova-command/rediseno/plan-rediseno.md`) con 9 PR (guardados v17 a v23) y **17 decisiones (D1–D17) sin contestar**. Nada está empezado en código. Resumen (★ = opción recomendada por Claude):

- **Fase 1 (v17–v19):** Alto Mando y Astillero Capital; biomas y lunas (helio-3 lunar, Phalanx, muelle avanzado); rutas v2 (exportar/importar por recurso, asignación automática, escolta, pausas).
- **Fase 2 (v20–v21):** refinerías separadas (Fundición, Planta electromagnética, Arsenal) y munición con bienes, Sobrecarga industrial; almacenes por categoría, Bóveda blindada, escudos de defensas con energía.
- **Fase 3 (v22–v23):** triángulo rastreo/firma, perfiles de daño, guerra electrónica, doctrinas de fuego, escombros y terreno; bloqueo orbital, IA adaptativa, piratas contra rutas.
- **Fase 4 (sin cambio de guardado):** HUD en dos niveles, alertas, navegación inferior en móvil, pestaña Logística, asistente de flota, panel de galaxia, visor con «Simular combate».

| | Decisión | ★ Recomendada |
|---|---|---|
| D1 | Capacidad de mando | Blanda: colonia 3, base lunar 1, puesto 0,5; Alto Mando 10 + 4/nivel; −4 % por punto de más (tope −60 %); sin límite duro de 10 |
| D2 | Naves capitales | Astillero Capital: el natal de inicio; en colonia con Astillero orbital 8 y Alto Mando 6, coste ×4 |
| D3 | Biomas | Capa aparte: Férrico, Silíceo, Volátil, Equilibrado |
| D4 | Menas en planetas | Extractor de menas solo en el bioma afín, ritmo bajo |
| D5 | Afinidad industrial | +25 % de velocidad, −20 % de energía |
| D6 | Muelle avanzado | Ampliar el Dique lunar (nivel 6+) |
| D7 | Phalanx lunar | Detecta flotas a N sistemas (N = nivel) |
| D8 | Naves de las rutas | Automáticas con tope y reservas |
| D9 | Límite de rutas | 3 + Comercio sobre 3 + Alto Mando |
| D10 | Refinerías | Edificios separados con ritmo continuo 0–100 % |
| D11 | Almacenes | 3 por categoría que heredan el nivel más alto |
| D12 | Bóveda | Una que protege una cuota por categoría |
| D13 | Sobrecarga | +25 % durante 4 h, 8 h de enfriamiento |
| D14 | Tipos de daño | Quedan los 4 actuales |
| D15 | Guerra electrónica | Naves de apoyo nuevas (ECM, inhibidor, pintora) |
| D16 | Escombros y terreno | 35 % con bienes; nebulosa sin escudos; asteroides −30 % rastreo a armas L |
| D17 | Bloqueo orbital | Una flota hostil en tu órbita corta las rutas de ese mundo |

### 10.2 Otras cosas abiertas

- **Multijugador** (idea de AD: elegir Solo o Multijugador al entrar, universo compartido). Propuesta: servidor con la última palabra (motor en Supabase Edge Functions, cron para resolver llegadas), 6 fases. Faltan 5 respuestas de AD (un universo o por temporadas, velocidad, si la partida solo pasa a multijugador, protección de novato, alianzas) y: SMTP, token de Supabase como secreto de GitHub, plan Pro más adelante, 2–3 probadores.
- **Visor de batalla:** propuesta con 25 ideas y bocetos (archivo `nova-command/batalla/visor-batalla-propuesta.html`); paquete recomendado «Que se entienda» (ideas 1, 2, 4, 5, 6, 7, 8, 14). AD no ha elegido.
- **Ideas de combate sin construir** (de la lista de 16 de 2026-12-06): orden de frente y reserva tipo Ikariam, escudo planetario alimentado por baterías, alerta temprana y refuerzos, umbral de retirada e interdicción, detección y emboscada, oleadas de portanaves, abordaje.
- **Universo vivo sin construir:** sondas espía piratas, sucesos de economía, fenómenos, facciones con reputación.
- **Pendientes de diseño viejos:** ambientación, rebalance general, recursos nuevos (chatarra pirata, antimateria, reliquias…), iconos de game-icons.net (CC BY 3.0).

---

## 11. Forma de trabajar con AD

- Responder **en español**, en frases claras y cortas. AD no es programador: explica resultados, no código.
- Para cambios grandes, **opciones numeradas** con una recomendada; AD elige y después se construye.
- Trabajar siempre en una **rama con pull request**. **No fusionar en `main` sin la aprobación explícita de AD**: fusionar es publicar para él.
- Antes de pedir aprobación: `npm test`, `npm run typecheck` y `npm run build` en verde, y capturas de pantalla (escritorio y móvil) de lo visual.
- Nunca romper la partida de AD: subir `SCHEMA_VERSION` con migración cuando cambie el estado, y rellenar valores por defecto.
- Reglas de diseño que AD fijó y conviene no romper sin preguntar:
  - El helio-3 es solo materia prima; las naves queman **hélix**.
  - Solo cisternas y naves de suministro llevan combustible y munición de reserva; las naves de guerra no llevan carga; los transportes S/M llevan mena y materiales, los L/XL tienen bodegas separadas.
  - Cada cosa con tarjeta tiene ficha detallada; las tarjetas muestran solo el resumen de armas y «buena contra».
  - Las misiones se configuran en una ventana; las formaciones solo muestran las clases que tienes.
  - Cada nave pertenece a una sola flota organizada.
  - La munición especial se queda a bordo al volver; el rearme es manual con porcentaje.
  - La interceptación tiene que parar la incursión.
  - Nombres: «Sin cuartel» = destrucción total; «¡A muerte!» = seguir tras un empate.
  - Minería: los textos de las tecnologías no deben hablar de puestos mineros.
- Arte: AD lo genera con Gemini; los prompts van **en inglés**, en prosa autocontenida, y las notas en español. Reglas de escala y estilo en `nova-command/arte/Nova Command · Prompts de arte v3.md`. Nombres de archivo: `u_<id>.webp` tarjeta, `i_<id>.webp` icono, `<id>.webp` / `<id>_luna.webp` edificios, `municion/<tipo>.webp`.

---

## 12. Glosario

- **a x1 / x8:** valor antes y después de aplicar la velocidad del universo (8).
- **Asentamiento:** planeta natal, colonia, luna o puesto avanzado (`Planet`).
- **Hélix:** combustible de las naves, refinado del helio-3.
- **Línea de munición:** proyectil, misil o celda (munición básica).
- **Polvorín:** almacén de munición especial (Fábrica de munición).
- **Puesto (de flota):** plaza militar, logística, de transporte o minera en una flota.
- **Capa:** escalón del asedio (flota defensora, reserva, órbita, superficie).
- **Sin cuartel:** objetivo de destrucción total. **¡A muerte!:** seguir combatiendo tras un empate.
- **Vanguardia:** la autoridad del universo (patrullas, centros de comercio).
- **Suceso:** evento del universo vivo.
- **Cúmulo:** grupo de asteroides de un sistema que se prospecta y se mina.
- **actedAt:** hora de la última orden del jugador; decide qué copia gana al sincronizar.

---

## Apéndice A. Tablas de datos generadas del código

Generadas con un script que importa el motor (`packages/engine/src/index.ts`) en `main` 5300d74. Si cambias los datos, vuelve a generarlas con `npx tsx tools/doc/tablas-traspaso.ts > tablas.md` y pega el resultado aquí.


### A1. Edificios (`data/buildings.ts`)
Coste del nivel N = coste base · crecimiento^(N−1). «Dónde»: planeta/luna/puesto (sin dato = solo planeta). «Luna máx.»: nivel máximo en luna pequeña/mediana/grande.

| id | Nombre | Tipo | Coste base | Crec. | Requisitos | Dónde | Luna máx. | Efecto numérico | Casillas |
|---|---|---|---|---|---|---|---|---|---|
| `mina_ferrita` | Mina de ferrita | mina | 60 Fe · 15 Si | 1.5 |  | planeta/luna/puesto |  | produce ferrita f=30; consume 10 | 1 |
| `mina_silicio` | Mina de silicio | mina | 48 Fe · 24 Si | 1.6 |  | planeta/luna/puesto |  | produce silicio f=20; consume 10 | 1 |
| `extractor_helio3` | Extractor de helio-3 | mina | 225 Fe · 75 Si | 1.5 | mina_ferrita 3, central_termica 2 | planeta/luna/puesto |  | produce helio3 f=10; consume 20 | 1 |
| `central_termica` | Central térmica | energia | 75 Fe · 30 Si | 1.5 |  | planeta/luna/puesto |  | energía +22 | 1 |
| `parque_eolico` | Parque eólico | energia | 150 Fe · 90 Si | 1.55 | tec: ingenieria_energetica 1; rasgo: atmosfera | planeta |  | energía +18 | 1 |
| `represa_hidro` | Represa hidroeléctrica | energia | 400 Fe · 200 Si | 1.6 | tec: ingenieria_energetica 2; rasgo: agua | planeta |  | energía +34 | 2 |
| `almacen_ferrita` | Almacén de ferrita | almacen | 1000 Fe | 2 |  | planeta/luna/puesto |  | almacena ferrita | 1 |
| `almacen_silicio` | Almacén de silicio | almacen | 1000 Fe · 500 Si | 2 |  | planeta/luna/puesto |  | almacena silicio | 1 |
| `tanque_helio3` | Tanque de helio-3 | almacen | 1000 Fe · 1000 Si | 2 |  | planeta/luna/puesto |  | almacena helio3 | 1 |
| `fabrica_robots` | Fábrica de robots | industria | 400 Fe · 120 Si · 200 He3 | 2 | mina_ferrita 4, mina_silicio 2 | planeta |  | consume 8 | 1 |
| `laboratorio` | Laboratorio | ciencia | 200 Fe · 400 Si · 200 He3 | 2 | mina_silicio 2 | planeta |  | consume 12 | 1 |
| `hangar` | Hangar de cazas | industria | 400 Fe · 200 Si · 100 He3 | 2 | tec: ingenieria_estructural 1 | planeta |  | consume 10 | 1 |
| `astillero_pequeno` | Astillero pequeño | industria | 800 Fe · 400 Si · 200 He3 | 2 | hangar 2; tec: ingenieria_estructural 2 | planeta |  | consume 15 | 1 |
| `centro_defensa` | Centro de defensa | defensa | 600 Fe · 300 Si | 2 | laboratorio 1; tec: balistica 1 | planeta/luna/puesto |  | consume 10 | 1 |
| `astillero_mediano` | Astillero mediano | industria | 6000 Fe · 4000 Si · 1500 He3 | 2 | astillero_pequeno 4; tec: ingenieria_estructural 3 | planeta |  | consume 25 | 1 |
| `base_lunar` | Base lunar | industria | 4000 Fe · 8000 Si · 4000 He3 | 2 |  | luna |  |  | 1 |
| `academia` | Academia espacial | ciencia | 1000 Fe · 2000 Si · 500 He3 | 2 | laboratorio 2, hangar 1 | planeta |  | consume 15 | 1 |
| `fabrica_municion` | Fábrica de munición | industria | 1500 Fe · 800 Si · 400 He3 | 2 | centro_defensa 1; tec: quimica_municion 1 | planeta/luna/puesto | 2/4/6 | consume 12 | 1 |
| `astillero_orbital` | Astillero orbital | industria | 40000 Fe · 25000 Si · 10000 He3 | 2 | astillero_mediano 8; tec: materiales_compuestos 4 | planeta |  | consume 40 | 1 |
| `dique_lunar` | Dique lunar | industria | 5000 Fe · 3000 Si · 1000 He3 | 2 | base_lunar 1 | luna | 3/6/10 | consume 8 | 1 |
| `extractor_raros` | Extractor de recursos raros | mina | 3000 Fe · 3000 Si · 1000 He3 | 1.8 | tec: mineria_profunda 4 | planeta/luna/puesto | 4/7/10 | consume 20 | 1 |
| `refineria` | Refinería | industria | 4000 Fe · 2500 Si · 1000 He3 | 1.8 | fabrica_robots 2; tec: refinado 1 | planeta/luna | 3/5/8 | consume 15 | 1 |
| `puerto_comercial` | Puerto comercial | almacen | 2000 Fe · 2000 Si · 500 He3 | 1.8 | tec: comercio 1 | planeta/luna | 2/4/6 | consume 5 | 1 |
| `banco_baterias` | Banco de baterías | energia | 2000 Fe · 3000 Si · 500 He3 | 1.7 | central_termica 4; tec: ingenieria_energetica 2 | planeta/luna/puesto | 3/6/10 | baterías f=160 | 1 |
| `bunker_ferrita` | Búnker de ferrita | almacen | 2000 Fe · 1000 Si | 1.7 | almacen_ferrita 2, centro_defensa 1 | planeta/luna/puesto | 2/4/6 | protege ferrita f=4000 | 1 |
| `bunker_silicio` | Búnker de silicio | almacen | 2000 Fe · 1500 Si | 1.7 | almacen_silicio 2, centro_defensa 1 | planeta/luna/puesto | 2/4/6 | protege silicio f=3000 | 1 |
| `bunker_helio3` | Búnker de helio-3 | almacen | 2500 Fe · 1500 Si | 1.7 | tanque_helio3 2, centro_defensa 1 | planeta/luna/puesto | 2/4/6 | protege helio3 f=1500 | 1 |
| `planta_helix` | Planta de hélix | industria | 400 Fe · 200 Si | 1.5 | extractor_helio3 1 | planeta/luna/puesto | 5/8/12 | consume 10 | 1 |
| `deposito_helix` | Almacén de hélix | almacen | 1000 Fe · 1000 Si | 2 | planta_helix 1 | planeta/luna/puesto |  |  | 1 |
| `almacen_bienes` | Almacén de bienes | almacen | 1500 Fe · 1200 Si | 2 | almacen_ferrita 1 | planeta/luna/puesto | 4/7/10 |  | 1 |
| `planta_baterias` | Planta de baterías | energia | 1500 Fe · 2500 Si · 300 He3 | 1.6 | central_termica 2; tec: ingenieria_energetica 1 | planeta/luna/puesto | 3/6/10 |  | 1 |
| `embajada` | Embajada | diplomacia | 2000 Fe · 3000 Si · 500 He3 | 1.8 | laboratorio 1 | planeta |  | consume 15 | 1 |

### A2. Investigaciones (`data/research.ts`)
Coste del nivel N = base · crecimiento^(N−1). «Lab»: nivel de laboratorio del planeta que investiga. «Materiales»: bienes que pide desde el nivel indicado (`data/materials.ts`, TECH_MATERIALS).

| id | Nombre | Rama | Coste base | Crec. | Lab | Requisitos | Materiales | Efecto (texto del juego) |
|---|---|---|---|---|---|---|---|---|
| `ingenieria_energetica` | Ingeniería energética | Química y energía | 800 Si · 400 He3 | 2 | 1 |  |  | +2 % de energía por nivel. Nivel 1: parque eólico. Nivel 2: represa hidroeléctrica. |
| `mineria_profunda` | Minería profunda | Industria | 400 Fe · 300 Si | 2 | 1 |  |  | +2 % de producción de las minas por nivel. |
| `automatizacion` | Automatización | Industria | 600 Fe · 400 Si · 200 He3 | 2 | 2 | ingenieria_energetica 1 |  | Las obras se construyen un 5 % más rápido por nivel. |
| `quimica` | Química | Química y energía | 200 Fe · 600 Si · 200 He3 | 2 | 1 |  |  | Base de combustibles y munición. Química 4 abre la energía nuclear. |
| `ingenieria_estructural` | Ingeniería estructural | Estructura y materiales | 800 Fe · 200 Si | 2 | 2 |  | desde nv 5: placas_titanio 0.04 | Cascos de nave. Necesaria para el hangar y los astilleros (fase 2). |
| `electronica` | Electrónica | Sensores y guerra electrónica | 300 Fe · 600 Si · 100 He3 | 2 | 2 |  | desde nv 4: componentes 0.04 | Base de sensores, sondas y guerra electrónica. |
| `propulsion_combustion` | Propulsión de combustión | Propulsión | 400 Fe · 600 He3 | 2 | 1 | quimica 1 |  | Motores de cazas, fragatas y cargueros. Cada nivel: +5 % de velocidad. |
| `balistica` | Balística | Armas | 600 Fe · 200 Si | 2 | 1 | ingenieria_estructural 1 |  | Cañones cinéticos: cazas, fragatas, Centinela y Enjambre. +3 % de daño cinético por nivel. |
| `coheteria` | Cohetería | Armas | 800 Fe · 400 Si · 200 He3 | 2 | 2 | quimica 1 |  | Misiles y torpedos: caza-bombardero y lanzamisiles Avispa. +3 % de daño explosivo por nivel. |
| `quimica_municion` | Química de munición | Química y energía | 400 Fe · 800 Si · 400 He3 | 2 | 3 | quimica 2 |  | Cargas explosivas para torpedos. Base de la munición avanzada (fase 4). |
| `escudos` | Escudos | Escudos | 200 Fe · 600 Si | 2 | 2 | ingenieria_energetica 2 | desde nv 4: componentes 0.03 | Escudos deflectores para fragatas y bombarderos. +3 % de escudo por nivel. |
| `sensores` | Sensores | Sensores y guerra electrónica | 200 Fe · 800 Si · 200 He3 | 2 | 2 | electronica 1 | desde nv 4: componentes 0.04 | Sondas de espionaje. Más nivel: ves antes las incursiones que se acercan. |
| `terraformacion` | Terraformación | Industria | 1000 Fe · 2000 Si · 1000 He3 | 2 | 3 | quimica 2, ingenieria_energetica 2 |  | Nave colonizadora. Nv 1: terraformar templados (habitabilidad 40 a 60). Nv 2: áridos y oceánicos, y más rápido. Nv 3: helados y volcánicos. Nv 4: cúpulas sin atmósfera. Nv 5: estaciones en gigantes gaseosos. |
| `administracion_imperial` | Administración imperial | Industria | 2000 Fe · 4000 Si · 2000 He3 | 2 | 4 | terraformacion 1 |  | Gobernar más colonias: una más cada 2 niveles (empiezas con 10). |
| `materiales_compuestos` | Materiales compuestos | Estructura y materiales | 1200 Fe · 600 Si | 2 | 4 | ingenieria_estructural 3, quimica 2 | desde nv 3: placas_titanio 0.04 | Blindaje de destructores y cruceros. +2 % de casco por nivel en todas las naves y defensas. |
| `aleaciones_avanzadas` | Aleaciones avanzadas | Estructura y materiales | 8000 Fe · 4000 Si · 2000 He3 | 2 | 7 | materiales_compuestos 6, quimica 5 | desde nv 1: placas_titanio 0.05 | Cascos de cruceros de batalla, acorazados y bombarderos de línea. +3 % de casco por nivel. |
| `laseres` | Láseres | Armas | 400 Fe · 800 Si | 2 | 3 | ingenieria_energetica 2 | desde nv 3: componentes 0.04 | Armas térmicas: destructores, cruceros y defensas láser. +3 % de daño térmico por nivel. |
| `canones_riel` | Cañones de riel | Armas | 4000 Fe · 2000 Si · 1000 He3 | 2 | 5 | balistica 4, ingenieria_energetica 4 | desde nv 2: placas_titanio 0.02, imanes 0.03 | Proyectiles acelerados de largo alcance: crucero pesado, crucero de batalla, Ballesta y Tridente. +3 % de daño cinético por nivel. |
| `torpedos` | Torpedos | Armas | 6000 Fe · 4000 Si · 2000 He3 | 2 | 6 | coheteria 5, quimica_municion 3 | desde nv 3: componentes 0.03 | Torpedos pesados contra naves grandes: Leviatán y Kraken. +3 % de daño explosivo por nivel. |
| `plasma` | Plasma | Armas | 8000 Fe · 8000 Si · 4000 He3 | 2 | 7 | laseres 6, energia_fusion 4 | desde nv 1: imanes 0.04 | Cañones de plasma: acorazados, Fragua, Volcán y Supernova. +3 % de daño térmico por nivel. |
| `ionica` | Iónica | Armas | 2000 Fe · 4000 Si · 1000 He3 | 2 | 5 | laseres 3, electronica 4 | desde nv 1: componentes 0.03, imanes 0.02 | Armas EM que derriban escudos: Relámpago y Tempestad. +3 % de daño EM por nivel. |
| `motor_fusion` | Motor de fusión | Propulsión | 2000 Fe · 4000 Si · 1000 He3 | 2 | 4 | propulsion_combustion 4, ingenieria_energetica 3 | desde nv 3: imanes 0.03 | Motor de destructores y cruceros. +5 % de velocidad por nivel a las naves que lo usan. |
| `impulso_plasma` | Impulso de plasma | Propulsión | 8000 Fe · 12000 Si · 4000 He3 | 2 | 7 | motor_fusion 5, energia_fusion 3 | desde nv 1: imanes 0.04 | Motor de las naves grandes. +5 % de velocidad por nivel a las naves que lo usan. |
| `energia_fusion` | Energía de fusión | Química y energía | 4000 Fe · 8000 Si · 4000 He3 | 2 | 6 | ingenieria_energetica 6, quimica 4 | desde nv 3: imanes 0.03 | Energía para armas pesadas y el impulso de plasma. La central de fusión llega en la fase 5. |
| `logistica_flota` | Logística de flota | Doctrina y mando | 2000 Fe · 2000 Si · 1000 He3 | 2 | 3 | ingenieria_estructural 2 |  | Flotas más grandes. Sin el nivel que pide cada astillero (pequeño 5: 1, mediano: 2, orbital: 3), la flota tiene 2 puestos militares menos por nivel que falte. Abre Mando de escuadras, Intendencia y Estado mayor. |
| `bombardeo_orbital` | Bombardeo orbital | Doctrina y mando | 6000 Fe · 4000 Si · 2000 He3 | 2 | 6 | coheteria 5, logistica_flota 3 | desde nv 1: placas_titanio 0.03 | Bombarderos de línea: bombas orbitales contra defensas. +5 % de daño contra defensas por nivel. |
| `escudos_reactivos` | Escudos reactivos | Escudos | 1000 Fe · 2000 Si · 500 He3 | 2 | 4 | escudos 3, materiales_compuestos 1 | desde nv 1: componentes 0.04 | Escudos que se endurecen con el impacto. +5 % de escudo por nivel a las naves y defensas con escudo reactivo (fuertes contra cañones y misiles). |
| `escudos_disipadores` | Escudos disipadores | Escudos | 1000 Fe · 2500 Si · 800 He3 | 2 | 5 | escudos 4, laseres 2 | desde nv 1: componentes 0.04 | Reparten el calor por todo el casco. +5 % de escudo por nivel a las unidades con escudo disipador (fuertes contra láser y plasma). |
| `escudos_ionicos` | Escudos iónicos | Escudos | 2000 Fe · 4000 Si · 1500 He3 | 2 | 6 | escudos 5, ionica 2 | desde nv 1: componentes 0.03, imanes 0.02 | Campo cargado que desvía las armas EM. +5 % de escudo por nivel a las unidades con escudo iónico, y +1 % al resto. |
| `escudos_planetarios` | Escudos planetarios | Escudos | 2000 Fe · 3000 Si · 1000 He3 | 2 | 4 | escudos 3, ingenieria_energetica 4 | desde nv 1: imanes 0.04 | Generadores en superficie para tus defensas. +5 % de escudo por nivel a todas las defensas de planetas y lunas. |
| `navegacion_warp` | Navegación warp | Propulsión | 3000 Fe · 6000 Si · 3000 He3 | 2 | 5 | motor_fusion 2, sensores 3 | desde nv 1: componentes 0.03, imanes 0.02 | Burbuja warp para viajar entre sistemas. +8 % de velocidad por nivel en los viajes fuera del sistema (todas las naves). |
| `salto_hiperespacial` | Salto hiperespacial | Propulsión | 10000 Fe · 20000 Si · 10000 He3 | 2 | 7 | navegacion_warp 3, energia_fusion 4 | desde nv 1: componentes 0.03, imanes 0.03 | Saltos entre galaxias: la distancia entre galaxias cuenta un 10 % menos por nivel (hasta −60 %). |
| `eficiencia_combustible` | Eficiencia de combustible | Propulsión | 800 Fe · 1200 Si · 1200 He3 | 2 | 3 | propulsion_combustion 3, quimica 2 |  | Motores que queman mejor el helio-3. −4 % de combustible por nivel en todos los viajes (hasta −40 %). |
| `mineria_espacial` | Minería espacial | Industria | 1000 Fe · 800 Si · 300 He3 | 2 | 2 | mineria_profunda 2, propulsion_combustion 2 |  | Nave minera (nivel 1) y barcaza minera (nivel 4): extraen mena de asteroides, lunas y planetas sin colonizarlos. |
| `laseres_extraccion` | Láseres de extracción | Industria | 1200 Fe · 1600 Si · 400 He3 | 2 | 3 | mineria_espacial 1, laseres 1 |  | Las naves mineras extraen un 10 % más rápido por nivel: llenan antes la bodega y pasan menos tiempo expuestas. |
| `bodegas_mineras` | Bodegas de mena | Industria | 1500 Fe · 1000 Si · 300 He3 | 2 | 3 | mineria_espacial 2, ingenieria_estructural 3 |  | +10 % de bodega de mena por nivel en las naves mineras: traen más en cada viaje. |
| `comercio` | Comercio interestelar | Comercio y logística | 1000 Fe · 2000 Si · 500 He3 | 2 | 2 | propulsion_combustion 2 |  | Nivel 1: Puerto comercial, convoyes de comercio y contratos. Nivel 3: rutas automáticas de cargueros. −0,5 % de impuesto en los mercados por nivel. |
| `refinado` | Refinado eficiente | Comercio y logística | 2000 Fe · 2000 Si · 1000 He3 | 2 | 3 | quimica 2 |  | Nivel 1: Refinería (aleaciones y hélix del tanque). Nivel 2: componentes electrónicos. +10 % de producción de la refinería por nivel. |
| `reprocesado` | Reprocesado | Comercio y logística | 1500 Fe · 1500 Si · 500 He3 | 2 | 2 | refinado 1 |  | Reprocesar naves y defensas en la refinería devuelve el 50 % de su coste, +5 % por nivel (como mucho, el 80 %). |
| `catalisis_helix` | Catálisis de hélix | Química y energía | 800 Fe · 1600 Si · 1200 He3 | 1.8 | 2 | quimica 3 |  | Cada nivel: la Planta de hélix gasta 0,05 menos de helio-3 por unidad (de 1,25 hasta 1) y refina un 10 % más deprisa. |
| `estado_mayor` | Estado mayor | Doctrina y mando | 3000 Fe · 4000 Si · 1500 He3 | 2 | 4 | logistica_flota 2, electronica 3 |  | +1 flota de combate (ataque o escolta) fuera a la vez por nivel, desde cada asentamiento. Varias flotas pueden atacar juntas el mismo nido. |
| `mando_escuadras` | Mando de escuadras | Doctrina y mando | 2500 Fe · 2000 Si · 800 He3 | 2 | 3 | logistica_flota 1 |  | +2 puestos militares por flota y nivel. |
| `intendencia` | Intendencia | Doctrina y mando | 1500 Fe · 2000 Si · 1000 He3 | 2 | 3 | logistica_flota 1, propulsion_combustion 2 |  | +1 puesto logístico y +1 de transporte por flota de combate y nivel. |
| `coordinacion_minera` | Coordinación minera | Industria | 1500 Fe · 1500 Si · 800 He3 | 2 | 3 | mineria_espacial 2 |  | +5 % de extracción de las flotas de minería por nivel, coordinando los turnos de las naves mineras. |

### A3. Naves (`data/ships.ts` + `data/production.ts`)
Clase S/M/L/XL según `hullClassOf`. Blindaje según `armorOf`. Materiales según `unitGoodsCost` (`data/materials.ts`). Velocidad base sin tecnologías.

| id | Nombre | Instalación nv | Tecnologías | Clase | Etiquetas | Coste | Materiales | Casco | Escudo | Blindaje | Vel. | Puntos | Armas | Otros |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `caza_ligero` | Caza ligero | hangar 1 | ingenieria_estructural 1, balistica 1, propulsion_combustion 1 | S | caza,ligera | 3000 Fe · 1000 Si |  | 40 | 8 deflector | 2 | 12500 | 0.1 | 4× Cañón 20 mm (S, 6 cinetico) | bodega 100; consumo 8/1000 |
| `interceptor` | Interceptor | hangar 3 | ingenieria_estructural 2, balistica 2, propulsion_combustion 4, electronica 2 | S | caza,ligera | 4000 Fe · 1500 Si · 200 He3 |  | 45 | 10 deflector | 2 | 16000 | 0.1 | 6× Cañón 20 mm (S, 5.5 cinetico) | bodega 80; consumo 10/1000 |
| `caza_bombardero` | Caza-bombardero | hangar 5 | ingenieria_estructural 3, coheteria 3, quimica_municion 2, escudos 1, propulsion_combustion 3 | S | caza,ligera | 5000 Fe · 2500 Si · 500 He3 |  | 55 | 10 deflector | 4 | 10000 | 0.1 | 3× Cañón 20 mm (S, 5 cinetico); 3× Bombas guiadas (M, 70 explosivo, solo defensa) | bodega 120; consumo 14/1000 |
| `fragata` | Fragata | astillero_pequeno 1 | ingenieria_estructural 2, balistica 2, escudos 1, propulsion_combustion 3 | S | ligera | 12000 Fe · 5000 Si · 1000 He3 |  | 600 | 60 deflector | 10 | 10000 | 1 | 2× Cañón 120 mm (M, 55 cinetico); 6× Cañón 30 mm (S, 10 cinetico); 2× Lanzamisiles ligero (S, 25 explosivo) | bodega 1500; consumo 40/1000 |
| `fragata_escolta` | Fragata de escolta | astillero_pequeno 3 | ingenieria_estructural 3, balistica 3, escudos 2, electronica 2 | S | ligera | 13000 Fe · 6000 Si · 1000 He3 |  | 650 | 70 reactivo | 12 | 10000 | 1 | 8× Cañón rotativo 20 mm (S, 15 cinetico); 2× Cañón 76 mm (M, 20 cinetico); 2× Micromisiles (S, 10 explosivo) | bodega 1500; consumo 40/1000 |
| `satelite_solar` | Satélite solar | astillero_pequeno 1 |  | S | apoyo | 2000 Si · 500 He3 |  | 200 | 1 deflector | 7 | 0 | 0 |  | energía +30; fija |
| `sonda` | Sonda de espionaje | astillero_pequeno 1 | sensores 1 | S | apoyo | 1000 Si |  | 10 | 0 deflector | 7 | 100000 | 0 |  | bodega 5; consumo 1/1000 |
| `sonda_minera` | Sonda minera | astillero_pequeno 1 | sensores 1, mineria_espacial 1 | S | apoyo | 400 Fe · 1200 Si · 100 He3 |  | 20 | 0 deflector | 7 | 60000 | 0 |  | consumo 2/1000 |
| `carguero_ligero` | Carguero ligero | astillero_pequeno 1 | propulsion_combustion 2 | S | apoyo | 2000 Fe · 2000 Si |  | 400 | 10 deflector | 7 | 7500 | 0 |  | bodega 5000; consumo 10/1000 |
| `reciclador` | Reciclador | astillero_pequeno 4 | escudos 2 | M | apoyo | 10000 Fe · 6000 Si · 2000 He3 |  | 1600 | 10 deflector | 20 | 3000 | 0 |  | bodega 20000; consumo 120/1000 |
| `colonizadora` | Nave colonizadora | astillero_pequeno 4 | ingenieria_estructural 2, terraformacion 1 | L | apoyo | 10000 Fe · 20000 Si · 10000 He3 |  | 3000 | 100 deflector | 39 | 2500 | 0 |  | bodega 7500; consumo 120/1000 |
| `nave_minera` | Nave minera | astillero_pequeno 2 | mineria_espacial 1, propulsion_combustion 2 | S | apoyo,ligera | 6000 Fe · 3000 Si · 500 He3 |  | 900 | 40 deflector | 10 | 6000 | 0.5 | 4× Torreta 20 mm (S, 10 cinetico) | consumo 30/1000; minería 1500/h bodega 5000 |
| `barcaza_minera` | Barcaza minera | astillero_mediano 1 | mineria_espacial 4, laseres_extraccion 2, motor_fusion 2 | M | apoyo,media | 30000 Fe · 15000 Si · 4000 He3 |  | 4000 | 150 reactivo | 28 | 4000 | 1.5 | 8× Torreta 20 mm (S, 13.5 cinetico) | consumo 110/1000; minería 6000/h bodega 25000 |
| `terraformadora` | Nave terraformadora | astillero_mediano 2 | terraformacion 1, quimica 3 | L | apoyo | 20000 Fe · 30000 Si · 15000 He3 |  | 4000 | 150 deflector | 39 | 2000 | 0 |  | consumo 150/1000 |
| `carguero_pesado` | Carguero pesado | astillero_pequeno 6 | motor_fusion 1, ingenieria_estructural 3 | L | apoyo | 6000 Fe · 6000 Si |  | 1500 | 25 deflector | 39 | 7500 | 0 |  | bodega 33000; consumo 50/1000; bodegas {"municion":8000} |
| `transporte_rapido` | Transporte rápido | astillero_mediano 2 | impulso_plasma 1 | S | apoyo | 5000 Fe · 5000 Si · 1500 He3 |  | 500 | 40 deflector | 7 | 22000 | 0 |  | bodega 3000; consumo 30/1000 |
| `transporte_blindado` | Transporte blindado | astillero_mediano 3 | materiales_compuestos 3, escudos 3 | M | apoyo | 20000 Fe · 12000 Si · 3000 He3 |  | 6000 | 450 reactivo | 45 | 8000 | 0 |  | bodega 12000; consumo 80/1000 |
| `granelero` | Granelero | astillero_orbital 1 | aleaciones_avanzadas 2 | L | apoyo | 40000 Fe · 20000 Si · 5000 He3 |  | 8000 | 100 deflector | 39 | 4000 | 0 |  | bodega 100000; consumo 200/1000; bodegas {"municion":20000} |
| `dron_minero` | Dron minero | astillero_pequeno 1 | electronica 1, mineria_espacial 1 | S | apoyo | 2000 Fe · 1500 Si |  | 250 | 5 deflector | 7 | 5000 | 0 |  | consumo 8/1000; minería 500/h bodega 1500 |
| `minero_profundidad` | Minero de profundidad | astillero_mediano 4 | mineria_profunda 3, materiales_compuestos 3, mineria_espacial 2 | M | apoyo,media | 15000 Fe · 10000 Si · 3000 He3 |  | 2200 | 90 reactivo | 28 | 5000 | 1 | 4× Torreta 20 mm (S, 12 cinetico) | consumo 70/1000; minería 1200/h bodega 4000 raros 0.05 |
| `nave_suministro` | Nave de munición ligera | astillero_pequeno 4 | propulsion_combustion 4, quimica_municion 1 | S | apoyo | 8000 Fe · 6000 Si · 1000 He3 |  | 900 | 60 deflector | 7 | 9000 | 0 |  | consumo 60/1000; logística {"ammo":{"proyectil":3000,"misil":300,"celda":1200}} |
| `cisterna_ligera` | Cisterna ligera | astillero_pequeno 4 | propulsion_combustion 4, quimica 2 | S | apoyo | 6000 Fe · 4000 Si · 1000 He3 |  | 800 | 50 deflector | 7 | 9500 | 0 |  | consumo 30/1000; logística {"fuel":8000} |
| `carguero_mediano` | Carguero mediano | astillero_pequeno 3 | propulsion_combustion 4, ingenieria_estructural 2 | M | apoyo | 4000 Fe · 3500 Si |  | 900 | 20 deflector | 20 | 8000 | 0 |  | bodega 12000; consumo 25/1000 |
| `cisterna` | Cisterna mediana | astillero_mediano 1 | motor_fusion 2 | M | apoyo | 12000 Fe · 8000 Si · 2000 He3 |  | 2500 | 80 deflector | 20 | 7500 | 0 |  | consumo 40/1000; logística {"fuel":30000} |
| `draga_gas` | Draga de gas | astillero_mediano 2 | mineria_espacial 3, motor_fusion 2, quimica 3 | M | apoyo,media | 18000 Fe · 12000 Si · 2000 He3 |  | 3000 | 120 reactivo | 28 | 4500 | 1 | 6× Torreta 20 mm (S, 12 cinetico) | consumo 80/1000; minería 5000/h bodega 20000 foco helio3 |
| `nave_suministro_media` | Nave de munición mediana | astillero_mediano 2 | motor_fusion 3, quimica_municion 2 | M | apoyo | 25000 Fe · 18000 Si · 5000 He3 |  | 3500 | 200 reactivo | 20 | 7000 | 0 |  | consumo 120/1000; logística {"ammo":{"proyectil":10000,"misil":1200,"celda":4000}} |
| `mercante_armado` | Mercante armado | astillero_mediano 4 | materiales_compuestos 4, escudos 4, balistica 4, motor_fusion 3 | L | apoyo,grande | 45000 Fe · 25000 Si · 6000 He3 |  | 9000 | 500 reactivo | 40 | 6500 | 0 | 12× Cañón rotativo 20 mm (S, 10 cinetico); 2× Cañón 120 mm (M, 45 cinetico) | bodega 45000; consumo 160/1000; bodegas {"municion":10000}; civil |
| `minero_pesado` | Plataforma minera | astillero_orbital 1 | mineria_espacial 6, laseres_extraccion 4, aleaciones_avanzadas 2 | L | apoyo,grande | 90000 Fe · 50000 Si · 12000 He3 |  | 12000 | 700 reactivo | 50 | 3000 | 3 | 16× Cañón rotativo 20 mm (S, 10 cinetico); 4× Cañón 120 mm (M, 45 cinetico) | consumo 300/1000; minería 16000/h bodega 80000 |
| `nodriza_logistica` | Nodriza logística | astillero_orbital 3 | aleaciones_avanzadas 3, quimica_municion 3, motor_fusion 5 | L | apoyo | 110000 Fe · 70000 Si · 20000 He3 |  | 14000 | 900 reactivo | 39 | 5000 | 0 |  | consumo 300/1000; logística {"ammo":{"proyectil":30000,"misil":3500,"celda":10000},"fuel":60000} |
| `nave_arsenal` | Nave arsenal | astillero_orbital 2 | aleaciones_avanzadas 2, quimica_municion 3, motor_fusion 4 | L | apoyo | 80000 Fe · 50000 Si · 12000 He3 |  | 12000 | 800 reactivo | 39 | 5500 | 0 |  | consumo 240/1000; logística {"ammo":{"proyectil":45000,"misil":5500,"celda":16000}} |
| `cisterna_pesada` | Cisterna pesada | astillero_orbital 2 | aleaciones_avanzadas 2, motor_fusion 4 | L | apoyo | 55000 Fe · 35000 Si · 8000 He3 |  | 10000 | 500 deflector | 39 | 6000 | 0 |  | consumo 160/1000; logística {"fuel":130000} |
| `carguero_colosal` | Carguero colosal | astillero_orbital 5 | aleaciones_avanzadas 4, impulso_plasma 3 | XL | apoyo | 150000 Fe · 80000 Si · 20000 He3 | componentes 460, imanes 70 | 25000 | 400 deflector | 63 | 2500 | 0 |  | bodega 310000; consumo 600/1000; bodegas {"municion":60000} |
| `nodriza_minera` | Nodriza minera | astillero_orbital 6 | mineria_espacial 8, laseres_extraccion 6, bodegas_mineras 5, mineria_profunda 5, impulso_plasma 4 | XL | apoyo,capital | 300000 Fe · 180000 Si · 50000 He3 | componentes 1000, imanes 150 | 30000 | 2000 reactivo | 80 | 2000 | 6 | 40× Cañón rotativo 20 mm (S, 10 cinetico); 8× Láser medio (M, 60 termico); 6× Lanzamisiles (M, 50 explosivo) | consumo 800/1000; minería 45000/h bodega 250000 raros 0.03 |
| `nodriza_flota` | Nodriza de flota | astillero_orbital 7 | aleaciones_avanzadas 5, quimica_municion 4, impulso_plasma 5, logistica_flota 3 | XL | apoyo | 320000 Fe · 200000 Si · 60000 He3 | componentes 1115, imanes 170 | 40000 | 3000 reactivo | 80 | 3000 | 0 | 24× Cañón rotativo 20 mm (S, 9 cinetico); 12× Láser de pulso ligero (S, 14 termico) | consumo 700/1000; logística {"ammo":{"proyectil":120000,"misil":15000,"celda":45000},"fuel":220000}; hangar 10 |
| `destructor` | Destructor | astillero_pequeno 5 | ingenieria_estructural 4, materiales_compuestos 1, laseres 2, escudos 3, motor_fusion 1 | M | media | 30000 Fe · 15000 Si · 3000 He3 | placas_titanio 80 | 1400 | 140 deflector | 28 | 9000 | 2 | 4× Láser medio (M, 90 termico); 4× Lanzamisiles ligero (S, 46 explosivo); 12× Cañón rotativo 20 mm (S, 8 cinetico) | bodega 2500; consumo 90/1000 |
| `crucero` | Crucero | astillero_mediano 1 | ingenieria_estructural 5, materiales_compuestos 3, laseres 4, escudos 4, motor_fusion 3 | M | media | 60000 Fe · 30000 Si · 8000 He3 | placas_titanio 165 | 2600 | 260 disipador | 42 | 8000 | 3 | 4× Láser pesado (L, 160 termico); 8× Cañón 120 mm (M, 50 cinetico); 4× Lanzamisiles (M, 52 explosivo); 20× Cañón rotativo 20 mm (S, 10 cinetico) | bodega 5000; consumo 180/1000; hangar 2 |
| `crucero_pesado` | Crucero pesado | astillero_mediano 4 | materiales_compuestos 5, canones_riel 3, escudos 5, motor_fusion 4 | M | media | 80000 Fe · 40000 Si · 12000 He3 | placas_titanio 220 | 3200 | 300 reactivo | 60 | 7500 | 3 | 4× Cañón de riel (L, 200 cinetico); 8× Cañón de riel medio (M, 50 cinetico); 20× Cañón 30 mm (S, 10 cinetico) | bodega 4000; consumo 220/1000; hangar 4 |
| `crucero_batalla` | Crucero de batalla | astillero_orbital 1 | aleaciones_avanzadas 3, materiales_compuestos 6, canones_riel 5, escudos 7, impulso_plasma 2 | L | grande | 100000 Fe · 50000 Si · 15000 He3 | placas_titanio 275, componentes 310 | 3600 | 400 reactivo | 70 | 8500 | 4 | 6× Cañón de riel pesado (L, 230 cinetico); 10× Cañón 120 mm (M, 45 cinetico); 24× Cañón rotativo 20 mm (S, 11 cinetico) | bodega 8000; consumo 300/1000; hangar 6 |
| `bombardero_linea` | Bombardero de línea | astillero_orbital 2 | bombardeo_orbital 3, aleaciones_avanzadas 2, escudos 6 | L | grande | 140000 Fe · 80000 Si · 30000 He3 | placas_titanio 440, componentes 490 | 5500 | 500 deflector | 75 | 5500 | 6 | 24× Bombas orbitales (M, 200 explosivo, solo defensa); 16× Cañón rotativo 20 mm (S, 8 cinetico); 6× Láser de pulso ligero (S, 14 termico) | bodega 10000; consumo 450/1000; hangar 4 |
| `acorazado` | Acorazado | astillero_orbital 4 | aleaciones_avanzadas 5, materiales_compuestos 8, plasma 4, coheteria 6, escudos 8, impulso_plasma 4, energia_fusion 6 | L | grande | 180000 Fe · 90000 Si · 30000 He3 | placas_titanio 510, componentes 565 | 6500 | 650 deflector | 90 | 6500 | 6 | 8× Cañón de plasma pesado (L, 280 termico); 12× Láser medio (M, 60 termico); 40× Cañón rotativo 20 mm (S, 8 cinetico); 4× Lanzamisiles (M, 50 explosivo) | bodega 12000; consumo 500/1000; hangar 8 |
| `dreadnought` | Dreadnought | astillero_orbital 6 | aleaciones_avanzadas 6, materiales_compuestos 9, canones_riel 7, torpedos 4, escudos 9, impulso_plasma 5 | XL | capital | 420000 Fe · 210000 Si · 70000 He3 | placas_titanio 1185, componentes 1575, imanes 395 | 22000 | 2200 deflector | 130 | 4500 | 12 | 17× Cañón de riel pesado (L, 260 cinetico); 6× Lanzatorpedos pesado (L, 350 explosivo); 20× Cañón 120 mm (M, 45 cinetico); 60× Cañón rotativo 20 mm (S, 9 cinetico) | bodega 20000; consumo 900/1000; hangar 12 |
| `portanaves` | Portanaves | astillero_orbital 7 | aleaciones_avanzadas 5, electronica 6, coheteria 6, escudos 8, impulso_plasma 5 | XL | capital | 350000 Fe · 220000 Si · 60000 He3 | placas_titanio 1075, componentes 1435, imanes 360 | 16000 | 1600 deflector | 100 | 5000 | 10 | 96× Ala de drones de combate (S, 12 cinetico); 8× Ala de bombarderos (M, 90 explosivo); 40× Cañón rotativo 20 mm (S, 9 cinetico) | bodega 15000; consumo 800/1000; hangar 60 |
| `titan` | Titán | astillero_orbital 10 | aleaciones_avanzadas 8, materiales_compuestos 10, plasma 8, energia_fusion 9, escudos 10, impulso_plasma 7 | XL | capital | 1200000 Fe · 700000 Si · 250000 He3 | placas_titanio 3750, componentes 5000, imanes 1250 | 45000 | 5000 deflector | 160 | 3000 | 20 | 6× Lanza de plasma (L, 1000 termico); 16× Cañón de plasma pesado (L, 300 termico); 24× Láser medio (M, 60 termico); 80× Cañón rotativo 20 mm (S, 9 cinetico) | bodega 40000; consumo 1600/1000; hangar 30 |
| `fragata_lince` (var. de fragata) | Fragata Lince | astillero_pequeno 1 | ingenieria_estructural 2, balistica 3, escudos 1, propulsion_combustion 3 | S | ligera | 13200 Fe · 5500 Si · 1100 He3 |  | 540 | 54 deflector | 9 | 10000 | 1 | 3× Cañón 120 mm (M, 55 cinetico); 3× Lanzamisiles ligero (S, 25 explosivo); 4× Cañón 30 mm (S, 10 cinetico) | bodega 1500; consumo 40/1000 |
| `fragata_muralla` (var. de fragata) | Fragata Muralla | astillero_pequeno 1 | ingenieria_estructural 3, balistica 2, escudos 1, propulsion_combustion 3 | S | ligera | 13200 Fe · 5500 Si · 1100 He3 |  | 750 | 60 deflector | 11 | 9000 | 1 | 2× Cañón 120 mm (M, 48 cinetico); 5× Cañón 30 mm (S, 10 cinetico) | bodega 1500; consumo 40/1000 |
| `fragata_zorro` (var. de fragata) | Fragata Zorro | astillero_pequeno 1 | ingenieria_estructural 2, balistica 2, escudos 1, propulsion_combustion 3, sensores 1 | S | ligera | 13200 Fe · 5500 Si · 1100 He3 |  | 600 | 60 deflector | 10 | 12000 | 1 | 2× Cañón 76 mm (M, 32 cinetico); 4× Cañón 30 mm (S, 10 cinetico); 1× Lanzamisiles ligero (S, 25 explosivo) | bodega 1500; consumo 40/1000 |
| `destructor_lebrel` (var. de destructor) | Destructor Lebrel | astillero_pequeno 5 | ingenieria_estructural 4, materiales_compuestos 1, laseres 3, escudos 3, motor_fusion 1 | M | media | 33000 Fe · 16500 Si · 3300 He3 | placas_titanio 85 | 1400 | 140 deflector | 28 | 9000 | 2 | 2× Láser medio (M, 90 termico); 8× Láser de pulso ligero (S, 30 termico); 20× Cañón rotativo 20 mm (S, 9 cinetico); 6× Micromisiles (S, 12 explosivo) | bodega 2500; consumo 90/1000 |
| `destructor_daga` (var. de destructor) | Destructor Daga | astillero_pequeno 5 | ingenieria_estructural 4, materiales_compuestos 1, laseres 3, escudos 3, motor_fusion 1 | M | media | 33000 Fe · 16500 Si · 3300 He3 | placas_titanio 85 | 1400 | 140 deflector | 28 | 9000 | 2 | 2× Láser medio (M, 90 termico); 4× Lanzatorpedos (M, 260 explosivo); 6× Cañón rotativo 20 mm (S, 9 cinetico) | bodega 2500; consumo 90/1000 |
| `destructor_broquel` (var. de destructor) | Destructor Broquel | astillero_pequeno 5 | ingenieria_estructural 4, materiales_compuestos 1, laseres 2, escudos 4, motor_fusion 1 | M | media | 33000 Fe · 16500 Si · 3300 He3 | placas_titanio 85 | 1540 | 182 deflector | 29 | 9000 | 2 | 3× Láser medio (M, 80 termico); 16× Cañón rotativo 20 mm (S, 9 cinetico); 6× Láser de pulso ligero (S, 24 termico) | bodega 2500; consumo 90/1000 |
| `crucero_vigia` (var. de crucero) | Crucero Vigía | astillero_mediano 1 | ingenieria_estructural 5, materiales_compuestos 3, laseres 4, escudos 4, motor_fusion 3, electronica 1 | M | media | 66000 Fe · 33000 Si · 8800 He3 | placas_titanio 180 | 2340 | 260 disipador | 40 | 8000 | 3 | 6× Láser pesado (L, 160 termico); 6× Cañón 120 mm (M, 50 cinetico); 4× Lanzamisiles (M, 52 explosivo); 12× Cañón rotativo 20 mm (S, 10 cinetico) | bodega 5000; consumo 180/1000; hangar 2 |
| `crucero_paladin` (var. de crucero) | Crucero Paladín | astillero_mediano 1 | ingenieria_estructural 5, materiales_compuestos 4, laseres 4, escudos 4, motor_fusion 3 | M | media | 66000 Fe · 33000 Si · 8800 He3 | placas_titanio 180 | 3250 | 260 disipador | 47 | 6800 | 3 | 3× Láser pesado (L, 160 termico); 8× Cañón 120 mm (M, 50 cinetico); 24× Cañón rotativo 20 mm (S, 10 cinetico) | bodega 5000; consumo 180/1000; hangar 2 |
| `crucero_pesado_pretor` (var. de crucero_pesado) | Crucero pesado Pretor | astillero_mediano 4 | materiales_compuestos 5, canones_riel 4, escudos 5, motor_fusion 4 | M | media | 88000 Fe · 44000 Si · 13200 He3 | placas_titanio 245 | 3200 | 270 reactivo | 60 | 7500 | 3 | 6× Cañón de riel (L, 210 cinetico); 6× Cañón de riel medio (M, 50 cinetico); 12× Cañón 30 mm (S, 10 cinetico) | bodega 4000; consumo 220/1000; hangar 4 |
| `crucero_pesado_templario` (var. de crucero_pesado) | Crucero pesado Templario | astillero_mediano 4 | materiales_compuestos 6, canones_riel 3, escudos 5, motor_fusion 4 | M | media | 88000 Fe · 44000 Si · 13200 He3 | placas_titanio 245 | 4160 | 330 reactivo | 68 | 7500 | 3 | 3× Cañón de riel (L, 200 cinetico); 8× Cañón de riel medio (M, 50 cinetico); 24× Cañón rotativo 20 mm (S, 10 cinetico) | bodega 4000; consumo 220/1000; hangar 4 |
| `crucero_pesado_hostigador` (var. de crucero_pesado) | Crucero pesado Hostigador | astillero_mediano 4 | materiales_compuestos 5, canones_riel 3, escudos 5, motor_fusion 4, coheteria 1 | M | media | 88000 Fe · 44000 Si · 13200 He3 | placas_titanio 245 | 2720 | 300 reactivo | 55 | 7500 | 3 | 4× Lanzamisiles pesado (L, 260 explosivo); 8× Lanzamisiles (M, 60 explosivo); 20× Cañón 30 mm (S, 10 cinetico) | bodega 4000; consumo 220/1000; hangar 4 |
| `crucero_batalla_corsario` (var. de crucero_batalla) | Crucero de batalla Corsario | astillero_orbital 1 | aleaciones_avanzadas 3, materiales_compuestos 6, canones_riel 6, escudos 7, impulso_plasma 2 | L | grande | 110000 Fe · 55000 Si · 16500 He3 | placas_titanio 305, componentes 340 | 2880 | 400 reactivo | 63 | 9775 | 4 | 7× Cañón de riel pesado (L, 240 cinetico); 14× Cañón 120 mm (M, 45 cinetico); 16× Cañón rotativo 20 mm (S, 11 cinetico) | bodega 8000; consumo 300/1000; hangar 6 |
| `crucero_batalla_vendaval` (var. de crucero_batalla) | Crucero de batalla Vendaval | astillero_orbital 1 | aleaciones_avanzadas 3, materiales_compuestos 6, canones_riel 5, escudos 7, impulso_plasma 2, coheteria 1 | L | grande | 110000 Fe · 55000 Si · 16500 He3 | placas_titanio 305, componentes 340 | 3600 | 340 reactivo | 70 | 8500 | 4 | 4× Cañón de riel pesado (L, 230 cinetico); 12× Lanzamisiles (M, 55 explosivo); 24× Cañón rotativo 20 mm (S, 11 cinetico) | bodega 8000; consumo 300/1000; hangar 6 |
| `acorazado_ciudadela` (var. de acorazado) | Acorazado Ciudadela | astillero_orbital 4 | aleaciones_avanzadas 6, materiales_compuestos 8, plasma 4, coheteria 6, escudos 8, impulso_plasma 4, energia_fusion 6 | L | grande | 198000 Fe · 99000 Si · 33000 He3 | placas_titanio 560, componentes 620 | 8775 | 878 deflector | 105 | 5850 | 6 | 6× Cañón de plasma pesado (L, 280 termico); 10× Láser medio (M, 60 termico); 50× Cañón rotativo 20 mm (S, 8 cinetico); 10× Láser de pulso ligero (S, 14 termico) | bodega 12000; consumo 500/1000; hangar 8 |
| `acorazado_atronador` (var. de acorazado) | Acorazado Atronador | astillero_orbital 4 | aleaciones_avanzadas 5, materiales_compuestos 8, plasma 5, coheteria 6, escudos 8, impulso_plasma 4, energia_fusion 6 | L | grande | 198000 Fe · 99000 Si · 33000 He3 | placas_titanio 560, componentes 620 | 5525 | 650 deflector | 83 | 6500 | 6 | 11× Cañón de plasma pesado (L, 280 termico); 14× Láser medio (M, 60 termico); 24× Cañón rotativo 20 mm (S, 8 cinetico); 4× Lanzamisiles (M, 50 explosivo) | bodega 12000; consumo 500/1000; hangar 8 |
| `acorazado_heraldo` (var. de acorazado) | Acorazado Heraldo | astillero_orbital 4 | aleaciones_avanzadas 5, materiales_compuestos 8, plasma 5, coheteria 6, escudos 8, impulso_plasma 4, energia_fusion 6 | L | grande | 198000 Fe · 99000 Si · 33000 He3 | placas_titanio 560, componentes 620 | 6500 | 650 deflector | 90 | 6500 | 6 | 8× Cañón de plasma pesado (L, 280 termico); 4× Cañón de riel pesado (L, 240 cinetico); 8× Láser medio (M, 60 termico); 28× Cañón rotativo 20 mm (S, 8 cinetico) | bodega 12000; consumo 500/1000; hangar 8 |
| `bombardero_linea_ariete` (var. de bombardero_linea) | Bombardero de línea Ariete | astillero_orbital 2 | bombardeo_orbital 4, aleaciones_avanzadas 2, escudos 6 | L | grande | 154000 Fe · 88000 Si · 33000 He3 | placas_titanio 485, componentes 535 | 4675 | 500 deflector | 69 | 5500 | 6 | 30× Bombas orbitales (M, 210 explosivo, solo defensa); 10× Cañón rotativo 20 mm (S, 8 cinetico) | bodega 10000; consumo 450/1000; hangar 4 |
| `bombardero_linea_yunque` (var. de bombardero_linea) | Bombardero de línea Yunque | astillero_orbital 2 | bombardeo_orbital 3, aleaciones_avanzadas 3, escudos 6 | L | grande | 154000 Fe · 88000 Si · 33000 He3 | placas_titanio 485, componentes 535 | 7425 | 550 deflector | 87 | 4675 | 6 | 20× Bombas orbitales (M, 190 explosivo, solo defensa); 14× Cañón rotativo 20 mm (S, 8 cinetico) | bodega 10000; consumo 450/1000; hangar 4 |
| `bombardero_linea_guardian` (var. de bombardero_linea) | Bombardero de línea Guardián | astillero_orbital 2 | bombardeo_orbital 3, aleaciones_avanzadas 2, escudos 6, balistica 1 | L | grande | 154000 Fe · 88000 Si · 33000 He3 | placas_titanio 485, componentes 535 | 5500 | 500 deflector | 75 | 5500 | 6 | 18× Bombas orbitales (M, 200 explosivo, solo defensa); 24× Cañón rotativo 20 mm (S, 8 cinetico); 10× Láser de pulso ligero (S, 14 termico) | bodega 10000; consumo 450/1000; hangar 4 |
| `bombardero_linea_saeta` (var. de bombardero_linea) | Bombardero de línea Saeta | astillero_orbital 2 | bombardeo_orbital 3, aleaciones_avanzadas 2, escudos 6, impulso_plasma 1 | L | grande | 154000 Fe · 88000 Si · 33000 He3 | placas_titanio 485, componentes 535 | 4950 | 500 deflector | 71 | 7150 | 6 | 18× Bombas orbitales (M, 195 explosivo, solo defensa); 12× Cañón rotativo 20 mm (S, 8 cinetico) | bodega 10000; consumo 450/1000; hangar 4 |
| `nave_taller` | Nave taller (reparación de casco) | astillero_pequeno 6 | ingenieria_estructural 4, electronica 3, materiales_compuestos 1 | M | apoyo | 14000 Fe · 9000 Si · 2000 He3 |  | 2400 | 200 deflector | 20 | 8000 | 0 | 2× Torreta 20 mm (S, 6 cinetico) | bodega 2000; consumo 50/1000; reparación {"hull":450} |
| `proyector_escudos` | Proyector de escudos | astillero_mediano 2 | escudos 4, electronica 4 | M | apoyo | 10000 Fe · 14000 Si · 3000 He3 |  | 1800 | 600 disipador | 20 | 8500 | 0 |  | bodega 500; consumo 55/1000; reparación {"shield":900} |
| `nodriza_reparacion` | Nodriza de reparación | astillero_mediano 6 | escudos 6, materiales_compuestos 4, logistica_flota 2 | L | apoyo,grande | 50000 Fe · 40000 Si · 10000 He3 |  | 9000 | 1200 reactivo | 50 | 6000 | 0 | 4× Cañón rotativo 20 mm (S, 18 cinetico) | bodega 6000; consumo 120/1000; reparación {"hull":1800,"shield":1800} |

### A4. Defensas (`centro_defensa`)

| id | Nombre | Centro nv | Tecnologías | Coste | Casco | Escudo | Blindaje | Armas | Otros |
|---|---|---|---|---|---|---|---|---|---|
| `centinela` | Centinela (cañón 40 mm) | 1 | balistica 1 | 2000 Fe | 260 | 25 deflector | 10 | 2× Cañón 40 mm (S, 35 cinetico) | consume 1; sección planetaria; fija |
| `enjambre` | Enjambre (cañones rotativos) | 2 | balistica 3 | 1500 Fe · 500 Si | 220 | 30 reactivo | 8 | 5× Cañón rotativo 20 mm (S, 18 cinetico) | consume 1; sección planetaria; fija |
| `avispa` | Avispa (lanzamisiles) | 3 | coheteria 2 | 3000 Fe · 1000 Si | 300 | 40 deflector | 10 | 2× Misiles ligeros (S, 120 explosivo) | consume 2; sección planetaria; fija |
| `bastion` | Bastión (cañón 120 mm) | 4 | balistica 4 | 6000 Fe · 2000 Si | 1000 | 100 deflector | 35 | 2× Cañón 120 mm (M, 160 cinetico) | consume 2; sección planetaria; fija |
| `abrojo` | Abrojo (minas de contacto) | 4 | coheteria 3 | 1000 Fe · 500 Si | 150 | 0 deflector | 4 | 1× Mina (S, 300 explosivo, ronda 1) | sección espacial; fija |
| `egida` | Égida (escudo planetario) | 4 | escudos 3 | 10000 Fe · 10000 Si | 2000 | 2500 deflector | 60 |  | consume 8; máx 1/planeta; sección orbital; fija |
| `lanza` | Lanza (láser de pulso) | 3 | laseres 2 | 2500 Fe · 1500 Si | 500 | 50 disipador | 10 | 2× Láser de pulso ligero (S, 70 termico) | consume 3; sección planetaria; fija |
| `granizo` | Granizo (salvas de misiles) | 5 | coheteria 4, electronica 3 | 3000 Fe · 2500 Si · 500 He3 | 700 | 60 deflector | 10 | 6× Micromisiles (S, 40 explosivo) | consume 2; sección planetaria; fija |
| `aurora` | Aurora (láser de pulso) | 6 | laseres 5 | 6000 Fe · 6000 Si · 1000 He3 | 1500 | 200 disipador | 30 | 8× Láser de pulso (M, 60 termico) | consume 5; sección planetaria; fija |
| `halcon` | Halcón (misiles medios) | 7 | coheteria 5 | 9000 Fe · 5000 Si · 1000 He3 | 1750 | 180 deflector | 35 | 2× Misiles medios (M, 400 explosivo) | consume 4; sección planetaria; fija |
| `tormenta_acero` | Tormenta de Acero (rotativos pesados) | 8 | balistica 6, electronica 4 | 12000 Fe · 6000 Si · 1000 He3 | 2200 | 250 reactivo | 35 | 16× Cañón rotativo 40 mm (M, 30 cinetico) | consume 4; sección planetaria; fija |
| `ballesta` | Ballesta (riel) | 8 | canones_riel 3 | 15000 Fe · 8000 Si · 2000 He3 | 2900 | 300 reactivo | 45 | 2× Cañón de riel (M, 500 cinetico) | consume 6; sección orbital; fija |
| `relampago` | Relámpago (iónico) | 8 | ionica 3 | 6000 Fe · 8000 Si · 2000 He3 | 1750 | 400 ionico | 35 | 2× Cañón iónico (M, 220 em) | consume 8; sección planetaria; fija |
| `martillo` | Martillo (cañón 400 mm) | 9 | balistica 7, materiales_compuestos 4 | 25000 Fe · 12000 Si · 2000 He3 | 4600 | 450 deflector | 70 | 2× Cañón 400 mm (L, 650 cinetico) | consume 5; sección planetaria; fija |
| `alabarda` | Alabarda (láser pesado) | 10 | laseres 8, energia_fusion 4 | 20000 Fe · 20000 Si · 4000 He3 | 5000 | 600 disipador | 65 | 2× Láser pesado (L, 700 termico) | consume 10; sección planetaria; fija |
| `condor` | Cóndor (misiles pesados) | 11 | coheteria 8, quimica_municion 5 | 30000 Fe · 15000 Si · 5000 He3 | 5600 | 600 deflector | 70 | 2× Misiles pesados (L, 1500 explosivo) | consume 7; sección orbital; fija |
| `tridente` | Tridente (riel pesado) | 13 | canones_riel 7 | 45000 Fe · 25000 Si · 6000 He3 | 8700 | 900 reactivo | 85 | 2× Cañón de riel pesado (L, 1600 cinetico) | consume 12; sección orbital; fija |
| `fragua` | Fragua (plasma) | 13 | plasma 3 | 40000 Fe · 40000 Si · 15000 He3 | 10000 | 1000 disipador | 85 | 1× Cañón de plasma (L, 2800 termico) | consume 15; sección planetaria; fija |
| `baluarte` | Baluarte (gran escudo planetario) | 13 | escudos 8 | 50000 Fe · 50000 Si | 10000 | 12000 deflector | 100 |  | consume 20; máx 1/planeta; sección orbital; fija |
| `leviatan` | Leviatán (torpedos) | 14 | torpedos 5 | 50000 Fe · 30000 Si · 10000 He3 | 10000 | 1000 deflector | 90 | 1× Torpedo pesado (L, 4500 explosivo) | consume 9; sección orbital; fija |
| `tempestad` | Tempestad (iónico pesado) | 14 | ionica 6 | 25000 Fe · 30000 Si · 8000 He3 | 6900 | 1200 ionico | 75 | 2× Cañón iónico pesado (L, 900 em) | consume 15; sección orbital; fija |
| `volcan` | Volcán (plasma pesado) | 17 | plasma 6 | 80000 Fe · 80000 Si · 30000 He3 | 20000 | 2000 disipador | 110 | 1× Plasma pesado (L, 6000 termico) | consume 25; sección planetaria; fija |
| `kraken` | Kraken (torpedos capitales) | 19 | torpedos 8 | 120000 Fe · 80000 Si · 30000 He3 | 25000 | 2500 deflector | 130 | 1× Torpedo capital (L, 14000 explosivo) | consume 18; sección orbital; fija |
| `supernova` | Supernova (plasma capital) | 21 | plasma 10, energia_fusion 10 | 300000 Fe · 300000 Si · 120000 He3 | 75000 | 8000 disipador | 150 | 2× Plasma capital (L, 20000 termico) | consume 60; máx 1/planeta; sección planetaria; fija |

Clases de nave que existen en `SHIP_CLASSES` pero no se fabrican (solo NPC/piratas o restos):
(ninguna)

### A5. Munición especial (lotes de 50 cargas, `data/ammo.ts` + `data/damage.ts`)

| Tipo | Lote | Fábrica nv | Tecnologías | Coste del lote | Materiales | Daño | Penetr. | Puntería | armorPen | Otros | Familias |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Perforante (`perforante`) | `lote_perforante` | 1 | balistica 2 | 1500 Fe · 500 Si | placas_titanio 3 | 1.05 | 0.4 | 0 | 1.6 |  | proyectil, rotativo, riel |
| Fragmentación (`fragmentacion`) | `lote_fragmentacion` | 2 | quimica_municion 1 | 1250 Fe · 750 Si |  | 0.8 | 0 | 0.1 | 0.6 |  | proyectil, rotativo, riel |
| Alta velocidad (`alta_velocidad`) | `lote_alta_velocidad` | 3 | balistica 3, propulsion_combustion 3 | 1500 Fe · 1000 Si · 250 He3 | placas_titanio 2 | 0.85 | 0.15 | 0.05 | 1.25 |  | proyectil, rotativo, riel |
| Expansiva (`expansiva`) | `lote_expansiva` | 4 | balistica 4, quimica 3 | 2250 Fe · 750 Si |  | 1 | 0 | 0 | 0.7 | vsCasco 1.35 | proyectil, rotativo, riel |
| Guiada (`guiada`) | `lote_guiada` | 5 | sensores 4, electronica 3 | 1500 Fe · 2000 Si · 500 He3 | componentes 4 | 1 | 0 | 0.15 | 1 |  | proyectil, rotativo, riel |
| Explosiva (`explosiva`) | `lote_explosiva` | 6 | quimica_municion 3 | 2000 Fe · 1000 Si · 1000 He3 |  | 1.25 | 0.1 | -0.05 | 0.9 | →explosivo | proyectil, rotativo, riel |
| Proyectil de tungsteno (`tungsteno`) | `lote_tungsteno` | 3 | canones_riel 1 | 2500 Fe · 750 Si | placas_titanio 3, imanes 1 | 1.1 | 0.3 | 0 | 1.5 |  | riel |
| Núcleo de Iridio (`nucleo_iridio`) | `lote_nucleo_iridio` | 7 | canones_riel 4, aleaciones_avanzadas 3 | 4500 Fe · 2000 Si · 500 He3 | placas_titanio 5, imanes 2 | 1.6 | 0.5 | 0 | 1.8 |  | riel |
| Célula infrarroja (`infrarrojo`) | `lote_infrarrojo` | 2 | laseres 1 | 500 Fe · 1500 Si · 250 He3 |  | 0.9 | 0 | 0.12 | 0.9 |  | laser |
| Célula multiespectral (`multiespectral`) | `lote_multiespectral` | 3 | laseres 2 | 500 Fe · 2000 Si · 500 He3 | componentes 2 | 1.1 | 0 | 0 | 1 | vsEscudo 1.2 | laser |
| Célula gamma (`gamma`) | `lote_gamma` | 5 | laseres 4 | 750 Fe · 2500 Si · 1000 He3 | componentes 3 | 1.05 | 0.35 | -0.05 | 1.5 |  | laser |
| Plasma estabilizado (`plasma_estabilizado`) | `lote_plasma_estabilizado` | 4 | plasma 1 | 750 Fe · 1500 Si · 1500 He3 | imanes 2 | 0.95 | 0 | 0.1 | 1 |  | plasma |
| Plasma sobrecargado (`plasma_sobrecargado`) | `lote_plasma_sobrecargado` | 5 | plasma 3 | 1000 Fe · 2000 Si · 2500 He3 | imanes 3 | 1.3 | 0.1 | -0.08 | 1.2 |  | plasma |
| Célula iónica saturada (`ion_saturado`) | `lote_ion_saturado` | 4 | ionica 2 | 500 Fe · 2250 Si · 750 He3 | componentes 2, imanes 1 | 1.1 | 0 | 0 | 1 | vsEscudo 1.25 | ionico |
| Misil de enjambre (`misil_enjambre`) | `lote_misil_enjambre` | 2 | coheteria 2 | 1250 Fe · 1250 Si · 500 He3 |  | 0.8 | 0 | 0.15 | 0.8 |  | misil |
| Cabeza perforante (`misil_perforante`) | `lote_misil_perforante` | 3 | coheteria 3 | 1750 Fe · 1000 Si · 500 He3 | placas_titanio 2 | 1.05 | 0.35 | 0 | 1.6 |  | misil |
| Cabeza termobárica (`termobarico`) | `lote_termobarico` | 5 | coheteria 4, quimica_municion 3 | 2000 Fe · 1250 Si · 1250 He3 | componentes 2 | 1.3 | 0 | -0.05 | 0.8 | vsCasco 1.15 | misil, bomba |
| Torpedo guiado (`torpedo_guiado`) | `lote_torpedo_guiado` | 4 | torpedos 2, sensores 3 | 2000 Fe · 2000 Si · 1000 He3 | componentes 5 | 1 | 0 | 0.18 | 1 |  | torpedo |
| Torpedo de fusión (`torpedo_fusion`) | `lote_torpedo_fusion` | 6 | torpedos 4, energia_fusion 2 | 3000 Fe · 2000 Si · 3000 He3 | imanes 4, placas_titanio 3 | 1.4 | 0.2 | -0.05 | 1.3 |  | torpedo |

### A6. Bienes, precios de referencia, volúmenes y recetas (`data/goods.ts`)

| Bien | Nombre | Precio ref. (créditos) | Volumen | Bodega |
|---|---|---|---|---|
| `ferrita` | Ferrita | 1 | 1 | general |
| `silicio` | Silicio | 1.5 | 1 | general |
| `helio3` | Helio-3 | 3 | 1 | general |
| `iridio` | Iridio | 40 | 1 | general |
| `xenon` | Xenón | 50 | 1 | general |
| `cristal_plasma` | Cristal de plasma | 120 | 1 | general |
| `cobre` | Mena de cobre | 6 | 1 | general |
| `titanita` | Titanita | 9 | 1 | general |
| `neodimio` | Neodimio | 28 | 1 | general |
| `aleaciones` | Aleaciones | 9 | 1 | general |
| `componentes` | Componentes electrónicos | 18 | 1 | general |
| `placas_titanio` | Placas de titanio | 32 | 1 | general |
| `imanes` | Imanes de neodimio | 48 | 1 | general |
| `helix` | Hélix | 5 | 2 | combustible |
| `bateria` | Baterías | 14 | 2 | general |
| `municion` | Proyectiles | 12 | 2 | municion |
| `misiles` | Misiles | 70 | 6 | municion |
| `celda_energia` | Celdas de energía | 9 | 2 | municion |

| Receta refinería | Entradas por unidad | Ritmo/h a x1 nv1 | Tecnología |
|---|---|---|---|
| `aleaciones` | ferrita 4, silicio 1 | 20 | refinado 1 |
| `componentes` | silicio 3, cobre 1 | 12 | refinado 2, electronica 3 |
| `placas_titanio` | titanita 2, ferrita 2 | 8 | refinado 2, materiales_compuestos 2 |
| `imanes` | neodimio 1, cobre 1 | 5 | refinado 3, electronica 4 |
| `helix` | helio3 1.5 | 14 | refinado 1 |

### A7. Piratas

| Nivel | Nombre | Naves | Defensas | Pilotos | Jefe | Botín | Recompensa | Incursiones desde día (x1) |
|---|---|---|---|---|---|---|---|---|
| 1 | Guarida | caza_ligero 5 | centinela 1 | 0 | 0 | 4000 Fe · 2500 Si · 600 He3 | 800 | 7 |
| 2 | Nido | caza_ligero 12, fragata 2 | centinela 3, enjambre 1 | 0 | 1 | 17000 Fe · 11000 Si · 3600 He3 | 3000 | 14 |
| 3 | Fortín | caza_ligero 18, fragata 4, fragata_escolta 1 | centinela 5, enjambre 3, avispa 2 | 1 | 2 | 63000 Fe · 39000 Si · 14000 He3 | 9000 | 21 |
| 4 | Bastión | caza_ligero 24, interceptor 8, fragata 6, fragata_escolta 3, destructor 2 | centinela 6, enjambre 4, avispa 4, bastion 2, abrojo 10 | 2 | 3 | 180000 Fe · 120000 Si · 45000 He3 | 24000 | 28 |
| 5 | Ciudadela | caza_ligero 30, interceptor 16, fragata 10, fragata_escolta 6, destructor 5, crucero 2 | centinela 8, enjambre 6, avispa 6, bastion 4, halcon 2, abrojo 20, egida 1 | 3 | 4 | 480000 Fe · 320000 Si · 128000 He3 | 65000 | 35 |

| Clase de banda | Naves × | Defensas × | Botín × | Intervalo incursiones × | Cazas extra/fragata | Objetivos |
|---|---|---|---|---|---|---|
| Contrabandistas (`contrabandistas`) | 0.8 | 0.5 | 1.5 | 0.7 | 2 | saqueo 1 |
| Saqueadores (`saqueadores`) | 1 | 1 | 1 | 1 |  | saqueo 0.75, bombardeo 0.25 |
| Corsarios (`corsarios`) | 1.35 | 0.8 | 0.9 | 1.1 |  | saqueo 0.5, destruir_defensas 0.3, bombardeo 0.2 |
| Señor de la guerra (`senor_guerra`) | 1.1 | 2.2 | 2 | 1.5 |  | saqueo 0.4, bombardeo 0.4, destruir_defensas 0.2 |

### A8. Constantes de equilibrio (valores exactos del código)

**UNIVERSE_SPEED (game/state.ts)**

```json
8
```

**SCHEMA_VERSION**

```json
16
```

**PASSIVE_PRODUCTION / BASE_STORAGE / MINE_BONUS / HOME_FIELDS / START_CREDITS / MAX_QUEUE**

```json
{"PASSIVE_PRODUCTION": {"ferrita": 30, "silicio": 15, "helio3": 0 }, "BASE_STORAGE": 10000, "MINE_BONUS": 1.25, "HOME_FIELDS": 163, "START_CREDITS": 1000, "MAX_QUEUE": 5, "BUILD_TIME_DIVISOR": 2500 }
```

**TECH_BONUS / RESEARCH_DIVISOR**

```json
{"weaponPerLevel": 0.03, "shieldPerLevel": 0.03, "speedPerLevel": 0.05, "energyPerLevel": 0.02, "miningPerLevel": 0.02, "automationPerLevel": 0.05, "compositeHullPerLevel": 0.02, "alloyHullPerLevel": 0.03, "bombardPerLevel": 0.05, "shieldTypePerLevel": 0.05, "ionicAllPerLevel": 0.01, "planetaryShieldPerLevel": 0.05, "warpPerLevel": 0.08, "hyperjumpPerLevel": 0.1, "hyperjumpMax": 0.6, "fuelSavingPerLevel": 0.04, "fuelSavingMax": 0.4, "miningRatePerLevel": 0.1, "miningHoldPerLevel": 0.1, "refineryPerLevel": 0.1, "RESEARCH_DIVISOR": 1000, "MAX_RESEARCH_QUEUE": 5 }
```

**Producción (data/production.ts)**

```json
{"UNIT_TIME_DIVISOR": 2500, "MAX_PRODUCTION_QUEUE": 5, "DEFENSE_REBUILD": 0.7, "REPAIR_COST_FRACTION": 0.3, "SATELLITE_LOSSES": {"victoria": {"min": 0.1, "max": 0.2 }, "empate": {"min": 0.2, "max": 0.35 }, "derrota": {"min": 0.3, "max": 0.5 } }, "BUILDING_REPAIR_FRACTION": 0.25 }
```

**COMBAT (combat/battle.ts)**

```json
{"maxRounds": 6, "noQuarterRounds": 40, "regroupMorale": 50, "holdFireBelow": 0.2, "vsFighter": {"torpedo": 0.12, "L": 0.4, "M": 0.75 }, "guidedAccuracy": 0.12, "baseAccuracy": 0.65, "accuracyPerLevel": 0.07, "minAccuracy": 0.15, "maxAccuracy": 0.95, "commanderBonusPerLevel": 0.04, "commandBase": 8, "commandPerLevel": 6, "overCommandEfficiency": 0.4, "ambushFirstStrike": 1.5, "preferredTargetWeight": 3, "bounceFraction": 0.01, "disabledBelow": 0.2, "moraleBase": 60, "moralePerCommanderLevel": 5, "moraleLossScale": 100, "moraleResistPerPilotLevel": 0.07, "lopsidedPenalty": 5, "retreatMorale": 25, "pursuitBase": 0.1, "pursuitDamage": 0.4, "pursuitSlower": 0.2, "pursuitPerCommanderLevel": 0.03, "pursuitMax": 0.9, "debrisFraction": 0.3, "maxChain": 10, "initiativeRatio": 3, "fuelPerRound": 0.125, "fleeKm": 0.5, "noFuelEfficiency": 0.75, "focusDamaged": 1.5, "pdPerProjectile": 0.25, "intercept": {"misil": 0.45, "torpedo": 0.3 }, "subsystemChance": 1.2, "pursuitEngines": 0.35, "shieldProjectionMax": 0.5, "fixedHit": {"base": 0.9, "min": 0.85, "max": 0.98 }, "shieldRegen": {"ship": 0.35, "fixed": 0.25 }, "stalemateRounds": 3 }
```

**SIEGE**

```json
{"approach": 2, "maxRounds": 15 }
```

**SPACE_APPROACH**

```json
1
```

**Armas: FAMILIES**

```json
{"proyectil": {"name": "Cañones", "ammoName": "proyectiles", "burst": 8, "tracking": 0.3 }, "rotativo": {"name": "Cañones rotativos", "ammoName": "metralla", "burst": 12, "tracking": 0.6 }, "riel": {"name": "Cañones de riel", "ammoName": "proyectiles de riel", "burst": 4, "tracking": 0.2 }, "laser": {"name": "Láseres", "ammoName": "células de enfoque", "burst": 10, "tracking": 0.55 }, "plasma": {"name": "Plasma", "ammoName": "cargas de plasma", "burst": 3, "tracking": 0.1 }, "ionico": {"name": "Cañones iónicos", "ammoName": "células iónicas", "burst": 5, "tracking": 0.3 }, "misil": {"name": "Misiles", "ammoName": "misiles", "burst": 6, "tracking": 0.65 }, "torpedo": {"name": "Torpedos", "ammoName": "torpedos", "burst": 1, "tracking": 0 }, "bomba": {"name": "Bombas", "ammoName": "bombas", "burst": 1, "tracking": 0 }, "mina": {"name": "Minas", "ammoName": "minas", "burst": 1, "tracking": 0.5 } }
```

**SIZES**

```json
{"S": {"name": "ligera", "burst": 1.5, "charges": 1, "tracking": 0.3, "role": "antiaérea: cazas, misiles y naves ligeras" }, "M": {"name": "media", "burst": 1, "charges": 3, "tracking": 0, "role": "batería principal: fragatas, destructores y cruceros" }, "L": {"name": "pesada", "burst": 0.5, "charges": 8, "tracking": -0.1, "role": "artillería pesada: naves de línea, capitales y defensas" } }
```

**EVASION**

```json
{"caza": 0.6, "ligera": 0.4, "apoyo": 0.25, "media": 0.22, "grande": 0.1, "capital": 0.04, "defensa": 0 }
```

**PEN_TABLE**

```json
{"proyectil": {"S": 12, "M": 45, "L": 120 }, "rotativo": {"S": 8, "M": 16, "L": 30 }, "riel": {"S": 35, "M": 75, "L": 140 }, "laser": {"S": 14, "M": 40, "L": 85 }, "plasma": {"S": 30, "M": 70, "L": 125 }, "ionico": {"S": 10, "M": 30, "L": 60 }, "misil": {"S": 20, "M": 50, "L": 95 }, "torpedo": {"S": 60, "M": 85, "L": 140 }, "bomba": {"S": 60, "M": 90, "L": 130 }, "mina": {"S": 40, "M": 40, "L": 40 } }
```

**ARMOR_RULES**

```json
{"exponent": 1.5, "floor": 0.03 }
```

**ARMOR (por clase)**

```json
{"caza_ligero": 2, "interceptor": 2, "caza_bombardero": 4, "fragata": 10, "fragata_escolta": 12, "destructor": 28, "crucero": 42, "crucero_pesado": 60, "crucero_batalla": 70, "acorazado": 90, "bombardero_linea": 75, "dreadnought": 130, "portanaves": 100, "titan": 160, "mercante_armado": 40, "nodriza_flota": 80, "nodriza_reparacion": 50, "transporte_blindado": 45, "minero_pesado": 50, "nodriza_minera": 80, "centinela": 10, "enjambre": 8, "avispa": 10, "lanza": 10, "granizo": 10, "abrojo": 4, "bastion": 35, "tormenta_acero": 35, "aurora": 30, "ballesta": 45, "halcon": 35, "relampago": 35, "martillo": 70, "alabarda": 65, "tridente": 85, "condor": 70, "leviatan": 90, "tempestad": 75, "fragua": 85, "volcan": 110, "kraken": 130, "supernova": 150, "egida": 60, "baluarte": 100 }
```

**HANGAR**

```json
{"crucero": 2, "crucero_pesado": 4, "crucero_batalla": 6, "acorazado": 8, "bombardero_linea": 4, "dreadnought": 12, "titan": 30, "portanaves": 60, "nodriza_flota": 10 }
```

**COMBAT_BURN**

```json
{"caza": 1.6, "S": 1, "M": 0.4, "L": 0.2, "XL": 0.12 }
```

**VARIANT_COST**

```json
1.1
```

**SHIELD_TYPES / ARMOR_RESISTS / SHIELD_MULT / HULL_MULT**

```json
{"SHIELD_TYPES": {"deflector": {"cinetico": 0.25, "termico": 0.25, "em": 0.25, "explosivo": 0.25 }, "reactivo": {"cinetico": 0.45, "termico": 0.1, "em": 0.05, "explosivo": 0.4 }, "disipador": {"cinetico": 0.1, "termico": 0.5, "em": 0.2, "explosivo": 0.15 }, "ionico": {"cinetico": 0.15, "termico": 0.2, "em": 0.55, "explosivo": 0.1 } }, "ARMOR_RESISTS": {"cinetico": 0.2, "termico": 0.3, "em": 0.1, "explosivo": 0.25 }, "SHIELD_MULT": {"em": 1.5 }, "HULL_MULT": {"em": 0.5 } }
```

**TERRAINS / DOCTRINE_MATRIX**

```json
{"TERRAINS": {"abierto": {"id": "abierto", "name": "Espacio abierto", "frontage": "Infinity", "defenderCover": 0, "sharedCover": 0, "accuracyMod": 0, "shieldMod": 1, "allowsAmbush": false }, "asteroides": {"id": "asteroides", "name": "Campo de asteroides", "frontage": 45, "defenderCover": 0.2, "sharedCover": 0, "accuracyMod": 0, "shieldMod": 1, "allowsAmbush": true }, "nebulosa": {"id": "nebulosa", "name": "Nebulosa", "frontage": "Infinity", "defenderCover": 0, "sharedCover": 0.1, "accuracyMod": -0.1, "shieldMod": 1, "allowsAmbush": true }, "estrella": {"id": "estrella", "name": "Cerca de una estrella", "frontage": "Infinity", "defenderCover": 0, "sharedCover": 0, "accuracyMod": 0, "shieldMod": 0.85, "allowsAmbush": false } }, "DOCTRINE_MATRIX": {"asalto": {"asalto": 1, "defensa": 0.9, "emboscada": 0.85, "flanqueo": 1.15 }, "defensa": {"asalto": 1.15, "defensa": 1, "emboscada": 1, "flanqueo": 0.9 }, "emboscada": {"asalto": 1.25, "defensa": 1, "emboscada": 1, "flanqueo": 0.9 }, "flanqueo": {"asalto": 0.9, "defensa": 1.2, "emboscada": 1.1, "flanqueo": 1 } } }
```

**Formaciones: ROWS / DEFAULT_FORMATIONS**

```json
{"ROWS": {"vanguardia": {"name": "Vanguardia", "text": "Recibe más fuego (×1,6) y pega un 10 % más.", "exposure": 1.6, "damage": 1.1 }, "linea": {"name": "Línea", "text": "Fila normal.", "exposure": 1, "damage": 1 }, "retaguardia": {"name": "Retaguardia", "text": "Casi a cubierto (×0,35) mientras aguanten las filas de delante, pero sus armas de corto alcance no llegan.", "exposure": 0.35, "damage": 1 } }, "DEFAULT_FORMATIONS": [ {"id": "linea_cerrada", "name": "Línea cerrada", "rows": {"S": "linea", "M": "linea", "L": "linea", "XL": "linea", "apoyo": "retaguardia" } }, {"id": "pantalla", "name": "Pantalla de escoltas", "rows": {"S": "vanguardia", "M": "linea", "L": "linea", "XL": "linea", "apoyo": "retaguardia" } }, {"id": "artilleria", "name": "Artillería", "rows": {"S": "vanguardia", "M": "vanguardia", "L": "retaguardia", "XL": "retaguardia", "apoyo": "retaguardia" } }, {"id": "martillo", "name": "Martillo", "rows": {"S": "linea", "M": "linea", "L": "vanguardia", "XL": "vanguardia", "apoyo": "retaguardia" } }, {"id": "enjambre", "name": "Enjambre", "rows": {"S": "vanguardia", "M": "vanguardia", "L": "linea", "XL": "linea", "apoyo": "retaguardia" } } ] }
```

**Munición básica: BASIC_AMMO / SUPPLY_DEPOT / AMMO_LOT / MAGAZINE_PER_LEVEL / CELL_DISCHARGE**

```json
{"BASIC_AMMO": {"cost": {"ferrita": 4, "silicio": 2, "helio3": 0 }, "armory": 1500, "stockPerLevel": 1000, "refillArmory": 25, "refillPerLevel": 60, "moonFactor": 0.5, "perShotSlot": 8 }, "SUPPLY_DEPOT": {"proyectil": {"armory": 1500, "perLevel": 1000, "refillArmory": 25, "refillPerLevel": 60, "cost": {"ferrita": 4, "silicio": 2, "helio3": 0 }, "energy": 0 }, "misil": {"armory": 300, "perLevel": 300, "refillArmory": 4, "refillPerLevel": 12, "cost": {"ferrita": 18, "silicio": 10, "helio3": 3 }, "energy": 0 }, "celda": {"armory": 600, "perLevel": 600, "refillArmory": 12, "refillPerLevel": 40, "cost": {"ferrita": 0, "silicio": 3, "helio3": 0 }, "energy": 2 } }, "AMMO_LOT": 50, "MAGAZINE_PER_LEVEL": 2000, "CELL_DISCHARGE": 0.75 }
```

**Hélix / baterías / almacén de bienes**

```json
{"HELIX": {"factor": 16, "ratio": 1.25, "minRatio": 1, "catalysisRatio": 0.05, "catalysisRate": 0.1 }, "BATTERY": {"energy": 25, "silicio": 4, "plantFactor": 4, "planetBase": 20, "bankFactor": 160, "emptyBelow": 0.000001 }, "GOODS_STORE": {"base": 2000, "share": 0.2 }, "STORED_GOODS": [ "iridio", "xenon", "cristal_plasma", "cobre", "titanita", "neodimio", "aleaciones", "componentes", "placas_titanio", "imanes" ], "RARE_FACTOR": 1.5, "RARE_YIELD": {"volcanico": {"iridio": 1, "cristal_plasma": 0.3 }, "sin_atmosfera": {"iridio": 0.7 }, "arido": {"iridio": 0.4 }, "gaseoso": {"xenon": 1.3, "cristal_plasma": 0.3 }, "helado": {"xenon": 0.9 }, "oceanico": {"xenon": 0.3 }, "rocosa": {"iridio": 0.4 }, "helada": {"xenon": 1 }, "volcanica": {"iridio": 0.5, "cristal_plasma": 0.7 }, "metalica": {"iridio": 1.3, "titanita": 0.4 }, "asteroide": {"iridio": 1, "cristal_plasma": 0.2, "cobre": 0.6, "titanita": 0.3 } } }
```

**Viajes y combustible (game/fleet.ts)**

```json
{"FUEL_RATE": 0.5, "FUEL_TANK_KM": 7, "DRIFT_SLOWDOWN": 4, "WARSHIP_AMMO_HOLD": 0.5, "CARGO_MISSIONS": [ "transporte", "despliegue", "comercio", "colonizacion", "puesto" ], "INTERCEPT": {"marginMs": 60000 }, "DOCKED_LOSS": {"min": 0.4, "max": 0.8 }, "SALVAGE_PER_POINT": {"helix": 10, "municion": 6, "misiles": 1.2, "celda_energia": 3, "componentes": 2, "aleaciones": 3 } }
```

**Puestos de flota**

```json
{"SLOT_TECH": {"militaryPerLevel": 2, "supportPerLevel": 1, "miningBase": 6, "miningPerLevel": 3, "fleetsPerLevel": 1 }, "SLOT_PROFILES": {"combate": {"name": "Flota de combate", "text": "Ataque y escolta: todos los puestos militares, y logística y transportes para el botín. Sin mineras.", "k": {"militar": 1, "logistico": 1, "transporte": 1, "minero": 0 } }, "extraccion": {"name": "Flota de extracción", "text": "Minería: todas las mineras, transportes y logísticas que quieras (sin límite), y la mitad de puestos militares para la escolta.", "k": {"militar": 0.5, "logistico": "Infinity", "transporte": "Infinity", "minero": "Infinity" } } }, "FLAGSHIP_BONUS": {"S": 0, "M": 1, "L": 2, "XL": 3 } }
```

**MINING (game/fleet.ts)**

```json
{"pirateChance": {"alta": 0.12, "baja": 0.4, "sin_ley": 0.7 }, "lootOnDefeat": 0.5, "mixAsteroid": {"ferrita": 0.6, "silicio": 0.35, "helio3": 0.05 }, "mixBody": {"ferrita": 0.5, "silicio": 0.35, "helio3": 0.15 }, "mixGas": {"ferrita": 0.04, "silicio": 0.06, "helio3": 0.9 } }
```

**Asteroides (data/asteroids.ts)**

```json
{"ASTEROIDS": {"sizes": {"pequeno": {"n": [ 4, 5 ], "amount": [ 40000, 100000 ] }, "mediano": {"n": [ 5, 7 ], "amount": [ 80000, 200000 ] }, "grande": {"n": [ 7, 9 ], "amount": [ 150000, 400000 ] } }, "amountK": {"ferrita": 1, "silicio": 1, "helio3": 0.8, "cobre": 0.7, "titanita": 0.5, "neodimio": 0.3 }, "baseWeight": {"ferrita": 30, "silicio": 24, "helio3": 12, "cobre": 16, "titanita": 10, "neodimio": 3 }, "veinK": 3, "rareBySecurity": {"alta": 1, "baja": 1.3, "sin_ley": 1.8 }, "respawnH": 36, "scanMin": 30 }, "ORE_INFO": {"ferrita": {"name": "Ferrita", "hardness": 1, "color": "#c9772f" }, "silicio": {"name": "Silicio", "hardness": 1, "color": "#5aa6e8" }, "helio3": {"name": "Hielo de helio-3", "hardness": 1, "color": "#9be7c4" }, "cobre": {"name": "Cobre", "hardness": 0.8, "color": "#e0834f" }, "titanita": {"name": "Titanita", "hardness": 0.5, "color": "#b9c2cf" }, "neodimio": {"name": "Neodimio", "hardness": 0.35, "color": "#c78cf0" } } }
```

**Materiales (data/materials.ts)**

```json
{"SHIP_MATERIAL_SHARE": {"M": {"placas_titanio": 0.04 }, "L": {"placas_titanio": 0.04, "componentes": 0.025 }, "XL": {"placas_titanio": 0.04, "componentes": 0.03, "imanes": 0.02 } }, "CIVIL_MATERIAL_SHARE": {"L": {}, "XL": {"componentes": 0.025, "imanes": 0.01 } }, "MATERIALS_GRANT": {"placas_titanio": 300, "componentes": 200, "imanes": 60, "cobre": 500, "titanita": 400, "neodimio": 80 } }
```

**Ejército (game/army.ts)**

```json
{"BATTLE_XP": {"base": 1500, "minRatio": 0.25, "maxRatio": 4, "victoria": 1, "empate": 0.6, "derrota": 0.35 }, "OFFICERS": {"recruitCost": {"ferrita": 2000, "silicio": 2000, "helio3": 1000 }, "recruitCredits": 300, "lossChance": 0.5, "courseHoursPerLevel": 6, "crewHoursPerLevel": 4, "maxQueue": 3 }, "OFFICER_TRAITS": [ "Maestro de emboscadas", "Logista", "Inquebrantable", "Tirador", "Prudente", "Audaz", "Veterano de frontera", "Táctico" ] }
```

**Experiencia (experience.ts)**

```json
{"STARS_PER_LEVEL": 6, "XP_BASE": 100, "XP_GROWTH": 1.35, "PILOT_RANKS": [ "Recluta", "Regular", "Experimentado", "Veterano", "Élite", "As" ], "OFFICER_RANKS": [ {"name": "Líder de escuadrón", "minLevel": 1 }, {"name": "Capitán", "minLevel": 3 }, {"name": "Comodoro", "minLevel": 5 }, {"name": "Almirante", "minLevel": 7 }, {"name": "Mariscal", "minLevel": 10 } ] }
```

**PIRATES**

```json
{"protectionDays": 7, "growthEveryH": 72, "growthFactor": 1.15, "maxGrowth": 2.5, "respawnH": 48, "raidEveryH": 60, "raidFraction": 0.5, "raidLootFraction": 0.4, "extraNests": 6, "spreadMin": 6, "spreadMax": 60 }
```

**OBJECTIVES**

```json
{"saqueo": {"name": "Saqueo", "text": "Vencer a la flota y las defensas y llevarse el botín que quepa en las bodegas. El nido sigue en pie y se rearma." }, "destruir_defensas": {"name": "Destruir defensas", "text": "Arrasar las defensas: no se reconstruyen solas. Sin botín." }, "bombardeo": {"name": "Bombardeo", "text": "Bombardear instalaciones y almacenes: destruye parte de lo guardado y retrasa sus incursiones." }, "destruccion_total": {"name": "Sin cuartel", "onlyNests": true, "text": "Destrucción total: borrar el objetivo del mapa. Un nido da botín y recompensa y ya no vuelve (otra banda se instalará en otro sistema); un mundo de nivel 2 o menos deja de existir." } }
```

**Colonias (game/colonies.ts)**

```json
{"baseLimit": 10, "levelsPerExtra": 2, "minHabitability": 60, "startFields": 30, "fieldsPerLevel": 2, "outpostFields": {"luna": 10, "planeta": 16 }, "outpostDeposit": {"asteroide": 3000000, "luna": 2000000, "planeta": 4000000 }, "mineFactor": {"planeta": 1, "luna": 0.6, "puesto": 1 }, "startResources": {"ferrita": 2000, "silicio": 2000, "helio3": 500 }, "terraformPerDay": 4, "terraformCost": {"ferrita": 0, "silicio": 400, "helio3": 300 } }
```

**Comercio: TRADE / ROUTE_TECH**

```json
{"TRADE": {"regionalTax": 0.05, "taxPerCommerce": 0.005, "minTax": 0.01, "vanguardTax": 0.01, "spread": 0.03, "depthCredits": 120000, "vanguardDepth": 3, "impactHalfLifeH": 24, "orderFillShare": 0.12, "maxOrders": 6, "securityPremium": {"alta": 1, "baja": 1.08, "sin_ley": 1.2 }, "ambushChance": {"alta": 0.04, "baja": 0.18, "sin_ley": 0.4 }, "ambushLoot": 0.6, "merchantFee": 0.2, "reprocessBase": 0.5, "reprocessPerLevel": 0.05, "reprocessMax": 0.8, "taxPerPop": 0.0001, "outpostUpkeep": 12, "maxContracts": 3 }, "ROUTE_TECH": 3 }
```

**Universo vivo: WORLD / WORLD_EVENTS / TANKER**

```json
{"WORLD": {"spawnEveryH": 6, "spawnChance": 0.8, "maxActive": 10, "keepDone": 6, "nearMin": 1, "nearMax": 22, "sensorBase": 10, "sensorPerLevel": 3, "signalRange": 45, "markedH": 48, "startWorlds": 9, "maxWorlds": 22, "worldGrowH": 240, "patrolIntercept": {"alta": 0.4, "baja": 0.12, "sin_ley": 0 }, "convoyAmbush": {"alta": 0.02, "baja": 0.08, "sin_ley": 0.18 }, "maxNests": 16, "calmDays": 3 }, "WORLD_EVENTS": {"mercante": {"name": "Convoy mercante", "cat": "trafico", "side": "neutral", "hint": "Escóltalo hasta su destino y te pagan, o asáltalo en el punto de paso." }, "botin_pirata": {"name": "Convoy de botín pirata", "cat": "piratas", "side": "enemiga", "hint": "Vuelve a su nido cargado: intercéptalo en el punto de paso y el botín es tuyo." }, "patrulla": {"name": "Patrulla de la Vanguardia", "cat": "trafico", "side": "amiga", "hint": "Caza piratas por su cuenta y corta las incursiones en zonas de seguridad alta." }, "mineros": {"name": "Mineros independientes", "cat": "trafico", "side": "neutral", "hint": "Protégelos hasta que acaben (pagan) o sáqueales la mena." }, "mercader": {"name": "Mercader ambulante", "cat": "peticion", "side": "amiga", "hint": "Vende bienes raros a buen precio durante unas horas." }, "colonos": {"name": "Colonos en ruta", "cat": "peticion", "side": "amiga", "hint": "Escóltalos hasta su nuevo mundo: pagan y fundan una colonia vecina." }, "reparacion": {"name": "Petición de reparación", "cat": "peticion", "side": "amiga", "hint": "Una nave amiga pide tu dique lunar. Acepta y te paga al terminar." }, "batalla": {"name": "Batalla cercana", "cat": "batalla", "side": "neutral", "hint": "Llega antes de que empiece y lucha en un bando. Deja restos para reciclar." }, "guerra_piratas": {"name": "Guerra entre bandas", "cat": "batalla", "side": "enemiga", "hint": "Dos nidos se pelean: el que pierde queda débil unas horas." }, "pecio": {"name": "Restos a la deriva", "cat": "restos", "side": "neutral", "hint": "Recicla la chatarra y, a veces, rescata una nave dañada." }, "bloqueo": {"name": "Bloqueo pirata", "cat": "piratas", "side": "enemiga", "hint": "Un mercado está bloqueado: precios altos y convoyes atacados hasta que lo rompas." }, "senales": {"name": "Señales piratas", "cat": "piratas", "side": "enemiga", "hint": "Una banda se está instalando: mientras se monta, el nido es mucho más débil." }, "jefe_elite": {"name": "Jefe pirata de élite", "cat": "piratas", "side": "enemiga", "hint": "Viaja a reforzar un nido. Gran recompensa si lo cazas antes de que se vaya." }, "gran_incursion": {"name": "Gran incursión", "cat": "piratas", "side": "enemiga", "hint": "Varios nidos se unen contra ti. Ataca sus nidos antes de que salgan." } }, "TANKER": {"chance": 0.35, "helix": 3000, "helixPerSystem": 250, "escortShare": 0.15 }, "NPC_GROUPS": [ "Liga Minera de Kessar", "Consorcio Ardel", "Colonos Libres de Ytria", "Casa Moravec", "Hermandad de Halvor", "Compañía Sólaris" ], "NPC_WORLD_KINDS": {"minera": {"name": "Colonia minera", "text": "Extrae mena de su sistema y la vende en los mercados." }, "comercial": {"name": "Puerto comercial", "text": "Escala de convoyes: de aquí salen y aquí llegan mercantes." }, "agricola": {"name": "Mundo agrícola", "text": "Muchos colonos y poca defensa. Blanco habitual de los piratas." }, "industrial": {"name": "Mundo industrial", "text": "Astilleros y fundiciones: sus convoyes llevan materiales." }, "fortaleza": {"name": "Bastión independiente", "text": "Bien defendido. Sus patrullas limpian la zona de piratas." } } }
```

**Diplomacia: TEMPERS / GROUP_TEMPER / DIPLO / BARTER / EMBASSY / PACTS / RARITY**

```json
{"TEMPERS": {"pacifica": {"name": "Pacífica", "text": "Quieren vivir tranquilos. Nunca declaran la guerra y agradecen el comercio.", "base": 40, "trade": 0.35, "expand": 0.6, "aggression": 0 }, "mercantil": {"name": "Mercantil", "text": "Viven del comercio: te piden trueques a menudo y cuidan a sus socios.", "base": 25, "trade": 0.6, "expand": 0.9, "aggression": 0.15 }, "neutral": {"name": "Neutral", "text": "Van a lo suyo. Comercian si les conviene y se defienden si los atacas.", "base": 0, "trade": 0.25, "expand": 1, "aggression": 0.35 }, "expansionista": {"name": "Expansionista", "text": "Fundan mundos sin parar y ven tus colonias como un estorbo. Si crecen cerca de ti, habrá roces.", "base": -25, "trade": 0.15, "expand": 1.8, "aggression": 0.8 }, "belicosa": {"name": "Belicosa", "text": "Desconfían de todos y buscan pelea. Si no los tienes contentos con regalos o trueques, te declaran la guerra.", "base": -56, "trade": 0.05, "expand": 1.3, "aggression": 1 } }, "GROUP_TEMPER": {"Liga Minera de Kessar": "mercantil", "Colonos Libres de Ytria": "pacifica", "Compañía Sólaris": "mercantil", "Consorcio Ardel": "neutral", "Casa Moravec": "expansionista", "Hermandad de Halvor": "belicosa", "Nómadas de Corvan": "belicosa", "Peregrinos de Lys": "pacifica", "Clan Tarsk": "expansionista", "Gremio de Oruma": "mercantil", "Exiliados de Veyra": "neutral", "Dominio Kael": "expansionista", "Cofradía de Ishar": "mercantil", "Hijos de Áster": "pacifica" }, "DIPLO": {"thinkH": 6, "expandH": 120, "offerEveryH": 36, "offerLastsH": 72, "attackEveryH": 70, "peaceDays": 40, "favorPerGift": 8, "favorDecay": 0.5, "favorMax": 40, "truceH": 120, "maxWorlds": 36, "newcomerDays": 20, "drift": 2, "giftCredits": 600, "giftAttitude": 6, "giftEveryH": 24, "tradeMin": -20, "warBelow": -50, "npcWarsMax": 3, "npcWarH": [ 240, 480 ], "npcBattleH": [ 30, 60 ], "maxCivs": 11, "arrivalH": [ 140, 260 ], "visibleGap": 45 }, "BARTER": {"needBonus": 0.25, "surplusBonus": 0.2, "marketH": 96, "trustPerDay": 0.02, "trustMax": 0.15, "attitudePerTurn": 0.5 }, "EMBASSY": {"intelLevel": 3, "peacePerLevel": 8 }, "EMBASSY_MILESTONES": [ {"level": 1, "text": "Abre la Diplomacia: contacto con todas las civilizaciones, declarar la guerra, proponer la paz, regalos y 1 trueque." }, {"level": 2, "text": "Cuerpo diplomático: las civilizaciones no belicosas te miran mejor con el tiempo (+4 de actitud por nivel desde aquí) y 2 trueques." }, {"level": 3, "text": "Inteligencia: ves la fuerza de cada civilización y si planea atacarte." }, {"level": 4, "text": "Pacto de no agresión con quien tenga actitud 20 o más. 3 trueques." }, {"level": 6, "text": "Alianza con quien tenga actitud 60 o más: trueque sin comisión y regalos. 4 trueques." }, {"level": 8, "text": "5 trueques y la comisión mínima (4 %)." } ], "PACTS": {"no_agresion": {"name": "Pacto de no agresión", "text": "No te declaran la guerra mientras dure. Romperlo (atacarles) enfada a todas las civilizaciones.", "embassy": 4, "attitude": 20 }, "alianza": {"name": "Alianza", "text": "Trueque sin comisión y con más volumen, y regalos de recursos de vez en cuando. Romperla enfada mucho a todos.", "embassy": 6, "attitude": 60 } }, "RARITY": {"ferrita": 1, "silicio": 1.5, "helio3": 3 }, "NEW_CIVS": [ {"name": "Nómadas de Corvan", "temper": "belicosa" }, {"name": "Peregrinos de Lys", "temper": "pacifica" }, {"name": "Clan Tarsk", "temper": "expansionista" }, {"name": "Gremio de Oruma", "temper": "mercantil" }, {"name": "Exiliados de Veyra", "temper": "neutral" }, {"name": "Dominio Kael", "temper": "expansionista" }, {"name": "Cofradía de Ishar", "temper": "mercantil" }, {"name": "Hijos de Áster", "temper": "pacifica" } ] }
```

**Universo: PLANET_TYPES / MOON_TYPES / STAR_TYPES**

```json
{"PLANET_TYPES": {"templado": {"id": "templado", "name": "Templado", "traits": [ "atmosfera", "agua" ], "hab": [ 45, 95 ], "terraformLevel": 1, "bonus": {}, "description": "Atmósfera respirable y agua: el mejor sitio para una colonia." }, "oceanico": {"id": "oceanico", "name": "Oceánico", "traits": [ "atmosfera", "agua" ], "hab": [ 35, 70 ], "terraformLevel": 2, "bonus": {"helio3": 0.15 }, "description": "Casi todo agua. Más helio-3." }, "arido": {"id": "arido", "name": "Árido", "traits": [ "atmosfera" ], "hab": [ 30, 62 ], "terraformLevel": 2, "bonus": {"ferrita": 0.15 }, "description": "Desierto rico en metales. Más ferrita." }, "helado": {"id": "helado", "name": "Helado", "traits": [ "agua" ], "hab": [ 8, 35 ], "terraformLevel": 3, "bonus": {"helio3": 0.3 }, "description": "Hielo y gases congelados. Mucho más helio-3." }, "volcanico": {"id": "volcanico", "name": "Volcánico", "traits": [ "atmosfera" ], "hab": [ 5, 30 ], "terraformLevel": 3, "bonus": {"ferrita": 0.2, "silicio": 0.1 }, "description": "Lava y minerales en la superficie." }, "sin_atmosfera": {"id": "sin_atmosfera", "name": "Sin atmósfera", "traits": [], "hab": [ 0, 15 ], "terraformLevel": 0, "domeLevel": 4, "bonus": {"silicio": 0.15 }, "description": "Roca desnuda. Con Terraformación 4 se coloniza bajo cúpulas." }, "gaseoso": {"id": "gaseoso", "name": "Gigante gaseoso", "traits": [ "atmosfera" ], "hab": [ 0, 0 ], "terraformLevel": 0, "domeLevel": 5, "bonus": {"helio3": 0.5 }, "description": "Sin superficie. Con Terraformación 5 admite estaciones flotantes. Muchas lunas." } }, "MOON_TYPES": {"rocosa": {"name": "Luna rocosa", "bonus": {} }, "helada": {"name": "Luna helada", "bonus": {"helio3": 0.2 } }, "volcanica": {"name": "Luna volcánica", "bonus": {"silicio": 0.2 } }, "metalica": {"name": "Luna metálica", "bonus": {"ferrita": 0.2 } } }, "STAR_TYPES": [ {"id": "enana_roja", "name": "Enana roja", "color": "#ff8a6b", "weight": 40 }, {"id": "amarilla", "name": "Estrella amarilla", "color": "#ffe08a", "weight": 25 }, {"id": "naranja", "name": "Estrella naranja", "color": "#ffb36b", "weight": 20 }, {"id": "blanca", "name": "Estrella blanca", "color": "#eaf2ff", "weight": 10 }, {"id": "azul", "name": "Gigante azul", "color": "#8ab8ff", "weight": 5 } ] }
```

