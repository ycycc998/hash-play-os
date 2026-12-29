#!/usr/bin/env bash
# Disposable PostgreSQL 17 acceptance only. Never reads .env or uses project compose.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p artifacts/a07
A07_CONTAINER_ID=''
cleanup() {
  if [ -n "$A07_CONTAINER_ID" ]; then
    docker rm --force "$A07_CONTAINER_ID" >/dev/null
  fi
}
trap cleanup EXIT

docker image inspect postgres:17-alpine >/dev/null
A07_CONTAINER_ID=$(docker run --detach --name "hashplay-a07-postgres-$$" \
  --label hashplay.task=A07 --pull=never \
  --publish 127.0.0.1:55437:5432 --tmpfs /var/lib/postgresql/data:rw \
  --env POSTGRES_USER=a07 --env POSTGRES_PASSWORD=a07-local-disposable \
  --env POSTGRES_DB=hashplay_a07_acceptance postgres:17-alpine)

A07_READY=0
for attempt in {1..30}; do
  if docker exec "$A07_CONTAINER_ID" pg_isready -h 127.0.0.1 -U a07 -d hashplay_a07_acceptance >/dev/null 2>&1; then
    A07_READY=1
    break
  fi
  sleep 1
done
if [ "$A07_READY" != 1 ]; then
  echo 'A07 PostgreSQL readiness timed out' >&2
  exit 1
fi

docker exec "$A07_CONTAINER_ID" psql -U a07 -d hashplay_a07_acceptance \
  -Atc 'SELECT version();' > artifacts/a07/postgres-version.txt
docker inspect --format '{{.Image}}' "$A07_CONTAINER_ID" > artifacts/a07/postgres-image.txt
export A07_DATABASE_URL='postgres://a07:a07-local-disposable@127.0.0.1:55437/hashplay_a07_acceptance'
pnpm --config.manage-package-manager-versions=false --config.verify-deps-before-run=false exec vitest run \
  --config vitest.postgres.config.ts --reporter=default --reporter=json \
  --outputFile=artifacts/a07/postgres-results.json
