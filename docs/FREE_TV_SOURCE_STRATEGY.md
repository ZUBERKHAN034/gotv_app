# Free TV playlist and playback fallback

## Source order

- **Default catalogue:** [AdeelWajid/iptv_validated_list India M3U](https://raw.githubusercontent.com/AdeelWajid/iptv_validated_list/main/playlists/countries/in.m3u). The repository describes its list as derived from iptv-org and checked by automated probes. Those checks do not guarantee that a stream works from the viewer's location.
- **Catalogue-fetch backup:** [iptv-org India M3U](https://iptv-org.github.io/iptv/countries/in.m3u). It is used if the validated list cannot be fetched and there is no cached validated copy. This is separate from switching a channel's playback URL.
- **Per-channel playback backup:** iptv-org India is loaded in the background and cached for 24 hours. It is considered only for a validated-list channel with a nonempty `tvg-id`, an exact ID match after trim and case-insensitive comparison, and a different URL. Punctuation in IDs is preserved. No other playlist is merged. Free TV playback never switches to Jio, regardless of sign-in state.
- **Geo-blocked entries:** the upstream India list includes entries explicitly marked `[Geo-blocked]` (including History TV18 HD). The earlier parser stripped bracketed annotations before building the catalogue, so it discarded that warning and showed a stream that could not play from the user's region. The desktop parser now omits entries carrying that marker.

## Playlist source selection

**Settings → Free TV → Playlist source** offers **Validated list** and **IPTV-org** for each country. It also offers **All countries** and a custom M3U URL. Choosing any country tries its validated list first, then its IPTV-org list if the validated list cannot be loaded or has no playable channels. Choosing IPTV-org explicitly uses it directly. The country list comes from IPTV-org's public country index, with built-in choices if that index is unavailable. If both lists fail, the previously working playlist stays in use. A country selection saves the exact list it loaded; a later refresh can temporarily use the matching IPTV-org fallback without overwriting a saved validated preference. Previously selected Free-TV India links remain usable as custom playlists.

On later refreshes, a selected validated country list can fall back to the matching IPTV-org country list. Per-channel playback backup also uses the matching country list for validated country playlists. The global list has no per-channel playback backup. The parser skips YouTube page links because they are not direct media streams. A failed country playlist never changes the app to India. Availability and coverage depend on the selected provider; choosing a list does not guarantee its streams play in Chromium.

## Playback behavior

- A failed or stalled Free TV stream gets a fallback attempt before the final error, including startup errors, fatal media errors and a 25-second start timeout. A validated-list channel gets at most one distinct iptv-org alternate attempt during the current player session. If it has no usable Free TV alternate, the player shows an error. The existing Jio-to-Free fallback is a separate path for channels that were started from Jio.
- Changing channels invalidates the pending attempt. The UI announces the switch only after playback is reported, and reports a second failure if the backup does not start or fails. Manual **Try again** resets the fallback attempts for the current player session.
- Existing Free TV channel IDs remain based on the upstream `tvg-id|name` hash so favorites and recent-channel references remain stable when only a URL changes.
- The parser retains each playlist entry's user-agent and referrer. Electron's current media path cannot apply M3U `#EXTVLCOPT` request headers, so entries that require those headers are excluded from automatic playback fallback rather than requested incorrectly.
- User-selected playlist URLs remain in use. With no saved choice, the app defaults to validated India; an explicitly saved IPTV-org India URL stays selected.

## Audio language selection and channel availability

- Playback now prefers the user's ordered language choices in Settings, then a language named in the channel title, the Jio channel language, and the system locale. Free HLS tracks match both ISO language codes and common names such as `hi`, `hin`, and `Hindi`.
- Jio channels play in JioTV Go's embedded Shaka player. GO TV passes only validated language codes to its preload bridge, which asks the trusted local player to select a matching audio variant when one is present. This compiled successfully; selection has not yet been verified on an authenticated multi-audio Jio channel.
- A multilingual channel brand does not guarantee that a specific public HLS feed contains selectable audio tracks. The current Travelxp Samsung master response exposed quality variants but no alternate-audio group, so its Hindi audio requires a Hindi-specific feed or a different manifest.
- The current validated India playlist has only an English History TV18 HD entry, marked `[Geo-blocked]`; it is omitted from Free TV. A separate [iptv-org report](https://github.com/iptv-org/iptv/issues/26621) identifies a Samsung India History TV18 feed as Hindi-only, but that URL is not present in the validated playlist and actual audio/video decoding has not been verified. It has not been added as a fallback.

## Source review notes

Claude's review recommended using the validated list as the default, keeping iptv-org as a separate backup, matching only on `tvg-id`, caching both catalogues, avoiding a network probe during a playback failure, and delaying the user-facing notice until playback begins. It also cautioned that playlist availability checks run outside India and that backup entries can require their own headers. This integration follows those constraints where the current player can support them.

The source repositories and stream URLs are community-maintained. Their inclusion in GO TV does not imply broadcaster authorization or guaranteed availability.

## Runtime verification

Verified on macOS Apple Silicon on 2026-12-08 using Electron ECS 45.2.1, Chromium 156.0.8078.75, and `darwin/arm64`:

| Scenario | Result | Evidence |
|---|---|---|
| App startup and JioTV Go readiness | PASS | Native app loaded; service was `running` with ownership `app`, and `127.0.0.1:5001` returned HTTP 200. |
| Validated catalogue and backup preload | PASS | Validated India M3U loaded; iptv-org India backup was cached; Free TV catalogue rendered. |
| Normal non-DRM primary playback | PASS | CNBC Awaaz played from its primary URL at 640×360 without a fallback notice. DD Kisan also played at 896×504. |
| Primary failure and backup playback | PASS | Shemaroo TV (`ShemarooTV.in@SD`) primary requests were deliberately failed. The distinct iptv-org alternate played at 1280×720 and the notice appeared after playback began. Repeated in the packaged app, including after app restart. |
| Codec diagnostics | PASS | Chromium reported H.264 through `VideoToolboxVideoDecoder` and stereo 48 kHz AAC through `FFmpegAudioDecoder`. Playback advanced beyond zero. Speaker output was not independently measured. |
| No distinct backup | PASS | Forced CNBC Awaaz failure produced a playback error; no backup notice appeared because its URLs match. |
| Offline guard in the earlier build | Superseded | The earlier build suppressed the alternate when `navigator.onLine` was false. The current build attempts the available fallback even if that browser flag is false; this revised behavior has not been retested in a disconnected Mac. |
| Custom playlist isolation | PASS | A custom playlist URL was loaded and its primary failure did not trigger fallback. The prior stored playlist setting was restored. |
| Channel switch and player reopen | PASS | Switched from CNBC Awaaz to DD Kisan, then closed and reopened DD Kisan; playback resumed. |
| Fullscreen playback | PASS | Native fullscreen IPC returned `true` entering and `false` exiting while video was playing. |
| Renderer reload and app restart | PASS | Renderer reload kept the service available. Closing the app stopped the managed service; reopening started it again. |
| Packaged arm64 app | PASS for this POC | A temporary unsigned `.app` was built under `/tmp`; it loaded the renderer, started its bundled ARM64 JioTV Go executable, played the fallback, and repeated after relaunch. |
| Unexpected service-process crash recovery | PASS | Sent SIGTERM to the verified app-managed JioTV Go child. The service returned HTTP 200 on a new PID and Electron reported `running`, ownership `app`, with no error; one listener remained on the loopback port. |

The first run exposed that Chromium did not play the M3U8 through a direct `<video src>`. Free TV HLS now uses the existing `hls.js` dependency. The forced-primary-failure scenario passed after that change in both development and packaged builds.

The packaged build was a local unsigned test artifact; signing, notarization, clean installation, and upgrade testing remain unverified. These results do not establish that every channel works or that the deliberately failed Shemaroo primary was playable. Jio DRM playback was not retested in this Free TV fallback suite.

**Audio preference update (2026-12-08):** the renderer and Electron IPC now carry preferred audio language codes to Free HLS and the local JioTV Go Shaka player. `pnpm build:app` passed. No authenticated multi-audio Jio channel or language-specific History TV18 feed was played during this update.

## Anmol Cinema 2 diagnosis (2026-12-08)

The validated India list and iptv-org India both identify `AnmolCinema2.in@SD` but point to the **same** HLS URL. There is no distinct backup in those two catalogues. The running local JioTV Go `/channels` catalogue had no Anmol Cinema 2 channel, so signing into Jio did not supply a matching twin at the time of this check.

The public HLS playlist and a segment returned HTTP 200. `ffprobe` identified HEVC video and AAC audio in MPEG-TS despite the segment's `.m4s` suffix; FFmpeg decoded a short sample. A hidden ECS 45.2.1 / Chromium 156 probe using the app's hls.js 1.5.17 produced a fatal `fragParsingError` with the reason **“Unsupported HEVC in M2TS found”** and no decoded video frame. Direct native HLS produced a `playing` event but no video dimensions or decoded frame after 12 seconds. This explains why an HTTP availability check alone marked the stream usable while video playback failed in the app. It does not establish that every HEVC stream fails.

The player tries a distinct Free TV alternate before showing its final error and never uses Jio as a backup for a Free TV channel. For this specific channel no different Free TV URL was present in the checked catalogues; the current implementation cannot make this source play video. `pnpm build:app` passed after the fallback changes. The updated player behavior has not yet been visually retested in the packaged app.

### Premium Jio channels

Before opening a Jio channel marked `requiresSubscription`, GO TV asks the local JioTV Go v3.22.0 `/live/mpd/:channelID` route to resolve the stream. A redirect means the account could resolve it, so playback stays on Jio. A response containing JioTV Go's specific `No eligible plans found` error means that account lacks the pack; GO TV then tries the matching channel from the selected Free TV playlist before opening the Jio player. If no match exists, it explains that a subscription is required. Timeouts and other service errors are inconclusive, so GO TV still attempts the Jio stream and retains the existing playback-failure fallback. The renderer receives only `entitled`, `not-entitled`, or `unknown`; stream URLs and response bodies remain in the main process. This does not verify a Free TV alternate actually plays.
