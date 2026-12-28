import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { chooseWall, listWalls, playEverywhere, wallsWithChoice } from '../server/everywhere.js';

test('it plays on the chosen walls, or on all when none is chosen', async () => {
  const asked = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      if (req.method === 'POST') asked.push(JSON.parse(body));
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(req.url === '/api/canvases' ? { canvases: [{ id: 'canvas-1', name: 'Inside bar', gpu: 'x' }, { id: 'canvas-2', name: '' }] } : { started: true }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const mosaic = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.deepEqual(await listWalls(mosaic), [{ id: 'canvas-1', name: 'Inside bar' }, { id: 'canvas-2', name: 'canvas-2' }]);
    await playEverywhere(mosaic, { word: 'GOAL' }, ['canvas-1']);
    await playEverywhere(mosaic, { word: 'GOAL' }, []);
    assert.deepEqual(asked, [{ word: 'GOAL', canvases: ['canvas-1'] }, { word: 'GOAL' }]);
  } finally {
    server.close();
  }
  await assert.rejects(() => listWalls(mosaic), /doesn't answer/);
});

test('walls are switched one by one, and one always stays on', () => {
  const walls = [{ id: 'a', name: 'Inside bar' }, { id: 'b', name: 'Window' }];
  const on = (chosen) => wallsWithChoice(walls, chosen).filter((w) => w.on).map((w) => w.id);
  assert.deepEqual(on([]), ['a', 'b']);
  assert.deepEqual(chooseWall(wallsWithChoice(walls, []), 'b', false), ['a']);
  assert.deepEqual(on(['a']), ['a']);
  assert.throws(() => chooseWall(wallsWithChoice(walls, ['a']), 'a', false), /one wall at least/);
  assert.deepEqual(chooseWall(wallsWithChoice(walls, ['a']), 'b', true), []);
  assert.throws(() => chooseWall(wallsWithChoice(walls, []), 'x', false), /no such wall/);
  // a wall that was deleted in Mosaic can still be taken off
  assert.deepEqual(on(['gone']), ['gone']);
  assert.deepEqual(chooseWall(wallsWithChoice(walls, ['a', 'gone']), 'gone', false), ['a']);
});
