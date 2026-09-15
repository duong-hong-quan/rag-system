#!/usr/bin/env bash
set -e

echo "=== Cấu hình WireGuard VPN cho OpenProject Sync ==="

# Determine repository root based on script location
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

CANDIDATES=(
  "$REPO_ROOT/infra/docker/wireguard/wg0.conf"
  "$REPO_ROOT/docker/wireguard/wg0.conf"
  "$PWD/docker/wireguard/wg0.conf"
  "$PWD/infra/docker/wireguard/wg0.conf"
  "/etc/wireguard/wg0.conf"
)

CONF_SRC=""
for cand in "${CANDIDATES[@]}"; do
  if [ -f "$cand" ] && [ -s "$cand" ]; then
    CONF_SRC="$cand"
    break
  fi
done

# If not found directly on host disk, try extracting directly from database via backend container
if [ -z "$CONF_SRC" ]; then
  echo "Đang kiểm tra cấu hình WireGuard được lưu trong cơ sở dữ liệu..."
  TMP_EXTRACT="/tmp/wg0_extracted.conf"
  # Try docker compose exec to dump wireguard_conf from DB
  if docker compose -f "$REPO_ROOT/infra/docker-compose.yml" exec -T backend python -c '
from ragapp.core.db import get_engine
from sqlalchemy import text
engine = get_engine()
with engine.connect() as conn:
    row = conn.execute(text("SELECT wireguard_conf FROM openproject_configs WHERE wireguard_conf IS NOT NULL ORDER BY created_at DESC LIMIT 1")).fetchone()
    if row and row[0]:
        print(row[0].strip())
' > "$TMP_EXTRACT" 2>/dev/null; then
    if [ -s "$TMP_EXTRACT" ] && grep -qi "\[Interface\]" "$TMP_EXTRACT"; then
      mkdir -p "$REPO_ROOT/infra/docker/wireguard"
      mv "$TMP_EXTRACT" "$REPO_ROOT/infra/docker/wireguard/wg0.conf"
      CONF_SRC="$REPO_ROOT/infra/docker/wireguard/wg0.conf"
      echo "Đã trích xuất thành công cấu hình WireGuard từ Database!"
    else
      rm -f "$TMP_EXTRACT"
    fi
  fi
fi

if [ -n "$CONF_SRC" ] && [ -f "$CONF_SRC" ]; then
  echo "Tìm thấy file cấu hình: $CONF_SRC"
  sudo mkdir -p /etc/wireguard
  if [ "$CONF_SRC" != "/etc/wireguard/wg0.conf" ]; then
    sudo cp "$CONF_SRC" /etc/wireguard/wg0.conf
  fi
  sudo chmod 600 /etc/wireguard/wg0.conf
  echo "Đã sẵn sàng cấu hình tại /etc/wireguard/wg0.conf"
  
  if command -v wg-quick &> /dev/null; then
    echo "Khởi động giao thức WireGuard wg0..."
    sudo wg-quick down wg0 2>/dev/null || true
    sudo wg-quick up wg0
    echo "WireGuard VPN đã kết nối thành công!"
  else
    echo "Lưu ý: Máy chủ chưa có wg-quick. Hãy cài đặt WireGuard:"
    echo "  - Trên Ubuntu/Debian: sudo apt update && sudo apt install -y wireguard resolvconf"
    echo "  - Trên Fedora/RHEL: sudo dnf install -y wireguard-tools"
  fi
else
  echo "Chưa có file cấu hình WireGuard. Vui lòng upload qua giao diện Settings hoặc đặt tại infra/docker/wireguard/wg0.conf"
fi
