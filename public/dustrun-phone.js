// Dust Run phone controller: works as one shared device passed around,
// or one phone per player.

(() => {
  const { esc, send } = GL;
  const $ = (id) => document.getElementById(id);
  let data = null;
  let online = false;
  let device = localStorage.getItem('dr_device') || 'shared';

  const S = () => data.state;
  const V = () => data.view;
  const playerById = (id) => S().players.find((p) => p.id === id);

  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { t.hidden = true; }, 3000);
  }
  async function act(action) {
    try { await send(action); return true; } catch (e) { toast(e.message); return false; }
  }

  function renderTop() {
    const players = data ? S().players : [];
    if (device !== 'shared' && data && !playerById(device)) device = 'shared';
    const opts = [`<option value="shared" ${device === 'shared' ? 'selected' : ''}>Shared device — pass it around</option>`]
      .concat(players.map((p) => `<option value="${p.id}" ${device === p.id ? 'selected' : ''}>${esc(p.name)}'s device</option>`));
    $('top').innerHTML = `<span class="dot ${online ? '' : 'off'}"></span>
      <select id="device">${opts.join('')}</select>
      <a class="btn slim ghost" href="/games" style="text-decoration:none">Games</a>
      <button class="btn slim ghost" data-do="undo" ${data && data.canUndo ? '' : 'disabled'}>Undo</button>`;
  }

  function cardFace(card, color) {
    const word = card.kind !== 'move' || card.n === 8;
    const inner = card.kind === 'move' && !word ? `${card.n}${card.n === 1 || card.n === 6 ? '<small>launch</small>' : ''}`
      : card.kind === 'move' ? 'NITRO<small>8 spaces</small>' : card.kind === 'back' ? 'BACK 3' : 'DRAW AGAIN';
    return `<div class="card-face ${word ? 'word' : ''}" style="--c:${color}"><div>${inner}</div></div>`;
  }

  function where(r, loopLen, fin) {
    if (r.steps < 0) return 'in the pit';
    if (r.steps >= fin) return 'home';
    if (r.steps >= loopLen) return `home lane ${r.steps - loopLen + 1}/4`;
    return `${r.steps + 1} of ${loopLen} around`;
  }

  function renderSetup() {
    const s = S();
    const list = s.players.map((p) => `<div class="item" style="border-left:6px solid ${p.color}">
      <b>${esc(p.name)}</b><span><button class="x" data-do="rename" data-id="${p.id}">✎</button>
      <button class="x" data-do="remove" data-id="${p.id}">✕</button></span></div>`).join('');
    return `<section class="panel">
      <h2>Dust Run</h2>
      <p class="muted">An original racing card game. Draw a card, move a racer, bump rivals back to the pit, and get all three of your racers around the loop and up your home lane — landing exactly on the last space.</p>
      <ul class="muted small" style="margin:0;padding-left:1.2em;display:grid;gap:4px">
        <li>Racers leave the pit only on a <b>1</b> or a <b>6</b>.</li>
        <li>Land on a rival and they go back to their pit.</li>
        <li>A <b>6</b> or <b>Draw again</b> gives you another turn. <b>Back 3</b> moves a racer backwards.</li>
        <li>You can't pass your own racers' spaces, and you can't overshoot home.</li>
      </ul></section>
      <section class="panel"><h2>Players (2–4)</h2><div class="list">${list || '<p class="muted small">Nobody yet.</p>'}</div>
        <button class="btn" data-do="add">+ Add player</button></section>
      <button class="btn go" data-do="start" ${s.players.length >= 2 ? '' : 'disabled'}>Start the game</button>`;
  }

  function renderPlay() {
    const s = S();
    const v = V();
    const actor = playerById(v.actor);
    const mine = device === 'shared' || device === v.actor;
    const color = actor ? actor.color : '#f2b134';
    let body = '';
    if (s.phase === 'over') {
      body = `<section class="panel prompt" style="text-align:center"><h3>${esc(actor.name)} wins!</h3>
        <button class="btn primary" data-do="end">Play again</button></section>`;
    } else if (!mine) {
      body = `<section class="panel waiting">${s.card ? cardFace(s.card, color) : ''}<p><b>${esc(actor.name)}</b> is playing</p></section>`;
    } else if (!s.card) {
      body = `<section class="panel prompt"><h3>${esc(actor.name)}, your go</h3>
        <button class="btn primary" data-do="draw">Draw a card</button></section>`;
    } else if (s.moves.length) {
      const btns = s.moves.map((m) => {
        const r = s.racers.find((x) => x.id === m.racerId);
        const sub = m.launch ? 'launch from the pit' : m.to === 44 ? 'go home!' : m.to >= 40 ? 'up the home lane' : `to space ${m.to + 1}`;
        const bump = m.bump ? ` · bumps ${esc(playerById(s.racers.find((x) => x.id === m.bump).playerId).name)}` : '';
        return `<button class="btn opt" data-do="move" data-id="${m.racerId}">Racer ${r.n}<small>${sub}${bump}</small></button>`;
      }).join('');
      body = `<section class="panel prompt">${cardFace(s.card, color)}<h3>Pick a racer</h3>${btns}</section>`;
    } else {
      const again = s.card.kind === 'again';
      body = `<section class="panel prompt">${cardFace(s.card, color)}
        <h3>${again ? 'Draw again!' : 'No move'}</h3>
        <p class="muted">${again ? 'Take another turn.' : 'None of your racers can use that card.'}</p>
        <button class="btn primary" data-do="pass">${again ? 'Draw again' : 'Pass'}</button></section>`;
    }

    const teams = s.players.map((p) => {
      const rs = s.racers.filter((r) => r.playerId === p.id);
      const chips = rs.map((r) => `<i style="--c:${p.color}" class="${r.steps < 0 ? 'off' : ''}">${r.n}</i>`).join('');
      return `<div class="item" style="border-left:6px solid ${p.color}"><span><b>${esc(p.name)}</b>
        <span class="muted small"> ${rs.map((r) => `${r.n}: ${where(r, 40, 44)}`).join(' · ')}</span></span>
        <span class="chipset">${chips}</span></div>`;
    }).join('');

    return `<div style="--c:${color};display:grid;gap:12px">
      <div class="turn"><div><span class="small">${device === 'shared' ? 'Pass to' : 'Up now'}</span><b>${esc(actor.name)}</b></div>
        <div class="phase">Deck ${s.deck.length}<small>${s.discard.length} discarded</small></div></div>
      ${body}</div>
      <section class="panel"><h2>Racers</h2><div class="list">${teams}</div></section>
      <section class="panel"><h2>What happened</h2><div class="log">${s.log.slice().reverse().map((l) => `<div>${esc(l)}</div>`).join('')}</div></section>
      <button class="btn danger slim" data-do="end">End game</button>`;
  }

  function render() {
    if (!data) return;
    renderTop();
    const phase = S().phase;
    $('main').innerHTML = phase === 'setup' ? renderSetup() : renderPlay();
  }

  const handlers = {
    undo: () => act({ type: 'undo' }),
    add: () => { const name = prompt('Player name?', ''); if (name !== null) act({ type: 'addPlayer', name }); },
    rename: (d) => { const name = prompt('New name?', playerById(d.id).name); if (name) act({ type: 'renamePlayer', playerId: d.id, name }); },
    remove: (d) => act({ type: 'removePlayer', playerId: d.id }),
    start: () => act({ type: 'start' }),
    draw: () => act({ type: 'draw' }),
    move: (d) => act({ type: 'move', racerId: d.id }),
    pass: () => act({ type: 'pass' }),
    end: () => (S().phase === 'over' || confirm('End this game? Players are kept.')) && act({ type: 'endGame' }),
  };

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-do]');
    if (!el || el.disabled) return;
    const fn = handlers[el.dataset.do];
    if (fn) fn(el.dataset);
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'device') {
      device = e.target.value;
      localStorage.setItem('dr_device', device);
      render();
    }
  });

  GL.connect((d) => { data = d; render(); }, (ok) => { online = ok; if (data) renderTop(); });
})();
