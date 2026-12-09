# Windows and Linux build status

The release workflow builds native Windows x64, Linux x64, and macOS Intel packages. It builds the Apple Silicon package on an Intel macOS runner with the ARM Castlabs Electron ECS runtime and ARM JioTV Go binary, avoiding delays in GitHub's ARM macOS runner pool. Each build verifies the official JioTV Go 3.22.0 executable for its target. The service discovery and bundled executable paths in `electron/services/jiotv-go.ts` support all three operating systems.

These builds have not yet been exercised on clean Windows and Linux machines. Before treating either as a verified playback release, check first-run setup, Free TV decoding, Jio TV login and protected playback, codec and CDM provisioning, channel switching, audio and quality controls, fullscreen, service shutdown, upgrades, and local firewall behavior. The packages are unsigned; signing and platform-specific installer integration are future work.
