# Nova Command

Juego de estrategia espacial en un universo eterno: construcción y gestión de recursos al estilo OGame, con la economía, los mercados regionales y la conquista de EVE. Primero para un jugador contra la IA, en el navegador; más adelante como app y con multijugador.

> Estado: **centros principales de lunas, colonias y puestos**: cada lugar empieza por su centro, que abre el resto de edificios y del menú y envía solo lo que sobra a la capital con cargueros propios (se pueden escoltar y asaltar). Antes: **fase 10, interfaz y experiencia de juego**. Cabecera de recursos en dos niveles (flujo por hora, tope, lo protegido y avisos de color), selector de mundos con su bioma, barra de navegación fija en el móvil, botones rápidos +1/+10/50 %/MÁX, visor de batalla ronda a ronda con el terreno y el desglose de daño, «Simular combate» antes de atacar y un asistente de misiones (cisternas, cazas a bordo, munición óptima y plantillas). Antes: industria, almacenes y Bóveda, capital y eras del Alto Mando, lunas, rutas logísticas, guerra electrónica, fuerzas de tarea, escuadrones, bloqueos orbitales e IA adaptativa.

**Jugar en la web:** https://adelgadomedina31-rgb.github.io/Nova-Command/ (se publica sola con cada cambio en main).

## Requisitos

- Node.js 22 o superior

## Empezar

```bash
npm install
npm run dev            # el juego en http://localhost:5173
npm run build          # versión para publicar (packages/web/dist)
npm test               # pruebas del motor
npm run typecheck      # comprobación de tipos
npm run sim:combate    # simulador de batallas (Monte Carlo, 500 por escenario)
npm run sim:economia   # simulador de economía (60 días con el bot)
npm run sim:campana    # bot de campaña: cazas, defensas, piratas, colonia y puesto avanzado (14 días)
npm run sim:piratas    # cada cuánto atacan los piratas tus mundos (25 días reales)
```

Opciones de los simuladores:

```bash
npm run sim:combate -- 2000                        # 2000 batallas por escenario
npm run sim:combate -- 1 veteranos_asteroides      # una batalla, ronda a ronda
npm run sim:economia -- 30 1                       # 30 días a velocidad x1 (el universo va a x8)
```

## Estructura

```
packages/engine/      Motor de reglas en TypeScript puro (sin pantallas)
  src/data/           Datos de equilibrio: naves, daño, terrenos, edificios, investigación
  src/combat/         Resolución de batallas
  src/game/           Estado de la partida, economía con reloj real y guardado
  src/ai/             Bots (por ahora, el económico)
  test/               Pruebas (vitest)
packages/web/         El juego en el navegador (React + Vite), preparado para pasar a app
tools/sim/            Simuladores de línea de comandos
docs/                 Arquitectura y notas técnicas
```

Más detalles en [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md).
