# ADR 0008 · Escena 3D con Three.js (reemplaza parcialmente al ADR 0005)

- **Estado:** aceptado (2026-12-02). Reemplaza la parte de Three.js del [ADR 0005](0005-render-webgl2.md). Las cámaras 2D de WebGL 2 y Canvas 2D se mantienen.
- **Contexto:** el ADR 0005 descartó Three.js porque la escena eran dos cuadriláteros con textura. Fijó como condición para revisarlo que la visualización necesitara geometría 3D real (por ejemplo, una cámara con muestra y conducto). El prompt v2 pide justamente una escena 3D con hábitats, vehículos, sensores ubicados y escalas.
- **Decisión:**
  - **Librería.** Se usa `three` directamente, sin React Three Fiber, para añadir una sola dependencia. Un componente React (`src/sim-engine/Scene3D.tsx`) crea y destruye el renderizador.
  - **Geometría.** Es procedural (primitivas de Three), sin modelos descargados ni texturas de terceros.
  - **Llama.** Se representa con el campo calculado por el motor educativo existente (`model.ts`), proyectado como textura sobre un volumen. No es un modelo 3D de propagación.
  - **Respaldo.** Sin WebGL, la vista 3D muestra un mensaje y la tabla de datos; las cámaras 2D siguen disponibles con Canvas 2D.
- **Límite declarado:** la escena distingue tres modos:
  - **visualización de datos experimentales:** condiciones y sensores de un ensayo PSI;
  - **escenario exploratorio:** parámetros editados por el usuario;
  - **simulación física validada:** **no disponible**. PYROS no tiene un modelo de propagación contrastado y la interfaz lo dice.
- **Consecuencia:** el bundle crece. El chunk 3D se carga de forma diferida (`import()`), solo al abrir el laboratorio 3D, y se mide en el build.
