# Coolify: Show site on thesynlab.com

If **Deployment is Finished** and the healthcheck is **healthy** but **thesynlab.com** does not load (or still serves an old build), the container is running but **Traefik / DNS / Cloudflare** may not be pointing at it.

## Critical: one app owns the domain

`thesynlab.com` must be attached to **exactly one** Coolify application.

Root cause of Dec 2026 “healthy deploy, stale public site”:

| Resource | UUID prefix | Role |
|---|---|---|
| Canonical (keep) | `v3glhaytzhlsdichhktle7t4` | Receives GitHub `main` deploys (`fee73c7`+) |
| Orphan (disabled) | `nzq4b2mi21nq64l70oc08mjc` | Old Nov build that still had Traefik `Host(thesynlab.com)` labels |

Both containers registered the same Traefik Host rule. Traefik kept sending public traffic to the **old** app while Coolify healthchecked the **new** one.

**Never** create a second TheSynLab app with the same FQDN. If you recreate the app, remove domains from the old one first (or delete it).

Host guard (runs every 5 minutes on the server):

```bash
/usr/local/bin/thesynlab-route-guard.sh
# source of truth in repo: scripts/coolify-route-guard.sh
```

## 1. Add the domain in Coolify

1. Open the **canonical** TheSynLab application (`v3glhayt…` / “the-syn-lab”).
2. Go to **Domains** / **FQDN**.
3. Add only:
   - `thesynlab.com`
   - `www.thesynlab.com`
4. Confirm no other running container’s labels contain `Host(\`thesynlab.com\`)`.

## 2. Point DNS (Cloudflare)

- Proxied **A** `@` / `www` → Coolify server public IP (`169.58.3.171`).
- After domain cutovers, **purge Cloudflare cache** for `robots.txt` (and HTML if needed). Cloudflare was serving `Cf-Cache-Status: HIT` with `max-age=14400` on stale robots while origin was already correct.

## 3. Prove the public edge (do not trust healthcheck alone)

Coolify healthchecks hit the **new container directly**. That can pass while Traefik still routes the hostname elsewhere.

```powershell
./scripts/smoke-public-origin.ps1
```

Expect:

- Origin + public `/deploy.json` → `"app": "v3glhaytzhlsdichhktle7t4"`
- `/vs/figma-vs-canva` → **301** → `/vs/canva-vs-figma`
- `/tools/compatibility-checker` → **301** → `/tools/compatibility`
- robots must **Allow** `/tools/compatibility-checker` (never Disallow)

## 4. Proxy / ports

- Firewall: **80** / **443**
- App uses Coolify proxy (Traefik) → container port **80**

## 5. Symptom → cause

| Symptom | Likely cause |
|---|---|
| Coolify healthy, public still old robots / soft 404s | Duplicate Traefik Host (second app) |
| Origin OK, public robots Nov/`Disallow` | Cloudflare cache on `/robots.txt` — purge |
| 502 | Proxy cannot reach container |
| Blank / wrong site | Wrong FQDN on app, or duplicate Host |

After FQDN + DNS, use `https://thesynlab.com`.
