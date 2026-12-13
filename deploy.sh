#!/usr/bin/env bash
set -euo pipefail

DOMAIN="${DOMAIN:-cryptonic.online}"
REPO_URL="${REPO_URL:-https://github.com/nub36/cryptonic-online.git}"
REPO_BRANCH="${REPO_BRANCH:-main}"
PROJECT_DIR="${PROJECT_DIR:-/opt/cryptonic-online}"
LETSENCRYPT_EMAIL="${LETSENCRYPT_EMAIL:-admin@${DOMAIN}}"
export DEBIAN_FRONTEND=noninteractive

log() {
  printf '\n==> %s\n' "$*"
}

if [[ "${EUID}" -ne 0 ]]; then
  echo "Запустите скрипт от root: sudo bash deploy.sh"
  exit 1
fi

log "Очистка старых Docker-контейнеров и volumes"
if command -v docker >/dev/null 2>&1; then
  container_ids="$(docker ps -aq 2>/dev/null || true)"
  if [[ -n "${container_ids}" ]]; then
    # shellcheck disable=SC2086
    docker stop ${container_ids}
    # shellcheck disable=SC2086
    docker rm ${container_ids}
  fi
  docker system prune -af --volumes
else
  echo "Docker ещё не установлен — пропускаю очистку Docker."
fi

log "Очистка apt и остановка старых веб-серверов"
apt-get update
apt-get autoremove -y
apt-get clean
systemctl stop nginx 2>/dev/null || true
systemctl stop apache2 2>/dev/null || true

if command -v ss >/dev/null 2>&1; then
  busy_ports="$(ss -ltnp '( sport = :80 or sport = :443 )' 2>/dev/null | tail -n +2 || true)"
  if [[ -n "${busy_ports}" ]]; then
    echo "Порты 80/443 заняты после очистки:"
    echo "${busy_ports}"
    exit 1
  fi
fi

log "Установка Docker, Nginx, Certbot, Git и зависимостей"
apt-get install -y ca-certificates curl gnupg git rsync nginx certbot python3-certbot-nginx docker.io
if ! docker compose version >/dev/null 2>&1; then
  apt-get install -y docker-compose-plugin || apt-get install -y docker-compose
fi
systemctl enable --now docker
systemctl enable --now nginx

log "Получение кода ${REPO_URL}"
if [[ -d "${PROJECT_DIR}/.git" ]]; then
  git -C "${PROJECT_DIR}" fetch origin "${REPO_BRANCH}"
  git -C "${PROJECT_DIR}" reset --hard "origin/${REPO_BRANCH}"
else
  git clone --branch "${REPO_BRANCH}" "${REPO_URL}" "${PROJECT_DIR}"
fi
cd "${PROJECT_DIR}"

if [[ ! -f .env ]]; then
  cp .env.example .env
fi
chmod 600 .env
sed -i 's/^NODE_ENV=.*/NODE_ENV=production/' .env

log "Настройка Nginx и Let's Encrypt"
install -d -m 0755 /var/www/certbot
install -d -m 0755 /etc/nginx/sites-available /etc/nginx/sites-enabled
cp nginx/cryptonic.online.bootstrap.conf "/etc/nginx/sites-available/${DOMAIN}.bootstrap.conf"
ln -sfn "/etc/nginx/sites-available/${DOMAIN}.bootstrap.conf" "/etc/nginx/sites-enabled/${DOMAIN}.conf"
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl restart nginx

if [[ ! -f "/etc/letsencrypt/live/${DOMAIN}/fullchain.pem" ]]; then
  certbot certonly --webroot --webroot-path /var/www/certbot \
    --domain "${DOMAIN}" --email "${LETSENCRYPT_EMAIL}" \
    --agree-tos --no-eff-email --non-interactive
fi

cp nginx/cryptonic.online.ssl.conf "/etc/nginx/sites-available/${DOMAIN}.ssl.conf"
ln -sfn "/etc/nginx/sites-available/${DOMAIN}.ssl.conf" "/etc/nginx/sites-enabled/${DOMAIN}.conf"
nginx -t
systemctl reload nginx

install -d -m 0755 /etc/letsencrypt/renewal-hooks/deploy
cat > /etc/letsencrypt/renewal-hooks/deploy/reload-nginx <<'HOOK'
#!/bin/sh
systemctl reload nginx
HOOK
chmod +x /etc/letsencrypt/renewal-hooks/deploy/reload-nginx

log "Запуск Cryptonic Terminal"
compose() {
  if docker compose version >/dev/null 2>&1; then
    docker compose "$@"
  else
    docker-compose "$@"
  fi
}

compose down --remove-orphans
compose up -d --build

log "Проверка сервиса"
for attempt in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:8080/api/health" >/dev/null 2>&1; then
    break
  fi
  if [[ "${attempt}" == "30" ]]; then
    echo "Backend не ответил за 60 секунд."
    compose logs --tail=100 backend || true
    exit 1
  fi
  sleep 2
done

curl -fsS "http://127.0.0.1:8080/api/health"
echo
curl -fsSI "https://${DOMAIN}" | head -n 1
log "Готово: https://${DOMAIN}"
