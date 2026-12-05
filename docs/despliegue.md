# Despliegue de PYROS v2

Esta guía es para el equipo. El agente **no** crea cuentas, no contrata servidores y no despliega. Los costes y el servidor recomendado están en [costes](costes.md). Para la operación diaria, ver [operación](operacion.md).

> **Estado:**
> - `docker compose config` valida el archivo de servicios.
> - El servidor arrancó con el entorno de producción fuera de Docker.
> - `docker build` y `docker compose up` siguen **PENDIENTES de verificar**: el demonio de Docker no estaba en marcha, y bajar imágenes requiere autorización ([evidencia](../evidencias/docker-v2-comprobacion.txt)).

## Requisitos externos (los hace el equipo)

1. **Cliente OAuth web de Google.** Créalo en Google Cloud Console con origen autorizado igual a `PUBLIC_ORIGIN`. Copia su ID en `GOOGLE_CLIENT_ID`. Sin él, la app funciona sin cuentas ([ADR 0010](adr/0010-cuentas-google-roles.md)).
2. **Servidor virtual** de 4 vCPU y 8 GB con Docker y el plugin Compose. Recomendado: Hetzner CX33 o, si no está disponible, CAX21.
3. **Dominio** con un registro A, y AAAA si hay IPv6, que apunte al servidor.

## Pasos

1. **Preparar el servidor.**
   - Usuario sin privilegios con acceso por clave SSH.
   - Cortafuegos que solo abra 22, 80 y 443.
   - Actualizaciones automáticas de seguridad.
2. **Clonar** el repositorio en la rama o etiqueta que se vaya a publicar.
3. **Configurar el entorno.** Copia el archivo de ejemplo de variables (`.env.example`) a uno propio junto a `docker-compose.yml` y rellena:
   - `PUBLIC_ORIGIN`: el origen público exacto, por ejemplo `https://pyros.example.org`. Se usa para CSRF y `Origin`.
   - `POSTGRES_PASSWORD` y `QUOTA_SALT`: valores largos y aleatorios en hexadecimal, por ejemplo `openssl rand -hex 32`. La contraseña va dentro de `DATABASE_URL`, así que no debe llevar caracteres reservados de URL (`/`, `+`, `=`, `@`, `:`), que sí produce Base64.
   - `GOOGLE_CLIENT_ID` y `ADMIN_EMAILS`, si se activan las cuentas.

   Nunca lo subas al repositorio ni lo pegues en un chat o un PR.
4. **Fijar las imágenes.** `docker pull` de las tres imágenes y sustituye cada etiqueta por `etiqueta@sha256:…` en `Dockerfile` y `docker-compose.yml`. Las etiquetas se verificaron en Docker Hub el 2026-12-03.
5. **Arrancar:** `docker compose up -d --build`. Compose se detiene con un mensaje claro si falta `PUBLIC_ORIGIN`, `QUOTA_SALT` o `POSTGRES_PASSWORD`.
6. **Descargar el modelo** una vez: `docker compose exec ollama ollama pull llama3.2:3b`.
   - Sin modelo, la IA responde en modo evidencia.
   - Para dejarla así a propósito: `LLM_PROVIDER=none`.
7. **Proxy inverso con TLS** delante de `127.0.0.1:8787`. Puede ser Caddy o nginx con Let's Encrypt.
   - Debe reenviar `Host` y `Origin` sin cambios.
   - Debe servir solo HTTPS. Las cookies de sesión son `HttpOnly` y `SameSite=Strict`.
8. **Comprobar:**
   - `curl -s https://<dominio>/api/health` muestra el almacén PostgreSQL y el estado de la IA.
   - En el navegador, abre la app, cambia de tema, abre el laboratorio 3D y pregunta «¿Cuánto duró FLEX-005?».
   - Si hay cuentas, inicia sesión, acepta el consentimiento, guarda un elemento, exporta y borra la cuenta.

## Seguridad del despliegue

- **Solo la API publica puerto**, y en loopback (`127.0.0.1:8787`). PostgreSQL y Ollama solo están en la red interna `interna`.
- **La API corre endurecida:**
  - con `read_only`;
  - sin capacidades (`cap_drop: ALL`);
  - con `no-new-privileges`;
  - como usuario `node`.
- **Producción exige `QUOTA_SALT`**, y el servicio no arranca sin ella. La IP solo se guarda como hash diario con sal.
- **CSP:** se aplica la de `src/server/app.ts`, que solo permite scripts propios y Google Identity Services.

## Actualizar o volver atrás

1. Haz un `pg_dump` antes de actualizar ([operación](operacion.md#copias-de-seguridad)).
2. `git pull` de la nueva versión y luego `docker compose up -d --build api`.
3. Para volver atrás, haz checkout de la versión anterior y repite el `up`. El esquema se crea con `CREATE TABLE IF NOT EXISTS`. Si una versión futura cambia tablas, deberá traer su migración.
