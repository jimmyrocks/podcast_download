FROM node:24-alpine

ARG APP_REVISION=unknown
LABEL org.opencontainers.image.revision=$APP_REVISION

WORKDIR /usr/src/app

COPY ./download-stream/package*.json ./

RUN apk add --no-cache ffmpeg \
    && npm ci --omit=dev \
    && npm cache clean --force

COPY --chown=node:node ./download-stream/*.js ./
COPY --chown=node:node ./download-stream/scripts ./scripts
COPY --chown=node:node ./download-stream/streamConfigs.json.example ./

USER node

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "healthcheck.js"]

CMD ["node", "app.js"]
