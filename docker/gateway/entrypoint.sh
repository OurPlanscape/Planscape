#!/bin/sh
set -eu

export PORT="${PORT:-8080}"

: "${PLANSCAPE_FRONTEND_URL:?PLANSCAPE_FRONTEND_URL is required}"
: "${PLANSCAPE_BACKEND_URL:?PLANSCAPE_BACKEND_URL is required}"
: "${PLANSCAPE_MARTIN_URL:?PLANSCAPE_MARTIN_URL is required}"

envsubst '${PORT} ${PLANSCAPE_FRONTEND_URL} ${PLANSCAPE_BACKEND_URL} ${PLANSCAPE_MARTIN_URL}' \
  < /etc/nginx/templates/default.conf.template \
  > /etc/nginx/conf.d/default.conf

# Storybook is only reachable in the dev environment; fail closed otherwise.
mkdir -p /etc/nginx/snippets
if [ "${ENV:-}" = "dev" ]; then
  envsubst '${PLANSCAPE_FRONTEND_URL}' > /etc/nginx/snippets/storybook.conf <<'EOF'
location = /storybook {
    return 301 /storybook/;
}

location = /storybook/ {
    add_header Cache-Control "no-store, must-revalidate" always;
    proxy_set_header Host storage.googleapis.com;
    proxy_hide_header Cache-Control;
    proxy_pass ${PLANSCAPE_FRONTEND_URL}/storybook/index.html;
}

location ^~ /storybook/ {
    proxy_set_header Host storage.googleapis.com;
    proxy_pass ${PLANSCAPE_FRONTEND_URL}$uri$is_args$args;
}
EOF
else
  cat > /etc/nginx/snippets/storybook.conf <<'EOF'
location ^~ /storybook {
    return 404;
}
EOF
fi

exec nginx -g 'daemon off;'
