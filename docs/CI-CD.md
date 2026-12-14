# GitHub & CI/CD

Repo: https://github.com/JinChor1/gsg-backend (public, as the assignment requires). Set up 2026-12-14.

## Continuous integration — `.github/workflows/ci.yml`

Runs on every pull request and on push to `main`; superseded runs on the same ref are cancelled (`concurrency`). Node version from `.nvmrc` (22) with npm cache.

`ci`: Postgres 17 + Redis 7 service containers → format → lint → typecheck → `db:migrate` (migrations apply cleanly) → tests with coverage (≥ 70%) → build → smoke test of the compiled server (`/health/ready` with real DB + Redis, 404 JSON) → `npm audit --omit=dev --audit-level=high`. `docker`: builds the production image (Buildx, GHA cache).

## Branch protection on `main`

- Changes land through a pull request (0 approvals required, since this is a solo project).
- Required status checks: `ci`, `docker`; the branch must be up to date with `main` (strict).
- Conversations must be resolved; force pushes and branch deletion are blocked.
- Admins are not forced (`enforce_admins: false`), so the owner can bypass protection in an emergency.
- Merged branches are deleted automatically; auto-merge is allowed but off by default.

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

## Continuous delivery (planned)

Deferred until hosting is chosen — see [ROADMAP.md](ROADMAP.md#hosting-plan-decide-later). Plan: a `deploy.yml` that runs after `CI` succeeds on `main`, applies migrations to the hosted database, then deploys the Docker image, using repository secrets for host credentials.
