// Gaslands Table — tiny local server.
// Serves the TV page and the phone controller, keeps the single shared game
// state in memory, and pushes every change to all screens over Server-Sent Events.

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const QRCode = require('qrcode');
const game = require('./game');
const rules = require('./rules');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, 'public');
const SAVE = path.join(__dirname, 'data', 'game.json');
const MAX_UNDO = 60;

let state = load() || game.newGame();
const history = [];
const clients = new Set();

function load() {
  try {
    return JSON.parse(fs.readFileSync(SAVE, 'utf8'));
  } catch {
    return null;
  }
}

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.mkdir(path.dirname(SAVE), { recursive: true }, () => {
      fs.writeFile(SAVE, JSON.stringify(state), () => {});
    });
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

function payload() {
  return JSON.stringify({ state, view: game.view(state), canUndo: history.length > 0 });
}

function broadcast() {
  const msg = `data: ${payload()}\n\n`;
  for (const res of clients) res.write(msg);
}

function handleAction(action) {
  if (action.type === 'undo') {
    if (!history.length) throw new Error('Nothing to undo.');
    state = history.pop();
  } else {
    const next = game.apply(state, action);
    history.push(state);
    if (history.length > MAX_UNDO) history.shift();
    state = next;
  }
  state.v = (state.v || 0) + 1;
  save();
  broadcast();
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
};

function sendJson(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function serveStatic(req, res, pathname) {
  if (pathname === '/') pathname = '/index.html';
  if (pathname === '/tv') pathname = '/tv.html';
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

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');

  if (url.pathname === '/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(`retry: 1000\ndata: ${payload()}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }

  if (url.pathname === '/api/rules') {
    sendJson(res, 200, rules);
    return;
  }

  if (url.pathname === '/api/join') {
    // Where phones should point. Prefer the LAN address; fall back to whatever
    // host the TV used to reach us.
    const ips = lanAddresses();
    const host = ips.length ? `${ips[0]}:${PORT}` : req.headers.host;
    const joinUrl = `http://${host}/`;
    const qr = await QRCode.toString(joinUrl, { type: 'svg', margin: 1 });
    sendJson(res, 200, { url: joinUrl, qr });
    return;
  }

  if (url.pathname === '/action' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => {
      body += c;
      if (body.length > 1e5) req.destroy();
    });
    req.on('end', () => {
      try {
        handleAction(JSON.parse(body));
        sendJson(res, 200, { ok: true });
      } catch (e) {
        sendJson(res, 400, { ok: false, error: e.message });
      }
    });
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
  for (const res of clients) res.write(': ping\n\n');
}, 20000).unref();

server.listen(PORT, () => {
  const ips = lanAddresses();
  console.log('\n  Gaslands Table is running.\n');
  console.log(`  On the TV (this computer):  http://localhost:${PORT}/tv`);
  for (const ip of ips) console.log(`  On phones / tablets:        http://${ip}:${PORT}/`);
  if (!ips.length) console.log('  (No Wi-Fi address found — connect to your network so phones can join.)');
  console.log('\n  Press Ctrl+C to stop. The game is saved automatically.\n');
});
