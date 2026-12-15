#!/bin/bash
# Host-level guard for thesynlab.com on the Coolify/Traefik box.
# Prevents a stale duplicate app from reclaiming Host(`thesynlab.com`) after a
# successful deploy of the canonical resource (v3glhaytzhlsdichhktle7t4).
#
# Install on the Coolify server:
#   install -m 0755 scripts/coolify-route-guard.sh /usr/local/bin/thesynlab-route-guard.sh
#   crontab: */5 * * * * /usr/local/bin/thesynlab-route-guard.sh >/dev/null 2>&1
set -euo pipefail

LOG="${THESYNLAB_GUARD_LOG:-/var/log/thesynlab-route-guard.log}"
CANON_PREFIX="${THESYNLAB_CANON_PREFIX:-v3glhaytzhlsdichhktle7t4}"
DISABLED_UUID="${THESYNLAB_DISABLED_UUID:-nzq4b2mi21nq64l70oc08mjc}"
HOST_MARK='Host(`thesynlab.com`)'

claimants=()
while read -r name; do
  [ -z "$name" ] && continue
  labels=$(docker inspect --format '{{json .Config.Labels}}' "$name" 2>/dev/null || true)
  if echo "$labels" | grep -Fq "$HOST_MARK"; then
    claimants+=("$name")
  fi
done < <(docker ps --format '{{.Names}}')

ts=$(date -u +%Y-%m-%dT%H:%M:%SZ)

if [ "${#claimants[@]}" -eq 0 ]; then
  echo "$ts ERROR no running container claims Host(thesynlab.com)" | tee -a "$LOG"
  exit 1
fi

if [ "${#claimants[@]}" -gt 1 ]; then
  echo "$ts WARN multiple thesynlab Host claimants: ${claimants[*]}" | tee -a "$LOG"
  for c in "${claimants[@]}"; do
    case "$c" in
      ${CANON_PREFIX}-*) ;;
      *)
        echo "$ts ACTION stopping duplicate $c" | tee -a "$LOG"
        docker stop "$c" >/dev/null 2>&1 || true
        docker rm "$c" >/dev/null 2>&1 || true
        ;;
    esac
  done
fi

deploy=$(curl -sk --max-time 8 -H "Host: thesynlab.com" https://127.0.0.1/deploy.json || true)
robots=$(curl -sk --max-time 8 -H "Host: thesynlab.com" https://127.0.0.1/robots.txt || true)

if ! echo "$deploy" | grep -q "\"app\": \"${CANON_PREFIX}\""; then
  echo "$ts ERROR deploy.json app is not canonical prefix ${CANON_PREFIX}" | tee -a "$LOG"
  echo "$ts deploy=$deploy" >> "$LOG"
  exit 1
fi

# Known-bad fingerprint from the Nov 2026 orphan that stole Traefik routing.
if echo "$robots" | grep -q "Disallow: /tools/compatibility-checker"; then
  echo "$ts ERROR origin robots still Disallow compatibility-checker (stale duplicate?)" | tee -a "$LOG"
  exit 1
fi

# Keep the local Coolify DB duplicate from re-attaching FQDNs.
if docker ps --format '{{.Names}}' | grep -q '^coolify-db$'; then
  docker exec coolify-db psql -U coolify -d coolify -Atc \
    "UPDATE applications SET fqdn=NULL, status='exited:stopped', deleted_at=COALESCE(deleted_at,NOW()), updated_at=NOW() WHERE uuid='${DISABLED_UUID}' AND (fqdn IS NOT NULL OR status <> 'exited:stopped' OR deleted_at IS NULL);" \
    >/dev/null 2>&1 || true
fi

echo "$ts OK claimants=${#claimants[@]} ${claimants[*]}" >> "$LOG"