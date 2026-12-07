const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { build, out } = require('../scripts/build-site');

test('docs/ matches the sources (run npm run build:site after changes)', () => {
  for (const [name, body] of Object.entries(build())) {
    const file = path.join(out, name);
    assert.ok(fs.existsSync(file), `docs/${name} is missing`);
    assert.strictEqual(fs.readFileSync(file, 'utf8'), body, `docs/${name} is out of date`);
  }
});

test('the bundled engine runs and plays a turn', () => {
  const window = {};
  new Function('window', build()['engine.js'])(window);
  const { game } = window.GaslandsEngine;
  let s = game.newGame();
  s = game.apply(s, { type: 'addPlayer', name: 'Dad' });
  s = game.apply(s, { type: 'introTeam', playerId: s.players[0].id });
  s = game.apply(s, { type: 'settings', patch: { track: 'table' } });
  s = game.apply(s, { type: 'start' });
  assert.strictEqual(s.phase, 'play');
});
