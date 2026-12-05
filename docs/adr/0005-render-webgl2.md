# ADR 0005 · WebGL 2 como vía principal; Three.js/R3F y WebGPU no se adoptan por ahora

- **Estado:** propuesto (2026-12-01). La parte de Three.js queda reemplazada por el [ADR 0008](0008-escena-3d-three.md) (2026-12-02); WebGL 2 y Canvas 2D siguen vigentes para las cámaras 2D.
- **Contexto:** la auditoría de la Fase 3 encontró que el renderizador pedía un contexto `webgl` (WebGL 1), aunque el prompt de producto fija WebGL 2 como vía principal y Canvas 2D como respaldo. También pide evaluar Three.js/React Three Fiber y WebGPU con un prototipo antes de adoptarlos.
- **Decisión:**
  - `src/sim-engine/painters.ts` pide primero `webgl2` y cae a `webgl`, con el mismo shader GLSL ES 1.0, que WebGL 2 acepta. Si no hay WebGL, usa Canvas 2D. El E2E sin WebGL y los 20 recorridos siguen pasando.
  - **Three.js/R3F:** no se adopta. La escena son dos cuadriláteros con una textura de 76 × 128; una librería de escena añadiría peso al bundle sin aportar capacidad. Se reconsideraría solo si la visualización necesitara geometría 3D real (por ejemplo, una cámara con muestra y conducto).
  - **WebGPU:** no se adopta. El cálculo cuesta unos 1,4 ms por fotograma en CPU, no es el cuello de botella y ya corre en un Web Worker. El prompt prohíbe hacerlo obligatorio. Un prototipo aislado solo tendría sentido con un solver de malla real (por ejemplo, Stable Fluids 2D/3D).
- **Medición** (`scripts/medir-render.mjs` → `evidencias/medicion-render.json`, Chromium 159 sin interfaz, i5-1035G4, ANGLE/SwiftShader): mediana por fotograma de cálculo 1,41 ms; render WebGL 2 10,87 ms (GPU por software, sincronizado con `readPixels`); Canvas 2D 0,10 ms. SwiftShader no representa una GPU real. Falta medir en un equipo con GPU física y en un iPad.
- **Consecuencia:** el prototipo comparativo de WebGPU queda **PENDIENTE** y condicionado a un cambio de motor. No se usa como argumento de rendimiento.
