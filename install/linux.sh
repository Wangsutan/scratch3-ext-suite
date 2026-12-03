#!/usr/bin/env bash
#
# One-step entry point (Linux): find the Scratch 3 resources directory, and hop to root
# when system files need to change.
#
# Usage:
#   bash install/linux.sh                  # install every catalog extension with default=true
#   bash install/linux.sh --only function,dictionary
#   bash install/linux.sh --status
#   bash install/linux.sh --dry-run
#   bash install/linux.sh --uninstall
#
# --list/--status/--dry-run need no root; install and uninstall exec sudo when resources
# is not writable.
set -u

HERE="$(cd "$(dirname "$0")" && pwd)"
NODE="${NODE:-node}"

# --list does not even need the app path.
case " $* " in
    *" --list "* | *" -l "*)
        exec "$NODE" "$HERE/install.js" "$@"
        ;;
esac

# Respect a user-supplied --app (both --app=x and --app x are accepted).
APP_ARG=""
prev=""
for a in "$@"; do
    case "$a" in
        --app=*) APP_ARG="${a#--app=}" ;;
        *) [ "$prev" = "--app" ] && APP_ARG="$a" ;;
    esac
    prev="$a"
done

find_resources() {
    local c
    for c in "/opt/Scratch 3/resources" "/usr/lib/scratch3" \
        "$HOME/.local/share/scratch3/resources" "$HOME/Scratch 3/resources" \
        "/usr/lib/scratch-desktop" "/opt/scratch-desktop/resources"; do
        if [ -f "$c/app.asar" ] || [ -f "$c/app/package.json" ]; then
            printf '%s\n' "$c"
            return 0
        fi
    done
    return 1
}

RESOURCES=""
if [ -z "$APP_ARG" ]; then
    if ! RESOURCES="$(find_resources)"; then
        echo "No Scratch 3 desktop install found (looked in /opt/Scratch 3/resources, /usr/lib/scratch3 and others)."
        echo "Install Scratch first, or pass --app with the resources directory / app.asar."
        exit 1
    fi
    echo "Found Scratch: $RESOURCES"
fi

WRITES=1
case " $* " in
    *" --status "* | *" -s "* | *" --list "* | *" -l "* | *" --dry-run "*) WRITES=0 ;;
esac

TARGET="${APP_ARG:-$RESOURCES}"
if [ "$WRITES" = 1 ] && [ "$(id -u)" -ne 0 ] && [ ! -w "$TARGET" ]; then
    echo "Admin rights are needed to modify $TARGET; rerunning under sudo."
    exec sudo bash "$0" "$@"
fi

APP_FLAG=()
if [ -z "$APP_ARG" ]; then
    APP_FLAG=(--app "$RESOURCES")
fi
exec "$NODE" "$HERE/install.js" "${APP_FLAG[@]}" "$@"
