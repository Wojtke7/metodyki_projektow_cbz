#!/bin/bash
# Runs ON the server after the workflow has uploaded docker-compose.yml.
# Usage: deploy.sh <image-tag>
# Pulls the images built by GitHub Actions and restarts the containers.
set -euo pipefail
TAG="${1:?image tag required}"
cd /opt/prostefakty

# Remember the tag so that "docker compose up" later uses the same version.
if grep -q '^IMAGE_TAG=' .env; then
  sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=$TAG/" .env
else
  echo "IMAGE_TAG=$TAG" >> .env
fi

docker compose pull

# The web container runs as an unprivileged user (uid 10001). Volumes created by earlier
# versions belong to root, so hand them over; harmless when already correct.
docker run --rm --user root --entrypoint chown \
  -v prostefakty_caddy_data:/data -v prostefakty_caddy_config:/config \
  "ghcr.io/wojtke7/prostefakty-web:$TAG" -R 10001:10001 /data /config

docker compose up -d --remove-orphans
docker image prune -f >/dev/null
docker compose ps
echo "Deployed $TAG."
