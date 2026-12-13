#!/usr/bin/env bash
set -euo pipefail

SERVER_IP="${SERVER_IP:-144.31.153.74}"
DOMAIN="${DOMAIN:-cryptonic.online}"
SSH_TARGET="${SSH_TARGET:-root@${SERVER_IP}}"
REMOTE_DIR="${REMOTE_DIR:-/opt/cryptonic-online}"
LETSENCRYPT_EMAIL="${LETSENCRYPT_EMAIL:-admin@${DOMAIN}}"
SOURCE_MODE="${SOURCE_MODE:-rsync}"
GITHUB_REPOSITORY_URL="${GITHUB_REPOSITORY_URL:-}"
RUN_VPS_CLEANUP="${RUN_VPS_CLEANUP:-1}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

echo "==> Deploying ${DOMAIN} to ${SSH_TARGET}:${REMOTE_DIR}"
ssh -o BatchMode=yes -o ConnectTimeout=10 "${SSH_TARGET}" 'echo "SSH connection OK"'

if [[ "${RUN_VPS_CLEANUP}" == "1" ]]; then
  echo "==> Running requested VPS cleanup"
  ssh "${SSH_TARGET}" 'bash -s -- --yes' < "${SCRIPT_DIR}/vps-cleanup.sh"
fi

ssh "${SSH_TARGET}" bash -s <<REMOTE
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl gnupg nginx certbot python3-certbot-nginx rsync git docker.io
if ! docker compose version >/dev/null 2>&1; then
  apt-get install -y docker-compose-plugin || apt-get install -y docker-compose
fi
systemctl enable --now docker nginx
install -d -m 0755 /var/www/certbot
mkdir -p "${REMOTE_DIR}"
REMOTE

if [[ "${SOURCE_MODE}" == "github" ]]; then
  [[ -n "${GITHUB_REPOSITORY_URL}" ]] || { echo "GITHUB_REPOSITORY_URL is required for SOURCE_MODE=github"; exit 1; }
  ssh "${SSH_TARGET}" bash -s <<REMOTE
set -euo pipefail
if [[ -d "${REMOTE_DIR}/.git" ]]; then
  git -C "${REMOTE_DIR}" fetch --all --prune
  git -C "${REMOTE_DIR}" reset --hard origin/main
else
  git clone "${GITHUB_REPOSITORY_URL}" "${REMOTE_DIR}"
fi
REMOTE
else
  rsync -az --delete \
    --exclude '.git/' \
    --exclude 'node_modules/' \
    --exclude 'dist/' \
    --exclude '.env' \
    --exclude 'backend/data/' \
    "${PROJECT_DIR}/" "${SSH_TARGET}:${REMOTE_DIR}/"
fi

scp -q "${PROJECT_DIR}/nginx/cryptonic.online.bootstrap.conf" \
  "${SSH_TARGET}:/etc/nginx/sites-available/${DOMAIN}.bootstrap.conf"

ssh "${SSH_TARGET}" bash -s <<REMOTE
set -euo pipefail
cd "${REMOTE_DIR}"
ln -sfn "/etc/nginx/sites-available/${DOMAIN}.bootstrap.conf" "/etc/nginx/sites-enabled/${DOMAIN}.conf"
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx

if [[ ! -f "/etc/letsencrypt/live/${DOMAIN}/fullchain.pem" ]]; then
  certbot certonly --webroot --webroot-path /var/www/certbot \
    --domain "${DOMAIN}" --email "${LETSENCRYPT_EMAIL}" \
    --agree-tos --no-eff-email --non-interactive
fi
REMOTE

scp -q "${PROJECT_DIR}/nginx/cryptonic.online.ssl.conf" \
  "${SSH_TARGET}:/etc/nginx/sites-available/${DOMAIN}.ssl.conf"

ssh "${SSH_TARGET}" bash -s <<REMOTE
set -euo pipefail
cd "${REMOTE_DIR}"
ln -sfn "/etc/nginx/sites-available/${DOMAIN}.ssl.conf" "/etc/nginx/sites-enabled/${DOMAIN}.conf"
nginx -t
systemctl reload nginx

if [[ ! -f .env ]]; then
  cp .env.example .env
  sed -i 's/^NODE_ENV=.*/NODE_ENV=production/' .env
fi
chmod 600 .env

if docker compose version >/dev/null 2>&1; then
  docker compose down --remove-orphans
  docker compose up -d --build
else
  docker-compose down --remove-orphans
  docker-compose up -d --build
fi

sleep 8
curl -fsS "http://127.0.0.1:8080/api/health"
echo
curl -fsSI "https://${DOMAIN}" | head -n 1
REMOTE

echo "==> Deployment complete: https://${DOMAIN}"
