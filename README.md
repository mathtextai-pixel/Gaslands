# Game Table

A TV laid flat as a game table, with phones as controllers. Two games so far:

- **Gaslands** — a step-by-step companion for *Gaslands: Refuelled* with real toy cars on the screen.
- **Dust Run** — an original card-and-racers game for 2–4 players (draw, move, bump rivals to the pit, get all three home).

Open `/games` for the menu. The rest of this file is about Gaslands.

- The **TV** shows the track — gates, start grid, obstacles — at real-world size, with a slim
  status strip along each long edge (one facing each side of the table).
- A **phone or tablet** walks you through every step of every turn: which gear phase it is,
  whose go it is, which templates your gear allows, skid dice, Shifts, moving, collisions,
  shooting, wipeouts and wrecks. It keeps count of gear, hazard tokens, hull, ammo and gates.
- Use **one device passed around** or **one each** — pick at the top of the phone page.

You still need the rulebook, the movement templates and the cars. The app paraphrases how a
turn runs; the book is the authority.

## Running it

You need a laptop with [Node.js](https://nodejs.org) 18 or newer, plugged into the TV, on the
same Wi-Fi as the phones.

```bash
npm install
```

```bash
npm start
```

Then:

1. On the laptop, open `http://localhost:3000/games`, pick a game, open its **TV page** and drag it onto the TV. Click once for full screen.
2. Scan the QR code on the TV with a phone (or type the address shown).
3. On the phone, set the **TV size** and check the 10 cm bar on the TV with a ruler. Measure
   your Long Straight template and enter it as the **gate width**.
4. Add players, tap **Starter team** (a Car and a Buggy with machine guns) or build your own, pick a track, start.

The game saves itself; restarting the server picks up where you left off. **Undo** on the
phone steps back one action at a time.

## What is automated, and what is not

Automated: gear phases and activation order, pole position, permitted templates per gear
(errata table), skid dice and Shifts, Push It, hazard tokens, collisions (head-on, T-bone,
tailgate, obstacles, weight, front rams), shooting with evades and cover, ammo, fire, blast,
wipeouts and flips, wrecks and explosions, Death Race gates and weapon lock until gate 1.

Left to you at the table: measuring range and firing arcs, where cars actually end up, and
anything not listed above — Audience Votes, sponsors and perks, dropped weapons, the bigger
vehicles and their special rules. Every vehicle card has **Fix or adjust** for those moments.

One house rule is on by default for races: **free respawns** (the book charges 3 Audience
Votes). Turn it off in setup.

## Changing things

- `rules.js` — vehicles, weapons, the template-per-gear table, dice thresholds.
- `tracks.js` — track layouts. Positions are fractions of the screen; sizes are millimetres.
- `dustrun.js` — the Dust Run engine; change `RACERS` or `LOOP` at the top to shorten or lengthen a game.
- `game.js` — the Gaslands turn engine. `npm test` plays a few hundred random games through it.

## A note on the TV

A flat TV was not built to be a table. Keep drinks away, do not lean on the glass, and
consider a sheet of clear acrylic on top to protect the screen from metal cars.

Gaslands is © Mike Hutchinson / Osprey Games. This is an unofficial fan-made aid and contains
no rulebook text or artwork.
