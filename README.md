# GO TV

GO TV is an open-source desktop app for browsing and watching Free TV and, in India, Jio TV. It combines a single player, channel search, favourites, programme guides, country selection, and a local Jio TV account flow. The app runs on macOS, Windows, and Linux through Castlabs Electron ECS.

## Download

Download the latest build from [GitHub Releases](https://github.com/ZUBERKHAN034/gotv_app/releases). Releases contain a macOS ZIP for Apple Silicon and Intel, a portable Windows EXE, and a Linux AppImage. The current builds are unsigned. macOS may require opening the extracted app through **Open** in Finder; on Linux, mark the AppImage executable before running it. Windows and Linux builds are automated, but playback and DRM behavior on those platforms still need real-device validation.

On first launch, choose your country. GO TV suggests a country through IPinfo Lite when available and defaults to India if lookup fails. Jio TV appears only for India. The Free TV playlist starts with a validated list for the selected country and falls back to IPTV-org if that list cannot load. You can switch sources or use a custom playlist in **Settings → Free TV**. Jio TV requires your own eligible account; connect it under **Settings → Jio TV**.

## Build from source

Install Node.js 22 and pnpm 12.25.1, then run:

```sh
pnpm install --frozen-lockfile
pnpm start
```

`pnpm start` downloads the pinned JioTV Go 3.22.0 executable for your platform, checks its SHA-256, builds GO TV, and launches it. The maintained UI is in `src/renderer` and `src/renderer-assets`; `renderer/`, `dist/`, and `release-go-tv/` are generated.

Create a distributable for your current platform with `pnpm package:release`, or an unpacked app with `pnpm package:dir`. The packaging scripts fetch the matching Castlabs Electron runtime and JioTV Go binary. The release workflow in [`.github/workflows/release.yml`](.github/workflows/release.yml) builds all four release targets on GitHub runners, uploads build artifacts for manual runs, and publishes a GitHub Release when a `v*` tag is pushed.

## Country lookup token

Country lookup is optional. A local build can use `GO_TV_IPINFO_TOKEN` or a token file in Electron user data. Release builds read the `IPINFO_TOKEN` GitHub Actions secret through `scripts/prepare-ipinfo-token.mjs`. The token is excluded from git and copied into the packaged app at build time. **A token embedded in a public download can be extracted**, even though GitHub hides the repository secret in Actions. Use a token intended for public client distribution and rotate it if needed. Without a working token, the country picker remains usable with India preselected.

## Credits and licenses

GO TV's own source is [MIT licensed](LICENSE): you may use, copy, modify, distribute, and sell it under the MIT notice terms. Third-party code, binaries, flags, playlists, guide data, and services keep their own licenses or terms. See [third-party notices](licenses/THIRD_PARTY_NOTICES.md) and [frontend source provenance](docs/UPSTREAM_SOURCE.md).

- The original MIT-licensed frontend was created by **Pushkar Jadhao (fortyseven)**. Its copyright notice is retained in [`licenses/upstream-ui-MIT.txt`](licenses/upstream-ui-MIT.txt).
- [JioTV Go](https://github.com/JioTV-Go/jiotv_go) supplies the local Jio TV service. Its upstream license is CC BY 4.0; the official binary and attribution notice are included in packaged builds.
- [Castlabs Electron ECS](https://github.com/castlabs/electron-releases), [Electron](https://www.electronjs.org/), [hls.js](https://github.com/video-dev/hls.js), [flag-icons](https://github.com/lipis/flag-icons), and [saxes](https://github.com/lddubeau/saxes) power the runtime, streaming, flags, and XML parsing.
- [esbuild](https://github.com/evanw/esbuild), [TypeScript](https://github.com/microsoft/TypeScript), and [electron-builder](https://github.com/electron-userland/electron-builder) support development and packaging.
- [AdeelWajid's validated list](https://github.com/AdeelWajid/iptv_validated_list) and [IPTV-org](https://github.com/iptv-org/iptv) provide Free TV playlist sources. [IPTV-EPG.org](https://iptv-epg.org/) and [Open-EPG](https://www.open-epg.com/) provide optional guide feeds. [IPinfo](https://ipinfo.io/) supplies optional country lookup. These playlists and guide feeds are fetched at runtime; their channel streams and programme data are not covered by GO TV's MIT license.

GO TV does not bundle a Widevine CDM. Playback availability depends on the source, location, and account permissions. More detail is in the [Free TV source notes](docs/FREE_TV_SOURCE_STRATEGY.md), [guide notes](docs/FREE_TV_GUIDE.md), and [desktop architecture](docs/GO_TV_DESKTOP_ARCHITECTURE.md).
