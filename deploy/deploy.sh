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
docker compose up -d --remove-orphans
docker image prune -f >/dev/null
docker compose ps
echo "Deployed $TAG."
