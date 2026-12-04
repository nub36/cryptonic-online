#!/usr/bin/env bash
set -euo pipefail

if [[ "${1:-}" != "--yes" ]]; then
  cat <<'WARNING'
Этот скрипт останавливает ВСЕ Docker-контейнеры и удаляет ВСЕ тома Docker.
Если на VPS есть другие проекты, их данные будут удалены.
Подтвердите запуск командой: ./scripts/vps-cleanup.sh --yes
WARNING
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive

mapfile -t containers < <(docker ps -aq 2>/dev/null || true)
if ((${#containers[@]})); then
  docker stop "${containers[@]}"
  docker rm "${containers[@]}"
fi

docker system prune -af --volumes
apt-get update
apt-get autoremove -y
apt-get clean

systemctl stop nginx 2>/dev/null || true
systemctl stop apache2 2>/dev/null || true

if ss -ltn '( sport = :80 or sport = :443 )' | tail -n +2 | grep -q .; then
  echo "Порты 80/443 всё ещё заняты:"
  ss -ltnp '( sport = :80 or sport = :443 )'
  exit 1
fi

echo "VPS очищен. SSH-службы не изменялись."
