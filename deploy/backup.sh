#!/usr/bin/env bash
# Nightly Postgres dump (installed into cron by bootstrap.sh). Keeps 14 days.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p backups
file="backups/gsg-$(date +%F-%H%M).sql.gz"
docker compose -f docker-compose.prod.yml exec -T postgres pg_dump -U gsg -d gsg | gzip > "$file"
find backups -name 'gsg-*.sql.gz' -mtime +14 -delete
echo "backup written: $file"
