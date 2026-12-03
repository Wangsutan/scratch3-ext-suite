# Attribution and licenses

This repository is an **installer**, not a new extension.

## The installer

The unpack-and-patch approach follows the installer of the `scratch3-gamepad`
project (MIT): `install/asar.js` (unpacking), `install/app-tree.js` (backup,
stopping the extracted tree, patching strategy) and `install/install.js`
(command structure). Those files were rewritten and extended for a suite —
multiple packs, a generated preload, the HOC gamepad branch, launcher rewrite,
flat-only mode — rather than copied verbatim.

## The vendored extension sources

`ext/<id>/` holds read-only copies of the extension sources, produced by
`tools/sync-ext.js` from the repositories pinned in `catalog.json`:

| Directory | Upstream project | Pinned commit |
|---|---|---|
| `ext/function/` | `scratch3-function` | `7a59312` |
| `ext/dictionary/` | `scratch3-dictionary` | `bf44035` |
| `ext/gamepad/` | `scratch3-gamepad` | `33c462c` |
| `ext/ai/` | `scratch3-ai` | `a11db35` |

All four packs are written by the same author as this installer and shared
under the MIT license. Upstream README and license files are not copied into
`ext/`; look them up in the upstream repositories.

**One deliberate local change** — recorded here so that re-syncing does not
silently drop it: `ext/ai/ai.js` sets the default value of the `set base`
block to `http://127.0.0.1:11434` instead of the upstream LAN address, which
matches the default already used in `ext/ai/ai-backends.js`. Re-apply it after
running `tools/sync-ext.js`.

## Rendered block images

The HTML guide in `docs/` renders block shapes with **scratch-blocks 2.1.19**
(Apache-2.0), serialised to inline SVG. No Scratch or Blockly source code is
redistributed in this repository.

## Trademarks

Scratch is a project of the Scratch Foundation, in collaboration with the MIT
Media Lab, and is a trademark of the Scratch Foundation. This project is not
affiliated with, endorsed by, or sponsored by the Scratch Foundation.
