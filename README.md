# Vistaar TV Desktop

An Apple Silicon macOS desktop port of [Vistaar](https://github.com/fortysev-en/vistaar), built on the existing Castlabs Electron for Content Security (ECS) and local JioTV Go prototype. The app keeps Vistaar's TypeScript interface and uses JioTV Go for Jio sign-in, channel data, and protected playback.

This is an experimental development build. A DRM playback success in the earlier ECS prototype does not mean that the Vistaar integration or this package has passed playback testing. See [the DRM test report](docs/DRM_TEST_RESULTS.md) and [desktop integration checklist](docs/VISTAAR_DESKTOP_ARCHITECTURE.md).

## Runtime design

- ECS is pinned to `45.2.1+wvcus`; do not replace it with stock Electron without a separately tested DRM migration.
- `vendor/vistaar` is the clean upstream clone used as the source baseline. `scripts/prepare-vistaar.mjs` copies its `web/src` UI into the generated `renderer/` tree, then overlays narrow desktop adapters under `desktop/renderer-overrides/`.

### Desktop controls

- Use the mouse or trackpad to point at and click controls; interactive items show a subtle hover outline.
- Move the pointer without moving keyboard focus. Use the mouse wheel or two-finger trackpad gesture to scroll content itself, including the home feed and virtualized channel lists.
- Use the four arrow keys to move spatial keyboard focus and Enter to activate the focused item.
- Escape returns to the previous screen. TV-style hold-to-reorder behavior is disabled in the desktop build.
- Vistaar provides browsing, category/language filters, search, favorites, recent channels, preferences, guide UI, and free M3U playback.
- Electron main starts and monitors the local JioTV Go executable. A fixed preload API exposes sanitized catalogue models, validated player routes, OTP send/verify status, account disconnect, runtime diagnostics, and fullscreen.
- Sign-in and account screens use Vistaar's own interface. The local service handles OTP verification and retains credentials; playback uses its standalone player route inside Vistaar's player screen. Free M3U streams use Vistaar's own player.
- The JioTV Go EPG response contract is not yet verified for the bundled release; the adapted guide therefore has no Jio programme data at this stage.

## Requirements

- macOS on Apple Silicon for the validated ECS target.
- Node.js 22 and pnpm.
- The repository checkout must include the Vistaar source at `vendor/vistaar` (currently pinned to commit `29f7d6c27310f9f232edfdca2b22c3c5a84a4c3e`).
- `pnpm start` and `pnpm package:dir` download the pinned official JioTV Go macOS ARM64 release and verify its SHA-256. The app can also use `JIOTV_GO_PATH`, an installed executable, or a pre-existing JioTV Go service on port `5001`.

## Development

```sh
pnpm install
pnpm build:app
pnpm start
```

`pnpm install` uses a `pnpm-workspace.yaml` supply-chain exception for the pinned Castlabs dependency graph, which includes a GitHub-hosted Electron node-gyp fork. The lockfile pins that source. The build policy approves only esbuild's install step and denies the unrelated Windows installer build script on this macOS-first project. The renderer is generated from the local Vistaar clone for each build; do not edit the generated `renderer/` directory.

On first run, the local streaming service starts if no compatible service is already listening. Open **Settings → Account → Sign in to Jio** and complete the OTP flow in Vistaar. The app-managed service shuts down when the app exits; an already-running service is reused and left alone.

## Apple Silicon package

```sh
pnpm package:dir
```

This fetches the official JioTV Go macOS ARM64 release, verifies the pinned SHA-256, builds the UI/main process, and creates a local `.app` directory package. It is not code-signed or notarized. Do not publish it as a production app until ECS/EVS VMP signing, Apple Developer ID signing, hardened runtime/library validation, notarization, clean install/upgrade, and packaged DRM playback have been validated.

## Security and scope

- Renderer Node integration is disabled; context isolation and Chromium sandboxing are enabled.
- IPC methods are fixed and typed. Renderer code cannot start processes, read files, or request arbitrary local service URLs.
- Jio account tokens, stream URLs, and DRM payloads are not returned to Vistaar UI or written to diagnostics.
- No Widevine CDM is downloaded or copied by this app. ECS's authorized component updater remains responsible for its provisioned CDM.
- The Jio Go binary is stored under Electron user data for app-managed credentials/configuration. Closing the app stops only the child process it started.
- Do not interpret catalogue response success, EME exposure, MediaKeys creation, or a player iframe load as proof that a channel played. The port still needs actual decoded audio/video validation in the packaged Vistaar app.

## Project documents

- [DRM feasibility](docs/DRM_FEASIBILITY.md)
- [DRM playback evidence](docs/DRM_TEST_RESULTS.md)
- [Vistaar desktop architecture and checklist](docs/VISTAAR_DESKTOP_ARCHITECTURE.md)
- [Windows/Linux porting notes](docs/PORTING_NOTES.md)

## Upstream licenses

Vistaar's MIT license is included in the packaged app. JioTV Go's current repository states CC BY 4.0; its binary notice records the upstream attribution and asks distributors to verify the asset's coverage. Retain those notices before redistributing. This project does not include or redistribute a Widevine CDM.
