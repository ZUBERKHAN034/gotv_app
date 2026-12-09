<p align="center">
  <img src="build/go-tv-icon.png" width="88" alt="GO TV app icon">
</p>
<h1 align="center">GO TV</h1>
<p align="center">Live TV from public playlists, with optional Jio TV access in India.</p>
<p align="center">
  <a href="https://github.com/ZUBERKHAN034/gotv_app/releases/latest"><strong>Download the latest release</strong></a>
  · <a href="#getting-started">Getting started</a>
  · <a href="#build-from-source">Build from source</a>
</p>

> [!IMPORTANT]
> **Independent project.** GO TV is not affiliated with, endorsed by, or sponsored by Jio TV, Jio, or their parent or affiliated companies. Their names and trademarks belong to their respective owners. Jio TV access requires your own eligible account.

GO TV is an open-source desktop player for macOS, Windows, and Linux. It plays channels listed in publicly available IPTV playlists (called **Free TV** in the app). If you select India, you can also connect your own Jio TV account. Search channels, save favourites, read programme listings, and control playback in one interface.

## Download

Choose the package for your computer on the [latest release page](https://github.com/ZUBERKHAN034/gotv_app/releases/latest).

| Platform | Package |
| --- | --- |
| macOS, Apple Silicon | ZIP containing the app |
| macOS, Intel | ZIP containing the app |
| Windows x64 | Portable EXE |
| Linux x64 | AppImage |

**These packages are unsigned.** See [Known limitations](#known-limitations) before installing.

## Getting started

1. Open GO TV and choose a country. The app suggests one through IPinfo when available; India is the fallback.
2. Browse **Free TV**. GO TV tries [AdeelWajid's validated list](https://github.com/AdeelWajid/iptv_validated_list) for your country first and uses IPTV-org if it cannot load. A listing in either playlist does not guarantee a working stream. Change the country or source, or add a custom playlist, in **Settings → Free TV**.
3. In India, open **Settings → Jio TV** to connect your own eligible Jio TV account. The Jio TV section appears only when India is selected.

## Known limitations

- The packages are unsigned. macOS may require opening the extracted app from Finder with **Open**; Linux may require making the AppImage executable.
- App testing so far has been on Apple Silicon macOS. Intel macOS, Windows, and Linux packages are built by CI, but live playback and DRM playback have not been verified on those devices.
- Jio TV requires your own eligible account. Its section appears only when India is selected.
- Free TV streams and programme listings come from third parties. Availability and playback can vary by region, network, source, and time. Programme guide matching is partial, so some channels may have no listings.
- GO TV does not bundle a Widevine CDM. Playback of DRM-protected streams may not work on every device.

## What GO TV includes

- Country-based Free TV playlists and custom M3U links
- Optional Jio TV sign-in in India through the local JioTV Go service
- Search, categories, favourites, and programme guides
- One player with volume, audio, quality, and picture-fit controls when the stream provides those options

Channel streams, playlists, artwork, and programme data come from third parties and remain subject to their providers' rights and terms.

## Credits and license

GO TV's own source code is licensed under [MIT](LICENSE). The MIT license permits use, modification, and redistribution under its notice terms; it does not change the licenses or terms of third-party software and content.

| Project or service | Contribution |
| --- | --- |
| **Pushkar Jadhao (fortyseven)** | Created the [MIT-licensed frontend](licenses/upstream-ui-MIT.txt) from which GO TV's UI began. The original notice is retained. |
| [JioTV Go](https://github.com/JioTV-Go/jiotv_go) | Local Jio TV service. Its upstream source is [CC BY 4.0](licenses/jiotv-go-CC-BY-4.0.txt); packaged builds include the official binary and attribution. |
| [Castlabs Electron ECS](https://github.com/castlabs/electron-releases), [Electron](https://www.electronjs.org/), [hls.js](https://github.com/video-dev/hls.js), [flag-icons](https://github.com/lipis/flag-icons), [saxes](https://github.com/lddubeau/saxes) | Castlabs Electron ECS, a build of Electron, is the desktop runtime; hls.js handles HLS playback, flag-icons the country flags, and saxes XML parsing. |
| [AdeelWajid's validated IPTV list](https://github.com/AdeelWajid/iptv_validated_list), [IPTV-org](https://github.com/iptv-org/iptv) | Free TV playlist sources fetched at runtime. |
| [IPTV-EPG.org](https://iptv-epg.org/), [Open-EPG](https://www.open-epg.com/) | Optional programme guide feeds fetched at runtime. |
| [IPinfo](https://ipinfo.io/) | Optional country suggestion. |
| [esbuild](https://github.com/evanw/esbuild), [TypeScript](https://github.com/microsoft/TypeScript), [electron-builder](https://github.com/electron-userland/electron-builder) | Build and packaging tools. |

See the [full third-party notices](licenses/THIRD_PARTY_NOTICES.md) and [frontend source history](docs/UPSTREAM_SOURCE.md). GO TV's MIT license does not grant rights to third-party channel streams or programme data. More detail: [Free TV sources](docs/FREE_TV_SOURCE_STRATEGY.md), [programme guides](docs/FREE_TV_GUIDE.md), and [desktop architecture](docs/GO_TV_DESKTOP_ARCHITECTURE.md).

## Build from source

Install Node.js 22 and pnpm 12.25.1, then run:

```sh
pnpm install --frozen-lockfile
pnpm start
```

`pnpm start` downloads the pinned JioTV Go 3.22.0 executable and verifies its SHA-256 before launch. To make a package for your platform, run `pnpm package:release`. The app source is in `src/renderer` and `src/renderer-assets`; `renderer/` and `dist/` are generated.

<details>
<summary>Maintainer notes: release builds and country lookup</summary>

The [GitHub Actions workflow](.github/workflows/release.yml) builds macOS, Windows, and Linux packages and publishes a release for a `v*` tag. Country lookup is optional. Local builds can use `GO_TV_IPINFO_TOKEN` or an Electron user-data token file; release builds read the `IPINFO_TOKEN` repository secret at build time. Without a working token, the country picker remains usable with India preselected.

**Release builds embed the token in the public app, where it can be extracted.** Use a token appropriate for distribution and rotate it if necessary.

</details>
