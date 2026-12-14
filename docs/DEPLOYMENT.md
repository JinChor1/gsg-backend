# Deployment — Google Cloud free tier VM

The whole stack (Postgres, Redis, Express API, React web, Caddy for HTTPS) runs on **one Google Cloud `e2-micro` VM** (free tier) with Docker Compose. Releases are deployed by GitHub Actions when a `vX.Y.Z` tag is pushed on `main`.

```
                   Internet (80/443)
                          │
                 ┌────────▼────────┐  e2-micro VM (Ubuntu 24.04, x86_64, 1 GB RAM + 2 GB swap) — /opt/gsg
                 │      Caddy      │  automatic HTTPS, zstd/gzip, security headers
                 └───┬─────────┬───┘
            /api/*, /health/*   everything else
                 ┌───▼───┐ ┌───▼───┐
                 │  api  │ │  web  │  ghcr.io/jinchor1/gsg-backend:<tag> / gsg-frontend:<tag>
                 └─┬───┬─┘ └───────┘
          ┌────────▼┐ ┌▼──────┐
          │postgres │ │ redis │     private Docker network only, never exposed
          └─────────┘ └───────┘
```

Files (this repo, `deploy/`): `docker-compose.prod.yml` (memory-limited for 1 GB), `Caddyfile`, `deploy.sh` (server-side deploy with rollback), `backup.sh` (nightly `pg_dump`, 14 days), `bootstrap.sh` (one-time server setup), `.env.example`.

## Free tier: what is free and what is not

Google's always-free tier gives, per billing account per month: **one `e2-micro` VM** in `us-west1` (Oregon), `us-central1` (Iowa) or `us-east1` (South Carolina), **30 GB standard persistent disk**, and **1 GB outbound traffic** from North America.

Ways to get billed by accident:

| Trap                                      | Avoid it by                                                                                                                                                                               |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Region outside the three above            | Use **`us-west1`** (closest to Singapore)                                                                                                                                                 |
| Disk type "Balanced" (the default) or SSD | Choose **Standard persistent disk**                                                                                                                                                       |
| A second VM, or a bigger machine type     | Exactly one `e2-micro`                                                                                                                                                                    |
| External IPv4 address                     | Sources disagree on whether it's free; some report about US$3.65/month. Check **Billing → Reports** after 2–3 days (see step 8). New accounts' US$300 trial credit covers it for 90 days. |
| Outbound traffic above 1 GB/month         | Fine for this app; the budget alert will warn you                                                                                                                                         |

Latency: the VM is in the US, so pages served to Singapore take ~170–200 ms per round trip. Long cache headers and the small bundle help.

## What you need to provide

| Item                                                       | Where it goes                                                      | Share with Claude?              |
| ---------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------- |
| Google Cloud account + VM (steps 1–3)                      | Google Cloud                                                       | —                               |
| VM **external IP**                                         | DNS / `DEPLOY_HOST` secret                                         | Yes, fine to share              |
| **Domain** (your own, or free `<ip-with-dashes>.sslip.io`) | bootstrap argument, `APP_URL` variable                             | Yes                             |
| Deploy SSH **private key**                                 | GitHub secret `DEPLOY_SSH_KEY`                                     | **No — never paste it in chat** |
| Server host key (`known_hosts` line)                       | GitHub secret `DEPLOY_KNOWN_HOSTS`                                 | Not needed                      |
| Database/Redis passwords                                   | Generated on the server by `bootstrap.sh`, stay in `/opt/gsg/.env` | **No**                          |

You set the secrets yourself with `gh secret set` (step 6), so no secret passes through chat.

## 1. Create the account and a budget alert

1. Go to <https://cloud.google.com/free> → **Get started for free**, sign in with a Google account. A card is required for verification. New accounts also get a US$300 trial credit for 90 days; the always-free VM stays free after the trial ends.
2. Create a project, e.g. `gsg`.
3. **Billing → Budgets & alerts → Create budget**: amount US$1, alerts at 50 % / 100 %. You get an email before anything meaningful is charged.

## 2. Create the VM

Console → **Compute Engine → VM instances** (enable the Compute Engine API if asked) → **Create instance**:

- **Name:** `gsg` · **Region:** `us-west1` (Oregon) · **Zone:** any.
- **Machine configuration:** series **E2**, machine type **`e2-micro`** (the page shows a "free tier eligible" note).
- **OS and storage → Change:** Operating system **Ubuntu**, version **Ubuntu 24.04 LTS (x86/64)**, boot disk type **Standard persistent disk**, size **30 GB**.
- **Networking → Firewall:** tick **Allow HTTP traffic** and **Allow HTTPS traffic**.
- Leave everything else as default → **Create**.

Note the **External IP** shown in the VM list. Optional: VPC network → IP addresses → promote it to a **static** address so it survives stopping the VM (same price as an in-use ephemeral IP).

## 3. Choose the domain

- **Own domain:** create an `A` record `gsg.example.com → <external IP>`.
- **No domain:** use `<ip-with-dashes>.sslip.io`, e.g. IP `34.82.10.20` → `34-82-10-20.sslip.io`. HTTPS works out of the box.

Caddy gets the TLS certificate automatically on first start; DNS must already point at the VM.

## 4. Create the deploy key (on your PC, PowerShell)

This key is only for GitHub Actions to log in as the `deploy` user:

```powershell
ssh-keygen -t ed25519 -f $HOME\.ssh\gsg_deploy -C gsg-deploy -N '""'
Get-Content $HOME\.ssh\gsg_deploy.pub    # copy this one line (public key)
```

## 5. Bootstrap the server (once)

In the console's VM list click **SSH** next to `gsg` (opens a browser terminal, no keys needed). Then run, replacing the domain and pasting your **public** key:

```bash
curl -fsSLO https://raw.githubusercontent.com/JinChor1/gsg-backend/dev_main/deploy/bootstrap.sh
sudo bash bootstrap.sh 34-82-10-20.sslip.io "ssh-ed25519 AAAA... gsg-deploy"
```

It: adds 2 GB swap, updates the OS, installs Docker + Compose with log rotation and automatic security updates, creates the `deploy` user (docker group, your deploy key), creates `/opt/gsg/.env` with random Postgres/Redis passwords, and schedules a nightly backup at 03:00. Safe to re-run.

Check the deploy login from your PC:

```powershell
ssh -i $HOME\.ssh\gsg_deploy deploy@34.82.10.20 "docker ps"
```

Accept the host key when asked; it is saved to your `known_hosts`.

## 6. Add GitHub secrets (you run these; values never leave your PC)

Both repos have a `production` environment (only `v*` tags may deploy to it). Set the same values on both:

```powershell
$ip = "34.82.10.20"
$url = "https://34-82-10-20.sslip.io"
ssh-keyscan -t ed25519 $ip | Out-File -Encoding ascii $HOME\.ssh\gsg_known_hosts
foreach ($repo in "JinChor1/gsg-backend", "JinChor1/gsg-frontend") {
  gh secret set DEPLOY_HOST --env production -R $repo --body $ip
  gh secret set DEPLOY_USER --env production -R $repo --body deploy
  Get-Content -Raw $HOME\.ssh\gsg_deploy | gh secret set DEPLOY_SSH_KEY --env production -R $repo
  Get-Content -Raw $HOME\.ssh\gsg_known_hosts | gh secret set DEPLOY_KNOWN_HOSTS --env production -R $repo
  gh variable set APP_URL --env production -R $repo --body $url
}
```

Check the scanned key matches the one you accepted in step 5: `ssh-keygen -lf $HOME\.ssh\gsg_known_hosts` vs the fingerprint shown then.

## 7. First release

Backend first (it uploads the stack files to the server), then frontend.

```bash
# 1. Release PR: dev_main -> main ("Create a merge commit"), wait for green checks, merge.
# 2. Tag main:
git switch main && git pull
git tag -a v0.1.0 -m "v0.1.0"
git push origin v0.1.0
```

Watch it: `gh run watch -R JinChor1/gsg-backend`. Then the same in `gsg-frontend`.
The Release workflow: verifies the tag is on `main` → full CI → builds the amd64 image and pushes it to GHCR → uploads stack files (backend) → `deploy.sh` pulls the image, runs migrations (backend), restarts the service and waits for its healthcheck (automatic rollback on failure) → smoke-tests `APP_URL` → creates a GitHub Release.

## 8. After 2–3 days: check billing

**Billing → Reports**, group by SKU. Expect US$0 (or trial credit use only). If "External IP" or "Balanced PD" appears, fix the disk type / tell Claude so the cost can be weighed against alternatives.

## Operations

SSH in (`ssh -i $HOME\.ssh\gsg_deploy deploy@<ip>` or the console SSH button, then `sudo -iu deploy`), `cd /opt/gsg`:

| Task            | Command                                                                                                            |
| --------------- | ------------------------------------------------------------------------------------------------------------------ |
| Status / memory | `docker compose -f docker-compose.prod.yml ps` · `docker stats --no-stream` · `free -m`                            |
| Logs            | `docker compose -f docker-compose.prod.yml logs -f api` (or `web`, `caddy`)                                        |
| Roll back       | `./deploy.sh api v0.1.0` (any previously released tag)                                                             |
| Manual backup   | `./backup.sh` (files in `/opt/gsg/backups`)                                                                        |
| Restore         | `gunzip -c backups/<file>.sql.gz \| docker compose -f docker-compose.prod.yml exec -T postgres psql -U gsg -d gsg` |
| DB shell        | `docker compose -f docker-compose.prod.yml exec postgres psql -U gsg -d gsg`                                       |

Notes:

- Migrations are forward-only; a rollback restarts old code on the new schema, so keep schema changes backward compatible (expand → migrate → contract).
- Backups live on the same VM. For real data, also copy them off-box (Cloud Storage has a 5 GB free tier in the same US regions).
- If automated API graders hit the server hard, raise `RATE_LIMIT_MAX` in `/opt/gsg/.env` and run `./deploy.sh api <current tag>`.
