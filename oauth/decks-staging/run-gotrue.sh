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
phase=startup
cleanup() {
  docker rm -f "$auth" "$pg" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
}
running() {
  test "$(docker container inspect --format '{{.State.Running}}' "$1" 2>/dev/null)" = true
}
diagnostics() {
  echo "Disposable Auth gate failed during $phase."
  for name in "$pg" "$auth"; do
    docker container inspect --format '{{.Name}} running={{.State.Running}} exit={{.State.ExitCode}} oom={{.State.OOMKilled}}' "$name" 2>/dev/null || true
  done
  # Logs only before the first OAuth request; never print request/response logs
  # from the test phase. Redact generated secrets, DB URIs and JWT-shaped text.
  if test "$phase" = startup; then
    for name in "$pg" "$auth"; do
      echo "Startup log: $name"
      docker logs --tail 40 "$name" 2>&1 | sed -E \
        "s/$secret/[redacted]/g; s/$password/[redacted]/g; s#postgres(ql)?://[^[:space:]\"]+#postgres://[redacted]#g; s#eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+#[redacted-jwt]#g" || true
    done
  fi
}
finish() {
  local result=$?
  trap - EXIT
  if test "$result" -ne 0; then diagnostics; fi
  cleanup
  exit "$result"
}
# Never remove an existing state; a name collision is a hard failure.
if docker container inspect "$pg" >/dev/null 2>&1 ||
   docker container inspect "$auth" >/dev/null 2>&1 ||
   docker network inspect "$network" >/dev/null 2>&1; then
  echo 'Disposable Auth container/network name already exists.' >&2
  exit 1
fi
command -v nsenter >/dev/null
node="$(command -v node)"
sudo -n true
docker network create --internal "$network" >/dev/null
trap finish EXIT
docker run --detach --name "$pg" --network "$network" \
  -e POSTGRES_PASSWORD="$password" -e POSTGRES_DB=postgres postgres:15 >/dev/null
ready=0
for _ in $(seq 1 40); do
  running "$pg" || break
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
  running "$auth" || break
  # The upstream image itself uses wget for /health. This distinguishes a
  # running Auth process from failed host publishing on an internal network.
  if docker exec "$auth" wget --quiet --timeout=2 --tries=1 --spider http://127.0.0.1:9999/health; then
    ready=1
    break
  fi
  sleep 1
done
test "$ready" = 1
# Do not publish a port from the internal Docker network. Enter only the
# Auth container's network namespace, retaining the runner's filesystem and
# Node binary. Its loopback is the only test destination, and the network
# remains internal; the host/prod network is not reachable from the fixture.
pid="$(docker container inspect --format '{{.State.Pid}}' "$auth")"
[[ "$pid" =~ ^[1-9][0-9]*$ ]]
running "$auth"
sudo -n nsenter --target "$pid" --net -- curl --noproxy '*' --max-time 3 -fsS http://127.0.0.1:9999/health >/dev/null
phase=oauth-tests
# The runner generates the secret above; it is not supplied by GitHub secrets.
export DECKS_DISPOSABLE_JWT_SECRET="$secret"
sudo -n --preserve-env=GITHUB_ACTIONS,DECKS_DISPOSABLE_JWT_SECRET nsenter --target "$pid" --net -- \
  "$node" "$(realpath oauth/decks-staging/gotrue.test.mjs)"
