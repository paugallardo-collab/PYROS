# ADR 0007 · Servicio PYROS en Node/TypeScript con PostgreSQL (reemplaza al ADR 0002)

- **Estado:** aceptado (2026-12-02). Reemplaza al [ADR 0002](0002-sin-backend-por-ahora.md).
- **Contexto:** el prompt de producto v2 introduce tres casos que no caben en una app estática:
  1. persistir investigaciones, notas, conversaciones e informes entre dispositivos para usuarios con cuenta Google;
  2. ofrecer IA a usuarios públicos desde infraestructura compartida, sin exigir un modelo instalado en cada PC;
  3. aplicar una cuota de IA configurable por un administrador.

  Son las condiciones que el ADR 0002 fijó para revisar la decisión («colaboración entre estudiantes» y un caso multiusuario).
- **Decisión:**
  - **Lenguaje.** El servicio (`src/server/`) se escribe en **Node 22+ y TypeScript**, ejecutado con `--experimental-strip-types`, sin paso de compilación. Así reutiliza sin duplicar el esquema Zod, el ranking, la recuperación y la evaluación ya probados en TS. El equipo lo decidió frente a Python/FastAPI el 2026-12-02.
  - **HTTP.** Se usa `node:http` con un enrutador propio mínimo. No se añade un framework: hay pocas rutas, y la validación con Zod y las cabeceras de seguridad ya existen en el repositorio.
  - **Persistencia.** PostgreSQL mediante `pg`. Las pruebas usan **PGlite** (Postgres compilado a WASM, solo como dependencia de desarrollo) para ejecutar el SQL real sin Docker. Además hay un repositorio en memoria para la demo local sin base de datos.
  - **pgvector no se adopta.** La recuperación sigue siendo léxica (ADR 0006); no hay evidencia medida de mejora con embeddings.
  - **Estática.** El mismo proceso sirve `dist/` con la CSP de la demo, de modo que se despliega un solo servicio.
- **Dependencias nuevas (verificadas el 2026-12-02 en el registro npm):**
  - `pg` 8.23.1 (MIT, publicado el 2026-09-30);
  - `jose` 6.2.19 (MIT, 2026-11-30);
  - `three` 0.187.0 (MIT, 2026-10-30; ver ADR 0008);
  - de desarrollo: `@electric-sql/pglite` 0.6.1 (Apache-2.0, 2026-11-27), `@types/pg` y `@types/three`.

  `npm audit`: 0 vulnerabilidades.
- **Consecuencias:**
  - La demo sin red sigue funcionando (RNF-02): sin `DATABASE_URL` se usa el almacén en memoria; sin servicio de IA, AI Scientist conserva la consulta local de evidencia.
  - El despliegue público exige un VPS y una base de datos. Los costes se documentan en `docs/costes.md`.
  - Se pierde la simplicidad de «solo archivos estáticos». El MCP por stdio no cambia.
