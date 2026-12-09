# GO TV Desktop — architecture and implementation checklist

## Repository audit

- **Upstream baseline:** The source and commit are recorded in [source provenance](UPSTREAM_SOURCE.md). The integrated frontend is maintained in `src/renderer` and `src/renderer-assets`.
- **Web framework/build:** platform-neutral TypeScript and DOM (no React or Vite), bundled by esbuild into an IIFE. `webos/` and `tizen/` package the same web app; Android TV has a separate Kotlin/Media3 implementation in `app/`.
- **Web application:** `web/src/main.ts` starts a small screen/navigation framework. `ui/` contains home, channel browser, guide, player, favorites, search, and settings. `catalog.ts`, `free.ts`, and `store.ts` hold catalogue state, M3U parsing, favorites/recents, and preferences. TV remote navigation is implemented in `nav/`.
- **Current provider/player assumptions:** `api.ts` directly calls Jio login, catalogue, EPG, playback, and token-refresh APIs. `playback.ts` resolves Jio HLS directly and `Engine.load()` explicitly rejects DASH/DRM. The app's login screen performs OTP handling itself. `platform.ts` contains webOS Luna and Tizen branches.
- **Reusable upstream work:** home and channel browsing, category/language filters, channel cards/logos, search, favorites, recents, guide grid, settings/layout preferences, free M3U channels, focus navigation, and most TV visual styling. These stay upstream-derived; desktop-specific code belongs in the integration layer.
- **Required adaptations:** remove renderer-side Jio API/login/token handling; replace it with a typed local-service provider client. Keep free M3U playback in GO TV's existing HLS engine. Delegate protected playback to the pinned JioTV Go release's `/mpd/:channelID` handler (verified in its v3.22.0 source) so its existing DRM/license flow remains the sole Jio DRM implementation. Render sign-in and account screens with GO TV components.

## Integration architecture

Use the existing root Electron ECS project as the application/runtime and keep `electron` pinned to `github:castlabs/electron-releases#v45.2.1+wvcus`. GO TV's integrated frontend is maintained directly in `src/renderer`; `scripts/prepare-go-tv.mjs` copies it and its assets into the generated `renderer/` directory. No submodule or upstream checkout is needed to build. The app must not switch to stock Electron.

The desktop renderer remains framework-agnostic and uses upstream GO TV DOM components. A typed `TVProvider` client owns catalogue, EPG, and playback selection. Its provider calls a fixed, allowlisted preload API; the preload exposes no generic IPC, filesystem, process, or arbitrary-URL methods. Electron main makes loopback requests to the local service for catalogue data and documented OTP send/verify operations, returning only status and sanitized errors. The service stores authentication credentials; renderer code never receives access tokens. Playback URLs are built in main from a validated channel ID and point to the documented standalone `/mpd/:channel_id` player route; stream URLs, license URLs, credentials, and DRM payloads are not surfaced to GO TV code. The full service home/player shell is not embedded.

Desktop interaction adapts GO TV's remote-oriented spatial focus layer: pointer hover never changes keyboard focus; wheel and two-finger trackpad gestures scroll the home feed and native content regions, and pixel-scroll GO TV's virtualized channel list; arrow keys retain spatial focus movement with a desktop focus ring; and Enter activates without remote long-press actions. Escape continues to navigate back.

The main window hosts the local GO TV UI. Its player screen embeds the JioTV Go player route in the same window for Jio channels; GO TV's existing video engine remains responsible for free M3U channels. Main-process navigation policy allows only the app UI and the loopback JioTV Go origin, including its player frame, and denies external navigation/popups. The Jio Go frame's isolated preload reports only sanitized media counters and state to main; it does not expose frame DOM or DRM data. Main owns JioTV Go lifecycle, CDM readiness, menus, diagnostics, and fullscreen. Platform-dependent service execution, paths, settings, and window actions are behind main-process interfaces so future Windows/Linux implementations do not add platform checks to GO TV UI.

## Verified JioTV Go integration facts and open contract items

- The desktop process manager uses the bundled official executable with `--skip-update-check serve`, `JIOTV_PATH_PREFIX` under app user data, and verifies readiness by checking the JioTV Go home page at `http://127.0.0.1:5001/` (not an invented `/health`).
- The existing DRM report records `/channels`, documented player routes `/play/:channel_id`, `/player/:channel_id`, and local license traffic. The pinned v3.22.0 source registers `/mpd/:channelID` as a standalone Shaka DRM player route; the public path guide separately documents `/channels`, `/play/:channel_id`, `/player/:channel_id`, `/live/mpd/:channel_id`, and `/live/key/:channel_id`.
- The existing app's known-working DRM path must remain the JioTV Go player route inside ECS. The GO TV DASH/DRM Engine path must not be activated or replaced with a new license client.
- The bundled JioTV Go v3.22.0 executable was started by the first packaged GO TV app launch on this machine. Its live `/channels` response was HTTP 200 with 1,054 rows under `{ code, message, result }`. The first row confirmed `channel_id`, `channel_name`, `logoUrl`, `channelCategoryId`, `channelLanguageId`, `isHD`, and `requiresSubscription`; it was CNBC TV18 Prime (`143`). The response also contains `channel_url` and `key_url`, which the Electron IPC adapter deliberately omits. The provider mapping now uses the observed fields and subscription marker.
- Authentication contract inspection used the official JioTV Go v3.22.0 source at commit `b118b8229a3e954932235244d42047cdb2c6ddb0`. It registers `POST /login/sendOTP` and `POST /login/verifyOTP`; the web client sends JSON `{number: "+91…"}` and `{number: "+91…", otp: "…"}`. The verification handler stores credentials in the service and returns a status plus credential fields. The desktop bridge discards those fields and returns only success or a generic error.
- The provider maps only observed display fields (ID, display name, logo, language, genre, HD, and subscription visibility). The EPG JSON route/shape and logged-in state remain unverified against this release. Until verified, programme data stays empty rather than relying on an invented route.

## Implementation checklist

### Phase 1 — audit and integration foundation

- [x] Inspect the upstream frontend, record its baseline, and inspect its web/player/data contracts.
- [x] Read existing DRM feasibility and playback evidence; pin and preserve ECS.
- [x] Record architecture, reusable surfaces, and risks in this document.
- [x] Record the upstream commit and preserve its MIT notice; maintain the integrated source locally.

### Phase 2 — GO TV renderer integration

- [x] Bring upstream-derived web source and styling into `src/renderer` and `src/renderer-assets` without a build-time upstream dependency.
- [x] Implement typed provider contracts and a JioTV Go adapter using only verified, sanitized service data.
- [x] Route Jio playback through JioTV Go's existing local player; keep free M3U playback in GO TV's player.
- [x] Adapt Jio sign-in, status, and service-unavailable states without renderer access to credentials or arbitrary IPC.
- [x] Preserve GO TV-derived navigation, categories, search, favorites, recents, and settings. EPG remains unavailable pending verification of the service contract.

### Phase 3 — macOS desktop runtime

- [x] Keep ECS/CDM startup and current service manager behavior; add app title/icon/menu and desktop shortcuts.
- [x] Add loopback-only and trusted navigation rules that support the Jio Go playback frame.
- [x] Keep diagnostics available without covering the normal GO TV experience.
- [x] Keep process, provider, settings, and runtime contracts in the desktop layer so future platform implementations can be added without renderer OS checks.

### Phase 4 — verification and packaging

- [x] Typecheck/build the integrated renderer and Electron app.
- [x] Verify the live catalogue contract and sanitized field mapping. Service failure UI, search/categories/favorites, and service recovery still need interactive verification.
- [ ] Verify free and DRM Jio playback in ECS, including channel switch, reload, restart, fullscreen, and audio/video evidence.
- [x] Build and launch an Apple Silicon packaged app; DRM playback re-test remains outstanding.
- [x] Update the manual test report with only observed results; document Windows/Linux and signing constraints.

## Risks and boundaries

- The original upstream Jio client included direct API headers, OTP handling, session tokens, and an independent playback resolver. Those are not the desktop's Jio provider because JioTV Go owns authentication and DRM playback.
- JioTV Go's public web route is documented, but the route's behavior in an iframe and its catalogue/EPG response fields must be checked against the pinned v3.22.0 executable. Do not infer that a successful HTTP response means media playback.
- The desktop build must preserve ECS `45.2.1+wvcus`, provisioned Widevine behavior, and the tested JioTV Go runtime. Cross-platform architecture does not mean Widevine or service behavior is already validated on Windows/Linux.
- The upstream web source is MIT-licensed; its license is copied into the packaged app. JioTV Go's current repository documentation states CC BY 4.0, and the bundled binary notice carries the source and attribution. Confirm the release executable is covered by that same license before publishing.
