// The turn engine. Pure functions: apply(state, action) returns a new state or
// throws an Error whose message is safe to show to a player.
//
// Two things drive what the players are asked next:
//   state.queue  — interruptions that must be dealt with first (dice to roll,
//                  a choice to make, something to do on the table)
//   state.act    — the current vehicle's activation and which step it is on

const rules = require('./rules');
const L = rules.limits;

const clone = (o) => JSON.parse(JSON.stringify(o));
const fail = (msg) => { throw new Error(msg); };
const d6 = () => 1 + Math.floor(Math.random() * 6);
const skidDie = () => rules.skidFaces[Math.floor(Math.random() * 6)];
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const plural = (n, word) => `${n} ${n === 1 ? word : word.endsWith('die') ? `${word.slice(0, -3)}dice` : `${word}s`}`;

const COLORS = ['#e4572e', '#2e86de', '#3fa34d', '#f2b134', '#9b5de5', '#16a3a3'];

function newGame() {
  return {
    v: 0,
    phase: 'setup', // setup | play | over
    settings: {
      tvInches: 40,
      gateMm: 170,      // gate width; should match your Long Straight template
      gates: 4,         // tabletop races: how many gates, the last one being the finish
      dice: 'app',      // app | real
      track: 'oval',
      seed: 1,
      respawn: true,    // house rule: free respawn in a race
    },
    players: [],
    cars: [],
    round: 0,
    gearPhase: 0,
    pole: 0,
    turn: 0,
    act: null,
    queue: [],
    lastRoll: null,
    log: [],
    winner: null,
    nextId: 1,
  };
}

// --- Lookups ---------------------------------------------------------------

// Tabletop races have no drawn track: the number of gates comes from the settings,
// and the last gate is the finish.
function track(s) {
  const t = rules.tracks[s.settings.track] || rules.tracks.oval;
  if (!t.tabletop || t.scenario !== 'race') return t;
  const n = s.settings.gates || 4;
  return { ...t, gates: Array.from({ length: n }, (_, i) => ({ finish: i === n - 1 })) };
}
const isRace = (s) => track(s).scenario === 'race';
const car = (s, id) => s.cars.find((c) => c.id === id) || fail('That vehicle is not in the game.');
const player = (s, id) => s.players.find((p) => p.id === id) || fail('That player is not in the game.');
const owner = (s, c) => player(s, c.playerId);
const inPlay = (s, playerId) => s.cars.filter((c) => !c.wrecked && (playerId == null || c.playerId === playerId));
const say = (s, text) => { s.log.push(text); if (s.log.length > 80) s.log.shift(); };

function eligible(s, playerId) {
  return s.cars.filter((c) => c.playerId === playerId && !c.wrecked && !c.activated && c.gear >= s.gearPhase);
}

function templateIcon(c, key, gear) {
  const t = rules.templates[key];
  if (!t) return null;
  const icon = t.gears[gear - 1];
  if (icon === null || icon === undefined) {
    return key === 'long' && rules.vehicles[c.type].fullThrottle ? '' : null;
  }
  return icon;
}

function allowedTemplates(c) {
  return Object.keys(rules.templates)
    .map((key) => ({ key, name: rules.templates[key].name, icon: templateIcon(c, key, c.gear) }))
    .filter((t) => t.icon !== null);
}

function addHazards(c, n) {
  if (n > 0 && !c.wrecked) c.hazards += n;
}

function weightMod(mine, theirs) {
  const diff = rules.weights[mine] - rules.weights[theirs];
  return diff > 0 ? diff * 2 : diff; // +2 per class heavier, -1 per class lighter
}

const enemies = (s, c) => inPlay(s).filter((x) => x.playerId !== c.playerId);

function ammoLeft(c) {
  return c.weapons.reduce((n, w) => n + (rules.weapons[w.key].ammo ? w.ammo : 0), 0);
}

// --- Setup -----------------------------------------------------------------

function buildCar(s, a, existing) {
  const type = rules.vehicles[a.vehicle] || fail('Pick a vehicle type.');
  const weaponKeys = (a.weapons || []).filter((k) => rules.weapons[k] && !rules.weapons[k].builtin);
  const upgradeKeys = (a.upgrades || []).filter((k) => rules.upgrades[k]);
  const slots = weaponKeys.reduce((n, k) => n + rules.weapons[k].slots, 0)
    + upgradeKeys.reduce((n, k) => n + rules.upgrades[k].slots, 0);
  if (slots > type.slots) fail(`A ${type.name} has ${plural(type.slots, 'build slot')}; that loadout needs ${slots}.`);
  const hull = type.hull + upgradeKeys.reduce((n, k) => n + (rules.upgrades[k].hull || 0), 0);
  const cost = type.cost + weaponKeys.reduce((n, k) => n + rules.weapons[k].cost, 0)
    + upgradeKeys.reduce((n, k) => n + rules.upgrades[k].cost, 0);
  const name = String(a.name || '').trim().slice(0, 24) || `${player(s, a.playerId).name}'s ${type.name}`.slice(0, 24);
  return {
    id: existing ? existing.id : `c${s.nextId++}`,
    playerId: a.playerId,
    name,
    type: a.vehicle,
    weight: type.weight,
    maxHull: hull,
    hull,
    handling: type.handling,
    maxGear: type.maxGear,
    crew: type.crew,
    cost,
    upgrades: upgradeKeys,
    weapons: [{ id: 'handgun', key: 'handgun', ammo: 0 }].concat(
      weaponKeys.map((key, i) => ({ id: `w${i}`, key, ammo: rules.weapons[key].ammo })),
    ),
    gear: 1,
    hazards: 0,
    gate: 0,
    wrecked: false,
    activated: false,
    onFire: false,
  };
}

function resetCar(c) {
  c.hull = c.maxHull;
  c.gear = 1;
  c.hazards = 0;
  c.gate = 0;
  c.wrecked = false;
  c.activated = false;
  c.onFire = false;
  for (const w of c.weapons) w.ammo = rules.weapons[w.key].ammo;
}

const setup = {
  addPlayer(s, a) {
    if (s.players.length >= 6) fail('Six players is the limit.');
    const name = String(a.name || '').trim().slice(0, 16) || `Player ${s.players.length + 1}`;
    const used = new Set(s.players.map((p) => p.color));
    const color = COLORS.find((c) => !used.has(c)) || COLORS[0];
    s.players.push({ id: `p${s.nextId++}`, name, color });
  },
  editPlayer(s, a) {
    const p = player(s, a.playerId);
    if (a.name != null) p.name = String(a.name).trim().slice(0, 16) || p.name;
    if (a.color && COLORS.includes(a.color)) p.color = a.color;
  },
  removePlayer(s, a) {
    player(s, a.playerId);
    s.players = s.players.filter((p) => p.id !== a.playerId);
    s.cars = s.cars.filter((c) => c.playerId !== a.playerId);
  },
  saveCar(s, a) {
    player(s, a.playerId);
    if (a.carId) {
      const i = s.cars.findIndex((c) => c.id === a.carId);
      if (i < 0) fail('That vehicle is not in the game.');
      s.cars[i] = buildCar(s, a, s.cars[i]);
    } else {
      if (s.cars.filter((c) => c.playerId === a.playerId).length >= 6) fail('Six vehicles each is plenty.');
      s.cars.push(buildCar(s, a));
    }
  },
  removeCar(s, a) {
    s.cars = s.cars.filter((c) => c.id !== a.carId);
  },
  // The rulebook's starter line-up: a Car and a Buggy, each with a machine gun.
  introTeam(s, a) {
    player(s, a.playerId);
    s.cars = s.cars.filter((c) => c.playerId !== a.playerId);
    s.cars.push(buildCar(s, { playerId: a.playerId, vehicle: 'car', weapons: ['machineGun'] }));
    s.cars.push(buildCar(s, { playerId: a.playerId, vehicle: 'buggy', weapons: ['machineGun'] }));
  },
  settings(s, a) {
    const p = a.patch || {};
    if (p.tvInches != null) s.settings.tvInches = clamp(Number(p.tvInches) || 40, 10, 120);
    if (p.gates != null) s.settings.gates = clamp(Math.round(Number(p.gates)) || 4, 2, 8);
    if (p.gateMm != null) s.settings.gateMm = clamp(Math.round(Number(p.gateMm)) || 170, 80, 300);
    if (p.dice === 'app' || p.dice === 'real') s.settings.dice = p.dice;
    if (p.track && rules.tracks[p.track]) s.settings.track = p.track;
    if (p.seed != null) s.settings.seed = Math.floor(Number(p.seed)) || 1;
    if (p.respawn != null) s.settings.respawn = !!p.respawn;
  },
  start(s) {
    if (!s.players.length) fail('Add at least one player.');
    for (const p of s.players) {
      if (!s.cars.some((c) => c.playerId === p.id)) fail(`${p.name} needs at least one vehicle.`);
    }
    s.cars.forEach(resetCar);
    s.phase = 'play';
    s.round = 1;
    s.gearPhase = 1;
    s.pole = Math.floor(Math.random() * s.players.length);
    s.turn = s.pole;
    s.act = null;
    s.queue = [];
    s.winner = null;
    s.lastRoll = null;
    s.log = [];
    say(s, `${s.players[s.pole].name} won the roll-off and has pole position.`);
    const where = isRace(s)
      ? 'Line the cars up behind the start line, pole position first, front row first, with no cars touching.'
      : track(s).tabletop
        ? 'Each player places their vehicles touching their own table edge, one at a time, pole position first.'
        : 'Place the cars at the start markers around the edge, pole position first.';
    s.queue.push({
      t: 'ack', actor: null, purpose: 'note',
      title: 'Set up the table',
      help: `${where} Every vehicle starts in gear 1. ${s.players[s.pole].name} has pole position and goes first.`,
    });
  },
};

// --- Play: turn order ------------------------------------------------------

function startActivation(s, c) {
  s.lastRoll = null;
  s.act = {
    carId: c.id, step: 'maneuver', template: null, icon: '', dice: [], pushed: false,
    shots: c.crew, fired: [], hazardsGained: 0, collided: false,
  };
  if (c.onFire) {
    if (c.hazards === 0) {
      c.onFire = false;
      say(s, `${c.name} is no longer on fire.`);
    } else {
      c.hull -= 1;
      say(s, `${c.name} is on fire and loses 1 hull.`);
    }
  }
}

function endGearPhase(s) {
  for (const c of s.cars) c.activated = false;
  const n = s.players.length;

  if (isRace(s) && s.settings.respawn) {
    for (const p of s.players) {
      if (inPlay(s, p.id).length) continue;
      const c = s.cars.find((x) => x.playerId === p.id && x.wrecked);
      if (!c) continue;
      c.wrecked = false;
      c.hull = Math.max(1, Math.floor(c.maxHull / 2));
      c.gear = 1;
      c.hazards = 0;
      say(s, `${c.name} respawns on ${c.hull} hull.`);
      s.queue.push({
        t: 'ack', actor: p.id, purpose: 'note',
        title: `${c.name} is back in the race`,
        help: c.gate
          ? `Put ${c.name} back on the table touching gate ${c.gate}, facing any way you like. It has ${c.hull} hull and starts in gear 1.`
          : `Put ${c.name} back behind the start line. It has ${c.hull} hull and starts in gear 1.`,
      });
    }
  } else if (!isRace(s) && n > 1) {
    s.pole = (s.pole + 1) % n; // arena games: pole moves clockwise every Gear Phase
  }

  if (s.gearPhase >= L.gears) {
    s.round += 1;
    s.gearPhase = 1;
    say(s, `Round ${s.round} begins.`);
  } else {
    s.gearPhase += 1;
  }
  s.turn = s.pole;
}

function seekTurn(s) {
  const n = s.players.length;
  for (let guard = 0; guard < 20; guard++) {
    if (s.queue.length || s.phase !== 'play') return;
    for (let i = 0; i < n; i++) {
      const idx = (s.turn + i) % n;
      const cars = eligible(s, s.players[idx].id);
      if (!cars.length) continue;
      s.turn = idx;
      if (cars.length === 1) startActivation(s, cars[0]);
      else s.act = { carId: null, step: 'car' };
      return;
    }
    endGearPhase(s);
  }
}

function finishActivation(s) {
  const c = s.act.carId && s.cars.find((x) => x.id === s.act.carId);
  if (c) c.activated = true;
  s.act = null;
  s.turn = (s.turn + 1) % s.players.length;
}

function checkWinner(s) {
  if (s.phase !== 'play') return;
  const alive = s.players.filter((p) => inPlay(s, p.id).length);
  let winner = null;
  if (isRace(s)) {
    const total = track(s).gates.length;
    const done = s.cars.find((c) => c.gate >= total);
    if (done) winner = { playerId: done.playerId, text: `${done.name} takes the chequered flag!` };
  }
  const canComeBack = isRace(s) && s.settings.respawn;
  if (!winner && !canComeBack && s.players.length > 1 && alive.length === 1) {
    winner = { playerId: alive[0].id, text: `${alive[0].name} is the last one rolling!` };
  }
  if (!winner && !canComeBack && alive.length === 0) {
    winner = { playerId: null, text: 'Everyone is wrecked. Nobody wins!' };
  }
  if (winner) {
    s.phase = 'over';
    s.winner = winner;
    s.act = null;
    s.queue = [];
    say(s, winner.text);
  }
}

// --- Play: damage, wrecks, wipeouts ----------------------------------------

function queueWreck(s, c) {
  c.wrecked = true;
  c.onFire = false;
  const ammo = ammoLeft(c);
  c.gear = 1;
  c.hazards = 0;
  say(s, `${c.name} is wrecked!`);
  s.queue.push({
    t: 'ack', actor: c.playerId, purpose: 'note', tone: 'bad',
    title: `${c.name} is wrecked!`,
    help: `Skid to a halt: move ${c.name} one Short Straight forward. Then roll to see whether it explodes.`,
  });
  s.queue.push({
    t: 'roll', actor: c.playerId, purpose: 'explode', die: 'd6', count: 1,
    title: `Does ${c.name} explode?`,
    help: `Roll a die${ammo ? ` and add ${ammo} for its unused ammo` : ''}. On 6 or more it explodes.`,
    ctx: { carId: c.id, ammo },
  });
}

function queueWipeout(s, c) {
  say(s, `${c.name} wipes out!`);
  if (c.gear > 1) {
    s.queue.push({
      t: 'roll', actor: c.playerId, purpose: 'flip', die: 'd6', count: 1, tone: 'bad',
      title: `${c.name} wipes out!`,
      help: `Six hazard tokens. Roll one die: lower than its gear (${c.gear}) and the car flips.`,
      ctx: { carId: c.id },
    });
  } else {
    s.queue.push({ t: 'auto', purpose: 'wipeoutReset', ctx: { carId: c.id, flipped: false } });
  }
}

function queueAttack(s, o, list = s.queue) {
  const target = car(s, o.targetId);
  list.push({
    t: 'roll', actor: o.by, purpose: 'attack', die: 'd6', count: o.dice,
    title: `${o.label} → ${target.name}`,
    help: `Roll ${plural(o.dice, 'attack die')}. ${o.hitOn || L.hitOn}+ is a hit, and a 6 counts as two.`,
    ctx: o,
  });
}

function dealDamage(s, o, hits) {
  const target = car(s, o.targetId);
  if (o.collision) {
    s.collision.damage[target.id] = (s.collision.damage[target.id] || 0) + hits;
    return;
  }
  if (hits <= 0) return;
  target.hull -= hits;
  if (o.blast) addHazards(target, hits);
  if (o.fire && !target.onFire) {
    target.onFire = true;
    say(s, `${target.name} is on fire!`);
  }
}

const resolvers = {
  note() {},

  attack(s, t, values) {
    const o = t.ctx;
    const target = car(s, o.targetId);
    const hitOn = o.hitOn || L.hitOn;
    let hits = 0;
    const dice = values.map((v) => {
      if (v >= L.critOn) { hits += 2; return { face: v, flag: 'crit' }; }
      if (v >= hitOn) { hits += 1; return { face: v, flag: 'hit' }; }
      return { face: v, flag: 'miss' };
    });
    const summary = hits ? `${plural(hits, 'hit')} on ${target.name}` : 'No hits';
    s.lastRoll = { title: t.title, by: t.actor, dice, summary };
    if (!hits) {
      say(s, `${o.label} misses ${target.name}.`);
      dealDamage(s, o, 0);
      return;
    }
    const canEvade = o.evade !== false && !target.wrecked;
    if (!canEvade) {
      say(s, `${o.label} hits ${target.name} for ${hits}.`);
      dealDamage(s, o, hits);
      return;
    }
    s.queue.unshift({
      t: 'roll', actor: target.playerId, purpose: 'evade', die: 'd6', count: target.gear,
      title: `${target.name}: evade!`,
      help: `${plural(hits, 'hit')} incoming. Roll one die for each gear you are in (${target.gear}). Every 6 dodges one hit.`,
      ctx: { ...o, hits },
    });
  },

  evade(s, t, values) {
    const o = t.ctx;
    const target = car(s, o.targetId);
    const saves = values.filter((v) => v >= L.evadeOn).length;
    const hits = Math.max(0, o.hits - saves);
    s.lastRoll = {
      title: t.title, by: t.actor,
      dice: values.map((v) => ({ face: v, flag: v >= L.evadeOn ? 'save' : 'miss' })),
      summary: `Dodged ${Math.min(saves, o.hits)} of ${o.hits} — ${hits ? `${hits} damage` : 'no damage'}`,
    };
    say(s, `${o.label} hits ${target.name}: ${o.hits} hits, ${Math.min(saves, o.hits)} dodged, ${hits} damage.`);
    dealDamage(s, o, hits);
  },

  flip(s, t, values) {
    const c = car(s, t.ctx.carId);
    const flipped = values[0] < c.gear;
    s.lastRoll = {
      title: `${c.name}: flip check`, by: t.actor,
      dice: [{ face: values[0], flag: flipped ? 'miss' : 'save' }],
      summary: flipped ? 'It flips!' : 'Stays on its wheels',
    };
    const next = [];
    if (flipped) {
      const caged = rules.vehicles[c.type].rollCage;
      if (!caged) c.hull -= L.flipDamage;
      say(s, `${c.name} flips${caged ? ' (roll cage: no damage)' : ` and takes ${L.flipDamage} damage`}.`);
      next.push({
        t: 'ack', actor: c.playerId, purpose: 'note', tone: 'bad',
        title: `${c.name} flips!`,
        help: `${caged ? 'The roll cage saves it from damage.' : `It takes ${L.flipDamage} damage.`} Move it one Medium Straight directly forward, ignoring anything in the way. If it lands on something, use Collision on its card.`,
      });
    }
    next.push({ t: 'auto', purpose: 'wipeoutReset', ctx: { carId: c.id, flipped } });
    s.queue.unshift(...next);
  },

  wipeoutReset(s, t) {
    const c = car(s, t.ctx.carId);
    c.gear = 1;
    c.hazards = 0;
    c.onFire = false;
    if (c.hull <= 0) return;
    const n = s.players.length;
    const mine = s.players.findIndex((p) => p.id === c.playerId);
    const other = s.players[(mine + 1) % n];
    s.queue.unshift({
      t: 'ack', actor: other.id, purpose: 'note',
      title: `${c.name} loses control`,
      help: `${c.name} drops to gear 1 and clears all its hazard tokens. ${n > 1 ? `${other.name}, spin` : 'Spin'} it on the spot to face any direction you like.`,
    });
  },

  explode(s, t, values) {
    const c = car(s, t.ctx.carId);
    const total = values[0] + t.ctx.ammo;
    const boom = total >= L.explodeOn;
    s.lastRoll = {
      title: `${c.name}: explosion check`, by: t.actor,
      dice: [{ face: values[0], flag: boom ? 'crit' : 'miss' }],
      summary: boom ? 'BOOM!' : `${total} — no explosion`,
    };
    if (!boom) {
      say(s, `${c.name} does not explode.`);
      s.queue.unshift({
        t: 'ack', actor: c.playerId, purpose: 'note',
        title: 'No explosion',
        help: `Flip ${c.name} over and leave it where it is. It is now an obstacle.`,
      });
      return;
    }
    say(s, `${c.name} explodes!`);
    const dice = L.explosionDice[c.weight];
    const others = inPlay(s).filter((x) => x.id !== c.id);
    const tail = { t: 'ack', actor: c.playerId, purpose: 'note', title: 'Clear the wreckage', help: `Take ${c.name} off the table.` };
    if (!others.length) {
      s.queue.unshift(tail);
      return;
    }
    s.queue.unshift({
      t: 'pick', actor: c.playerId, purpose: 'blastTargets', multi: true, tone: 'bad',
      title: `${c.name} explodes!`,
      help: `Measure Medium range from ${c.name} in every direction. Tick every vehicle inside it — each takes a ${dice}-dice attack.`,
      options: others.map((x) => ({ id: x.id, label: x.name, sub: owner(s, x).name })),
      ctx: { carId: c.id, dice },
    }, tail);
  },

  blastTargets(s, t, choices) {
    const c = car(s, t.ctx.carId);
    const list = [];
    for (const id of choices) {
      queueAttack(s, { label: `${c.name}'s explosion`, by: c.playerId, targetId: id, dice: t.ctx.dice, blast: true }, list);
    }
    s.queue.unshift(...list);
  },

  givePole(s, t, choices) {
    const i = s.players.findIndex((p) => p.id === choices[0]);
    if (i < 0) fail('Pick a player.');
    s.pole = i;
    say(s, `${s.players[i].name} now has pole position.`);
  },

  // --- Collisions ---
  reaction(s, t, choices) {
    s.collision.react[t.ctx.carId] = choices[0] === 'evade' ? 'evade' : 'smash';
  },

  collisionRolls(s) {
    const k = s.collision;
    const a = car(s, k.a);
    const b = car(s, k.b);
    const list = [];
    for (const [me, them] of [[a, b], [b, a]]) {
      if (k.react[me.id] !== 'smash') continue;
      const dice = smashDice(k, me, them);
      if (dice <= 0) {
        say(s, `${me.name} has no smash dice.`);
        continue;
      }
      queueAttack(s, {
        label: `${me.name}'s smash`, by: me.playerId, targetId: them.id, dice,
        evade: k.react[them.id] === 'evade', collision: true,
      }, list);
    }
    s.queue.unshift(...list);
  },

  collisionEnd(s) {
    const k = s.collision;
    s.collision = null;
    const a = car(s, k.a);
    const parts = [];
    if (k.b) {
      const b = car(s, k.b);
      const bothEvade = k.react[a.id] === 'evade' && k.react[b.id] === 'evade';
      const base = bothEvade ? 1 : L.collisionHazards;
      for (const [me, them] of [[a, b], [b, a]]) {
        const dmg = k.damage[me.id] || 0;
        me.hull -= dmg;
        let hz = base;
        if (hasFrontRam(k, me)) hz = 0;
        if (rules.vehicles[them.type].jingle && k.react[me.id] === 'smash') hz = 0;
        addHazards(me, hz);
        parts.push(`${me.name}: ${dmg} damage, +${hz} hazard`);
      }
    } else {
      const dmg = k.damage[a.id] || 0;
      a.hull -= dmg;
      const hz = hasFrontRam(k, a) ? 0 : L.collisionHazards;
      addHazards(a, hz);
      parts.push(`${a.name}: ${dmg} damage, +${hz} hazard`);
    }
    say(s, `Collision — ${parts.join('; ')}.`);
    s.lastRoll = { title: 'Collision', by: null, dice: [], summary: parts.join(' · ') };
  },
};

// Front-mounted ram counts when this vehicle's front is the part in contact:
// always for the moving vehicle, and for the other one only in a head-on.
function hasFrontRam(k, c) {
  if (!c.upgrades.includes('ram')) return false;
  return c.id === k.a || k.kind === 'head';
}

function smashDice(k, me, them) {
  let base;
  if (k.kind === 'head') base = me.gear + them.gear;
  else if (k.kind === 'tbone') base = me.gear;
  else base = Math.max(0, Math.max(me.gear, them.gear) - Math.min(me.gear, them.gear));
  const dice = base + weightMod(me.weight, them.weight) + (hasFrontRam(k, me) ? 2 : 0);
  return Math.max(0, dice);
}

// --- Play: actions ---------------------------------------------------------

function requireStep(s, step) {
  if (s.queue.length) fail('Finish what is on screen first.');
  if (!s.act || s.act.step !== step) fail('That is not the current step.');
  return s.act.carId ? car(s, s.act.carId) : null;
}

function checkValues(values, count, die) {
  if (!Array.isArray(values) || values.length !== count) fail(`Enter all ${count} dice.`);
  for (const v of values) {
    const ok = die === 'skid' ? ['shift', 'hazard', 'spin', 'slide'].includes(v) : Number.isInteger(v) && v >= 1 && v <= 6;
    if (!ok) fail('One of those dice is not a real result.');
  }
  return values;
}

function afterShift(s, c) {
  // Uncancelled results turn into hazard tokens, then the car moves.
  const a = s.act;
  const live = a.dice.filter((d) => !d.cancelled && d.face !== 'shift');
  addHazards(c, live.length);
  a.hazardsGained += live.length;
  a.slide = live.some((d) => d.face === 'slide');
  a.spin = live.some((d) => d.face === 'spin');
  a.step = 'move';
}

function weaponsLocked(s, c) {
  return isRace(s) && c.gate < 1;
}

const play = {
  pickCar(s, a) {
    requireStep(s, 'car');
    const c = car(s, a.carId);
    if (!eligible(s, s.players[s.turn].id).includes(c)) fail('That vehicle cannot go right now.');
    startActivation(s, c);
  },

  pickTemplate(s, a) {
    const c = requireStep(s, 'maneuver');
    const icon = templateIcon(c, a.template, c.gear);
    if (icon === null) fail(`That template is not allowed in gear ${c.gear}.`);
    s.act.template = a.template;
    s.act.icon = icon;
    s.act.dice = [];
    if (icon === 'hazard') {
      addHazards(c, 1);
      s.act.hazardsGained += 1;
    }
    if (icon === 'shift') s.act.dice.push({ face: 'shift', free: true });
    s.act.step = 'skid';
  },

  rollSkid(s, a) {
    const c = requireStep(s, 'skid');
    const count = clamp(Math.floor(Number(a.count)) || 0, 0, c.handling);
    const values = a.values ? checkValues(a.values, count, 'skid') : Array.from({ length: count }, skidDie);
    for (const face of values) s.act.dice.push({ face });
    s.act.rolled = count;
    s.act.step = 'shift';
    if (!s.act.dice.length) afterShift(s, c);
  },

  // Push It: take a hazard token to re-roll any of the dice you rolled. Once.
  pushIt(s, a) {
    const c = requireStep(s, 'shift');
    const act = s.act;
    if (act.pushed) fail('You can only push it once per move.');
    if (act.dice.some((d) => d.spent || d.cancelled)) fail('Push it before spending any Shifts.');
    const idx = [...new Set(a.dice || [])].filter((i) => act.dice[i] && !act.dice[i].free);
    if (!idx.length) fail('Choose which dice to re-roll.');
    const values = a.values ? checkValues(a.values, idx.length, 'skid') : idx.map(skidDie);
    idx.forEach((i, n) => { act.dice[i] = { face: values[n], rerolled: true }; });
    act.pushed = true;
    addHazards(c, L.pushItHazard);
    act.hazardsGained += L.pushItHazard;
  },

  spendShift(s, a) {
    const c = requireStep(s, 'shift');
    const act = s.act;
    const shift = act.dice.find((d) => d.face === 'shift' && !d.spent);
    if (!shift) fail('No Shifts left to spend.');
    if (a.use === 'up' || a.use === 'down') {
      const to = c.gear + (a.use === 'up' ? 1 : -1);
      if (to > c.maxGear) fail(`${c.name} tops out at gear ${c.maxGear}.`);
      if (to < 1) fail('Gear 1 is as low as it goes.');
      c.gear = to;
      addHazards(c, L.gearChangeHazard);
      act.hazardsGained += L.gearChangeHazard;
      shift.use = a.use;
    } else if (a.use === 'cancel') {
      const d = act.dice[a.die];
      if (!d || d.face === 'shift' || d.cancelled) fail('Pick a Hazard, Spin or Slide to cancel.');
      d.cancelled = true;
      shift.use = 'cancel';
    } else if (a.use === 'token') {
      if (c.hazards < 1) fail('There are no hazard tokens to remove.');
      c.hazards -= 1;
      shift.use = 'token';
    } else {
      fail('Choose what to spend the Shift on.');
    }
    shift.spent = true;
  },

  lockDice(s) {
    const c = requireStep(s, 'shift');
    afterShift(s, c);
  },

  passGate(s, a) {
    if (s.phase !== 'play' || !isRace(s)) fail('There are no gates in this game.');
    const c = car(s, a.carId);
    if (c.wrecked) fail('That vehicle is wrecked.');
    const gates = track(s).gates;
    if (c.gate >= gates.length) return;
    c.gate += 1;
    const finished = c.gate >= gates.length;
    say(s, finished ? `${c.name} crosses the finish line!` : `${c.name} passes gate ${c.gate}.`);
    if (c.gate === 1 && !finished) say(s, `${c.name}'s weapons are now live.`);
    const n = s.players.length;
    const mine = s.players.findIndex((p) => p.id === c.playerId);
    if (finished || n < 2 || mine !== s.pole) return;
    // The player in pole position must hand it on when they pass a gate.
    if (n === 2) {
      s.pole = 1 - mine;
      say(s, `${s.players[s.pole].name} now has pole position.`);
    } else {
      s.queue.unshift({
        t: 'pick', actor: c.playerId, purpose: 'givePole',
        title: 'Hand over pole position',
        help: 'You passed a gate while holding pole position, so you must give it to another player.',
        options: s.players.filter((p) => p.id !== c.playerId).map((p) => ({ id: p.id, label: p.name })),
        ctx: {},
      });
    }
  },

  collide(s, a) {
    if (s.phase !== 'play' || s.queue.length) fail('Finish what is on screen first.');
    const me = car(s, a.carId);
    if (me.wrecked) fail('That vehicle is wrecked.');
    if (s.act && s.act.carId === me.id) s.act.collided = true;
    const kinds = { head: 'head-on', tbone: 'T-bone', tailgate: 'tailgate' };

    if (a.target === 'obstacle') {
      // Obstacles always smash, as a head-on in gear 0.
      const weight = rules.weights[a.weight] != null ? a.weight : 'middle';
      const dice = Math.max(0, me.gear + weightMod(weight, me.weight));
      s.collision = { a: me.id, b: null, kind: 'head', react: { [me.id]: 'evade' }, damage: {} };
      say(s, `${me.name} hits an obstacle.`);
      if (dice > 0) {
        queueAttack(s, { label: 'The obstacle', by: me.playerId, targetId: me.id, dice, collision: true });
      }
      s.queue.push({ t: 'auto', purpose: 'collisionEnd' });
      return;
    }

    const them = car(s, a.target);
    if (them.id === me.id || them.wrecked) fail('Pick another vehicle that is still in play.');
    if (!kinds[a.kind]) fail('Choose how they hit.');
    s.collision = { a: me.id, b: them.id, kind: a.kind, react: {}, damage: {} };
    say(s, `${me.name} and ${them.name} collide (${kinds[a.kind]}).`);

    // In a tailgate, if the car in front is the faster one, nobody can smash.
    const forcedEvade = a.kind === 'tailgate' && them.gear > me.gear;
    for (const [x, y] of [[me, them], [them, me]]) {
      if (forcedEvade) {
        s.collision.react[x.id] = 'evade';
        continue;
      }
      const dice = smashDice(s.collision, x, y);
      s.queue.push({
        t: 'pick', actor: x.playerId, purpose: 'reaction',
        title: `${x.name}: smash or evade?`,
        help: `A ${kinds[a.kind]} collision with ${y.name}. Smash to attack with ${plural(dice, 'die')}, or Evade to try to dodge what is coming (you roll ${plural(x.gear, 'die')}; 6s dodge).`,
        options: [
          { id: 'smash', label: 'Smash attack', sub: `${plural(dice, 'attack die')}` },
          { id: 'evade', label: 'Evade', sub: `${plural(x.gear, 'evade die')}` },
        ],
        ctx: { carId: x.id },
      });
    }
    s.queue.push({ t: 'auto', purpose: 'collisionRolls' }, { t: 'auto', purpose: 'collisionEnd' });
  },

  moveDone(s) {
    requireStep(s, 'move');
    s.act.step = 'attack';
  },

  attack(s, a) {
    const c = requireStep(s, 'attack');
    const act = s.act;
    if (weaponsLocked(s, c)) fail('Weapons stay locked until this vehicle passes gate 1.');
    if (act.shots < 1) fail('Every crew member has already fired.');
    const w = c.weapons.find((x) => x.id === a.weaponId) || fail('Pick a weapon.');
    const def = rules.weapons[w.key];
    if (!def.builtin && act.fired.includes(w.id)) fail('That weapon has already fired this turn.');
    if (def.ammo && w.ammo < 1) fail(`${def.name} is out of ammo.`);
    const target = car(s, a.targetId);
    if (target.playerId === c.playerId || target.wrecked) fail('Pick an enemy vehicle that is still in play.');
    act.shots -= 1;
    act.fired.push(w.id);
    if (def.ammo) w.ammo -= 1;
    if (def.selfHazard) {
      addHazards(c, def.selfHazard);
      act.hazardsGained += def.selfHazard;
    }
    const cover = !!a.cover && !def.indirect;
    queueAttack(s, {
      label: `${c.name}'s ${def.name}`, by: c.playerId, targetId: target.id, dice: def.dice,
      hitOn: cover ? L.hitOn + 1 : L.hitOn, blast: !!def.blast, fire: !!def.fire,
    });
  },

  endAttack(s) {
    requireStep(s, 'attack');
    s.act.step = 'wipeout';
  },

  // Manual fix-ups from a vehicle's card, for mistakes and house rules.
  adjust(s, a) {
    if (s.phase !== 'play') fail('The game is not running.');
    const c = car(s, a.carId);
    const d = a.delta > 0 ? 1 : -1;
    if (a.field === 'hull') c.hull = clamp(c.hull + d, 0, c.maxHull);
    else if (a.field === 'hazards') c.hazards = clamp(c.hazards + d, 0, 12);
    else if (a.field === 'gear') c.gear = clamp(c.gear + d, 1, c.maxGear);
    else if (a.field === 'gate' && d < 0) c.gate = Math.max(0, c.gate - 1);
    else fail('Cannot change that.');
  },

  // Queue answers
  roll(s, a) {
    const t = s.queue[0];
    if (!t || t.t !== 'roll') fail('There is nothing to roll right now.');
    const values = a.values ? checkValues(a.values, t.count, t.die) : Array.from({ length: t.count }, d6);
    s.queue.shift();
    resolvers[t.purpose](s, t, values);
  },
  pick(s, a) {
    const t = s.queue[0];
    if (!t || t.t !== 'pick') fail('There is nothing to choose right now.');
    const ids = new Set(t.options.map((o) => o.id));
    const choices = (a.choices || []).filter((id) => ids.has(id));
    if (!t.multi && choices.length !== 1) fail('Pick one.');
    s.queue.shift();
    resolvers[t.purpose](s, t, choices);
  },
  ack(s) {
    const t = s.queue[0];
    if (!t || t.t !== 'ack') fail('Nothing to confirm.');
    s.queue.shift();
  },
};

const anytime = {
  // Back to the garage, keeping players and vehicles.
  endGame(s) {
    s.phase = 'setup';
    s.act = null;
    s.queue = [];
    s.winner = null;
    s.lastRoll = null;
    s.collision = null;
    s.cars.forEach(resetCar);
  },
  wipe(s) {
    Object.assign(s, newGame(), { v: s.v });
  },
};

// After every action: run anything automatic, then work out who is up next.
function settle(s) {
  for (let guard = 0; guard < 200 && s.phase === 'play'; guard++) {
    const t = s.queue[0];
    if (t && t.t === 'auto') {
      s.queue.shift();
      resolvers[t.purpose](s, t);
      continue;
    }
    if (t && t.t === 'roll' && t.count <= 0) {
      s.queue.shift();
      resolvers[t.purpose](s, t, []);
      continue;
    }
    // Hold wreck handling until any collision in progress has applied its damage.
    if (!s.collision) {
      const dead = s.cars.find((c) => !c.wrecked && c.hull <= 0);
      if (dead) {
        dead.hull = 0;
        queueWreck(s, dead);
        continue;
      }
    }
    checkWinner(s);
    if (s.phase !== 'play' || s.queue.length) return;

    if (s.act && s.act.carId && car(s, s.act.carId).wrecked && s.act.step !== 'wipeout') {
      s.act.step = 'wipeout';
    }
    if (s.act && s.act.step === 'attack') {
      // Nothing to shoot at, or weapons still locked: skip the step.
      const c = car(s, s.act.carId);
      const targets = enemies(s, c);
      if (!targets.length || weaponsLocked(s, c) || s.act.shots < 1) s.act.step = 'wipeout';
    }
    if (s.act && s.act.step === 'wipeout') {
      // Every vehicle is checked, the active one first, then clockwise.
      const n = s.players.length;
      const active = s.cars.find((c) => c.id === s.act.carId);
      const order = (c) => (c === active ? -1 : (s.players.findIndex((p) => p.id === c.playerId) - s.turn + n) % n);
      const over = inPlay(s).filter((c) => c.hazards >= L.wipeoutAt).sort((x, y) => order(x) - order(y))[0];
      if (over) {
        queueWipeout(s, over);
        continue;
      }
      finishActivation(s);
      continue;
    }
    if (!s.act) {
      seekTurn(s);
      if (s.act || s.queue.length) continue;
    }
    return;
  }
}

function apply(prev, action) {
  if (!action || typeof action.type !== 'string') fail('Bad action.');
  const s = clone(prev);
  const table = anytime[action.type] ? anytime : s.phase === 'setup' ? setup : s.phase === 'play' ? play : {};
  const handler = Object.prototype.hasOwnProperty.call(table, action.type) && table[action.type];
  if (!handler) fail(s.phase === 'over' ? 'The game is over.' : 'You cannot do that right now.');
  handler(s, action);
  settle(s);
  return s;
}

// What the screens need that is not stored: who must act, and what they may do.
function view(s) {
  const v = { actor: null, kind: s.phase, headline: '', scenario: track(s).scenario, gates: track(s).gates.length };
  if (s.phase === 'setup') {
    v.headline = 'Build your teams';
    return v;
  }
  if (s.phase === 'over') {
    v.headline = s.winner ? s.winner.text : 'Game over';
    v.actor = s.winner && s.winner.playerId;
    return v;
  }
  const t = s.queue[0];
  if (t) {
    v.kind = t.t;
    v.actor = t.actor;
    v.headline = t.title;
    return v;
  }
  const a = s.act;
  if (!a) return v;
  const p = s.players[s.turn];
  v.actor = p.id;
  v.kind = a.step;
  if (a.step === 'car') {
    v.eligible = eligible(s, p.id).map((c) => c.id);
    v.headline = `${p.name}: choose a vehicle`;
    return v;
  }
  const c = car(s, a.carId);
  v.carId = c.id;
  if (a.step === 'maneuver') {
    v.templates = allowedTemplates(c);
    v.headline = `${c.name}: pick a maneuver`;
  } else if (a.step === 'skid') {
    v.headline = `${c.name}: roll skid dice`;
  } else if (a.step === 'shift') {
    v.shifts = a.dice.filter((d) => d.face === 'shift' && !d.spent).length;
    v.headline = `${c.name}: spend Shifts`;
  } else if (a.step === 'move') {
    v.headline = `${c.name}: move the car`;
    v.nextGate = isRace(s) && c.gate < v.gates ? c.gate + 1 : null;
  } else if (a.step === 'attack') {
    v.headline = `${c.name}: attack`;
    v.targets = enemies(s, c).map((x) => x.id);
    v.weapons = c.weapons.map((w) => {
      const def = rules.weapons[w.key];
      let why = '';
      if (!def.builtin && a.fired.includes(w.id)) why = 'Already fired';
      else if (def.ammo && w.ammo < 1) why = 'Out of ammo';
      return { id: w.id, ok: !why, why };
    });
  }
  return v;
}

module.exports = { newGame, apply, view, allowedTemplates, smashDice, COLORS };
