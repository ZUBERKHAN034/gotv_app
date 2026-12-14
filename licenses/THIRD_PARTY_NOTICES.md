# Third-party notices

GO TV source code is licensed under the root [MIT license](../LICENSE). That license does not replace the licenses of the projects and services below.

| Component | Purpose | License / terms |
| --- | --- | --- |
| Original web UI by Pushkar Jadhao (fortyseven) | Initial frontend foundation | [MIT](upstream-ui-MIT.txt) |
| [JioTV Go](https://github.com/JioTV-Go/jiotv_go) | Local Jio TV service, version 3.22.0 | [CC BY 4.0](jiotv-go-CC-BY-4.0.txt); unmodified official binary downloaded and SHA-256 verified during packaging |
| [Castlabs Electron ECS](https://github.com/castlabs/electron-releases) and [Electron](https://www.electronjs.org/) | Desktop runtime and protected playback support | MIT and bundled runtime notices |
| [hls.js](https://github.com/video-dev/hls.js) | Free TV HLS playback | [Apache 2.0](https://github.com/video-dev/hls.js/blob/master/LICENSE); license copied into app as `HLSJS-LICENSE.txt` |
| [Shaka Player](https://github.com/shaka-project/shaka-player) | Go TV DASH playback, loaded on demand | [Apache 2.0](https://github.com/shaka-project/shaka-player/blob/main/LICENSE); license copied into app as `SHAKA-LICENSE.txt` |
| [flag-icons](https://github.com/lipis/flag-icons) | Country flags | [MIT](https://github.com/lipis/flag-icons/blob/main/LICENSE); license copied into app as `FLAG-ICONS-LICENSE.txt` |
| [saxes](https://github.com/lddubeau/saxes) | XMLTV parsing | ISC |
| [esbuild](https://github.com/evanw/esbuild), [TypeScript](https://github.com/microsoft/TypeScript), [electron-builder](https://github.com/electron-userland/electron-builder) | Build tools | MIT, Apache 2.0, MIT respectively |

The app fetches channel lists from [AdeelWajid's validated IPTV list](https://github.com/AdeelWajid/iptv_validated_list) and [IPTV-org](https://github.com/iptv-org/iptv) at runtime. IPTV-org's repository is dedicated to the public domain; channel streams can have separate rights and geographic restrictions. The app does not bundle these playlists or streams.

The optional guide fetches data from [IPTV-EPG.org](https://iptv-epg.org/) and [Open-EPG](https://www.open-epg.com/) at runtime. These feeds are not represented here as open-source or licensed for redistribution. [IPinfo](https://ipinfo.io/) provides an optional country lookup service; it is a service credit, not an open-source license claim. GO TV does not bundle a Widevine CDM.

## Search category photography

Bundled category photographs are from Unsplash and are used under the Unsplash
License: https://unsplash.com/license . Source image URLs are recorded in
`src/renderer-assets/category-posters/sources.json` (also bundled with the app).
The photographic category designs and CSS colour treatments are GO TV assets;
they do not include Apple TV promotional posters or imply Apple affiliation.

## Onboarding channel logos

Channel names and logos identify their respective broadcasters and remain the property of their owners. Bundled logo source URLs are recorded in `renderer/onboarding-channels/sources.json`. Their decorative appearance does not indicate channel availability or subscription entitlement.

## Jio TV service icon

The Jio TV sidebar icon uses the television/play glyph from the service logo linked from [Jio's official JioTV page](https://www.jio.com/apps/jiotv/), downloaded from [Jio's asset CDN](https://jep-asset.akamaized.net/jio/svg/logo/jiotv-n.svg). The red circular background is omitted, the glyph follows the app's accent colour, and the view box is adjusted for sidebar sizing. It identifies the optional Jio TV service; the logo remains the property of its owner and is not covered by this application's MIT license.
