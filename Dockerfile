# PYROS v2 · servicio HTTP con la interfaz compilada (ADR 0007). Dos etapas: compilar y ejecutar sin devDependencies.
# Imagen base verificada en Docker Hub el 2026-12-03 (imagen oficial de Node, línea 22 que declara package.json).
# Antes de desplegar, fija el digest con `docker pull node:22.23.5-alpine3.24` (ver docs/despliegue.md).
FROM node:22.23.5-alpine3.24 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build

FROM node:22.23.5-alpine3.24
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787 STATIC_DIR=dist
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
# Lo que el servicio lee en tiempo de ejecución: la interfaz compilada, el código fuente y los datos PSI.
# Se copia todo src/ porque el servidor importa también src/science y src/frontend/research.ts (comprobado
# recorriendo las importaciones desde src/server/main.ts).
COPY --from=build /app/dist ./dist
COPY src ./src
COPY data/psi ./data/psi
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8787/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--experimental-strip-types", "src/server/main.ts"]
