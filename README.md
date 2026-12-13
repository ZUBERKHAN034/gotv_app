<p align="center">
  <img src="build/go-tv-icon.png" width="88" alt="GO TV app icon">
</p>
<h1 align="center">GO TV</h1>
<p align="center">Live TV from around the world, all in one place.</p>
<p align="center">
  <a href="https://github.com/ZUBERKHAN034/gotv_app/releases/latest"><strong>Download the latest release</strong></a>
  · <a href="#getting-started">Getting started</a>
  · <a href="#screenshots">Screenshots</a>
  · <a href="#build-from-source">Build from source</a>
</p>

> [!IMPORTANT]
> **Independent project.** GO TV is not affiliated with, endorsed by, or sponsored by Jio TV, Jio, or their parent or affiliated companies. Their names and trademarks belong to their respective owners. Jio TV access requires your own account with access to the channels you want to watch.

An open-source live TV player for macOS, Windows, and Linux.

- **Go TV:** Public live channels from around the world, all in one place.
- **Jio TV — India exclusive:** Sign in with your own Jio account to watch channels included in your plan.

## Screenshots

<p align="center"><img src="docs/screenshots/v2/home.png" width="900" alt="GO TV Home with featured programmes and recently watched channels"></p>

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/browse.png" width="100%" alt="Channel browser with category filters"><br>Browse channels</td>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/guide.png" width="100%" alt="Programme guide with current and upcoming listings"><br>Programme guide</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/favourites.png" width="100%" alt="Favourites collection with saved channels"><br>Favourites</td>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/player.png" width="100%" alt="Live Go TV stream with liquid glass playback controls"><br>Live player</td>
  </tr>
  <tr>
    <td colspan="2" align="center"><img src="docs/screenshots/v2/picture-in-picture.png" width="480" alt="Picture-in-picture player with close, pause, and return-to-channel controls"><br>Picture in Picture</td>
  </tr>
</table>

## Download

Get the current **2.1.1** release from the [download page](https://github.com/ZUBERKHAN034/gotv_app/releases/tag/v2.1.1).

| Platform | Package | Installation |
| --- | --- | --- |
| macOS, Apple Silicon | ZIP (arm64) | Extract and move GO TV to Applications. |
| macOS, Intel | ZIP (x64) | Extract and move GO TV to Applications. |
| Windows x64 | Setup EXE | Install once, then open GO TV from the Start menu. |
| Linux x64 | AppImage | Make executable, then open. |

**Installation notes** — packages are unsigned.

- **macOS:** If blocked, use **System Settings → Privacy & Security → Open Anyway**.
- **Windows:** An unrecognized-app warning may appear.
- **Linux:** Run `chmod +x GO-TV-*.AppImage` before opening.

## Getting started

1. Open GO TV and complete the on-screen setup. Your country is detected using IPinfo and your public IP address, and you can change it during setup. If detection fails, India is preselected.
2. Choose a channel in **Go TV** and start watching.
3. **Jio TV (India only):** Sign in from the sidebar account menu.

## What GO TV includes

- Liquid glass controls, channel artwork, and a personalized welcome
- Search, language and category filters, favourites, recently watched channels, and programme guides
- Channel cards with logos, live indicators, programme details, and hover previews when available
- Search query, category, and scroll position restored when returning from a channel
- A collapsible sidebar: when hidden, hover at the left edge to reveal it over the page
- Volume, audio, quality, picture fit, and Picture in Picture when supported, plus system Now Playing controls where available

**Windows:** The app opens fullscreen. Hover at the top edge for window controls; **F11** toggles fullscreen and **F10** shows them.

For playback details, open **Settings → About → Playback diagnostics**.

## Known limitations

- Channel availability varies by region and source. Some channels have no guide listings.
- Some premium Jio TV channels have a public Go TV alternative. Availability is not guaranteed; your Jio subscription is unchanged.
- Widevine downloads at runtime. Protected streams require a successful download and a supported device.
- Updates are manual: download a newer package from the [release page](https://github.com/ZUBERKHAN034/gotv_app/releases/latest).

## Credits

| Project or service | Contribution |
| --- | --- |
| [Pushkar Jadhao (fortyseven)](https://github.com/fortysev-en/vistaar) | Initial inspiration for GO TV. |
| [JioTV Go](https://github.com/JioTV-Go/jiotv_go) | Local Jio TV service. |
| [Castlabs Electron ECS](https://github.com/castlabs/electron-releases), [Electron](https://www.electronjs.org/), [hls.js](https://github.com/video-dev/hls.js), [flag-icons](https://github.com/lipis/flag-icons), [saxes](https://github.com/lddubeau/saxes) | Desktop runtime, HLS playback, country flags, and XML parsing. |
| [Our validated IPTV list fork](https://github.com/ZUBERKHAN034/iptv_validated_list) (forked from [AdeelWajid's project](https://github.com/AdeelWajid/iptv_validated_list)), [IPTV-org](https://github.com/iptv-org/iptv) | Go TV playlist sources fetched at runtime. |
| [IPTV-EPG.org](https://iptv-epg.org/), [Open-EPG](https://www.open-epg.com/) | Optional programme guide feeds fetched at runtime. |
| [IPinfo](https://ipinfo.io/) | Country detection. |
| [esbuild](https://github.com/evanw/esbuild), [TypeScript](https://github.com/microsoft/TypeScript), [electron-builder](https://github.com/electron-userland/electron-builder) | Build and packaging tools. |

Streams, artwork, and programme data belong to their respective owners.

[Third-party notices](licenses/THIRD_PARTY_NOTICES.md) · [Source history](docs/UPSTREAM_SOURCE.md) · [Playlists](docs/FREE_TV_SOURCE_STRATEGY.md) · [Programme guides](docs/FREE_TV_GUIDE.md) · [Architecture](docs/GO_TV_DESKTOP_ARCHITECTURE.md)

## Build from source

Install Node.js 22 and pnpm 12.25.1, then run:

```sh
pnpm install --frozen-lockfile
pnpm start
```

`pnpm start` downloads the pinned JioTV Go 3.22.0 executable and verifies its SHA-256 before launch. To make a package for your platform, run `pnpm package:release`. The app source is in `src/renderer` and `src/renderer-assets`; `renderer/` and `dist/` are generated.

<details>
<summary>Maintainer notes: release builds and country lookup</summary>

The [GitHub Actions workflow](.github/workflows/release.yml) builds macOS, Windows, and Linux packages and publishes a release for a `v*` tag. Country detection uses IPinfo. Local builds can use `GO_TV_IPINFO_TOKEN` or an Electron user-data token file; release builds read the `IPINFO_TOKEN` repository secret at build time. Without a working token, the country picker remains usable with India preselected.

**Release builds embed the token in the public app, where it can be extracted.** Use a token appropriate for distribution and rotate it if necessary.

</details>
