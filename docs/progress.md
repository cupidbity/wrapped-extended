# Progress log

Implementation notes, newest at the bottom.

## 2026-12-17: data format, stats, sample data

**Checked the real file format.** Compared the loader against a fully anonymized example download from an open-source Spotify data viewer. (It's used only for local testing and not copied into this repo, because its license differs.) What we learned:

- `StreamingHistory_music_*.json`: `endTime` is `"YYYY-MM-DD HH:MM"` in UTC, with no seconds and no zone marker. Podcasts are in a separate `StreamingHistory_podcast_*.json`, which we skip.
- `SearchQueries.json`: `searchTime` looks like `2025-11-10T15:35:35.129Z[UTC]`. The `[UTC]` suffix has to be stripped before `Date.parse`.
- `Inferences.json` starts with a UTF-8 byte-order mark, which plain `JSON.parse` rejects. The loader strips a BOM from every file.
- Inference labels look like `3P_Neustar_Eggo Buyers_30Jan2023_US`. Some are bare UUIDs or end in `_DEPRECATED`. `cleanLabels()` turns them into readable text, e.g. "Eggo Buyers".
- `YourLibrary.json` also has `bannedTracks` and `bannedArtists`, which became a new stat: songs you hid.
- `Marquee.json` tags artists with a listener segment (e.g. "Previously Active Listeners"). It's used for the top artist.
- Downloads can also include `Wrapped20XX.json` and `YourSoundCapsule.json`. We don't use these yet. Wrapped's file could power a "what Wrapped said vs. reality" line.
- Extended history records include `ip_addr`, `conn_country`, `username` and `user_agent`. The reader copies out only track, artist, album, time, ms and `skipped`, and a test checks that.

**Built:**

- `src/load.js`: allowlist of file names. Each file gets a reader that copies only the fields it needs. It reads a `.zip` (JSZip, loaded only when needed) or loose `.json` files. If both the basic and extended histories are present, it keeps the extended one so plays aren't counted twice.
- `src/stats.js`: totals, top artists and tracks, listening clock, obsession day, most-skipped, longest session plus the song that ended it, comfort song, ghosted song, after-Wrapped (Nov 16 on), cost per hour, searched-but-never-played, saved-but-never-played, abandoned playlist, ad labels, banned songs, and listener segment.
- `src/sample.js`: a made-up year with invented artists, written in the exact file format so it goes through the real loader. It has planted stories so the tests can check each stat.
- `tests/stats.test.mjs`: 6 tests. Run `node --test`. Set `DEMO_DIR=/path/to/unzipped/download` to smoke-test a real-shaped download.

**Decisions:**

- Play = 30 s or more. Skip = under 30 s, or `skipped: true` in extended history.
- Session gap = 10 min.
- Comfort song excludes your top 3 songs by time. Otherwise it's always just your #1.
- Ghosted = 10+ plays and none in the last 60 days of the data.
- Abandoned playlist = 5+ tracks, with the highest share of tracks never played in the history window. The basic history only covers about a year, so big old playlists score high. That's fine for the joke, but worth knowing.

## 2026-12-17: receipt page

**Built:**

- `index.html`: the page. Drop the zip (or the json files), or click to pick it. Then it prints. Options are time zone (defaults to your device's), what you pay a month (for cost per hour), and print speed (with a slow mode for filming). Buttons: Print again, Copy as text, Back to sample.
- `src/receipt.js`: stats become receipt lines, then HTML (thermal paper look, dashed rules, hour-by-hour bars, barcode, torn edge) or 40-column plain text. All data values are escaped.
- `src/main.js`: wires up the drop zone, the options, and the printer animation. The paper is revealed one line-height at a time, the light blinks, and the page scrolls to follow the paper. Reduced-motion users get the whole receipt at once.

**Fixed along the way:**

- Obsession day showed the song's yearly plays instead of that day's (an object spread overwrote `plays`). A test now checks it.
- Top songs are now ranked by plays, matching the number shown.
- Long values (song names, dates) go on their own line instead of squashing the right column.

**Checked:** screenshots at 1280 px (light) and 390 px (dark) showed no script errors.

**Next:**

- Real data when the download arrives: check which stats are boring for a real year and tune the thresholds.
- Maybe use `Wrapped20XX.json` for a "Wrapped said / actually" line.
- A soundtrack for each build, matching plays to project dates.
- Add a "make yours" link on the receipt once the page is shareable.

## 2026-12-17: redesign, tear-off sections, sound, mobile

**Redesign.** The neon pink look was replaced with one worked out using the taste and impeccable design skills. Direction: "the page is the object": the page itself is the receipt. Type is Literata only. Colors are cobalt ink on paper over a muted blush ground; the skill dealt sand for the ground, and it was swapped for a desaturated version of the brand pink. The hero is the receipt as a tall card, cropped by the bottom of the screen so it reads as continuing. Below it:

- How it works: a sideways row of six steps, each with a drawing.
- What it reads: a tilted printed card listing the files and what is never opened.
- Questions: an accordion beside a tall drawing.
- Footer: the back of the receipt, with a scalloped edge.

Pictures are drawn in SVG in the two inks. The open image archives couldn't be reached from the build machine, and published pages can't load outside images.

**Tear-off sections.** The receipt is now a stack of paper segments: a header, one per section, and a footer. Tapping a section tugs it, plays a rip, tears it free with jagged edges (and jagged edges on its neighbours), then flies it into a full slip with more detail. On a phone the slip fills the screen and has a Back bar at the bottom, in thumb reach. Back flies the slip home, and the piece stays torn off, set apart and slightly rotated. Escape and tapping outside the slip also close it.

Each section's detail is computed in `stats.js`, for example:

- Top 10 artists with their share of your time.
- Weekday bars and your five biggest hours.
- The songs that opened and closed your longest session.
- Monthly plays for your comfort and ghosted songs.
- Runner-up obsession days.
- Every search you never played.
- The unplayed songs in an abandoned playlist.
- Cost per play.

**Hide empty things.** Rows whose value means "nothing" (0, 0x, 0%, $0.00, "0 of N") are dropped. A section with no summary lines doesn't print. A test covers both.

**Sound** (`src/sound.js`), all synthesized:

- Printing: a 165 Hz square wave chopped at 38 Hz for the stepper motor, band-passed paper hiss, and a click per segment.
- Tearing: a band-passed noise sweep from 900 Hz to 3.8 kHz, chopped into crackles.
- Closing: a soft swish.

There's a sound on/off switch. Slow print stretches the timing for filming.

**Mobile.** Built phone-first:

- 16 px margins on a phone.
- All tap targets at least 44 px.
- `viewport-fit=cover` with safe-area padding for the Back bar.
- The facts line stacks on narrow screens.
- No sideways overflow at 390 px; checked in a phone-sized browser with touch.

**Checks:** the taste skill's lint reports 0 FAIL. The torn-edge masks are marked as intentional, since they're shapes, not visible gradients. Its inspector still flags:

- No photographs or video: the archives were unreachable, as above.
- The how-it-works row runs off the screen edge: intentional, so it reads as swipeable.
- The receipt hero leaves blush on both sides on a wide screen: intentional; it's the object on its ground.
- The paper reads as cream to the meter: it's receipt paper, already pulled toward neutral.

**Next:**

- Apple Music support. Apple's privacy export includes a Play Activity CSV with song, artist, timestamps and end reason (skips). It also has IP and device columns that must never be read.
- Real data when the Spotify download arrives.

## 2026-12-17: onboarding steps, Apple Music, dark music-app look

- **Opening steps:** drop the zip, then say what you pay (or skip), then it prints. The time zone comes from the device (`Intl`), so there's nothing to pick. "See a sample receipt first" is there for people without data yet.
- **The printer is back.** The receipt feeds out of the slot one line-height at a time, the light blinks, and the page follows the paper down.
- **Apple Music support.** It reads `Apple Music Play Activity.csv` (the zip can sit inside Apple's zip). Columns read:
  - Event Type: `PLAY_END` rows only.
  - Song Name or Content Name.
  - Artist Name, falling back to Container Artist Name.
  - Play Duration Milliseconds.
  - Event Start and End Timestamp.
  - End Reason Type: `TRACK_SKIPPED_*` counts as a skip.
  - Media Type: video rows are dropped.

  Pause and seek events for the same song less than 30 s apart are joined. IP, device and account columns are never copied. A test covers this.
- **Privacy wording:** nothing is uploaded *or saved*. The page uses no storage, cookies or analytics; the reload-restore script was removed so that statement stays true.
- **Look, built in steps:**
  - A dark base with a colour wash at the top.
  - Figtree for the interface; the receipt stays in Courier Prime.
  - Pill buttons with a soft pink accent. It's deliberately not Spotify's green, and there's no Spotify logo.
  - A sticky header with chip links.
  - A huge, tight hero headline.
  - How it works as a shelf of cards with colourful covers.
  - What it reads on a pink band.
  - Questions as rounded dark rows, and a plain dark footer.
- **Apple link:** it points to Apple's help article. privacy.apple.com is blank until you sign in.

## 2026-12-17: analytics

Added Vercel Web Analytics using the plain-HTML script tag (`/_vercel/insights/script.js`), since the page has no bundler. It loads only on the deployed site, not on localhost or the claude.ai preview. It counts anonymous page views with no cookies, and the data files never touch it. The FAQ's privacy answer now says this, instead of "no analytics". Once the Vercel project exists, turn on Web Analytics in its Analytics tab.

## 2026-12-17: ready for high traffic

The site has no server: each visitor's browser does all the work, and Vercel's CDN serves the same few static files. On the free plan the limits that bind first are 1M CDN requests and 100 GB of transfer a month, plus 50k Web Analytics events (once those run out, counting pauses but the site keeps working).

- `scripts/build.mjs` (esbuild) bundles the 7 script files into one fingerprinted `assets/app-<hash>.js`, about 39 KB. A visit is now 3 requests (page, bundle, favicon) instead of about 10. The zip reader is renamed `assets/jszip-3.10.1.min.js` and still loads only when someone drops a zip.
- `vercel.json`:
  - `npm run build` builds into `dist/`.
  - Everything under `/assets/` is cached for a year (`immutable`), so returning visitors don't hit the CDN for it.
  - Security headers are added. The Content-Security-Policy allows only `connect-src 'self'`, so the browser itself blocks the page from sending anything to another site.
- Development is unchanged: `src/` still runs unbundled with `python3 -m http.server`.
- Tested the built site, with the headers applied, on both sample zips: no CSP violations, and all sections print and tear.

## 2026-12-17: error reports

Errors on the live site report themselves automatically. Nothing from the visitor's files goes with them.

- `src/report.js` catches uncaught errors and failed promises, plus two cases that are caught on purpose: a download that won't parse, and one with no listening history. `shape()` is the only thing that builds a report:
  - the error type, never its message text (browsers sometimes quote file contents in it)
  - `file:line:col` frames from our own scripts
  - the page version, and the browser family
  - for downloads, the names of recognised files and their field or column names, plus a count of other files
  - unrecognised file and folder names are never sent

  At most 5 reports per visit, de-duplicated. Off on localhost and in the claude.ai preview.
- `api/report.js` is a Vercel Function. `api/_clean.js` rebuilds each report from allowed fields only (it never trusts the browser), adds a timestamp, and stores it as a private file in Vercel Blob at `reports/<date>/<kind>-<random>.json`. No IP or user agent is stored. Size cap 8 KB, and at most 60 a minute per instance.
- The build now also writes `assets/app-<hash>.js.map`, without linking it from the bundle. `npm run errors` groups reports and maps bundle positions back to `src/file.js:line`.
- Tested: a zip holding photos, notes and a broken JSON file sent only the error type, the code positions, `StreamingHistory_music_0.json` with its (empty) field list, and "2 other files". The positions map back to `load.js` lines 26, 95 and 130.
- Setup: create a Blob store in Vercel and connect it to the project. Then, to read reports: `npx vercel link`, `npx vercel env pull .env.local`, `npm run errors`.
