# JioTV DRM Feasibility POC

Minimal Electron for Content Security (ECS) diagnostic shell for loading the existing JioTV Go web UI in an embedded Chromium window. This is not a full JioTV client.

## Requirements

- macOS Apple Silicon
- Node.js 22.12 or newer
- pnpm
- Network access during packaging to fetch the official, hash-verified JioTV Go prebuilt executable for the target OS and architecture

The app looks for an existing JioTV Go service at `http://127.0.0.1:5001/`. If none is running, it starts the matching prebuilt JioTV Go executable packaged inside the app with the documented foreground `serve` command and waits for the local web page. On app quit (including closing its last window), it stops only the service process it started. A service that was already running is reused and left running. Development builds can use an installed executable from `~/.jiotv_go/bin/jiotv_go`, Homebrew locations, `PATH`, or `JIOTV_GO_PATH`. Startup output is captured for local error reporting, and an unexpected service exit is surfaced to the user.

## Install and run

The official ECS package is referenced directly from Castlabs' GitHub release. pnpm 12's default exotic transitive dependency policy rejects an official ECS transitive dependency, so install/run commands need this explicit per-command override:

```sh
pnpm --config.block-exotic-subdeps=false install
electron_config_cache="$PWD/.cache/electron" node node_modules/electron/install.js
pnpm --config.block-exotic-subdeps=false build
pnpm --config.block-exotic-subdeps=false start
pnpm --config.block-exotic-subdeps=false package:dir
```

`package:dir` fetches and hash-verifies the official JioTV Go v3.22.0 binary for the current build OS/architecture, then places it in the app bundle and packages the app. For another target, set `JIOTV_GO_TARGET_PLATFORM` (`darwin`, `win32`, or `linux`) and `JIOTV_GO_TARGET_ARCH` (`arm64`, `x64`, `ia32`, or `arm` where available) to fetch its matching pinned asset, then package with electron-builder for that same target.

The first application launch calls Castlabs ECS `components.whenReady()` to provision/update Widevine through its official Component Updater. Allow the request to complete. The diagnostics panel is overlaid on the JioTV Go page; use its existing interface to sign in and select a channel. The panel shows EME/key-system/CDM status and media events. A successful EME or CDM initialization is not evidence that protected playback works.

## Scope and limitations

- ECS is pinned to `45.2.1+wvcus`, with the corresponding macOS arm64 release.
- The app uses JioTV Go's existing web player and license flow. It does not build a channel catalogue, generate license requests, or log stream URLs or license payloads.
- The package step fetches JioTV Go v3.22.0 for the target OS and architecture from the official GitHub release and verifies its SHA-256 digest. The executable is placed inside the app bundle, so removing the bundle removes that copy. Go is not required on the user's machine.
- JioTV Go data for app-managed instances is isolated under Electron's app data directory. On packaged macOS builds, use **JioTV Desktop → Uninstall JioTV Desktop…** before removing the app; this stops the managed service and removes the app bundle, saved JioTV credentials, settings, cookies, and Widevine component cache. macOS does not run uninstall hooks when an app is simply dragged to Trash. Services that were already running before launch and their separately managed data are left untouched.
- The JioTV Go GitHub repository reports no SPDX license assertion. `build/jiotv_go/NOTICE.txt` records the upstream asset and digest. Confirm redistribution rights with the upstream project before publishing or distributing the app.
- External window navigation is denied. The embedded JioTV Go page must remain on `127.0.0.1:5001`.
- `pnpm package:dir` creates a local macOS ARM64 `.app` directory build. CNBC TV18 Prime played in this package on the test Mac, including after app restart. No EVS production signature or Apple code signature/notarization was used; the official ECS development VMP signature was retained. This does not validate other Macs or public distribution.
- Actual DRM playback is confirmed in both development ECS and the local packaged ECS app. See [docs/DRM_TEST_RESULTS.md](docs/DRM_TEST_RESULTS.md) for test evidence and remaining limits.

## Documentation

- [DRM feasibility research](docs/DRM_FEASIBILITY.md)
- [Observed test results and remaining validation](docs/DRM_TEST_RESULTS.md)
