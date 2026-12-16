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

- **Go TV:** Public live channels from around the world.
- **Jio TV — India only:** Watch channels included in your own Jio account.

## Features

- Liquid Glass UI, featured programme slideshow, and live previews
- Search, country, language, and genre filters, plus a Jio TV premium filter
- Programme guide, favourites, and recently watched channels
- Picture in Picture, fullscreen, audio, and quality controls
- Sidebar that appears on edge hover, and customizable Home genre order

## Screenshots

<p align="center"><img src="docs/screenshots/v2/home.webp" width="900" alt="GO TV Home with featured programmes and recently watched channels"></p>

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/browse.webp" width="100%" alt="Jio TV channels with genre, language, and premium filters"><br>Jio TV · India only</td>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/go-tv.webp" width="100%" alt="Go TV public channel browser with genre and language filters"><br>Go TV · Public live channels</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/guide.webp" width="100%" alt="Programme guide with current and upcoming listings"><br>Programme guide</td>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/player.webp" width="100%" alt="Live Go TV stream with liquid glass playback controls"><br>Live player</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/search.webp" width="100%" alt="Search with recent searches and genre artwork"><br>Search</td>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/favourites.webp" width="100%" alt="Saved channels in Favourites"><br>Favourites</td>
  </tr>
  <tr>
    <td colspan="2" align="center"><img src="docs/screenshots/v2/picture-in-picture.webp" width="480" alt="Picture-in-picture player with close, pause, and return-to-channel controls"><br>Picture in Picture</td>
  </tr>
</table>

## Download

Get GO TV from the [latest release](https://github.com/ZUBERKHAN034/gotv_app/releases/latest).

| Platform | Download |
| --- | --- |
| macOS | ZIP · Apple Silicon or Intel |
| Windows | Setup EXE · x64 |
| Linux | AppImage · x64 |

<details>
<summary>Installation help</summary>

Packages are unsigned.

- **macOS:** Extract the ZIP and move GO TV to Applications. If blocked, use **System Settings → Privacy & Security → Open Anyway**.
- **Windows:** Run Setup, then open GO TV from the Start menu. Windows may show an unrecognized-app warning.
- **Linux:** Run `chmod +x GO-TV-*.AppImage`, then open the AppImage.

On Windows, hover at the top edge for window controls. **F11** toggles fullscreen; **F10** shows the controls.

</details>

## Getting started

1. Complete setup with your name, country, languages, and genres.
2. Open **Go TV**, choose a channel, and watch.
3. In India, sign in to **Jio TV** from the sidebar account menu.

<details>
<summary>Playback, privacy, and updates</summary>

- Channels, guide listings, and playback options vary by source and region.
- Some premium Jio TV channels have public Go TV alternatives; availability is not guaranteed.
- Protected streams need Widevine, downloaded at runtime, and a supported device.
- IPinfo uses your public IP address to suggest a country. You can choose manually; India is preselected if detection fails.
- Updates are manual: install a newer package from the release page.

Playback details are available in **Settings → About → Playback diagnostics**.

</details>

## Credits

Initial inspiration: [Pushkar Jadhao (fortyseven) · Vistaar](https://github.com/fortysev-en/vistaar). Jio TV integration uses [JioTV Go](https://github.com/JioTV-Go/jiotv_go).

<details>
<summary>Projects and services</summary>

| Project or service | Contribution |
| --- | --- |
| [Castlabs Electron ECS](https://github.com/castlabs/electron-releases), [Electron](https://www.electronjs.org/), [hls.js](https://github.com/video-dev/hls.js), [Shaka Player](https://github.com/shaka-project/shaka-player), [flag-icons](https://github.com/lipis/flag-icons), [saxes](https://github.com/lddubeau/saxes) | Desktop runtime, HLS and DASH playback, country flags, and XML parsing. |
| [Our validated IPTV list fork](https://github.com/ZUBERKHAN034/iptv_validated_list) (forked from [AdeelWajid's project](https://github.com/AdeelWajid/iptv_validated_list)), [IPTV-org](https://github.com/iptv-org/iptv) | Go TV playlist sources fetched at runtime. |
| [IPTV-EPG.org](https://iptv-epg.org/), [Open-EPG](https://www.open-epg.com/) | Optional programme guide feeds fetched at runtime. |
| [IPinfo](https://ipinfo.io/) | Country detection. |
| [esbuild](https://github.com/evanw/esbuild), [TypeScript](https://github.com/microsoft/TypeScript), [electron-builder](https://github.com/electron-userland/electron-builder) | Build and packaging tools. |

</details>

Streams, artwork, and programme data belong to their respective owners.

[Third-party notices](licenses/THIRD_PARTY_NOTICES.md) · [Source history](docs/UPSTREAM_SOURCE.md) · [Playlists](docs/FREE_TV_SOURCE_STRATEGY.md) · [Programme guides](docs/FREE_TV_GUIDE.md) · [Architecture](docs/GO_TV_DESKTOP_ARCHITECTURE.md)

## Build from source

Install Node.js 22 and pnpm 12.25.1, then run:

```sh
pnpm install --frozen-lockfile
pnpm start
```

To create an installer for your platform, run `pnpm package:release`.

<details>
<summary>Maintainer notes: release builds and country lookup</summary>

`pnpm start` downloads the pinned JioTV Go 3.22.0 executable and verifies its SHA-256 before launch. Source files are in `src/renderer` and `src/renderer-assets`; `renderer/` and `dist/` are generated.

The [GitHub Actions workflow](.github/workflows/release.yml) builds macOS, Windows, and Linux packages and publishes a release for a `v*` tag. Country detection uses IPinfo. Local builds can use `GO_TV_IPINFO_TOKEN` or an Electron user-data token file; release builds read the `IPINFO_TOKEN` repository secret at build time. Without a working token, the country picker remains usable with India preselected.

**Release builds embed the token in the public app, where it can be extracted.** Use a token appropriate for distribution and rotate it if necessary.

</details>
