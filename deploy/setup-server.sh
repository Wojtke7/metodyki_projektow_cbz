#!/bin/bash
# One-time setup of a fresh Ubuntu EC2 instance. Run as the ubuntu user:
#   bash setup-server.sh
# It does not contain secrets: add GEMINI_API_KEY to /opt/prostefakty/.env afterwards.
set -euo pipefail

# Docker Engine and the Compose plugin (from the Ubuntu repositories) and rsync for uploads.
sudo apt-get update
sudo apt-get install -y docker.io docker-compose-v2 rsync
sudo systemctl enable --now docker
sudo usermod -aG docker ubuntu   # takes effect at the next login

sudo mkdir -p /opt/prostefakty/deploy
sudo chown -R ubuntu:ubuntu /opt/prostefakty

# Environment file (edit by hand, never commit it)
if [ ! -f /opt/prostefakty/.env ]; then
  cat > /opt/prostefakty/.env <<'ENV'
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.5-flash-lite
SITE_ADDRESS=prostefakty.duckdns.org
ENV
  chmod 600 /opt/prostefakty/.env
fi

# Swap (small instances)
if [ ! -f /swapfile ]; then
  sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
  sudo mkswap /swapfile && sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
fi

echo "Setup done. Put GEMINI_API_KEY and SITE_ADDRESS in /opt/prostefakty/.env, then run the Deploy workflow."
