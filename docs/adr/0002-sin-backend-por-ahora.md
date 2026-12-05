# ADR 0002 · Sin backend ni PostgreSQL mientras no haya un caso multiusuario

- **Estado:** reemplazado por el [ADR 0007](0007-servicio-node-postgres.md) el 2026-12-02. Antes: aceptado de hecho en v1 (ver `docs/arquitectura.md`) y reafirmado el 2026-12-01.
- **Contexto:** el prompt de producto permite FastAPI y PostgreSQL/pgvector solo si un caso de uso real los exige. Hoy el catálogo es pequeño (6 corridas), versionado en Git y de solo lectura. El cuaderno es personal.
- **Decisión:** se mantiene la app estática con IndexedDB y el MCP por stdio. No se añade una capa vacía.
- **Condición para revisarla:** colaboración entre estudiantes (cuadernos compartidos), un catálogo que deje de caber en el cliente o búsqueda semántica con mejora medida frente a la léxica (Fase 5).
- **Consecuencia:** no hay sincronización entre dispositivos. Se documenta como límite.
