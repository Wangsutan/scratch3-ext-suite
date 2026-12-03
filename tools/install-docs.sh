#!/bin/sh
# Install the five HTML docs into the Scratch app directory.
#
# Why this exists: /usr/lib/scratch3 is owned by the pacman package "scratch3".
# Every package upgrade replaces that tree and wipes app/docs/. This script is
# the reinstall step; an optional pacman hook (--install-hook) calls it after
# an upgrade.
#
# The source of truth is docs/ in this repository, which is also the folder
# GitHub Pages serves. Checksums are pinned in docs/MD5SUMS, so a corrupted or
# swapped file is caught here before it reaches the Scratch app directory.
#
# Usage:
#   tools/install-docs.sh                  # install (asks sudo when needed)
#   tools/install-docs.sh --check          # verify installed copies, change nothing
#   tools/install-docs.sh --dest <dir>     # install to a different directory
#   tools/install-docs.sh --repo <dir>     # use <dir> as the repo root (default: resolved
#                                          # from this script's own path; a stable symlink
#                                          # keeps the launcher and hook valid across moves)
#   tools/install-docs.sh --install-launcher
#                                          # also write the desktop entry, with this
#                                          # repo's absolute path filled in
#   tools/install-docs.sh --install-hook   # also install the pacman hook (sudo)
#   tools/install-docs.sh --quiet          # only report failures (used by the hook)
#
# Exit codes: 0 ok, 1 check failed, 2 bad usage/missing source, 3 source corrupt.
set -u

# REPO_DIR is the logical path (symlinks NOT resolved): invoking this script through a
# stable symlink such as ~/.local/lib/scratch3-ext-suite therefore bakes that stable path
# into the launcher and hook, so moving the real repository breaks nothing.
# Note: "cd -P" would resolve; plain "pwd" keeps the logical path.
REPO_DIR=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd -L)
SRC="$REPO_DIR/docs"
DEST="/usr/lib/scratch3/app/docs"
LOCAL_APPS="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
HOOK_DIR="/etc/pacman.d/hooks"
MODE=install
QUIET=0
DO_LAUNCHER=0
DO_HOOK=0

say() { [ "$QUIET" -eq 1 ] || echo "$@"; }
fail() { echo "FAIL: $*" >&2; }

while [ $# -gt 0 ]; do
    case "$1" in
        --check) MODE=check; shift ;;
        --quiet) QUIET=1; shift ;;
        --install-launcher) DO_LAUNCHER=1; shift ;;
        --install-hook) DO_HOOK=1; shift ;;
        --dest)
            [ $# -ge 2 ] || { fail "--dest needs a directory"; exit 2; }
            DEST="$2"; shift 2 ;;
        --repo)
            [ $# -ge 2 ] || { fail "--repo needs a directory"; exit 2; }
            REPO_DIR=$(CDPATH= cd -- "$2" 2>/dev/null && pwd) || { fail "no such directory: $2"; exit 2; }
            SRC="$REPO_DIR/docs"; shift 2 ;;
        -h|--help) sed -n '2,26p' "$0"; exit 0 ;;
        *) fail "unknown option: $1"; exit 2 ;;
    esac
done

if [ ! -d "$SRC" ]; then
    fail "missing source directory: $SRC"
    exit 2
fi

cd "$SRC" || exit 2
if ! md5sum -c --quiet MD5SUMS; then
    fail "HTML in docs/ does not match docs/MD5SUMS"
    exit 3
fi

install_launcher() {
    mkdir -p "$LOCAL_APPS"
    target="$LOCAL_APPS/scratch3-ext-docs.desktop"
    # Escape sed replacement metacharacters so a path containing & or # is inserted verbatim.
    REPO_SED=$(printf '%s' "$REPO_DIR" | sed -e 's/[\\&#]/\\&/g')
    DEST_SED=$(printf '%s' "$DEST" | sed -e 's/[\\&#]/\\&/g')
    sed -e "s#@REPO@#$REPO_SED#g" -e "s#@DOCS@#$DEST_SED#g" \
        "$REPO_DIR/packaging/scratch3-ext-docs.desktop" > "$target" || return 1
    say "launcher: $target"
    command -v update-desktop-database >/dev/null 2>&1 && \
        update-desktop-database "$LOCAL_APPS" >/dev/null 2>&1
    return 0
}

install_hook() {
    hookdir=$(mktemp -d "${TMPDIR:-/tmp}/scratch3-ext-docs.XXXXXX") || return 1
    tmp="$hookdir/hook"
    # Escape sed replacement metacharacters so a path containing & or # is inserted verbatim.
    # The desktop Exec is double-quoted, so a path ending in an odd number of backslashes
    # would also be misread there; that is not a path sed can receive, so it is refused.
    case "$REPO_DIR" in
        *'"'* | *'\$'* | *"'"*)
            fail "the repo path contains a quote or a dollar sign the launcher template cannot carry: $REPO_DIR"
            return 1
            ;;
    esac
    REPO_SED=$(printf '%s' "$REPO_DIR" | sed -e 's/[\\&#]/\\&/g')
    sed -e "s#@REPO@#$REPO_SED#g" \
        "$REPO_DIR/packaging/90-scratch3-ext-docs.hook" > "$tmp" || return 1
    sudo install -d -m 0755 "$HOOK_DIR" || return 1
    ok=0
    sudo install -m 0644 "$tmp" "$HOOK_DIR/90-scratch3-ext-docs.hook" && ok=1
    rm -rf "$hookdir"
    [ "$ok" -eq 1 ] || return 1
    say "hook: $HOOK_DIR/90-scratch3-ext-docs.hook"
    return 0
}

if [ "$MODE" = check ]; then
    status=0
    if [ ! -d "$DEST" ]; then
        say "MISSING: $DEST does not exist"
        status=1
    else
        cd "$DEST" || exit 1
        if md5sum -c --quiet "$SRC/MD5SUMS"; then
            say "OK: installed docs match source ($DEST)"
        else
            say "STALE: installed docs differ from source ($DEST)"
            status=1
        fi
    fi
    [ "$DO_LAUNCHER" -eq 1 ] && { install_launcher || status=1; }
    exit "$status"
fi

if [ ! -d "$DEST" ]; then
    mkdir -p "$DEST" 2>/dev/null || sudo install -d -m 0755 "$DEST"
fi

count=0
for f in *.html; do
    [ -f "$f" ] || continue
    if [ -w "$DEST" ]; then
        install -m 0644 "$f" "$DEST/$f" || exit 1
    else
        sudo install -m 0644 "$f" "$DEST/$f" || exit 1
    fi
    count=$((count + 1))
done

cd "$DEST" || exit 1
if ! md5sum -c --quiet "$SRC/MD5SUMS"; then
    fail "installed files do not match MD5SUMS after copy ($DEST)"
    exit 1
fi
say "OK: installed $count docs to $DEST"

[ "$DO_LAUNCHER" -eq 1 ] && { install_launcher || exit 1; }
[ "$DO_HOOK" -eq 1 ] && { install_hook || exit 1; }
exit 0
