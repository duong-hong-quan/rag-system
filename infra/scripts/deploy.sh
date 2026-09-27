#!/usr/bin/env bash
# ==============================================================================
# Automated Deployment Script for RAG System on VPS
# Executed either manually or by GitHub Actions CD Workflow
# ==============================================================================

set -euo pipefail

export RED="${RED:-\033[0;31m}"
export GREEN="${GREEN:-\033[0;32m}"
export YELLOW="${YELLOW:-\033[1;33m}"
export BLUE="${BLUE:-\033[0;34m}"
export NC="${NC:-\033[0m}" # No Color
if [ -n "${1:-}" ]; then
    TARGET_DIR="$1"
elif [ -d "/var/www/rag.mon-edu.uk/rag-system" ]; then
    TARGET_DIR="/var/www/rag.mon-edu.uk/rag-system"
else
    SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
    TARGET_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
fi

echo -e "${BLUE}======================================================${NC}"
echo -e "${BLUE}          Deploying RAG System to VPS                 ${NC}"
echo -e "${BLUE}======================================================${NC}"

# 1. Navigate to deployment directory
if [ ! -d "$TARGET_DIR" ]; then
    echo -e "${RED}[ERROR] Target directory $TARGET_DIR does not exist!${NC}"
    exit 1
fi
cd "$TARGET_DIR"

# 2. Check for .env file
if [ ! -f ".env" ]; then
    echo -e "${RED}[ERROR] .env file not found in $TARGET_DIR!${NC}"
    echo -e "${YELLOW}Please create it first: cp .env.production.example .env && nano .env${NC}"
    exit 1
fi

# 3. Pull latest code from main
echo -e "\n${YELLOW}[1/5] Fetching latest changes from Git...${NC}"
git fetch origin main
git checkout main
git pull origin main

# 4. Build containers
echo -e "\n${YELLOW}[2/5] Building Docker images (BuildKit enabled)...${NC}"
export DOCKER_BUILDKIT=1
export COMPOSE_DOCKER_CLI_BUILD=1
docker compose -f infra/docker-compose.yml build --parallel

# 5. Start/Update services
echo -e "\n${YELLOW}[3/5] Starting application services...${NC}"
docker compose -f infra/docker-compose.yml up -d --remove-orphans

# 6. Verify healthcheck
echo -e "\n${YELLOW}[4/5] Waiting for services to initialize and verify health...${NC}"
MAX_RETRIES=20
RETRY_COUNT=0
HEALTHY=false

# Read port from .env or default to 3002
APP_PORT=$(grep -E '^APP_PORT=' .env | cut -d '=' -f2 | tr -d ' "' || echo "3002")
if [ -z "$APP_PORT" ]; then APP_PORT="3002"; fi

HEALTH_URL="http://127.0.0.1:${APP_PORT}/api/health"

while [ $RETRY_COUNT -lt $MAX_RETRIES ]; do
    RETRY_COUNT=$((RETRY_COUNT + 1))
    echo -n "Checking ${HEALTH_URL} (attempt ${RETRY_COUNT}/${MAX_RETRIES})... "
    if curl -s -f -o /dev/null "${HEALTH_URL}"; then
        echo -e "${GREEN}OK!${NC}"
        HEALTHY=true
        break
    else
        echo -e "${YELLOW}waiting...${NC}"
        sleep 5
    fi
done

if [ "$HEALTHY" = false ]; then
    echo -e "${RED}[ERROR] Health check failed after ${MAX_RETRIES} attempts!${NC}"
    echo -e "${YELLOW}Backend container logs:${NC}"
    docker compose -f infra/docker-compose.yml logs backend --tail 50
    exit 1
fi

# 7. Clean up dangling images
echo -e "\n${YELLOW}[5/5] Cleaning up unused docker resources...${NC}"
docker image prune -f

echo -e "\n${GREEN}======================================================${NC}"
echo -e "${GREEN}       ✓ Deployment successfully completed!          ${NC}"
echo -e "${GREEN}======================================================${NC}"
