// Phone / tablet controller. One page that works two ways:
//   "Shared"  — one device passed around; it shows whoever has to act.
//   a player  — your own device; it only asks you things when it is your go.

(async () => {
  const rules = await GL.loadRules();
  const { esc, die, send } = GL;
  const $ = (id) => document.getElementById(id);
  const SKID = ['shift', 'hazard', 'spin', 'slide'];
  const STEPS = [['maneuver', 'Template'], ['skid', 'Dice'], ['shift', 'Shifts'], ['move', 'Move'], ['attack', 'Attack']];

  let data = null;
  // The laptop page (/laptop) sets <body class="desk">: wide two-column layout, tabletop scenarios, keyboard shortcuts.
  const DESK = document.body.classList.contains('desk');
  let deskTrackSet = false;
  let online = false;
  // Choices in progress on this device that the server does not know about yet.
  const ui = { device: (!GL.local && localStorage.getItem('gl_device')) || 'shared', key: '', sheet: null };
  const fresh = () => ({ count: null, weapon: null, target: null, cover: false, push: null, picks: [], entry: [] });
  Object.assign(ui, fresh());

  // --- Helpers -------------------------------------------------------------

  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { t.hidden = true; }, 3200);
  }

  async function act(action) {
    try {
      await send(action);
      return true;
    } catch (e) {
      toast(e.message);
      return false;
    }
  }

  const S = () => data.state;
  const V = () => data.view;
  const carById = (id) => S().cars.find((c) => c.id === id);
  const playerById = (id) => S().players.find((p) => p.id === id);
  const realDice = () => S().settings.dice === 'real';
  const plural = (n, w) => `${n} ${n === 1 ? w : w.endsWith('die') ? `${w.slice(0, -3)}dice` : `${w}s`}`;

  function hazardPips(c) {
    const n = Math.max(6, c.hazards);
    let out = '';
    for (let i = 0; i < n; i++) out += `<i class="${i < c.hazards ? 'on' : ''}"></i>`;
    return `<span class="hz ${c.hazards >= 4 ? 'danger' : ''}" title="${c.hazards} hazard tokens">${out}</span>`;
  }

  const SHAPES = {
    short: 'M24 34V14', medium: 'M24 40V8', long: 'M24 46V2',
    gentle: 'M18 44Q18 22 30 6', turn: 'M14 44Q14 20 36 10', hard: 'M12 44Q12 16 40 16',
    hairpin: 'M12 44Q12 12 42 26', veer: 'M16 44L32 6', swerve: 'M14 44C14 24 34 26 34 6',
  };
  const shape = (key) => `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="${SHAPES[key] || SHAPES.medium}"/></svg>`;

  // Manual dice entry for people rolling real dice.
  function entryPad(count, kind) {
    const faces = kind === 'skid' ? SKID : [1, 2, 3, 4, 5, 6];
    const got = ui.entry.map((f, i) => `<button data-do="entryDel" data-i="${i}">${die(f)}</button>`).join('');
    const full = ui.entry.length >= count;
    return `<p class="muted small">Roll ${plural(count, 'real die')} and tap what came up (${ui.entry.length}/${count}). Tap a die to remove it.</p>
      <div class="dice big">${got || '<span class="muted small">nothing entered yet</span>'}</div>
      <div class="dice big">${faces.map((f) => `<button data-do="entryAdd" data-face="${f}" ${full ? 'disabled' : ''}>${die(f)}</button>`).join('')}</div>`;
  }
  const entryValues = (kind) => ui.entry.map((f) => (kind === 'skid' ? f : Number(f)));

  // --- Header --------------------------------------------------------------

  function renderTop() {
    const s = data && S();
    const players = s ? s.players : [];
    if (ui.device !== 'shared' && s && !playerById(ui.device)) ui.device = 'shared';
    const opts = [`<option value="shared" ${ui.device === 'shared' ? 'selected' : ''}>Shared device — pass it around</option>`]
      .concat(players.map((p) => `<option value="${p.id}" ${ui.device === p.id ? 'selected' : ''}>${esc(p.name)}'s device</option>`));
    let tracker = '';
    if (DESK && s && s.phase === 'play') {
      const pips = [1, 2, 3, 4, 5, 6].map((g) => `<span class="${g === s.gearPhase ? 'now' : g < s.gearPhase ? 'done' : ''}">${g}</span>`).join('');
      tracker = `<div class="gp"><small>Round ${s.round} · gear phase</small><div class="pips">${pips}</div>
        <small>Pole: <b>${esc(s.players[s.pole].name)}</b></small></div>`;
    }
    // The single-laptop site has no other devices and no connection to watch.
    $('top').innerHTML = `${GL.local ? '' : `<span class="dot ${online ? '' : 'off'}" title="${online ? 'Connected' : 'Reconnecting'}"></span>`}
      ${DESK ? '<b class="brand">Gaslands Companion</b>' : ''}${tracker}
      ${GL.local ? '' : `<select id="device" aria-label="Who is using this device">${opts.join('')}</select>`}
      <button class="btn slim ghost" data-do="undo" ${data && data.canUndo ? '' : 'disabled'}>Undo</button>`;
  }

  // --- Setup ---------------------------------------------------------------

  function carLine(c) {
    const type = rules.vehicles[c.type];
    const guns = c.weapons.filter((w) => w.key !== 'handgun').map((w) => rules.weapons[w.key].name);
    const ups = c.upgrades.map((k) => rules.upgrades[k].name);
    return `<div class="item">
      <div><b>${esc(c.name)}</b> <span class="muted small">${esc(type.name)} · ${c.cost} cans</span>
        <div class="muted small">${esc(guns.concat(ups).join(', ') || 'Handguns only')}</div></div>
      <span><button class="x" data-do="editCar" data-car="${c.id}" aria-label="Edit">✎</button>
      <button class="x" data-do="removeCar" data-car="${c.id}" aria-label="Remove">✕</button></span>
    </div>`;
  }

  function renderSetup() {
    const s = S();
    const teams = s.players.map((p) => {
      const cars = s.cars.filter((c) => c.playerId === p.id);
      const cans = cars.reduce((n, c) => n + c.cost, 0);
      return `<section class="panel team" style="--c:${p.color}">
        <div class="item" style="background:none;padding:0">
          <h3>${esc(p.name)} <span class="muted small">${cans} cans</span></h3>
          <span><button class="x" data-do="renamePlayer" data-player="${p.id}" aria-label="Rename">✎</button>
          <button class="x" data-do="removePlayer" data-player="${p.id}" aria-label="Remove player">✕</button></span>
        </div>
        <div class="list">${cars.map(carLine).join('') || '<p class="muted small">No vehicles yet.</p>'}</div>
        <div class="row">
          <button class="btn slim" data-do="newCar" data-player="${p.id}">+ Add vehicle</button>
          <button class="btn slim" data-do="intro" data-player="${p.id}">Starter team</button>
        </div>
      </section>`;
    }).join('');

    const t = rules.tracks[s.settings.track];
    const gates = s.settings.gates || 4;
    const trackBtns = Object.entries(rules.tracks).filter(([, tr]) => !DESK || tr.tabletop).map(([key, tr]) => (
      `<button class="btn stack ${key === s.settings.track ? 'on' : ''}" data-do="track" data-track="${key}">
        ${esc(tr.name)}<small>${tr.scenario === 'race' ? `Race · ${tr.tabletop ? gates : tr.gates.length} gates` : 'Arena battle'}</small></button>`
    )).join('');
    const gateBtns = t.tabletop && t.scenario === 'race' ? `<div class="field"><label>Number of gates (the last one is the finish line)</label>
      <div class="row">${[3, 4, 5, 6].map((n) => `<button class="btn slim ${n === gates ? 'on' : ''}" data-do="gates" data-n="${n}">${n}</button>`).join('')}</div></div>` : '';
    const layout = !t.tabletop ? '' : t.scenario === 'race'
      ? `<section class="panel"><h2>Lay out the table</h2><ol class="small" style="margin:0;padding-left:1.3em;display:grid;gap:6px">
          <li>Make <b>${gates} gates</b> and number them 1 to ${gates}. Each gate is two markers exactly one Long Straight template apart. Gate ${gates} is the finish.</li>
          <li>Space the gates at least one Long Straight apart, ideally no more than three. Mark which way each one is driven through.</li>
          <li>Mark a start line, then add terrain and obstacles around the course.</li>
          <li>A car passes a gate when any part of it touches the gate line, going the right way, in order.</li>
          <li>Weapons stay locked for each car until it has passed gate 1.</li>
        </ol><p class="muted small">A 3 × 3 ft play area is common, but the rules don't set a size.</p></section>`
      : `<section class="panel"><h2>Lay out the table</h2><ol class="small" style="margin:0;padding-left:1.3em;display:grid;gap:6px">
          <li>Scatter terrain and obstacles across the table, leaving room to drive.</li>
          <li>Each player takes a table edge. When you start, the app tells you who places first.</li>
          <li>The last team with a vehicle still running wins.</li>
        </ol><p class="muted small">This setup is a simple suggestion, not a scenario from the book.</p></section>`;

    const welcome = DESK
      ? 'Add each player and build their cars, choose a scenario, lay out your table, then start. This screen walks you through every turn: whose go it is, which templates you may use, dice, collisions, shooting and wrecks.'
      : 'Add everyone who is playing, give each a team, pick a track, then start. The TV shows the track; this screen walks you through every step.';
    return `<div class="col-main"><section class="panel">
        <h2>Welcome</h2>
        <p class="muted">${welcome}</p>
      </section>
      ${teams}
      <button class="btn" data-do="newPlayer">+ Add player</button></div>
      <div class="col-side">
      <section class="panel">
        <h2>${DESK ? 'Scenario' : 'Track'}</h2>
        <div class="grid2">${trackBtns}</div>
        <p class="muted small">${esc(t.blurb)}</p>
        ${gateBtns}
        ${t.scatter ? '<button class="btn slim" data-do="shuffle">Shuffle the obstacles</button>' : ''}
      </section>
      ${layout}
      <section class="panel">
        <h2>${DESK ? 'Options' : 'Table'}</h2>
        ${t.tabletop ? '' : `<div class="field"><label for="inches">TV size (diagonal, inches) — check the 10 cm bar on the TV</label>
          <input id="inches" type="number" inputmode="decimal" min="10" max="120" step="0.5" value="${s.settings.tvInches}"></div>
        <div class="field"><label for="gateMm">Gate width (mm) — measure your Long Straight template and enter its length</label>
          <input id="gateMm" type="number" inputmode="numeric" min="80" max="300" step="1" value="${s.settings.gateMm || 170}"></div>`}
        <div class="field"><label>Dice</label>
          <div class="row">
            <button class="btn slim ${realDice() ? '' : 'on'}" data-do="dice" data-mode="app">App rolls</button>
            <button class="btn slim ${realDice() ? 'on' : ''}" data-do="dice" data-mode="real">We roll real dice</button>
          </div></div>
        ${t.scenario === 'race' ? `<label class="check"><input type="checkbox" id="respawn" ${s.settings.respawn ? 'checked' : ''}>
          <span>Free respawns <span class="muted small">— if all your vehicles are wrecked, one comes back on half hull at the end of the Gear Phase. (House rule: the book charges 3 Audience Votes.)</span></span></label>` : ''}
      </section>
      <button class="btn go" data-do="start">Start the game</button>
      ${s.players.length || s.cars.length ? '<button class="btn danger slim" data-do="wipe">Clear everything</button>' : ''}</div>`;
  }

  function carSheet() {
    const d = ui.sheet;
    const type = rules.vehicles[d.type];
    const used = d.weapons.reduce((n, k) => n + rules.weapons[k].slots, 0) + d.upgrades.reduce((n, k) => n + rules.upgrades[k].slots, 0);
    const cost = type.cost + d.weapons.reduce((n, k) => n + rules.weapons[k].cost, 0) + d.upgrades.reduce((n, k) => n + rules.upgrades[k].cost, 0);
    const types = Object.entries(rules.vehicles).map(([k, v]) => `<option value="${k}" ${k === d.type ? 'selected' : ''}>${esc(v.name)} — ${v.cost} cans</option>`).join('');
    const weaponRows = Object.entries(rules.weapons).filter(([, w]) => !w.builtin).map(([k, w]) => {
      const on = d.weapons.includes(k);
      const fits = on || used + w.slots <= type.slots;
      return `<label class="check"><input type="checkbox" data-change="weapon" value="${k}" ${on ? 'checked' : ''} ${fits ? '' : 'disabled'}>
        <span>${esc(w.name)} <span class="muted small">— ${w.dice} dice, ${esc(w.range)} range${w.ammo ? `, ${w.ammo} shots` : ''} · ${plural(w.slots, 'slot')}, ${w.cost} cans${w.note ? `<br>${esc(w.note)}` : ''}</span></span></label>`;
    }).join('');
    const upgradeRows = Object.entries(rules.upgrades).map(([k, u]) => {
      const on = d.upgrades.includes(k);
      const fits = on || used + u.slots <= type.slots;
      return `<label class="check"><input type="checkbox" data-change="upgrade" value="${k}" ${on ? 'checked' : ''} ${fits ? '' : 'disabled'}>
        <span>${esc(u.name)} <span class="muted small">— ${plural(u.slots, 'slot')}, ${u.cost} cans<br>${esc(u.note)}</span></span></label>`;
    }).join('');
    return `<div>
      <h3>${d.carId ? 'Edit vehicle' : 'New vehicle'}</h3>
      <div class="field"><label for="carName">Name</label><input id="carName" maxlength="24" placeholder="${esc(type.name)}" value="${esc(d.name)}"></div>
      <div class="field"><label for="carType">Type</label><select id="carType">${types}</select></div>
      <p class="muted small">Hull ${type.hull} · Handling ${type.handling} · Top gear ${type.maxGear} · Crew ${type.crew} · ${type.weight}weight${type.special ? `<br>${esc(type.special)}` : ''}</p>
      <div><b>Weapons and upgrades</b> <span class="muted small">${used}/${type.slots} build slots · ${cost} cans</span>
        ${weaponRows}${upgradeRows}</div>
      <div class="row"><button class="btn ghost" data-do="closeSheet">Cancel</button><button class="btn go" data-do="saveCar">Save</button></div>
    </div>`;
  }

  function nameSheet() {
    const d = ui.sheet;
    return `<div><h3>${d.playerId ? 'Rename player' : 'New player'}</h3>
      <div class="field"><label for="playerName">Name</label><input id="playerName" maxlength="16" value="${esc(d.name)}" autocomplete="off"></div>
      <div class="row"><button class="btn ghost" data-do="closeSheet">Cancel</button><button class="btn go" data-do="savePlayer">Save</button></div></div>`;
  }

  // --- Play: the prompt ----------------------------------------------------

  function lastRoll() {
    const r = S().lastRoll;
    if (!r) return '';
    return `<div class="lastroll"><span class="muted">${esc(r.title)}</span>
      ${r.dice.length ? `<div class="dice">${r.dice.map((d) => die(d.face, `${d.flag} pop`)).join('')}</div>` : ''}
      <div class="result">${esc(r.summary)}</div></div>`;
  }

  function skidDice(clickable) {
    const a = S().act;
    return a.dice.map((d, i) => {
      const flags = `${d.spent ? 'spent' : ''} ${d.cancelled ? 'cancelled' : ''} ${d.free ? 'free' : ''}`;
      const html = die(d.face, flags, d.free ? 'Free Shift from the template' : d.face);
      if (!clickable) return html;
      const sel = ui.push && ui.push.includes(i) ? 'sel' : '';
      return `<button class="${sel}" data-do="dieTap" data-i="${i}">${html}</button>`;
    }).join('');
  }

  function promptTask(t) {
    const tone = t.tone === 'bad' ? 'bad' : '';
    let body = '';
    if (t.t === 'ack') {
      body = '<button class="btn primary" data-do="ack">Done</button>';
    } else if (t.t === 'roll') {
      body = realDice()
        ? `${entryPad(t.count, 'd6')}<button class="btn primary" data-do="rollTask" ${ui.entry.length === t.count ? '' : 'disabled'}>Confirm</button>`
        : `<button class="btn primary" data-do="rollTask">Roll ${plural(t.count, 'die')}</button>`;
    } else if (t.multi) {
      body = `${t.options.map((o) => `<label class="check"><input type="checkbox" data-change="pick" value="${o.id}" ${ui.picks.includes(o.id) ? 'checked' : ''}>
        <span>${esc(o.label)} ${o.sub ? `<span class="muted small">${esc(o.sub)}</span>` : ''}</span></label>`).join('')}
        <button class="btn primary" data-do="pickMulti">${ui.picks.length ? `Confirm ${ui.picks.length}` : 'Nobody is in range'}</button>`;
    } else {
      body = t.options.map((o) => `<button class="btn opt" data-do="pick" data-id="${o.id}">${esc(o.label)}${o.sub ? `<small>${esc(o.sub)}</small>` : ''}</button>`).join('');
    }
    return `<section class="panel prompt ${tone}">${lastRoll()}<h3>${esc(t.title)}</h3><p>${esc(t.help)}</p>${body}</section>`;
  }

  function promptStep() {
    const s = S();
    const v = V();
    const a = s.act;
    const c = a.carId && carById(a.carId);
    const tplName = a.template ? rules.templates[a.template].name : '';

    if (a.step === 'car') {
      const btns = v.eligible.map((id) => {
        const x = carById(id);
        return `<button class="btn opt" data-do="pickCar" data-car="${id}">${esc(x.name)}<small>gear ${x.gear} · ${x.hazards} hazard</small></button>`;
      }).join('');
      return `<section class="panel prompt"><h3>Which vehicle goes now?</h3><p>${esc(rules.help.car)}</p>${btns}</section>`;
    }

    if (a.step === 'maneuver') {
      const btns = v.templates.map((t) => {
        const tag = t.icon === 'shift' ? '<span class="tag shift">+ free Shift</span>' : t.icon === 'hazard' ? '<span class="tag hazard">+1 hazard</span>' : '<span class="tag muted">&nbsp;</span>';
        return `<button class="btn" data-do="template" data-t="${t.key}">${shape(t.key)}${esc(t.name)}${tag}</button>`;
      }).join('');
      return `<section class="panel prompt"><h3>Pick a maneuver</h3>
        <p>${esc(c.name)} is in <b>gear ${c.gear}</b>. ${esc(rules.help.maneuver)}</p>
        <div class="tpl">${btns}</div>
        ${c.gear === 1 ? '<p class="muted small">In gear 1 you may also reverse: use any of these off the back of the car.</p>' : ''}</section>`;
    }

    if (a.step === 'skid') {
      if (ui.count === null) ui.count = Math.min(c.handling, 2);
      const picked = a.icon === 'hazard' ? `The ${tplName} is risky in this gear: 1 hazard token taken.` : a.icon === 'shift' ? `The ${tplName} is easy in this gear: you get a free Shift.` : '';
      const roll = realDice()
        ? `${ui.count ? entryPad(ui.count, 'skid') : ''}<button class="btn primary" data-do="rollSkid" ${ui.entry.length === ui.count ? '' : 'disabled'}>${ui.count ? 'Confirm' : 'Roll nothing'}</button>`
        : `<button class="btn primary" data-do="rollSkid">${ui.count ? `Roll ${plural(ui.count, 'skid die')}` : 'Roll nothing'}</button>`;
      return `<section class="panel prompt"><h3>Roll skid dice</h3>
        <p>${picked} ${esc(rules.help.skid)}</p>
        <div class="stepper">
          <button class="btn" data-do="count" data-d="-1" aria-label="Fewer">−</button>
          <b>${ui.count}</b>
          <button class="btn" data-do="count" data-d="1" aria-label="More">+</button>
        </div>
        <p class="muted small" style="text-align:center">Handling ${c.handling} · ${die('shift')} ×3 &nbsp; ${die('hazard')} ${die('spin')} ${die('slide')} on each die</p>
        ${roll}</section>`;
    }

    if (a.step === 'shift') {
      const bad = a.dice.filter((d) => d.face !== 'shift' && !d.cancelled).length;
      const canPush = !a.pushed && a.rolled > 0 && !a.dice.some((d) => d.spent || d.cancelled);
      if (ui.push) {
        const n = ui.push.length;
        const confirm = realDice() && n
          ? `${entryPad(n, 'skid')}<button class="btn primary" data-do="pushGo" ${ui.entry.length === n ? '' : 'disabled'}>Confirm re-roll</button>`
          : `<button class="btn primary" data-do="pushGo" ${n ? '' : 'disabled'}>Re-roll ${plural(n, 'die')}</button>`;
        return `<section class="panel prompt"><h3>Push it</h3>
          <p>Take 1 hazard token to re-roll any of the dice you rolled. Tap the ones to re-roll. You can only do this once per move.</p>
          <div class="dice big">${skidDice(true)}</div>
          ${confirm}<button class="btn ghost" data-do="pushCancel">Never mind</button></section>`;
      }
      return `<section class="panel prompt"><h3>${v.shifts ? `Spend ${plural(v.shifts, 'Shift')}` : 'Dice results'}</h3>
        <div class="dice big">${skidDice(true)}</div>
        <p>${v.shifts ? esc(rules.help.shift) : bad ? 'No Shifts to spend, so these results stand.' : 'Nothing bad showing.'}
        ${v.shifts && bad ? ' <b>Tap a Hazard, Spin or Slide die to cancel it.</b>' : ''}</p>
        ${v.shifts ? `<div class="grid3">
          <button class="btn stack slim" data-do="shift" data-use="up" ${c.gear < c.maxGear ? '' : 'disabled'}>Gear up<small>to ${c.gear + 1} · +1 hazard</small></button>
          <button class="btn stack slim" data-do="shift" data-use="down" ${c.gear > 1 ? '' : 'disabled'}>Gear down<small>to ${c.gear - 1} · +1 hazard</small></button>
          <button class="btn stack slim" data-do="shift" data-use="token" ${c.hazards ? '' : 'disabled'}>Drop a hazard<small>${c.hazards} on the car</small></button>
        </div>` : ''}
        <p class="muted small">Gear ${c.gear} · ${hazardPips(c)} ${bad ? `· ${plural(bad, 'more hazard token')} coming from the dice` : ''}</p>
        ${canPush ? '<button class="btn slim" data-do="pushStart">Push it — re-roll dice for 1 hazard</button>' : ''}
        <button class="btn primary" data-do="lock">${v.shifts ? 'Finished with Shifts' : 'Continue'}</button></section>`;
    }

    if (a.step === 'move') {
      const steps = [];
      if (a.slide) steps.push(`<b>Slide!</b> Put the Slide template at the far end of the ${esc(tplName)}. The car finishes at the Slide template's exit instead.`);
      steps.push(`Move ${esc(c.name)} along the <b>${esc(tplName)}</b> to its ${a.slide ? 'new ' : ''}final position.`);
      if (a.spin) steps.push('<b>Spin!</b> After moving, you may turn the car on the spot up to a quarter turn either way. (No spin if the move ended in a collision.)');
      steps.push('If the car touches another vehicle or an obstacle on the way, stop it there and tap Collision.');
      if (v.nextGate) steps.push(`If any part of the car touched the line of <b>gate ${v.nextGate}</b>, going the right way, tap the gate button.`);
      return `<section class="panel prompt"><h3>Move the car</h3>
        ${a.dice.length ? `<div class="dice">${skidDice(false)}</div>` : ''}
        <ol>${steps.map((x) => `<li>${x}</li>`).join('')}</ol>
        <p class="muted small">Hazard tokens gained this move: ${a.hazardsGained}. Now on ${c.hazards} of 6 — the app keeps count.</p>
        <div class="row">
          ${v.nextGate ? `<button class="btn" data-do="gate" data-car="${c.id}">Passed ${v.nextGate === v.gates ? 'the finish' : `gate ${v.nextGate}`}</button>` : ''}
          <button class="btn" data-do="collision" data-car="${c.id}">Collision</button>
        </div>
        <button class="btn primary" data-do="moveDone">Finished moving</button></section>`;
    }

    if (a.step === 'attack') {
      const weapons = c.weapons.map((w, i) => {
        const def = rules.weapons[w.key];
        const ok = v.weapons[i].ok;
        return `<button class="btn opt ${ui.weapon === w.id ? 'on' : ''}" data-do="weapon" data-w="${w.id}" ${ok ? '' : 'disabled'}>
          ${esc(def.name)}<small>${ok ? `${def.dice} dice · ${esc(def.range)}${def.ammo ? ` · ${w.ammo} left` : ''}` : esc(v.weapons[i].why)}</small></button>`;
      }).join('');
      const targets = v.targets.map((id) => {
        const x = carById(id);
        return `<button class="btn opt ${ui.target === id ? 'on' : ''}" data-do="target" data-car="${id}" style="--c:${playerById(x.playerId).color}">
          ${esc(x.name)}<small>hull ${x.hull} · gear ${x.gear}</small></button>`;
      }).join('');
      const w = ui.weapon && c.weapons.find((x) => x.id === ui.weapon);
      const note = w && rules.weapons[w.key].note;
      return `<section class="panel prompt">${lastRoll()}<h3>Attack</h3>
        <p>${esc(rules.help.attack)} <b>${plural(a.shots, 'shot')} left.</b></p>
        <div class="list">${weapons}</div>
        ${note ? `<p class="muted small">${esc(note)}</p>` : ''}
        ${ui.weapon ? `<p class="muted small">Target:</p><div class="list">${targets}</div>
          <label class="check"><input type="checkbox" data-change="cover" ${ui.cover ? 'checked' : ''}><span>Target is in cover <span class="muted small">(hits need 5+)</span></span></label>` : ''}
        <div class="row">
          <button class="btn ghost" data-do="endAttack">${a.fired.length ? 'Done attacking' : 'No attack'}</button>
          <button class="btn primary" data-do="fire" ${ui.weapon && ui.target ? '' : 'disabled'}>Fire!</button>
        </div></section>`;
    }
    return '';
  }

  function collisionSheet() {
    const d = ui.sheet;
    const me = carById(d.carId);
    const others = S().cars.filter((c) => !c.wrecked && c.id !== me.id);
    if (!d.target) {
      return `<div><h3>${esc(me.name)} hit…</h3>
        ${others.map((c) => `<button class="btn opt" data-do="collTarget" data-id="${c.id}">${esc(c.name)}<small>${esc(playerById(c.playerId).name)}</small></button>`).join('')}
        <button class="btn opt" data-do="collObstacle" data-w="light">A small obstacle<small>barrels, debris, a bike wreck</small></button>
        <button class="btn opt" data-do="collObstacle" data-w="middle">An obstacle<small>rocks, a car wreck</small></button>
        <button class="btn opt" data-do="collObstacle" data-w="heavy">A big obstacle<small>a wall, a building, a truck wreck</small></button>
        <button class="btn ghost" data-do="closeSheet">Cancel</button></div>`;
    }
    const them = carById(d.target);
    return `<div><h3>How did they hit?</h3>
      <p class="muted small">Look at which edges are touching.</p>
      <button class="btn opt" data-do="collKind" data-k="head">Head-on<small>front against front</small></button>
      <button class="btn opt" data-do="collKind" data-k="tbone">T-bone<small>a side is involved</small></button>
      <button class="btn opt" data-do="collKind" data-k="tailgate">Tailgate<small>${esc(me.name)} hit ${esc(them.name)}'s rear</small></button>
      <button class="btn ghost" data-do="closeSheet">Cancel</button></div>`;
  }

  // --- Play: dashboard -----------------------------------------------------

  function carCard(c) {
    const s = S();
    const p = playerById(c.playerId);
    const active = s.act && s.act.carId === c.id;
    const pct = Math.max(0, Math.round((c.hull / c.maxHull) * 100));
    const guns = c.weapons.filter((w) => w.key !== 'handgun').map((w) => {
      const def = rules.weapons[w.key];
      return `${def.name}${def.ammo ? ` (${w.ammo})` : ''}`;
    }).concat(c.upgrades.map((k) => rules.upgrades[k].name));
    const race = V().scenario === 'race';
    const status = c.wrecked ? 'WRECKED' : c.onFire ? '🔥 on fire' : c.activated ? 'has gone' : c.gear >= s.gearPhase ? 'to go' : 'too slow this phase';
    return `<div class="car ${active ? 'active' : ''} ${c.wrecked ? 'wrecked' : ''}" style="--c:${p.color}">
      <div class="head"><b>${esc(c.name)}</b><span class="muted small">${status}</span></div>
      <div class="stats"><span class="gear">Gear ${c.gear}</span>${hazardPips(c)}
        <span class="small">Hull <b>${Math.max(0, c.hull)}</b>/${c.maxHull}</span>
        ${race ? `<span class="small muted">Gate ${c.gate}/${V().gates}</span>` : ''}</div>
      <div class="bar ${pct <= 34 ? 'low' : ''}"><i style="width:${pct}%"></i></div>
      <div class="muted small">${esc(rules.vehicles[c.type].name)} · handling ${c.handling} · crew ${c.crew}${guns.length ? ` · ${esc(guns.join(', '))}` : ''}</div>
      ${c.wrecked ? '' : `<details data-keep="${c.id}"><summary>Fix or adjust</summary>
        <div class="adj">
          ${[['gear', 'Gear'], ['hazards', 'Hazard tokens'], ['hull', 'Hull']].map(([f, label]) => `<span>${label}</span>
            <button class="btn" data-do="adjust" data-car="${c.id}" data-f="${f}" data-d="-1">−</button>
            <button class="btn" data-do="adjust" data-car="${c.id}" data-f="${f}" data-d="1">+</button>`).join('')}
        </div>
        <div class="row" style="margin-top:8px">
          <button class="btn slim" data-do="collision" data-car="${c.id}">Collision</button>
          ${race && c.gate < V().gates ? `<button class="btn slim" data-do="gate" data-car="${c.id}">Passed gate ${c.gate + 1}</button>` : ''}
        </div></details>`}
    </div>`;
  }

  function renderPlay() {
    const s = S();
    const v = V();
    const actor = playerById(v.actor);
    const mine = ui.device === 'shared' || !v.actor || v.actor === ui.device;
    const color = actor ? actor.color : 'var(--amber)';
    const pole = s.players[s.pole];
    const stepIdx = s.queue.length || !s.act ? -1 : STEPS.findIndex(([k]) => k === s.act.step);
    const activeCar = s.act && s.act.carId && carById(s.act.carId);

    let prompt;
    if (!mine) {
      prompt = `<section class="panel waiting">${lastRoll()}<p>Waiting for <b>${esc(actor.name)}</b></p><p class="muted">${esc(v.headline)}</p></section>`;
    } else if (s.queue.length) {
      prompt = promptTask(s.queue[0]);
    } else if (s.act) {
      prompt = promptStep();
    } else {
      prompt = '';
    }

    const order = ui.device === 'shared' ? s.players : s.players.slice().sort((a, b) => (b.id === ui.device) - (a.id === ui.device));
    const cards = order.map((p) => s.cars.filter((c) => c.playerId === p.id).map(carCard).join('')).join('');

    return `<div class="col-main" style="--c:${color}">
      <div class="turn">
        <div><span class="small">${ui.device === 'shared' && actor ? 'Pass to' : actor ? 'Up now' : ''}</span>
          <b>${actor ? esc(actor.name) : 'Everyone'}</b>
          <span class="small">${activeCar ? esc(activeCar.name) : ''}</span></div>
        <div class="phase">Gear phase ${s.gearPhase}<small>Round ${s.round} · pole: ${esc(pole.name)}</small></div>
      </div>
      ${stepIdx >= 0 ? `<div class="steps">${STEPS.map(([, label], i) => `<span class="${i === stepIdx ? 'now' : i < stepIdx ? 'done' : ''}">${label}</span>`).join('')}</div>` : ''}
      ${prompt}
      ${DESK ? '<button class="btn danger slim" data-do="endGame">End game and go back to the garage</button>' : ''}
    </div>
    <div class="col-side">
    <div class="list">${cards}</div>
    <section class="panel"><h2>What happened</h2>
      <div class="log">${s.log.slice().reverse().map((l) => `<div>${esc(l)}</div>`).join('')}</div></section>
    ${DESK ? '' : '<button class="btn danger slim" data-do="endGame">End game and go back to the garage</button>'}</div>`;
  }

  function renderOver() {
    const s = S();
    const p = s.winner && playerById(s.winner.playerId);
    return `<div class="col-main"><section class="panel prompt" style="--c:${p ? p.color : 'var(--amber)'};text-align:center">
        <h3>${p ? `${esc(p.name)} wins!` : 'Game over'}</h3><p>${esc(s.winner ? s.winner.text : '')}</p>
        <button class="btn primary" data-do="endGame">Back to the garage</button></section></div>
      <div class="col-side"><section class="panel"><h2>What happened</h2>
        <div class="log">${s.log.slice().reverse().map((l) => `<div>${esc(l)}</div>`).join('')}</div></section></div>`;
  }

  // --- Render --------------------------------------------------------------

  function renderSheet() {
    const el = $('sheet');
    if (!ui.sheet) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    el.innerHTML = ui.sheet.kind === 'car' ? carSheet() : ui.sheet.kind === 'name' ? nameSheet() : collisionSheet();
  }

  function render() {
    if (!data) return;
    const s = S();
    const head = s.queue[0];
    const key = [s.phase, head ? `${head.t}:${head.purpose}:${head.title}` : '', s.act ? `${s.act.carId}:${s.act.step}` : '', V().actor].join('|');
    if (key !== ui.key) {
      ui.key = key;
      Object.assign(ui, fresh());
      if (ui.sheet && ui.sheet.kind === 'collision') ui.sheet = null;
    }
    if (DESK && s.phase === 'setup' && !rules.tracks[s.settings.track].tabletop && !deskTrackSet) {
      deskTrackSet = true;
      act({ type: 'settings', patch: { track: 'table' } });
    }
    renderTop();
    const main = $('main');
    const open = [...main.querySelectorAll('details[open]')].map((d) => d.dataset.keep);
    const focusId = document.activeElement && document.activeElement.id;
    if (focusId === 'inches' || focusId === 'gateMm') return; // do not redraw under someone typing
    main.innerHTML = s.phase === 'setup' ? renderSetup() : s.phase === 'play' ? renderPlay() : renderOver();
    for (const d of main.querySelectorAll('details')) if (open.includes(d.dataset.keep)) d.open = true;
  }

  // --- Events --------------------------------------------------------------

  const handlers = {
    undo: () => act({ type: 'undo' }),
    newPlayer: () => { ui.sheet = { kind: 'name', name: '' }; renderSheet(); $('playerName').focus(); },
    renamePlayer: (d) => { ui.sheet = { kind: 'name', playerId: d.player, name: playerById(d.player).name }; renderSheet(); $('playerName').focus(); },
    savePlayer: async () => {
      const name = $('playerName').value;
      const ok = ui.sheet.playerId
        ? await act({ type: 'editPlayer', playerId: ui.sheet.playerId, name })
        : await act({ type: 'addPlayer', name });
      if (ok) { ui.sheet = null; renderSheet(); }
    },
    removePlayer: (d) => confirm(`Remove ${playerById(d.player).name} and their vehicles?`) && act({ type: 'removePlayer', playerId: d.player }),
    newCar: (d) => { ui.sheet = { kind: 'car', playerId: d.player, name: '', type: 'car', weapons: [], upgrades: [] }; renderSheet(); },
    editCar: (d) => {
      const c = carById(d.car);
      ui.sheet = {
        kind: 'car', carId: c.id, playerId: c.playerId, name: c.name, type: c.type,
        weapons: c.weapons.filter((w) => w.key !== 'handgun').map((w) => w.key), upgrades: c.upgrades.slice(),
      };
      renderSheet();
    },
    saveCar: async () => {
      const d = ui.sheet;
      d.name = $('carName').value;
      if (await act({ type: 'saveCar', carId: d.carId, playerId: d.playerId, name: d.name, vehicle: d.type, weapons: d.weapons, upgrades: d.upgrades })) {
        ui.sheet = null;
        renderSheet();
      }
    },
    removeCar: (d) => act({ type: 'removeCar', carId: d.car }),
    intro: (d) => act({ type: 'introTeam', playerId: d.player }),
    track: (d) => act({ type: 'settings', patch: { track: d.track } }),
    gates: (d) => act({ type: 'settings', patch: { gates: Number(d.n) } }),
    shuffle: () => act({ type: 'settings', patch: { seed: 1 + Math.floor(Math.random() * 99999) } }),
    dice: (d) => act({ type: 'settings', patch: { dice: d.mode } }),
    start: () => act({ type: 'start' }),
    wipe: () => confirm('Remove all players and vehicles?') && act({ type: 'wipe' }),
    endGame: () => (S().phase === 'over' || confirm('End this game? Teams are kept.')) && act({ type: 'endGame' }),
    closeSheet: () => { ui.sheet = null; renderSheet(); },

    ack: () => act({ type: 'ack' }),
    rollTask: () => act(realDice() ? { type: 'roll', values: entryValues('d6') } : { type: 'roll' }),
    pick: (d) => act({ type: 'pick', choices: [d.id] }),
    pickMulti: () => act({ type: 'pick', choices: ui.picks }),
    pickCar: (d) => act({ type: 'pickCar', carId: d.car }),
    template: (d) => act({ type: 'pickTemplate', template: d.t }),
    count: (d) => {
      const c = carById(S().act.carId);
      ui.count = Math.max(0, Math.min(c.handling, ui.count + Number(d.d)));
      ui.entry = ui.entry.slice(0, ui.count);
      render();
    },
    rollSkid: () => act(realDice() ? { type: 'rollSkid', count: ui.count, values: entryValues('skid') } : { type: 'rollSkid', count: ui.count }),
    entryAdd: (d) => { ui.entry.push(d.face); render(); },
    entryDel: (d) => { ui.entry.splice(Number(d.i), 1); render(); },
    dieTap: (d) => {
      const i = Number(d.i);
      const x = S().act.dice[i];
      if (ui.push) {
        if (x.free) return toast('The free Shift from the template cannot be re-rolled.');
        ui.push = ui.push.includes(i) ? ui.push.filter((n) => n !== i) : ui.push.concat(i);
        ui.entry = [];
        return render();
      }
      if (x.face === 'shift' || x.cancelled) return null;
      return act({ type: 'spendShift', use: 'cancel', die: i });
    },
    shift: (d) => act({ type: 'spendShift', use: d.use }),
    pushStart: () => { ui.push = []; ui.entry = []; render(); },
    pushCancel: () => { ui.push = null; ui.entry = []; render(); },
    pushGo: async () => {
      const a = { type: 'pushIt', dice: ui.push };
      if (realDice()) a.values = entryValues('skid');
      if (await act(a)) { ui.push = null; ui.entry = []; render(); }
    },
    lock: () => act({ type: 'lockDice' }),
    gate: (d) => act({ type: 'passGate', carId: d.car }),
    moveDone: () => act({ type: 'moveDone' }),
    weapon: (d) => { ui.weapon = d.w; const t = V().targets; if (t.length === 1) ui.target = t[0]; render(); },
    target: (d) => { ui.target = d.car; render(); },
    fire: async () => {
      if (await act({ type: 'attack', weaponId: ui.weapon, targetId: ui.target, cover: ui.cover })) { ui.weapon = null; ui.target = null; ui.cover = false; }
    },
    endAttack: () => act({ type: 'endAttack' }),
    adjust: (d) => act({ type: 'adjust', carId: d.car, field: d.f, delta: Number(d.d) }),

    collision: (d) => { ui.sheet = { kind: 'collision', carId: d.car, target: null }; renderSheet(); },
    collTarget: (d) => { ui.sheet.target = d.id; renderSheet(); },
    collObstacle: async (d) => {
      const carId = ui.sheet.carId;
      ui.sheet = null;
      renderSheet();
      await act({ type: 'collide', carId, target: 'obstacle', weight: d.w });
    },
    collKind: async (d) => {
      const { carId, target } = ui.sheet;
      ui.sheet = null;
      renderSheet();
      await act({ type: 'collide', carId, target, kind: d.k });
    },
  };

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-do]');
    if (!el || el.disabled) return;
    const fn = handlers[el.dataset.do];
    if (fn) fn(el.dataset);
  });

  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.id === 'device') {
      ui.device = el.value;
      localStorage.setItem('gl_device', ui.device);
      render();
    } else if (el.id === 'inches') {
      act({ type: 'settings', patch: { tvInches: Number(el.value) } });
      el.blur();
    } else if (el.id === 'gateMm') {
      act({ type: 'settings', patch: { gateMm: Number(el.value) } });
      el.blur();
    } else if (el.id === 'respawn') {
      act({ type: 'settings', patch: { respawn: el.checked } });
    } else if (el.id === 'carType') {
      ui.sheet.name = $('carName').value;
      ui.sheet.type = el.value;
      ui.sheet.weapons = [];
      ui.sheet.upgrades = [];
      renderSheet();
    } else if (el.dataset.change === 'weapon' || el.dataset.change === 'upgrade') {
      const list = el.dataset.change === 'weapon' ? 'weapons' : 'upgrades';
      ui.sheet.name = $('carName').value;
      ui.sheet[list] = el.checked ? ui.sheet[list].concat(el.value) : ui.sheet[list].filter((k) => k !== el.value);
      renderSheet();
    } else if (el.dataset.change === 'pick') {
      ui.picks = el.checked ? ui.picks.concat(el.value) : ui.picks.filter((k) => k !== el.value);
      render();
    } else if (el.dataset.change === 'cover') {
      ui.cover = el.checked;
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.id === 'playerName') { handlers.savePlayer(); return; }
    if (!DESK || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
    if (e.key === 'Escape' && ui.sheet) { handlers.closeSheet(); return; }
    const scope = ui.sheet ? $('sheet') : $('main');
    // Number keys pick the numbered choices in the current prompt (or open sheet).
    if (/^[1-9]$/.test(e.key)) {
      const choices = [...scope.querySelectorAll(ui.sheet ? '.btn.opt' : '.prompt .tpl .btn, .prompt .btn.opt')];
      const el = choices[Number(e.key) - 1];
      if (el && !el.disabled) { e.preventDefault(); el.click(); }
      return;
    }
    // Enter or Space presses the main button, unless a button already has focus.
    if ((e.key === 'Enter' || e.key === ' ') && tag !== 'button' && tag !== 'a') {
      const el = scope.querySelector(ui.sheet ? '.btn.go' : '.prompt .btn.primary:not([disabled])');
      if (el) { e.preventDefault(); el.click(); }
    }
  });

  GL.connect((d) => { data = d; render(); }, (ok) => { if (ok !== online) { online = ok; if (data) renderTop(); } });
})();
