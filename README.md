# Scratch 3 Extension Suite

![tests](https://github.com/Wangsutan/scratch3-ext-suite/actions/workflows/test.yml/badge.svg)

One command that adds four extra block packs to the **Scratch 3 desktop app**:
**Functions / Classes / Modules**, **Dictionary**, **Gamepad** and **AI**.
Command line only, no dependencies, no graphical installer.

![Scratch palette with the extra block categories](docs/images/palette.png)

The installer unpacks `app.asar`, drops the extension sources next to it, generates a
preload that registers them, points `main.js` at that preload, and rewrites the Linux
launcher when it hard-codes the old `app.asar` path.

---

## What you get

| Pack id | Blocks | What it adds |
|---|---|---|
| `function` | n/a | Registers three categories from one pack (see below) |
| ↳ `function` | 18 | Define and call your own blocks, local variables, loop control |
| ↳ `objects` | 13 | Classes, `make a class … extend …`, methods |
| ↳ `modules` | 5 | Save / load / delete reusable modules (`~/ScratchModules/*.fnmod`) |
| `dictionary` | 9 | A per-sprite key/value table |
| `gamepad` | 12 | Buttons and sticks for up to four players, optional key mapping |
| `ai` | 12 | Ask an LLM (local Ollama or any OpenAI-compatible API) from a block |

63 primitives are registered at runtime in total.

![The offline HTML guide](docs/images/guide.png)

Five pages of offline documentation (English) are included in [`docs/`](docs/index.html):
one page per pack plus an index. That folder is also a ready-made GitHub Pages site —
publish it with *Settings → Pages → Source: Deploy from a branch → `main` / `/docs`*. They are self-contained HTML with the block shapes
rendered by Scratch's own renderer, so they work with no network.

## Requirements

- **Node.js 22 or newer** (the installer is plain Node, no npm dependencies).
- **Scratch 3 desktop**, version 3.31/3.32 tested. The build must contain the
  `webPreferences: {contextIsolation: !1, nodeIntegration: !0}` anchor in
  `dist/main/main.js` — the stock desktop builds do. Other builds are rejected and left
  untouched.
- On Linux: a `deb` / tarball / Arch package layout. **AppImage is not supported** (the
  asar lives inside a read-only squashfs image).

## Quick start (Linux)

```bash
bash install/linux.sh                 # install all four packs; finds Scratch, uses sudo when needed
```

Then **quit and reopen Scratch** — extensions are loaded at app start, so the new
categories only appear after a restart. The installer never kills a running Scratch:
if the app is open with unsaved work, close it yourself first.

Sanity check before you install:

```bash
bash install/linux.sh --list          # what is available, and what the default is
bash install/linux.sh --dry-run       # print the plan, write nothing
```

No wrapper script needed if you prefer to be explicit:

```bash
sudo node install/install.js --app /usr/lib/scratch3
node install/install.js --status --app /usr/lib/scratch3
```

## Choosing packs

- No flag: install everything marked `"default": true` in `catalog.json` (all four today).
- `--only function,ai` — only the listed ids. Unknown ids fail loudly and print the valid ones.
- `--skip gamepad` — everything except the listed ids.
- `--only` together with `--skip` is rejected, so "only A" and "everything but A" can never be confused.
- `--list` prints the catalog; add `--json` for machine-readable output.

| id | preload file | files |
|---|---|---|
| `function` | `function-preload.js` | 8 |
| `dictionary` | `dictionary-preload.js` | 4 |
| `gamepad` | `preload.js` | 11 |
| `ai` | `ai-preload.js` | 5 |

> Installer messages are in English; ids, flags and JSON keys are stable and
> English-only.

## Verify an installation

```bash
bash install/linux.sh --status
```

It prints, for the Scratch it found: the app version, whether `app.asar` is absent
(good — the patched tree is what gets loaded), the newest backup, the state of the
`main.js` patch and of the generated preload, and one line per installed pack with its
path and file count.

`--status` is read-only. It reports `BROKEN` when both `app.asar` and `app/` exist, because
Electron then loads the asar and silently ignores the patched tree.

## Uninstall

```bash
bash install/linux.sh --uninstall     # restore asar, launcher and preloads
bash install/linux.sh --uninstall --purge   # same, and delete the unpacked tree
```

Uninstall restores the newest `app.asar.bak*`, the original launcher script and the
replaced preload files, and parks the unpacked tree as `app.uninstalled` unless `--purge`
is given. A Scratch self-update then installing again still restores the right backup.

## What the installer actually does

1. Unpacks `resources/app.asar` into `resources/app/` and renames the archive to
   `app.asar.bak` — Electron prefers `app.asar` when both exist, so the archive must move
   aside or the patched tree is never loaded.
2. Copies each pack into `app/ext/<id>/`, keeping the pack's own preload file.
3. Generates `app/ext/preload.js`, which `require`s the preload of every installed pack.
4. Inserts `preload: __dirname + "/../../ext/preload.js" /*scratch3-ext-suite*/` into
   `app/dist/main/main.js`.
5. Builds that already self-load a gamepad extension (the Arch `scratch3` package and old
   `patch-hoc` builds) get the gamepad pack written flat into `<resources>/ext/` instead,
   and it is left out of the generated preload so it is not registered twice.
6. If a Linux launcher script hard-codes `.../app.asar`, that path is rewritten to
   `.../app` after a backup.
7. Records what was installed, where the backups are and which mode was used in
   `<resources>/scratch3-ext-suite.json`.

It does **not** touch your Scratch projects, your Scratch settings, or any other file
outside the Scratch resources directory.

## Safety

- **Idempotent.** Running it again repairs the install instead of duplicating patches or backups.
- **Backups are never overwritten.** Existing `app.asar.bak` becomes `.bak.1`, `.bak.2`, …
- **Failure rolls back.** Pack files are staged as `ext/<id>.preinstall` first; a failed
  patch restores the previous state so Scratch still starts.
- **Foreign preloads are refused.** If `main.js` already points at a preload this installer
  did not write, it exits with an error and changes nothing.
- **`--status` never writes.**
- **No process killing.** The installer does not terminate a running Scratch.

## Offline documentation bundle

The five pages in [`docs/`](docs/index.html) can also be installed next to Scratch, with a
desktop entry that opens them:

```bash
tools/install-docs.sh                        # install into /usr/lib/scratch3/app/docs
tools/install-docs.sh --check                # verify installed copies against docs/MD5SUMS
tools/install-docs.sh --dest DIR             # install somewhere else
tools/install-docs.sh --install-launcher     # also write the desktop entry (paths filled in for you)
tools/install-docs.sh --install-hook         # also install the pacman hook (sudo)
```

- `packaging/scratch3-ext-docs.desktop` — launcher template; `@REPO@` and `@DOCS@` are
  substituted by `--install-launcher`, and `Icon=` resolves to the bundled icon name.
- `assets/icon/` — the icon (SVG + PNG 32…512) and the script that generates it:
  `python3 assets/icon/build-icon.py` rebuilds the SVG, rasterises it with Inkscape into
  `assets/icon/png/`, and validates the result with pixel statistics.
- `packaging/90-scratch3-ext-docs.hook` — pacman hook template, installed by
  `--install-hook`. It re-installs the docs after the `scratch3` package is installed or
  upgraded, because that package owns `/usr/lib/scratch3` and replaces `app/docs/` on
  every upgrade.
- `tools/open-docs.sh` — opens a page with `xdg-open`, and falls back to the file manager
  (`nautilus`) when `xdg-open` fails or blocks.

## The AI pack

The AI pack talks to an LLM endpoint that **you** configure, from the blocks themselves or
in `~/ScratchAI.json`:

- **Ollama** (default): `http://127.0.0.1:11434`, any model you have pulled.
- **OpenAI-compatible**: set the backend, base URL, model and key in the blocks.

The API key is stored in plain text in `~/ScratchAI.json`. Prompts and replies go only to
the endpoint you point it at — there is no telemetry and no other network traffic. If the
endpoint is unreachable the block answers `✗ cannot connect …` instead of failing silently.

## Platform status

| Platform | Status | Notes |
|---|---|---|
| Linux — Arch (Omarchy), `scratch3` 3.31.1 | **Tested** | Four packs registered, AI round trip verified end to end |
| Linux — other Arch-based distributions (e.g. Manjaro) | Expected to work | Same package layout; only the Arch package was exercised |
| Linux — deb / tarball builds | Expected to work | Launcher rewrite path applies here |
| Windows 10/11 | **Untested** | `node install/install.js --app <resources>`; no `.bat` wrapper yet |
| macOS | **Untested** | `--app "<App>.app/Contents/Resources"`; may need `codesign --force --deep --sign -` |
| AppImage | **Not supported** | asar sits inside a squashfs image |

## Troubleshooting

**Installed, restarted, no new categories.** Both `app.asar` and `app/` are present, so
Electron loaded the archive. Run `--status`; it reports `BROKEN` in exactly this case.
Re-run the installer to fix the rename.

**The gamepad category appears twice.** The build self-loads gamepad (HOC builds do).
The installer detects the `maybeLoadGamepad` marker and writes the pack flat instead of
into the preload. If a second loader still picks it up, uninstall and reinstall.

**Scratch no longer starts after uninstalling.** Restore the newest `app.asar.bak*` over
`app.asar` and delete `app/`, or run `--uninstall` again; the unpacked tree is parked, not
deleted unless you passed `--purge`.

**A package upgrade removed everything.** `pacman -Syu` (or reinstalling Scratch)
replaces `app.asar` and the launcher, so the install is gone. Re-run the installer. The
bundled docs are covered by the pacman hook; extensions are not.

**The AI block answers "cannot connect".** Check the base URL with `curl`, make sure the
model name matches what the server actually has, and note that Ollama must be listening on
an address the Scratch process can reach.

**Block state resets when I reload a project.** That is by design of the extensions
themselves; their state is not serialised into `.sb3`.

**The AI pack's default endpoint.** It points at `http://127.0.0.1:11434`. Set your own
address in the `set base` block or in `~/ScratchAI.json`.

## Development

```bash
npm test                              # 18 node:test cases against a real asar fixture
npm run check                         # syntax checks, catalog self-check, then the tests

node tools/sync-ext.js --list         # show the pinned upstream commits
node tools/sync-ext.js                # re-copy ext/ from those pinned commits
node tools/sync-ext.js --update       # re-pin to each upstream HEAD, then copy
node tools/probe.mjs --port=19223     # CDP probe of a running Scratch (start it with
                                      # --remote-debugging-port=19223)
```

`ext/` is generated: edit the upstream projects, re-pin in `catalog.json`, re-run
`tools/sync-ext.js`. Remember the recorded local change in `NOTICE.md`.

## Repository layout

```text
catalog.json          pack list: id, preload file, default on/off, pinned upstream commit
ext/<id>/             read-only copies of the four pack sources
install/              installer: asar unpacking, app tree patching, CLI, uninstall, report
  linux.sh            one-command entry point (finds Scratch, handles sudo)
tools/
  sync-ext.js         refresh ext/ from the pinned commits
  check.sh            syntax checks + catalog self-check + tests
  probe.mjs           CDP probe against a running Scratch
  install-docs.sh     install / verify the HTML guide next to Scratch
  open-docs.sh        open a guide page (xdg-open, with a file-manager fallback)
docs/                 the five HTML guide pages (also served by GitHub Pages)
  MD5SUMS             checksums used by tools/install-docs.sh
assets/icon/          icon sources (SVG, PNG at six sizes, generator script)
packaging/            launcher template and the pacman hook for the docs
test/                 18 node:test cases
```

## Credits, license, disclaimer

- Installer approach: `scratch3-gamepad` (MIT). The four packs are separate upstream
  projects pinned by commit — see [NOTICE.md](NOTICE.md).
- This repository: [MIT](LICENSE).
- Block images in `docs/` were rendered with scratch-blocks 2.1.19 (Apache-2.0).
- **Not affiliated with the Scratch Foundation or the MIT Media Lab.** Scratch is a
  trademark of the Scratch Foundation.
