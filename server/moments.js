import { EventEmitter } from 'node:events';

// The feed knows about a touchdown before the bar sees it: a cable box runs well behind. So a new
// score waits here until staff say the TVs have it (the Touchdown button), or until the hold is up.
// Meanwhile every screen keeps the score it had, and the button offers the touchdown by name.

const OFFER_MS = 2 * 60 * 1000; // how long a touchdown stays on the button
const EARLY_MS = 2 * 60 * 1000; // pressed before the feed had it: the score that follows is that one
const MAX_OFFERS = 4;
const SIDES = ['away', 'home'];

// What to shout for `n` new points; '' for scores that aren't worth every screen in the place.
export function bigWord(leagueKey, n) {
  if (leagueKey === 'nfl' || leagueKey === 'ncaaf') return n >= 6 && n <= 8 ? 'TOUCHDOWN' : '';
  if (leagueKey === 'nhl' || leagueKey === 'mls' || leagueKey === 'epl') return n === 1 ? 'GOAL' : '';
  return '';
}

const nameOf = (g, t) => (g.leagueKey.startsWith('ncaa') ? t.location : t.nick) || t.name || t.abbr;
const face = (g) => ({ away: g.away.score, home: g.home.score, state: g.state, statusText: g.statusText });
function show(g, f) {
  g.away.score = f.away;
  g.home.score = f.home;
  g.state = f.state;
  g.statusText = f.statusText;
}

/**
 * `holdMs()` is how long a score waits, `gameOf(id)` the game as the screens have it, and
 * `isShown(game)` whether the bar follows that game.
 * Emits 'shown' (game, offer) when a score has waited long enough and goes on the screens by itself.
 */
export class Moments extends EventEmitter {
  constructor({ holdMs, gameOf, isShown }) {
    super();
    Object.assign(this, { holdMs, gameOf, isShown });
    this.waiting = new Map(); // game id -> [{ ...face, timer, offer }], oldest first
    this.offers = [];
    this.earlyAt = 0;
  }

  // A game as the feed has it now. Returns it as the screens may have it.
  take(g, shown) {
    if (!shown || shown.state !== 'in' || g.state === 'pre') return g;
    const line = this.waiting.get(g.id) || [];
    const last = line.at(-1) || face(shown);
    const more = SIDES.map((side) => Number(g[side].score) - Number(last[side]));
    if (more.some((n) => n < 0)) {
      this.forget(g.id); // taken back: what was waiting never happened
      return g;
    }
    if (more.some((n) => n > 0)) {
      const i = more.findIndex((n) => bigWord(g.leagueKey, n));
      const offer = i < 0 ? null : this.offer(g, SIDES[i], bigWord(g.leagueKey, more[i]));
      if (offer?.word === 'TOUCHDOWN' && Date.now() - this.earlyAt < EARLY_MS && this.isShown(g)) {
        // Staff were first, and it has been played: nothing left to wait for.
        this.earlyAt = 0;
        this.forget(g.id);
        g.quiet = true;
        return g;
      }
      if (offer) this.offers.push(offer);
      const hold = this.holdMs();
      if (hold > 0) {
        const entry = { ...face(g), offer };
        entry.timer = setTimeout(() => this.release(g.id, entry), hold);
        entry.timer.unref?.();
        line.push(entry);
        this.waiting.set(g.id, line);
      } else if (offer) {
        setImmediate(() => this.emit('shown', this.gameOf(g.id), offer));
      }
    }
    if (line.length) show(g, face(shown));
    return g;
  }

  offer(g, side, word) {
    const at = Date.now();
    return {
      id: `${g.id}-${side}-${g[side].score}`, at, gameId: g.id, league: g.league, leagueKey: g.leagueKey, side, word,
      team: nameOf(g, g[side]), color: g[side].color,
      score: `${g.away.abbr} ${g.away.score}, ${g.home.abbr} ${g.home.score}`,
    };
  }

  // The scores up to and including `entry` go on the screens.
  release(gameId, entry, { quiet = false } = {}) {
    const line = this.waiting.get(gameId) || [];
    const at = line.indexOf(entry);
    if (at < 0) return;
    for (const e of line.splice(0, at + 1)) clearTimeout(e.timer);
    if (!line.length) this.waiting.delete(gameId);
    const g = this.gameOf(gameId);
    if (!g) return;
    show(g, entry);
    g.quiet = quiet;
    if (!quiet) this.emit('shown', g, entry.offer);
  }

  forget(gameId) {
    for (const e of this.waiting.get(gameId) || []) clearTimeout(e.timer);
    this.waiting.delete(gameId);
    this.offers = this.offers.filter((o) => o.gameId !== gameId);
  }

  // What the button offers now. `order`: ids of the games the bar shows, the most important first.
  current(order) {
    this.offers = this.offers.filter((o) => Date.now() - o.at < OFFER_MS);
    const rank = (o) => order.indexOf(o.gameId);
    return this.offers.filter((o) => rank(o) >= 0).sort((a, b) => rank(a) - rank(b) || b.at - a.at).slice(0, MAX_OFFERS);
  }

  // Staff pressed it and it is playing. `quiet`: it covers the score screens too, so they only
  // change their number.
  played(offer, { quiet }) {
    if (!offer) {
      if (!this.waiting.size) this.earlyAt = Date.now();
      return;
    }
    this.offers = this.offers.filter((o) => o !== offer);
    const entry = (this.waiting.get(offer.gameId) || []).find((e) => e.offer === offer);
    if (entry) this.release(offer.gameId, entry, { quiet });
  }
}
