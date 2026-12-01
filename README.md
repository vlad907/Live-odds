# Live Odds

Live sports betting odds graphics for broadcast. It pulls games, TV channels and
lines (spread, total, moneyline), lets an operator pick what goes on air from a
control GUI, and sends the animated ticker over the network as **NDI** sources in
**16:9 (1920×1080)** and **9:16 (1080×1920)**.

## Quick start

```bash
npm install
npm start
```

`npm start` opens the **control window** and starts the NDI sender for each
enabled layout. In vMix, OBS (with the NDI plugin), TriCaster, NDI Studio Monitor
and so on, look for sources named `<COMPUTER> (Live Odds 16x9)` / `(Live Odds 9x16)`.

The control panel can also be opened from any device on the LAN at
`http://<this-machine-ip>:4777/control/`. The address appears in the panel's header.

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
- **Themes**: Neon, Broadcast or Gold, with a custom accent color.
- **Alpha background**: makes the background transparent so the graphics can be
  keyed over video. NDI carries the alpha channel.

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

## Checking the NDI output

```bash
node scripts/ndi-check.js /tmp
```

This finds the Live Odds sources, reports resolution and received fps, and saves
a snapshot of each. If discovery finds nothing, set `NDI_IPS` to the sender's IP.

## Layout

```
electron/main.js       desktop host: control window + offscreen renderers → NDI (grandi)
server/server.js       Express + WebSocket API (state, settings)
server/odds-service.js polling, normalization, line-movement tracking, demo mode
server/settings.js     persisted settings (Electron userData/settings.json, or ./data)
public/render/         the broadcast graphics (16:9 and 9:16)
public/control/        operator GUI
```

NDI® is a registered trademark of Vizrt NDI AB.
