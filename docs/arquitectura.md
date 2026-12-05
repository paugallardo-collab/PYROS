# Arquitectura de PYROS

## v2 · servicio opcional sobre la app de v1

La v2 añade un servicio HTTP propio (`src/server/`) sin quitar nada de v1. Si la interfaz no encuentra la API, sigue funcionando como en v1: catálogo local, IndexedDB y recuperación en el cliente (`probeServer` en `src/frontend/api.ts`). Decisiones: [ADR 0007](adr/0007-servicio-node-postgres.md) (servicio Node y PostgreSQL), [ADR 0008](adr/0008-escena-3d-three.md) (escena 3D), [ADR 0009](adr/0009-ia-propia-verificada.md) (IA propia verificada) y [ADR 0010](adr/0010-cuentas-google-roles.md) (cuentas y roles).

```mermaid
flowchart LR
  UI[Interfaz React<br/>7 módulos · tokens.css · Pyro] -->|fetch mismo origen<br/>cookie HttpOnly + CSRF| API[API node:http<br/>src/server/app.ts]
  UI -. sin servidor .-> V1[Modo v1: catálogo local,<br/>IndexedDB, recuperación local]
  UI -->|import diferido| S3D[Laboratorio 3D<br/>three · scene3d.logic.ts]
  API --> AUTH[Google ID token<br/>jose + JWKS]
  API --> ST[(Store: PostgreSQL<br/>o memoria)]
  API --> AI[Pipeline de IA<br/>recuperar → generar → verificar]
  AI --> K[Conocimiento: catálogo,<br/>inventario PSI, tablas ingeridas]
  AI --> GEN[Generador opcional<br/>Ollama / compatible OpenAI]
  AI --> VER[Verificador opcional]
  API --> SCI[Motor científico<br/>src/science: estadística, tendencia]
  ING[npm run psi:ingest] --> K
```

| Responsabilidad | Implementación | Decisión y consecuencia |
|---|---|---|
| Servicio HTTP | `src/server/app.ts` con `node:http`; entrada en `main.ts`; configuración validada con Zod en `config.ts` | Sin framework: una sola dependencia menos que auditar. `createApp` recibe sus dependencias (almacén, reloj, proveedores) y se prueba completo con `MemoryStore` (`test/backend/servidor-api.test.ts`). |
| Seguridad | CSRF por encabezado y `Origin`, límites de cuerpo, límite de tasa por IP con hash diario, CSP y cabeceras, errores genéricos | Ver [seguridad](seguridad.md). Producción exige `QUOTA_SALT`. |
| Persistencia | Interfaz `Store` con `PostgresStore` (pg) y `MemoryStore` | Ambas pasan el mismo contrato (`test/backend/almacen-contrato.test.ts`, PostgreSQL con PGlite). Sin `DATABASE_URL`, memoria. |
| Cuentas | Google Identity Services en el cliente; el servidor verifica el ID token con jose | Sesión con cookie `HttpOnly` y `SameSite=Strict`, y solo se guarda el hash del token. Explorar no exige cuenta. Guardar exige consentimiento. Roles por `ADMIN_EMAILS`. |
| IA | `src/server/ai/`: `retrieve` (léxico con memoria de sesión), `provider` (Ollama u OpenAI compatible), `verify`, `pipeline`, `evaluate` | El modelo nunca es el único juez: citas, números y unidades se verifican, y si fallan, la respuesta se abstiene. Sin modelo, modo evidencia. Cuota diaria configurable. |
| Datos PSI | `data/psi/inventario.json`, ingesta en `scripts/psi/ingestar.ts` y `src/data/psi/` | Ingesta reproducible con SHA-256 y manifiesto. Hoy no hay tablas ingeridas ([inventario](inventario-datos.md)). |
| Laboratorio 3D | `src/sim-engine/Scene3D.tsx` (three, diferido) y `scene3d.logic.ts` (puro) | La lógica decide modo, unidades y fuentes; Three.js solo dibuja. Fragmento diferido de 568,90 kB (142,67 kB gzip); el principal no lo incluye. |
| Diseño | `src/frontend/tokens.css` con `light-dark()` | Fuente única de color; tema claro y oscuro; contraste auditado. Ver [DESIGN.md](../DESIGN.md). |
| Despliegue | `Dockerfile` y `docker-compose.yml` (postgres, api, ollama) | Ver [despliegue](despliegue.md), [operación](operacion.md) y [costes](costes.md). |

## v1.0 · aplicación local

Una sola aplicación sirve la experiencia completa desde un portátil. En la defensa, un corte de internet permite seguir comparando las tablas, recuperar el cuaderno y ejecutar la simulación. El origen HTTP debe permanecer estable para recuperar la base del navegador.

```mermaid
flowchart LR
  V[Vistas React: App, Explorador, Escenarios, SimulationLab] --> VM[ViewModels: useComparison, useCatalog, useExplorer, useRanking, useScientist, useSimulation]
  VM --> D[src/data: schema · adapter · explore · ranking · sessions]
  D --> C2[(catalog.v2.json · scenarios.json)]
  VM --> L[Lógica pura *.logic.ts]
  VM --> R[Comparación y recuperación local]
  R --> C[(Catálogo NASA versionado)]
  VM --> DB[(IndexedDB)]
  VM --> W[Web Worker con reloj común]
  W --> M[Motor numérico TypeScript]
  M --> F[Campos de emisión y medidas]
  F --> G[WebGL o Canvas 2D]
  K[Cliente MCP] --> S[Servidor MCP stdio]
  S --> C
  R -. Orden opcional de citas .-> O[Ollama en localhost]
```

| Responsabilidad | Implementación | Decisión y consecuencia |
|---|---|---|
| Presentación (View) | Componentes React en `src/frontend/App.tsx` y `src/sim-engine/SimulationLab.tsx` | Solo pintan estado y llaman acciones. No guardan reglas de negocio. |
| Estado y acciones (ViewModel) | Hooks en `src/frontend/viewmodels/` | Patrón MVVM equivalente. `useComparison` gestiona el par A/B, el cuaderno y los avisos. `useCatalog` gestiona filtros y resultados. `useScientist` gestiona la pregunta, la respuesta y el orden opcional con Ollama. `useSimulation` gestiona la hipótesis, el reloj, las cámaras, las condiciones y la sesión. Las reglas están en funciones puras `*.logic.ts` probadas sin React (`test/frontend/viewmodels.test.ts`). Los cálculos de comparación y recuperación siguen en `research.ts`. |
| Acceso a datos | JSON curado + IndexedDB en `notebook.ts` | El JSON conserva identificadores estables por campo y por fuente. IndexedDB guarda los pares del estudiante en transacciones. El cuaderno pertenece a ese dispositivo, navegador y origen. |
| Motor y representación | `src/sim-engine` | La propuesta inicial planteaba un solucionador completo de fluidos. La v1 usa un modelo reducido de advección y difusión con flotación y pérdidas. Ambas cámaras comparten reloj, dominio y condiciones iniciales. El renderizador usa el campo calculado con WebGL y dispone de una proyección Canvas. |
| Interpretación | Recuperación por intención y variable en el par activo | Presenta evidencia acotada, con citas navegables y una respuesta de insuficiencia. El modo opcional pide al modelo local ordenar identificadores conocidos. El cliente conserva los fragmentos originales. |
| Interoperabilidad | SDK MCP sobre stdio en `src/mcp-server` | Dos operaciones consultan el mismo catálogo de la app mediante el protocolo. Se comprueban con cliente y servidor en procesos separados. |

**Elección de la pila.** React, TypeScript y Vite conservan la base propuesta y permiten distribuir un artefacto web. Para esta versión de un solo usuario, IndexedDB y búsqueda local reemplazan el servicio FastAPI/PostgreSQL/pgvector previsto. Esto elimina la configuración de Docker y de un servidor de inferencia para dar clase. El costo es la falta de sincronización entre alumnos y una recuperación limitada a los datos curados. El servidor web de la distribución sirve archivos estáticos sobre loopback. El uso de WebGL directo evita añadir una biblioteca de escena para dos vistas fijas.

**Decisión científica.** El cociente alto/ancho depende de la malla y del umbral de emisión. Un ensayo de difusión de una gota y la fotografía de dos velas aportan observaciones distintas. La comparación NASA y las dos simulaciones tienen etiquetas, métricas y fuentes propias. Ver [investigación y método](investigacion.md).
