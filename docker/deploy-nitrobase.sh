#!/bin/sh
# Nitro Base Studio - one command bring-up of the whole self-hosted stack.
#
#   sh deploy-nitrobase.sh [--url https://console.example.com] [--image ghcr.io/you/nitrobase-studio:latest] [--no-admin]
#
# Run it from the docker/ directory of the repo. It is safe to run again:
# an existing .env is kept, secrets are only generated when missing.
set -e

cd "$(dirname "$0")"

PUBLIC_URL="http://localhost:8000"
CREATE_ADMIN=1
IMAGE=""

while [ $# -gt 0 ]; do
  case "$1" in
    --url) PUBLIC_URL="${2%/}"; shift 2 ;;
    --image) IMAGE="${2}"; shift 2 ;;
    --no-admin) CREATE_ADMIN=0; shift ;;
    -h|--help) sed -n '2,9p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1"; exit 1 ;;
  esac
done

command -v docker >/dev/null 2>&1 || { echo "Docker is required: https://docs.docker.com/engine/install/"; exit 1; }
docker compose version >/dev/null 2>&1 || { echo "Docker Compose v2 is required."; exit 1; }
command -v openssl >/dev/null 2>&1 || { echo "openssl is required."; exit 1; }

if [ ! -f .env ]; then
  echo "==> creating .env from .env.example"
  cp .env.example .env
fi

# Random secrets for the values that ship with placeholders.
rand_hex() { openssl rand -hex 16; }

if grep -q '^POSTGRES_PASSWORD=your-super-secret-and-long-postgres-password$' .env; then
  echo "==> generating POSTGRES_PASSWORD"
  sed -i "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(rand_hex)|" .env
fi

if grep -q '^DASHBOARD_PASSWORD=this_password_is_insecure_and_should_be_updated$' .env; then
  echo "==> generating DASHBOARD_PASSWORD"
  sed -i "s|^DASHBOARD_PASSWORD=.*|DASHBOARD_PASSWORD=$(openssl rand -base64 12 | tr -d '/+=')|" .env
fi

if [ "$PUBLIC_URL" != "http://localhost:8000" ]; then
  echo "==> pointing the stack at $PUBLIC_URL"
  sed -i "s|^SITE_URL=.*|SITE_URL=$PUBLIC_URL|" .env
  sed -i "s|^SUPABASE_PUBLIC_URL=.*|SUPABASE_PUBLIC_URL=$PUBLIC_URL|" .env
  sed -i "s|^API_EXTERNAL_URL=.*|API_EXTERNAL_URL=$PUBLIC_URL/auth/v1|" .env
fi

echo "==> generating JWT secret and API keys"
sh utils/generate-keys.sh --update-env >/dev/null

# The Studio image this deployment runs. Order: --image, then what is already
# in .env, then derived from this repo's git remote, then a placeholder.
if [ -z "$IMAGE" ]; then
  IMAGE=$(grep -m1 '^NITROBASE_STUDIO_IMAGE=' .env 2>/dev/null | cut -d= -f2-)
fi
case "$IMAGE" in
  ""|*CHANGE_ME*)
    OWNER=$(git -C .. remote get-url origin 2>/dev/null | sed -E 's#.*[:/]([^/]+)/[^/]+(\.git)?$#\1#')
    if [ -n "$OWNER" ] && [ "$OWNER" != "supabase" ]; then
      IMAGE="ghcr.io/$OWNER/nitrobase-studio:latest"
    fi
    ;;
esac
if [ -z "$IMAGE" ] || echo "$IMAGE" | grep -q CHANGE_ME; then
  echo "!! Could not work out the Studio image name. Run again with:"
  echo "   sh deploy-nitrobase.sh --image ghcr.io/<your-github-user>/nitrobase-studio:latest"
  exit 1
fi
echo "==> studio image: $IMAGE"
sed -i '/^NITROBASE_STUDIO_IMAGE=/d' .env
echo "NITROBASE_STUDIO_IMAGE=$IMAGE" >> .env

echo "==> pulling images (this takes a few minutes the first time)"
docker compose -f docker-compose.yml -f docker-compose.nitrobase.yml pull -q

echo "==> starting"
docker compose -f docker-compose.yml -f docker-compose.nitrobase.yml up -d

printf "==> waiting for the gateway"
i=0
while [ $i -lt 60 ]; do
  code=$(curl -s -o /dev/null -w '%{http_code}' "$PUBLIC_URL/auth/v1/health" 2>/dev/null || echo 000)
  [ "$code" = "200" ] && break
  printf "."
  sleep 5
  i=$((i + 1))
done
echo

ADMIN_EMAIL="admin@nitrobase.local"
ADMIN_PASS="$(openssl rand -base64 12 | tr -d '/+=')"
if [ "$CREATE_ADMIN" = "1" ]; then
  KEY=$(grep -m1 '^SERVICE_ROLE_KEY=' .env | cut -d= -f2-)
  if [ -n "$KEY" ]; then
    echo "==> creating the first admin account"
    curl -s -o /dev/null -X POST "$PUBLIC_URL/auth/v1/admin/users" \
      -H "apikey: $KEY" -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' \
      -d "{\"email\":\"$ADMIN_EMAIL\",\"password\":\"$ADMIN_PASS\",\"email_confirm\":true}" || true
  fi
fi

echo
echo "======================================================================"
echo " Nitro Base Studio is up"
echo "   Console : $PUBLIC_URL"
echo "   API     : $PUBLIC_URL/rest/v1"
echo
if [ "$CREATE_ADMIN" = "1" ]; then
  echo " First login"
  echo "   email    : $ADMIN_EMAIL"
  echo "   password : $ADMIN_PASS"
  echo "   (change it after signing in; it is also saved nowhere else)"
  echo
fi
echo " Secrets live in $(pwd)/.env - back that file up, and back up the database:"
echo "   docker compose -f docker-compose.yml -f docker-compose.nitrobase.yml exec db pg_dump -U postgres postgres > backup.sql"
echo " Logs:  docker compose -f docker-compose.yml -f docker-compose.nitrobase.yml logs -f studio"
echo "======================================================================"
