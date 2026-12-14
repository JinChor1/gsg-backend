#!/usr/bin/env bash
# One-time setup of a fresh Oracle Cloud Ubuntu 24.04 VM. Run as the default
# 'ubuntu' user:   sudo bash bootstrap.sh <app-domain> "<deploy-public-key>"
# Idempotent: safe to re-run.
set -euo pipefail

domain="${1:?usage: sudo bash bootstrap.sh <app-domain> \"<ssh-public-key>\"}"
pubkey="${2:?pass the GitHub Actions deploy PUBLIC key as the 2nd argument}"
app_dir=/opt/gsg

echo "==> Host firewall: allow HTTP/HTTPS (Oracle images only allow SSH by default)"
# Done before installing Docker so the saved rules don't include Docker's own chains.
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y iptables-persistent
allow() { iptables -C INPUT "$@" -j ACCEPT 2>/dev/null || iptables -I INPUT 6 "$@" -j ACCEPT; }
allow -p tcp -m state --state NEW --dport 80
allow -p tcp -m state --state NEW --dport 443
allow -p udp --dport 443 # HTTP/3
netfilter-persistent save

echo "==> System updates and packages"
apt-get upgrade -y
apt-get install -y docker.io docker-compose-v2 unattended-upgrades
systemctl enable --now docker
dpkg-reconfigure -f noninteractive unattended-upgrades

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
