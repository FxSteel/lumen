# Lumen web (operador + salidas) para Dokploy. Build desde la raíz del monorepo.
#
# Variables en runtime: DATABASE_URL (Postgres interno de Dokploy), STORAGE_DIR (por defecto /data/storage,
# montar ahí un volumen persistente), opcional YOUVERSION_API_TOKEN / NEXT_PUBLIC_YOUVERSION_API_URL.
# Preparar la BD (una vez, idempotente):
#   docker exec -e LUMEN_ADMIN_EMAIL=... <contenedor> node web/scripts/db-setup.mjs

FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY web/package.json web/
COPY desktop/package.json desktop/
# Solo web + shared: evita bajar Electron y módulos nativos del shell de escritorio.
RUN npm ci --workspace web --workspace shared --include-workspace-root --no-audit --no-fund

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ARG NEXT_PUBLIC_YOUVERSION_API_URL
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build --workspace web

FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    STORAGE_DIR=/data/storage
COPY --from=build --chown=node:node /app/web/.next/standalone ./
COPY --from=build --chown=node:node /app/web/.next/static ./web/.next/static
COPY --from=build --chown=node:node /app/web/public ./web/public
# db-setup.mjs corre fuera del bundle de Next: necesita el driver (sin dependencias propias).
COPY --from=build --chown=node:node /app/node_modules/postgres ./node_modules/postgres
COPY --from=build --chown=node:node /app/web/scripts/db-setup.mjs ./web/scripts/db-setup.mjs
COPY --from=build --chown=node:node /app/web/migration/*.sql ./web/migration/
RUN mkdir -p /data/storage && chown -R node:node /data
USER node
EXPOSE 3000
CMD ["node", "web/server.js"]
