# Arquitectura

## Principios

1. **El motor no sabe nada de pantallas.** `packages/engine` es TypeScript puro, sin DOM ni red. La interfaz (React + Three.js, fase 1 en adelante) solo lee el estado y envía órdenes. Así el mismo motor sirve en el navegador, en la app (PWA o Capacitor) y, cuando llegue el multijugador, en un servidor que tenga la última palabra.
2. **Determinista.** Toda la aleatoriedad pasa por `createRng(semilla)`. Una batalla o una partida con la misma semilla da siempre el mismo resultado: sirve para pruebas, repeticiones y para que el servidor pueda verificar.
3. **Reloj real.** No hay pausa ni turnos. `advance(estado, ahora)` integra la partida por tramos entre sucesos (fin de una obra, investigación o misión), así que da lo mismo llamarla cada segundo que una vez tras días sin conexión. Como en OGame hay una sola velocidad de universo, `UNIVERSE_SPEED` = x8, igual para todos: multiplica la producción y divide los tiempos de obras, investigación, astilleros, vuelos y piratas.
4. **Datos separados de las reglas.** Los valores de equilibrio están en `src/data/` y en la constante `COMBAT`, para ajustarlos con los simuladores sin tocar la lógica.

## Módulos

| Módulo | Qué hace |
|---|---|
| `rng.ts` | Generador con semilla (mulberry32). |
| `experience.ts` | Niveles con 6 estrellas, curva de XP, rangos de oficial, tope de la academia. |
| `data/ships.ts` | Clases de nave y defensas fijas con puntos de tamaño, armas, escudos, costes, bodega y combustible. |
| `data/production.ts` | Qué fabrica cada instalación (hangar, astillero pequeño, Centro de defensa) y sus requisitos. |
| `data/universe.ts` | Universo generado con semilla: galaxias, regiones, constelaciones, sistemas, planetas, lunas y asteroides. |
| `data/pirates.ts` | Niveles de nido pirata (Guarida, Nido, Fortín), botín, recompensa, crecimiento e incursiones. |
| `data/damage.ts` | Tipos de daño, escudos, blindaje y munición. |
| `data/terrain.ts` | Terrenos (frente en puntos, cobertura) y matriz de doctrinas. |
| `data/buildings.ts` | Edificios de la economía básica: minas, energía (térmica, eólica, represa), almacenes, fábrica de robots, laboratorio. |
| `data/research.ts` | Investigación de las fases 1 y 2 (armas, escudos, sensores) y sus bonos. |
| `combat/battle.ts` | Resolución de batallas y simulación Monte Carlo. |
| `game/state.ts` | Estado de la partida e inicio igual para todos. |
| `game/economy.ts` | Producción, energía, almacenes, casillas, colas de construcción e investigación, y `advance`. |
| `game/fleet.ts` | Fabricación y reparación, límites de flota, misiones con viaje y combustible, nidos piratas, incursiones e informes. |
| `game/fleet.ts` · Dique de reparaciones | `dique_reparacion` (solo planetas) repara y desguaza por tandas: 3 plazas + 1 por nivel (caza 1, S 2, M 3, L 6, XL 12), varias órdenes a la vez (`dockOrders` en `orders.ts`). Cada nave tarda ×0,75 de fabricarla (en su astillero ×0,5, de una en una); lo que no cabe va a su astillero. El desguace devuelve el 50–80 % según Reprocesado, la mitad si el casco está a 0. La Refinería solo reprocesa defensas y satélites. |
| `game/army.ts` | Fase 4: oficiales y academia, tripulaciones con experiencia, entrenamiento y munición especial. |
| `data/ammo.ts` | Lotes de munición especial: requisitos, coste y capacidad del polvorín. |
| `game/colonies.ts` | Colonias, puestos avanzados, lunas y terraformación: comprobaciones, casillas y fundación. |
| `game/save.ts` | Guardado con versión de formato, migraciones y adaptadores de almacenamiento. |
| `ai/economyBot.ts` | Bot que juega la economía sin pantallas. |
| `ai/militaryBot.ts` | Bot de campaña: economía, cazas, defensas y ataques a nidos (`npm run sim:campana`). |

## Combate

Rondas al estilo OGame (hasta 6). En cada ronda:

1. Los escudos se recargan al máximo.
2. Cada flota calcula su multiplicador: bono del comandante (1 + 0,04 · nivel), cohesión (si supera el límite de mando 8 + 6 · nivel, lo que sobra rinde al 40 %), doctrina contra la doctrina enemiga y golpe inicial ×1,5 si embosca en terreno que lo permite.
3. Solo combaten las naves que caben en el frente del terreno (en puntos de tamaño). Las naves de apoyo quedan en retaguardia hasta que su bando pierde la mitad de sus puntos.
4. Disparos simultáneos: precisión por experiencia de piloto contra piloto, cobertura del defensor, daño por tipo contra escudo y blindaje, munición, rebote si el disparo no llega al 1 % del escudo, disparo encadenado.
5. Las naves con casco a 0 se destruyen; por debajo del 20 % quedan inutilizadas.
6. La moral baja según las pérdidas (menos con pilotos veteranos) y 5 puntos más si se pierde más del doble que el enemigo. Por debajo de 25 el bando se retira, y la persecución le cuesta naves (más si están dañadas o son lentas, menos con buen comandante).

Los escombros son el 30 % del coste de lo destruido. Los supervivientes dañados salen en `damaged` para pasar por el astillero.

## Flotas y piratas (fase 2)

- **Producción (OGame):** mina = factor · N · 1,1^N · 1,25 (las minas rinden un 25 % más que en OGame) más la producción pasiva, por la velocidad del universo. Ferrita 30, silicio 20, helio-3 10. A x8, la mina de ferrita 2 da unas 966/h.
- **Obras (OGame):** horas = (Fe + Si) / (2500 · max(4 − N/2, 1) · (1 + robots)), entre la velocidad del universo; la automatización suma un 5 % por nivel.
- **Energía:** la central térmica no gasta nada (ya no hay combustible fósil); eólica y represa siguen dependiendo de atmósfera y agua.
- **Satélite solar:** se fabrica en el astillero pequeño (nivel 1), da 30 de energía cada uno y no tiene tope. No sale del planeta, no combate ni ocupa puestos de flota. Cada ataque al planeta destruye una parte aunque ganes: 10–20 % si ganas, 20–35 % en empate, 30–50 % si pierdes (mínimo 1); deja escombros.
- **Colas dinámicas:** obras, investigación, astilleros y academia aceptan órdenes aunque falten recursos. Cada orden se paga cuando le toca empezar; si no hay con qué, la cola espera en orden de prioridad y el reloj la arranca en cuanto se reúnen los recursos (es un suceso más de `advance`). Todas las colas de un planeta comparten una sola prioridad de pago (`game/orders.ts`): se paga de arriba abajo y, si lo de arriba espera recursos, lo de abajo espera también (salvo lo que no se podría pagar nunca). Se puede subir, bajar o quitar cualquier orden; si algo sin recursos (o de la misma cola) pasa por encima de algo en marcha, esto se pausa, devuelve lo pagado y luego sigue donde iba. Cancelar lo que está en marcha devuelve lo pagado.
- **Fabricación:** una unidad tras otra; horas por unidad = (Fe + Si) / (2500 · (1 + nivel de la instalación)), entre la velocidad y la energía disponible. Cada unidad se paga al empezarla.
- **Reparación:** las naves vuelven con su casco; vuelan dañadas o pasan por su instalación pagando el 30 % del coste por cada 100 % de casco perdido.
- **Límites:** escuadrones de min(12, 5 + hangar) cazas; puestos de combate 2 (+1 hangar 3, +1 astillero 1, +2 hangar 5 y astillero 3); apoyo 1 con astillero 1 y 2 con astillero 3.
- **Viajes (OGame):** distancia 1000 + 5·Δposición en el mismo sistema y 2700 + 95·Δsistema fuera; tiempo 10 + 3500·√(10·distancia/velocidad) s; combustible por cada 1.000 de distancia.
- **Nidos:** tres cerca del planeta natal (niveles 1 a 3). No crecen ni atacan durante la protección de novato (7 días a x1; el Nido desde el día 14 y el Fortín desde el 21). Crecen un 15 % cada 72 h hasta ×2,5. Destruido, paga la recompensa y reaparece a las 48 h un nivel más fuerte.
- **Incursiones:** cada 60 h ±25 % sale la mitad del nido; combaten las naves de combate atracadas y las defensas (con la eficacia de la energía). Si ganan los piratas, se llevan el 40 % de cada recurso no protegido por búnkeres hasta llenar sus bodegas. Tus defensas destruidas pasan a derribadas (`wrecked`) y se reparan en el Centro de defensa; la reconstrucción del 70 % (`DEFENSE_REBUILD`) solo vale para las defensas de los nidos.
- Todo son sucesos del reloj: `advance` llama a `fleetNextEvent` y `processFleetEventsAt`, así que una incursión ocurre igual si estabas conectado o no.

## Universo y expansión (fase 3)

- **Coordenadas (OGame):** 9 galaxias de 499 sistemas y 15 posiciones. Cada galaxia tiene 5 regiones de 100 sistemas (45 en total) y cada región 10 constelaciones de 10 sistemas. Así las distancias y el combustible de la fase 2 no cambian.
- **Generación:** `generateSystem(semilla, galaxia, sistema)` es determinista y se guarda en caché; la partida solo guarda lo que cambia (`explored` y `terraform`). Cada sistema tiene estrella, posición 3D en el mapa de su región, de 3 a 12 planetas, lunas y cinturones con asteroides grandes. La región natal es siempre de seguridad alta.
- **Tipos de planeta:** templado, oceánico, árido, helado, volcánico, sin atmósfera y gigante gaseoso, con habitabilidad, rasgos y bonos de minas propios (por ejemplo, el gaseoso da +50 % de helio-3).
- **Sistema natal garantizado:** planeta natal templado con habitabilidad 100 y una luna rocosa, otro templado colonizable (habitabilidad 62–81, 120 casillas o más, con luna) y un cinturón con 2 asteroides grandes.
- **Exploración:** una sonda viaja a un sistema y lo marca como explorado; hasta entonces no se ven sus planetas ni se puede colonizar.
- **Colonia:** planeta con habitabilidad 60 o más (o sin atmósfera con Terraformación 4 y gaseoso con Terraformación 5). Límite de 10, +1 cada 2 niveles de Administración imperial. Arranca con 30 casillas y gana 2 por cada nivel de edificio, hasta las del planeta.
- **Puesto avanzado:** en un planeta hostil, una luna libre o un asteroide grande, sin límite de número. Pocas casillas (asteroide 8–14, luna 10, planeta 16), solo minas, almacenes, energía y defensas, sin producción pasiva y con un yacimiento (3 M en asteroides) que se agota.
- **Lunas:** la del planeta natal es tuya desde el principio; las de tus colonias se ocupan con una colonizadora. 1 casilla, +3 por nivel de Base lunar; las minas rinden al 60 %.
- **Terraformación:** la terraformadora se queda en órbita y sube la habitabilidad 1 punto cada 6 h a x1 (4 al día, ×1,5 con Terraformación 2), pagando 400 Si y 300 He3 por punto desde su planeta. Vuelve al llegar a 100.
- **Naves nuevas:** colonizadora (astillero pequeño 4, Terraformación 1; se gasta al fundar) y terraformadora (astillero mediano 2).

## Interfaz (`packages/web`)

React + Vite, sin lógica de juego propia: lee el estado del motor y llama a sus órdenes (`enqueueBuild`, `enqueueResearch`…). Cada segundo llama a `advance(estado, Date.now())`; guarda cada 15 s, al cambiar de pestaña y tras cada orden. Al abrir, pone la partida al día y muestra lo que pasó mientras no estabas. La pestaña Galaxia dibuja el mapa 3D de una región en un lienzo (proyección en perspectiva, sin librerías): arrastrar gira, la rueda o el pellizco acercan y un toque elige un sistema. El selector de la cabecera cambia de planeta, luna, colonia o puesto. Está pensada para pantallas táctiles y móviles desde el principio (sin depender del ratón), para empaquetarla con Capacitor más adelante.

## Guardado

`serialize` / `deserialize` convierten la partida a JSON con `schemaVersion`. Cada cambio de formato sube la versión y añade una migración. Dónde se guarda lo decide un `StorageAdapter`: `MemoryStorage` en las pruebas y `BrowserStorage` (localStorage) en el navegador; el almacenamiento nativo de la app llegará con Capacitor. La versión 2 del formato (fase 1) añade créditos, investigación y casillas; la 3 (fase 2) añade naves, defensas, misiones, nidos, incursiones e informes; la 4 quita el yacimiento fósil y pasa la partida a la velocidad del universo; la 5 (fase 3) añade el tipo de asentamiento, la luna natal, los sistemas explorados y la terraformación; la 6 (fase 4), tripulaciones, munición, cola de la academia, astillero orbital y oficiales; la 7 (mejoras de juego), el depósito de munición básica, el tamaño de las lunas, el Dique lunar y las misiones de minería, despliegue y transporte; la 8 (colas dinámicas), el pago al empezar: lo que esperaba turno ya pagado se devuelve al cargar; la 9, el número de prioridad de cada orden. Las partidas antiguas se migran solas. `loadGame` pone la partida al día con la hora actual.

**Partida en varios dispositivos.** Dentro de claude.ai (el artefacto), la web guarda además la partida en un documento privado de cada jugador (`data/users/<id>/partida`, capacidades `db` y `user` del artefacto): nadie más puede leerlo. Se sube unos segundos después de cada orden del jugador y al salir, y cada dispositivo escucha el documento: si en otro se dio una orden más reciente (`actedAt`), carga esa copia y el motor la pone al día con el reloj. Fuera de claude.ai (GitHub Pages) no hay servidor, así que la partida se pasa con un enlace `#partida=<código>` (la partida comprimida con gzip en base64url, `web/src/transfer.ts`). Cuando haya servidor (fase 10), la nube pasará a ser un `StorageAdapter` más.

## Ejército con calidad (fase 4)

- **Oficiales.** Se forman en la Academia espacial (uno por nivel de la mejor academia). Nivel 1 a 10 con 6 estrellas; su nivel con fracción es Nc en el combate. Los cursos llegan hasta academia ÷ 2 (máx. 4); más arriba, solo combatiendo. El mejor oficial libre de un planeta manda su guarnición. Si cae toda su flota, hay un 50 % de que se pierda.
- **Tripulaciones.** XP total por clase de nave y planeta (`Planet.crews`). Cada batalla da `1500 · clamp(puntos enemigos / propios, 0,25, 4)` por 1 (victoria), 0,6 (empate) o 0,35 (derrota) a las clases que sobreviven y al oficial. Cada nave nueva diluye la XP del grupo; sin naves vuelve a 0. La academia entrena hasta Experimentado.
- **Munición.** Lotes de 50 cargas en la Fábrica de munición; el polvorín guarda 2.000 por nivel. Una flota gasta 1 carga por punto de tamaño de las naves con cañones (los cazas, 1 por cada 10); se carga al salir y vuelve si no combate. Sin bastante, se usa la estándar.
- **Naves y defensas.** Destructor, crucero, crucero pesado, crucero de batalla, acorazado y bombardero de línea, con 20 variantes (un nivel más en su tecnología de énfasis, +10 % de coste). 21 defensas nuevas; Égida, Baluarte y Supernova, una por planeta. Las armas pueden tener multiplicadores por etiqueta del objetivo (`vsTags`) y las minas solo disparan en la ronda 1.
- **Límites de flota** por hitos de astillero; los grandes piden Logística de flota.

Queda para más adelante: intercepción y defensa por capas (zonas del sistema), interferencia y minas inteligentes (con la guerra electrónica), suministros de campaña.

## Mejoras de juego (tras la fase 4)

- **Requisitos completos.** `buildingRequirements`, `techRequirements` y `productionRequirements` devuelven la lista entera (edificios, investigación, casillas, tamaño de luna) con lo que tienes y lo que falta; la interfaz la muestra debajo de cada tarjeta bloqueada.
- **Tecnologías nuevas.** Escudos reactivos (cazas y ligeras), disipadores (medianas), iónicos (+1 % a todo) y planetarios (defensas). Navegación warp (más velocidad fuera del sistema), salto hiperespacial (acorta la distancia entre galaxias, hasta −60 %) y eficiencia de combustible (hasta −40 %). Minería espacial, láseres de extracción (+10 % de ritmo por nivel) y bodegas mineras (+10 % de bodega).
- **Minería con naves.** Nave minera (astillero pequeño 2) y barcaza minera (astillero mediano 1). La misión Minería va a cualquier asteroide o cuerpo sin dueño, extrae hasta llenar la bodega (los cargueros de la flota suman bodega) y vuelve. Según la seguridad de la zona pueden aparecer piratas: con la postura *huir* corta la extracción y vuelve con lo extraído; con *combatir* luchan las escoltas (sin escolta, la interfaz avisa en rojo). Si pierde, se pierde la mitad del mineral. Se puede cortar la extracción a mano.
- **Munición básica.** Cada planeta tiene un depósito por línea (proyectil, misil, celda) con los topes y ritmos de `SUPPLY_DEPOT` (en lunas, la mitad) que la fábrica repone sola, cobrando cada carga, si está activado el relleno automático. Las flotas cargan munición especial o básica al salir (12 cargas por disparo cinético y ronda); si se quedan cortas combaten con munición escasa (60 % de daño) o agotada (20 %). Lo que sobra vuelve al depósito.
- **Lunas.** Tamaño pequeña, mediana o grande (la luna natal, al menos mediana) que limita los niveles de algunos edificios (`moonMax`). Dique lunar: permite que las flotas atraquen (misión Despliegue o volver a la luna con `returnTo`), carguen munición y combustible allí y se reparen (nivel 2 cazas y ligeras; nivel 4 medianas en lunas medianas o grandes). En las lunas no hay investigación ni producción de naves de guerra.
- **Transporte.** Lleva recursos entre tus planetas y lunas.
- **Informes** con papelera (uno, los leídos o todos).

## Interfaz 2

Menú lateral plegable (en el móvil, cajón deslizable) con pestañas propias para Astillero (militar, civil, industrial), Centro de defensa (por tipo), Munición y Dique; las lunas solo muestran lo que se puede hacer en ellas. La cabecera con la barra de recursos queda fija al desplazarse. Se quitó el registro del imperio; los nidos piratas muestran horas fijas en vez de un contador por segundo.

## Asedios, combate espacial y formaciones (save v12)

**Asedio por capas** (`resolveBattle` con `siege: true`, `SIEGE` en `combat/battle.ts`). Cada flota del defensor tiene una capa (`FleetInput.layer`): 0 flota defensora, 1 reserva, 2 órbita (minas, escudos planetarios, defensas orbitales), 3 superficie. El atacante solo apunta a la capa activa más baja; las defensas fijas disparan siempre que tengan alcance y la reserva móvil entra cuando cae su capa. Las primeras rondas son de aproximación (`APPROACH_STEPS`): primero solo largo alcance, después largo y medio. Las minas disparan una vez, cuando su capa pasa al frente. Si la flota defensora se desmoraliza y le queda helio-3 para el salto, huye (con persecución) y las defensas siguen sin moral. Cada ronda gasta helio-3 de maniobra (`COMBAT.fuelPerRound`); sin helio-3 no se puede huir y se rinde menos.

**Flota defensora** (`Planet.guard`, `setGuard`, `guardPreview` en `game/fleet.ts`): toda la flota, una selección o ninguna; % de munición que se repone del depósito al sonar la alarma, % de helio-3 en los tanques (lo que sobra vuelve), doctrina y formación. El resto de naves atracadas sigue una orden: quedarse atracadas (si cae todo, se pierde el 40–80 % en los astilleros), reserva, huir y volver (pagan el salto) o refugiarse en la luna con dique lunar.

**Objetivos del atacante** (`OBJECTIVES` en `data/pirates.ts`): saqueo (respeta los búnkeres por recurso), destruir defensas, bombardeo (daña edificios: rinden menos hasta repararlos con `repairBuilding`, un 25 % del coste) y destrucción total, solo contra nidos: el nido desaparece para siempre y otra banda más fuerte se instala en otro sistema. Las defensas derribadas pasan a `Planet.wrecked` y se reparan en el Centro de defensa por una parte de su coste. Nidos de cuatro clases (`NEST_TYPES`) y cinco niveles repartidos por la galaxia.

**Combate espacial.** Las batallas fuera de un planeta empiezan con una ronda de aproximación (`SPACE_APPROACH`). Los disparos ya no son al azar: cada arma pondera los blancos por idoneidad (`SUIT`: antiaéreas contra cazas, pesadas contra cascos grandes) y remata a los dañados (`focusDamaged`). Defensa de punto: las armas ligeras derriban misiles y torpedos antes del impacto. Las naves grandes sufren daño de subsistemas (motores, armas, escudos). Las naves de reparación (`nave_taller`, `proyector_escudos`, `nodriza_reparacion`) reparan casco y proyectan escudo cada ronda.

**Formaciones** (`data/formations.ts`): cada clase de casco (S, M, L, XL, apoyo) va en vanguardia (recibe ×1,6 y pega un 10 % más), línea o retaguardia (×0,35 mientras aguante lo de delante; sus armas de corto alcance no llegan). Cinco de serie editables y propias (`saveFormation`, `deleteFormation`), por misión y en la flota defensora. **Escaneos** (`game/intel.ts`, `scanAdvice`): resumen del enemigo por clase, fuego por alcance y familia, amenazas y recomendaciones, en espionajes, en incursiones en camino y en el compositor de misiones.

**Interfaz.** Pestaña Defensa planetaria (`web/src/defense.tsx`), editor modal de formaciones (`formations.tsx`) y visor de batalla animado ronda a ronda (`battleviewer.tsx`).

La versión 12 del guardado añade flota defensora, búnkeres, defensas derribadas, daño de edificios, clase de nido y los nidos repartidos.

## Hélix, bodegas y fichas (save v13)

**Hélix** (`data/goods.ts`, `FUEL`): el helio-3 deja de ser combustible y pasa a ser materia prima. La Planta de hélix (`planta_helix`) refina el helio-3 recién extraído (`HELIX.factor · N · 1,1^N` por hora, 1,25 de helio-3 por unidad) con un ritmo ajustable (`Planet.helixPct`, `setHelixPct`); `productionRates` devuelve `helix` y el helio-3 ya neto. Todas las naves queman hélix (`fuelStock`): misiones, flota defensora, huida del resto de la flota y lo que sobra al volver. Se comercia como un bien más (sustituye al antiguo combustible de salto).

**Bodegas** (`ITEM_VOLUME`, `holdOf`, `holdsOf`, `loadVolumes` en `game/fleet.ts`): cada cosa va en su bodega y ocupa un volumen. Bodega de carga (`cargo`): mena y materiales. Tanques de carga: hélix (ocupa 2). Pañol: munición (proyectil 2, misil 6, celda 2). Las naves de suministro y cisternas solo tienen tanques y pañol (de `logistics`); los transportes L y XL tienen además `holds` separados. El hélix del viaje que no cabe en los tanques propios ocupa los tanques de carga (`MissionPlan.free`). Los convoyes compran y las rutas cargan respetando cada bodega.

**Fichas** (`web/src/info.tsx`, `lore.ts`): el título de cada tarjeta (naves, defensas, edificios e investigaciones) abre una ventana con imagen, historia, estadísticas, armamento completo, eficacia por blanco y fortalezas y debilidades (`unitProfile` en `game/intel.ts`). La tarjeta muestra el armamento resumido y contra qué es buena. Las misiones se preparan en una ventana con las naves por tipo y clase y la carga por bodegas; las formaciones solo muestran las clases que tienes.

La versión 13 del guardado da la Planta de hélix al nivel del extractor, pasa la mitad del helio-3 guardado a hélix y convierte el combustible de salto en hélix.

## Baterías, depósito de hélix, logística y armas S/M/L (save v14)

- **Baterías** (`goods.bateria`, 25 de energía cada una): las fabrica la Planta de baterías (`planta_baterias`) con la energía que sobra y 4 de silicio, a un ritmo libre de 0 a 100 % (`Planet.batteryPct`, `setBatteryPct`), hasta el tope del Banco de baterías (`batteryCapacity`). Si falta energía se gastan (`batteryDrainRate`). Se comercian y viajan en la bodega general. `productionRates().batteries` da la carga (+) o el gasto (−) por hora. Vista web `energy.tsx` (pestaña "Energía y hélix").
- **Depósito de hélix** (`deposito_helix`, `helixCapacity` = capacidad de almacén): con el depósito lleno la Planta de hélix para.
- **Logística**: solo munición y hélix, sin víveres (se quitó la autonomía y `Mission.suppliedUntil`). Munición S/M/L (`nave_suministro`, `nave_suministro_media`, `nave_arsenal`), hélix S/M/L (`cisterna_ligera`, `cisterna`, `cisterna_pesada`) y mixtas L/XL (`nodriza_logistica`, `nodriza_flota`).
- **Armas**: "antiaérea" es un papel, no un arma. Las armas S siguen mejor (`SIZES[s].tracking`, `trackingOf`), las S de tiro directo son antiaéreas (`isAntiFighter`) y los cañones rotativos y láseres S hacen defensa de punto (`isPointDefense`). Familia `rotativo` en lugar de `antiaerea`. Cada variante lleva su propio armamento (`VARIANTS[].weapons`).
- **Flota atracada** (`fleetdock.tsx`): resumen de fuerza y naves por tipo y clase.

## Universo vivo (save v15)

- **Estado**: `GameState.world` (`data/world.ts`): sucesos (`WorldEvent`), mundos NPC (`NpcWorld`, agrupados en `NPC_GROUPS`, sin reputación ni diplomacia), oficiales capturados (`captives`). Se crea con `createWorld` (`data/worldgen.ts`).
- **Motor** (`game/world.ts`): `worldNextEvent`/`processWorldAt` dentro de `advance`, todo con semilla, así que corre igual sin conexión. Cada ~6 h de juego puede nacer un suceso (máx. 10 activos; los hostiles no salen los 3 primeros días de juego; la gran incursión no antes de 60). Tipos: convoyes mercantes, botín pirata, patrullas de la Vanguardia, mineros, mercader ambulante, colonos, reparación en el dique lunar, batallas cercanas, guerras entre bandas, pecios, bloqueo del mercado, señales de nido nuevo, jefe de élite, gran incursión.
- **Misiones**: objetivo `{ type: "suceso", eventId, side }` y misión nueva `escolta`. `eventRoles` dice qué papeles hay y hasta cuándo; `eventMissionArrives` une la flota al suceso. Las batallas solo de NPC se guardan en el suceso, no en Informes.
- **Piratas**: niebla de guerra (`PirateNest.seen`, `sensorRange`, señales), carteles «Se busca» (`wanted`), élite, rescate de oficiales, emboscadas a transportes y despliegues según la seguridad de la zona, y patrullas que salen al paso de las incursiones en zonas seguras.
- `NewGameOptions.livingWorld`: activo por defecto en el juego; en las pruebas (con `speed`) va apagado salvo que se pida.
- **Web**: `universe.tsx` (Piratas, Sucesos, Mundos vecinos, tráfico NPC en Movimientos); el grupo «Universo» del menú; marcadores y rutas NPC en el mapa de la Galaxia.

## Combate con blindaje, diplomacia y minería por cúmulos (PR #27–#31, save v16)

- **Combate** (`combat/battle.ts`): acierto con firma (`signature`), rastreo del arma (`trackingOf`) y evasión; 4 tipos de daño (cinético, térmico, EM, explosivo) contra escudos por tipo (`SHIELD_TYPES`) y blindaje con penetración (`armorFactor`, `penOf`). Defensa de punto, subsistemas de naves L/XL, moral y persecución.
- **Diplomacia** (`game/diplomacy.ts`): civilizaciones con carácter, embajada, trueques continuos, guerra y paz, ataques de civilizaciones (`Raid.civId`).
- **Minería** (`game/asteroids.ts`): cúmulos por sistema, prospección con sonda minera, prioridad de asteroides, menas cobre, titanita y neodimio.
- **Materiales en costes** (v16): placas de titanio, componentes e imanes en naves M+, munición especial e investigación avanzada.

## Cimientos para el multijugador (save v17)

- `GameState.homeId`: el planeta natal se guarda por id. `homePlanet(estado)` (alias `homeOf`) es la única forma de pedirlo; nada debe usar `planets[0]`.
- `GameState.player.id` (`PLAYER_ID`, "j1") y un dueño (`owner`) en cada `Planet`, `Mission` y `Route`. Hoy solo hay un jugador; el campo prepara el multijugador: lo que es de un imperio guarda su dueño y el universo (sistemas, nidos, mercados, sucesos) es compartido.
- Prueba de reloj: avanzar de golpe y a pasos debe dar el mismo estado (`test/save.test.ts`). Cualquier sistema nuevo que produzca o consuma tiene que respetarla.

## Reparto del universo entre jugadores (sin cambio de guardado)

- **Un jugador por sistema** (`data/universe.ts`): 50 natales por región en 8 galaxias, 2.000 en total; la galaxia 5 es neutral. `systemRole` dice para qué es cada sistema: de cada 100, 50 natales, 30 libres, 15 para mundos NPC y nidos y 5 de frontera (`systemSecurity` los hace sin ley).
- `natalSlots(semilla, galaxia)` da los planetas natales previstos. Solo depende de la semilla, así que todos los jugadores ven el mismo universo. `natalSystem` da a todos lo mismo: planeta de 163 casillas con una luna, un segundo mundo habitable con luna, a veces un tercero y tres asteroides grandes (sitio para varios puestos avanzados).
- `pickNatalSlot(semilla, ocupados, tirada)` elige el sitio de un jugador nuevo y llena las regiones de una en una. Con el universo lleno devuelve null. `createGame` acepta `taken`; quien reparta de verdad será el servidor (pista M).
- El natal de otro jugador y su luna no se colonizan (`natalReserved`); el resto de su sistema, sí.
- **Tierra de nadie** (`NEUTRAL`, `inNeutralZone`): en la galaxia 5 los asteroides llevan 2,5 veces más mena y más rara, los sucesos dan el doble (`enrich`), los convoyes sufren el doble de emboscadas y tus defensores pueden emboscar sin Sensores 4. Vale también para las partidas de antes, salvo si su capital está allí.
- **Conquistar puestos** de otros jugadores es una regla acordada con AD que necesita el servidor compartido: todavía no está en el motor.
- **Partidas de antes:** su natal salió al azar (`legacyHome`). `isNatalHome` las distingue sin tocar el guardado y conservan sus sistemas, su seguridad y su mena fuera de la galaxia 5.
- `web/src/galaxy/universe-map.tsx`: el Mapa del universo, desde el botón «Universo» de la Galaxia.

## Galaxia 3D táctica (U2, sin cambio de guardado)

- `packages/web/src/galaxy.tsx`: la pestaña. Escenario a pantalla completa, barra flotante (región, buscador, casa, cámara 3D o cenital, calidad, filtros) y el panel de cristal del sistema (en móvil, cajón que sube desde abajo).
- `galaxy/scene.tsx`: la escena con three + React Three Fiber (drei, postprocessing). Se carga aparte con `React.lazy` y solo al abrir la Galaxia. Plano eclíptico con anillos desde el planeta natal, líneas verticales al plano, Bloom en calidad alta, nebulosa con paralaje y arcos animados de vuelos.
- `galaxy/model.ts`: cálculos puros (marcas, vuelos visibles, filtros, buscador, calidad). Las incursiones salen de `visibleRaids` (Sensores): lo que no ves no se dibuja. Pruebas en `packages/web/test/galaxia3d.test.ts`.
- Interior de un sistema (doble clic, tocar el sistema ya elegido o «Entrar al sistema»): `galaxy/system-view.ts` (puro) coloca estrella, órbitas, cuerpos, cúmulos, nidos y sucesos, y cuelga de cada uno lo que tiene cerca (flota atracada, incursión, bloqueo, escombros); `system-scene.tsx` lo dibuja, `system-ui.tsx` pone las etiquetas. Sin explorar solo se ve lo que ya conoces. Pruebas en `packages/web/test/vista-sistema.test.ts`.
- La región no dibuja iconos de lo tuyo (`regionIcons`): solo el número de naves en la etiqueta del sistema (`ownShips`). `scene-kit.tsx` y `scene-rig.tsx` son las piezas y la cámara que comparten las dos vistas.
- Naves 3D: `galaxy/ships.ts` (puro) decide con qué modelos se dibuja cada flota (`formation`: manda la clase más grande y los cazas van a los lados; convoyes y mineras con cargueros; piratas con su crucero; si no se sabe qué naves van, siempre la misma escuadra). `galaxy/ship-model.tsx` los carga una sola vez (GLB en `web/src/modelos/`) y dibuja escuadras, la estación de los puestos y los restos de batalla. Para añadir una nave: `tools/modelos/convertir.py` la aligera (OBJ a GLB), se añade su id en `ships.ts` y su archivo en `ship-model.tsx`.
- Colores de bando en todo el mapa (`SIDE_COLORS` y `.s-<bando>` en el CSS): azul lo tuyo, verde aliados, naranja piratas, rojo otros jugadores y civilizaciones enemigas. Lo elegido se marca en blanco.
- Etiqueta de cada sistema en la región: `systemBadges` (objects.ts) suma flotas por bando, ataques, bloqueos y escombros; `SystemBadges` (system-ui.tsx) los pinta. Bajo la estrella solo quedan puestos, nidos, señales, mundos, sucesos y batallas.
- `galaxy/map2d.tsx`: el mapa 2D de antes, de respaldo si el navegador no tiene WebGL o la escena falla.
- Calidad: automática (ligera en móvil o equipos con ≤ 4 núcleos), se baja sola si los FPS caen y el jugador puede elegirla (se guarda en `nova-command/galaxia-calidad`).

## Terreno en todas las batallas (Fase 2, save v19)

- `game/terrain.ts`: terreno del asedio a un cuerpo (`siegeTerrainAt`): estrella azul o blanca → estrella; cinturón en el sistema o luna grande → asteroides; gigante gaseoso o seguridad baja / sin ley → nebulosa; el resto → abierto. Determinista con la semilla.
- Postura orbital (`PlanetGuard.orbitalPosture`, pestaña Defensa planetaria): alta fuerza espacio abierto y el salto de huida cuesta un 40 % menos de hélix; media deja el natural; baja busca cobertura (asteroides o nebulosa), pero huir cuesta un 50 % más y caen un 50 % más de satélites solares. Se elige con Sensores 1 o un oficial en el planeta.
- Intercepciones, emboscadas a convoyes y batallas de sucesos: `spaceTerrain` / `interceptTerrain` según la seguridad (alta 70/20/10, baja 40/35/25, sin ley 20/40/40: abierto / nebulosa / asteroides).
- Armas (`combat/battle.ts`): en asteroides las armas L y los torpedos aciertan un 15 % menos y como mucho 1 nave XL por cada 15 puntos de frente; en nebulosa misiles y torpedos recuperan la mitad de la penalización; cerca de una estrella las celdas se gastan un 20 % más.
- La emboscada (doctrina Emboscada en terreno que lo permite) de tus defensores e interceptores necesita Sensores 4 (`canAmbush`). Los rasgos de oficial siguen siendo descriptivos.
- El terreno sale en el aviso de incursión con Sensores 4+ (`raidTerrain`), en el informe (`BattleResult.terrainId`, `SiegeReport.posture`) y en el visor de batalla.
- Migración v18 → v19: postura media en todas las defensas.

## Vista general de sistemas (estilo EVE, sin cambio de guardado)

- `packages/web/src/galaxy/overview.ts` (puro, con pruebas en `packages/web/test/vista-general.test.ts`): una fila por sistema con estado (explorado, sonda en camino, sin explorar), distancia, planetas y lunas, planetas libres, mejor habitabilidad libre, mayor bonificación, terreno, cúmulos de asteroides y marcas (nido, señal, mundo NPC, suceso, tuyo). Lo que solo se sabe tras explorar vale `null` sin explorar.
- `galaxy/overview-ui.tsx`: tabla con pestañas (Todos, Sin explorar, Explorados, Colonizables, Asteroides, Piratas y sucesos, Míos), columnas que se ordenan, alcance región o galaxia entera y botón «Sonda» por fila. Tocar una fila vuela al sistema y abre su panel. En escritorio va a la izquierda; en móvil es una hoja inferior que se pliega. La preferencia abierta/plegada se guarda en `localStorage` (`nova-command/galaxia-lista`).
- El mapa 3D gana el filtro «Sin explorar».

## Mapa táctico: cúmulos estelares, estados y objetos (sin cambio de guardado)

- Jerarquía: galaxia → región → **cúmulo estelar** (la «constelación» del motor, 10 sistemas) → sistema. `packages/web/src/galaxy/layout.ts` (puro) reparte la región solo para dibujarla: separa los discos de los cúmulos (`CLUSTER_MARGIN`) y deja una distancia mínima entre estrellas (`MIN_STAR_GAP`), también vista desde arriba. No cambia coordenadas, distancias ni tiempos de vuelo. `clusterLinks` une cada cúmulo con su árbol más corto.
- Selector de cúmulo: el mapa muestra solo ese cúmulo, la cámara lo encuadra y la Vista general se filtra.
- `galaxy/objects.ts` (puro): lo que vive en el mapa con su bando (`propio`, `jugador`, `aliado`, `enemigo`, `pirata`, `neutral`). Incluye flotas atracadas, mineras y en órbita, nidos, señales, mundos NPC y sucesos. Lo que no es del jugador local sale como `jugador`, preparado para el multijugador. `dangerSystems` marca peligro (nido, suceso enemigo o incursión detectada).
- Estrella: núcleo del color espectral y halo aditivo, con tamaño aparente acotado según la distancia a la cámara. El Bloom es sutil (umbral 0,92, intensidad 0,42). Anillos de estado:
  - Explorado: fino, con arco dorado si hay asteroides.
  - Natal o colonia: doble cian o verde.
  - Otro jugador: doble violeta.
  - Peligro: segmentos rojo y ámbar que giran.
- Iconos y puntos de vuelo se pueden tocar y abren `galaxy/mapcard.tsx`. «Detalle» abre `FleetModal`.
- Nombres con nivel de detalle: siempre los de natal, colonias, el elegido y los sistemas con flotas o vuelos. Los demás salen al acercar la cámara, cerca del foco; muy cerca se añade el resumen «5p · 9l · ☄ · h69».
- No hay sistemas binarios en el motor, así que no se dibujan.

## Industria: cadenas de producción (Fase 3, save v21)

- `data/chains.ts`: 6 bienes intermedios (`INTERMEDIATE_GOODS` en `data/goods.ts`) y 4 plantas por niveles (Fundición, Planta electromagnética, Laminadora, Fábrica de componentes). Cada planta tiene líneas (`CHAIN_LINES`) con su ritmo 0–100 % en `Planet.industry.lines`; el nivel acelera todas y cada línea encendida gasta energía (`plantEnergyShare`).
- Merma por línea (`lineLoss`): base 6–12 %, −0,5 % por nivel de sus tecnologías, mínimo 4 %. `metalurgia` (y Sobrecarga en nivel 2) y `nano_fabricacion` (líneas `n_*` que saltan una etapa con energía ×3 y créditos por tanda, contados en `creditRates`).
- Motor de flujos (`industryFlows` en `game/industry.ts`): cada tramo de `advance` calcula ritmos constantes para extractor de raros, Refinería (solo hélix), Planta de hélix, líneas y Sobrecarga. Cada línea tiene un freno por bien: un bien vacío reparte lo que llega entre sus consumidores y un almacén lleno frena a sus productores; los frenos se recalculan hasta que no cambian. `productionRates` (con `state` en el contexto) devuelve `industry` y descuenta de `perHour` lo que gasta. `industryNextEvent` hace suceso cuando un bien se agota o se llena, así que de golpe = a pasos (prueba en `test/industria.test.ts`).
- La Planta de baterías gasta celdas brutas y, sin ellas, silicio. El Arsenal (`fabrica_municion`) pide intermedios para la munición especial (`AMMO_MATERIALS`).
- Migración v20 → v21: si había Refinería de nivel N, las 4 plantas reciben nivel N y la receta antigua pasa a sus líneas (`REFINERY_TO_LINES`); la Refinería se queda con el hélix.
- Web: pantalla `industry-ui.tsx` (menú del asentamiento → Industria) con el diagrama de la cadena y las líneas.

## Almacenes por categoría, Bóveda y Cargador de celdas (Fase 4, save v22)

- **Almacenes por categoría** (`STORE_CATS` en `data/goods.ts`): menas (`almacen_menas`), intermedios (`almacen_intermedios`), refinados (`almacen_refinados`) y combustible (el Almacén de hélix de siempre). El tope es para toda la categoría (`storeCapacity`, `storeUsed`, `storeRoom`, `storeFull`; `goodsCapacity` devuelve el de la categoría del bien). Baterías (Banco) y munición (depósito) siguen en su sitio. Los tres almacenes de bienes comparten casilla (`PLOT_GROUPS` en `game/economy.ts`, igual que el Arsenal con su Cargador).
- **Industria**: `industryFlows` añade frenos por categoría (`cat:menas`…): con la categoría llena, todos sus productores bajan a lo que la cadena gasta de ella. `applyIndustry` no deja crecer una categoría por encima del tope y `industryNextEvent` hace suceso cuando se llena. Con el Almacén de menas lleno, `planMission` no deja salir mineros a un cúmulo.
- **Bóveda** (`boveda`, `game/vault.ts`): capacidad `VAULT.factor · N · 1,1^N` repartida por categoría (`Planet.vault.shares`, por defecto 30/25/25/20) entre refinados, intermedios, menas y energía (hélix y baterías). El saqueo (`RAID_GOODS`, ahora todos los bienes) solo ve `exposedGood`; el informe guarda `siege.vaulted`. La reserva de munición defensiva (`vault.ammoReserve`, 0–50 %) aparta cargas del depósito: `depotFree` / `freeStock` las esconden a flotas, naves nuevas, mercado, transportes y fabricación de munición especial; las defensas sí las gastan.
- **Cargador de celdas** (`cargador_celdas`, `CELL_CHARGER`): las celdas de energía ya no gastan baterías. La armería del planeta y el Cargador las cargan con la energía que sobra (`energyBalance().cells`, nunca crea déficit), con ritmo `Planet.cellPct`; `cellFullAt` es suceso de `advance`. Las baterías se cargan con lo que queda.
- **Munición especial a partir de la básica**: cada lote (`AmmoRecipe.base`) transforma `AMMO_LOT` cargas de su línea (proyectiles, misiles o celdas) más sus intermedios (`ammoLotGoods`); su coste en recursos descuenta lo que valen esas cargas, así el total no cambia.
- Migración v21 → v22: `almacen_bienes` → los tres almacenes al mismo nivel (cola y daño incluidos); `cargador_celdas` = nivel del Arsenal. Nada guardado se pierde aunque supere el tope.
- Web: `storage-ui.tsx` (barras por categoría, indicador de la cabecera y panel de la Bóveda); en Industria, cada línea muestra sus insumos (tienes, pide/h, dura) y las tandas que salen; Energía muestra el Cargador de celdas.

## Combate 8A: guerra electrónica, órdenes de fuego y papeles entre flotas (Fase 8, save v28)

- **Guerra electrónica** (`ShipClass.ewar`, variantes `fragata_faro` (Púlsar) pintado, `fragata_cerrojo` (Horizonte) inhibidor, `destructor_bruma` (Eclipse) interferencia, `destructor_red` (Singularidad) red e interdictor; tecnología `guerra_electronica`). La cobertura escala con el volumen: `ewarReach` = 1 − e^(−potencia/puntos del grupo) y la intensidad sube con la potencia (`COMBAT.ewar.minIntensity`): una nave ya cubre algo, nunca toda una flota grande, y contra una flota pequeña sí llega a todas. Se centra en el grupo de la orden de fuego (`inOrderGroup`). La tecnología suma potencia (`bonus.ewar`) y resistencia (`bonus.eccm`, máx. 40 %).
- **Orden de fuego** (`FireOrder`: equilibrado, concentrado, cazar_escoltas, atacar_logistica) por flota (`FleetInput.fireOrder`, `Mission.fireOrder`, `FleetGroup.fireOrder`, `PlanetGuard.fireOrder`). Concentrar remata dañados y deja huecos: las demás amenazas siguen libres.
- **Papel entre flotas** (`FleetStance`: asaltar, proteger con `protects`, flanquear desde la ronda 2 si es tan rápida como el enemigo). `teamFleets` en `game/fleet.ts`. Nave insignia: moral y puntería; si cae, la flota pierde moral (`flagshipLostRound`).
- **Fin de la bola de capitales**: antiaéreo de capitales recortado, torpedo ligero en el caza bombardero, cazas sin ocupar frente en asteroides (`COMBAT.fighterFrontage`), monocultivo penalizado (`COMBAT.mono`). Criterio: `tools/sim/fase8-bola.ts`.
- **Escombros con bienes**: `BattleResult.debrisGoods` (15 % de placas, componentes e imanes de los cascos), en `Planet.debrisGoods` / `PirateNest.debrisGoods` y pecios; `recycle` los sube a las bodegas.
- **Botines**: `scaleLoot` en `game/world.ts`: el botín crece con √(crecimiento del valor) y los convoyes de botín pirata llenan el 50–85 % de sus bodegas (`LOOT_FILL`).
- **Informe**: razones y momentos de guerra electrónica, insignia y flanqueo; aporte por flota (`SideResult.fleetStats`).
- Migración v27 → v28: `research.guerra_electronica = 0`.

## Fuerzas de tarea y tres tipos de fragata y destructor (Fase 8B, save v29)

- **Tipos**: `SHIP_FAMILIES` en `data/ships.ts`. Fragatas: Escolta (`fragata_escolta`, base de combate, la de entrada en astillero pequeño 1), Púlsar y Horizonte (variantes de la Escolta). Destructores: Escolta (`destructor`, rediseñado: caza fragatas y destructores, torpedo contra cruceros, poca antiaérea), Eclipse y Singularidad. Los ids internos de las de guerra electrónica no cambian (`fragata_faro`…).
- **Retirados** (`ShipClass.retired`, fuera de `PRODUCTION`): `fragata`, Lince, Muralla, Zorro, Lebrel, Daga, Broquel. Se conservan para leer informes viejos.
- **Migración v28 → v29** (`redistributeRetired` en `game/save.ts`): en lo tuyo (`planets`, `missions`, `fleetGroups`, `routes`) cada grupo de naves retiradas (y los destructores de antes) se reparte a partes iguales entre los tres tipos (lo que sobra, primero al de combate); dañadas por turnos; insignias y colas al de combate; tripulaciones heredan el mejor nivel. En lo ajeno (piratas, mundos, sucesos) todo va al de combate. Los informes no se tocan.
- **Fuerzas de tarea** (`game/fleet.ts`): `sendTaskForce(state, kind, target, launches, now, mode)` con flotas de varios asentamientos. Modos `TASK_FORCE_MODES`: convoy (salen ya, llegan con la más lenta, `Mission.convoy`: tras la batalla `shareConvoyFuel` reparte el hélix), sincronizada (`state.taskForces`: la flota que tarda menos espera atracada y sale a su hora en `launchTaskForceFleets`; si no quedan naves, informe), paralelo. `sendFleets` es un atajo de un solo planeta.
- **Refuerzo**: `reinforceAttack(state, missionId, launches, now)`: afloja si llega antes; si llega después pero dentro de `TASK_FORCE.windowMs` (2 min), entra igual; si no, no sale.
- **Ataque conjunto contra cualquier objetivo**: `jointPartners` (mismo `jointId` y `targetKey`, dentro de la ventana, de cualquier planeta) en nidos, mundos NPC (`attackWorld`), intercepciones y asaltos de sucesos; `closeTeam` devuelve a casa a las compañeras. `fight()` traduce «proteger a» entre misiones.
- Web: envío con modos, «Sumar flota de otro planeta» (flotas organizadas), botón Reforzar en la ficha de una flota que va a atacar y flotas en espera en Movimientos (con «No salir»).

## Centros principales y sus cargueros (save v36)

- **Centro principal** (`data/centers.ts`): `centro_colonial` en colonias, `base_lunar` en lunas y `centro_avanzada` en puestos. Es lo primero y lo único que se puede construir; no ocupa casilla y se paga con lo que trae la nave que funda (`CENTER_SUPPLIES`), que deja un resto para las primeras minas; su reactor da energía para ellas. `CENTER_TIER` dice con qué nivel del centro se abre cada edificio. La luna tiene 3 casillas por nivel de `base_lunar`. La capital no tiene centro: manda el Alto Mando.
- **Menú** (`tabLock` en `web/src/nav.tsx`): fuera de la capital, cada sección se abre con su edificio; cerrada, dice cuál falta. Si ya hay naves o defensas, se pueden manejar siempre.
- **Envíos automáticos** (`game/centers.ts`): son una `Route` con `center`, sin Comercio, sin contar en el límite de rutas y con el hélix a cargo del centro. Los cargueros (`centerFleet(nivel)`) no están en `Planet.ships`: `Mission.center` apunta los prestados y `settleCenterShips` los devuelve al aterrizar o los da por perdidos; se repone uno cada 6 h de partida. De serie: cada 4 h reales, reserva del 30 % de cada almacén, todo menos baterías. También por cantidad reunida.
- **Asaltos**: el riesgo por viaje (`convoyRiskParts`) suma nidos cercanos, seguridad y civilizaciones en guerra; la escolta lo baja y combate. La fuerza asaltante crece con la carga. Si gana, roba el 60 % de la carga y captura la mitad de los cargueros.
- **Migración v35 → v36**: los asentamientos con edificios reciben gratis el centro al nivel que necesitan; las lunas vacías, los suministros para levantarlo.

## Próximas fases

El plan de actualización por fases (sensores, terreno, cadenas de producción, almacenes, capital, lunas, rutas, combate por roles, bloqueo, interfaz y multijugador) vive fuera del repositorio, en el documento de plan del proyecto.

### Hélix, almacén de bienes y botín detallado (save v15)

- **Fuentes de hélix**: Planta de hélix (`HELIX.factor` 16) con `Planet.helixFromStock` para refinar también el helio-3 del tanque (gasto neto negativo en `perHour.helio3`; `advance` programa el suceso de tanque vacío); investigación `catalisis_helix` (`helixRatio`, `helixPlantCap`); receta `helix` en la Refinería (1,5 helio-3); minería en gigantes gaseosos (`MINING.mixGas`); convoyes cisterna (`TANKER`, `WorldEvent.tanker`, `rewardGoods` pagado en el planeta de la escolta); el mercader suele traer hélix.
- **Almacén de bienes** (`almacen_bienes`): tope por bien para `STORED_GOODS` (`goodsCapacity`); la industria deja de producir con el tope lleno. Lo que llega en flotas se guarda aunque se pase. `deserialize` rellena con 0 los edificios nuevos.
- **Informes**: `salvage` (lo que subió), `salvageFound` (todo lo que había), `stolen` (recursos y bienes que te robaron), `received` (pago en bienes). Un saqueo pirata también se lleva hélix, baterías y bienes (`RAID_GOODS`); al rechazar una incursión se recupera lo de los restos en el planeta.

### Fase 8C: pizarra táctica

- `packages/web/src/tactical.ts` (puro, pruebas en `packages/web/test/pizarra-tactica.test.ts`): `buildBoard(flotas, enemigo)` arma la pizarra del envío de un ataque. El objetivo se divide en grupos (cazas, escoltas y guerra electrónica, capitales, logística, defensas); cada flota apunta al grupo de su orden de fuego y su guerra electrónica al mismo, con la cobertura estimada con `ewarReach` y los grupos de `inOrderGroup` del motor. Enlaces de escolta (parte desviada con `COMBAT.protect`) y de flanqueo, y avisos: interferencia/inhibidor/pintado enemigos, flanqueo imposible por velocidad, capitales sin escoltas antiaéreas contra cazas, logística sin proteger, órdenes sin blanco y guerra electrónica repartida.
- `packages/web/src/tactical-board.tsx`: dibujo SVG (dos columnas; en pantallas estrechas, versión compacta). Tocar una flota abre sus órdenes (fuego y papel) y las cambia en el envío; las flotas ya en camino de un refuerzo salen fijas.
