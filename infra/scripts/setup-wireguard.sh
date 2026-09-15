#!/usr/bin/env bash
set -e

echo "=== Cấu hình WireGuard VPN cho OpenProject Sync ==="

CONF_SRC="infra/docker/wireguard/wg0.conf"
if [ ! -f "$CONF_SRC" ]; then
  CONF_SRC="backend/data/wireguard/wg0.conf"
fi

if [ -f "$CONF_SRC" ]; then
  echo "Tìm thấy file cấu hình: $CONF_SRC"
  sudo mkdir -p /etc/wireguard
  sudo cp "$CONF_SRC" /etc/wireguard/wg0.conf
  sudo chmod 600 /etc/wireguard/wg0.conf
  echo "Đã sao chép vào /etc/wireguard/wg0.conf"
  
  if command -v wg-quick &> /dev/null; then
    echo "Khởi động giao thức WireGuard wg0..."
    sudo wg-quick down wg0 2>/dev/null || true
    sudo wg-quick up wg0
    echo "WireGuard VPN đã kết nối thành công!"
  else
    echo "Gợi ý: Cài đặt WireGuard bằng: sudo apt update && sudo apt install -y wireguard"
  fi
else
  echo "Chưa có file cấu hình WireGuard. Vui lòng upload qua giao diện Settings hoặc đặt tại infra/docker/wireguard/wg0.conf"
fi
