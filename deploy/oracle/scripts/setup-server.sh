#!/usr/bin/env bash
# One-time preparation of a fresh Oracle Cloud Ubuntu 24.04 server for WatchTogether.
# Run as the default "ubuntu" user:   bash deploy/oracle/scripts/setup-server.sh
#
# It: installs security updates (and turns on automatic ones, with a nightly reboot
# window when a kernel update needs it), installs Docker from Ubuntu's own packages,
# opens the ports WatchTogether needs in the server's firewall, adds a swap file, and
# makes sure SSH only accepts keys. Safe to run again.
#
# The OTHER firewall — Oracle's "security list" in the web console — must allow the
# same ports; see docs/ORACLE.md (step 3).
set -euo pipefail

REBOOT_TIME="${REBOOT_TIME:-04:30}"

if [ "$(id -u)" -eq 0 ]; then
  echo "Run this as the normal 'ubuntu' user (it uses sudo where needed)." >&2
  exit 1
fi

echo "▶ Updating the system…"
sudo apt-get update -y
sudo DEBIAN_FRONTEND=noninteractive apt-get upgrade -y
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y \
  docker.io docker-compose-v2 git unattended-upgrades iptables-persistent openssl curl

echo "▶ Automatic security updates (reboot at ${REBOOT_TIME} only when required)…"
sudo tee /etc/apt/apt.conf.d/52watchtogether-upgrades >/dev/null <<EOF
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "${REBOOT_TIME}";
Unattended-Upgrade::Remove-Unused-Kernel-Packages "true";
EOF
sudo tee /etc/apt/apt.conf.d/20auto-upgrades >/dev/null <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF

echo "▶ Docker…"
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"

echo "▶ Firewall on the server (80/443 TCP web, 7881 TCP + 7882 UDP voice/video)…"
# Oracle's Ubuntu images reject everything not explicitly allowed (rules in
# /etc/iptables/rules.v4). Insert ACCEPT rules before that final REJECT.
open_port() {
  local proto="$1" port="$2"
  if ! sudo iptables -C INPUT -p "$proto" -m state --state NEW --dport "$port" -j ACCEPT 2>/dev/null; then
    sudo iptables -I INPUT 6 -p "$proto" -m state --state NEW --dport "$port" -j ACCEPT
  fi
}
open_port tcp 80
open_port tcp 443
open_port tcp 7881
open_port udp 7882
sudo netfilter-persistent save

echo "▶ Swap file (2 GB, helps while building the app)…"
if ! swapon --show | grep -q /swapfile; then
  sudo fallocate -l 2G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile >/dev/null
  sudo swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

echo "▶ SSH: keys only, no root login…"
sudo tee /etc/ssh/sshd_config.d/60-watchtogether.conf >/dev/null <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
EOF
sudo systemctl reload ssh || sudo systemctl reload sshd || true

echo
echo "✔ Server ready. Log out and back in once (so the docker group applies), then:"
echo "    cd ~/watchtogether/deploy/oracle"
echo "    scripts/init-env.sh <app-domain> <livekit-domain> <email>"
echo "    docker compose up -d --build"
