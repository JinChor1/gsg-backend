#!/usr/bin/env bash
# Server-side deploy: ./deploy.sh <api|web> <vX.Y.Z>
# Pulls the tagged image, runs DB migrations (api), restarts the service and
# waits for its healthcheck. On failure it rolls back to the previous tag.
set -euo pipefail

service="${1:-}"
tag="${2:-}"
cd "$(dirname "$0")"

case "$service" in
  api) var=API_TAG ;;
  web) var=WEB_TAG ;;
  *) echo "usage: $0 <api|web> <vX.Y.Z>" >&2; exit 2 ;;
esac
[[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "invalid tag: $tag" >&2; exit 2; }
[[ -f .env ]] || { echo ".env missing: run bootstrap.sh first" >&2; exit 1; }

# Frontend and backend releases may arrive together: serialise them.
exec 9>.deploy.lock
flock 9

compose() { docker compose -f docker-compose.prod.yml "$@"; }
set_tag() { sed -i "s/^$var=.*/$var=$1/" .env; }

previous="$(grep "^$var=" .env | cut -d= -f2)"
echo "Deploying $service: $previous -> $tag"
set_tag "$tag"

rollback() {
  echo "Deploy failed; rolling back $service to $previous" >&2
  set_tag "$previous"
  if [[ "$previous" != "latest" ]]; then compose up -d --wait "$service" || true; fi
  exit 1
}
trap rollback ERR

compose pull "$service"

if [[ "$service" == "api" ]]; then
  compose up -d --wait postgres redis
  # Migrations are forward-only; a rollback restarts the old code on the new schema,
  # so schema changes must stay backward compatible (expand -> migrate -> contract).
  compose run --rm --no-deps api node dist/db/migrate.js
fi

compose up -d --wait "$service"
trap - ERR

compose up -d caddy
docker image prune -f >/dev/null
echo "Deployed $service $tag"
