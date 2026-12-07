const test = require('node:test');
const assert = require('node:assert');
const g = require('../dustrun');

function started(n = 2) {
  let s = g.newGame();
  for (let i = 0; i < n; i++) s = g.apply(s, { type: 'addPlayer', name: `P${i + 1}` });
  return g.apply(s, { type: 'start' });
}

function step(s) {
  const v = g.view(s);
  if (v.canDraw) return g.apply(s, { type: 'draw' });
  if (v.canPass) return g.apply(s, { type: 'pass' });
  const m = s.moves[Math.floor(Math.random() * s.moves.length)];
  return g.apply(s, { type: 'move', racerId: m.racerId });
}

test('random games always finish, with sane positions', () => {
  for (const n of [2, 3, 4]) {
    for (let game = 0; game < 40; game++) {
      let s = started(n);
      let count = 0;
      while (s.phase === 'play') {
        s = step(s);
        for (const r of s.racers) assert.ok(r.steps >= -1 && r.steps <= g.FINISH);
        for (const p of s.players) {
          const on = s.racers.filter((r) => r.playerId === p.id && r.steps >= 0 && r.steps < g.FINISH).map((r) => r.steps);
          assert.strictEqual(new Set(on).size, on.length, 'own racers never share a space');
        }
        assert.ok(++count < 5000, 'game ends');
      }
      assert.strictEqual(s.phase, 'over');
    }
  }
});

test('only a 1 or a 6 launches a racer', () => {
  let s = started(2);
  s.card = { kind: 'move', n: 3, name: '3' };
  assert.strictEqual(s.moves.length, 0);
  s.card = { kind: 'move', n: 6, name: '6' };
  s = g.apply({ ...s, deck: [{ kind: 'move', n: 6, name: '6' }], card: null }, { type: 'draw' });
  assert.ok(s.moves.length >= 1 && s.moves.every((m) => m.launch));
});

test('landing on a rival bumps them to the pit', () => {
  let s = started(2);
  s.turn = 0;
  const [a, b] = s.players;
  const mine = s.racers.find((r) => r.playerId === a.id);
  const theirs = s.racers.find((r) => r.playerId === b.id);
  mine.steps = 15;
  theirs.steps = 15 - 20 + 40 - 0; // their entry is 20 along; space (20+x)%40 === 15+0
  theirs.steps = 35; // (20+35)%40 = 15
  s.deck = [{ kind: 'move', n: 4, name: '4' }];
  mine.steps = 11; // 11+4 = 15
  s = g.apply(s, { type: 'draw' });
  s = g.apply(s, { type: 'move', racerId: mine.id });
  assert.strictEqual(s.racers.find((r) => r.id === theirs.id).steps, -1);
  assert.strictEqual(s.racers.find((r) => r.id === mine.id).steps, 15);
});

test('you cannot overshoot home, and a six gives another turn', () => {
  let s = started(2);
  s.turn = 0;
  const me = s.players[0];
  s.racers.filter((r) => r.playerId === me.id).forEach((r, i) => { r.steps = [43, -1, -1][i]; });
  s.deck = [{ kind: 'move', n: 5, name: '5' }];
  s = g.apply(s, { type: 'draw' });
  assert.strictEqual(s.moves.length, 0);
  s = g.apply(s, { type: 'pass' });
  assert.strictEqual(s.turn, 1);
  s.turn = 0;
  s.deck = [{ kind: 'move', n: 6, name: '6' }];
  s = g.apply(s, { type: 'draw' });
  s = g.apply(s, { type: 'move', racerId: s.moves[0].racerId });
  assert.strictEqual(s.turn, 0);
});
