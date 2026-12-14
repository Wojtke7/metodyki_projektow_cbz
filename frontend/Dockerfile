# Web image: builds the React PWA and serves it with Caddy (automatic HTTPS, reverse proxy to the API).
# Build from the repository root:
#   docker build -f frontend/Dockerfile -t prostefakty-web .

FROM oven/bun:1.4.5 AS build
WORKDIR /app
COPY frontend/package.json frontend/bun.lock ./
RUN bun install --frozen-lockfile
COPY frontend/ ./
# Same origin as the site: Caddy proxies the API paths to the backend.
ENV VITE_API_URL=/
RUN bun run build

FROM caddy:2.11.9-alpine
# Alpine security fixes published after the base image was built.
ARG SECURITY_UPDATES_DATE=none
RUN apk upgrade --no-cache
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv

# Run as a normal user. Ports 80 and 443 are allowed through the "sysctls" setting in docker-compose.yml.
# /data keeps the HTTPS certificate, /config the Caddy configuration cache.
RUN addgroup -S -g 10001 app && adduser -S -u 10001 -G app -H app \
    && mkdir -p /data /config && chown -R app:app /data /config
USER app

EXPOSE 80 443 443/udp
