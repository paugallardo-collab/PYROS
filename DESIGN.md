# DESIGN.md · Sistema visual de PYROS

Este documento describe lo que el código ya aplica. La fuente única de color y movimiento es `src/frontend/tokens.css`. Las hojas `src/frontend/console.css` y `src/sim-engine/simulation.css` solo usan `var(--…)`, y una prueba lo comprueba. El contraste se verifica con `node scripts/auditar-contraste.mjs`. En v2 se revisó con las skills Impeccable (piso de calidad) y emil (movimiento).

## Principios

1. **El origen del dato antes que la estética.** Todo bloque de contenido lleva su etiqueta de origen (`EvidenceTag`): `DATO PUBLICADO`, `RESULTADO DEL MODELO`, `RANKING`, `INTERPRETACIÓN DE IA` o `SUPUESTO`. La etiqueta es texto y el color solo la refuerza.
2. **Instrumento científico, no panel administrativo.** Paneles con borde fino, tipografía condensada para los títulos y pantallas oscuras para lo que se mide.
   - El tema oscuro (grafito) es la identidad de v1.
   - El claro es papel de laboratorio, útil con proyector en una sala iluminada.
3. **Las unidades siempre a la vista.** Cada valor muestra su unidad original. Los controles exponen la unidad también al lector de pantalla (`aria-valuetext`).
4. **Honestidad sobre el modelo.** Avisos permanentes:
   - «Modelo educativo simplificado; no predice incendios reales»;
   - el ranking es similitud, no riesgo;
   - el laboratorio 3D declara su modo.

## Temas (RF-28)

- **Cómo se resuelve el tema.** Cada token es `light-dark(claro, oscuro)`.
  - Sin preferencia guardada, manda `prefers-color-scheme`.
  - El panel **Preferencias** (botón de controles deslizantes en la barra, popover nativo) fija `data-theme` en `<html>` y lo guarda en `localStorage` (`pyros-tema`). El valor se valida al leerlo.
  - `main.tsx` aplica el tema guardado antes del primer render.
- **Pantallas de instrumento.** Las cámaras 2D, la escena 3D y la foto NASA del inicio son oscuras en ambos temas (`color-scheme: dark` local): muestran emisión de luz sobre negro, como el monitor de un ensayo. Dentro de ellas, los tokens resuelven su valor oscuro.
- **Superficies del navegador.** La selección, el cursor de texto, la barra de desplazamiento y `accent-color` de los controles nativos salen de los tokens.

## Tokens (`src/frontend/tokens.css`)

**Proporción 60-30-10.**

| Peso | Papel | Tokens principales | Oscuro | Claro |
|---|---|---|---|---|
| 60 | Neutros: página, paneles, líneas y texto | `--page`, `--panel`, `--panel-alt`, `--line`, `--ink`, `--sub` | `#101215`, `#191c20`, `#1f2227`, `#363a40`, `#f5f4ee`, `#b3b8be` | `#f3f1eb`, `#fbfaf6`, `#f0ede6`, `#cbc6bb`, `#16181b`, `#4f545b` |
| 30 | Secundarios fríos: canal B, enlaces, foco, estado correcto y etiquetas | `--b`, `--link`, `--focus`, `--green`, `--violet`, `--warn` | `#80cced`, `#a5e0f4`, `#80cced`, `#9bd8b5`, `#d7b8ff`, `#f0d27a` | `#18668c`, `#165d7e`, `#18668c`, `#216c47`, `#6a3fb0`, `#755600` |
| 10 | Acento cálido: marca, canal A, acción principal y atención | `--a`, `--accent`, `--accent-ink`, `--danger-ink` | `#ff9464`, `#ff834c`, `#ffb48f`, `#ffb3a3` | `#ad4018`, `#b8481a`, `#953811`, `#a02a19` |

**Otros tokens.**
- **Neutros de apoyo:** `--bar`, `--sunken` (campos), `--raised` (botón discreto), `--hover`, `--thead`, `--line-soft`, `--line-strong` (borde de campo, ≥ 3:1), `--ink-2` (prosa), `--muted` e `--ink-warm` (énfasis del titular).
- **Fijos en ambos temas:** `--screen`, `--screen-3d`, `--screen-ink`, `--screen-sub`, `--screen-grid`, `--gravity` (vector g de la escena 3D), `--flow` (vector de flujo), `--screen-panel` (paneles del HUD del laboratorio 3D, RF-31), `--logo` y los colores de Pyro.
- **Movimiento:** `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)` para entradas y `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)` para movimiento en pantalla.

**Etiquetas de origen:**

| Etiqueta | Token |
|---|---|
| `DATO PUBLICADO` | `--green` |
| `RESULTADO DEL MODELO` | `--accent-ink` |
| `RANKING` | `--b` |
| `INTERPRETACIÓN DE IA` | `--violet` |
| `SUPUESTO` | `--warn` |

**Tipografía:**

| Token | Familia | Uso |
|---|---|---|
| `--display` | Barlow Semi Condensed 600 (OFL, `public/fonts/`) | Titulares |
| `--body` | Inter, con Segoe UI o Arial como respaldo | Texto |
| `--mono` | IBM Plex Mono | Valores, ID y etiquetas |

**Radios:** 6 px en paneles y filas, 4–5 px en botones y etiquetas, 2 px en marcas pequeñas.

## Tipografía y tamaños

- Ningún texto visible baja de **11 px**; un E2E lo comprueba en el laboratorio.
- Valores numéricos en `--mono` con `tabular-nums`.
- Titulares con `clamp()` para escalar entre tablet y escritorio.

## Componentes

| Componente | Archivo | Notas |
|---|---|---|
| Barra de navegación (7 módulos) | `App.tsx` | `aria-current="page"`, subrayado de acento. Se desplaza en horizontal si no cabe; nunca desborda a 1024 px. |
| Preferencias | `Preferences.tsx` | Popover nativo con `role="dialog"`. Tema (sistema, claro, oscuro) y Pyro (mostrar, voz, sin animación). |
| Pyro | `Pyro.tsx` | Llama astronauta plana (SVG propio): traje blanco, casco de vidrio frío y llama con los colores de la marca. Ver abajo. |
| `EvidenceTag` | `EvidenceTag.tsx` | Texto en mayúsculas mono, borde `currentColor`, atributo `data-evidence` |
| Tabla comparativa A/B | `App.tsx` (`Results`) | Columna «Comparación» con relación textual |
| Tabla de varias corridas | `ExplorerView.tsx` | Celda «no reportado» en cursiva, enlace «fuente ↗», avisos en `--warn` |
| Fila de ranking | `RankingView.tsx` | Barra de 8 px con su valor directo, cobertura y desglose en tabla |
| Cámaras de simulación | `SimulationLab.tsx`, `FlameViewport.tsx` | Mismo reloj y escala, canal A cálido y B frío, pantalla oscura en ambos temas |
| Laboratorio 3D | `Scene3D.tsx` | Modo declarado, vectores con unidades y respaldo en tabla sin WebGL |
| Diálogos | `App.tsx` (`Modal`) | `<dialog>` nativo, se cierran con `Escape` y clic fuera |

**Pyro (RF-29).**
- **Ayuda.** Ofrece la burbuja de cada pantalla una sola vez (`pyro.logic.ts`). Al pulsarlo se vuelve a ver la de la pantalla actual. Cada texto describe una función que ya existe; no aporta datos.
- **Voz.** Apagada por defecto. «Leer en voz alta» usa `speechSynthesis` con `lang="es"` y «Silenciar» la corta.
- **Ocultar.** «Ocultar a Pyro» lo retira; se recupera en Preferencias.
- **Lectores de pantalla.** La región viva es un párrafo oculto y persistente, para que cada burbuja se anuncie sin competir con los `role="status"` de cada pantalla.
- **Nunca bloquea.** Es un `aside` fijo sin captura de foco. Solo sus hijos reciben clics, y la página reserva 88 px abajo para que nunca tape el final del contenido.

## Movimiento

| Elemento | Frecuencia y propósito | Movimiento | Sin movimiento |
|---|---|---|---|
| Simulación | Contenido | Única animación continua | Con `prefers-reduced-motion: reduce`, la exploración arranca en pausa |
| Burbuja de Pyro | Ocasional; evita un cambio brusco | `@starting-style`: opacidad y `translateY(4px) scale(.97)` desde Pyro, 200 ms, `--ease-out` | «Sin animación» y movimiento reducido: solo opacidad |
| Llama de Pyro | Indica que Pyro habla | Ondula 3 ciclos (`scale(.97, 1.05)`, 0,8 s, `--ease-in-out`) | «Sin animación» o movimiento reducido: quieta |
| Preferencias | Ocasional | Opacidad y `translateY(-4px)`, 180 ms, origen arriba a la derecha | Solo opacidad |

Una llama ondulando siempre sería decoración continua sobre algo que está siempre a la vista. Por eso no pasa la puerta de la skill emil y solo se mueve mientras Pyro habla.

## Accesibilidad (verificada)

- **Contraste:** 80 pares AA en tema claro, oscuro y pantallas de instrumento (`scripts/auditar-contraste.mjs`, también en `test/frontend/tema-pyro.test.ts`). El texto exige 4,5:1; las marcas y el foco, 3:1.
- **Navegación:** enlace «Saltar al contenido», foco visible (`--focus`) y atajos anunciados (`aria-keyshortcuts`).
- **Estructura:** grupos con rol y tablas con `<caption>` y `scope`.
- **E2E:** escritorio (1440 × 900) y tablet emulada (1180 × 820, táctil), incluidos el cambio de tema y Pyro.

**Pendiente:**
- probar con un lector de pantalla real y en un iPad físico;
- escuchar la voz de Pyro en un navegador real (en el E2E, `speechSynthesis` está simulado).
