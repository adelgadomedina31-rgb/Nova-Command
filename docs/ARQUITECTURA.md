# Arquitectura

## Principios

1. **El motor no sabe nada de pantallas.** `packages/engine` es TypeScript puro, sin DOM ni red. La interfaz (React + Three.js, fase 1 en adelante) solo lee el estado y envía órdenes. Así el mismo motor sirve en el navegador, en la app (PWA o Capacitor) y, cuando llegue el multijugador, en un servidor que tenga la última palabra.
2. **Determinista.** Toda la aleatoriedad pasa por `createRng(semilla)`. Una batalla o una partida con la misma semilla da siempre el mismo resultado: sirve para pruebas, repeticiones y para que el servidor pueda verificar.
3. **Reloj real.** No hay pausa ni turnos. `advance(estado, ahora)` integra la partida por tramos entre sucesos (fin de una obra, reservas agotadas), así que da lo mismo llamarla cada segundo que una vez tras días sin conexión. La velocidad (x1, x2, x5) se fija al crear la partida.
4. **Datos separados de las reglas.** Los valores de equilibrio están en `src/data/` y en la constante `COMBAT`, para ajustarlos con los simuladores sin tocar la lógica.

## Módulos

| Módulo | Qué hace |
|---|---|
| `rng.ts` | Generador con semilla (mulberry32). |
| `experience.ts` | Niveles con 6 estrellas, curva de XP, rangos de oficial, tope de la academia. |
| `data/ships.ts` | Clases de nave de la fase 0 con puntos de tamaño, armas, escudos y costes. |
| `data/damage.ts` | Tipos de daño, escudos, blindaje y munición. |
| `data/terrain.ts` | Terrenos (frente en puntos, cobertura) y matriz de doctrinas. |
| `data/buildings.ts` | Edificios de la economía básica. |
| `combat/battle.ts` | Resolución de batallas y simulación Monte Carlo. |
| `game/state.ts` | Estado de la partida e inicio igual para todos. |
| `game/economy.ts` | Producción, energía, almacenes, cola de construcción y `advance`. |
| `game/save.ts` | Guardado con versión de formato, migraciones y adaptadores de almacenamiento. |
| `ai/economyBot.ts` | Bot que juega la economía sin pantallas. |

## Combate

Rondas al estilo OGame (hasta 6). En cada ronda:

1. Los escudos se recargan al máximo.
2. Cada flota calcula su multiplicador: bono del comandante (1 + 0,04 · nivel), cohesión (si supera el límite de mando 8 + 6 · nivel, lo que sobra rinde al 40 %), doctrina contra la doctrina enemiga y golpe inicial ×1,5 si embosca en terreno que lo permite.
3. Solo combaten las naves que caben en el frente del terreno (en puntos de tamaño). Las naves de apoyo quedan en retaguardia hasta que su bando pierde la mitad de sus puntos.
4. Disparos simultáneos: precisión por experiencia de piloto contra piloto, cobertura del defensor, daño por tipo contra escudo y blindaje, munición, rebote si el disparo no llega al 1 % del escudo, disparo encadenado.
5. Las naves con casco a 0 se destruyen; por debajo del 20 % quedan inutilizadas.
6. La moral baja según las pérdidas (menos con pilotos veteranos) y 5 puntos más si se pierde más del doble que el enemigo. Por debajo de 25 el bando se retira, y la persecución le cuesta naves (más si están dañadas o son lentas, menos con buen comandante).

Los escombros son el 30 % del coste de lo destruido. Los supervivientes dañados salen en `damaged` para pasar por el astillero.

## Guardado

`serialize` / `deserialize` convierten la partida a JSON con `schemaVersion`. Cada cambio de formato sube la versión y añade una migración. Dónde se guarda lo decide un `StorageAdapter`: `MemoryStorage` en las pruebas; IndexedDB en el navegador y el almacenamiento nativo en la app llegarán con la interfaz. `loadGame` pone la partida al día con la hora actual.

## Próximas fases

La interfaz, la galaxia en 3D, astilleros, investigación y el resto de sistemas siguen el plan por fases del documento de diseño.
