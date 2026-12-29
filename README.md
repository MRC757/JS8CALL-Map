# JS8CALL Map

Runs on **Windows**, **Linux PCs** and **Raspberry Pi**, on a desktop or headless.

An interactive browser-based map that displays the real-time locations of ham radio operators heard by your local [JS8CALL](http://js8call.com/) station. Stations are plotted on a Maidenhead grid map with signal strength, frequency data, message history, and distance/bearing tools.

**JS8Stat** adds group status reporting over JS8CALL with no internet needed: status reports, incidents, alerts and group messages, acknowledgements and resends, relay suggestions, a group roster, and an optional transmit side. It reads and sends the same message formats as CommStat stations. It is not CommStat (see [JS8Stat View](#js8stat-view)).

![JS8Stat view: status reports and F! forms, map pins, an F!305 alert, messages and live feed](docs/js8stat.png)

![Light](https://github.com/user-attachments/assets/7c6e1e9f-239b-4f4f-bd51-27bef5bcf27c)
![Slate](https://github.com/user-attachments/assets/960c92b4-2686-47f2-97e5-3d8729c45378)
![Grid](https://github.com/user-attachments/assets/c46d8a2f-1dca-4d7b-9b15-3594879c7939)
![JS8CALL_Settings](https://github.com/user-attachments/assets/904b0411-2f8b-41e0-a97e-83a1ea8867aa)

---

## Features

- **Live station plotting** — pins appear automatically as JS8CALL hears stations; stations expire 1 hour (configurable) after JS8CALL last heard them
- **Shared grid squares** — stations reporting the same grid fan out around its centre so every pin stays visible and clickable
- **Duplicate-free message history** — repeated polls and live events of the same text are stored once
- **Who's hearing you** — stations that send you an SNR report (e.g. `KN4CRD: KJ4QEO SNR -05`, or a heartbeat reply) get a ring on their pin and a "hears you" badge; **Heard Me** draws great-circle paths to them, coloured by the SNR they reported, and messages addressed to you are highlighted
- **Pins fade with age** — fully solid for 5 minutes after a station is heard, then fading until it expires, so fresh activity stands out
- **Grid-based location** — grids are extracted from both JS8CALL spot data and message text (e.g. `GRID FM16RS`)
- **Signal-strength colour coding** — marker and sidebar colours reflect live SNR
- **Maidenhead grid overlay** — toggleable overlay that auto-adjusts detail level as you zoom (field → square → subsquare); rendered on canvas at high zoom for smooth performance
- **Day/Night overlay** — solar terminator updated every minute, useful for visualising HF propagation conditions
- **Greyline** — the twilight band (sun 0° to 6° below the horizon) along the terminator, where long-distance HF paths are often enhanced
- **US overlays** — toggleable US state/county borders with county name labels (zoom ≥ 8) and interstate highway routes with route number labels (zoom ≥ 7); all data bundled offline
- **Colour themes** — five built-in themes (Dark, Midnight, Terminal, Light, Slate); preference saved across sessions
- **Station detail panel** — click any pin or sidebar entry to see (updates live without losing your scroll position):
  - Callsign, grid square, SNR (colour-coded)
  - Dial frequency and audio offset
  - Distance and bearing from your home station
  - Full message history (directed, activity, and band messages), tagged by type
  - One-click QRZ.com lookup
- **Unread message indicator** — blue dot on sidebar entries with new messages since you last viewed them
- **Distance measurement tool** — step-by-step prompts guide you to click two points; shows distance (km / miles) and bearing
- **Your home station** — pulsing blue square marker; map centres on your grid at startup
- **Fully offline** — world basemap, Leaflet.js, and all assets are bundled locally; no internet connection required
- **Opens itself** — the installed app opens the map in your browser as soon as the server is ready
- **Windows, Linux and Raspberry Pi** — a Windows `.exe`, and `.deb` packages for Debian/Ubuntu PCs and 64-bit Raspberry Pi OS, with a menu entry for desktops and a systemd service for headless use
- **Private by default** — only reachable from the same PC unless you opt in to LAN access; other websites can't read the live feed through your browser
- **Auto-reconnect** — reconnects to JS8CALL automatically if it restarts; 15-second connect timeout prevents hangs
- **JS8Stat view** — decodes status reports (StatReps), incidents, group alerts and group messages heard by JS8CALL, in the formats CommStat-compatible stations use, and shows them: a StatRep table with traffic-light condition cells, status pins on the map, a messages table, pop-up alerts and a live feed. Records are kept for 7 days (configurable) across restarts
- **SitRepNet forms and status board** — `F!104`, `F!304`, `F!305`, `F!306` and `F!505` reports sent, received and mapped, a board of every station's current problems with a summary to read on a net, and catch-up from JS8CALL's log of reports heard while the map was closed
- **JS8Stat transmit (optional)** — send StatReps, alerts, group messages, incidents and acknowledgements through JS8CALL, with acknowledgement tracking and resend, airtime estimates, relay suggestions, a group roster, and clock and group-membership checks. Off until the operator switches it on, and every transmission shows the exact text and asks for confirmation first
- **Session recording** — `--record` saves JS8CALL's raw traffic so real sessions can be replayed as tests
- **Graceful shutdown** — `Ctrl+C` closes all connections cleanly
- **Accessible** — keyboard-navigable sidebar, ARIA labels, respects OS reduced-motion preference
- **Collapsible sidebar** — maximise map space when needed

---

## Requirements

### To run from source
- [Node.js](https://nodejs.org/) v22 or later (the browser modules and test suite need it)
- JS8CALL installed and running locally

### To run the packaged `.exe`
- Windows 10 or 11
- JS8CALL installed and running locally
- No other installs required

### To run the `.deb` package
- **PC:** 64-bit Debian 10+, Ubuntu 20.04+, Linux Mint 20+ or similar (`amd64`)
- **Raspberry Pi:** Pi 4 or 5 (or Pi 3 / Zero 2 W) running **64-bit** Raspberry Pi OS (`arm64`).
  32-bit Raspberry Pi OS isn't supported by the package; run from source instead.
- JS8CALL installed and running on the same machine (or reachable on your network)

---

## JS8CALL Setup

Before starting the map, configure the JS8CALL TCP API server:

1. Open JS8CALL
2. Go to **File → Settings → Reporting**
3. Check **"Enable TCP Server"**
4. Leave the port at the default **2237**
5. Set **"Max TCP Connections"** to **3** (the map itself uses one connection; the rest leaves room for other programs and for reconnecting)
6. Click **OK**

For JS8Stat, also add every group you follow (for example `@AMRRON`) to your group
memberships in JS8CALL's settings. JS8CALL only passes on whole messages for groups you
belong to; for other groups only fragments arrive, so most JS8Stat traffic for them is
missed. JS8Stat warns you when it sees this happening (see **Group Roster** below).

Keep the PC clock accurate. JS8CALL needs the time to within about a second or two, and
without internet there is no time server — use a GPS time source in the field. JS8Stat's
**CLOCK** indicator warns you when decodes start arriving off-time.

---

## Installation on Linux and Raspberry Pi

Download the package for your machine from the [Releases](../../releases) page —
`js8call-map_<version>_amd64.deb` for a PC, `js8call-map_<version>_arm64.deb` for a
Raspberry Pi — and install it:

```bash
sudo apt install ./js8call-map_*_arm64.deb     # or …_amd64.deb on a PC
```

Not sure which one? `dpkg --print-architecture` prints `amd64` or `arm64`.

### On a desktop

Start **JS8CALL Map** from the applications menu (Internet / Ham Radio), or run
`js8call-map` in a terminal. It opens the map in your browser; the terminal window
shows the log, and closing it stops the map.

### Headless (Raspberry Pi without a monitor)

Run it as a systemd **user** service, as the same user that runs JS8CALL, and let
other devices on your network reach it:

```bash
mkdir -p ~/.config/js8call-map
echo '{ "webHost": "0.0.0.0" }' > ~/.config/js8call-map/config.json
systemctl --user enable --now js8call-map
sudo loginctl enable-linger $USER          # also start at boot, without logging in
journalctl --user -u js8call-map           # shows the address to browse to
```

Then open `http://<the-pi's-address>:8181` on any phone, tablet or PC. If a firewall
is enabled, allow the port: `sudo ufw allow 8181/tcp`.

When there is no desktop session, the app never tries to open a browser — it prints
the addresses to use instead.

### Settings on Linux

Settings are read from `/etc/js8call-map/config.json` (system-wide), then
`~/.config/js8call-map/config.json` (per user, wins), then environment variables
and command-line options. `js8call-map --config <file>` uses one specific file.
See [Configuration](#configuration) for the options, or `man js8call-map` once installed.

### Updating and removing

Install a newer `.deb` the same way to upgrade. To remove:
`sudo apt remove js8call-map` (your `~/.config/js8call-map` settings are kept).

---

## Installation (Source)

```bash
# 1. Clone or download this repository
cd "JS8CALL Map"

# 2. Install dependencies (one-time only)
#    Use a plain `npm install`: Leaflet and the map data are devDependencies
#    (they are bundled into the .exe as files, not required as code), so
#    `npm install --omit=dev` would leave them out.
npm install

# 3. Start the server
npm start

# 4. Open your browser (or start with `npm start -- --open`)
#    http://localhost:8181
```

### Running the tests

```bash
npm test               # unit + end-to-end tests (no browser needed)
npm run test:browser   # drives the real map in headless Chrome/Edge
```

`npm test` covers the Maidenhead grid, sun and great-circle maths, JS8CALL message
parsing (deduplication, expiry, validation, "hears you" reports), JS8Stat (message formats,
`F!` forms, records, delivery, reading JS8CALL's log), configuration,
recording and replay, the `.exe` asset list, and an end-to-end run of the server
against a simulated JS8CALL.

`npm run test:browser` starts the server against a simulated JS8CALL and checks the
map in a headless browser: fanned-out pins, fading, "hears you" rings and paths,
greyline, the detail panel, measuring, labels, themes, and the JS8Stat panels and forms. It finds Chrome, Chromium
or Edge automatically (set `CHROME_PATH` to use another) and is skipped if none is
installed. Set `SCREENSHOT_DIR` to save screenshots.

### Recording a real session

Recordings of real JS8CALL traffic make the best test data:

```bash
js8call-map.exe --record session.jsonl      # or: npm start -- --record session.jsonl
# … leave it running on the air, then stop with Ctrl+C …
npm run replay -- session.jsonl --stations  # summarise what was captured
```

Copy a recording into [`test/fixtures/`](test/fixtures/) and `npm test` replays it
and checks the results. See [`test/fixtures/README.md`](test/fixtures/README.md).
Recordings stop automatically at 100 MB.

---

## Configuration

Defaults work for a typical single-PC setup. To change them, use any of the following
(later ones win):

1. A `config.json` file — next to `js8call-map.exe` on Windows; `/etc/js8call-map/config.json`
   and then `~/.config/js8call-map/config.json` on Linux; in the project folder when running
   from source. `--config <file>` uses one specific file instead.
2. Environment variables
3. Command-line options

| Setting | `config.json` key | Environment variable | Command line | Default |
|---|---|---|---|---|
| Web address | `webHost` | `JS8MAP_HOST` | `--host` | `127.0.0.1` |
| Web port | `webPort` | `JS8MAP_PORT` | `--port` | `8181` |
| Other names the map is opened under | `allowHosts` | `JS8MAP_ALLOW_HOST` | `--allow-host <names>` | none |
| JS8CALL host | `js8Host` | `JS8MAP_JS8_HOST` | `--js8-host` | `127.0.0.1` |
| JS8CALL port | `js8Port` | `JS8MAP_JS8_PORT` | `--js8-port` | `2237` |
| Poll interval (s) | `pollSeconds` | `JS8MAP_POLL_SECONDS` | `--poll-seconds` | `30` |
| Station expiry (min) | `ttlMinutes` | `JS8MAP_TTL_MINUTES` | `--ttl-minutes` | `60` |
| Messages per station | `maxMessages` | `JS8MAP_MAX_MESSAGES` | `--max-messages` | `100` |
| Open browser at startup | `openBrowser` | `JS8MAP_OPEN` | `--open` / `--no-open` | on for the installed app (when a desktop is available), off from source |
| Record raw JS8CALL traffic | `record` | `JS8MAP_RECORD` | `--record <file>` | off |
| JS8CALL's message log | `js8Log` | `JS8MAP_JS8_LOG` | `--js8-log <file>\|off` | `auto` (found when JS8CALL runs on this PC) |
| Who may transmit JS8Stat traffic | `transmit` | `JS8MAP_TRANSMIT` | `--transmit off\|local\|lan` | `local` (a browser on this PC only) |
| Where JS8Stat records are saved | `dataDir` | `JS8MAP_DATA_DIR` | `--data-dir <folder>` | `%LOCALAPPDATA%\js8call-map` (Windows), `~/.local/share/js8call-map` (Linux) |
| Keep JS8Stat records (days) | `keepDays` | `JS8MAP_KEEP_DAYS` | `--keep-days` | `7` |

Example `config.json`:

```json
{ "webPort": 8282 }
```

By default the map is only reachable from the same computer. To view it from a phone
or another PC on your network, set `webHost` to `0.0.0.0` and browse to
`http://<this-pc's-ip>:8181`. Run `js8call-map --help` for a summary.

### Security

- The map has no password. With `webHost` set to `0.0.0.0`, everyone on your network can
  open it, so do that only on a network you trust, and don't forward the port to the internet.
- Only a browser on the PC running the map may transmit, save or delete, unless you set
  `transmit` to `lan`.
- The map answers only to its own addresses: IP addresses, this PC's name, and local names
  such as `shack-pc` or `shack-pc.local`. This stops a website from reaching it by pointing
  its own domain name at your PC. If you open the map under another name (through a proxy,
  or a VPN name such as `shack-pc.example.ts.net`), add it: `--allow-host shack-pc.example.ts.net`,
  or `"allowHosts": ["shack-pc.example.ts.net"]` in `config.json`. Browsers using such a name never
  count as "on this PC" for transmitting.
- Other websites can't connect to the map or show it inside their own pages.
- Radio traffic isn't authenticated: anyone can send a report under any callsign.

---

## Packaging as a Standalone .exe

To produce a single `js8call-map.exe` that runs on any Windows machine without Node.js installed:

```bash
npm run package
```

After updating packages, build and start the program once: `npm test` runs from source and
can't see packaging problems. (`overrides` in `package.json` holds `get-intrinsic` at 1.3.0
because later versions load a module `pkg` can't bundle, and the .exe then fails to start.)

The output is written to the `dist/` folder:

```
dist/
└── js8call-map.exe
```

All web assets (HTML, CSS, JS), the Leaflet library, and the offline map data are bundled inside the executable (about 62 MB, ~23 MB zipped; most of that is the Node.js 22 runtime) — **no additional files need to be distributed**.

Only the files the page actually loads are bundled. They are listed in
[`lib/assets.js`](lib/assets.js) and must also appear in `pkg.assets` in `package.json`;
`npm test` fails if the two lists drift apart.

### Starting the map

Double-click `js8call-map.exe`. Once the server is ready it opens the map in your
default browser on the configured address and port, so no separate launcher is needed.
If the port is already in use, no browser opens and the console window shows the error.

To start it without opening a browser (for example when running it in the background),
use `js8call-map.exe --no-open`, or put `{ "openBrowser": false }` in `config.json`.
When run from source with `npm start`, the browser is **not** opened by default; use
`npm start -- --open` to opt in.

For a desktop shortcut: right-click `js8call-map.exe` → **Create shortcut** and move it
to your Desktop. Options such as `--port 8282` can be added to the shortcut's **Target**
field. The old `launch.bat` still works; it now simply starts the exe.

### Building the Linux packages

```bash
npm run package:linux-x64       # → dist/linux-x64/js8call-map
npm run package:linux-arm64     # → dist/linux-arm64/js8call-map
npm run deb -- --arch amd64     # → dist/js8call-map_<version>_amd64.deb
npm run deb -- --arch arm64     # → dist/js8call-map_<version>_arm64.deb
```

The `.deb` builder ([`scripts/build-deb.js`](scripts/build-deb.js)) is plain Node, so
packages can be assembled on any OS. Build the binaries on Linux itself (as the
release workflow does): pkg can cross-build them from Windows, but a native build is
the one that's tested. The package installs the binary to `/usr/bin`, a menu entry
and icon, a systemd user service, a man page (`man js8call-map`), and docs; its contents live in
[`packaging/linux/`](packaging/linux/). Set `DEB_MAINTAINER` to change the
`Maintainer:` field.

### Automated releases

Pushing a version tag builds the Windows exe and both Linux packages on GitHub and publishes them
([`.github/workflows/release.yml`](.github/workflows/release.yml)):

```bash
npm version 2.1.1 --no-git-tag-version
git commit -am "Release v2.1.1"
git tag v2.1.1
git push origin main v2.1.1
```

The workflow checks the tag matches `package.json`, runs the tests on each platform,
builds the Windows exe and the `amd64` and `arm64` `.deb` packages natively (the ARM
build runs on an ARM machine, the same CPU family as a Raspberry Pi 4/5), installs and
smoke-tests each one, attaches them to the release with a `SHA256SUMS` file, and
creates the release with generated notes if you haven't written one for that tag.

Every push and pull request also runs the tests on Windows and Linux, the browser
tests, and builds both `.deb` packages, validates them with `dpkg-deb` and `lintian`,
installs them, runs the installed app (including headless and `~/.config` settings),
and removes them again ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)).

### Distributing to other operators

Point them to the [Releases](../../releases) page: Windows users download the zip and
double-click `js8call-map.exe`; Linux and Raspberry Pi users install the matching `.deb`.

---

## Usage

### JS8Stat View

![The JS8Stat view](docs/js8stat.png)

> **JS8Stat is not CommStat.** It is part of JS8CALL Map — not a new version of
> CommStat, not based on CommStat's code, and not affiliated with the CommStat project
> or its authors. It reads and sends the same plain-text message formats, so JS8Stat
> and CommStat stations can exchange status reports, alerts and messages on the air.

Click **JS8Stat** in the toolbar to add the JS8Stat panels around the map (click
again to hide them). The rest of the map keeps its theme; the panels have their own
fixed colours so condition reports read the same in every theme. Drag the dark-red
dividers to resize the panels.

- **Status reports** (top) — one row per StatRep or incident heard, newest first. The
  left cell shows signal strength (green ≥ −5 dB, yellow ≥ −16 dB, red below), blue
  for reports you sent, grey for ones only saved. The twelve condition cells are
  green, yellow, red or grey (unknown); incidents are purple (Event) or magenta
  (Attack). Click a row for the full report, the **ID** to find its pin, or the
  callsign to open the station.
- **SitRepNet and JS8Spotter forms** — `F!104` and `F!304` situation reports (and the older
  `F!301`), `F!306` power reports and `F!505` area assessments are decoded into the same
  table and pins, with the form name in the **ID** column. An `F!104` gives only the overall
  condition, and an `F!306` only power: green when normal, red after an outage of two hours
  or more or when power can't be relied on, otherwise yellow. For an
  `F!505`, each condition cell shows its worst answer and the Map Pin cell the average of all 32. The report's window lists every answer. An `F!305`
  awareness/alert report pops up like an alert, with its area, time frame and how reliable
  the sender rates it; its colour comes from the time frame (red now, orange within days,
  yellow otherwise), and a triangle marks its grid if it gives one. A form too
  garbled to decode stays in the Messages table as text.
- **Forms whose start was lost on the air** (`[LA] GR[EM40UP] #L2BO`) are recognised by the
  date code at their end and shown as `F!?`, with a black (unknown) pin at the grid they give
  or the station's own. Their conditions stay grey, as the form number and answers are
  missing. You can ask the station for it again (see *Damaged reports* below).
- **Status board** (**View → Status Board**) — one line per reporting station, worst first,
  with its problems and how old the information is. Each condition comes from the
  station's newest report that gives a value for it. Choose the period and group, show
  problems only, or copy the plain-text summary to read or pass on over a net.
- **Reports heard while the map was closed** are read from JS8CALL's own `DIRECTED.TXT`
  when the map starts and each time it connects, back to `keepDays`. The file is only
  read, never changed. Reports you deleted are not brought back.
- **Map pins** — each station's latest report as a dot coloured by its Map Pin
  condition, with a halo sized by scope (My QTH → Region). Incidents are rings. An `F!306` pin shows
  the power condition, unless the station's last overall report was worse.
  A station heard without a grid square takes the grid from its own report.
- **Magenta ring** — marks every station that has sent a JS8Stat-formatted message: a status
  report, incident, alert, message with an ID, or an `F!` form such as `F!104`. The ring stays for as long as the record is kept (7 days
  by default, or until you delete it). When the station hasn't been heard for a while and
  its own pin is gone, the ring is drawn round its report instead. Plain JS8CALL traffic,
  including ordinary group chat, gets no ring. The ring sits outside the blue "hears you"
  ring when a station has both.
- **Messages** (right) — group messages and messages addressed to you.
  **FILTER** opens a filter box per column. Click a message to open it; **Show on Map**
  finds its sender, even one no longer listed, if its grid square is known.
  Requests for information, and for one of your forms, are pink.
- **Live feed** (bottom right) — every decode, laid out like JS8CALL's `DIRECTED.TXT`.
- **Alerts** — a new group alert pops up over the map in its alert colour;
  **View → Alerts** shows them again.
- **Filter menu** — since midnight (UTC) / last 24 hours / everything kept, which
  groups to show (traffic addressed to you always shows), map pin options, and
  hiding CQ and heartbeat lines in the live feed.

Records are kept for 7 days (`keepDays`) and survive restarts. **Delete** in a
record's window removes it from the map only.

#### Transmitting

Transmitting is off until you turn it on with **Transmit → Enable transmitting**; the
bar then shows **TX READY**. The Transmit menu has forms for a **Status Report**
(the Map Pin follows the worst condition unless you set it; **All Green** fills every
condition), **Message**, **Alert**, **Incident**, and the numbered
forms **F!104**, **F!304**, **F!305**, **F!306** and **F!505**.

A received report's window has **Acknowledge**, which sends an RRSR acknowledgement, or for an `F!` form (which has no
ID to name) `ACK` and the form's number to its sender, e.g.
`K1ABC ACK F!104`. The map never acknowledges by itself. (JS8CALL has automatic replies of
its own, controlled by its **AUTO** button.)

The **To** field takes a group or callsign: type one, or open its drop-down to pick from
those you used recently, the groups added in JS8CALL, and the stations heard (newest
first, with signal strength). Typing narrows the list. JS8CALL's groups are read from its
settings file, so they are listed only when JS8CALL runs on the same PC as the map.

Every form has **Save Only** (keep it on the map without sending) and **Transmit**.
Transmit always shows the exact text JS8CALL will send and sends nothing until you
press **Transmit** again in that confirmation. Messages go out on JS8CALL's current
frequency; the optional **Speed** changes JS8CALL's speed mode first.

**Numbered forms.** `F!104` is the short overall report; `F!304` says which services work
for you, `F!306` how reliable your power is, `F!305` warns of an event, and `F!505` assesses
an area in 32 answers. Your grid is filled in, and the state and county you used last. For an
F!505, press **All Normal** or **All Unknown**, then change the answers that differ; the
choices use the form's own wording. The time code at the end is added for you. They go
out as ordinary group traffic, as JS8Spotter sends them. Tick **Send as MSG** to send one as
a JS8CALL message instead: receiving stations store it in their inbox and may answer with
JS8CALL's **ACK**, which is counted like the ACK of a message. An F!505 takes
longer to send than a StatRep; the form shows the airtime.

An `F!104` can say that an `F!304`, `F!306` or `F!305` is available from you. After sending
such an F!104, the map offers to open those forms. When a station asks for one
(`YOURCALL E? F!304`), the request appears in **Messages**; open it and press **Fill In
F!304**, which starts from the last one you made. The map never answers by itself.

**Drafts.** Anything saved with **Save Only** has a grey marker. Open it (click its
row, or use the alert panel) and press **Edit / Send** to reopen it in its form with
every field filled in and its original ID kept. Change it, save it again, or transmit
it; either way the draft is replaced, so you never end up with a duplicate. On a
status report the Map Pin keeps following the worst condition unless you had set it
yourself.

#### Getting traffic through

- **Acknowledgements.** The **Ack** column shows, for what you sent, whether it was
  acknowledged: **✓2** (acknowledged by two stations), **…** (waiting) or a red **!**
  when nothing came back within 15 minutes; JS8Stat also pops up a reminder then.
  Status reports and incidents are acknowledged with RRSR replies; messages to a
  callsign by JS8CALL's automatic **ACK**. Stations in a group may ACK a group message
  too; each one is counted, but because replying is optional a group message is never
  marked waiting or overdue. Alerts are not acknowledged on the air, except an
  `F!305`. An `F!` form is acknowledged by its number (`ACK F!104`), which counts for the
  latest one you sent, or by JS8CALL's **ACK** if it was sent as MSG; it is marked waiting or
  overdue only when sent as MSG to a callsign. The record's window also lists the stations that reported hearing you in the last 30 minutes.
- **Damaged reports.** When part of a report or message was lost on the air, its window says so
  and offers two ways to ask for it again. As with everything sent, you see the exact text and
  confirm it first; nothing is asked by itself.
  - **Ask to Repeat** sends `K1ABC AGN?`. The station's JS8CALL answers by sending its last
    message again, if its automatic replies (**AUTO**) are on. Heartbeats and automatic replies
    count as its last message too, so the button is off once the station has been heard sending
    anything else, or after an hour.
  - **Ask for Report** (`F!` forms only) sends `K1ABC E? F!104`. JS8Spotter answers with that
    report if the station has one ready and lets you ask; otherwise its operator may see the
    request. If the form's number was lost, you choose which report to ask for.

  A report that then arrives whole replaces the damaged copy. A message whose callsign was lost
  (**UNKNOWN**) can't be asked for. Damage is told by the mark JS8CALL puts where it missed
  something (`…` or `*`), or by a form that is cut short.
- **Pieced-together messages.** JS8CALL sometimes doesn't report a group message whole, for
  example when another station is a few Hz away; JS8Stat then puts it together from its
  parts. If the first part, which carries the callsign, was missed but the rest of a group
  message was decoded, JS8Stat still shows it, and counts an acknowledgement, with the sender
  given as **UNKNOWN**.
- **Resend.** A record you transmitted has **Resend**, which sends exactly the same
  text and ID again (after the usual confirmation). Stations that already have it
  ignore the repeat; the window shows how many times it was resent.
- **Airtime.** Every form, and every confirmation, shows roughly how many frames the
  message needs and how long that takes at the chosen speed (or JS8CALL's current
  speed). Messages over two minutes are flagged: shorter messages get through more
  often when the band is poor. The estimate is about 9 characters per frame plus one
  header frame, measured on the air; plain words compress a little better.
- **Relays.** When a message goes to a callsign, the **Route** picker offers **Direct**
  or a relay through a station that hears you and is heard by the recipient, using the
  SNR reports and heartbeat replies heard in the last 3 hours. The hint explains the
  evidence. Relayed acknowledgements come back through the relay.
- **Group Roster** (View menu). For each group: who sent a report, who was heard
  without reporting, and who has gone silent in the last 6, 12 or 24 hours. If a group
  is only ever heard in fragments, the roster (and a pop-up) tells you to add it to your
  groups in JS8CALL.
- **CLOCK indicator** (JS8Stat bar). Shows whether decodes arrive on time, from the
  median timing offset of the last 15 minutes of decodes: **CLOCK OK**, amber beyond
  1 s, red beyond 2 s.
- **Unique IDs.** IDs are the hour and minute; if you send two records in the same
  minute, the second automatically gets the next free ID so neither is lost.

The `transmit` setting controls which browsers may transmit: `local` (default) allows
only a browser on the PC running the map, `lan` allows any device that can open the
map, and `off` disables transmitting (and saving) completely. As always, you are the
control operator for anything sent.

### Map Navigation

| Action | Result |
|---|---|
| Scroll wheel | Zoom in / out |
| Click and drag | Pan the map |
| Click a station pin | Open station detail panel |
| Click a station in the sidebar | Open detail panel and pan to station |
| Keyboard `Enter` / `Space` on sidebar item | Select station (keyboard accessible) |

### Toolbar

| Control | Function |
|---|---|
| Theme selector | Switch between Dark, Midnight, Terminal, Light, and Slate colour themes |
| **JS8Stat** | Show or hide the JS8Stat panels: status reports, messages, live feed and the Transmit, Filter and View menus |
| **Grid** | Toggle the Maidenhead grid overlay on/off (off at start) |
| **Night** | Toggle the day/night (solar terminator) overlay — useful for HF propagation planning |
| **Greyline** | Toggle the twilight band along the terminator (sun 0° to 6° below the horizon) |
| **Heard Me** | Draw great-circle paths from your station to every station that recently reported hearing you |
| **US States** | Toggle US state and county border overlay (on at start); county names appear at zoom ≥ 8 |
| **Interstates** | Toggle US interstate highway overlay; route numbers appear at zoom ≥ 7 |
| **Measure Distance** | Activate measure mode — a hint banner guides you to click two points |
| **✕ Clear Measure** | Remove the measurement line and result |

### Day / Night Overlay

When enabled, a semi-transparent overlay shows the night side of Earth based on the current UTC time. The terminator line updates every minute as the Earth rotates. This is particularly useful for HF because:

- The **D-layer** (which absorbs HF signals) dissipates at night
- The **F-layer** remains reflective after dark, enabling long-distance skip
- Signals generally propagate better across the night-side path

### Station Detail Panel

Click any station pin or sidebar entry to open the detail panel on the right. It shows:

- **SNR** — signal-to-noise ratio, colour-coded by strength:

  | Colour | Range | Meaning |
  |---|---|---|
  | 🟢 Bright green | ≥ 0 dB | Strong |
  | 🟢 Light green | −1 to −10 dB | Good |
  | 🟡 Yellow | −11 to −20 dB | Fair |
  | 🟠 Orange | −21 to −30 dB | Weak |
  | 🔴 Red | < −30 dB | Very weak |

- **Hears You** — the SNR this station last reported for your signal, and when
- **Distance / Bearing** — great-circle distance and bearing from your station (requires your grid to be set in JS8CALL)
- **Messages** — all text heard from that station, tagged by type:
  - `DIRECTED` — message addressed to a specific callsign
  - `ACTIVITY` — general decoded activity
  - `BAND` — band activity text

### Grid Location Detection

A station pin only appears on the map once its Maidenhead grid square is known. The app learns a station's grid from two sources:

1. **JS8CALL spot data** — the `GRID` field in `RX.SPOT` and `RX.CALL_ACTIVITY` events
2. **Message text** — any message (including band activity) containing `GRID XXXX` or `GRID XXXXXX` (e.g. `W4AOE: KJ4QEO GRID EM85SI *`)

Invalid locators are ignored. When several stations share a grid square, their pins are
fanned out a few pixels around the square's centre; your own station stays nearest the centre.

Stations that have never transmitted their grid will appear in the sidebar but not on the map until a grid is received.

### Who's Hearing You

When a station sends an SNR report addressed to your callsign — a reply like
`KN4CRD: KJ4QEO SNR -05`, a heartbeat acknowledgement such as
`KN4CRD: KJ4QEO HEARTBEAT SNR -12`, or any message containing `SNR` after your
callsign — the map records it as that station hearing you:

- its pin gets a ring and its sidebar entry a **hears you −12 dB** badge
- the detail panel shows the report and how long ago it was sent
- **Heard Me** draws a great-circle path to it, coloured by the reported SNR

Reports expire with the station (1 hour by default). Messages addressed to you are
highlighted in the message list.

### Pin Fading

Pins are fully solid for 5 minutes after a station was last heard, then fade
steadily until the station expires. Your own station and the selected station
always stay solid.

### Unread Message Indicator

A blue dot appears on a station's sidebar entry when a new message arrives and the station detail panel is not currently open for that station. The dot clears when you select the station.

### Maidenhead Grid Overlay

The grid automatically changes resolution as you zoom:

| Zoom Level | Grid Resolution | Labels |
|---|---|---|
| 1 – 4 | Field (20° × 10°) | 2-character (e.g. `EM`) |
| 5 – 8 | Square (2° × 1°) | 4-character (e.g. `EM72`) |
| 9 + | Subsquare (5′ × 2.5′) | None (canvas-rendered for performance) |

---

## Architecture

```
JS8CALL application  (localhost:2237)
        │  TCP — newline-delimited JSON
        ▼
server.js  (Node.js + Express + WebSocket)
        │  WebSocket — live push updates
        ▼
Browser  (Leaflet.js + ES modules in public/js/)
        │
        └─ http://localhost:8181
```

**server.js responsibilities:**
- Maintains **one persistent TCP connection** to JS8CALL for everything: real-time events (`RX.SPOT`, `RX.DIRECTED`, `RX.ACTIVITY`), queries and transmissions. JS8CALL 3.0.3 and earlier can crash when a client disconnects while it is replying ([JS8Call-improved #392](https://github.com/JS8Call-improved/JS8Call-improved/pull/392)), so connections are never opened per query
- Every 30 seconds (configurable) queries callsign, grid, and activity history, one at a time, matching each reply by its `_ID` among the live events
- Serves the web interface and bundled offline data, listening on `127.0.0.1:8181` by default
- Answers only under its own addresses and local names (plus `allowHosts`), accepts WebSocket connections only from its own pages, and sends headers that stop other sites from running scripts in the map or framing it
- Skips malformed messages from JS8CALL or a browser instead of stopping, and drops browsers that no longer answer
- Pushes live updates to all connected browsers via WebSocket, only when something actually changed
- Opens the default browser once listening (packaged `.exe`, or `--open`)
- Handles `SIGINT` / `SIGTERM` for graceful shutdown
- For JS8Stat, sends `TX.SEND_MESSAGE` (and optionally `MODE.SET_SPEED`), only for a browser the `transmit` setting allows and only after the operator confirms in the page; it also asks JS8CALL for the dial frequency (`RIG.GET_FREQ`) and speed (`MODE.GET_SPEED`)

**lib/js8stat/ responsibilities:**
- `protocol.js` decodes and builds the status message formats (status reports, incidents, alerts, group messages, the numbered `F!` forms, RRSR and JS8CALL ACKs, relays) and estimates airtime
- `fragments.js` puts together group messages that JS8CALL reports only in parts
- `store.js` keeps the records for `keepDays` in `js8stat.jsonl` (append-only, compacted on start-up), with duplicate detection by day, station and ID (for `F!` forms, their content), and remembers deleted reports so the log doesn't bring them back
- `index.js` keeps the live feed, matches acknowledgements, resends, suggests relays from who has reported hearing whom, tracks group activity for the roster, flags groups heard only in fragments, and checks the PC clock from decode timing

**lib/station-store.js responsibilities:**
- Validates callsigns (must contain a digit), grid locators, frequency, offset, and message text before storing
- Uses JS8CALL's own timestamps for "last heard", so stations repeated in every activity poll still expire on time; older reports never overwrite fresher readings
- Stores each message once — exact repeats from polling, and the same text arriving via a live event within 10 minutes, are dropped
- Fills in who each message is addressed to and records SNR reports sent to your callsign ("hears you")
- Keeps messages newest-first, capped per station; removes stations not heard within the expiry time

**Browser modules (`public/js/`):** `main.js` wires up the rest. `map.js` (map and
basemap), `grid-overlay.js`, `us-overlays.js`, `daynight.js` (night and greyline),
`markers.js`, `sidebar.js`, `detail.js`, `selection.js`, `measure.js`,
`heard-paths.js`, `theme.js` and `ws.js` (server messages) each own one part of the
page; `js8stat.js` (JS8Stat state, dialogs and delivery helpers), `cs-dashboard.js`
(menus, clock and layout), `cs-statreps.js`, `cs-target.js`, `cs-messages.js`, `cs-alerts.js`,
`cs-forms.js` (transmit forms, airtime, relay picker), `cs-board.js` and `cs-board-data.js`
(status board), `cs-roster.js`, and `mcforms.js` and `f505.js` (the `F!` forms' questions and
answers) make up JS8Stat; `sun.js`, `geo.js` and `util.js` are pure maths/formatting and are
unit-tested in Node. Together they:
- Renders a Leaflet map with a fully offline vector world basemap (TopoJSON via world-atlas)
- Draws the Maidenhead grid overlay (polylines at low zoom, canvas at zoom ≥ 9)
- Calculates and renders the solar terminator for the day/night overlay
- Renders US state/county borders and interstate highways from bundled offline data; shows county name and route number labels at appropriate zoom levels
- Places and updates station markers with SNR-based colours, fanning out stations that share a grid square
- Manages the station list sidebar with partial DOM updates (surgical patches, not full rebuilds)
- Handles station selection and the detail panel, patching stats and inserting new messages in place so the reading position is kept
- Adds county and interstate labels only for the area in view
- Implements the distance / bearing measurement tool
- Applies and persists colour theme selection via localStorage

---

## File Structure

```
JS8CALL Map/
├── server.js          Node.js backend — HTTP/WebSocket server, JS8CALL TCP bridge
├── lib/
│   ├── station-store.js  Station/message store and JS8CALL message parsing
│   ├── js8stat/
│   │   ├── protocol.js   Status message formats (CommStat-compatible, F! forms): decoding and encoding
│   │   ├── fragments.js  Puts together messages JS8CALL reports only in parts
│   │   ├── store.js      JS8Stat records, saved to js8stat.jsonl for keepDays
│   │   └── index.js      Live feed, decoding, transmit/resend, relays, roster, clock and group checks
│   ├── js8call-log.js    Reads JS8CALL's DIRECTED.TXT for reports heard while the map was closed
│   ├── js8call-groups.js Reads the groups added in JS8CALL, for the To drop-down
│   ├── config.js         config.json / environment / command-line settings
│   ├── net-utils.js      Query-reply matching, address and origin checks, security headers, line splitter
│   ├── open-browser.js   Opens the map in the default browser at startup
│   ├── assets.js         The files served to the browser (and bundled into the .exe)
│   ├── recorder.js       --record: saves raw JS8CALL traffic as JSON Lines
│   └── replay.js         Replays a recording through the station store
├── scripts/
│   ├── replay.js      npm run replay — summarise a recording
│   └── build-deb.js   npm run deb — build the Debian package
├── packaging/linux/   Menu entry, icon, systemd user service, copyright and docs for the .deb
├── docs/              Screenshots used in this README
├── test/              node:test suites (npm test)
│   ├── browser/          Headless-browser tests (npm run test:browser)
│   ├── fixtures/         Recorded JS8CALL sessions replayed by the tests
│   └── helpers/          Fake JS8CALL server and headless-browser driver
├── .github/workflows/ CI (tests on every push) and Release (exe on version tags)
├── launch.bat         Optional launcher for older shortcuts (the exe opens the browser itself)
├── package.json       Project config, npm scripts, pkg bundler config
├── .gitignore         Git exclusions (build output, release zips, local config.json)
├── .gitattributes     Line-ending rules
├── LICENSE            MIT licence
├── README.md          This file
└── public/
    ├── index.html     App shell, layout, ARIA landmark roles
    ├── style.css      Themes, CSS custom properties, SNR colour classes
    ├── grid.js        Maidenhead grid / distance maths (shared by browser, server and tests)
    ├── js/            Browser ES modules (map, overlays, markers, sidebar, panel, …) — see Architecture
    └── data/
        ├── interstates.geojson   US interstate highway routes (Census TIGER-derived, simplified)
        └── county_names.json     FIPS → county name lookup (3,143 entries)
```

---

## Troubleshooting

**Map shows "Disconnected"**
- Confirm JS8CALL is running
- Confirm the TCP server is enabled in JS8CALL settings (port 2237)
- Check that no firewall is blocking `localhost:2237`
- If JS8CALL is slow to start, the app will retry every 5 seconds automatically

**Connection attempt times out**
- The app waits up to 15 seconds for JS8CALL to accept the connection, then retries
- If JS8CALL is running but the TCP server is not enabled, you will see repeated "timed out" messages in the console — enable the TCP server in JS8CALL settings

**No stations appear on the map**
- Stations only appear once JS8CALL decodes a signal — if the band is quiet or the radio is not receiving, no pins will appear
- Stations will appear in the sidebar but not on the map until their grid square is known — this happens when JS8CALL reports it in spot data or when the station transmits a `GRID` message
- Check the JS8CALL main window for decoded activity
- Stations not heard for 1 hour (or your `ttlMinutes` setting) are automatically removed

**The map won't load from another computer or phone**
- By default the server only listens on this PC (`127.0.0.1`)
- Start it with `--host 0.0.0.0` (or `{ "webHost": "0.0.0.0" }` in `config.json`), allow it through Windows Firewall when prompted, and browse to `http://<this-pc's-ip>:8181`

**The browser shows "This map doesn't answer to the name …"**
- You opened the map under a name it doesn't know, for example a VPN or proxy name. Start it with `--allow-host <that name>`, set `allowHosts` in `config.json` (see [Security](#security)), or use the PC's IP address instead

**JS8CALL closes by itself while the map is running**
- Map versions up to 2.0.0 opened several short connections every 30 seconds, which could trigger a crash in JS8CALL 3.0.3 and earlier. Update the map; also update JS8CALL when a release after 3.0.3 is available

**"CONNECTIONS FULL" appears in JS8CALL or the map shows a constant disconnect loop**
- JS8CALL's TCP connection limit has been reached (the default of 1 leaves no room if another program is connected)
- Go to **File → Settings → Reporting** in JS8CALL and set **Max TCP Connections** to **3**
- Restart JS8CALL to clear any stuck connections, then restart the map server

**Port conflict — server won't start**
- Start with a different port: `js8call-map.exe --port 8282` (or `npm start -- --port 8282`)
- Or create `config.json` next to the program containing `{ "webPort": 8282 }`
- The packaged exe opens your browser on the new port automatically

**Linux: `js8call-map` starts but no browser opens**
- With no desktop session (SSH, headless Pi, systemd service) this is expected — browse to the printed address from another device
- On a desktop, install `xdg-utils` (`sudo apt install xdg-utils`)

**Linux: can't reach the map from another device**
- Set `{ "webHost": "0.0.0.0" }` in `~/.config/js8call-map/config.json` and restart (`systemctl --user restart js8call-map`)
- Allow the port through the firewall: `sudo ufw allow 8181/tcp`

**Raspberry Pi: package won't install ("wrong architecture")**
- The package needs 64-bit Raspberry Pi OS (`dpkg --print-architecture` must print `arm64`). On 32-bit OS, run from source with Node.js 22

**Packaged .exe doesn't start**
- Open a terminal (`cmd` or PowerShell), run `js8call-map.exe` directly, and check the console output for error messages
- Ensure JS8CALL is running before or shortly after starting the map

---

## Contributing

Bug reports and pull requests are welcome. Please open an issue first to discuss significant changes.

---

## License

MIT — see [LICENSE](LICENSE) for full text.

---

## Acknowledgements

- [JS8CALL](http://js8call.com/) by KN4CRD — JS8 digital mode software
- [JS8Spotter](https://kf7mix.com/js8spotter.html) by KF7MIX — the `F!301` and `F!304` forms (wording © Joseph D Lyman, MIT licence)
- [SitRepNet](https://sitrepnet.com/) by KN4AM — the `F!104`, `F!305`, `F!306` and `F!505` forms (wording © Stephen Clay McGehee, MIT licence), and [SitRepMapper](https://sitrepnet.com/sitrepmapper/), which inspired the status board
- [Leaflet.js](https://leafletjs.com/) — interactive mapping library
- [Natural Earth / world-atlas](https://github.com/topojson/world-atlas) — offline world map data
- [us-atlas](https://github.com/topojson/us-atlas) — offline US state and county boundary data
- [US Census Bureau TIGER/Line](https://www.census.gov/geographies/mapping-files/time-series/geo/tiger-line-file.html) — interstate highway source data
- [topojson-client](https://github.com/topojson/topojson-client) — TopoJSON decoder
- [@yao-pkg/pkg](https://github.com/yao-pkg/pkg) — Node.js single-binary packager (maintained fork of vercel/pkg)
