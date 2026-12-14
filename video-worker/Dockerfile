FROM node:22-bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev

COPY assets ./assets
COPY src ./src

RUN mkdir -p /tmp/fox-worker \
    && chown -R node:node /app /tmp/fox-worker

ENV NODE_ENV=production
ENV WORKER_CONCURRENCY=1
ENV POLL_INTERVAL_MS=500
ENV FFMPEG_PRESET=superfast
ENV FFMPEG_CRF=23
ENV PORT=8080
ENV HEALTH_HOST=127.0.0.1
ENV TMPDIR=/tmp/fox-worker

USER node

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "const headers={};if(process.env.HEALTH_TOKEN)headers['X-Health-Token']=process.env.HEALTH_TOKEN;fetch('http://127.0.0.1:'+(process.env.PORT||'8080')+'/health',{headers}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "src/index.js"]
