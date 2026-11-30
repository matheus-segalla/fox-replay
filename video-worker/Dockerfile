FROM node:20-bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev

COPY assets ./assets
COPY src ./src

ENV NODE_ENV=production
ENV WORKER_CONCURRENCY=2
ENV POLL_INTERVAL_MS=2000

CMD ["node", "src/index.js"]
