FROM node:24-bookworm-slim

WORKDIR /app

COPY package.json package-lock.json tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm ci && npm run build && npm prune --omit=dev \
  && apt-get update \
  && apt-get install --yes --no-install-recommends gosu \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production

RUN mkdir -p /data && chown node:node /data
COPY docker-entrypoint.sh /usr/local/bin/hotline-entrypoint
RUN chmod 755 /usr/local/bin/hotline-entrypoint

EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || '8787') + '/health').then(r => { if (!r.ok) process.exit(1) }).catch(() => process.exit(1))"]

ENTRYPOINT ["hotline-entrypoint"]
CMD ["node", "dist/bin/hotline.js", "relay", "start", "--host", "0.0.0.0", "--data-dir", "/data"]
