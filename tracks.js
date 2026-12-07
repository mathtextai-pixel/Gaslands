// Track layouts for the TV play surface.
//
// Positions are fractions of the play field (0..1 across, 0..1 down) so a layout
// fits any screen; sizes are in real millimetres so gates and obstacles come out
// the same physical size on every TV once the screen diagonal is set.
//
// angle = direction of travel through a gate, in degrees (0 = right, 90 = down).

const tracks = {
  // Tabletop scenarios: you build the course on a real table; nothing is drawn.
  table: {
    name: 'Tabletop race',
    scenario: 'race',
    tabletop: true,
    blurb: 'A Death Race on your own table. Set out numbered gates; first car through the last gate wins.',
    lane: null,
    gates: [],
    obstacles: [],
  },
  tableArena: {
    name: 'Tabletop arena',
    scenario: 'arena',
    tabletop: true,
    blurb: 'An open battle on your own table with whatever terrain you have. Last team with a vehicle running wins.',
    lane: null,
    gates: [],
    obstacles: [],
  },

  oval: {
    name: 'Dust Bowl',
    scenario: 'race',
    blurb: 'A simple loop. One lap, three gates, then back across the line.',
    lane: [[0.2, 0.8], [0.8, 0.8], [0.93, 0.5], [0.8, 0.2], [0.2, 0.2], [0.07, 0.5]],
    closed: true,
    start: { x: 0.34, y: 0.8, angle: 0 },
    gates: [
      { x: 0.915, y: 0.5, angle: -90 },
      { x: 0.5, y: 0.2, angle: 180 },
      { x: 0.085, y: 0.5, angle: 90 },
      { x: 0.34, y: 0.8, angle: 0, finish: true },
    ],
    obstacles: [
      { x: 0.5, y: 0.5, w: 300, h: 60, kind: 'wall' },
    ],
  },

  eight: {
    name: 'Crossfire',
    scenario: 'race',
    blurb: 'A figure of eight. Everyone crosses the middle — expect crashes.',
    lane: [
      [0.5, 0.5], [0.72, 0.2], [0.9, 0.3], [0.9, 0.7], [0.72, 0.8],
      [0.5, 0.5], [0.28, 0.2], [0.1, 0.3], [0.1, 0.7], [0.28, 0.8],
    ],
    closed: true,
    start: { x: 0.385, y: 0.66, angle: -52 },
    gates: [
      { x: 0.615, y: 0.34, angle: -52 },
      { x: 0.915, y: 0.5, angle: 90 },
      { x: 0.385, y: 0.34, angle: -128 },
      { x: 0.085, y: 0.5, angle: 90 },
      { x: 0.385, y: 0.66, angle: -52, finish: true },
    ],
    obstacles: [
      { x: 0.745, y: 0.5, r: 38, kind: 'rock' },
      { x: 0.255, y: 0.5, r: 38, kind: 'rock' },
    ],
  },

  sprint: {
    name: 'The Gauntlet',
    scenario: 'race',
    blurb: 'A flat-out sprint from one end of the screen to the other, weaving through wrecks.',
    lane: [[0.06, 0.5], [0.3, 0.3], [0.5, 0.68], [0.7, 0.32], [0.94, 0.5]],
    closed: false,
    start: { x: 0.1, y: 0.47, angle: -18 },
    gates: [
      { x: 0.3, y: 0.3, angle: 20 },
      { x: 0.5, y: 0.68, angle: 0 },
      { x: 0.7, y: 0.32, angle: -20 },
      { x: 0.91, y: 0.48, angle: 25, finish: true },
    ],
    obstacles: [
      { x: 0.3, y: 0.72, r: 40, kind: 'rock' },
      { x: 0.5, y: 0.24, r: 34, kind: 'wreck' },
      { x: 0.7, y: 0.75, r: 40, kind: 'rock' },
    ],
  },

  pit: {
    name: 'Thunder Pit',
    scenario: 'arena',
    blurb: 'An open arena with scattered cover. Last team rolling wins.',
    lane: null,
    starts: [
      { x: 0.08, y: 0.5, angle: 0 },
      { x: 0.92, y: 0.5, angle: 180 },
      { x: 0.5, y: 0.1, angle: 90 },
      { x: 0.5, y: 0.9, angle: -90 },
    ],
    gates: [],
    obstacles: [],
    scatter: 6, // random obstacles placed from the seed
  },
};

module.exports = tracks;
