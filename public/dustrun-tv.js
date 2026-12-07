// Dust Run on the TV: a stadium-shaped loop, a private home lane and pit for each
// player, and the drawn card shown in the middle, turned to face whoever's go it is.

(() => {
  const LOOP = 40, LANE = 4, FINISH = 44;
  const canvas = document.getElementById('c');
  const ctx = canvas.getContext('2d');
  let data = null;
  let joinInfo = null;
  let qrImg = null;

  function geometry(W, H) {
    const r = H * 0.42;
    const a = Math.max(W * 0.46 - r, 10);
    const perim = 4 * a + 2 * Math.PI * r;
    const cx = W / 2, cy = H / 2;
    // Position, direction of travel and inward normal at arclength s (0 = middle of the bottom side).
    function at(s) {
      s = ((s % perim) + perim) % perim;
      if (s < a) return { x: cx + s, y: cy + r, tx: 1, ty: 0, nx: 0, ny: -1 };
      s -= a;
      if (s < Math.PI * r) {
        const th = Math.PI / 2 - s / r;
        return { x: cx + a + r * Math.cos(th), y: cy + r * Math.sin(th), tx: Math.sin(th), ty: -Math.cos(th), nx: -Math.cos(th), ny: -Math.sin(th) };
      }
      s -= Math.PI * r;
      if (s < 2 * a) return { x: cx + a - s, y: cy - r, tx: -1, ty: 0, nx: 0, ny: 1 };
      s -= 2 * a;
      if (s < Math.PI * r) {
        const th = -Math.PI / 2 - s / r;
        return { x: cx - a + r * Math.cos(th), y: cy + r * Math.sin(th), tx: Math.sin(th), ty: -Math.cos(th), nx: -Math.cos(th), ny: -Math.sin(th) };
      }
      s -= Math.PI * r;
      return { x: cx - a + s, y: cy + r, tx: 1, ty: 0, nx: 0, ny: -1 };
    }
    return { r, a, perim, cx, cy, at, gap: perim / LOOP };
  }

  const rotFor = (p) => Math.atan2(p.nx, -p.ny); // turns text so it reads upright from that seat

  function roundRect(x, y, w, h, rad) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, rad);
  }

  function text(str, x, y, size, color, rot = 0, weight = 700) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = color;
    ctx.font = `${weight} ${size}px "Arial Narrow", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(str, 0, 0);
    ctx.restore();
  }

  function token(x, y, rad, color, label, ring) {
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = rad * 0.16;
    ctx.strokeStyle = ring || '#f4ecd8';
    ctx.stroke();
    if (label) text(label, x, y + rad * 0.04, rad * 1.1, '#fff');
  }

  // Where a racer is drawn: pit slot, loop space, lane slot or the home spot.
  function racerXY(G, s, r, slotIndex) {
    const pi = s.players.findIndex((p) => p.id === r.playerId);
    const entry = Math.floor((pi * LOOP) / s.players.length);
    const e = G.at(entry * G.gap);
    const lane = G.gap * 0.62;
    if (r.steps < 0) {
      const c = pitCenter(G, e, lane);
      return { x: c.x + (slotIndex - 1) * lane * 0.95 * Math.cos(c.rot), y: c.y + (slotIndex - 1) * lane * 0.95 * Math.sin(c.rot) };
    }
    if (r.steps < LOOP) {
      const p = G.at(((entry + r.steps) % LOOP) * G.gap);
      return { x: p.x, y: p.y };
    }
    const k = r.steps - LOOP + 1; // 1..4 lane, 5 = home
    const off = r.steps === FINISH ? (slotIndex - 1) * lane * 0.5 : 0;
    return { x: e.x + e.nx * k * lane + e.tx * off, y: e.y + e.ny * k * lane + e.ty * off };
  }

  function pitCenter(G, e, lane) {
    return { x: e.x + e.nx * lane * 2.4 - e.tx * G.gap * 3.4, y: e.y + e.ny * lane * 2.4 - e.ty * G.gap * 3.4, rot: Math.atan2(e.ty, e.tx) };
  }

  function drawBoard(G, s) {
    const rad = G.gap * 0.36;
    // track bed
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= 240; i++) {
      const p = G.at((i / 240) * G.perim);
      ctx[i ? 'lineTo' : 'moveTo'](p.x, p.y);
    }
    ctx.closePath();
    ctx.strokeStyle = 'rgba(30,22,14,0.55)';
    ctx.lineWidth = rad * 2.9;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(244,236,216,0.12)';
    ctx.lineWidth = 2;
    ctx.setLineDash([12, 14]);
    ctx.stroke();
    ctx.setLineDash([]);

    // loop spaces
    const entries = s.players.map((p, i) => ({ i: Math.floor((i * LOOP) / s.players.length), color: p.color }));
    for (let i = 0; i < LOOP; i++) {
      const p = G.at(i * G.gap);
      const en = entries.find((x) => x.i === i);
      ctx.beginPath();
      ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
      ctx.fillStyle = en ? en.color : '#6d5a3f';
      ctx.globalAlpha = en ? 0.9 : 0.8;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 3;
      ctx.strokeStyle = en ? '#f4ecd8' : '#2a2118';
      ctx.stroke();
    }

    // home lanes and pits
    const lane = G.gap * 0.62;
    s.players.forEach((pl, i) => {
      const e = G.at(Math.floor((i * LOOP) / s.players.length) * G.gap);
      for (let k = 1; k <= LANE + 1; k++) {
        const x = e.x + e.nx * k * lane, y = e.y + e.ny * k * lane;
        ctx.beginPath();
        ctx.arc(x, y, k === LANE + 1 ? lane * 0.5 : lane * 0.36, 0, Math.PI * 2);
        ctx.fillStyle = pl.color;
        ctx.globalAlpha = k === LANE + 1 ? 0.55 : 0.28;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.lineWidth = 3;
        ctx.strokeStyle = pl.color;
        ctx.stroke();
      }
      const home = { x: e.x + e.nx * (LANE + 1) * lane, y: e.y + e.ny * (LANE + 1) * lane };
      text('HOME', home.x + e.nx * lane * 0.95, home.y + e.ny * lane * 0.95, lane * 0.32, pl.color, rotFor(e) + 0, 800);
      const c = pitCenter(G, e, lane);
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(rotFor(e));
      roundRect(-lane * 1.9, -lane * 0.75, lane * 3.8, lane * 1.5, 16);
      ctx.fillStyle = 'rgba(23,19,15,0.7)';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = pl.color;
      ctx.stroke();
      ctx.restore();
      text(`${pl.name.toUpperCase()}'S PIT`, c.x - Math.sin(rotFor(e)) * 0 + e.nx * lane * 1.05, c.y + e.ny * lane * 1.05, lane * 0.3, pl.color, rotFor(e), 700);
    });
  }

  function drawRacers(G, s) {
    const lane = G.gap * 0.62;
    const rad = G.gap * 0.3;
    const mover = new Set(s.moves.map((m) => m.racerId));
    // destinations the current card allows
    for (const m of s.moves) {
      const r = s.racers.find((x) => x.id === m.racerId);
      const fake = { ...r, steps: m.to };
      const to = racerXY(G, s, fake, 1);
      ctx.beginPath();
      ctx.arc(to.x, to.y, rad * 1.25, 0, Math.PI * 2);
      ctx.lineWidth = 4;
      ctx.setLineDash([8, 8]);
      ctx.strokeStyle = m.bump ? '#e4572e' : '#f4ecd8';
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // per-spot counters so pit racers and finished racers fan out
    const slots = {};
    for (const r of s.racers) {
      const key = r.steps < 0 ? `pit${r.playerId}` : r.steps === FINISH ? `fin${r.playerId}` : `s${r.playerId}${r.steps}`;
      slots[key] = (slots[key] || 0) + 1;
      const p = racerXY(G, s, r, r.steps < 0 ? r.n - 1 : r.steps === FINISH ? slots[key] - 1 : 1);
      const color = s.players.find((x) => x.id === r.playerId).color;
      if (mover.has(r.id)) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, rad * 1.5, 0, Math.PI * 2);
        ctx.lineWidth = 6;
        ctx.strokeStyle = '#f2b134';
        ctx.stroke();
      }
      token(p.x, p.y, rad, color, String(r.n), '#17130f');
    }
  }

  function cardArt(card, w, h) {
    ctx.save();
    roundRect(-w / 2, -h / 2, w, h, w * 0.08);
    ctx.fillStyle = '#f4ecd8';
    ctx.fill();
    ctx.lineWidth = w * 0.04;
    ctx.strokeStyle = '#17130f';
    ctx.stroke();
    const word = card.kind !== 'move' || card.n === 8;
    if (card.kind === 'move' && !word) {
      text(String(card.n), 0, -h * 0.02, h * 0.55, '#17130f');
      if (card.n === 1 || card.n === 6) text('LAUNCH', 0, h * 0.34, h * 0.09, '#e4572e');
    } else if (card.kind === 'move') {
      text('NITRO', 0, -h * 0.08, h * 0.17, '#e4572e');
      text('8', 0, h * 0.2, h * 0.3, '#17130f');
    } else if (card.kind === 'back') {
      text('BACK', 0, -h * 0.12, h * 0.17, '#2e86de');
      text('3', 0, h * 0.18, h * 0.34, '#17130f');
    } else {
      text('DRAW', 0, -h * 0.1, h * 0.17, '#3fa34d');
      text('AGAIN', 0, h * 0.1, h * 0.17, '#3fa34d');
    }
    ctx.restore();
  }

  function drawCenter(G, s, v) {
    const actor = s.players.find((p) => p.id === v.actor);
    const seat = actor ? G.at(Math.floor((s.players.indexOf(actor) * LOOP) / s.players.length) * G.gap) : null;
    const rot = seat ? rotFor(seat) : 0;
    const w = G.r * 0.34, h = w * 1.4;
    const cx = G.cx - G.a * 0.0, cy = G.cy;
    // deck on the right, card on the left of the lanes
    const dx = cx + G.r * 0.62, lx = cx - G.r * 0.62;
    ctx.save();
    ctx.translate(dx, cy);
    for (let i = 3; i >= 0; i--) {
      ctx.save();
      ctx.translate(-i * 3, -i * 3);
      roundRect(-w / 2, -h / 2, w, h, w * 0.08);
      ctx.fillStyle = '#2e86de';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#f4ecd8';
      ctx.stroke();
      ctx.restore();
    }
    text(String(s.deck.length), 0, 0, w * 0.4, '#f4ecd8');
    ctx.restore();

    ctx.save();
    ctx.translate(lx, cy);
    ctx.rotate(rot);
    if (s.card) cardArt(s.card, w, h);
    else {
      roundRect(-w / 2, -h / 2, w, h, w * 0.08);
      ctx.setLineDash([10, 10]);
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(244,236,216,0.35)';
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();

    // whose go, above the card and turned to face them
    if (actor) {
      const side = -1; // above the card: both pits sit below or to the side of it
      const label = s.phase === 'over' ? `${actor.name.toUpperCase()} WINS!` : `${actor.name.toUpperCase()}'S GO`;
      text(label, lx, cy + side * h * 0.78, G.r * 0.095, actor.color, rot, 800);
      if (s.phase !== 'over') {
        const msg = v.headline.includes(':') ? v.headline.split(':')[1].trim() : v.headline;
        text(msg, lx, cy + side * h * 0.98, G.r * 0.065, '#a8997f', rot, 700);
      }
    }
  }

  function lobby(W, H) {
    ctx.fillStyle = '#17130f';
    ctx.fillRect(0, 0, W, H);
    text('DUST RUN', W / 2, H * 0.22, H * 0.14, '#f2b134', 0, 800);
    text('Scan the code, add the players on your phone, then start', W / 2, H * 0.34, H * 0.04, '#a8997f');
    const s = data.state;
    s.players.forEach((p, i) => {
      text(p.name, W * 0.3, H * 0.47 + i * H * 0.07, H * 0.055, p.color);
    });
    if (qrImg) ctx.drawImage(qrImg, W * 0.74, H * 0.36, H * 0.3, H * 0.3);
    if (joinInfo) text(joinInfo.url, W * 0.74 + H * 0.15, H * 0.72, H * 0.032, '#f4ecd8', 0, 700);
  }

  function render() {
    if (!data) return;
    const W = canvas.clientWidth, H = canvas.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(W * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const s = data.state;
    if (s.phase === 'setup') { lobby(W, H); return; }
    ctx.fillStyle = '#7a5a36';
    ctx.fillRect(0, 0, W, H);
    const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.6);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    const G = geometry(W, H);
    drawBoard(G, s);
    drawRacers(G, s);
    drawCenter(G, s, data.view);
  }

  fetch('/api/join?game=dustrun').then((r) => r.json()).then((j) => {
    joinInfo = j;
    const img = new Image();
    img.onload = () => { qrImg = img; render(); };
    img.src = `data:image/svg+xml;utf8,${encodeURIComponent(j.qr.replace('<svg', '<svg width="300" height="300"'))}`;
  }).catch(() => {});
  GL.connect((d) => { data = d; render(); }, (ok) => { document.getElementById('off').hidden = ok; });
  window.addEventListener('resize', render);
  document.addEventListener('click', () => document.documentElement.requestFullscreen().catch(() => {}));
})();
