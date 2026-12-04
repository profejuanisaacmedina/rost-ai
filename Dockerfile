# API de Rost-AI para Fly.io (app rost-api). Se construye desde la raíz del repositorio: `fly deploy`.
FROM node:22-slim
WORKDIR /app
# Dependencias de la API (incluye tsx, que ejecuta el TypeScript directamente)
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci -w apps/api --include=dev --no-audit --no-fund && npm cache clean --force
COPY apps/api apps/api
COPY db db
ENV NODE_ENV=production HOST=0.0.0.0 PUERTO=8080
USER node
WORKDIR /app/apps/api
EXPOSE 8080
CMD ["/app/node_modules/.bin/tsx", "src/index.ts"]
