import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Moments, bigWord } from '../server/moments.js';

const game = (home, away, over = {}) => ({
  id: 'g1', league: 'NFL', leagueKey: 'nfl', state: 'in', statusText: `${home}-${away}`,
  home: { abbr: 'SF', nick: '49ers', name: 'San Francisco 49ers', color: '#aa0000', score: home },
  away: { abbr: 'DAL', nick: 'Cowboys', name: 'Dallas Cowboys', color: '#003594', score: away },
  ...over,
});

function setup({ hold = 60000, shown = true } = {}) {
  const games = new Map();
  const events = [];
  const m = new Moments({ holdMs: () => hold, gameOf: (id) => games.get(id), isShown: () => shown });
  m.on('shown', (g, offer) => events.push([g.home.score, g.away.score, offer?.word]));
  const feed = (g) => { games.set(g.id, m.take(g, games.get(g.id))); return games.get(g.id); };
  const score = () => [games.get('g1').home.score, games.get('g1').away.score];
  return { m, feed, score, events, offers: () => m.current(['g1']) };
}

test('what is worth every screen', () => {
  assert.equal(bigWord('nfl', 7), 'TOUCHDOWN');
  assert.equal(bigWord('ncaaf', 6), 'TOUCHDOWN');
  assert.equal(bigWord('nfl', 3), '');
  assert.equal(bigWord('nhl', 1), 'GOAL');
  assert.equal(bigWord('nba', 7), '');
});

test('a touchdown waits for the button, then shows without its own animation', () => {
  const { m, feed, score, offers, events } = setup();
  feed(game(0, 0));
  feed(game(6, 0));
  assert.deepEqual(score(), [0, 0]);
  assert.equal(offers()[0].team, '49ers');
  assert.equal(offers()[0].score, 'DAL 0, SF 6');
  feed(game(7, 0)); // the kick comes with the next look at the feed
  assert.deepEqual(score(), [0, 0]);
  m.played(offers()[0], { quiet: true });
  assert.deepEqual(score(), [6, 0]);
  assert.deepEqual(offers(), []);
  assert.deepEqual(events, []);
  assert.equal(feed(game(7, 0)).home.score, 6); // the kick still waits its own turn
  m.forget('g1');
});

test('nobody presses: it shows by itself, animation and all, and can still be played', async () => {
  const { feed, score, events, offers } = setup({ hold: 40 });
  feed(game(0, 0));
  feed(game(0, 7));
  await new Promise((r) => setTimeout(r, 80));
  assert.deepEqual(score(), [0, 7]);
  assert.deepEqual(events, [[0, 7, 'TOUCHDOWN']]);
  assert.equal(offers().length, 1);
});

test('a score taken back is never shown', () => {
  const { feed, score, offers } = setup();
  feed(game(0, 0));
  feed(game(6, 0));
  feed(game(0, 0));
  assert.deepEqual(score(), [0, 0]);
  assert.deepEqual(offers(), []);
});

test('pressed before the feed had it: the score that follows shows at once, quietly', () => {
  const { m, feed, score, offers } = setup();
  feed(game(0, 0));
  m.played(null, { quiet: true });
  assert.equal(feed(game(6, 0)).quiet, true);
  assert.deepEqual(score(), [6, 0]);
  assert.deepEqual(offers(), []);
  assert.equal(feed(game(6, 6)).away.score, 0); // only the first one
  m.forget('g1');
});

test('an early press leaves games the bar does not follow alone', () => {
  const { m, feed, score } = setup({ shown: false });
  feed(game(0, 0));
  m.played(null, { quiet: true });
  feed(game(6, 0));
  assert.deepEqual(score(), [0, 0]);
  m.forget('g1');
});

test('a hold of 0 changes nothing about when scores show', async () => {
  const { feed, score, events } = setup({ hold: 0 });
  feed(game(0, 0));
  feed(game(6, 0));
  assert.deepEqual(score(), [6, 0]);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(events, [[6, 0, 'TOUCHDOWN']]);
});

test('a field goal waits too, but is not offered', () => {
  const { m, feed, score, offers } = setup();
  feed(game(0, 0));
  feed(game(3, 0));
  assert.deepEqual(score(), [0, 0]);
  assert.deepEqual(offers(), []);
  m.forget('g1');
});

test('the end of the game waits behind a held score', () => {
  const { m, feed } = setup();
  feed(game(0, 0));
  feed(game(6, 0));
  assert.equal(feed(game(6, 0, { state: 'post', statusText: 'Final' })).state, 'in');
  m.forget('g1');
});
