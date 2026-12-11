# API de Rost-AI. Se construye desde la raíz del repositorio (deploy/local/docker-compose.yml).
FROM node:22-slim
# LibreOffice (solo Writer, sin interfaz) para convertir documentos a PDF, con fuentes de métricas iguales a las de
# Office (Calibri → Carlito, Cambria → Caladea, Arial/Times → Liberation) para que el PDF se vea como en Word
RUN apt-get update && apt-get install -y --no-install-recommends libreoffice-writer-nogui fonts-liberation fonts-crosextra-carlito \
    fonts-crosextra-caladea fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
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
