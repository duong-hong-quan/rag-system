#!/usr/bin/env bash
# ==============================================================================
# VPS Initial Setup Script for RAG System
# Compatible with Ubuntu 22.04 / 24.04 LTS & Debian 11 / 12
# Run this on your VPS as root:
#   curl -fsSL <raw-url-to-script> | bash
#   OR: bash setup-vps.sh
# ==============================================================================

set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

echo -e "${BLUE}======================================================${NC}"
echo -e "${BLUE}       RAG System - Automated VPS Setup Script        ${NC}"
echo -e "${BLUE}======================================================${NC}"

# Check for root privileges
if [ "$EUID" -ne 0 ]; then
    echo -e "${RED}[ERROR] Please run this script as root (or with sudo).${NC}"
    exit 1
fi

# 1. Update system packages
echo -e "\n${YELLOW}[1/6] Updating system packages...${NC}"
apt-get update -y
apt-get upgrade -y
apt-get install -y curl wget git ufw ca-certificates gnupg lsb-release

# 2. Configure Swap (Crucial to prevent OOM when building Next.js or PyTorch)
echo -e "\n${YELLOW}[2/6] Checking Swap memory...${NC}"
CURRENT_SWAP=$(free -m | awk '/^Swap:/ {print $2}')
if [ "$CURRENT_SWAP" -lt 2000 ]; then
    echo -e "${YELLOW}Swap memory is less than 2GB (${CURRENT_SWAP}MB). Creating a 4GB swapfile...${NC}"
    if [ ! -f /swapfile ]; then
        fallocate -l 4G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=4096
        chmod 600 /swapfile
        mkswap /swapfile
        swapon /swapfile
        if ! grep -q '/swapfile' /etc/fstab; then
            echo '/swapfile none swap sw 0 0' >> /etc/fstab
        fi
        echo -e "${GREEN}✓ 4GB swapfile created and enabled successfully.${NC}"
    fi
else
    echo -e "${GREEN}✓ Swap memory is already sufficient (${CURRENT_SWAP}MB).${NC}"
fi

# 3. Install Docker Engine & Docker Compose Plugin
echo -e "\n${YELLOW}[3/6] Installing Docker & Docker Compose...${NC}"
if ! command -v docker &> /dev/null; then
    install -m 0755 -d /etc/apt/keyrings
    curl -fsSL https://download.docker.com/linux/$(lsb_release -is | tr '[:upper:]' '[:lower:]')/gpg -o /etc/apt/keyrings/docker.asc
    chmod a+r /etc/apt/keyrings/docker.asc

    echo \
      "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/$(lsb_release -is | tr '[:upper:]') \
      $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | \
      tee /etc/apt/sources.list.d/docker.list > /dev/null

    apt-get update -y
    apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
    systemctl enable docker
    systemctl start docker
    echo -e "${GREEN}✓ Docker successfully installed.${NC}"
else
    echo -e "${GREEN}✓ Docker is already installed: $(docker --version)${NC}"
fi

# 4. Configure UFW Firewall
echo -e "\n${YELLOW}[4/6] Configuring UFW Firewall...${NC}"
ufw default deny incoming
ufw default allow outgoing
ufw allow ssh
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
echo -e "${GREEN}✓ Firewall enabled allowing SSH (22), HTTP (80), HTTPS (443).${NC}"

# 5. Setup Project Directory
DEPLOY_DIR="${1:-/var/www/rag.mon-edu.uk/rag-system}"
echo -e "\n${YELLOW}[5/6] Creating deployment directory at ${DEPLOY_DIR}...${NC}"
mkdir -p "${DEPLOY_DIR}"
chmod 755 "${DEPLOY_DIR}"

# 6. Generate SSH Key for GitHub CI/CD (Optional Helper)
echo -e "\n${YELLOW}[6/6] Generating Deploy Key for GitHub Actions...${NC}"
DEPLOY_KEY_PATH="/root/.ssh/rag_deploy_key"
mkdir -p /root/.ssh
chmod 700 /root/.ssh

if [ ! -f "$DEPLOY_KEY_PATH" ]; then
    ssh-keygen -t ed25519 -C "github-actions-cd@ragapp" -f "$DEPLOY_KEY_PATH" -N ""
    cat "${DEPLOY_KEY_PATH}.pub" >> /root/.ssh/authorized_keys
    chmod 600 /root/.ssh/authorized_keys
    echo -e "${GREEN}✓ Dedicated deploy key generated.${NC}"
else
    echo -e "${GREEN}✓ Deploy key already exists at ${DEPLOY_KEY_PATH}.${NC}"
fi

echo -e "\n${GREEN}======================================================${NC}"
echo -e "${GREEN}       ✓ VPS Environment Setup Completed!             ${NC}"
echo -e "${GREEN}======================================================${NC}"
echo -e "\n${YELLOW}NEXT STEPS FOR GITHUB ACTIONS CI/CD:${NC}"
echo -e "1. Clone your repository into ${DEPLOY_DIR}:"
echo -e "   ${BLUE}cd ${DEPLOY_DIR} && git clone <YOUR_GIT_REPO_URL> .${NC}"
echo -e "2. Create the production .env file:"
echo -e "   ${BLUE}cp .env.production.example .env && nano .env${NC}"
echo -e "3. Add these Secrets to your GitHub Repository (Settings -> Secrets and variables -> Actions):"
echo -e "   - ${BLUE}VPS_HOST${NC}: $(curl -s ifconfig.me || hostname -I | awk '{print $1}')"
echo -e "   - ${BLUE}VPS_USERNAME${NC}: root"
echo -e "   - ${BLUE}VPS_PORT${NC}: 22"
echo -e "   - ${BLUE}VPS_SSH_KEY${NC}: (Copy the private key output below)"
echo -e "\n${YELLOW}--- BEGIN VPS_SSH_KEY (Copy everything between lines) ---${NC}"
cat "${DEPLOY_KEY_PATH}"
echo -e "${YELLOW}--- END VPS_SSH_KEY ---${NC}\n"
