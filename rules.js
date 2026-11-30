// Game data for the companion app.
//
// Everything a player might want to tweak for house rules lives in this file.
// The rulebook is always the authority: the app paraphrases how a turn runs, it
// does not replace the book.

const tracks = require('./tracks');

// Skid die: six faces.
const skidFaces = ['shift', 'shift', 'shift', 'hazard', 'spin', 'slide'];

// For each maneuver template: what it means in gears 1..6.
//   null     = not allowed in that gear
//   ''       = allowed
//   'shift' / 'hazard' / 'spin' / 'slide' = allowed, and adds that result for free
const _ = null;
const T = 'shift';   // "trivial": a free Shift result
const H = 'hazard';  // "hazardous": one hazard token the moment you pick it
const templates = {
  short:   { name: 'Short Straight',  gears: [T, '', _, _, _, _] },
  medium:  { name: 'Medium Straight', gears: [T, T, T, T, _, _] },
  long:    { name: 'Long Straight',   gears: [_, _, _, _, '', ''] },
  gentle:  { name: 'Gentle',          gears: [T, T, '', '', H, _] },
  turn:    { name: 'Turn',            gears: [T, '', '', H, _, _] },
  hard:    { name: 'Hard',            gears: [T, '', H, _, _, _] },
  hairpin: { name: 'Hairpin',         gears: ['', '', H, _, _, _] },
  veer:    { name: 'Veer',            gears: [_, T, '', H, _, _] },
  swerve:  { name: 'Swerve',          gears: [_, _, '', H, H, _] },
};

const weights = { light: 0, middle: 1, heavy: 2 };

const vehicles = {
  car:         { name: 'Car',               weight: 'middle', hull: 10, handling: 3, maxGear: 5, crew: 2, slots: 2, cost: 12 },
  buggy:       { name: 'Buggy',             weight: 'light',  hull: 6,  handling: 4, maxGear: 6, crew: 2, slots: 2, cost: 6,  rollCage: true, special: 'Roll Cage: ignores the 2 hits from a flip.' },
  performance: { name: 'Performance Car',   weight: 'middle', hull: 8,  handling: 4, maxGear: 6, crew: 1, slots: 2, cost: 15, special: 'Slip Away: see the rulebook (not automated).' },
  truck:       { name: 'Truck',             weight: 'middle', hull: 12, handling: 2, maxGear: 4, crew: 3, slots: 3, cost: 15 },
  heavyTruck:  { name: 'Heavy Truck',       weight: 'heavy',  hull: 14, handling: 2, maxGear: 3, crew: 4, slots: 5, cost: 25 },
  bus:         { name: 'Bus',               weight: 'heavy',  hull: 16, handling: 2, maxGear: 3, crew: 8, slots: 3, cost: 30 },
  bike:        { name: 'Bike',              weight: 'light',  hull: 4,  handling: 5, maxGear: 6, crew: 1, slots: 1, cost: 5,  fullThrottle: true, special: 'Full Throttle: Long Straight allowed in any gear. Pivot: see the rulebook.' },
  sidecar:     { name: 'Bike with Sidecar', weight: 'light',  hull: 4,  handling: 5, maxGear: 6, crew: 2, slots: 2, cost: 8,  fullThrottle: true, special: 'Full Throttle: Long Straight allowed in any gear. Pivot: see the rulebook.' },
  iceCream:    { name: 'Ice Cream Truck',   weight: 'middle', hull: 10, handling: 2, maxGear: 4, crew: 2, slots: 2, cost: 8,  jingle: true, special: 'Infuriating Jingle: vehicles that smash into it gain no collision hazards.' },
};

// Weapons. dice = attack dice; range is a reminder for the players (the app
// cannot see the table); ammo 0 = unlimited.
const weapons = {
  handgun:      { name: 'Handgun',           dice: 1, range: 'Medium',      ammo: 0, slots: 0, cost: 0, builtin: true, note: 'Every crew member carries one. Fires in any direction.' },
  machineGun:   { name: 'Machine Gun',       dice: 2, range: 'Double',      ammo: 0, slots: 1, cost: 2 },
  heavyMG:      { name: 'Heavy Machine Gun', dice: 3, range: 'Double',      ammo: 0, slots: 1, cost: 3 },
  minigun:      { name: 'Minigun',           dice: 4, range: 'Double',      ammo: 0, slots: 1, cost: 5 },
  mortar:       { name: 'Mortar',            dice: 4, range: 'Double',      ammo: 3, slots: 1, cost: 4, note: 'Indirect: ignores cover.', indirect: true },
  rockets:      { name: 'Rockets',           dice: 6, range: 'Double',      ammo: 3, slots: 2, cost: 5 },
  flamethrower: { name: 'Flamethrower',      dice: 6, range: 'Large Burst', ammo: 3, slots: 2, cost: 4, fire: true, indirect: true, note: 'Sets the target on fire. Attack every vehicle under the template (fire once per target).' },
  cannon:       { name: '125mm Cannon',      dice: 8, range: 'Double',      ammo: 3, slots: 3, cost: 6, blast: true, selfHazard: 2, note: 'Blast: each hit also gives a hazard token. The shooter gains 2 hazard tokens.' },
};

const upgrades = {
  ram:    { name: 'Ram (front)',    slots: 1, cost: 4, note: '+2 smash dice in front-on collisions, and no collision hazards for this vehicle.' },
  armour: { name: 'Armour Plating', slots: 1, cost: 4, hull: 2, note: '+2 hull.' },
};

const limits = {
  gears: 6,
  wipeoutAt: 6,      // hazard tokens that trigger a wipeout
  hitOn: 4,          // attack die result that scores a hit
  critOn: 6,         // attack die result that scores two hits
  evadeOn: 6,        // evade die result that cancels a hit
  collisionHazards: 2,
  explosionDice: { light: 2, middle: 4, heavy: 6 },
  explodeOn: 6,       // D6 + remaining ammo tokens
  flipDamage: 2,
  gearChangeHazard: 1,
  pushItHazard: 1,
};

// Plain-language walkthrough text shown on the controller.
const help = {
  car: 'You have more than one vehicle fast enough for this Gear Phase. Choose which one goes now.',
  maneuver: 'Pick the template for this move. Only the ones your gear allows are shown. Touch it, use it — once you pick it up you are committed.',
  skid: 'Lay the template against the front of the car first. Then choose how many skid dice to roll: anything from none up to this vehicle\'s Handling. More dice means more chances to change gear, and more chances to skid.',
  shift: 'Spend each Shift on one thing: change gear by one (costs a hazard token), cancel a Hazard, Spin or Slide, or throw away a hazard token already on the car. Unspent Shifts are lost.',
  attack: 'Each crew member may fire one weapon, and each weapon fires once. Check range and firing arc on the table, then choose a weapon and a target. A car touching an obstacle cannot shoot.',
};

module.exports = { skidFaces, templates, weights, vehicles, weapons, upgrades, limits, help, tracks };
