// TV play surface: draws the track at real-world scale and shows a slim status
// strip along each long edge (one facing each side of the table).

(async () => {
  const rules = await GL.loadRules();
  const { esc, die } = GL;
  const $ = (id) => document.getElementById(id);
  const canvas = $('track');
  const field = $('field');
  let data = null;
  let join = null;
  let drawnKey = '';
  let mm = 2;

  let GATE_MM = 170;     // gate width, from settings: one Long Straight
  const LANE_MM = 185;
  const CAR_MM = [72, 32];

  function rng(seed) {
    let a = (seed * 2654435761) >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function measure() {
    const inches = (data && data.state.settings.tvInches) || 40;
    mm = Math.hypot(window.innerWidth, window.innerHeight) / (inches * 25.4);
    document.documentElement.style.setProperty('--mm', `${mm}px`);
  }

  // --- Track drawing -------------------------------------------------------

  function lanePath(ctx, pts, closed, W, H) {
    const p = pts.map(([x, y]) => [x * W, y * H]);
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    ctx.beginPath();
    if (closed) {
      const n = p.length;
      const m0 = mid(p[n - 1], p[0]);
      ctx.moveTo(m0[0], m0[1]);
      for (let i = 0; i < n; i++) {
        const m = mid(p[i], p[(i + 1) % n]);
        ctx.quadraticCurveTo(p[i][0], p[i][1], m[0], m[1]);
      }
      ctx.closePath();
    } else {
      ctx.moveTo(p[0][0], p[0][1]);
      for (let i = 1; i < p.length - 1; i++) {
        const m = mid(p[i], p[i + 1]);
        ctx.quadraticCurveTo(p[i][0], p[i][1], m[0], m[1]);
      }
      ctx.lineTo(p[p.length - 1][0], p[p.length - 1][1]);
    }
  }

  function ground(ctx, W, H, rand) {
    ctx.fillStyle = '#7a5a36';
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 26; i++) {
      const x = rand() * W, y = rand() * H, r = (40 + rand() * 120) * mm;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      const dark = rand() < 0.5;
      g.addColorStop(0, dark ? 'rgba(50,34,18,0.28)' : 'rgba(190,150,96,0.2)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    const specks = Math.round((W * H) / 260);
    for (let i = 0; i < specks; i++) {
      ctx.fillStyle = rand() < 0.5 ? 'rgba(40,26,12,0.22)' : 'rgba(226,196,150,0.2)';
      const s = (0.4 + rand() * 1.1) * mm;
      ctx.fillRect(rand() * W, rand() * H, s, s);
    }
  }

  function chequer(ctx, len, depth) {
    const sq = depth / 2;
    const n = Math.round(len / sq);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < 2; j++) {
        ctx.fillStyle = (i + j) % 2 ? '#17130f' : '#f4ecd8';
        ctx.fillRect(-depth / 2 + j * sq, -len / 2 + (i * len) / n, sq, len / n + 0.5);
      }
    }
  }

  function badge(ctx, x, y, text, fill, ink) {
    const r = 9 * mm;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 0.8 * mm;
    ctx.strokeStyle = '#17130f';
    ctx.stroke();
    ctx.fillStyle = ink;
    ctx.font = `700 ${r * 1.25}px "Arial Narrow", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y + r * 0.06);
  }

  function gate(ctx, g, n, W, H, hot) {
    const x = g.x * W, y = g.y * H, len = GATE_MM * mm;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((g.angle * Math.PI) / 180);
    if (g.finish) {
      chequer(ctx, len, 9 * mm);
    } else {
      ctx.strokeStyle = hot || '#f4ecd8';
      ctx.lineWidth = (hot ? 2.4 : 1.6) * mm;
      ctx.setLineDash([7 * mm, 4 * mm]);
      ctx.beginPath();
      ctx.moveTo(0, -len / 2);
      ctx.lineTo(0, len / 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // direction arrow
    ctx.fillStyle = 'rgba(244,236,216,0.55)';
    ctx.beginPath();
    ctx.moveTo(22 * mm, 0);
    ctx.lineTo(10 * mm, -7 * mm);
    ctx.lineTo(10 * mm, 7 * mm);
    ctx.fill();
    // pylons
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(0, (s * len) / 2, 5 * mm, 0, Math.PI * 2);
      ctx.fillStyle = hot || '#e4572e';
      ctx.fill();
      ctx.lineWidth = 1.2 * mm;
      ctx.strokeStyle = '#f4ecd8';
      ctx.stroke();
    }
    ctx.restore();
    // number, kept upright and pushed towards the middle of the screen
    const a = (g.angle * Math.PI) / 180;
    let nx = -Math.sin(a), ny = Math.cos(a);
    if ((0.5 - g.x) * nx * W + (0.5 - g.y) * ny * H < 0) { nx = -nx; ny = -ny; }
    const off = len / 2 + 14 * mm;
    badge(ctx, x + nx * off, y + ny * off, g.finish ? 'F' : String(n), g.finish ? '#f4ecd8' : hot || '#f2b134', '#17130f');
  }

  function grid(ctx, st, W, H) {
    ctx.save();
    ctx.translate(st.x * W, st.y * H);
    ctx.rotate((st.angle * Math.PI) / 180);
    ctx.strokeStyle = 'rgba(244,236,216,0.5)';
    ctx.lineWidth = 0.9 * mm;
    const [l, w] = CAR_MM;
    for (let row = 0; row < 2; row++) {
      for (const side of [-1, 1]) {
        const cx = -(14 + l / 2 + row * (l + 16)) * mm;
        const cy = side * 34 * mm;
        ctx.strokeRect(cx - (l / 2) * mm, cy - (w / 2 + 4) * mm, l * mm, (w + 8) * mm);
      }
    }
    ctx.restore();
  }

  function rock(ctx, x, y, r, rand) {
    const n = 9;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const rr = r * (0.72 + rand() * 0.38);
      ctx[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fillStyle = '#3d3329';
    ctx.fill();
    ctx.lineWidth = 1.2 * mm;
    ctx.strokeStyle = '#1d1712';
    ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const a = Math.PI * 1.05 + (i / 4) * Math.PI * 0.9;
      const rr = r * (0.3 + rand() * 0.25);
      ctx[i ? 'lineTo' : 'moveTo'](x - r * 0.12 + Math.cos(a) * rr, y - r * 0.12 + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fillStyle = '#5b4d3e';
    ctx.fill();
  }

  function obstacle(ctx, o, W, H, rand) {
    const x = o.x * W, y = o.y * H;
    if (o.kind === 'wall') {
      const w = o.w * mm, h = o.h * mm;
      ctx.save();
      ctx.translate(x, y);
      ctx.beginPath();
      ctx.roundRect(-w / 2, -h / 2, w, h, h / 2);
      ctx.fillStyle = '#3d3329';
      ctx.fill();
      ctx.lineWidth = 1.4 * mm;
      ctx.strokeStyle = '#1d1712';
      ctx.stroke();
      ctx.clip();
      ctx.strokeStyle = 'rgba(242,177,52,0.75)';
      ctx.lineWidth = 5 * mm;
      for (let i = -w; i < w; i += 16 * mm) {
        ctx.beginPath();
        ctx.moveTo(i, h);
        ctx.lineTo(i + h * 2, -h);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }
    if (o.kind === 'wreck') {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rand() * Math.PI);
      const l = o.r * 2.1 * mm, w = o.r * 1.0 * mm;
      ctx.beginPath();
      ctx.roundRect(-l / 2, -w / 2, l, w, w * 0.25);
      ctx.fillStyle = '#2b2520';
      ctx.fill();
      ctx.lineWidth = 1.2 * mm;
      ctx.strokeStyle = '#8a3b1c';
      ctx.stroke();
      ctx.fillStyle = '#4a2a18';
      ctx.fillRect(-l * 0.18, -w * 0.36, l * 0.36, w * 0.72);
      ctx.restore();
      return;
    }
    rock(ctx, x, y, o.r * mm, rand);
  }

  function scatter(t, seed, W, H) {
    if (!t.scatter) return t.obstacles;
    const rand = rng(seed * 7919 + 13);
    const out = [];
    for (let tries = 0; out.length < t.scatter && tries < 400; tries++) {
      const o = { x: 0.14 + rand() * 0.72, y: 0.18 + rand() * 0.64, r: 24 + rand() * 20, kind: rand() < 0.35 ? 'wreck' : 'rock' };
      const clear = (p, gap) => Math.hypot((p.x - o.x) * W, (p.y - o.y) * H) > gap * mm;
      if (out.every((p) => clear(p, 150)) && (t.starts || []).every((p) => clear(p, 170))) out.push(o);
    }
    return out;
  }

  function draw() {
    const s = data.state;
    const t = rules.tracks[s.settings.track];
    const W = field.clientWidth, H = field.clientHeight;
    const active = s.act && s.act.carId && s.cars.find((c) => c.id === s.act.carId);
    const hotGate = s.phase === 'play' && active ? active.gate : -1;
    const hotColor = active ? (s.players.find((p) => p.id === active.playerId) || {}).color : null;
    GATE_MM = s.settings.gateMm || 170;
    const key = [s.settings.track, s.settings.seed, s.settings.tvInches, GATE_MM, W, H, hotGate, hotColor].join('|');
    if (key === drawnKey) return;
    drawnKey = key;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const rand = rng(s.settings.seed);
    ground(ctx, W, H, rand);

    if (t.lane) {
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      lanePath(ctx, t.lane, t.closed, W, H);
      ctx.strokeStyle = 'rgba(38,28,18,0.5)';
      ctx.lineWidth = LANE_MM * mm;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(20,14,8,0.22)';
      for (const w of [LANE_MM * 0.42, LANE_MM * 0.16]) {
        ctx.lineWidth = w * mm;
        ctx.stroke();
      }
      ctx.setLineDash([10 * mm, 14 * mm]);
      ctx.strokeStyle = 'rgba(244,236,216,0.2)';
      ctx.lineWidth = 1.2 * mm;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    for (const o of scatter(t, s.settings.seed, W, H)) obstacle(ctx, o, W, H, rand);

    if (t.start) {
      grid(ctx, t.start, W, H);
      const closing = t.gates.some((g) => g.finish && g.x === t.start.x && g.y === t.start.y);
      if (!closing) {
        ctx.save();
        ctx.translate(t.start.x * W, t.start.y * H);
        ctx.rotate((t.start.angle * Math.PI) / 180);
        ctx.strokeStyle = '#f4ecd8';
        ctx.lineWidth = 2.4 * mm;
        ctx.beginPath();
        ctx.moveTo(0, (-GATE_MM / 2) * mm);
        ctx.lineTo(0, (GATE_MM / 2) * mm);
        ctx.stroke();
        ctx.restore();
      }
    }
    t.gates.forEach((g, i) => gate(ctx, g, i + 1, W, H, i === hotGate ? hotColor : null));

    (t.starts || []).forEach((st, i) => {
      ctx.save();
      ctx.translate(st.x * W, st.y * H);
      ctx.rotate((st.angle * Math.PI) / 180);
      const p = s.players[i];
      ctx.strokeStyle = p ? p.color : 'rgba(244,236,216,0.45)';
      ctx.lineWidth = 2 * mm;
      ctx.strokeRect(-36 * mm, -45 * mm, 72 * mm, 90 * mm);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath();
      ctx.moveTo(50 * mm, 0);
      ctx.lineTo(40 * mm, -8 * mm);
      ctx.lineTo(40 * mm, 8 * mm);
      ctx.fill();
      ctx.restore();
    });

    const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.45, W / 2, H / 2, Math.hypot(W, H) * 0.6);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.4)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);
  }

  // --- Status strips -------------------------------------------------------

  function skidRoll(s) {
    const a = s.act;
    if (!a || !a.dice || !a.dice.length) return '';
    return a.dice.map((d) => die(d.face, `${d.spent ? 'spent' : ''} ${d.cancelled ? 'cancelled' : ''} ${d.free ? 'free' : ''}`)).join('');
  }

  function hud() {
    const { state: s, view: v } = data;
    if (s.phase === 'setup') return '';
    const actor = s.players.find((p) => p.id === v.actor);
    const pips = [1, 2, 3, 4, 5, 6].map((g) => (
      `<span class="pip ${g === s.gearPhase ? 'now' : g < s.gearPhase ? 'done' : ''}">${g}</span>`
    )).join('');

    let roll = '';
    if (s.lastRoll) {
      roll = `${s.lastRoll.dice.map((d) => die(d.face, d.flag)).join('')}<b>${esc(s.lastRoll.summary)}</b>`;
    } else if (skidRoll(s)) {
      roll = skidRoll(s);
    } else if (s.log.length) {
      roll = esc(s.log[s.log.length - 1]);
    }

    const chips = s.cars.map((c) => {
      const p = s.players.find((x) => x.id === c.playerId);
      const isActive = s.act && s.act.carId === c.id;
      const hz = [0, 1, 2, 3, 4, 5].map((i) => `<i class="${i < c.hazards ? 'on' : ''}"></i>`).join('');
      const pole = s.players[s.pole] && s.players[s.pole].id === c.playerId ? ' ★' : '';
      const tag = c.wrecked ? 'WRECKED' : c.onFire ? 'ON FIRE' : v.scenario === 'race' ? `gate ${c.gate}/${v.gates}` : '';
      return `<div class="chip ${isActive ? 'active' : ''} ${c.wrecked ? 'wrecked' : ''}" style="--c:${p.color}">
        <div class="name">${esc(c.name)}${pole}</div>
        <div class="row"><span class="gear">G${c.gear}</span><span class="hz ${c.hazards >= 4 ? 'danger' : ''}">${hz}</span></div>
        <div class="row"><span class="hull">hull <b>${Math.max(0, c.hull)}</b>/${c.maxHull}</span><span class="tag">${tag}</span></div>
      </div>`;
    }).join('');

    return `<div class="clock"><small>${s.phase === 'over' ? 'Game over' : `Round ${s.round} · Gear phase`}</small><div class="pips">${pips}</div></div>
      <div class="prompt">
        <div class="who">${actor ? esc(actor.name) : '&nbsp;'}</div>
        <div class="what">${esc(v.headline)}</div>
        <div class="roll">${roll}</div>
      </div>
      <div class="cars">${chips}</div>`;
  }

  function overlay() {
    const { state: s } = data;
    if (s.phase === 'setup') {
      const teams = s.players.map((p) => {
        const cars = s.cars.filter((c) => c.playerId === p.id).map((c) => esc(c.name)).join(', ');
        return `<li style="--c:${p.color}">${esc(p.name)} <small>${cars || 'no vehicles yet'}</small></li>`;
      }).join('');
      const t = rules.tracks[s.settings.track];
      return `<div class="card lobby">
        ${join ? `<div class="qr">${join.qr}</div>` : ''}
        <div>
          <h1>Gaslands <span>Table</span></h1>
          <p>Point a phone camera at the code, or open</p>
          <div class="url">${join ? esc(join.url) : ''}</div>
          <ul>${teams || '<li style="--c:#4a3f31"><small>Waiting for players…</small></li>'}</ul>
          <p>Track: <b style="color:var(--ink)">${esc(t.name)}</b></p>
          <div class="ruler"><div class="bar"></div>
          <small>This bar should measure exactly 10 cm. If it does not, change the TV size on the phone (now ${s.settings.tvInches}″).</small></div>
        </div>
      </div>${document.fullscreenElement ? '' : '<div class="hint">Click anywhere for full screen</div>'}`;
    }
    if (s.phase === 'over' && s.winner) {
      const p = s.players.find((x) => x.id === s.winner.playerId);
      return `<div class="card winner" style="--c:${p ? p.color : ''}">
        <h1>${p ? `${esc(p.name)} wins!` : 'No winner'}</h1><p>${esc(s.winner.text)}</p></div>`;
    }
    return '';
  }

  function render() {
    if (!data) return;
    measure();
    const { state: s, view: v } = data;
    document.body.classList.toggle('setup', s.phase === 'setup');
    const actor = s.players.find((p) => p.id === v.actor);
    const html = hud();
    for (const el of [$('hudNear'), $('hudFar')]) {
      el.style.setProperty('--actor', actor ? actor.color : '#3a3128');
      if (el.dataset.html !== html) {
        el.innerHTML = html;
        el.dataset.html = html;
      }
    }
    const o = overlay();
    if ($('overlay').dataset.html !== o) {
      $('overlay').innerHTML = o;
      $('overlay').dataset.html = o;
    }
    draw();
  }

  fetch('/api/join').then((r) => r.json()).then((j) => { join = j; render(); }).catch(() => {});
  GL.connect((d) => { data = d; render(); }, (ok) => { $('offline').hidden = ok; });
  window.addEventListener('resize', () => { drawnKey = ''; render(); });
  document.addEventListener('fullscreenchange', () => { drawnKey = ''; setTimeout(render, 100); });

  let wake = null;
  async function stayAwake() {
    try { if (navigator.wakeLock && !wake) { wake = await navigator.wakeLock.request('screen'); wake.onrelease = () => { wake = null; }; } } catch { /* not supported */ }
  }
  document.addEventListener('click', () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    stayAwake();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) stayAwake(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'f' && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
  });
})();
