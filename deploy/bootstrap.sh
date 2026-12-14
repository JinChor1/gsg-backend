#!/usr/bin/env bash
# One-time setup of a fresh Google Cloud e2-micro VM (Ubuntu 24.04 LTS, x86_64).
# Run from the VM's browser SSH session:
#   sudo bash bootstrap.sh <app-domain> "<deploy-public-key>"
# Idempotent: safe to re-run. Ports 80/443 are opened by the VPC firewall
# ("Allow HTTP/HTTPS traffic" when creating the VM), not on the host.
set -euo pipefail

domain="${1:?usage: sudo bash bootstrap.sh <app-domain> \"<ssh-public-key>\"}"
pubkey="${2:?pass the GitHub Actions deploy PUBLIC key as the 2nd argument}"
app_dir=/opt/gsg
export DEBIAN_FRONTEND=noninteractive

echo "==> 2 GB swap (the e2-micro has only 1 GB RAM)"
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
echo 'vm.swappiness=10' > /etc/sysctl.d/99-gsg.conf
sysctl -p /etc/sysctl.d/99-gsg.conf

echo "==> System updates, Docker, automatic security updates"
apt-get update -y
apt-get upgrade -y
apt-get install -y docker.io docker-compose-v2 unattended-upgrades
dpkg-reconfigure -f noninteractive unattended-upgrades

echo "==> Docker log rotation (30 GB disk)"
install -d /etc/docker
cat > /etc/docker/daemon.json <<'JSON'
{ "log-driver": "local", "log-opts": { "max-size": "10m", "max-file": "3" } }
JSON
systemctl enable docker
systemctl restart docker

echo "==> Deploy user (used by GitHub Actions over SSH)"
id deploy &>/dev/null || useradd --create-home --shell /bin/bash deploy
usermod -aG docker deploy
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
grep -qxF "$pubkey" /home/deploy/.ssh/authorized_keys 2>/dev/null ||
  echo "$pubkey" >> /home/deploy/.ssh/authorized_keys
chown deploy:deploy /home/deploy/.ssh/authorized_keys
chmod 600 /home/deploy/.ssh/authorized_keys

echo "==> App directory and secrets"
install -d -m 750 -o deploy -g deploy "$app_dir"
if [[ ! -f "$app_dir/.env" ]]; then
  umask 077
  cat > "$app_dir/.env" <<ENV
APP_DOMAIN=$domain
POSTGRES_PASSWORD=$(openssl rand -hex 24)
REDIS_PASSWORD=$(openssl rand -hex 24)
RATE_LIMIT_MAX=300
API_TAG=latest
WEB_TAG=latest
ENV
  chown deploy:deploy "$app_dir/.env"
  echo "Created $app_dir/.env with random passwords (stays on this server)."
fi

echo "==> Nightly database backup at 03:00"
cron_line="0 3 * * * $app_dir/backup.sh >> $app_dir/backup.log 2>&1"
(crontab -u deploy -l 2>/dev/null | grep -vF backup.sh; echo "$cron_line") | crontab -u deploy -

echo "Done. Next: add the GitHub secrets, then tag a backend release (it uploads the stack files)."
