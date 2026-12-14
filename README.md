# Nova Command

Juego de estrategia espacial en un universo eterno: construcción y gestión de recursos al estilo OGame, con la economía, los mercados regionales y la conquista de EVE. Primero para un jugador contra la IA, en el navegador; más adelante como app y con multijugador.

> Estado: **fase 4, ejército con calidad**. Academia espacial con oficiales (nivel 1 a 10 con estrellas) que mandan las flotas, tripulaciones que suben de Recluta a As, munición especial de la Fábrica de munición, doctrinas al atacar, destructores, cruceros, cruceros pesados, cruceros de batalla, acorazados y bombarderos de línea con sus variantes, Astillero orbital y 21 defensas nuevas. La partida se puede seguir en varios dispositivos. Sigue todo lo de las fases 1 a 3. Además: menú lateral plegable, barra de recursos fija y diseño para móvil; requisitos completos en cada tarjeta; minería con naves mineras; depósito de munición básica; lunas con Dique lunar para atracar, repostar y reparar; escudos, warp y salto hiperespacial; informes con papelera.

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

Más detalles en [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md). Para retomar el proyecto (accesos, cómo publicar, todas las mecánicas y los problemas conocidos), lee [docs/TRASPASO.md](docs/TRASPASO.md).
