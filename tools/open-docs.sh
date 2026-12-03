#!/bin/sh
# Open the installed Scratch extension docs.
#
# Strategy is fixed by the owner: try xdg-open first. If that fails, fall back
# to the file manager (nautilus) opened at the file's directory. No other
# opener, no special flags, no probing for "the right program".
#
# xdg-open is started in the background behind a watchdog: some handlers stay
# in the foreground (they block), and a blocking handler would otherwise make a
# double-click look like "nothing happened". After XDG_OPEN_TIMEOUT seconds we
# stop waiting and use the fallback.
#
# Usage:
#   open-docs.sh                 # opens <docs-dir>/index.html
#   open-docs.sh <file-or-dir>   # opens that file, or that directory
#
# Env:
#   SCRATCH_EXT_DOCS_DIR   overrides the default docs directory
#   XDG_OPEN_TIMEOUT       seconds to wait for xdg-open (default 8)
set -u

DOCS_DIR="${SCRATCH_EXT_DOCS_DIR:-/usr/lib/scratch3/app/docs}"
TIMEOUT="${XDG_OPEN_TIMEOUT:-8}"
TARGET="${1:-$DOCS_DIR/index.html}"

if [ ! -e "$TARGET" ]; then
    echo "FAIL: not found: $TARGET" >&2
    exit 2
fi

DIR=$(dirname "$TARGET")
[ -d "$TARGET" ] && DIR="$TARGET"

# Run xdg-open, bounded by TIMEOUT seconds. Returns 0 only if it exited 0.
open_with_xdg_open() {
    xdg-open "$TARGET" >/dev/null 2>&1 &
    pid=$!
    waited=0
    while kill -0 "$pid" 2>/dev/null; do
        if [ "$waited" -ge "$TIMEOUT" ]; then
            echo "busy: xdg-open still running after ${TIMEOUT}s (pid $pid)" >&2
            return 9
        fi
        sleep 1
        waited=$((waited + 1))
    done
    wait "$pid" 2>/dev/null
    return $?
}

if open_with_xdg_open; then
    echo "OK xdg-open $TARGET"
    exit 0
fi

nautilus "$DIR" >/dev/null 2>&1 &
echo "FALLBACK nautilus $DIR"
exit 0
