#!/bin/sh
# Entrypoint: inject $NVIDIA_API_KEY into nginx.conf via envsubst, then launch nginx.
# NVIDIA_API_KEY is read from the live container environment (runtime env var,
# never a build arg). The envsubst whitelist ensures nginx internal vars
# like $request_uri, $uri are NOT corrupted. gettext/envsubst is in nginx:alpine.
set -e
if [ -z "$NVIDIA_API_KEY" ]; then
  echo "WARNING: NVIDIA_API_KEY not set; starting nginx without it." >&2
fi
envsubst '$NVIDIA_API_KEY' < /etc/nginx/conf.d/default.conf > /tmp/nginx-runtime.conf
mv /tmp/nginx-runtime.conf /etc/nginx/conf.d/default.conf

# Coolify injects SOURCE_COMMIT at deploy time. Expose it so origin/public smoke
# tests can prove Traefik is routing to this container (not a stale duplicate).
COMMIT="${SOURCE_COMMIT:-unknown}"
BUILT="$(date -u +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || echo unknown)"
APP="${COOLIFY_RESOURCE_UUID:-unknown}"
printf '{\n  "commit": "%s",\n  "built": "%s",\n  "app": "%s"\n}\n' "$COMMIT" "$BUILT" "$APP" \
  > /usr/share/nginx/html/deploy.json

exec nginx -g "daemon off;"
