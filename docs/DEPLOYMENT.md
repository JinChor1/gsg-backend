# Deployment — Oracle Cloud Always Free VPS

The whole stack (Postgres, Redis, Express API, React web, Caddy for HTTPS) runs on **one Oracle Cloud Always Free VM** with Docker Compose. Releases are deployed by GitHub Actions when a `vX.Y.Z` tag is pushed on `main`.

```
                   Internet (80/443)
                          │
                 ┌────────▼────────┐  Oracle VM (Ubuntu 24.04, arm64) — /opt/gsg
                 │      Caddy      │  automatic HTTPS, zstd/gzip, security headers
                 └───┬─────────┬───┘
            /api/*, /health/*   everything else
                 ┌───▼───┐ ┌───▼───┐
                 │  api  │ │  web  │  ghcr.io/jinchor1/gsg-backend:<tag> / gsg-frontend:<tag>
                 └─┬───┬─┘ └───────┘
          ┌────────▼┐ ┌▼──────┐
          │postgres │ │ redis │     private network only, never exposed
          └─────────┘ └───────┘
```

Files (in this repo, `deploy/`): `docker-compose.prod.yml`, `Caddyfile`, `deploy.sh` (server-side deploy with rollback), `backup.sh` (nightly `pg_dump`, 14 days), `bootstrap.sh` (one-time server setup), `.env.example`.

## What you need to provide

| Item                                                              | Where it goes                                                      | Share with Claude?              |
| ----------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------- |
| Oracle Cloud account + VM (steps 1–3)                             | Oracle                                                             | —                               |
| VM **public IP**                                                  | DNS / `DEPLOY_HOST` secret                                         | Yes, fine to share              |
| **Domain** to use (your own, or free `<ip-with-dashes>.sslip.io`) | `APP_URL` variable, bootstrap arg                                  | Yes                             |
| Deploy SSH **private key**                                        | GitHub secret `DEPLOY_SSH_KEY`                                     | **No — never paste it in chat** |
| Server host key (`known_hosts` line)                              | GitHub secret `DEPLOY_KNOWN_HOSTS`                                 | Not needed                      |
| Database/Redis passwords                                          | Generated on the server by `bootstrap.sh`, stay in `/opt/gsg/.env` | **No**                          |

You set the secrets yourself with `gh secret set` (step 6), so no secret ever passes through chat.

## 1. Create the Oracle Cloud account

1. Sign up at <https://www.oracle.com/cloud/free/>. A card is needed for identity verification; Always Free resources are not charged.
2. **Home region** cannot be changed later. Pick the one closest to your users (Singapore `ap-singapore-1` for SG). If Ampere capacity is unavailable there, a nearby region with more capacity (e.g. Tokyo, Seoul, Mumbai) works too — at the cost of some latency.
3. Recommended: **upgrade to Pay As You Go** (Billing → Upgrade). You still pay nothing within Always Free limits, but it (a) stops Oracle reclaiming "idle" Always Free VMs and (b) makes Ampere capacity much easier to get. Then create a **budget alert** (Billing → Budgets, e.g. US$1) so you are told about any accidental charge.

## 2. Create the VM

Compute → Instances → **Create instance**:

- **Image:** Canonical Ubuntu 24.04 (the default aarch64 build for Ampere).
- **Shape:** Ampere → `VM.Standard.A1.Flex`, **2 OCPU / 12 GB** (Always Free allows up to 4 OCPU / 24 GB in total; 2/12 leaves room for a second VM). Plenty for this stack.
- **Networking:** create a new VCN with a public subnet; **Assign a public IPv4 address**.
- **SSH keys:** upload _your personal_ public key (e.g. `~/.ssh/id_ed25519.pub`) — this is your admin login as `ubuntu`, separate from the deploy key.
- **Boot volume:** 50 GB (Always Free total is 200 GB).

"Out of capacity"? Retry later or another availability domain; this is common on free accounts and disappears after upgrading to Pay As You Go.

Optional: Networking → IP Management → convert the ephemeral public IP to a **reserved** IP so it survives re-creating the VM.

## 3. Open ports in Oracle's network firewall

Networking → Virtual Cloud Networks → your VCN → Security Lists → Default → **Add Ingress Rules** (source `0.0.0.0/0`):

| Protocol | Port | Why                                       |
| -------- | ---- | ----------------------------------------- |
| TCP      | 80   | HTTP (Let's Encrypt challenge + redirect) |
| TCP      | 443  | HTTPS                                     |
| UDP      | 443  | HTTP/3 (optional)                         |

SSH (22) is already open. The VM's own iptables firewall is opened by `bootstrap.sh`.

## 4. Choose the domain

- **Own domain:** create an `A` record `gsg.example.com → <public IP>`.
- **No domain:** use `<ip-with-dashes>.sslip.io`, e.g. IP `203.0.113.10` → `203-0-113-10.sslip.io`. Works with HTTPS out of the box, no setup.

Caddy obtains the TLS certificate automatically on first start; DNS must already point at the VM.

## 5. Bootstrap the server (once)

On your PC (PowerShell), create the key GitHub Actions will use to log in as `deploy`:

```powershell
ssh-keygen -t ed25519 -f $HOME\.ssh\gsg_deploy -C gsg-deploy -N '""'
```

Copy the bootstrap script and run it (replace IP and domain):

```powershell
scp deploy/bootstrap.sh ubuntu@203.0.113.10:
$pub = Get-Content $HOME\.ssh\gsg_deploy.pub
ssh ubuntu@203.0.113.10 "sudo bash bootstrap.sh 203-0-113-10.sslip.io '$pub'"
```

It: opens 80/443 in iptables, updates the OS, installs Docker + Compose and unattended security upgrades, creates the `deploy` user (docker group, your deploy key), creates `/opt/gsg/.env` with random Postgres/Redis passwords, and schedules a nightly backup at 03:00. Safe to re-run.

Check the deploy login works:

```powershell
ssh -i $HOME\.ssh\gsg_deploy deploy@203.0.113.10 "docker ps"
```

## 6. Add GitHub secrets (you run these; values never leave your PC)

Both repos have a `production` environment (only `v*` tags may deploy to it). Set the same values on both:

```powershell
$ip = "203.0.113.10"
$url = "https://203-0-113-10.sslip.io"
ssh-keyscan -t ed25519 $ip | Out-File -Encoding ascii $HOME\.ssh\gsg_known_hosts
foreach ($repo in "JinChor1/gsg-backend", "JinChor1/gsg-frontend") {
  gh secret set DEPLOY_HOST --env production -R $repo --body $ip
  gh secret set DEPLOY_USER --env production -R $repo --body deploy
  Get-Content -Raw $HOME\.ssh\gsg_deploy | gh secret set DEPLOY_SSH_KEY --env production -R $repo
  Get-Content -Raw $HOME\.ssh\gsg_known_hosts | gh secret set DEPLOY_KNOWN_HOSTS --env production -R $repo
  gh variable set APP_URL --env production -R $repo --body $url
}
```

Compare the `ssh-keyscan` fingerprint with the one you accepted on your first `ssh ubuntu@…` login (`ssh-keygen -lf $HOME\.ssh\gsg_known_hosts`).

## 7. First release

Order matters the first time: **backend first** (it uploads the stack files), then frontend.

```bash
# 1. Release PR: dev_main -> main ("Create a merge commit"), wait for green checks, merge.
# 2. Tag main:
git switch main && git pull
git tag -a v0.1.0 -m "v0.1.0"
git push origin v0.1.0
```

Watch it: `gh run watch -R JinChor1/gsg-backend`. Then do the same in `gsg-frontend`.
The Release workflow: verifies the tag is on `main` → runs the full CI suite → builds the arm64 image and pushes it to GHCR → uploads stack files (backend) → `deploy.sh` pulls the image, runs migrations (backend), restarts the service and waits for its healthcheck (automatic rollback on failure) → smoke-tests `APP_URL` → creates the GitHub Release with generated notes.

## Operations

SSH in as `deploy` and `cd /opt/gsg`, then:

| Task          | Command                                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------ |
| Status        | `docker compose -f docker-compose.prod.yml ps`                                                                     |
| Logs          | `docker compose -f docker-compose.prod.yml logs -f api` (or `web`, `caddy`)                                        |
| Roll back     | `./deploy.sh api v0.1.0` (any previously released tag)                                                             |
| Manual backup | `./backup.sh` (files in `/opt/gsg/backups`)                                                                        |
| Restore       | `gunzip -c backups/<file>.sql.gz \| docker compose -f docker-compose.prod.yml exec -T postgres psql -U gsg -d gsg` |
| DB shell      | `docker compose -f docker-compose.prod.yml exec postgres psql -U gsg -d gsg`                                       |

Notes:

- Migrations are forward-only; rollbacks restart old code on the new schema, so keep schema changes backward compatible (expand → migrate → contract).
- Backups live on the same VM. For real data, also copy them off-box (e.g. OCI Object Storage, 20 GB Always Free).
- If automated API graders hit the server hard, raise `RATE_LIMIT_MAX` in `/opt/gsg/.env` and run `./deploy.sh api <current tag>`.
