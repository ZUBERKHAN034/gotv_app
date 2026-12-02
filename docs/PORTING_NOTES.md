# Windows and Linux porting notes

The renderer is shared TypeScript/DOM sourced from Vistaar. Provider mapping and player routing are platform-neutral; OS integration belongs in Electron main/preload and packaging.

## Existing abstractions

- `JioTVGoService` encapsulates executable discovery, launch, readiness, output redaction, monitoring, and shutdown. Its current executable candidates and bundle resource layout need OS-specific implementations before Windows/Linux packaging.
- `shared/contracts.ts` defines the typed boundary between the renderer and desktop runtime. Extend this contract rather than exposing Electron internals.
- `desktop/renderer-overrides/src/providers/TVProvider` keeps provider-facing UI operations separated from Electron IPC.
- The renderer uses a fixed JioTV Go player URL returned by main; it does not construct stream or license requests.
- Electron main owns the native app menu, window, fullscreen and service lifecycle.

## Windows

- Validate a Castlabs ECS Windows build and its authorized Widevine component provisioning independently; the macOS CDM result does not transfer.
- Pin and verify the official JioTV Go Windows AMD64/ARM64 release asset before adding it to the release map. Use `jiotv_go.exe`, preserve its notice and executable provenance, and use Windows process-tree termination so child processes do not outlive the app.
- Add Windows-specific app data/resource paths and package with a signed installer. Validate firewall/loopback behavior, code signing, VMP requirements, codecs, login, and actual DRM playback.
- Replace macOS uninstall behavior with the installer/uninstaller lifecycle. Never delete arbitrary directories through a renderer IPC call.

## Linux

- Validate ECS support and CDM availability for each target distribution/architecture. Widevine, hardware acceleration, codecs, and VMP behavior vary by distribution and must be tested directly.
- Pin the official JioTV Go Linux binary per architecture and preserve its provenance. Use signal/process-group cleanup and a loopback service address.
- Package separately for the chosen desktop formats (for example AppImage or deb/rpm) and verify sandbox, codec, and system-library requirements on clean installations.
- Implement desktop menus/window controls using platform capabilities; do not add OS-specific conditionals to Vistaar components.

## Shared validation required on each OS

1. ECS version/build, CDM updater authorization, CDM version, EME and MediaKeys initialization.
2. JioTV Go startup, service health/recovery, login and channel data contract.
3. Non-DRM playback and actual DRM audio/video decoding in development and packaged builds.
4. Player reload, protected/unprotected channel switching, fullscreen, app restart, service restart, and clean process exit.
5. Vendor signing, app signing/notarization where applicable, package upgrade/uninstall, and local-data cleanup.
