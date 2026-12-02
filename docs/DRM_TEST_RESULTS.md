# DRM feasibility test results

**Overall classification: PASS for local packaged DRM playback on this test Mac.**  
**Production EVS/VMP signing, Apple signing/notarization, and distribution:** not tested.  
**Date:** 2026-11-28  
**Target:** macOS 27.2.1, Apple Silicon (`arm64`)

**Packaging update (2026-12-03):** the current app package embeds the official JioTV Go `v3.22.0` Darwin ARM64 executable, verified against the SHA-256 digest published by its GitHub release. I confirmed the packaged app launched this bundled executable and JioTV Go returned HTTP 200 at `127.0.0.1:5001`. DRM playback was not re-run after this packaging change. The packaged macOS uninstall action removes the bundle and app-specific data, but that uninstall action itself has only been build-checked. The playback evidence below remains from the same ECS and JioTV Go versions using the separately installed executable.

The packaged-app `PASS` criterion is met for the local `.app` directory build: CNBC TV18 Prime produced advancing decoded video frames and decoded audio inside the packaged Electron window, and the local JioTV Go `/drm` POSTs returned HTTP 200. The test passed both on first launch and after restarting the packaged app. The package had no EVS production signature and no Apple code signature or notarization. ECS releases carry a development VMP signature; this test therefore shows that the development ECS package was accepted in this setup, not that production VMP signing is unnecessary in every deployment.

## Verified environment

| Item | Observed |
|---|---|
| Host | macOS 27.2.1, Apple Silicon (`arm64`) |
| JioTV Go | v3.22.0 running at `http://127.0.0.1:5001/` |
| Service home | HTTP 200 |
| Channel catalogue | `/channels`: HTTP 200, 1,052 rows |
| Player routes | `/play/182` and `/play/143`: HTTP 200 |
| ECS | Castlabs `45.2.1+wvcus`, macOS arm64 build |
| Electron / Chromium | Electron `45.2.1`; Chromium `156.0.8078.75` |
| Widevine CDM | `4.10.3112.0`, provisioned by the ECS Component Updater |
| Packaged artifact | `release/mac-arm64/JioTV DRM Feasibility POC.app`, electron-builder `26.0.12`, macOS `dir` target, `arm64` |
| Package signing | No EVS production VMP signature; ECS development VMP signature retained; electron-builder skipped Apple code signing (`identity: null`); not notarized |
| EME | API available; `com.widevine.alpha` exposed |
| CDM initialization | `requestMediaKeySystemAccess` granted; `createMediaKeys()` succeeded |

## Playback tests

| Test | Result | Evidence |
|---|---|---|
| Regular Chrome control | Not run | Google Chrome is not installed; the official installer image could not be mounted. No Chrome outcome is claimed. |
| Non-DRM channel in ECS | **Passed in development ECS** | B4U Movies (`channel_id=182`): play promise resolved; playback advanced from about 36 to 44 seconds over 8 seconds; 1920×1080; 206 decoded video frames; 139,418 decoded audio bytes; unmuted, volume 1; no media error. |
| DRM channel in ECS | **Passed in development ECS** | CNBC TV18 Prime (`channel_id=143`): `mediaKeysAttached=true`; playing at 1920×1080; decoded video frames and audio bytes increased; unmuted, volume 1; no media error. The player made two POST requests to the local JioTV Go `/drm` route; both returned HTTP 200. Request and response bodies were not inspected or logged. |
| Same DRM channel after application restart | **Passed in development ECS** | After stopping and relaunching ECS with the same profile, channel 143 again had attached MediaKeys, playing video, 1920×1080 output, 455 decoded video frames, 225,668 decoded audio bytes, and no media error. Two `/drm` POST responses returned HTTP 200. |
| Channel switching | **Passed in development ECS** | Switched from B4U Movies (`182`) to CNBC TV18 Prime (`143`) in the same JioTV Go web UI. The non-DRM channel played at 640×360 with 125 decoded video frames and 86,105 decoded audio bytes. The DRM channel played at 1280×720 with MediaKeys attached, 287 decoded video frames, and 144,019 decoded audio bytes; no media error. The DRM route returned HTTP 200. |
| DRM player reload | **Passed in development ECS** | Reloaded channel `143`; it recovered to playing at 1920×1080 with MediaKeys attached, 236 decoded video frames, 119,188 decoded audio bytes, no media error, and successful `/drm` responses (HTTP 200). |
| Fullscreen playback control | **Passed in development ECS** | The app's fullscreen control toggled native Electron window fullscreen into and back out of fullscreen. This verifies the control path; continuous playback while fullscreen was not separately measured. |
| JioTV Go service restart recovery | **Passed in development ECS** | Gracefully stopped the running service, confirmed `127.0.0.1:5001` became unavailable, restarted `jiotv_go start` (v3.22.0), confirmed home and channel catalogue returned HTTP 200, then reloaded channel `143`. DRM playback recovered at 1920×1080 with MediaKeys attached, 395 decoded video frames, 196,465 decoded audio bytes, no media error, and successful `/drm` responses (HTTP 200). |
| Packaged ECS DRM playback, first launch | **Passed (no EVS or Apple signing)** | Packaged app launched from `release/mac-arm64/JioTV DRM Feasibility POC.app`; channel `143` played at 1280×720 with MediaKeys attached, 384 decoded video frames, 190,406 decoded audio bytes, audio enabled, and no media error. The two observed local `/drm` responses returned HTTP 200. The ECS development VMP signature was retained. |
| Packaged ECS DRM playback after app restart | **Passed (no EVS or Apple signing)** | Quit and relaunched the same packaged `.app`; channel `143` played at 1920×1080 with MediaKeys attached, 320 decoded video frames, 159,733 decoded audio bytes, audio enabled, and no media error. Two `/drm` responses returned HTTP 200. The ECS development VMP signature was retained. |

Audio evidence is Chromium’s decoded-audio-byte counter with the media element unmuted at volume 1. Physical speaker output was not captured independently. Video evidence is the live media element’s advancing playback state, dimensions, and increasing decoded frame count.

The requested regular Google Chrome control was unavailable: Google Chrome is not installed in `/Applications`, and the attempted official installer disk image could not be mounted by macOS (`hdiutil` reported that the image was not recognized). No Chrome result is claimed. The app's playback tests above are direct observations from the running ECS window, not a Chrome comparison.

## Diagnostics overlay verification

The integrated overlay was checked in the running Electron page after fixing preload IPC and iframe observation. For channel 143 it displayed:

- Electron `45.2.1`, Chromium `156.0.8078.75`, `darwin / arm64`.
- JioTV Go reachable and selected channel `143`.
- EME available; Widevine key system exposed.
- CDM initialization `MediaKeys created`; component status `new`, version `4.10.3112.0`.
- License request `HTTP success`.
- Media state playing at 1920×1080 with decoded frames and audio bytes increasing.

The overlay does not treat EME support or CDM initialization alone as playback success.

## Limits of this result

- The package is a local macOS ARM64 `.app` directory build, not a DMG/PKG installer or a distributed artifact.
- It had no EVS production VMP signature, Apple code signature, or notarization. The application bundle was built from official ECS `45.2.1+wvcus`, whose releases carry a development VMP signature.
- JioTV Go accepted the DRM license flow and playback worked in this exact local setup. We did not independently inspect a VMP Lab status or test a different user account, machine, or production deployment.
- The diagnostics report audio decode counters with audio enabled. Physical speaker output was not independently recorded during the packaged runs.
- Regular Google Chrome control remains unavailable as described above.

## Next validation step

For deployment beyond this local test, obtain an EVS account, VMP-sign the packaged ECS app, and repeat the same playback test while recording its VMP status. Keep EVS credentials out of source control, renderer code, command output, and logs. Apple Developer ID signing and notarization are separate distribution steps and were intentionally omitted here.

## Sources

- [Castlabs ECS releases](https://github.com/castlabs/electron-releases/releases)
- [Castlabs ECS README and Component Updater instructions](https://github.com/castlabs/electron-releases)
- [Castlabs ECS FAQ: VMP signing and macOS packaging](https://github.com/castlabs/electron-releases/wiki/FAQ)
- [Castlabs EVS signing service](https://github.com/castlabs/electron-releases/wiki/EVS)
- [Castlabs VMP status and verification](https://github.com/castlabs/electron-releases/wiki/VMP)
- [JioTV Go login and serve CLI documentation](https://jiotv_go.rabil.me/usage/usage.html)
- [JioTV Go URL paths](https://jiotv_go.rabil.me/usage/paths.html)
- [JioTV Go DRM documentation](https://jiotv_go.rabil.me/drm.html)
