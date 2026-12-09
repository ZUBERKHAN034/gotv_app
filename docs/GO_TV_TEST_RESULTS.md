# GO TV Desktop — implementation verification

**Date:** 2026-12-03 · **Target:** macOS 27.2, Apple Silicon (arm64)
**ECS baseline:** `45.2.1+wvcus` (Electron 45.2.1)

**Packaging update (2026-12-08):** `pnpm package:dir` rebuilt the earlier integration package and verified the official JioTV Go ARM64 binary checksum. That was a build-only check; the refreshed package was not launched and its playback was not re-tested. The current GO TV package is `release-go-tv/mac-arm64/GO TV.app`; it has built successfully but has not been playback-tested after rebranding.

**Audio language fix (2026-12-08):** audio preference prioritizes a saved per-channel choice, an explicit channel label, Hindi for multilingual History TV18, then Jio metadata and system locale. Travelxp is handled by channel ID below. Electron sets Shaka's preferred language and re-applies selection on audio/variant track changes. See [Free TV source and audio notes](FREE_TV_SOURCE_STRATEGY.md).

**False unavailable-screen fix (2026-12-08):** the player previously treated absence of a subframe-preload `playing` event within 25 seconds as proof that the Jio stream failed. The `/mpd/:channelID` page is sandboxed, so that preload signal is not reliable. Electron main now observes the local player frame directly for its media `playing`/`error` event and sends sanitized playback telemetry to GO TV; the startup timeout is 60 seconds. The message “no matching Free TV stream” still means no validated fallback was found, not that the Jio catalogue channel itself is known to be unavailable. The Apple Silicon package rebuilt successfully; live playback behavior has not yet been rechecked.

**Travelxp channel behavior (2026-12-08):** JioTV Go lists `Travelxp HD` (ID `164`) and `Travelxp HD Hindi` (ID `562`) separately. The user confirmed both streams have reversed source labels: `Travelxp HD` needs the option labelled Hindi to produce English audio, while `Travelxp HD Hindi` needs the option labelled English to produce Hindi audio. GO TV now chooses `hi` for ID `164` and `en` for ID `562`. Jio's menu labels remain unchanged. A manual choice stops automatic reselection for that playback session.

**Manual audio choice:** choosing any audio option in the embedded JioTV Go player disables the automatic preferred-track watcher for that player session, so it does not switch the user's selection back.

**Guide and card artwork (2026-12-08):** The desktop Jio provider previously returned an empty programme list, so the guide and programme details had no data. It now reads JioTV Go v3.22.0's `/epg/:channelID/:offset` route through the secure main-process bridge and uses its `/jtvposter/:date/:file` route for available programme artwork. Cards load posters only when visible; channels without a poster keep their gradient artwork. In the newly packaged Apple Silicon build, `/epg/164/0` returned HTTP 200 with 49 programmes, including a current programme, and the current programme poster returned HTTP 200 as `image/jpeg` (471,092 bytes). The packaged app was opened and its local service responded. The rendered guide and cards have not been visually inspected in this run, and these poster images are not live video previews.

## Observed results

| Check | Result | Evidence |
|---|---|---|
| Upstream source audit | Passed | Upstream commit `29f7d6c27310f9f232edfdca2b22c3c5a84a4c3e` was inspected. GO TV now maintains the integrated source in `src/renderer` and `src/renderer-assets`, with the MIT notice in `licenses/upstream-ui-MIT.txt`. |
| Renderer build and strict typecheck | Passed | `pnpm build:app` completed; esbuild generated the renderer and TypeScript checked renderer + Electron main. |
| Desktop pointer, wheel, and arrow-key controls | Build passed; interactive behavior not visually verified | Pointer hover no longer changes navigation focus. Home, category, favorites, settings, search, channel list, and guide content now scroll independently from arrow-key focus. Arrow-key focus, Enter activation, and disabled remote hold actions remain. Manual interaction still needs a user run. |
| GO TV-native Jio integration surface | Implemented; manual sign-in/playback not verified | Replaced the embedded service home/login page with GO TV OTP controls using the pinned service's documented `/login/sendOTP` and `/login/verifyOTP` handlers. Jio playback now targets the pinned v3.22.0 standalone `/mpd/:channelID` player route instead of `/play/:id`'s service-branded page. |
| JioTV Go asset | Passed | Official v3.22.0 macOS ARM64 asset SHA-256 verified as `ccec8bfbde5e1a05ac36db1563075a5702f3c72eea56279f4a2630dbfc47d857`. |
| Apple Silicon packaging | Passed | Current artifact: `release-go-tv/mac-arm64/GO TV.app`, built with ECS 45.2.1+wvcus and electron-builder 26.0.12. The earlier feasibility package in `release/` was not overwritten. |
| License notices in package | Passed | The current app contains `UPSTREAM-LICENSE.txt`; JioTV Go's extra resources contain the pinned release URL, SHA-256, and CC BY 4.0 attribution notice. |
| Packaged launch and managed service startup | Passed for first integration package | An earlier integration package was opened. Its bundled `jiotv_go` process listened on `127.0.0.1:5001`; `GET /` returned HTTP 200. The current GO TV artifact packages successfully but has not been relaunched in this session. |
| Actual channel JSON contract | Passed | Live `GET /channels` returned HTTP 200 and 1,054 entries in `result`. Observed fields include `channel_id`, `channel_name`, `logoUrl`, `channelCategoryId`, `channelLanguageId`, `isHD`, `requiresSubscription`, plus stream/license URL fields. The adapter returns only display metadata and omits `channel_url` and `key_url`. |
| Native UI visual inspection | Not verified | The packaged process launched, but this session has no callable Computer Use `node_repl` tool for reading the app accessibility tree or screenshot. No visual success claim is made. |
| Player telemetry instrumentation | Built, not exercised | The trusted JioTV Go player frame's preload can report sanitized ready state, dimensions, decoded frame/audio counters, and media errors to main. Settings → About displays those measurements. No metrics were captured from actual GO TV playback in this run. |
| Native GO TV sign-in / OTP | Not verified | The GO TV sign-in form and secure main-process bridge are built, but no account or OTP was entered during this implementation run. |
| Non-DRM playback in GO TV package | Not verified | No GO TV player media counters were observed. Earlier B4U playback evidence belongs to the separate DRM feasibility POC, not this GO TV integration. |
| DRM playback in GO TV package | Not verified | No JioTV Go `/play/143` iframe media state, license result, decoded audio, or decoded video was observed in this GO TV build. The earlier packaged DRM pass belongs to the separate feasibility POC and is not evidence for this port. |
| Service shutdown on app quit/recovery | Not verified | The launched app and its managed service were left available for inspection; the close/restart sequence was not observed. |

## Current assessment

The GO TV-derived renderer, secure Electron bridge, verified JioTV Go catalogue mapping, and Apple Silicon package build are implemented. The first packaged integration build started its bundled local JioTV Go v3.22.0 service. The final artifact also packages successfully with the lifecycle fixes. This is a **working integration build**, not yet a validated playback port: the defining non-DRM and DRM playback checks still need to be run in this packaged app.

The observed `/channels` catalogue contains all 1,054 rows, and the available fields mark channels requiring a separate subscription. This adapter currently displays the service-returned rows and marks `requiresSubscription`; it does not recreate the upstream frontend's per-account channel probing because JioTV Go owns playback entitlement checks. Confirm plan visibility and entitlement errors during an authenticated user test.

## Manual follow-up checklist

1. In Settings → Account, complete the GO TV-native OTP sign-in flow and confirm the account connects.
2. Check that the app shows actual available channels; verify search, genre/language categories, favorites, and recent channels.
3. Play a known non-DRM channel and capture `readyState`, decoded frame count, audio decode count, and playback state.
4. Play CNBC TV18 Prime (`143`) and capture the same measurements plus `MediaKeys` state and sanitized local `/drm` status.
5. Switch to/from a non-DRM channel, reload the player, enter/exit fullscreen, restart JioTV Go, and restart the packaged app.
6. Open Settings → About and record player telemetry; independently confirm that frames and decoded audio values increase while playing.
7. Quit the app and confirm the app-owned Go process exits; reopen and verify the service starts again.
8. Record each observation in this report. A successful player page load or HTTP 200 alone does not count as playback.

## JioTV Go startup readiness (2026-12-08)

A direct probe of the bundled v3.22.0 ARM64 executable with GO TV's data path found that the service was listening on `127.0.0.1:5001`, yet `GET /` timed out after 1.5 seconds. That route loads channels and premium providers from upstream Jio APIs. In the same process, `GET /dashtime` returned HTTP 200 immediately with JioTV Go's `Server` header and a UTC timestamp. The old health check treated the slow home page as a failed service and could start a second process or show a false startup error.

GO TV now checks `/dashtime`, explicitly binds the managed service to `127.0.0.1:5001`, coalesces concurrent start calls, retries startup up to three times, and attempts controlled recovery after repeated health failures or an unexpected exit. It shows an error only after the retry budget is exhausted. A real-binary process-manager probe started the bundled service in 330 ms, saw a healthy response, and confirmed the managed process stopped cleanly. The rebuilt packaged `.app` then auto-started JioTV Go (PID 29052), recovered to a new healthy process (PID 29117) after a controlled SIGTERM, and left no port 5001 listener after the app quit. Actual channel playback was not retested as part of this service fix.
