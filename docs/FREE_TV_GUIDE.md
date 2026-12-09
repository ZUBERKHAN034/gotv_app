# Free TV programme guide

Free TV schedules and current-show artwork now work without a Jio account. The renderer uses GO TV's existing guide, hero, browser and channel card components. Electron main downloads and parses XMLTV; it does not send Free TV guide requests to JioTV Go.

## Sources and matching

- On first use of the default India playlist, the app adds the public [IPTV-EPG.org India XMLTV feed](https://iptv-epg.org/guides), followed by [Open-EPG India](https://www.open-epg.com/app/guides.php). They are free to access, but the services and their underlying listings are not claimed to be open source or licensed for redistribution. The app downloads the feeds to the user's Mac; it does not bundle their data. Production distribution needs a source-rights review. Removing either source in Settings prevents automatic re-addition.
- Users can add multiple HTTPS XMLTV URLs or choose local `.xml`/`.gz` files in **Settings → Library → Free TV guide**. Feeds are checked in the order added. The first source with an ID match and programmes for the selected day supplies its schedule. When a source has no match or no schedule that day, the next source is tried.
- Matching uses the playlist's `tvg-id` and the XMLTV channel ID. Exact IDs win. A base ID without `@HD`/`@SD` is accepted only when that base is unique in the active playlist. The app does not guess by channel name or borrow a same-name Jio channel's schedule.
- The guide shows the number of Free TV channels matched. It shows “No schedule available” where no source matches. An expired feed is flagged in Settings. A source's programme `<icon>` is used for current-show art when it is an HTTPS URL.

## Artwork fallback

Channel cards show a large channel logo until a current programme poster loads. On desktop, hovering over a card for 800 ms starts a muted preview. Only one card preview runs at a time. Moving the pointer away, changing screens, or hiding the app stops it; the poster or large logo returns.

The Home hero for the last watched channel uses a muted live preview if its poster is unavailable. It starts only while the hero is visible, keeps playing while a card is hovered, shows the logo until a video frame is decoded, and stops when the Home screen is left or the hero is scrolled away. A Free TV channel uses its own stream; a Jio channel can use a matching public Free TV stream. If no public stream plays, the hero or card keeps its poster or large logo. Protected Jio playback remains in the full player.

The default India feeds were chosen by testing actual channel IDs. The public `jasonramg/iptv-epg` JioTV, Airtel and DishTV files use other ID schemes for the tested channels and returned no exact matches with this playlist. The India IPTV-EPG.org feed returned 59 programmes today for `AajTak.in`, including 59 HTTPS artwork URLs, and matched both `AajTak.in` and `AndPictures.in` in a two-channel check on 2026-12-08. Against 793 distinct valid IDs in the raw default playlist, IPTV-EPG.org alone matched 175; adding Open-EPG raised the combined count to 346. These counts are live samples, not guarantees for other channels or dates.

## Runtime and limits

- Remote feeds normally refresh after 24 hours. Failed automatic refreshes back off for one hour and leave a previously cached guide available. The manual **Refresh guides** action fetches again immediately. Local files are re-read when their modification time changes. Guide files, source settings and cache live under Electron user data and are removed by the app's uninstall action.
- The main process caps downloads at 80 MiB, parsing at 300 MiB decompressed, 150,000 matching programmes and 60 seconds. Parsing runs in a worker thread. XML DTDs are rejected. Renderer IPC exposes only source management, status and programmes for IDs in the current Free TV catalogue; it does not expose source URLs or file paths.
- The default source is India only. Other countries can use the same adapter by adding a country XMLTV URL or local guide file. Coverage depends on feed rights, availability and matching `tvg-id`s; no global complete guide is claimed.

## Verification

`pnpm build:app` and `pnpm test:free-guide` passed on macOS arm64. The tests cover gzip XMLTV parsing, timezone conversion, DTD rejection, art extraction, exact ID and unique-base matching, source precedence, local file refresh and removal. `pnpm package:dir` produced an unsigned arm64 `.app` containing the parser and its `saxes` dependency. Running the parser from inside the packaged app resources returned 59 Aaj Tak programmes and 59 artwork URLs from the sample file. The live source check also confirmed programme and artwork data through the service. The packaged UI was not manually opened for this change, and playback/DRM was not retested.

For a visual check in the packaged app, continue as a Free TV user without signing into Jio, open **Guide**, and inspect a matched India channel such as Aaj Tak. Open **Settings → Library → Free TV guide** to see source status and match count. Remove one source, reload the guide to verify the other source can fill a gap, then restart the app and verify the removed source stays removed. Test the same flow with a custom country playlist and its own XMLTV feed before claiming coverage for that country.
