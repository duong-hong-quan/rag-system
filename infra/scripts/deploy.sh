#!/usr/bin/env bash
# ==============================================================================
# Optimized Automated Deployment Script for RAG System on VPS
# Executed either manually or by GitHub Actions CD Workflow
# Features:
#  - Concurrency locking (flock) to prevent overlapping deploys
#  - Smart selective build (only builds backend/frontend if code changed)
#  - Docker BuildKit layer caching
#  - Fast health verification with immediate diagnostic logs
#  - Cache-aware image pruning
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

echo -e "${BLUE}======================================================${NC}"
echo -e "${BLUE}       🚀 Optimized RAG System VPS Deployment          ${NC}"
echo -e "${BLUE}======================================================${NC}"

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

# 4. Fetch latest changes from Git and detect modified services
echo -e "\n${YELLOW}[1/5] Fetching latest changes from Git...${NC}"
OLD_COMMIT=$(git rev-parse HEAD 2>/dev/null || echo "initial")
git fetch origin main
git checkout main
git pull origin main
NEW_COMMIT=$(git rev-parse HEAD 2>/dev/null || echo "head")

rollback_and_exit() {
    local EXIT_CODE="${1:-1}"
    echo -e "\n${RED}======================================================${NC}"
    echo -e "${RED}       🚨 DEPLOYMENT FAILED - INITIATING ROLLBACK      ${NC}"
    echo -e "${RED}======================================================${NC}"

    if [ "$OLD_COMMIT" != "initial" ] && [ "$OLD_COMMIT" != "$NEW_COMMIT" ]; then
        echo -e "${YELLOW}→ Rolling back repository to healthy commit ${OLD_COMMIT:0:8}...${NC}"
        git checkout "$OLD_COMMIT" 2>/dev/null || git reset --hard "$OLD_COMMIT"

        echo -e "${YELLOW}→ Rebuilding and restoring previously healthy containers...${NC}"
        docker compose -f infra/docker-compose.yml up -d --build --remove-orphans

        echo -e "${CYAN}→ Verifying restored service health...${NC}"
        sleep 5
        if curl -s -f -o /dev/null --connect-timeout 2 --max-time 4 "${HEALTH_URL}"; then
            echo -e "${GREEN}✓ Successfully rolled back to ${OLD_COMMIT:0:8}. System is operational.${NC}"
        else
            echo -e "${RED}⚠️ Rollback executed, but health check failed. Manual inspection required.${NC}"
        fi
    else
        echo -e "${YELLOW}No previous distinct commit available for rollback.${NC}"
    fi

    exit "$EXIT_CODE"
}

BUILD_BACKEND=false
BUILD_FRONTEND=false
RELOAD_NGINX=false

if [ "$FORCE_REBUILD" = true ] || [ "$OLD_COMMIT" = "initial" ] || [ "$OLD_COMMIT" = "$NEW_COMMIT" ]; then
    if [ "$FORCE_REBUILD" = true ]; then
        echo -e "${CYAN}→ Force rebuild requested. Rebuilding all services...${NC}"
        BUILD_BACKEND=true
        BUILD_FRONTEND=true
        RELOAD_NGINX=true
    else
        echo -e "${CYAN}→ Git is already up-to-date (${NEW_COMMIT:0:8}). Checking container statuses...${NC}"
        # If containers aren't running, build and start
        if ! docker compose -f infra/docker-compose.yml ps --services --filter "status=running" | grep -q "backend"; then
            BUILD_BACKEND=true
            BUILD_FRONTEND=true
            RELOAD_NGINX=true
        fi
    fi
else
    CHANGED_FILES=$(git diff --name-only "$OLD_COMMIT" "$NEW_COMMIT" 2>/dev/null || true)
    echo -e "${CYAN}→ Commits: ${OLD_COMMIT:0:8} → ${NEW_COMMIT:0:8}${NC}"

    if echo "$CHANGED_FILES" | grep -qE '^(backend/|infra/docker/backend|infra/docker-compose)'; then
        BUILD_BACKEND=true
    fi
    if echo "$CHANGED_FILES" | grep -qE '^(frontend/|infra/docker/frontend|infra/docker-compose)'; then
        BUILD_FRONTEND=true
    fi
    if echo "$CHANGED_FILES" | grep -qE '^(infra/docker/nginx|infra/docker-compose)'; then
        RELOAD_NGINX=true
    fi
fi

# 5. Build only modified containers (with BuildKit enabled)
echo -e "\n${YELLOW}[2/5] Building Docker images (BuildKit enabled)...${NC}"
export DOCKER_BUILDKIT=1
export COMPOSE_DOCKER_CLI_BUILD=1

SERVICES_TO_BUILD=()
if [ "$BUILD_BACKEND" = true ]; then
    SERVICES_TO_BUILD+=("backend")
fi
if [ "$BUILD_FRONTEND" = true ]; then
    SERVICES_TO_BUILD+=("frontend")
fi

if [ ${#SERVICES_TO_BUILD[@]} -gt 0 ]; then
    echo -e "${CYAN}→ Building modified services: ${SERVICES_TO_BUILD[*]}${NC}"
    docker compose -f infra/docker-compose.yml build --parallel "${SERVICES_TO_BUILD[@]}"
else
    echo -e "${GREEN}✓ No service code changes detected. Skipping container builds!${NC}"
fi

# 5b. Pre-flight check: Test and apply database migrations BEFORE updating running backend
if [ "$BUILD_BACKEND" = true ]; then
    echo -e "\n${YELLOW}[Pre-flight] Testing and applying database migrations...${NC}"
    if ! docker compose -f infra/docker-compose.yml run --rm backend alembic upgrade head; then
        echo -e "\n${RED}[CRITICAL] Database migration failed during pre-flight check!${NC}"
        echo -e "${RED}Existing backend container is untouched. Rolling back to avoid downtime.${NC}"
        rollback_and_exit 1
    fi
    echo -e "${GREEN}✓ Pre-flight database migrations applied successfully.${NC}"
fi

# 6. Start / Update services with minimal downtime
echo -e "\n${YELLOW}[3/5] Updating running services...${NC}"
if [ "$BUILD_BACKEND" = true ] && [ "$BUILD_FRONTEND" = false ]; then
    docker compose -f infra/docker-compose.yml up -d --no-deps backend
elif [ "$BUILD_FRONTEND" = true ] && [ "$BUILD_BACKEND" = false ]; then
    docker compose -f infra/docker-compose.yml up -d --no-deps frontend
    if [ "$RELOAD_NGINX" = true ]; then
        docker compose -f infra/docker-compose.yml up -d --no-deps nginx
    fi
else
    docker compose -f infra/docker-compose.yml up -d --remove-orphans
fi

# 7. Fast Health Verification
echo -e "\n${YELLOW}[4/5] Verifying application health...${NC}"
MAX_RETRIES=24
RETRY_COUNT=0
HEALTHY=false

while [ $RETRY_COUNT -lt $MAX_RETRIES ]; do
    RETRY_COUNT=$((RETRY_COUNT + 1))
    echo -n "Checking ${HEALTH_URL} (attempt ${RETRY_COUNT}/${MAX_RETRIES})... "
    if curl -s -f -o /dev/null --connect-timeout 2 --max-time 4 "${HEALTH_URL}"; then
        echo -e "${GREEN}OK!${NC}"
        HEALTHY=true
        break
    else
        echo -e "${YELLOW}waiting...${NC}"
        sleep 4
    fi
done

if [ "$HEALTHY" = false ]; then
    echo -e "\n${RED}[ERROR] Health check failed after ${MAX_RETRIES} attempts!${NC}"
    echo -e "${YELLOW}--- Backend container logs (tail 50) ---${NC}"
    docker compose -f infra/docker-compose.yml logs backend --tail 50
    echo -e "${YELLOW}--- Frontend container logs (tail 50) ---${NC}"
    docker compose -f infra/docker-compose.yml logs frontend --tail 50
    rollback_and_exit 1
fi

# 8. Clean up dangling images while preserving layer cache
echo -e "\n${YELLOW}[5/5] Cleaning up unused docker resources (preserving recent cache)...${NC}"
docker image prune -f --filter "until=48h" || true

echo -e "\n${GREEN}======================================================${NC}"
echo -e "${GREEN}       ✓ Deployment successfully completed!          ${NC}"
echo -e "${GREEN}======================================================${NC}"
