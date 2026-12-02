# syntax=docker/dockerfile:1.7
# WatchTogether media server (our SFU). Build from the repository root, because it
# shares src/lib/media/{protocol,keys}.ts with the app:
#
#   docker build -f media-server/Dockerfile -t watchtogether-media .
#
# Debian (glibc), not Alpine: mediasoup ships prebuilt workers for glibc Linux on
# x64 and arm64 (the Oracle Ampere VM). If none matches, the deps stage compiles
# one from source with the toolchain below (slow, but only once per build).

ARG NODE_IMAGE=node:24-slim

FROM ${NODE_IMAGE} AS deps
WORKDIR /app/media-server
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-pip make g++ \
 && rm -rf /var/lib/apt/lists/*
ENV PIP_BREAK_SYSTEM_PACKAGES=1
COPY media-server/package.json media-server/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM ${NODE_IMAGE} AS runner
ENV NODE_ENV=production
WORKDIR /app
# Same layout as the repository: media-server/ next to src/lib/media/.
COPY --chown=node:node src/lib/media/protocol.ts src/lib/media/keys.ts ./src/lib/media/
RUN echo '{ "type": "module" }' > package.json
COPY --from=deps --chown=node:node /app/media-server/node_modules ./media-server/node_modules
COPY --chown=node:node media-server/package.json ./media-server/
COPY --chown=node:node media-server/src ./media-server/src
WORKDIR /app/media-server
USER node
# 7880 signalling (public, behind the HTTPS proxy) · 7879 control API (private)
# 7882/udp + 7881/tcp WebRTC media (public)
EXPOSE 7880 7879 7881/tcp 7882/udp
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.MEDIA_API_PORT||7879)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "src/index.ts"]
