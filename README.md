# Live Odds

Live sports betting odds graphics for broadcast. It pulls games, TV channels and
lines (spread, total, moneyline), lets an operator pick what goes on air from a
control GUI, and sends the animated ticker over the network as **NDI** sources in
**16:9 (1920×1080)** and **9:16 (1080×1920)**.

## Install (Windows)

1. Run `LiveOdds-Setup-<version>.exe` and approve the admin prompt. It installs
   in one click, with no questions asked.
2. The app starts right away and puts an icon in the system tray.

What the installer sets up:

- **Starts at every login**, hidden in the tray, broadcasting straight away.
  You can turn this off under *NDI outputs → Start automatically at login* or in
  the tray menu.
- **Windows Firewall rule** ("Live Odds NDI") so NDI receivers on the network
  can connect. The uninstaller removes it.
- Desktop and Start-menu shortcuts. Closing the control window does **not** stop
  the streams; use the tray menu → *Quit* for that.

The installer isn't code-signed, so Windows SmartScreen may show "Windows
protected your PC". Click *More info → Run anyway*.

## Updates

You only run the installer once. After that the app updates itself from this
repo's GitHub Releases:

- It checks a few seconds after starting and then every 4 hours, and downloads
  new versions in the background.
- When a version is ready, the control panel shows **Update x.y.z ready** and an
  *Updates → Restart & update* button. The tray menu has the same option. The
  NDI streams drop for a few seconds while it restarts, so it never restarts on
  its own. If you quit the app normally, the update installs then.
- Windows shows one admin (UAC) prompt per update, because the app is installed
  for all users.

To ship an update, bump `version` in `package.json`, commit, then push a tag
with the same number:

```bash
git tag v1.0.2 && git push origin main --tags
```

The *Build installers* workflow builds the installer and attaches it to a
Release along with `latest.yml` (the file installed copies read to find new
versions). The release must be published, not a draft, and the repo must stay
public, or installed copies can't see it.

## Receiving the stream

The app broadcasts two NDI sources on the LAN:

- `<PC NAME> (Live Odds 16x9)`: 1920×1080
- `<PC NAME> (Live Odds 9x16)`: 1080×1920

More can be turned on in the control panel (off by default):

- `<PC NAME> (Live Scores 16x9)`: 1920×1080
- `<PC NAME> (Live Scores 9x16)`: 1080×1920
- `<PC NAME> (Live Scores Away 16x9)` and `(Live Scores Home 16x9)`: one game across two TVs, also as `9x16`

Any NDI receiver on the same network can pull them directly. You don't need OBS
or any other software on the sending PC. Examples: NDI Studio Monitor (free, in
NDI Tools), hardware NDI decoders, NDI-enabled displays, PTZ/switcher inputs,
vMix or TriCaster. Every output can be turned off or renamed in the control
panel.

The control panel can be opened from the tray icon, or from any device on the
LAN at `http://<pc-ip>:4777/control/`.

## Building the installer

Windows installer (works from macOS or Windows):

```bash
npm install
npm run dist:win     # -> dist/LiveOdds-Setup-<version>.exe
```

GitHub Actions also builds it on Windows. Run the *Build installers* workflow
from the Actions tab, or push a tag (`git tag v1.0.1 && git push --tags`) to
attach the installer to a Release.

## Development

```bash
npm install
npm start
```

## What's on screen

- **Game cards**: league, TV channel, start time or live clock and score, team
  logos and records, and spread / total / moneyline with juice.
- **Line movement**: ▲/▼ arrows compare each line to its opening number. When a
  line moves during a poll, its cell flashes green or red.
- **Overflow handling**: when there are more games than fit on screen, the board
  either scrolls continuously (**Live scroll**, the default) or flips pages with
  animated card entrances (**Page flip**).
- **Bottom ticker**: a continuously crawling line of every game on air. Lines
  that just moved are highlighted.
- **Two display styles** (control panel → *Look & motion → Display style*):
  - **Cards**: logos, animated cards and line-movement arrows.
  - **Sportsbook board**: a classic odds screen with TIME / TEAM / SCORE /
    LINES / ML columns, alternating green and orange games, AP rankings and a
    ◀ marker on the leading team. Following Vegas-board convention, the
    favorite's row shows the spread and the other row shows the total. It has
    two columns at 16:9 and one at 9:16, and flips pages when there are too
    many games to fit. Rotation numbers (ROT #) aren't included because the
    free feed doesn't provide them; a paid odds feed would be needed.
- **Themes** (card style): Neon, Broadcast or Gold, with a custom accent color.
- **Alpha background**: makes the background transparent so the graphics can be
  keyed over video. NDI carries the alpha channel.

## Live Scores screens

Scores only, big enough to read across a bar, 1 to 8 games at a time. Live games
come first, then upcoming games, then finals. A team that just scored lights up
for 20 seconds. A goal, touchdown, field goal or run takes over that game's card for four
seconds, turning to its page if needed; basketball points pop in place. Games don't need a betting line to appear. College games that
aren't live appear only when a ranked team plays.

If the feed stops, the last scores stay up marked "delayed" after 3 minutes and
are removed after 15. Leagues, TV channels and hidden games are shared with the
odds; everything else is under *Live Scores screens* in the control panel.

### Scoring celebrations

For a goal, touchdown, field goal or run, the team's logo flies in and fills the whole
screen for about five seconds. With many games on screen that happens at most every 30
seconds; the scores in between stay on their own card, as before. Turn it off with *Fill the
whole screen for goals, touchdowns and runs*.

With *Team logos* off (*Look & motion*), no logo is shown on any screen, and a burning
ball in the team's color flies in instead. To use your own picture for a team, on or off,
put it in a `team-art` folder beside `settings.json`, named by league and team
abbreviation: `nfl-KC.png`, `nhl-SJ.svg`. Square with a transparent background works best.

### A touchdown on every screen

With Bluvu Mosaic on the same PC, a touchdown can sweep across every TV in the place. The feed
runs ahead of a cable picture by 30 seconds or more, and not always by the same time, so staff
decide the moment: when the TVs show it, press *Touchdown* in Bluvu Control.

Until then the new score waits, on every screen, so nothing gives the play away. If nobody
presses, it shows by itself after 45 seconds (*Touchdown on every screen* in the control panel;
0 shows scores as soon as the feed has them, as before). Goals in hockey and soccer are offered
too. Field goals, runs and basketball wait the same time but aren't offered.

| Request | What it does |
|---|---|
| `GET /api/celebrate` | The touchdowns on offer (`offers`, for 2 minutes each) and whether one is `playing` |
| `POST /api/celebrate` | `{"id"}` plays that one, `{}` the first on offer, `{"plain": true}` one without a team, `{"test": true}` a pretend one |
| `DELETE /api/celebrate` | Stops it |

Where Mosaic drives several walls, tick the ones it should play on in the control panel
or on Bluvu Control's touch panel. `GET /api/walls` lists them, `POST /api/walls` with
`{"id", "on"}` switches one. In the settings that is `everywhere.walls`, empty for all.

If Mosaic doesn't answer, the score screens play their own animation instead.

### One game on two TVs

The away team fills one TV and the home team the other. Turn on an *Away team* and a *Home
team* output and hang the away team on the left: when a team scores, its logo flies
across the other team's screen and lands on its own. Pick the game under *One game on
two TVs*, or leave it on automatic, which stays with a live game until it ends.

## Choosing what's shown

| Control | Effect |
|---|---|
| Leagues | NFL, NCAAF, NBA, WNBA, NCAAB, MLB, NHL, MLS, EPL |
| TV channels | Only games airing on the selected channels. With none selected, every channel is shown. Chips show game counts. |
| Games table | Untick a game to take it off air. Greyed rows show why a game is filtered out (no odds, channel filter, final). |
| Game filters | Days ahead, finished games, games without odds |
| Demo mode | Simulates line moves and score changes so you can rehearse the motion graphics |

## Data source

Games, broadcasts and DraftKings lines come from ESPN's public scoreboard
endpoints (no API key needed). The feed is polled every 30 s while any game is
live, otherwise every 60 s. This is an unofficial feed and can change without
notice; `server/odds-service.js` is the only file that talks to it, so another
provider (for example The Odds API) can be swapped in there.

## Without NDI (browser source)

```bash
npm run server
```

This serves the same graphics at `http://localhost:4777/render/?layout=landscape`
or `?layout=portrait`, for use as a browser source. The page scales to fit any
window.

## Without a desktop (Bluvu on Linux)

```bash
LIVE_ODDS_DATA=/var/lib/live-odds electron --no-sandbox --ozone-platform=headless --disable-gpu . --service
```

No window, tray or self-update. Every output starts off, and the feed isn't asked for anything until
one is turned on at `http://<pc>:4777/control/`.

## Checking the NDI output

```bash
node scripts/ndi-check.js /tmp
```

This finds the Live Odds sources, reports resolution and received fps, and saves
a snapshot of each. If discovery finds nothing, set `NDI_IPS` to the sender's IP.

## Layout

```
electron/main.js       desktop host: tray, run-at-login, starts and watches one process per output
electron/output.js     one output: offscreen page → NDI (grandi), in its own process
build/installer.nsh    Windows installer extras (firewall rule, cleanup)
scripts/               icon generator, NDI binary fetcher, NDI output checker
electron/history.js    when each output started, stopped or lost its receivers (outputs.log, GET /api/history)
server/server.js       Express + WebSocket API (state, settings)
server/odds-service.js polling, normalization, line-movement tracking, demo mode
server/settings.js     persisted settings (Electron userData/settings.json, or ./data)
public/render/         the broadcast graphics (16:9 and 9:16)
public/scores/         the Live Scores screens (16:9 and 9:16)
public/team/           one team's half of a game, for two TVs side by side
public/shared/         the scoring celebration and its artwork
public/control/        operator GUI
```

NDI® is a registered trademark of Vizrt NDI AB.
