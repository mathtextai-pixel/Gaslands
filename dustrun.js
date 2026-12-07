// Dust Run — an original card-driven racing game for 2–4 players.
//
// Everyone has three racers parked in their pit. On your turn you draw a card
// and move one racer. Land exactly on a rival and they are bumped back to the
// pit. Get all three racers around the loop and up your private home lane.
//
// Pure functions, same shape as game.js: apply(state, action) -> new state.

const LOOP = 40;           // spaces on the shared loop
const LANE = 4;            // spaces in each home lane
const FINISH = LOOP + LANE; // a racer's "steps" run -1 (pit), 0..39 loop, 40..43 lane, 44 home
const RACERS = 3;
const COLORS = ['#e4572e', '#2e86de', '#3fa34d', '#f2b134'];

const clone = (o) => JSON.parse(JSON.stringify(o));
const fail = (msg) => { throw new Error(msg); };

function makeDeck() {
  const cards = [];
  const add = (n, card) => { for (let i = 0; i < n; i++) cards.push({ ...card }); };
  add(5, { kind: 'move', n: 1, name: '1' });
  add(4, { kind: 'move', n: 2, name: '2' });
  add(4, { kind: 'move', n: 3, name: '3' });
  add(4, { kind: 'move', n: 4, name: '4' });
  add(4, { kind: 'move', n: 5, name: '5' });
  add(4, { kind: 'move', n: 6, name: '6' });
  add(2, { kind: 'move', n: 8, name: 'Nitro' });
  add(3, { kind: 'back', n: 3, name: 'Back 3' });
  add(2, { kind: 'again', n: 0, name: 'Draw again' });
  return shuffle(cards);
}

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function newGame() {
  return {
    v: 0, game: 'dustrun', phase: 'setup', players: [], racers: [], turn: 0,
    deck: [], discard: [], card: null, moves: [], log: [], winner: null, nextId: 1,
  };
}

const say = (s, text) => { s.log.push(text); if (s.log.length > 60) s.log.shift(); };
const entryOf = (s, playerIndex) => Math.floor((playerIndex * LOOP) / s.players.length);
const playerIndex = (s, id) => s.players.findIndex((p) => p.id === id);
const pname = (s, id) => s.players[playerIndex(s, id)].name;

// Which loop space (0..39) a racer is on, or null if in the pit / lane / home.
function loopSpace(s, r) {
  if (r.steps < 0 || r.steps >= LOOP) return null;
  return (entryOf(s, playerIndex(s, r.playerId)) + r.steps) % LOOP;
}

function legalMoves(s) {
  const me = s.players[s.turn];
  const card = s.card;
  const mine = s.racers.filter((r) => r.playerId === me.id);
  const out = [];
  for (const r of mine) {
    let to = null;
    if (card.kind === 'move') {
      if (r.steps < 0) to = card.n === 1 || card.n === 6 ? 0 : null; // only a 1 or a 6 launches
      else to = r.steps + card.n;
    } else if (card.kind === 'back') {
      to = r.steps >= 3 && r.steps < LOOP ? r.steps - 3 : null;
    }
    if (to === null || to > FINISH) continue;
    if (to < FINISH && mine.some((o) => o.id !== r.id && o.steps === to)) continue;
    let bump = null;
    if (to < LOOP) {
      const space = (entryOf(s, playerIndex(s, me.id)) + to) % LOOP;
      bump = s.racers.find((o) => o.playerId !== me.id && loopSpace(s, o) === space) || null;
    }
    out.push({ racerId: r.id, to, bump: bump && bump.id, launch: r.steps < 0 });
  }
  return out;
}

function draw(s) {
  if (!s.deck.length) {
    s.deck = shuffle(s.discard.splice(0));
    say(s, 'The deck is shuffled.');
  }
  s.card = s.deck.pop();
  s.moves = s.card.kind === 'again' ? [] : legalMoves(s);
  const who = s.players[s.turn].name;
  say(s, `${who} draws ${s.card.name}.`);
}

function endTurn(s, again) {
  if (s.card) s.discard.push(s.card);
  s.card = null;
  s.moves = [];
  if (!again) s.turn = (s.turn + 1) % s.players.length;
}

const setup = {
  addPlayer(s, a) {
    if (s.players.length >= 4) fail('Four players is the limit.');
    const used = new Set(s.players.map((p) => p.color));
    const color = COLORS.find((c) => !used.has(c));
    const name = String(a.name || '').trim().slice(0, 16) || `Player ${s.players.length + 1}`;
    s.players.push({ id: `p${s.nextId++}`, name, color });
  },
  removePlayer(s, a) {
    s.players = s.players.filter((p) => p.id !== a.playerId);
  },
  renamePlayer(s, a) {
    const p = s.players.find((x) => x.id === a.playerId) || fail('No such player.');
    p.name = String(a.name || '').trim().slice(0, 16) || p.name;
  },
  start(s) {
    if (s.players.length < 2) fail('You need at least two players.');
    s.phase = 'play';
    s.racers = [];
    for (const p of s.players) {
      for (let i = 0; i < RACERS; i++) s.racers.push({ id: `${p.id}r${i + 1}`, playerId: p.id, n: i + 1, steps: -1 });
    }
    s.deck = makeDeck();
    s.discard = [];
    s.card = null;
    s.moves = [];
    s.turn = Math.floor(Math.random() * s.players.length);
    s.winner = null;
    s.log = [];
    say(s, `${s.players[s.turn].name} goes first.`);
  },
};

const play = {
  draw(s) {
    if (s.card) fail('Finish this card first.');
    draw(s);
  },
  move(s, a) {
    if (!s.card) fail('Draw a card first.');
    const m = s.moves.find((x) => x.racerId === a.racerId) || fail('That racer cannot move.');
    const me = s.players[s.turn];
    const r = s.racers.find((x) => x.id === m.racerId);
    r.steps = m.to;
    const n = r.n;
    if (m.bump) {
      const b = s.racers.find((x) => x.id === m.bump);
      b.steps = -1;
      say(s, `${me.name}'s racer ${n} bumps ${pname(s, b.playerId)}'s racer ${b.n} back to the pit!`);
    } else if (m.launch) {
      say(s, `${me.name} launches racer ${n}.`);
    } else if (m.to === FINISH) {
      say(s, `${me.name}'s racer ${n} is home!`);
    } else {
      say(s, `${me.name} moves racer ${n}.`);
    }
    if (s.racers.filter((x) => x.playerId === me.id).every((x) => x.steps === FINISH)) {
      s.phase = 'over';
      s.winner = me.id;
      s.discard.push(s.card);
      s.card = null;
      s.moves = [];
      say(s, `${me.name} wins!`);
      return;
    }
    endTurn(s, s.card.kind === 'move' && s.card.n === 6);
  },
  pass(s) {
    if (!s.card) fail('Draw a card first.');
    if (s.moves.length) fail('You have a move to make.');
    const again = s.card.kind === 'again' || (s.card.kind === 'move' && s.card.n === 6);
    if (s.card.kind !== 'again') say(s, `${s.players[s.turn].name} has no move.`);
    endTurn(s, again);
  },
};

const anytime = {
  endGame(s) {
    s.phase = 'setup';
    s.racers = [];
    s.card = null;
    s.moves = [];
    s.winner = null;
  },
  wipe(s) {
    Object.assign(s, newGame(), { v: s.v });
  },
};

function apply(prev, action) {
  if (!action || typeof action.type !== 'string') fail('Bad action.');
  const s = clone(prev);
  const table = anytime[action.type] ? anytime : s.phase === 'setup' ? setup : s.phase === 'play' ? play : {};
  const handler = Object.prototype.hasOwnProperty.call(table, action.type) && table[action.type];
  if (!handler) fail(s.phase === 'over' ? 'The game is over.' : 'You cannot do that right now.');
  handler(s, action);
  return s;
}

function view(s) {
  const v = { actor: null, kind: s.phase, headline: '', canDraw: false, canPass: false };
  if (s.phase === 'setup') { v.headline = 'Add the players'; return v; }
  if (s.phase === 'over') {
    const w = s.players.find((p) => p.id === s.winner);
    v.actor = s.winner;
    v.headline = `${w.name} wins!`;
    return v;
  }
  const me = s.players[s.turn];
  v.actor = me.id;
  if (!s.card) { v.canDraw = true; v.headline = `${me.name}: draw a card`; }
  else if (s.moves.length) v.headline = `${me.name}: pick a racer to move`;
  else { v.canPass = true; v.headline = s.card.kind === 'again' ? `${me.name}: draw again` : `${me.name}: no move`; }
  return v;
}

module.exports = { newGame, apply, view, LOOP, LANE, FINISH, RACERS, COLORS, entryOf };
