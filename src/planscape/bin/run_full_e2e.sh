#!/usr/bin/env bash
# Run Playwright as a throwaway user, then clean up.
# Usage (from the repo root): ./run-e2e.sh [any `playwright test` arguments]
set -euo pipefail

PLAYWRIGHT_DIR="${PLAYWRIGHT_DIR:-src/interface}"
CLEANUP_COMMAND="${CLEANUP_COMMAND:-delete_user_and_records}"

# Cleanup runs inside Docker
manage() { ./src/planscape/bin/run.sh uv run python manage.py "$@"; }
cleanup_user() { manage "$CLEANUP_COMMAND" "$1" --yes; }
# ------------------------------------------------------------------------

export E2E_USER="e2e-$(date +%Y%m%d%H%M%S)-$$-${RANDOM}@planscape.local"

# Fail before creating any data if cleanup couldn't work
if ! manage showmigrations contenttypes; then
  echo "!!! Can't reach the database from manage.py" >&2
  exit 1
fi
if ! manage help "$CLEANUP_COMMAND"; then
  echo "!!! Can't run '$CLEANUP_COMMAND'" >&2
  exit 1
fi

cleanup() {
  local status=$?
  trap - EXIT
  trap '' INT TERM HUP    # don't let a second Ctrl-C skip cleanup
  set +e

  echo "==> Cleaning up $E2E_USER"
  if ! cleanup_user "$E2E_USER"; then
    echo "!!! Cleanup FAILED for: $E2E_USER" >&2
    if [ "$status" -eq 0 ]; then status=1; fi
  fi
  exit "$status"
}

trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

echo "==> Running Playwright as $E2E_USER"
(cd "$PLAYWRIGHT_DIR" && npx playwright test "$@")
