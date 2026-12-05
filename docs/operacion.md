# Operación de PYROS v2

Guía para quien mantiene el servicio. Para desplegarlo, ver [despliegue](despliegue.md); para los contratos HTTP, [API](api.md).

## Modos de ejecución

| Modo | Comando | Qué incluye |
|---|---|---|
| Demo estática v1 | `npm run build` y `node scripts/servir.mjs` → `http://127.0.0.1:4173` | Sin servidor ni cuentas. AI Scientist usa la recuperación local de v1, y Cuenta y Escenarios avisan de que no hay servidor. |
| Servicio local | `npm run build`, luego `STATIC_DIR=dist npm run server` → `http://127.0.0.1:8787` | API completa con almacén en memoria y IA en modo evidencia, salvo que se configure `LLM_*`. |
| Desarrollo | `npm run server` en una terminal y `npm run dev` en otra | Vite reenvía `/api` a `127.0.0.1:8787` (`vite.config.ts`). |
| Producción | `docker compose up -d --build` | PostgreSQL, API y Ollama ([despliegue](despliegue.md)). |

Las variables de entorno y sus valores por defecto están en el archivo de ejemplo de la raíz (`.env.example`) y se validan con Zod en `src/server/config.ts`.

## Salud y observabilidad (RNF-09)

- **`GET /api/health`** devuelve `estado` (`ok` o `degradado`), la versión, el almacén, el generador, el verificador y la versión del conocimiento (catálogo, inventario y tablas ingeridas). «Degradado» sin modelo es normal: la IA responde en modo evidencia.
- **Logs:** una línea JSON por solicitud en la salida estándar, con hora, ID de solicitud, ruta, estado y latencia. No incluye correos, tokens ni IP. Para verlos: `docker compose logs -f api`.
- **`GET /api/admin/metricas`** (solo administradores) da las solicitudes por ruta, los errores 5xx, la latencia y las respuestas de IA por estado y modo, incluidas las rechazadas por cuota.

## Tareas de administración

| Tarea | Cómo |
|---|---|
| Dar rol de administrador | Añade el correo a `ADMIN_EMAILS` (separados por comas) y reinicia la API. El rol se asigna al iniciar sesión: la persona debe salir y volver a entrar. |
| Cambiar la cuota diaria de IA o los umbrales de recomendación | Sección de administración en **Cuenta**, o `PUT /api/admin/ajustes` con `cuota` o `umbrales`. Hay un límite para anónimos y otro para usuarios. Al agotarse, el usuario ve la hora de reinicio (UTC). |
| Atender una solicitud de borrado | El usuario la hace desde **Cuenta → Borrar mi cuenta…**: se eliminan sus sesiones, elementos y consentimiento. Si lo pide por otro canal, verifica su identidad y bórrala desde una sesión suya. **No** edites la base a mano. |
| Exportar datos de un usuario | El propio usuario: **Cuenta → Exportar mis datos (JSON)**, o `GET /api/yo/exportar`. |

## Copias de seguridad

1. **Diaria:** un cron en el servidor que guarda un volcado fechado fuera del volumen de PostgreSQL:
   ```sh
   docker compose exec -T postgres pg_dump -U pyros -d pyros --format=custom > backups/pyros-$(date +%F).dump
   ```
   Conserva 14 días.
2. **Semanal:** los backups del proveedor (20 % del precio del servidor; ver [costes](costes.md)).
3. **Restaurar** en un entorno de prueba antes de hacerlo en producción:
   ```sh
   docker compose exec -T postgres pg_restore -U pyros -d pyros --clean < backups/pyros-AAAA-MM-DD.dump
   ```

Una restauración devuelve datos borrados por usuarios después del volcado. Tras restaurar, vuelve a aplicar las solicitudes de borrado registradas desde esa fecha.

## Rotación de secretos

- **`QUOTA_SALT`:** al cambiarla, los hashes diarios de IP dejan de coincidir y los contadores de cuota anónima se reinician. No afecta a las cuentas.
- **`POSTGRES_PASSWORD`:** cámbiala en PostgreSQL (`ALTER USER pyros PASSWORD …`) y en el archivo de entorno del servidor, y reinicia la API.
- **Si se filtra un secreto:** rótalo primero y después revisa los logs. Nunca pegues secretos en el repositorio, en issues ni en chats.

## Datos PSI

- **Inventario:** `data/psi/inventario.json` es versionado y documentado en [inventario de datos](inventario-datos.md).
- **Ingesta (RF-18):**
  1. El equipo descarga a mano, desde las páginas públicas de PSI, los archivos de una investigación. **No** se usa la API interna `/geode-py/ws/`.
  2. Los coloca en `data/psi/raw/<PSI-ID>/`, carpeta ignorada por Git.
  3. Ejecuta `npm run psi:ingest`.
  4. Se escriben `data/psi/manifest.json` (con SHA-256, tamaño y procesador) y `data/psi/tablas/<PSI-ID>.json`.
  5. Revisa el diff, ejecuta `npm test` y abre un PR.
- **Publicar en el servicio:** la API lee las tablas al arrancar, así que reiníciala después de integrar una ingesta.

## Modelo de IA

- **Cambiar de modelo:**
  1. `docker compose exec ollama ollama pull <modelo>`.
  2. Fija `LLM_MODEL` y reinicia la API.
  3. Repite la evaluación: `node --experimental-strip-types scripts/evaluar-ia.ts`.
  4. Guarda el JSON en `evidencias/`.
- **El verificador:** solo es independiente si usa otro modelo. Con el mismo, la interfaz lo declara como no independiente ([ADR 0009](adr/0009-ia-propia-verificada.md)).
- **Si el modelo falla o tarda:** la API responde en modo evidencia. Para forzarlo, `LLM_PROVIDER=none`.

## Incidencias frecuentes

| Síntoma | Causa probable | Qué hacer |
|---|---|---|
| 403 en todas las peticiones que escriben | `PUBLIC_ORIGIN` no coincide con el origen del navegador, o el proxy reescribe `Origin` | Corrige `PUBLIC_ORIGIN` o la configuración del proxy |
| El botón de Google no aparece | `GOOGLE_CLIENT_ID` vacío o origen no autorizado en Google Cloud | Revisa `GET /api/config` y el cliente OAuth |
| 429 en la IA | Cuota diaria agotada | Espera a la hora de reinicio o sube la cuota |
| La API no arranca en producción | Falta `QUOTA_SALT` o tiene menos de 16 caracteres | Defínela en el archivo de entorno |
| `/api/health` muestra el almacén en memoria | `DATABASE_URL` vacía | Revisa la variable y que `postgres` esté sano (`docker compose ps`) |
