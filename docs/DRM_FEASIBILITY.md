# DRM feasibility: JioTV Desktop

**Status: DRM playback verified in both the development ECS app and a local packaged macOS ARM64 `.app` build.** Initial research was completed on 2026-11-27, before a CDM or playback test was available. Follow-up packaged test evidence and limitations are in [DRM_TEST_RESULTS.md](DRM_TEST_RESULTS.md).

## Executive assessment

There is a legitimate technical route to attempt this: use a supported Castlabs Electron for Content Security (ECS) build, provision its Widevine CDM through the provided component updater, and use its authorized VMP signing process. Castlabs says ECS supports macOS, and its latest release listings include a Darwin arm64 build. This is materially different from copying a CDM out of Chrome, which this project will not do.

JioTV Go states that its DRM workflow supports official Chrome and Firefox and does not promise Electron support. Follow-up testing demonstrates actual playback of one DRM-marked channel in the development ECS app and in a local packaged ECS `.app`, including after restarting that package. JioTV Go's DRM route returned HTTP 200 and Chromium decoded video and audio in both packaged runs. This proves the approach works in this local configuration; it does not establish support for other channels, other Macs, or production distribution. EME exposure alone is not playback evidence; the report records actual media measurements separately.

**Recommendation:** the core playback feasibility spike has passed for one DRM channel in a local packaged app. It is reasonable to proceed with the next application stage while treating other-channel coverage and signed distribution as follow-up validation.

### Follow-up validation (2026-11-28)

The user-started JioTV Go v3.22.0 server is reachable at `http://127.0.0.1:5001/`; `/channels` returned HTTP 200 with 1,052 rows. ECS `45.2.1+wvcus` (Electron `45.2.1`, Chromium `156.0.8078.75`) was installed from Castlabs' official GitHub source and its Component Updater provisioned Widevine CDM `4.10.3112.0`. EME access and `MediaKeys` creation succeeded. B4U Movies (`182`) played as a non-DRM control. CNBC TV18 Prime (`143`) played with `MediaKeys` attached; the JioTV Go `/drm` POSTs returned HTTP 200 and decoded video and audio counters increased. Playback succeeded after a development app restart and after restarting JioTV Go. The app was packaged with electron-builder for macOS arm64 without Apple code signing or EVS production signing. The packaged app played channel `143` on first launch and after a packaged-app restart, with decoded video/audio and successful `/drm` responses. Detailed measurements and limits are in [DRM_TEST_RESULTS.md](DRM_TEST_RESULTS.md).

The subsequent package now embeds the official JioTV Go v3.22.0 macOS ARM64 release asset and verifies its published SHA-256 at package time. The packaged app was launched and the bundled service returned HTTP 200. JioTV Go data is stored under the app-specific Electron user-data directory. A macOS application-menu uninstall action is provided to remove the app bundle and that app-specific data; this action has not yet been functionally exercised. GitHub currently marks the upstream repository license as `NOASSERTION`; verify redistribution rights before publishing this bundle.

## Findings

### Electron and Chromium

- On the research date, the current supported stable Electron line is 45.5.0, using Chromium 156.0.8078.109. Electron’s release schedule shows macOS builds as part of its normal release support; this does not itself imply Widevine support.
- Electron’s current command-line documentation describes `--widevine-cdm-path` and `--widevine-cdm-version` as experimental. They only take effect in builds compiled with `enable_widevine = true`. Packaged applications must include the expected CDM directory beside the executable; arbitrary path loading is ignored in packaged apps.
- Consequently, an ordinary stock Electron binary should not be treated as having Widevine. Its EME API may be present while `com.widevine.alpha` is unavailable. A custom Electron build alone also does not provide a licensed CDM or VMP identity.
- Castlabs ECS is a fork of Electron specifically for Widevine-enabled playback. Its documentation describes macOS support, an updater-based CDM installation, and VMP signing. Its release page lists macOS arm64 assets. This supplies a credible Apple Silicon route, subject to selecting a currently supported compatible ECS release and verifying the CDM and signature on the actual machine.

### Authorized CDM and VMP provisioning

- Electron does not supply the Widevine CDM as part of stock Electron. Do not retrieve it from a Chrome installation or distribute it independently.
- ECS uses its component updater to install and update Widevine. The app must await the component readiness API before opening a window that needs the CDM.
- Castlabs says its development builds are VMP-signed for development use and some UAT or other accepting servers. Castlabs documents EVS production VMP signing as a free service that requires account signup. The packaged test in this project played without an EVS production signature; this only establishes that the local JioTV Go/license setup accepted this ECS development-signed app. Other services or deployments may require production VMP signing.
- The repo should keep CDM material out of source control and app artifacts unless the official provisioning mechanism specifically manages its licensed runtime distribution. No credentials, certificates, or VMP signing secrets belong in the renderer or logs.
- The Castlabs FAQ says macOS library validation may need an entitlement exception for the CDM to load. That has notarization and signing implications and must be tested with the chosen packaging/signing configuration; it is not a reason to turn off Chromium sandboxing.
- Local environment inspection found no installed `castlabs-evs` Python package, no EVS-related environment variables, and zero valid macOS code-signing identities. The expected JioTV Go credential file was absent at its documented default path, but the already-running service served the catalog and authorized observed playback. EVS was not needed for the successful local packaged test; it remains a possible next step for production VMP validation.

### JioTV Go workflow and restrictions

- JioTV Go’s DRM documentation says DRM works from `http://localhost` or HTTPS and recommends that the server and viewing client run on the same device. It identifies Chrome and Firefox as the officially supported browsers; other browsers may work but are unsupported by the project.
- The documented web player routes include `/play/:channel_id`, `/player/:channel_id` and `/clappr/:channel_id`. The channel API is `/channels`; its DRM entries contain a `channel_url` MPD manifest and `key_url`. The license route is documented as `/live/key/:channel_id`. The POC should load the existing JioTV Go web player rather than recreate license requests or credentials handling.
- The documented `serve` defaults are host `localhost` and port `5001`. Login can be completed in the web interface at `http://localhost:5001/` or through `jiotv_go login otp`. Credentials are written by JioTV Go to `jiotv_credentials_v2.json` in its configured data directory.
- The reviewed public usage and URL-path documentation does not specify a dedicated health-check endpoint. Before process integration, inspect the selected release’s actual implementation and use a verified local readiness check (initially, an HTTP response from the documented home page) rather than inventing `/health`.
- The docs describe a `drm` / `JIOTV_DRM` configuration setting, default true. If DRM cannot be made to work, disabling DRM may allow unprotected channels, but it will not satisfy the DRM objective.

### License server, browser restrictions, and remaining unknowns

No publicly reviewed JioTV Go document establishes whether Jio’s license service accepts an ECS client, its VMP identity, or its macOS ARM64 environment. JioTV Go calls Chrome/Firefox supported and all other browsers unsupported. Only an actual playback test can distinguish among license rejection, missing/invalid VMP, CDM initialization failure, codec/media capability issues, origin/security policy, and a player integration problem.

The upstream project’s current documentation also does not make a claim that Electron is supported. No license credentials or stream URLs should be hardcoded or logged. Do not attempt to spoof browser identity, alter license payloads, disable DRM, or bypass a VMP/license decision.

## Apple Silicon, codecs, signing

- **Architecture:** ECS lists macOS arm64 assets, and JioTV Go publishes a `jiotv_go-darwin-arm64` binary. These are promising platform matches; validate both as arm64 on an M-series Mac.
- **VMP / signing:** this test Mac's JioTV Go flow accepted the development VMP-signed ECS package. Production VMP signing is available through Castlabs EVS, which Castlabs documents as free with account signup. Whether a particular JioTV service environment requires production VMP is not established by this single-machine test. Apple code signing/notarization is a separate macOS distribution concern, not the DRM condition tested here.
- **Library validation:** Castlabs documents a macOS entitlement consideration for loading the separately provisioned CDM. Verify the entitlement and code signature of the final package; do not assume an unpackaged development run proves packaged behavior.
- **Codecs:** Electron/Chromium media codec support is build- and codec-dependent. The reviewed JioTV docs do not specify every DRM stream’s codecs. Query `MediaSource.isTypeSupported` / `canPlayType` and record actual manifest codec strings during a test. This is diagnostic only and not proof of decryption or playback.

## Feasibility decision

| Requirement | Research result | Status |
|---|---|---|
| Embedded Chromium can expose Widevine | Possible with ECS / a Widevine-enabled build and provisioned CDM | Conditional |
| Authorized CDM delivery exists | ECS component updater; no Chrome extraction required | Plausible, must validate entitlement/workflow |
| macOS Apple Silicon support | ECS and JioTV Go arm64 binaries ran on the M-series host; CDM provisioned | Verified for development runtime |
| VMP/signing path exists | Castlabs EVS service for production VMP signing; signup required | Documented; not used for the successful local package test |
| Jio license service accepts Electron | Tested local JioTV Go `/drm` POSTs returned HTTP 200 and the DRM channel played in ECS | Verified for this development runtime and channel |
| Codec compatibility | Tested channel decoded 1920×1080 video frames and audio in Chromium | Verified for tested channel; other channels not assessed |
| DRM channel plays in packaged app | Channel 143 played on first launch and after app restart; `/drm` responses HTTP 200, decoded video/audio observed | Verified for this local package with ECS development VMP; production VMP and distribution not tested |

Overall: **DRM playback is demonstrated in Electron ECS, including a local packaged macOS ARM64 app.** EVS production VMP signing is not a blocker to this local test result, but production VMP status, Apple signing/notarization, distribution, other channels, and other Macs remain untested. The current result does not establish support for every channel or a production-ready signed package.

## Repository and release inspection notes

The supplied workspace was empty (no local checkout or project files), so inspection used the upstream repository and official documentation pages. The latest JioTV Go release page identified v3.22.0 on 2026-11-27; its assets UI did not expose a verified download URL in the research result. The official installation guide lists `jiotv_go-darwin-arm64`. Before bundling or downloading that executable, pin the release and verify its asset/checksum/signature against the release’s actual assets. Do not use an invented binary URL.

The official docs reviewed describe startup/authentication/configuration and the public route inventory, but do not name a separate health endpoint. A concrete implementation should verify the chosen release source and launch options before coding the process manager.

## Sources

- [Electron stable releases](https://releases.electronjs.org/?channel=stable)
- [Electron release schedule](https://www.electronjs.org/docs/latest/tutorial/electron-timelines)
- [Electron command-line switches: Widevine options](https://www.electronjs.org/docs/latest/api/command-line-switches#--widevine-cdm-pathpath)
- [Electron source documentation for Widevine switches](https://github.com/electron/electron/blob/main/docs/api/command-line-switches.md)
- [Castlabs Electron for Content Security](https://github.com/castlabs/electron-releases)
- [Castlabs ECS releases](https://github.com/castlabs/electron-releases/releases)
- [Castlabs Widevine certification and VMP signing](https://castlabs.com/security/widevine-certification/)
- [Castlabs FAQ: VMP and macOS library validation](https://github.com/castlabs/electron-releases/wiki/FAQ)
- [JioTV Go DRM documentation](https://jiotv_go.rabil.me/drm.html)
- [JioTV Go usage and CLI documentation](https://jiotv_go.rabil.me/usage/usage.html)
- [JioTV Go URL paths](https://jiotv_go.rabil.me/usage/paths.html)
- [JioTV Go configuration](https://jiotv_go.rabil.me/config.html)
- [JioTV Go installation guide](https://github.com/JioTV-Go/jiotv_go/blob/develop/docs/get_started.md)
- [JioTV Go latest release](https://github.com/JioTV-Go/jiotv_go/releases/latest)
