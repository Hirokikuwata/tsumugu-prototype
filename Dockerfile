# Tsumugu production image. SQLite lives on a persistent volume mounted at /data.
FROM node:22-slim

RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates fonts-dejavu-core \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci

COPY . .
RUN npm run build

ENV NODE_ENV=production \
    PORT=3000 \
    DATABASE_URL=file:/data/tsumugu.db \
    STORAGE_DIR=/data/storage \
    NEXT_TELEMETRY_DISABLED=1

EXPOSE 3000
CMD ["sh", "scripts/start.sh"]
