#!/usr/bin/env bash
# Fresh disposable containers only. No hosted credentials or environment URLs.
set -euo pipefail
umask 077
test "${GITHUB_ACTIONS:-}" = true
test "${RUNNER_OS:-}" = Linux
network="decks-auth-disposable"
pg="decks-auth-pg"
auth="decks-auth-gotrue"
secret="$(openssl rand -hex 32)"
password="$(openssl rand -hex 16)"
cleanup() {
  docker rm -f "$auth" "$pg" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
}
# Never remove an existing state; a name collision is a hard failure.
! docker container inspect "$pg" >/dev/null 2>&1
! docker container inspect "$auth" >/dev/null 2>&1
! docker network inspect "$network" >/dev/null 2>&1
docker network create --internal "$network" >/dev/null
trap cleanup EXIT
docker run --detach --name "$pg" --network "$network" \
  -e POSTGRES_PASSWORD="$password" -e POSTGRES_DB=postgres postgres:15 >/dev/null
ready=0
for _ in $(seq 1 40); do
  if docker exec "$pg" pg_isready -h 127.0.0.1 -U postgres -d postgres >/dev/null 2>&1; then ready=1; break; fi
  sleep 1
done
test "$ready" = 1
# Same roles/schema as the official Auth v2.200.0 development initializer.
docker exec -i "$pg" psql -X -U postgres -v ON_ERROR_STOP=1 -d postgres >/dev/null <<SQL
CREATE USER supabase_admin LOGIN CREATEROLE CREATEDB REPLICATION BYPASSRLS;
CREATE USER supabase_auth_admin NOINHERIT CREATEROLE LOGIN NOREPLICATION PASSWORD '$password';
CREATE SCHEMA auth AUTHORIZATION supabase_auth_admin;
GRANT CREATE ON DATABASE postgres TO supabase_auth_admin;
ALTER USER supabase_auth_admin SET search_path = 'auth';
SQL
docker run --detach --name "$auth" --network "$network" \
  -p 127.0.0.1:9999:9999 \
  -e GOTRUE_API_HOST=0.0.0.0 -e GOTRUE_API_PORT=9999 \
  -e API_EXTERNAL_URL=http://127.0.0.1:9999 \
  -e GOTRUE_DB_DRIVER=postgres \
  -e GOTRUE_DB_DATABASE_URL="postgres://supabase_auth_admin:$password@$pg:5432/postgres" \
  -e GOTRUE_DB_NAMESPACE=auth \
  -e GOTRUE_JWT_SECRET="$secret" -e GOTRUE_JWT_EXP=3600 \
  -e GOTRUE_JWT_AUD=authenticated -e GOTRUE_JWT_ADMIN_ROLES=service_role \
  -e GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated \
  -e GOTRUE_SITE_URL=http://127.0.0.1:9400 \
  -e GOTRUE_OAUTH_SERVER_ENABLED=true \
  -e GOTRUE_OAUTH_SERVER_AUTHORIZATION_PATH=/oauth/consent \
  -e GOTRUE_OAUTH_SERVER_ALLOW_DYNAMIC_REGISTRATION=false \
  -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true -e GOTRUE_MAILER_AUTOCONFIRM=true \
  -e GOTRUE_DISABLE_SIGNUP=true \
  supabase/gotrue:v2.200.0 >/dev/null
ready=0
for _ in $(seq 1 60); do
  if curl --noproxy '*' --max-time 2 -fsS http://127.0.0.1:9999/health >/dev/null; then ready=1; break; fi
  sleep 1
done
test "$ready" = 1
# The runner generates the secret above; it is not supplied by GitHub secrets.
DECKS_DISPOSABLE_JWT_SECRET="$secret" node oauth/decks-staging/gotrue.test.mjs
