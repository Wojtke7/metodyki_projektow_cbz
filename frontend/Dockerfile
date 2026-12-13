# Web image: builds the React PWA and serves it with Caddy (automatic HTTPS, reverse proxy to the API).
# Build from the repository root:
#   docker build -f frontend/Dockerfile -t prostefakty-web .

FROM oven/bun:1 AS build
WORKDIR /app
COPY frontend/package.json frontend/bun.lock ./
RUN bun install --frozen-lockfile
COPY frontend/ ./
# Same origin as the site: Caddy proxies the API paths to the backend.
ENV VITE_API_URL=/
RUN bun run build

FROM caddy:2-alpine
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
EXPOSE 80 443 443/udp
