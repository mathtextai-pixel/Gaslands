// Shared by the TV page and the phone controller.

const GL = (() => {
  let rules = null;
  let latest = null;
  // Pages for other games set <html data-game="...">; Gaslands uses the plain paths.
  const game = document.documentElement.dataset.game;
  const base = game ? `/g/${game}` : '';
  // On the GitHub Pages site there is no server: the rules engine is bundled into
  // the page (window.GaslandsEngine) and the game is kept in this browser.
  const local = window.GaslandsEngine ? makeLocal(window.GaslandsEngine) : null;

  function makeLocal(E) {
    const KEY = 'gaslands-companion';
    const MAX_UNDO = 60;
    let state = null;
    try { state = JSON.parse(localStorage.getItem(KEY)); } catch { /* start fresh */ }
    if (!state || !state.settings) state = E.game.newGame();
    const history = [];
    const subs = [];
    const snapshot = () => ({ state, view: E.game.view(state), canUndo: history.length > 0 });
    const publish = () => {
      latest = snapshot();
      for (const fn of subs) fn(latest);
    };
    return {
      rules: E.rules,
      subscribe(fn, onStatus) {
        subs.push(fn);
        if (onStatus) onStatus(true);
        Promise.resolve().then(() => { latest = snapshot(); fn(latest); });
      },
      async apply(action) {
        if (action.type === 'undo') {
          if (!history.length) throw new Error('Nothing to undo.');
          state = history.pop();
        } else {
          const next = E.game.apply(state, action);
          history.push(state);
          if (history.length > MAX_UNDO) history.shift();
          state = next;
        }
        state.v = (state.v || 0) + 1;
        try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage full or blocked */ }
        Promise.resolve().then(publish); // never re-enter a render that is still running
        return { ok: true };
      },
    };
  }

  async function loadRules() {
    if (!rules) rules = local ? local.rules : await (await fetch('/api/rules')).json();
    return rules;
  }

  // Live game state. Calls onUpdate({state, view, canUndo}) on every change and
  // onStatus(true|false) as the connection comes and goes.
  function connect(onUpdate, onStatus) {
    if (local) return local.subscribe(onUpdate, onStatus);
    const es = new EventSource(`${base}/events`);
    es.onmessage = (e) => {
      latest = JSON.parse(e.data);
      onStatus && onStatus(true);
      onUpdate(latest);
    };
    es.onerror = () => onStatus && onStatus(false);
    return es;
  }

  async function send(action) {
    if (local) return local.apply(action);
    const res = await fetch(`${base}/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(action),
    });
    const out = await res.json().catch(() => ({ ok: false, error: 'No reply from the game.' }));
    if (!out.ok) throw new Error(out.error || 'That did not work.');
    return out;
  }

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  // --- Dice artwork -------------------------------------------------------

  const ICONS = {
    shift: '<path d="M12 4l7 8h-4.2v8H9.2v-8H5z"/>',
    hazard: '<path d="M12 3l10 18H2zm-1.2 6.5v6h2.4v-6zm0 7.6v2.4h2.4v-2.4z" fill-rule="evenodd"/>',
    spin: '<path d="M12 4a8 8 0 1 1-7.4 5l2.3.9A5.5 5.5 0 1 0 12 6.5V9L7.5 5.2 12 1.5z"/>',
    slide: '<path d="M3 15c3-6 6 2 9-4s4-3 5-3V5l5 4.5-5 4.5v-3c-2 0-2 .5-4 4s-6-2-8 3z"/>',
  };
  const PIPS = {
    1: [[12, 12]],
    2: [[7, 7], [17, 17]],
    3: [[7, 7], [12, 12], [17, 17]],
    4: [[7, 7], [17, 7], [7, 17], [17, 17]],
    5: [[7, 7], [17, 7], [12, 12], [7, 17], [17, 17]],
    6: [[7, 6.5], [17, 6.5], [7, 12], [17, 12], [7, 17.5], [17, 17.5]],
  };

  function icon(face) {
    return `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[face] || ''}</svg>`;
  }

  // face: 'shift' | 'hazard' | 'spin' | 'slide' | 1..6
  // flags: 'spent', 'cancelled', 'free', 'hit', 'crit', 'miss', 'save'
  function die(face, flags = '', label = '') {
    const inner = ICONS[face]
      ? icon(face)
      : `<svg viewBox="0 0 24 24" aria-hidden="true">${(PIPS[face] || [])
        .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.1"/>`).join('')}</svg>`;
    const name = ICONS[face] ? face : `d${face}`;
    return `<span class="die die-${name} ${flags}" title="${esc(label || face)}">${inner}</span>`;
  }

  return { loadRules, connect, send, esc, die, icon, local: !!local, get latest() { return latest; } };
})();
