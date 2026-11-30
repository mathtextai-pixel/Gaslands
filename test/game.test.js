const test = require('node:test');
const assert = require('node:assert');
const game = require('../game');
const rules = require('../rules');

function setupGame(track = 'oval', players = 2) {
  let s = game.newGame();
  for (let i = 0; i < players; i++) s = game.apply(s, { type: 'addPlayer', name: `P${i + 1}` });
  for (const p of s.players) s = game.apply(s, { type: 'introTeam', playerId: p.id });
  s = game.apply(s, { type: 'settings', patch: { track } });
  return s;
}

const pickOne = (list) => list[Math.floor(Math.random() * list.length)];

// Play whatever is being asked, at random, until the game ends.
function step(s) {
  const v = game.view(s);
  const t = s.queue[0];
  if (t) {
    if (t.t === 'ack') return game.apply(s, { type: 'ack' });
    if (t.t === 'roll') return game.apply(s, { type: 'roll' });
    const n = t.multi ? Math.floor(Math.random() * (t.options.length + 1)) : 1;
    return game.apply(s, { type: 'pick', choices: t.options.slice(0, n).map((o) => o.id) });
  }
  const a = s.act;
  const others = s.cars.filter((c) => !c.wrecked && c.id !== a.carId);
  switch (a.step) {
    case 'car': return game.apply(s, { type: 'pickCar', carId: pickOne(v.eligible) });
    case 'maneuver': return game.apply(s, { type: 'pickTemplate', template: pickOne(v.templates).key });
    case 'skid': return game.apply(s, { type: 'rollSkid', count: Math.floor(Math.random() * 6) });
    case 'shift': {
      const c = s.cars.find((x) => x.id === a.carId);
      if (!a.pushed && Math.random() < 0.2 && !a.dice.some((d) => d.spent || d.cancelled)) {
        const idx = a.dice.map((d, i) => (d.free ? -1 : i)).filter((i) => i >= 0);
        if (idx.length) return game.apply(s, { type: 'pushIt', dice: idx });
      }
      if (v.shifts && Math.random() < 0.8) {
        const bad = a.dice.findIndex((d) => d.face !== 'shift' && !d.cancelled);
        if (bad >= 0 && Math.random() < 0.5) return game.apply(s, { type: 'spendShift', use: 'cancel', die: bad });
        if (c.gear < c.maxGear) return game.apply(s, { type: 'spendShift', use: 'up' });
        if (c.hazards) return game.apply(s, { type: 'spendShift', use: 'token' });
      }
      return game.apply(s, { type: 'lockDice' });
    }
    case 'move': {
      const r = Math.random();
      if (r < 0.15 && others.length) {
        return game.apply(s, { type: 'collide', carId: a.carId, target: pickOne(others).id, kind: pickOne(['head', 'tbone', 'tailgate']) });
      }
      if (r < 0.25) return game.apply(s, { type: 'collide', carId: a.carId, target: 'obstacle', weight: pickOne(['light', 'middle', 'heavy']) });
      if (r < 0.5 && v.nextGate) return game.apply(s, { type: 'passGate', carId: a.carId });
      return game.apply(s, { type: 'moveDone' });
    }
    case 'attack': {
      const w = v.weapons.filter((x) => x.ok);
      if (w.length && Math.random() < 0.7) {
        return game.apply(s, { type: 'attack', weaponId: pickOne(w).id, targetId: pickOne(v.targets), cover: Math.random() < 0.3 });
      }
      return game.apply(s, { type: 'endAttack' });
    }
    default: throw new Error(`stuck on step ${a.step}`);
  }
}

for (const track of Object.keys(rules.tracks)) {
  for (const players of [1, 2, 4]) {
    test(`random games finish on ${track} with ${players} player(s)`, () => {
      for (let g = 0; g < 40; g++) {
        let s = game.apply(setupGame(track, players), { type: 'start' });
        if (g % 2) s.settings.respawn = false;
        let n = 0;
        while (s.phase === 'play') {
          s = step(s);
          for (const c of s.cars) {
            assert.ok(c.gear >= 1 && c.gear <= c.maxGear, 'gear in range');
            assert.ok(c.hazards >= 0 && c.hull >= 0 || s.queue.length || s.collision, 'no negative stats at rest');
          }
          assert.ok(game.view(s).headline !== '' || s.phase !== 'play', 'always something to do');
          if (++n > 20000) { s = game.apply(s, { type: 'endGame' }); break; }
        }
        assert.ok(n > 5);
      }
    });
  }
}

test('template grid matches the errata table', () => {
  const allowed = (g) => Object.keys(rules.templates).filter((k) => rules.templates[k].gears[g - 1] !== null).sort();
  assert.deepStrictEqual(allowed(6), ['long']);
  assert.deepStrictEqual(allowed(5), ['gentle', 'long', 'swerve']);
  assert.deepStrictEqual(allowed(1), ['gentle', 'hairpin', 'hard', 'medium', 'short', 'turn']);
  assert.strictEqual(rules.templates.veer.gears[3], 'hazard');
});

test('a gear change costs a hazard token, and six tokens wipe the car out', () => {
  let s = game.apply(setupGame('pit', 1), { type: 'start' });
  s = game.apply(s, { type: 'ack' });
  if (s.act.step === 'car') s = game.apply(s, { type: 'pickCar', carId: s.cars[0].id });
  const id = s.act.carId;
  const me = (st) => st.cars.find((c) => c.id === id);
  s = game.apply(s, { type: 'pickTemplate', template: 'medium' }); // trivial in gear 1: free Shift
  s = game.apply(s, { type: 'rollSkid', count: 0 });
  assert.strictEqual(game.view(s).shifts, 1);
  s = game.apply(s, { type: 'spendShift', use: 'up' });
  assert.strictEqual(me(s).gear, 2);
  assert.strictEqual(me(s).hazards, 1);
  s = game.apply(s, { type: 'lockDice' });
  for (let i = 0; i < 5; i++) s = game.apply(s, { type: 'adjust', carId: id, field: 'hazards', delta: 1 });
  s = game.apply(s, { type: 'moveDone' });
  assert.strictEqual(s.queue[0].purpose, 'flip'); // attack step skipped: nobody to shoot
  s = game.apply(s, { type: 'roll', values: [1] }); // 1 < gear 2: flips
  assert.strictEqual(me(s).hull, me(s).maxHull - (me(s).type === 'buggy' ? 0 : 2));
  s = game.apply(s, { type: 'ack' });
  s = game.apply(s, { type: 'ack' });
  assert.strictEqual(me(s).gear, 1);
  assert.strictEqual(me(s).hazards, 0);
  assert.ok(me(s).activated);
});

test('smash dice follow collision type and weight', () => {
  const car = { id: 'a', gear: 3, weight: 'middle', upgrades: [] };
  const buggy = { id: 'b', gear: 2, weight: 'light', upgrades: [] };
  assert.strictEqual(game.smashDice({ a: 'a', kind: 'head' }, car, buggy), 3 + 2 + 2);
  assert.strictEqual(game.smashDice({ a: 'a', kind: 'head' }, buggy, car), 3 + 2 - 1);
  assert.strictEqual(game.smashDice({ a: 'a', kind: 'tbone' }, car, buggy), 3 + 2);
  assert.strictEqual(game.smashDice({ a: 'a', kind: 'tailgate' }, car, buggy), 1 + 2);
});

test('weapons stay locked in a race until gate 1', () => {
  let s = game.apply(setupGame('oval', 2), { type: 'start' });
  s = game.apply(s, { type: 'ack' });
  if (s.act.step === 'car') s = game.apply(s, { type: 'pickCar', carId: game.view(s).eligible[0] });
  const id = s.act.carId;
  s = game.apply(s, { type: 'pickTemplate', template: 'hairpin' });
  s = game.apply(s, { type: 'rollSkid', count: 0 });
  s = game.apply(s, { type: 'moveDone' });
  assert.notStrictEqual(s.act.carId, id); // skipped straight past the attack step
});
