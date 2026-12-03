# Vistaar TV Desktop — implementation verification

**Date:** 2026-12-03 · **Target:** macOS 27.2, Apple Silicon (arm64)
**ECS baseline:** `45.2.1+wvcus` (Electron 45.2.1)

## Observed results

| Check | Result | Evidence |
|---|---|---|
| Vistaar source audit | Passed | Local upstream clone at `vendor/vistaar`, commit `29f7d6c27310f9f232edfdca2b22c3c5a84a4c3e`; framework, app screens, state, platform layer and current Jio player path inspected. |
| Renderer build and strict typecheck | Passed | `pnpm build:app` completed; esbuild generated the renderer and TypeScript checked renderer + Electron main. |
| Desktop pointer, wheel, and arrow-key controls | Build passed; interactive behavior not visually verified | Pointer hover no longer changes navigation focus. Home, category, favorites, settings, search, channel list, and guide content now scroll independently from arrow-key focus. Arrow-key focus, Enter activation, and disabled remote hold actions remain. Manual interaction still needs a user run. |
| Vistaar-native Jio integration surface | Implemented; manual sign-in/playback not verified | Replaced the embedded service home/login page with Vistaar OTP controls using the pinned service's documented `/login/sendOTP` and `/login/verifyOTP` handlers. Jio playback now targets the pinned v3.22.0 standalone `/mpd/:channelID` player route instead of `/play/:id`'s service-branded page. |
| JioTV Go asset | Passed | Official v3.22.0 macOS ARM64 asset SHA-256 verified as `ccec8bfbde5e1a05ac36db1563075a5702f3c72eea56279f4a2630dbfc47d857`. |
| Apple Silicon packaging | Passed | Final artifact: `release-vistaar-final/mac-arm64/Vistaar TV.app`, built with ECS 45.2.1+wvcus and electron-builder 26.0.12. The earlier feasibility package in `release/` was not overwritten. |
| License notices in package | Passed | The final app contains `Vistaar-LICENSE.txt`; JioTV Go's extra resources contain the pinned release URL, SHA-256, and CC BY 4.0 attribution notice. |
| Packaged launch and managed service startup | Passed for first integration package | Opened `release-vistaar/mac-arm64/Vistaar TV.app`. Its bundled `jiotv_go` process listened on `127.0.0.1:5001`; `GET /` returned HTTP 200. The final artifact includes later single-instance and health-poll changes and was packaged successfully, but not relaunched in this session. |
| Actual channel JSON contract | Passed | Live `GET /channels` returned HTTP 200 and 1,054 entries in `result`. Observed fields include `channel_id`, `channel_name`, `logoUrl`, `channelCategoryId`, `channelLanguageId`, `isHD`, `requiresSubscription`, plus stream/license URL fields. The adapter returns only display metadata and omits `channel_url` and `key_url`. |
| Native UI visual inspection | Not verified | The packaged process launched, but this session has no callable Computer Use `node_repl` tool for reading the app accessibility tree or screenshot. No visual success claim is made. |
| Player telemetry instrumentation | Built, not exercised | The trusted JioTV Go player frame's preload can report sanitized ready state, dimensions, decoded frame/audio counters, and media errors to main. Settings → About displays those measurements. No metrics were captured from actual Vistaar playback in this run. |
| Native Vistaar sign-in / OTP | Not verified | The Vistaar sign-in form and secure main-process bridge are built, but no account or OTP was entered during this implementation run. |
| Non-DRM playback in Vistaar package | Not verified | No Vistaar player media counters were observed. Earlier B4U playback evidence belongs to the separate DRM feasibility POC, not this Vistaar integration. |
| DRM playback in Vistaar package | Not verified | No JioTV Go `/play/143` iframe media state, license result, decoded audio, or decoded video was observed in this Vistaar build. The earlier packaged DRM pass belongs to the separate feasibility POC and is not evidence for this port. |
| Service shutdown on app quit/recovery | Not verified | The launched app and its managed service were left available for inspection; the close/restart sequence was not observed. |

## Current assessment

The Vistaar-derived renderer, secure Electron bridge, verified JioTV Go catalogue mapping, and Apple Silicon package build are implemented. The first packaged integration build started its bundled local JioTV Go v3.22.0 service. The final artifact also packages successfully with the lifecycle fixes. This is a **working integration build**, not yet a validated playback port: the defining non-DRM and DRM playback checks still need to be run in this packaged app.

The observed `/channels` catalogue contains all 1,054 rows, and the available fields mark channels requiring a separate subscription. This adapter currently displays the service-returned rows and marks `requiresSubscription`; it does not recreate Vistaar's original per-account channel probing because JioTV Go owns playback entitlement checks. Confirm plan visibility and entitlement errors during an authenticated user test.

## Manual follow-up checklist

1. In Settings → Account, complete the Vistaar-native OTP sign-in flow and confirm the account connects.
2. Check that the app shows actual available channels; verify search, genre/language categories, favorites, and recent channels.
3. Play a known non-DRM channel and capture `readyState`, decoded frame count, audio decode count, and playback state.
4. Play CNBC TV18 Prime (`143`) and capture the same measurements plus `MediaKeys` state and sanitized local `/drm` status.
5. Switch to/from a non-DRM channel, reload the player, enter/exit fullscreen, restart JioTV Go, and restart the packaged app.
6. Open Settings → About and record player telemetry; independently confirm that frames and decoded audio values increase while playing.
7. Quit the app and confirm the app-owned Go process exits; reopen and verify the service starts again.
8. Record each observation in this report. A successful player page load or HTTP 200 alone does not count as playback.
