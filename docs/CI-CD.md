# GitHub & CI/CD

Repo: https://github.com/JinChor1/gsg-backend (public, as the assignment requires). Set up 2026-12-14.

## Continuous integration — `.github/workflows/ci.yml`

Runs on every pull request and on push to `main` or `dev_main` (and is reused by the release workflow); superseded runs on the same ref are cancelled (`concurrency`). Node version from `.nvmrc` (22) with npm cache.

`ci`: Postgres 17 + Redis 7 service containers → format → lint → typecheck → `db:migrate` (migrations apply cleanly) → tests with coverage (≥ 70%) → build → smoke test of the compiled server (`/health/ready` with real DB + Redis, 404 JSON) → `npm audit --omit=dev --audit-level=high`. `docker`: builds the production image (Buildx, GHA cache).

## Branching model

| Branch          | Purpose                                                     | Merges into                                 | How                     |
| --------------- | ----------------------------------------------------------- | ------------------------------------------- | ----------------------- |
| `main`          | Released code. **Release tags `vX.Y.Z` are cut here only.** | —                                           | —                       |
| `dev_main`      | Integration branch, the repo's default branch               | `main` (release PR)                         | "Create a merge commit" |
| `feat/<name>`   | New feature                                                 | `dev_main`                                  | Squash                  |
| `fix/<name>`    | Bug fix found before release                                | `dev_main`                                  | Squash                  |
| `chore/<name>`  | Tooling, deps, docs, refactors                              | `dev_main`                                  | Squash                  |
| `hotfix/<name>` | Urgent fix for production, branched from `main`             | `main`, then back-merge `main` → `dev_main` | Merge commit            |

Names after the prefix are lowercase kebab-case (`feat/teacher-form`). The `branch-policy` workflow fails any PR that breaks these rules (Dependabot branches into `dev_main` are allowed).

Release PRs (`dev_main` → `main`) and back-merges use a **merge commit**, not squash, so `main` and `dev_main` keep a shared history and the next release PR does not conflict.

## Branch protection

Both `main` and `dev_main`:

- Changes land through a pull request (0 approvals required, since this is a solo project).
- Required status checks: `ci`, `docker`, `branch-policy`; the branch must be up to date with its target (strict).
- Conversations must be resolved; force pushes and branch deletion are blocked.
- Admins are not forced (`enforce_admins: false`), so the owner can bypass protection in an emergency.
- Merged branches are deleted automatically (`main`/`dev_main` are protected from deletion).

Tags `v*` are protected by a ruleset: they cannot be moved or deleted (admins can bypass). Fix a bad release by tagging the next patch version.

## Release & deployment — `.github/workflows/release.yml`

Trigger: pushing a tag `vX.Y.Z`. Steps: tag must be on `main` → full CI (`ci.yml` reused via `workflow_call`) → build **linux/amd64** image (same CPU type as the Google Cloud `e2-micro` VM), push to `ghcr.io/jinchor1/gsg-backend:<tag>` → deploy job in the `production` environment (only `v*` tags allowed) uploads the stack files and runs `/opt/gsg/deploy.sh api <tag>` over SSH (pull, migrate, restart, wait for healthcheck, automatic rollback) → smoke test `APP_URL/health/ready` → GitHub Release with generated notes.

```bash
# after merging the release PR into main
git switch main && git pull
git tag -a v1.2.0 -m "v1.2.0" && git push origin v1.2.0
```

Server setup, secrets and operations: [DEPLOYMENT.md](DEPLOYMENT.md).

## Dependency updates — `.github/dependabot.yml`

Weekly npm updates (minor + patch grouped into one PR; majors as separate PRs) and weekly GitHub Actions updates. Majors need a manual review against `docs/DECISIONS.md`.

## Line endings

`.gitattributes` forces LF (`* text=auto eol=lf`) so Prettier checks agree on Windows and Linux.

## How it was created

```bash
git init -b main && git add -A && git commit -m "chore: initial project scaffold"
gh repo create JinChor1/gsg-backend --public --source . --remote origin --push
gh api -X PUT repos/JinChor1/gsg-backend/branches/main/protection --input protection.json   # settings listed above
gh api -X PATCH repos/JinChor1/gsg-backend -F delete_branch_on_merge=true -F allow_auto_merge=true
```
