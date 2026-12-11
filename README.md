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
> **Independent project.** GO TV is not affiliated with, endorsed by, or sponsored by Jio TV, Jio, or their parent or affiliated companies. Their names and trademarks belong to their respective owners. Jio TV access requires your own account with access to the channels you want to watch.

GO TV 1.0 is an open-source desktop player for macOS, Windows, and Linux. It plays channels listed in publicly available IPTV playlists (called **Free TV** in the app). If you select India, you can also connect your own Jio TV account. Search channels, save favourites, read programme listings, and control playback in one interface.

## Screenshots

These screenshots were captured from GO TV 1.0 on Apple Silicon macOS using a fresh app profile. Channel artwork and programme data can change with the playlist and guide feeds.

<p align="center"><img src="docs/screenshots/home.png" width="900" alt="GO TV Home with featured Free TV channel and category rows"></p>

### Set up your channels

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/country.png" width="100%" alt="Country picker with India selected and a searchable country list"><br>Choose a country for Free TV. Jio TV appears in India.</td>
    <td width="50%" valign="top"><img src="docs/screenshots/languages.png" width="100%" alt="Language choices including Hindi, Marathi, English, and All languages"><br>Choose the languages you want listed.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/categories.png" width="100%" alt="Category choices including Entertainment, Movies, News, and Music"><br>Put your favourite categories first on Home.</td>
    <td width="50%" valign="top"><img src="docs/screenshots/playlist-source.png" width="100%" alt="Playlist source picker with Validated list, IPTV-org, custom M3U URL, and countries"><br>Open Settings → Free TV → Playlist source to choose a source and country.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/settings.png" width="100%" alt="Settings screen listing country, channel languages, Home categories, and startup page preferences"><br>Change these choices later in Settings → Preferences.</td>
    <td width="50%" valign="top"><img src="docs/screenshots/account.png" width="100%" alt="Optional Jio TV account sign-in form"><br>In India, connect your own Jio TV account through the community <a href="https://github.com/JioTV-Go/jiotv_go">JioTV Go</a> service. The screenshot contains no account details.</td>
  </tr>
</table>

### Find and watch

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/browse.png" width="100%" alt="Free TV browser with category filters, channel list, and selected channel details"><br>Search or filter channels by category, then inspect one before watching.</td>
    <td width="50%" valign="top"><img src="docs/screenshots/guide.png" width="100%" alt="Programme guide with channel rows, a time ruler, and scheduled shows"><br>Browse available programme listings on a timeline.</td>
  </tr>
</table>

<p align="center"><img src="docs/screenshots/player.png" width="900" alt="A live WOW Kidz Free TV stream playing in GO TV"></p>
<p align="center">Watch live Free TV. The player offers volume, audio, quality, fit, and Picture in Picture controls when available.</p>

## Download

Choose the package for your computer on the [latest release page](https://github.com/ZUBERKHAN034/gotv_app/releases/latest).

| Platform | Package | Tested for this release |
| --- | --- | --- |
| macOS, Apple Silicon | ZIP containing the app | Build, launch, and Free TV playback |
| macOS, Intel | ZIP containing the app | CI build only |
| Windows x64 | Portable EXE | CI build only |
| Linux x64 | AppImage | CI build only |

**These packages are unsigned.** On macOS, after trying to open the app, you may need **System Settings → Privacy & Security → Open Anyway**; see [Apple's instructions](https://support.apple.com/en-us/102445). Windows may show an unrecognized-app warning. On Linux, make the AppImage executable with `chmod +x GO-TV-*.AppImage`. Download only from this repository's release page. See [Known limitations](#known-limitations).

## Getting started

1. Open GO TV and choose a country. The app suggests one through IPinfo when configured; that lookup sends your public IP address to IPinfo. India is the fallback when lookup is unavailable.
2. Browse **Free TV**. GO TV first loads [its validated list](https://github.com/ZUBERKHAN034/iptv_validated_list), a fork of [AdeelWajid's project](https://github.com/AdeelWajid/iptv_validated_list). Its [daily workflow](https://github.com/ZUBERKHAN034/iptv_validated_list/actions/workflows/main.yml) checks stream HTTP responses and HLS playlists, including the first variant. This check does not guarantee decoding, regional access, or DRM playback. If the country's validated playlist cannot be fetched or has no usable entries, GO TV loads the matching [IPTV-org](https://github.com/iptv-org/iptv) playlist. You can choose either source or a custom M3U URL in **Settings → Free TV → Playlist source**.
3. In India, open **Settings → Jio TV** to connect your own Jio TV account through the local community JioTV Go service.

## Known limitations

- The packages are unsigned and may trigger platform security prompts. See [Download](#download) for installation notes.
- App testing so far has been on Apple Silicon macOS. Intel macOS, Windows, and Linux packages are built by CI, but live playback and DRM playback have not been verified on those devices.
- Jio TV requires your own account and channel access. Jio TV playback was exercised during development on Apple Silicon macOS, but was not retested in the 1.0 package.
- Free TV streams and programme listings come from third parties. Availability and playback can vary by region, network, source, and time. Programme guide matching is partial, so some channels may have no listings.
- GO TV does not bundle Widevine. It downloads the component at runtime; DRM streams may fail if the download fails or the device does not support playback.
- Updates are manual: download a newer package from the [release page](https://github.com/ZUBERKHAN034/gotv_app/releases/latest).

## What GO TV includes

- Country-based Free TV playlists and custom M3U links
- Optional Jio TV sign-in in India through the local JioTV Go service
- Search, language filters, categories, favourites, recently watched channels, and programme guides
- Home category ordering, a featured channel, and a configurable startup page
- One player with volume, audio, quality, and picture-fit controls when the stream provides those options
- Picture in Picture for Free TV and Jio TV, plus system Now Playing metadata and play/pause controls

Channel streams, playlists, artwork, and programme data come from third parties and remain subject to their providers' rights and terms.

## Credits and license

GO TV's own source code is licensed under [MIT](LICENSE). The MIT license permits use, modification, and redistribution under its notice terms; it does not change the licenses or terms of third-party software and content.

| Project or service | Contribution |
| --- | --- |
| **Pushkar Jadhao (fortyseven)** | Created the [MIT-licensed frontend](licenses/upstream-ui-MIT.txt) from which GO TV's UI began. The original notice is retained. |
| [JioTV Go](https://github.com/JioTV-Go/jiotv_go) | Local Jio TV service. Its upstream source is [CC BY 4.0](licenses/jiotv-go-CC-BY-4.0.txt); packaged builds include the official binary and attribution. |
| [Castlabs Electron ECS](https://github.com/castlabs/electron-releases), [Electron](https://www.electronjs.org/), [hls.js](https://github.com/video-dev/hls.js), [flag-icons](https://github.com/lipis/flag-icons), [saxes](https://github.com/lddubeau/saxes) | Castlabs Electron ECS, a build of Electron, is the desktop runtime; hls.js handles HLS playback, flag-icons the country flags, and saxes XML parsing. |
| [Our validated IPTV list fork](https://github.com/ZUBERKHAN034/iptv_validated_list) (forked from [AdeelWajid's project](https://github.com/AdeelWajid/iptv_validated_list)), [IPTV-org](https://github.com/iptv-org/iptv) | Free TV playlist sources fetched at runtime. |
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
