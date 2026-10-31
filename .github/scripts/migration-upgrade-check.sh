#!/usr/bin/env bash
# Runs the migration chain against a database already migrated to a previous
# commit, the way a production boot does. Fails if the current chain errors, if
# the runner swallows a duplicate-object error, or if a migration new since that
# commit cannot be executed twice.
#
#   DATABASE_URL=... PGSSLMODE=disable PREV_SHA=<sha> .github/scripts/migration-upgrade-check.sh
set -euo pipefail

ROOT="$(git rev-parse --show-toplevel)"
PREV_SHA="${PREV_SHA:-}"
# First push, force push or a missing commit: fall back to the parent.
if [[ -z "$PREV_SHA" || "$PREV_SHA" =~ ^0+$ ]] || ! git cat-file -e "$PREV_SHA^{commit}" 2>/dev/null; then
  PREV_SHA="$(git rev-parse HEAD~1)"
fi
echo "Baseline commit: $PREV_SHA"

WORK="$(mktemp -d)"
cleanup() { git -C "$ROOT" worktree remove --force "$WORK/prev" >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT
git -C "$ROOT" worktree add --quiet --detach "$WORK/prev" "$PREV_SHA"
ln -s "$ROOT/backend/node_modules" "$WORK/prev/backend/node_modules"

# A broken baseline must not block the commit that fixes it: production would be
# sitting on the same partial state, so that is the state to upgrade from.
if ! node "$WORK/prev/backend/src/migrations/run.js" > "$WORK/baseline.log" 2>&1; then
  echo "::warning::The baseline chain at $PREV_SHA failed. Upgrading from its partial state."
  tail -5 "$WORK/baseline.log"
fi
psql "$DATABASE_URL" -Atc "SELECT filename FROM _migrations" | sort > "$WORK/applied.txt"

run_current() {
  node "$ROOT/backend/src/migrations/run.js" 2>&1 | tee "$WORK/current.log"
  if grep -q "skipped (already exists)" "$WORK/current.log"; then
    echo "::error::$1: a migration hit a duplicate-object error and was rolled back without being recorded."
    exit 1
  fi
}

echo "--- upgrade from the baseline"
run_current "Upgrade"

echo "--- a second boot must apply nothing"
run_current "Second boot"
if grep -q "^Running:" "$WORK/current.log"; then
  echo "::error::A second boot ran migrations again."
  exit 1
fi

echo "--- migrations new since the baseline must survive being re-executed"
NEW="$(cd "$ROOT/backend/src/migrations" && ls *.sql | sort | comm -23 - "$WORK/applied.txt")"
if [[ -n "$NEW" ]]; then
  while read -r f; do
    echo "re-executing $f"
    psql "$DATABASE_URL" -q -v ON_ERROR_STOP=1 -c "DELETE FROM _migrations WHERE filename = '$f'"
  done <<< "$NEW"
  run_current "Re-execution"
else
  echo "none"
fi
