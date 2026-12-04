#!/usr/bin/env bash
# ==============================================================================
# Zero-Downtime Blue/Green Automated Deployment Script for RAG System on VPS
# Executed either manually or by GitHub Actions CD Workflow
# Features:
#  - 100% Zero-Downtime Blue/Green Traffic Switching via Nginx Graceful Reload
#  - Concurrency locking (flock) to prevent overlapping deploys
#  - Safe Pre-flight Alembic database migrations
#  - Robust health verification of Target Slot before switching traffic
#  - Instant Zero-Impact Rollback if Target Slot fails health checks
#  - Support for pre-built Registry images (GHCR) with local fallback build
#  - Connection draining to gracefully complete active SSE and WebSocket streams
# ==============================================================================

set -euo pipefail

export RED="${RED:-\033[0;31m}"
export GREEN="${GREEN:-\033[0;32m}"
export YELLOW="${YELLOW:-\033[1;33m}"
export BLUE="${BLUE:-\033[0;34m}"
export CYAN="${CYAN:-\033[0;36m}"
export NC="${NC:-\033[0m}" # No Color

# 1. Concurrency lock to prevent concurrent deploy corruption
LOCK_FILE="/tmp/ragapp_deploy.lock"
exec 200>"$LOCK_FILE"
if ! flock -n 200; then
    echo -e "${RED}[ERROR] Another deployment process is currently running! Aborting.${NC}"
    exit 1
fi

FORCE_REBUILD=false
TARGET_DIR=""

for arg in "$@"; do
    if [ "$arg" = "--force" ]; then
        FORCE_REBUILD=true
    elif [ -z "$TARGET_DIR" ]; then
        TARGET_DIR="$arg"
    fi
done

if [ -z "$TARGET_DIR" ]; then
    if [ -d "/var/www/rag.mon-edu.uk/rag-system" ]; then
        TARGET_DIR="/var/www/rag.mon-edu.uk/rag-system"
    else
        SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
        TARGET_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
    fi
fi

echo -e "${BLUE}======================================================================${NC}"
echo -e "${BLUE}       🚀 Zero-Downtime Blue/Green RAG System VPS Deployment          ${NC}"
echo -e "${BLUE}======================================================================${NC}"

# 2. Navigate to deployment directory
if [ ! -d "$TARGET_DIR" ]; then
    echo -e "${RED}[ERROR] Target directory $TARGET_DIR does not exist!${NC}"
    exit 1
fi
cd "$TARGET_DIR"

# 3. Check for .env file
if [ ! -f ".env" ]; then
    echo -e "${RED}[ERROR] .env file not found in $TARGET_DIR!${NC}"
    echo -e "${YELLOW}Please create it first: cp .env.production.example .env && nano .env${NC}"
    exit 1
fi

APP_PORT=$(grep -E '^APP_PORT=' .env | cut -d '=' -f2 | tr -d ' "' || echo "3002")
if [ -z "$APP_PORT" ]; then APP_PORT="3002"; fi
HEALTH_URL="http://127.0.0.1:${APP_PORT}/api/health"

COMPOSE_FILE="infra/docker-compose.yml"
UPSTREAMS_DIR="infra/docker/upstreams"
mkdir -p "$UPSTREAMS_DIR"

# 4. Determine Active Slot and Target Slot
BACKEND_CONF="${UPSTREAMS_DIR}/backend.conf"
FRONTEND_CONF="${UPSTREAMS_DIR}/frontend.conf"

if [ -f "$BACKEND_CONF" ] && grep -q "backend-green" "$BACKEND_CONF"; then
    ACTIVE_SLOT="green"
    TARGET_SLOT="blue"
else
    ACTIVE_SLOT="blue"
    TARGET_SLOT="green"
fi

# Ensure initial default upstream configs exist if first time
if [ ! -f "$BACKEND_CONF" ]; then
    echo "server backend-blue:8000 max_fails=3 fail_timeout=10s;" > "$BACKEND_CONF"
fi
if [ ! -f "$FRONTEND_CONF" ]; then
    echo "server frontend-blue:3000 max_fails=3 fail_timeout=10s;" > "$FRONTEND_CONF"
fi

echo -e "${CYAN}→ Current Active Slot  : [${ACTIVE_SLOT}]${NC}"
echo -e "${CYAN}→ Target Deployment Slot: [${TARGET_SLOT}]${NC}"

# 5. Fetch latest changes from Git
echo -e "\n${YELLOW}[1/6] Fetching latest changes from Git...${NC}"
OLD_COMMIT=$(git rev-parse HEAD 2>/dev/null || echo "initial")
git fetch origin main
git checkout main
git pull origin main
NEW_COMMIT=$(git rev-parse HEAD 2>/dev/null || echo "head")
echo -e "${CYAN}→ Deployed Commits: ${OLD_COMMIT:0:8} → ${NEW_COMMIT:0:8}${NC}"

# 6. Ensure shared base services (Postgres, Minio, Gotenberg, OpenProject Sync) are running
echo -e "\n${YELLOW}[2/6] Ensuring core foundation services are running...${NC}"
docker compose -f "$COMPOSE_FILE" up -d postgres minio gotenberg openproject-sync

# 7. Pull or Build Images for Target Slot
echo -e "\n${YELLOW}[3/6] Preparing container images for slot [${TARGET_SLOT}]...${NC}"
export DOCKER_BUILDKIT=1
export COMPOSE_DOCKER_CLI_BUILD=1

# Check if pre-built images from GitHub Container Registry (GHCR) are provided via env
BACKEND_IMAGE="${BACKEND_IMAGE:-}"
FRONTEND_IMAGE="${FRONTEND_IMAGE:-}"
PULLED_FROM_REGISTRY=false

if [ -n "$BACKEND_IMAGE" ] && [ -n "$FRONTEND_IMAGE" ]; then
    echo -e "${CYAN}→ Attempting to pull pre-built images from registry: ${BACKEND_IMAGE}${NC}"
    if docker pull "$BACKEND_IMAGE" && docker pull "$FRONTEND_IMAGE"; then
        echo -e "${GREEN}✓ Successfully pulled pre-built images! Skipping CPU-intensive local builds.${NC}"
        docker tag "$BACKEND_IMAGE" ragapp-backend:latest 2>/dev/null || true
        docker tag "$FRONTEND_IMAGE" ragapp-frontend:latest 2>/dev/null || true
        export BACKEND_IMAGE
        export FRONTEND_IMAGE
        PULLED_FROM_REGISTRY=true
    else
        echo -e "${YELLOW}⚠️ Failed to pull remote images. Falling back to local BuildKit build...${NC}"
    fi
fi

if [ "$PULLED_FROM_REGISTRY" = false ]; then
    echo -e "${CYAN}→ Building modified services locally with BuildKit parallel caching...${NC}"
    docker compose -f "$COMPOSE_FILE" build "backend-${TARGET_SLOT}" "frontend-${TARGET_SLOT}"
fi

# 8. Pre-flight check: Run database migrations on Target Slot image before starting
echo -e "\n${YELLOW}[Pre-flight] Testing and applying database migrations...${NC}"
if ! docker compose -f "$COMPOSE_FILE" run --rm "backend-${TARGET_SLOT}" alembic upgrade head; then
    echo -e "\n${RED}[CRITICAL] Database migration failed on target slot!${NC}"
    echo -e "${RED}Active slot [${ACTIVE_SLOT}] is untouched and still serving 100% of user traffic.${NC}"
    echo -e "${RED}No downtime incurred. Aborting deployment.${NC}"
    exit 1
fi
echo -e "${GREEN}✓ Database migrations successfully validated and applied.${NC}"

# 9. Start Target Slot containers
echo -e "\n${YELLOW}[4/6] Starting Target Slot [${TARGET_SLOT}] containers...${NC}"
docker compose -f "$COMPOSE_FILE" up -d --no-deps "backend-${TARGET_SLOT}" "frontend-${TARGET_SLOT}"

# 10. Robust Healthcheck Verification for Target Slot
echo -e "\n${YELLOW}[5/6] Verifying Target Slot [${TARGET_SLOT}] health before routing traffic...${NC}"
# Readiness includes loading ~4 GB of model weights (first run downloads them).
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-1200}"
MAX_RETRIES=$((HEALTH_TIMEOUT / 3))
RETRY_COUNT=0
HEALTHY=false

while [ $RETRY_COUNT -lt $MAX_RETRIES ]; do
    RETRY_COUNT=$((RETRY_COUNT + 1))
    echo -n "Checking slot [${TARGET_SLOT}] health (attempt ${RETRY_COUNT}/${MAX_RETRIES})... "

    # Verify both backend and frontend via internal Docker health status
    TARGET_BACKEND_ID=$(docker compose -f "$COMPOSE_FILE" ps -q "backend-${TARGET_SLOT}" 2>/dev/null || true)
    TARGET_FRONTEND_ID=$(docker compose -f "$COMPOSE_FILE" ps -q "frontend-${TARGET_SLOT}" 2>/dev/null || true)

    BACKEND_STATUS='"unknown"'
    FRONTEND_STATUS='"unknown"'
    if [ -n "$TARGET_BACKEND_ID" ]; then
        BACKEND_STATUS=$(docker inspect --format='{{json .State.Health.Status}}' "$TARGET_BACKEND_ID" 2>/dev/null || echo '"unknown"')
    fi
    if [ -n "$TARGET_FRONTEND_ID" ]; then
        FRONTEND_STATUS=$(docker inspect --format='{{json .State.Health.Status}}' "$TARGET_FRONTEND_ID" 2>/dev/null || echo '"unknown"')
    fi

    if [ "$BACKEND_STATUS" = '"healthy"' ] && [ "$FRONTEND_STATUS" = '"healthy"' ]; then
        echo -e "${GREEN}HEALTHY! (backend: ${BACKEND_STATUS}, frontend: ${FRONTEND_STATUS})${NC}"
        HEALTHY=true
        break
    else
        echo -e "${YELLOW}waiting (backend: ${BACKEND_STATUS}, frontend: ${FRONTEND_STATUS})...${NC}"
        sleep 3
    fi
done

if [ "$HEALTHY" = false ]; then
    echo -e "\n${RED}======================================================================${NC}"
    echo -e "${RED}       🚨 TARGET SLOT [${TARGET_SLOT}] FAILED HEALTH VERIFICATION       ${NC}"
    echo -e "${RED}======================================================================${NC}"
    echo -e "${YELLOW}--- Target Backend Logs (tail 50) ---${NC}"
    docker compose -f "$COMPOSE_FILE" logs "backend-${TARGET_SLOT}" --tail 50 || true
    echo -e "${YELLOW}--- Target Frontend Logs (tail 50) ---${NC}"
    docker compose -f "$COMPOSE_FILE" logs "frontend-${TARGET_SLOT}" --tail 50 || true

    echo -e "\n${YELLOW}→ Shutting down unhealthy target slot [${TARGET_SLOT}]...${NC}"
    docker compose -f "$COMPOSE_FILE" stop "backend-${TARGET_SLOT}" "frontend-${TARGET_SLOT}" || true

    echo -e "${GREEN}✓ Zero downtime maintained! Active slot [${ACTIVE_SLOT}] continues serving traffic.${NC}"
    exit 1
fi

# 11. Zero-Downtime Traffic Switch via Nginx Graceful Reload
echo -e "\n${YELLOW}[6/6] Switching traffic to Slot [${TARGET_SLOT}]...${NC}"
echo "server backend-${TARGET_SLOT}:8000 max_fails=3 fail_timeout=10s;" > "${TARGET_DIR}/${UPSTREAMS_DIR}/backend.conf"
echo "server frontend-${TARGET_SLOT}:3000 max_fails=3 fail_timeout=10s;" > "${TARGET_DIR}/${UPSTREAMS_DIR}/frontend.conf"

NGINX_RUNNING=$(docker compose -f "$COMPOSE_FILE" ps --services --filter "status=running" 2>/dev/null | grep -E '^nginx$' || true)
if [ -z "$NGINX_RUNNING" ]; then
    echo -e "${CYAN}→ First-time deployment detected: Starting Nginx gateway...${NC}"
    docker compose -f "$COMPOSE_FILE" up -d nginx
    echo -e "${GREEN}✓ Nginx successfully started! Serving [${TARGET_SLOT}].${NC}"
else
    echo -e "${CYAN}→ Gracefully reloading Nginx workers...${NC}"
    if docker compose -f "$COMPOSE_FILE" exec -T nginx nginx -s reload; then
        echo -e "${GREEN}✓ Nginx successfully reloaded! New traffic is now served by [${TARGET_SLOT}].${NC}"
    else
        echo -e "${RED}[ERROR] Nginx graceful reload failed! Reverting upstream configurations...${NC}"
        echo "server backend-${ACTIVE_SLOT}:8000 max_fails=3 fail_timeout=10s;" > "${TARGET_DIR}/${UPSTREAMS_DIR}/backend.conf"
        echo "server frontend-${ACTIVE_SLOT}:3000 max_fails=3 fail_timeout=10s;" > "${TARGET_DIR}/${UPSTREAMS_DIR}/frontend.conf"
        docker compose -f "$COMPOSE_FILE" exec -T nginx nginx -s reload || true
        exit 1
    fi
fi

# 12. Public readiness verification; roll back to the still-running old slot on failure
echo -n "Verifying public gateway readiness at ${HEALTH_URL}/ready... "
sleep 2
PUBLIC_OK=false
for _ in 1 2 3 4 5 6 7 8 9 10; do
    if curl -s -f -o /dev/null --connect-timeout 2 --max-time 5 "${HEALTH_URL}/ready"; then
        PUBLIC_OK=true
        break
    fi
    sleep 3
done
if [ "$PUBLIC_OK" = true ]; then
    echo -e "${GREEN}OK! Gateway ready.${NC}"
else
    echo -e "${RED}FAILED!${NC}"
    echo -e "${RED}[ROLLBACK] Gateway not ready on [${TARGET_SLOT}]. Restoring [${ACTIVE_SLOT}] (still running).${NC}"
    echo "server backend-${ACTIVE_SLOT}:8000 max_fails=3 fail_timeout=10s;" > "${TARGET_DIR}/${UPSTREAMS_DIR}/backend.conf"
    echo "server frontend-${ACTIVE_SLOT}:3000 max_fails=3 fail_timeout=10s;" > "${TARGET_DIR}/${UPSTREAMS_DIR}/frontend.conf"
    docker compose -f "$COMPOSE_FILE" exec -T nginx nginx -s reload || true
    docker compose -f "$COMPOSE_FILE" stop "backend-${TARGET_SLOT}" "frontend-${TARGET_SLOT}" || true
    exit 1
fi

# 13. Connection Draining & Graceful Retirement of Old Slot
echo -e "\n${CYAN}→ Allowing 15s draining window for in-flight requests on [${ACTIVE_SLOT}]...${NC}"
sleep 15

echo -e "${CYAN}→ Stopping retired slot [${ACTIVE_SLOT}] containers...${NC}"
docker compose -f "$COMPOSE_FILE" stop "backend-${ACTIVE_SLOT}" "frontend-${ACTIVE_SLOT}" || true

# 14. Prune unused images while preserving layer cache
echo -e "\n${YELLOW}Cleaning up dangling images (preserving recent cache)...${NC}"
docker image prune -f --filter "until=48h" || true

echo -e "\n${GREEN}======================================================================${NC}"
echo -e "${GREEN}       🎉 ZERO-DOWNTIME DEPLOYMENT TO [${TARGET_SLOT}] COMPLETED!        ${NC}"
echo -e "${GREEN}======================================================================${NC}"
