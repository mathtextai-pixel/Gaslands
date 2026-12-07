// Game Table — tiny local server.
// Serves the TV page and the phone controller for each game, keeps each game's
// state in memory, and pushes every change to all screens over Server-Sent Events.
//
// Gaslands lives at /events and /action (and /tv); every game is also reachable
// as /g/<id>/events and /g/<id>/action.

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const QRCode = require('qrcode');
const gaslands = require('./game');
const dustrun = require('./dustrun');
const rules = require('./rules');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, 'public');
const DATA = path.join(__dirname, 'data');
const MAX_UNDO = 60;

function load(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

// One room per game: its own state, undo history, save file and connected screens.
function room(id, mod, file) {
  const r = { id, mod, file: path.join(DATA, file), history: [], clients: new Set(), timer: null };
  r.state = load(r.file) || mod.newGame();
  return r;
}

const rooms = {
  gaslands: room('gaslands', gaslands, 'game.json'),
  dustrun: room('dustrun', dustrun, 'dustrun.json'),
};

function save(r) {
  clearTimeout(r.timer);
  r.timer = setTimeout(() => {
    fs.mkdir(DATA, { recursive: true }, () => fs.writeFile(r.file, JSON.stringify(r.state), () => {}));
  }, 300);
}

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const ni of list || []) {
      if (ni.family === 'IPv4' && !ni.internal) out.push(ni.address);
    }
  }
  return out;
}

const payload = (r) => JSON.stringify({ state: r.state, view: r.mod.view(r.state), canUndo: r.history.length > 0 });

function broadcast(r) {
  const msg = `data: ${payload(r)}\n\n`;
  for (const res of r.clients) res.write(msg);
}

function handleAction(r, action) {
  if (action.type === 'undo') {
    if (!r.history.length) throw new Error('Nothing to undo.');
    r.state = r.history.pop();
  } else {
    const next = r.mod.apply(r.state, action);
    r.history.push(r.state);
    if (r.history.length > MAX_UNDO) r.history.shift();
    r.state = next;
  }
  r.state.v = (r.state.v || 0) + 1;
  save(r);
  broadcast(r);
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
};

// Friendly addresses for the pages.
const PAGES = {
  '/': '/index.html',
  '/tv': '/tv.html',
  '/games': '/games.html',
  '/laptop': '/laptop.html',
  '/dustrun': '/dustrun.html',
  '/dustrun/tv': '/dustrun-tv.html',
};

function sendJson(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function serveStatic(req, res, pathname) {
  pathname = PAGES[pathname] || pathname;
  const file = path.normalize(path.join(PUBLIC, pathname));
  if (!file.startsWith(PUBLIC + path.sep)) {
    res.writeHead(403).end();
    return;
  }
  fs.readFile(file, (err, buf) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(buf);
  });
}

// "/events" and "/action" mean Gaslands; "/g/<id>/events" and "/g/<id>/action" pick a game.
function route(pathname) {
  const m = /^\/g\/([a-z]+)\/(events|action)$/.exec(pathname);
  if (m) return rooms[m[1]] ? { r: rooms[m[1]], kind: m[2] } : null;
  if (pathname === '/events' || pathname === '/action') return { r: rooms.gaslands, kind: pathname.slice(1) };
  return null;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const hit = route(url.pathname);

  if (hit && hit.kind === 'events') {
    const { r } = hit;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(`retry: 1000\ndata: ${payload(r)}\n\n`);
    r.clients.add(res);
    req.on('close', () => r.clients.delete(res));
    return;
  }

  if (hit && hit.kind === 'action' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => {
      body += c;
      if (body.length > 1e5) req.destroy();
    });
    req.on('end', () => {
      try {
        handleAction(hit.r, JSON.parse(body));
        sendJson(res, 200, { ok: true });
      } catch (e) {
        sendJson(res, 400, { ok: false, error: e.message });
      }
    });
    return;
  }

  if (url.pathname === '/api/rules') {
    sendJson(res, 200, rules);
    return;
  }

  if (url.pathname === '/api/join') {
    // Where phones should point: the LAN address if we can find one, otherwise
    // whatever host the TV used to reach us.
    const ips = lanAddresses();
    const host = ips.length ? `${ips[0]}:${PORT}` : req.headers.host;
    const game = /^[a-z]+$/.test(url.searchParams.get('game') || '') ? url.searchParams.get('game') : '';
    const joinUrl = `http://${host}/${game && game !== 'gaslands' ? game : ''}`;
    const qr = await QRCode.toString(joinUrl, { type: 'svg', margin: 1 });
    sendJson(res, 200, { url: joinUrl, qr });
    return;
  }

  if (req.method === 'GET') {
    serveStatic(req, res, url.pathname);
    return;
  }
  res.writeHead(405).end();
});

// Keep idle SSE connections alive through sleepy phones and routers.
setInterval(() => {
  for (const r of Object.values(rooms)) for (const res of r.clients) res.write(': ping\n\n');
}, 20000).unref();

server.listen(PORT, () => {
  const ips = lanAddresses();
  console.log('\n  Game Table is running.\n');
  console.log(`  Laptop companion:           http://localhost:${PORT}/laptop`);
  console.log(`  On the TV (this computer):  http://localhost:${PORT}/games`);
  for (const ip of ips) console.log(`  On phones / tablets:        http://${ip}:${PORT}/games`);
  if (!ips.length) console.log('  (No Wi-Fi address found — connect to your network so phones can join.)');
  console.log('\n  Press Ctrl+C to stop. Games are saved automatically.\n');
});
