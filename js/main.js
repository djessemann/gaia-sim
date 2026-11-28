// GAIA v2 — UI, input, screens, loop.
import { W, H, N, B, BIOME_NAME, isWater, LIFE, CIV_AGES, CHOICES, TOOLS, WORLDS, WORLD_ORDER, BANDS, SEA_FAUNA, landFauna } from './data.js';
import { newWorld, step, frame as simFrame, applyBrush, applyTap, climate, choose, canUse, serialize, deserialize, idx } from './sim.js';
import { createTexture, paintTexture, drawFrame, clampCam, screenToTile } from './render.js';

const $ = (q) => document.querySelector(q);
const el = (tag, attrs = {}, html = '') => { const e = document.createElement(tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (html) e.innerHTML = html; return e; };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const SAVE_KEY = 'gaia2-save';

// ---------- pixel icons ----------
const ICON_GRIDS = {
  shape: ['.....33.....', '....3333....', '...33..33...', '.....33.....', '............', '.....11.....', '....1221....', '...122221...', '..12222221..', '.1222222221.', '111111111111', '............'],
  rain: ['...1111.....', '..122221111.', '.12222222221', '.11111111111', '............', '..3...3...3.', '.3...3...3..', '............', '...3...3...3', '..3...3...3.', '............', '............'],
  climate: ['.....3......', '..3..3..3...', '...3...3....', '....111.....', '.3.12221.3..', '...12221....', '....111.....', '...3...3....', '..3..3..3...', '.....3......', '............', '............'],
  seed: ['............', '...22....22.', '..2222..222.', '..22222222..', '...2222.2...', '.....11.....', '.....11.....', '....1111....', '...333333...', '..33333333..', '............', '............'],
  erupt: ['....3..3....', '...3.33.3...', '.....33.....', '.....33.....', '....1331....', '....1221....', '...122221...', '...122221...', '..12222221..', '.1222222221.', '111111111111', '............'],
  impact: ['3...........', '.33.........', '..333.......', '...3333.....', '....33311...', '......1221..', '.....122221.', '.....122221.', '......1221..', '.......11...', '............', '............'],
};
function iconURL(id) {
  const c = document.createElement('canvas'); c.width = c.height = 12; const x = c.getContext('2d');
  ICON_GRIDS[id].forEach((row, j) => [...row].forEach((ch, i) => {
    if (ch === '.') return; x.fillStyle = ch === '2' ? 'rgba(223,231,241,0.5)' : '#dfe7f1'; x.fillRect(i, j, 1, 1);
  }));
  return c.toDataURL();
}

// ---------- state ----------
let s = null, screen = 'title', layer = 'terrain', tool = null, shapeDir = 'raise', sel = null;
let tex = null, texDirty = true, lastPaint = 0, acc = 0, lastT = performance.now(), hudT = 0, saveT = 0, demo = null;
const cam = { x: W / 2, y: H / 2, z: 16 };
const canvas = $('#map'), ctx = canvas.getContext('2d');
let vw = 0, vh = 0, dpr = 1;
const SPEEDS = [1, 2, 4];
const modalQueue = []; let modalOpen = false;

function resize() {
  dpr = Math.min(3, window.devicePixelRatio || 1); vw = window.innerWidth; vh = window.innerHeight;
  canvas.width = Math.round(vw * dpr); canvas.height = Math.round(vh * dpr);
  cam.z = clamp(cam.z, zMin(), 40); clampCam(cam, vw, vh); layoutFloating();
}
const zMin = () => Math.max(4, vw / W);
window.addEventListener('resize', resize);

// ---------- HUD build ----------
const VITALS = [
  { id: 'temp', k: 'TEMP', c: 'var(--warm)' }, { id: 'co2', k: 'CO₂', c: 'var(--co2)' },
  { id: 'o2', k: 'O₂', c: 'var(--o2)' }, { id: 'life', k: 'LIFE', c: 'var(--life)' },
];
function buildHUD() {
  const v = $('#vitals'); v.innerHTML = '';
  for (const x of VITALS) {
    v.appendChild(el('div', { class: 'vital', id: 'v-' + x.id }, `<span class="hd"><span class="lbl">${x.k}</span><span class="val" style="color:${x.c}"></span></span><span class="bar"><span class="band hidden"></span><span class="fill" style="background:${x.c}"></span></span>`));
  }
  const L = $('#layers'); L.innerHTML = '';
  for (const [id, name] of [['terrain', 'TERRAIN'], ['climate', 'CLIMATE'], ['life', 'LIFE'], ['air', 'RAIN']]) {
    const b = el('button', { role: 'tab', 'data-layer': id }, name);
    b.onclick = () => { layer = id; texDirty = true; updateHUD(); };
    L.appendChild(b);
  }
  const T = $('#tools'); T.innerHTML = '';
  for (const t of TOOLS) {
    const b = el('button', { 'data-tool': t.id, 'aria-label': t.name }, `<img alt="" src="${iconURL(t.id)}"><span>${t.name}</span><span class="cost">${Math.ceil(t.cost)}</span>`);
    b.onclick = () => pickTool(t.id);
    T.appendChild(b);
  }
  $('#btnPause').onclick = () => { s.paused = !s.paused; updateHUD(); };
  $('#btnSpeed').onclick = () => { s.speed = SPEEDS[(SPEEDS.indexOf(s.speed) + 1) % SPEEDS.length]; updateHUD(); };
  $('#btnMenu').onclick = openMenu;
  $('#btnHint').onclick = () => {
    if (s.zen || s.done) return toast(s.reqs ? 'Next life step needs: ' + s.reqs.map((r) => r.label).join(', ') : 'Keep the world mild.');
    toast(WORLDS[s.worldId].goals[s.goal].hint, 5);
  };
}

function pickTool(id) {
  if (!canUse(s, id)) { const t = TOOLS.find((q) => q.id === id); return toast(`${t.name} unlocks after goal ${t.unlock}.`); }
  tool = tool === id ? null : id; sel = null; renderInspect(); renderOpts(); updateHUD();
}

function renderOpts() {
  const o = $('#opts'); o.innerHTML = '';
  if (!tool) { o.classList.add('hidden'); layoutFloating(); return; }
  o.classList.remove('hidden');
  const t = TOOLS.find((q) => q.id === tool);
  if (tool === 'shape') {
    for (const [d, n] of [['raise', 'Raise'], ['lower', 'Lower']]) {
      const b = el('button', { class: shapeDir === d ? 'on' : '' }, n); b.onclick = () => { shapeDir = d; renderOpts(); }; o.appendChild(b);
    }
    o.appendChild(el('span', { class: 'hint' }, 'Drag on the map'));
  } else if (tool === 'climate') {
    const cool = el('button', {}, 'Cool −'), warm = el('button', {}, 'Warm +');
    cool.onclick = () => { if (climate(s, -1)) { toast('CO₂ down. The world will cool.'); renderOpts(); updateHUD(); } else flushEvents(); };
    warm.onclick = () => { if (climate(s, 1)) { toast('CO₂ up. The world will warm.'); renderOpts(); updateHUD(); } else flushEvents(); };
    o.append(cool, warm);
    const p = Math.round(s.push || 0);
    o.appendChild(el('span', { class: 'hint' }, p ? `Greenhouse ${p > 0 ? '+' : ''}${p}, fading` : 'Changes the whole world'));
  } else o.appendChild(el('span', { class: 'hint' }, t.hint));
  layoutFloating();
}

function layoutFloating() {
  const top = $('#top'), bot = $('#bottom');
  const th = top.classList.contains('hidden') ? 0 : top.offsetHeight, bh = bot.classList.contains('hidden') ? 0 : bot.offsetHeight;
  $('#toast').style.top = th + 8 + 'px';
  $('#inspect').style.bottom = bh + 8 + 'px';
}

// ---------- HUD update ----------
function setVital(id, text, pct, band) {
  const v = $('#v-' + id); v.querySelector('.val').textContent = text;
  v.querySelector('.fill').style.width = clamp(pct, 0, 1) * 100 + '%';
  const bd = v.querySelector('.band');
  if (band) { bd.classList.remove('hidden'); bd.style.left = clamp(band[0], 0, 1) * 100 + '%'; bd.style.width = (clamp(band[1], 0, 1) - clamp(band[0], 0, 1)) * 100 + '%'; }
  else bd.classList.add('hidden');
}
const tPct = (t) => (t + 40) / 100, cPct = (c) => (Math.log10(Math.max(10, c)) - 1) / 3, oPct = (o) => o / 30;

function updateHUD() {
  if (!s) return;
  const c = s.civ;
  $('#era').textContent = c.on ? CIV_AGES[c.age].name : LIFE[s.maxClass].age;
  $('#year').textContent = `YEAR ${s.year.toFixed(2)} BILLION${s.zen ? ' · ZEN' : ''}`;
  $('#btnPause').textContent = s.paused ? '>' : 'II'; $('#btnPause').classList.toggle('on', s.paused);
  $('#btnSpeed').textContent = s.speed + '×';
  const next = s.maxClass + 1, bd = c.on ? { temp: [0, 36] } : (BANDS[next] || {});
  setVital('temp', Math.round(s.avgTemp) + '°', tPct(s.avgTemp), bd.temp && [tPct(bd.temp[0]), tPct(bd.temp[1])]);
  setVital('co2', s.co2 >= 9950 ? Math.round(s.co2 / 1000) + 'k' : String(Math.round(s.co2)), cPct(s.co2), null);
  setVital('o2', (s.o2 < 10 ? s.o2.toFixed(1) : Math.round(s.o2)) + '%', oPct(s.o2), bd.o2 != null && [oPct(bd.o2), 1]);
  setVital('life', Math.round(s.lifeFrac * 100) + '%', s.lifeFrac, null);
  // goal row
  const g = $('#goalrow .g');
  if (s.zen) g.textContent = 'Zen mode · no goals';
  else if (s.done) g.textContent = 'World complete · keep playing';
  else g.textContent = `Goal ${s.goal + 1}/5 · ${WORLDS[s.worldId].goals[s.goal].label}`;
  $('#btnHint').classList.toggle('hidden', s.zen || s.done);
  $('#energy').textContent = s.zen ? '' : `ENERGY ${Math.floor(s.energy)}`;
  // next row
  const nx = $('#nextrow .nx'), rq = $('#nextrow .reqs'); let evo = 0;
  if (c.on) {
    if (c.ending === 'exodus') { nx.textContent = 'They left for the stars'; rq.innerHTML = ''; }
    else if (c.choice) { nx.textContent = 'A decision is waiting'; rq.innerHTML = ''; }
    else if (c.age < 5) { nx.textContent = `Next: ${CIV_AGES[c.age + 1].name}`; rq.innerHTML = `<span class="req ${s.avgTemp > 0 && s.avgTemp < 36 ? 'ok' : 'no'}">0–36°</span><span class="req">${c.towns.length} towns</span>`; evo = c.prog; }
    else { nx.textContent = c.ending === 'harmony' ? 'Living in balance' : 'Space Age'; rq.innerHTML = `<span class="req">${c.towns.length} towns</span>`; }
  } else if (s.maxClass < 9 && s.reqs) {
    nx.textContent = `Next ${LIFE[next].icon} ${LIFE[next].name}`;
    rq.innerHTML = s.reqs.map((r) => `<span class="req ${r.ok ? 'ok' : 'no'}">${r.label}</span>`).join('');
    evo = s.evo;
  } else { nx.textContent = ''; rq.innerHTML = ''; }
  $('#evobar div').style.width = clamp(evo, 0, 1) * 100 + '%';
  document.querySelectorAll('#layers button').forEach((b) => b.classList.toggle('on', b.dataset.layer === layer));
  document.querySelectorAll('#tools button').forEach((b) => {
    b.classList.toggle('on', b.dataset.tool === tool);
    b.classList.toggle('locked', !canUse(s, b.dataset.tool));
  });
  if (sel) renderInspect();
}

// ---------- toast ----------
let toastTimer = 0;
function toast(text, secs = 3.2) {
  const t = $('#toast'); t.querySelector('span').textContent = text; t.classList.remove('hidden');
  t.querySelector('span').style.opacity = 1; toastTimer = secs;
}

// ---------- inspector ----------
function faunaFor(i) {
  const b = s.biome[i];
  if (s.civ.on) { const n = s.civ.towns.findIndex((t) => t.i === i); if (n >= 0) return n === 0 && s.civ.age >= 5 ? '🚀' : CIV_AGES[s.civ.age].icon; }
  if (s.bio[i] < 0.3 || s.maxClass < 1) return '';
  const list = isWater(b) ? (b === B.ICE ? null : SEA_FAUNA[s.maxClass]) : landFauna(s.maxClass, b);
  return list ? list[(s.hash[i] >> 4) % list.length] : (isWater(b) ? '' : '🌿');
}
function renderInspect() {
  const box = $('#inspect');
  if (!sel || screen !== 'game') { box.classList.add('hidden'); return; }
  const i = idx(sel.x, sel.y), b = s.biome[i], m = clamp(s.moist[i] + s.rainB[i], 0, 1);
  const wet = m < 0.25 ? 'dry' : m < 0.5 ? 'mild' : m < 0.75 ? 'wet' : 'very wet';
  const town = s.civ.on && s.civ.towns.some((t) => t.i === i);
  const lifeTxt = s.bio[i] > 0.02 ? `life ${Math.round(s.bio[i] * 100)}%` : 'no life';
  const name = town ? `${CIV_AGES[s.civ.age].name} town` : (s.alt[i] >= 0 && s.bio[i] < 0.1 && b !== B.SNOW && b !== B.MOUNT ? `Bare ${BIOME_NAME[b].toLowerCase()}` : BIOME_NAME[b]);
  box.innerHTML = `<div class="ic">${faunaFor(i) || '·'}</div><div class="tx"><div class="nm">${name}</div><div class="sub">${Math.round(s.temp[i])}° · ${isWater(b) ? 'sea' : wet} · ${lifeTxt}</div></div><button aria-label="Close">×</button>`;
  box.querySelector('button').onclick = () => { sel = null; renderInspect(); };
  box.classList.remove('hidden');
}

// ---------- modals ----------
function showModal(build) { modalQueue.push(build); if (!modalOpen) nextModal(); }
function nextModal() {
  const m = $('#modal'); const build = modalQueue.shift();
  if (!build) { m.classList.add('hidden'); modalOpen = false; return; }
  modalOpen = true; m.innerHTML = ''; const card = el('div', { class: 'card', role: 'dialog', 'aria-modal': 'true' });
  build(card, () => nextModal()); m.appendChild(card); m.classList.remove('hidden');
}
function actions(card, list) {
  const a = el('div', { class: 'actions' });
  for (const it of list) { const b = el('button', { class: it.primary ? 'primary' : '' }, it.html); b.onclick = it.on; a.appendChild(b); }
  card.appendChild(a);
}
function reqList(next) {
  if (next > 9) return '';
  const fake = s.reqs && s.maxClass + 1 === next ? s.reqs : null;
  if (!fake) return '';
  return `<div class="reqlist"><span class="lbl">NEXT: ${LIFE[next].name.toUpperCase()} ${LIFE[next].icon}</span>${fake.map((r) => `<span>${r.ok ? '✓' : '·'} ${r.label}</span>`).join('')}</div>`;
}

function handleEvent(e) {
  if (e.type === 'toast') return toast(e.text);
  if (e.type === 'goal') return toast(`Goal done: ${e.text}. +20 energy`, 4);
  if (e.type === 'civ') return toast(`${CIV_AGES[e.age].name} begins`, 4);
  if (e.type === 'age') return showModal((card, close) => {
    const L = LIFE[e.cls];
    card.innerHTML = `<div class="big">${L.icon}</div><h2>${L.age}</h2><p>${L.desc}</p>` +
      (e.cls < 9 ? reqList(e.cls + 1) : '<p>Their towns will grow on their own. Keep the world mild, between 0° and 36°.</p>');
    actions(card, [{ html: 'Continue', primary: true, on: close }]);
  });
  if (e.type === 'setback') return showModal((card, close) => {
    card.innerHTML = `<h2>${e.title}</h2><p>${e.text}</p><p style="color:var(--muted)">Setbacks are part of the story. Life always finds a way back.</p>`;
    actions(card, [{ html: 'OK', primary: true, on: close }]);
  });
  if (e.type === 'choice') return showModal((card, close) => {
    const ch = CHOICES[e.age];
    card.innerHTML = `<span class="lbl">${CIV_AGES[e.age].name.toUpperCase()}</span><h2>${ch.title}</h2><p>${ch.text}</p>`;
    actions(card, ch.options.map((o, k) => ({ html: `<span>${o.label}</span><small>${o.note}</small>`, on: () => { choose(s, k); flushEvents(); close(); } })));
  });
  if (e.type === 'ending') return showModal((card, close) => {
    const icon = e.kind === 'exodus' ? '🚀' : e.kind === 'harmony' ? '🌍' : '🍃';
    card.innerHTML = `<div class="big">${icon}</div><h2>${e.title}</h2><p>${e.text}</p>`;
    actions(card, [{ html: 'Keep watching', primary: true, on: close }, { html: 'Back to title', on: () => { close(); toTitle(); } }]);
  });
  if (e.type === 'complete') return showModal((card, close) => {
    card.innerHTML = `<div class="big">🌍</div><h2>${WORLDS[s.worldId].name} complete</h2><p>You met every goal on this world. It's yours to keep tending.</p>`;
    actions(card, [{ html: 'Keep playing', primary: true, on: close }, { html: 'Pick a new world', on: () => { close(); toTitle(); } }]);
  });
}
function flushEvents() { if (!s) return; for (const e of s.events.splice(0)) handleEvent(e); }

const HELP = `<h2>How to play</h2>
<p>Shape the land, tune the climate, and guide life from microbes to a civilization.</p>
<p>· Tap a tool, then tap or drag on the map. Tap the tool again to put it away.</p>
<p>· With no tool: drag to move, pinch to zoom, tap a tile to look at it.</p>
<p>· The outlined part of each bar at the top is what the next life step needs.</p>
<p>· Life spreads on its own. You make the world it can live in.</p>
<p>· Energy refills over time. More life, faster refills.</p>
<p>· Nothing is lost for good. If life dies back, fix the climate and it climbs again.</p>`;
function openHelp() { showModal((card, close) => { card.innerHTML = HELP; actions(card, [{ html: 'Got it', primary: true, on: close }]); }); }
function openMenu() {
  showModal((card, close) => {
    card.innerHTML = `<h2>${WORLDS[s.worldId].name}${s.zen ? ' · Zen' : ''}</h2>`;
    actions(card, [
      { html: 'Back to the map', primary: true, on: close },
      { html: 'Gaia report <small>charts and planet dials</small>', on: () => { close(); openReport(); } },
      { html: 'How to play', on: () => { close(); openHelp(); } },
      { html: 'Restart this world', on: () => { close(); confirmNew(s.worldId, s.zen); } },
      { html: 'Back to title', on: () => { close(); toTitle(); } },
    ]);
  });
}

// ---------- report ----------
function openReport() {
  const r = $('#report'); r.classList.remove('hidden'); s.paused = true;
  const dial = (id, label, min, max, val, fmt, hint) => `<div class="dial"><label for="d-${id}"><span>${label}</span><span id="dv-${id}">${fmt(val)}</span></label><input id="d-${id}" type="range" min="${min}" max="${max}" value="${val}"><small>${hint}</small></div>`;
  r.innerHTML = `<div class="head"><h2>GAIA REPORT</h2><button class="sq" id="repBack">&lt; MAP</button></div>
  <div id="charts">${[['temp', 'TEMP', '°'], ['co2', 'CO₂', ''], ['o2', 'O₂', '%'], ['life', 'LIFE', '%']].map(([k, n, u]) => `<div class="chart"><div class="hd"><span class="lbl">${n}</span><span>${(s.hist[k].at(-1) ?? '—')}${u}</span></div><canvas data-k="${k}"></canvas></div>`).join('')}</div>
  <section><span class="lbl">WORLD</span><div class="facts">
    <span>Ice ${Math.round(s.iceFrac * 100)}%</span><span>Land ${Math.round(s.landFrac * 100)}%</span>
    <span>Plants on land ${Math.round(s.vegFrac * 100)}%</span><span>Sea life ${Math.round((s.seaBio || 0) * 100)}%</span>
    <span>Sun ${Math.round(s.solar * s.dials.sun * 100)}%</span><span>Dust ${Math.round(s.dust * 100)}%</span></div></section>
  <section><span class="lbl">PLANET DIALS</span>
    ${dial('sun', 'Sun strength', 80, 120, Math.round(s.dials.sun * 100), (v) => v + '%', 'A brighter sun warms the whole world.')}
    ${dial('clouds', 'Cloud cover', 0, 100, Math.round(s.dials.clouds * 100), (v) => v + '%', 'More clouds bounce sunlight back to space.')}
    ${dial('drift', 'Continent drift', 0, 100, Math.round(s.dials.drift * 100), (v) => (v < 25 ? 'Slow' : v < 65 ? 'Medium' : 'Fast'), 'Faster drift means more volcanoes and more CO₂.')}
  </section>`;
  $('#repBack').onclick = () => { r.classList.add('hidden'); s.paused = false; updateHUD(); };
  const fmts = { sun: (v) => v + '%', clouds: (v) => v + '%', drift: (v) => (v < 25 ? 'Slow' : v < 65 ? 'Medium' : 'Fast') };
  for (const k of ['sun', 'clouds', 'drift']) {
    $('#d-' + k).oninput = (ev) => { const v = +ev.target.value; s.dials[k] = k === 'sun' ? v / 100 : v / 100; $('#dv-' + k).textContent = fmts[k](v); };
  }
  r.querySelectorAll('canvas').forEach((cv) => {
    const k = cv.dataset.k, data = s.hist[k], w = cv.clientWidth, h = 64, d = Math.min(3, window.devicePixelRatio || 1);
    cv.width = w * d; cv.height = h * d; const x = cv.getContext('2d'); x.scale(d, d);
    x.strokeStyle = '#22344a'; x.setLineDash([2, 2]); x.beginPath(); x.moveTo(0, h / 2); x.lineTo(w, h / 2); x.stroke(); x.setLineDash([]);
    if (data.length < 2) return;
    let lo = Math.min(...data), hi = Math.max(...data); if (hi - lo < 1) { hi += 0.5; lo -= 0.5; }
    x.strokeStyle = { temp: '#ffc45a', co2: '#ff8a6a', o2: '#9fd0ff', life: '#9be07a' }[k]; x.lineWidth = 2; x.beginPath();
    data.forEach((v, n) => { const px = n / (data.length - 1) * w, py = h - 4 - (v - lo) / (hi - lo) * (h - 8); n ? x.lineTo(px, py) : x.moveTo(px, py); });
    x.stroke();
  });
}

// ---------- input ----------
const pointers = new Map(); let gesture = null, holdTimer = null;
function tileAt(x, y) { const t = screenToTile(cam, vw, vh, x, y); return t.y >= 0 && t.y < H ? t : null; }
function paintAt(x, y) {
  const t = tileAt(x, y); if (!t) return;
  if (applyBrush(s, tool, t.x, t.y, shapeDir)) texDirty = true; else flushEvents();
}
function uiCovered(y) {
  const top = $('#top').getBoundingClientRect(), bot = $('#bottom').getBoundingClientRect();
  return y < top.bottom || y > bot.top;
}
canvas.addEventListener('pointerdown', (e) => {
  if (screen !== 'game' || modalOpen) return;
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) {
    const brushTool = tool && TOOLS.find((t) => t.id === tool).brush;
    gesture = { mode: brushTool ? 'paint' : 'pan', sx: e.clientX, sy: e.clientY, t0: performance.now(), moved: false, camX: cam.x, camY: cam.y, last: null };
    if (brushTool) {
      paintAt(e.clientX, e.clientY); gesture.last = tileAt(e.clientX, e.clientY);
      clearInterval(holdTimer); holdTimer = setInterval(() => { if (gesture && gesture.mode === 'paint') { const p = [...pointers.values()][0]; if (p) paintAt(p.x, p.y); } }, 160);
    }
  } else if (pointers.size === 2) {
    clearInterval(holdTimer);
    const [a, b] = [...pointers.values()], mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    gesture = { mode: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), z0: cam.z, mid0: mid, camX: cam.x, camY: cam.y, moved: true };
  }
});
canvas.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId) || !gesture) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (gesture.mode === 'pinch' && pointers.size >= 2) {
    const [a, b] = [...pointers.values()], mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const z = clamp(gesture.z0 * Math.hypot(a.x - b.x, a.y - b.y) / gesture.d0, zMin(), 40);
    const wx = gesture.camX + (gesture.mid0.x - vw / 2) / gesture.z0, wy = gesture.camY + (gesture.mid0.y - vh / 2) / gesture.z0;
    cam.z = z; cam.x = wx - (mid.x - vw / 2) / z; cam.y = wy - (mid.y - vh / 2) / z; clampCam(cam, vw, vh);
  } else if (gesture.mode === 'pan') {
    const dx = e.clientX - gesture.sx, dy = e.clientY - gesture.sy;
    if (Math.hypot(dx, dy) > 6) gesture.moved = true;
    cam.x = gesture.camX - dx / cam.z; cam.y = gesture.camY - dy / cam.z; clampCam(cam, vw, vh);
  } else if (gesture.mode === 'paint') {
    const t = tileAt(e.clientX, e.clientY);
    if (t && (!gesture.last || t.x !== gesture.last.x || t.y !== gesture.last.y)) { gesture.last = t; paintAt(e.clientX, e.clientY); }
  }
});
function endPointer(e) {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  if (gesture && gesture.mode === 'pan' && !gesture.moved && performance.now() - gesture.t0 < 450 && pointers.size === 0) tap(e.clientX, e.clientY);
  if (pointers.size === 0) { gesture = null; clearInterval(holdTimer); }
  else if (pointers.size === 1) { const p = [...pointers.values()][0]; gesture = { mode: 'pan', sx: p.x, sy: p.y, camX: cam.x, camY: cam.y, moved: true, t0: 0 }; }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('wheel', (e) => {
  if (screen !== 'game') return; e.preventDefault();
  const z = clamp(cam.z * Math.exp(-e.deltaY * 0.0015), zMin(), 40);
  const wx = cam.x + (e.clientX - vw / 2) / cam.z, wy = cam.y + (e.clientY - vh / 2) / cam.z;
  cam.z = z; cam.x = wx - (e.clientX - vw / 2) / z; cam.y = wy - (e.clientY - vh / 2) / z; clampCam(cam, vw, vh);
}, { passive: false });

function tap(x, y) {
  const t = tileAt(x, y); if (!t) return;
  const td = tool && TOOLS.find((q) => q.id === tool);
  if (td && td.tap) { if (applyTap(s, tool, t.x, t.y)) texDirty = true; flushEvents(); updateHUD(); return; }
  sel = sel && sel.x === t.x && sel.y === t.y ? null : t; renderInspect();
}

// ---------- screens ----------
function startGame(state) {
  s = state; screen = 'game'; tool = null; sel = null; layer = 'terrain'; acc = 0;
  $('#title').classList.add('hidden'); ['#top', '#bottom'].forEach((q) => $(q).classList.remove('hidden'));
  $('#report').classList.add('hidden');
  if (!tex) tex = createTexture();
  // frame the most interesting area: land near the equator
  let best = 0, bx = W / 2;
  for (let x = 0; x < W; x++) { let sc = 0; for (let y = 14; y < 30; y++) for (let dx = -6; dx <= 6; dx++) if (s.alt[idx(x + dx, y)] >= 0) sc++; if (sc > best) { best = sc; bx = x; } }
  cam.x = bx; cam.y = H / 2; cam.z = clamp(16, zMin(), 40); clampCam(cam, vw, vh);
  texDirty = true; renderOpts(); updateHUD(); layoutFloating();
  if (s.civ && s.civ.choice) s.events.push({ type: 'choice', age: s.civ.choice });
  flushEvents();
  save();
}
function confirmNew(worldId, zen) {
  const go = () => { const st = newWorld(worldId, zen); startGame(st); if (!localStorage.getItem('gaia2-helped')) { try { localStorage.setItem('gaia2-helped', '1'); } catch (e) {} openHelp(); } };
  if (s && screen === 'game' || hasSave()) {
    showModal((card, close) => {
      card.innerHTML = `<h2>Start ${zen ? 'Zen mode' : WORLDS[worldId].name}?</h2><p>This replaces your saved world.</p>`;
      actions(card, [{ html: 'Start', primary: true, on: () => { close(); go(); } }, { html: 'Cancel', on: close }]);
    });
  } else go();
}
function hasSave() { try { return !!localStorage.getItem(SAVE_KEY); } catch (e) { return false; } }
function save() { if (!s) return; try { localStorage.setItem(SAVE_KEY, serialize(s)); } catch (e) {} }
function load() { try { const str = localStorage.getItem(SAVE_KEY); return str ? deserialize(str) : null; } catch (e) { return null; } }

function toTitle() {
  if (s && screen === 'game') save();
  screen = 'title'; tool = null; sel = null; renderInspect();
  ['#top', '#bottom', '#report', '#toast'].forEach((q) => $(q).classList.add('hidden'));
  if (!demo) {
    demo = newWorld('blue'); demo.civ.on = true; demo.maxClass = 9; demo.civ.age = 2;
    const cands = []; for (let i = 0; i < N; i++) if (demo.alt[i] > 0.02 && demo.alt[i] < 0.4 && demo.bio[i] > 0.5) cands.push(i);
    for (let k = 0; k < 7 && cands.length; k++) demo.civ.towns.push({ i: cands[(Math.random() * cands.length) | 0] });
  }
  if (!tex) tex = createTexture();
  cam.z = clamp(Math.max(17, vh / (H - 10)), zMin(), 40); cam.y = H * 0.55; clampCam(cam, vw, vh); texDirty = true;
  const saved = load();
  const t = $('#title'); t.innerHTML = '<div class="shade"></div>';
  const inner = el('div', { class: 'inner' });
  inner.innerHTML = `<h1>GAIA</h1><div class="tag">Tend a living planet.</div>`;
  if (saved) {
    const era = saved.civ.on ? CIV_AGES[saved.civ.age].name : LIFE[saved.maxClass].age;
    const b = el('button', { class: 'world primary' }, `<span><div class="n">Continue</div><div class="d">${saved.zen ? 'Zen' : WORLDS[saved.worldId].name} · ${era}</div></span><span class="lv">&gt;</span>`);
    b.onclick = () => startGame(saved); inner.appendChild(b);
  }
  inner.appendChild(el('span', { class: 'lbl', style: 'margin-top:6px' }, 'NEW WORLD'));
  for (const id of WORLD_ORDER) {
    const w = WORLDS[id];
    const b = el('button', { class: 'world' }, `<span><div class="n">${w.name}</div><div class="d">${w.tag}</div></span><span class="lv">${w.level.toUpperCase()}</span>`);
    b.onclick = () => confirmNew(id, false); inner.appendChild(b);
  }
  const zen = el('button', { class: 'world' }, `<span><div class="n">Zen mode</div><div class="d">No goals, no energy. Every tool open.</div></span><span class="lv">FREE</span>`);
  zen.onclick = () => confirmNew('genesis', true); inner.appendChild(zen);
  const links = el('div', { class: 'links' });
  const help = el('button', {}, 'How to play'); help.onclick = openHelp;
  links.append(help, el('a', { href: 'v1/' }, 'Play the original (v1)'));
  inner.appendChild(links);
  t.appendChild(inner); t.classList.remove('hidden');
}

// ---------- loop ----------
function loop(now) {
  const dt = Math.min(0.25, (now - lastT) / 1000); lastT = now;
  const world = screen === 'game' ? s : demo;
  if (screen === 'game' && s) {
    if (!s.paused && !modalOpen && $('#report').classList.contains('hidden')) {
      acc += dt * s.speed; let n = 0;
      while (acc >= 0.1 && n < 8) { step(s, 0.1); acc -= 0.1; n++; }
      if (n === 8) acc = 0;
    }
    simFrame(s);
    if (s.events.length) flushEvents();
    hudT -= dt; if (hudT <= 0) { hudT = 0.2; updateHUD(); if (tool === 'climate') renderOpts(); }
    saveT -= dt; if (saveT <= 0) { saveT = 15; save(); }
  } else if (demo) { cam.x += dt * 0.7; clampCam(cam, vw, vh); }
  if (toastTimer > 0) { toastTimer -= dt; if (toastTimer <= 0) $('#toast').classList.add('hidden'); }
  if (world && tex) {
    if (texDirty || now - lastPaint > 300) { paintTexture(tex, world, screen === 'game' ? layer : 'terrain'); lastPaint = now; texDirty = false; }
    drawFrame(ctx, tex, world, cam, vw, vh, { dpr, time: now / 1000, layer: screen === 'game' ? layer : 'terrain', sel: screen === 'game' ? sel : null });
  }
  requestAnimationFrame(loop);
}

document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
window.addEventListener('pagehide', save);

window.__gaia = { get s() { return s; }, step, flushEvents, updateHUD, set tex(v) { texDirty = v; } };
buildHUD(); resize(); toTitle(); requestAnimationFrame(loop);
