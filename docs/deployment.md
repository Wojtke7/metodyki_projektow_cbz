# Deployment guide (GitHub Actions to AWS EC2)

This guide explains how the application is deployed to an AWS EC2 virtual machine by the `Deploy` workflow (`.github/workflows/deploy.yml`). The decision to use GitHub Actions is described in [ci-cd.md](tech-stack/ci-cd.md).

## How it works

```text
merge to main -> CI workflow passes -> Deploy workflow
  1. builds two Docker images (backend, web) and pushes them to GitHub Container Registry
  2. uploads docker-compose.yml and deploy/ to the server over SSH (rsync)
  3. runs deploy/deploy.sh on the server (docker compose pull and up -d)
  4. calls https://<domain>/health to check that the API is up
```

The application runs as two containers defined in `docker-compose.yml`:

| Container | What it does |
|---|---|
| `backend` | FastAPI with Tesseract (OCR). Not published; reachable only inside the Compose network. |
| `web` | Caddy: serves the built frontend, proxies `/explain`, `/ask`, `/health`, `/docs` to `backend`, obtains and renews the HTTPS certificate. Config: `deploy/Caddyfile`. |

On the server:

| What | Where |
|---|---|
| Compose file, deploy script | `/opt/prostefakty/` |
| Environment file (secrets, `SITE_ADDRESS`, `IMAGE_TAG`) | `/opt/prostefakty/.env` |
| HTTPS certificate | Docker volume `prostefakty_caddy_data` |

The server does not need access to the GitHub repository. Nobody has to be logged in to GitHub for a deployment to run.

### Run it locally

```bash
cp .env.example .env     # set GEMINI_API_KEY; keep SITE_ADDRESS=:80
docker compose up --build
```

Open http://localhost/. Limits (2 GB RAM, 1.5 CPU for the backend) are set in `docker-compose.yml`.

## One-time setup

### 1. Prepare the server

Create the EC2 instance (Ubuntu, with an Elastic IP so the address does not change) and a DNS name pointing to it. Then run the setup script once. It installs Docker and creates `/opt/prostefakty/.env`:

```bash
scp -i <your-key>.pem -r deploy ubuntu@<EC2_IP>:/tmp/
ssh -i <your-key>.pem ubuntu@<EC2_IP> \
  'sudo mkdir -p /opt/prostefakty/deploy && sudo cp /tmp/deploy/* /opt/prostefakty/deploy/ \
   && sudo chown -R ubuntu:ubuntu /opt/prostefakty && bash /opt/prostefakty/deploy/setup-server.sh'
```

Then fill in `/opt/prostefakty/.env` (never in Git or in GitHub Actions):

```bash
ssh -i <your-key>.pem ubuntu@<EC2_IP>
nano /opt/prostefakty/.env          # GEMINI_API_KEY=..., SITE_ADDRESS=<your domain>
```

The application starts without a key, but `/explain` returns an error until a key is set.

### 2. Create a dedicated deployment key

Do not reuse the `.pem` file from AWS. Create a separate key that is used only by GitHub Actions:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/prostefakty_deploy -N "" -C "github-actions-deploy"
```

Add the public key to the server:

```bash
cat ~/.ssh/prostefakty_deploy.pub | ssh -i <your-key>.pem ubuntu@<EC2_IP> \
  'cat >> ~/.ssh/authorized_keys'
```

Check that it works: `ssh -i ~/.ssh/prostefakty_deploy ubuntu@<EC2_IP> whoami` should print `ubuntu`.

### 3. Open the network ports

In the EC2 Security Group:

| Port | Source | Why |
|---|---|---|
| 80 (HTTP) | `0.0.0.0/0` | Redirect to HTTPS and the certificate challenge. |
| 443 (HTTPS, TCP and UDP) | `0.0.0.0/0` | Users open the application. |
| 22 (SSH) | `0.0.0.0/0` | GitHub-hosted runners connect from changing IP addresses. |

Port 22 open to the internet is acceptable only because login uses keys and password login is disabled on Ubuntu EC2 by default. A safer option is a self-hosted runner or AWS Systems Manager (see [ci-cd.md](tech-stack/ci-cd.md)).

### 4. Add the secrets in GitHub

This needs admin rights on the repository. Add these as repository secrets (**Settings → Secrets and variables → Actions**), or as secrets of a `production` environment with optional **Required reviewers** for a manual approval before each deployment:

| Secret | Value |
|---|---|
| `EC2_HOST` | The Elastic IP or DNS name of the server. |
| `EC2_USER` | `ubuntu` |
| `EC2_SSH_KEY` | The full content of `~/.ssh/prostefakty_deploy` (the private key, including the `BEGIN` and `END` lines). |

### 5. Merge the workflows


The workflows only run once they are on `main`. Merge the pull request that adds `.github/workflows/ci.yml` and `deploy.yml`.

## Deploying

- **Automatic:** every merge to `main` runs CI and, if it passes, the Deploy workflow.
- **Manual:** **Actions → Deploy → Run workflow**, choose `main`.

After a run, open `https://<domain>/` and `https://<domain>/health` (expected `{"status":"ok"}`).

## Checking and troubleshooting

```bash
ssh -i ~/.ssh/prostefakty_deploy ubuntu@<EC2_IP>
cd /opt/prostefakty
docker compose ps
docker compose logs --tail 50 backend
docker compose logs --tail 50 web
```

| Symptom | Likely cause |
|---|---|
| `Permission denied (publickey)` in the workflow | `EC2_SSH_KEY` is incomplete, or its public key is not in `authorized_keys`. |
| `Connection timed out` in the workflow | Port 22 is not open to GitHub runners. |
| `denied` when pulling images | The `docker login` step failed, or the package belongs to a different repository. |
| Health check fails | The backend container is unhealthy: `docker compose logs backend`. |
| `/explain` returns 502 | `GEMINI_API_KEY` is missing or invalid in `/opt/prostefakty/.env`. |
| Browser shows a certificate error | `SITE_ADDRESS` is not the real domain, DNS does not point to the server, or ports 80/443 are closed. See `docker compose logs web`. |

## Changing the server configuration

Everything except `.env` comes from the repository, so a configuration change (`deploy/Caddyfile`, limits in `docker-compose.yml`) is a normal pull request and the next deployment applies it. Only `.env` is edited on the server; apply it with `docker compose up -d`.

## Rollback

Deploy an older commit: **Actions → Deploy → Run workflow** starts from `main`, so the usual way is to revert the faulty commit through a pull request. For an immediate rollback on the server, use the SHA of the previous image:

```bash
bash /opt/prostefakty/deploy/deploy.sh <previous-commit-sha>
```

## Migrating the server from the earlier setup (systemd and nginx)

Do this once, before merging the pull request that introduces Docker:

1. `bash setup-server.sh` (or install `docker.io docker-compose-v2` by hand) and add `SITE_ADDRESS=<domain>` to `.env`.
2. Stop the old stack so ports 80 and 443 are free: `sudo systemctl disable --now nginx prostefakty-backend`. Certbot's certificate is no longer used; Caddy gets its own.
3. Merge the pull request; the Deploy workflow builds the images and starts the containers.
4. Remove the old files when the new setup works: `/opt/prostefakty/backend`, `/var/www/prostefakty`, `/etc/nginx/sites-*/prostefakty`.

## Limitations

- HTTPS depends on the domain pointing to the server. Caddy stores the certificate in a Docker volume; do not delete it often (Let's Encrypt rate limits).
- Do not commit `.env`, the `.pem` file, or the deployment private key.
- CI does not call the real Gemini API; tests use mocks.
