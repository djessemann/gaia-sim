// GAIA v2 — UI, input, screens, loop.
import { W, H, N, B, BIOME_NAME, isWater, LIFE, CIV_AGES, CHOICES, TOOLS, WORLDS, WORLD_ORDER, BANDS, SEA_FAUNA, landFauna } from './data.js';
import { newWorld, step, frame as simFrame, applyBrush, applyTap, climate, choose, canUse, serialize, deserialize, idx, limitReason } from './sim.js';
import { createTexture, createClouds, paintTexture, drawFrame, clampCam, screenToTile } from './render.js';
import { unlock as audioUnlock, sfx, soundOn, setSound, suspend as audioSuspend } from './audio.js';

const $ = (q) => document.querySelector(q);
const el = (tag, attrs = {}, html = '') => { const e = document.createElement(tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (html) e.innerHTML = html; return e; };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const setHTML = (e, h) => { if (e._h !== h) { e._h = h; e.innerHTML = h; } };
const setText = (e, t) => { if (e.textContent !== t) e.textContent = t; };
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
let tex = null, clouds = null, texDirty = true, lastPaint = 0, acc = 0, lastT = performance.now(), hudT = 0, saveT = 0, demo = null;
const ripples = []; let brushAt = null;
const cam = { x: W / 2, y: H / 2, z: 16 };
const canvas = $('#map'), ctx = canvas.getContext('2d');
let vw = 0, vh = 0, dpr = 1;
const SPEEDS = [1, 2, 4];
const LAYERS = [
  { id: 'terrain', name: 'TERRAIN' },
  { id: 'climate', name: 'CLIMATE', ramp: 'linear-gradient(90deg,#283ca0,#468cdc,#5abec8,#6ebe64,#e6c850,#e66e3c,#aa2832)', ends: ['-40°', '15°', '60°'] },
  { id: 'life', name: 'LIFE', ramp: 'linear-gradient(90deg,#1e2024,#82dc5a)', ends: ['none', '', 'rich'] },
  { id: 'air', name: 'RAIN', ramp: 'linear-gradient(90deg,#96764e,#468cd2)', ends: ['dry', '', 'wet'] },
];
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
  { id: 'temp', k: 'TEMP', c: 'var(--warm)', why: 'Average temperature. The outlined part is what the next life step needs.' },
  { id: 'co2', k: 'CO₂', c: 'var(--co2)', why: 'CO₂ traps heat: more CO₂, warmer world. Life and rain slowly pull it down.' },
  { id: 'o2', k: 'O₂', c: 'var(--o2)', why: 'Oxygen comes from sea life and plants. Bigger animals need more of it.' },
  { id: 'life', k: 'LIFE', c: 'var(--life)', why: 'How much of the world is alive. More life refills energy faster.' },
];
function buildHUD() {
  const v = $('#vitals'); v.innerHTML = '';
  for (const x of VITALS) {
    const b = el('button', { class: 'vital', id: 'v-' + x.id, 'aria-label': x.k }, `<span class="hd"><span class="lbl">${x.k}</span><span class="val" style="color:${x.c}"></span></span><span class="bar"><span class="band hidden"></span><span class="fill" style="background:${x.c}"></span></span>`);
    b.onclick = () => toast(x.why, 5);
    v.appendChild(b);
  }
  const T = $('#tools'); T.innerHTML = '';
  for (const t of TOOLS) {
    const b = el('button', { 'data-tool': t.id, 'aria-label': t.name }, `<img alt="" src="${iconURL(t.id)}"><span>${t.name}</span>`);
    b.onclick = () => pickTool(t.id);
    T.appendChild(b);
  }
  $('#btnPause').onclick = () => { s.paused = !s.paused; sfx.tap(); updateHUD(); };
  $('#btnSpeed').onclick = () => { s.speed = SPEEDS[(SPEEDS.indexOf(s.speed) + 1) % SPEEDS.length]; sfx.tap(); updateHUD(); };
  $('#btnMenu').onclick = openMenu;
  $('#btnLayer').onclick = () => { const k = LAYERS.findIndex((l) => l.id === layer); setLayer(LAYERS[(k + 1) % LAYERS.length].id); sfx.tap(); };
  $('#goalrow').onclick = openGoals;
  $('#evorow').onclick = openEvolution;
  $('#inspect .x').onclick = () => { sel = null; renderInspect(); };
}
function setLayer(id) {
  layer = id; texDirty = true;
  const L = LAYERS.find((l) => l.id === id);
  setText($('#btnLayer .lbl'), L.name);
  const lg = $('#layerChip .legend');
  if (L.ramp) { lg.innerHTML = `<div class="ramp" style="background:${L.ramp}"></div><div class="ends"><span>${L.ends[0]}</span><span>${L.ends[1]}</span><span>${L.ends[2]}</span></div>`; lg.classList.remove('hidden'); }
  else lg.classList.add('hidden');
}

// ---------- tools + options row ----------
function pickTool(id) {
  const t = TOOLS.find((q) => q.id === id);
  if (!canUse(s, id)) { sfx.nope(); return toast(`${t.name} opens after goal ${t.unlock}.`); }
  tool = tool === id ? null : id; sel = null; sfx.tap(); renderInspect(); buildOpts(); updateHUD();
  if (tool && t.brush && !tipped.brush) { tipped.brush = true; toast('Tip: use two fingers to move the map while a brush is on.', 5); }
  if (tool && t.tap && !tipped.tap) { tipped.tap = true; toast('Tip: tap the tool again to put it away.', 4); }
}
const tipped = {};
function buildOpts() {
  const o = $('#opts'); o.innerHTML = '';
  if (tool === 'shape') {
    for (const [d, n] of [['raise', 'Raise'], ['lower', 'Lower']]) {
      const b = el('button', { class: 'pill' + (shapeDir === d ? ' on' : '') }, n);
      b.onclick = () => { shapeDir = d; sfx.tap(); buildOpts(); }; o.appendChild(b);
    }
  } else if (tool === 'climate') {
    const cool = el('button', { class: 'pill' }, 'Cool'), warm = el('button', { class: 'pill' }, 'Warm');
    cool.onclick = () => useClimate(-1); warm.onclick = () => useClimate(1);
    o.append(cool, warm);
  }
  o.appendChild(el('span', { class: 'hint', id: 'optHint' }));
  o.appendChild(el('span', { class: 'nrg', id: 'nrg' }, `<span class="lbl" id="nrgTxt"></span><span class="bar"><span class="fill" style="background:var(--o2)"></span></span>`));
  updateOpts();
  layoutFloating();
}
function useClimate(dir) {
  if (climate(s, dir)) { sfx.climate(dir); toast(dir > 0 ? 'More CO₂. The world will warm.' : 'Less CO₂. The world will cool.'); updateHUD(); }
  else { sfx.nope(); flushEvents(); }
}
function updateOpts() {
  const h = $('#optHint'); if (!h || !s) return;
  const t = tool && TOOLS.find((q) => q.id === tool);
  let txt;
  if (!tool) txt = 'Pick a tool, or tap a tile.';
  else if (tool === 'shape') txt = shapeDir === 'raise' ? 'Drag to raise land' : 'Drag to sink land';
  else if (tool === 'rain') txt = 'Drag to add rain';
  else if (tool === 'climate') { const p = Math.round(s.push || 0); txt = p ? `Greenhouse ${p > 0 ? '+' : ''}${p}, fading` : 'Whole world'; }
  else if (tool === 'seed') txt = s.maxClass === 0 ? 'Tap open sea' : 'Tap where life can grow';
  else if (tool === 'erupt') txt = 'Tap to erupt';
  else txt = 'Tap to strike';
  if (t && !s.zen) txt += ` · ${Math.ceil(t.cost)} energy`;
  setText(h, txt);
  const n = $('#nrg');
  n.classList.toggle('hidden', s.zen);
  if (!s.zen) { setText($('#nrgTxt'), `ENERGY ${Math.floor(s.energy)}`); n.querySelector('.fill').style.width = s.energy / s.energyMax * 100 + '%'; }
}

function layoutFloating() {
  const top = $('#top'), bot = $('#bottom');
  const th = top.classList.contains('hidden') ? 0 : top.offsetHeight, bh = bot.classList.contains('hidden') ? 0 : bot.offsetHeight;
  $('#toast').style.top = th + 8 + 'px';
  $('#layerChip').style.top = th + 8 + 'px';
  $('#inspect').style.bottom = bh + 8 + 'px';
}

// ---------- HUD update ----------
function setVital(id, text, pct, band) {
  const v = $('#v-' + id); setText(v.querySelector('.val'), text);
  v.querySelector('.fill').style.width = clamp(pct, 0, 1) * 100 + '%';
  const bd = v.querySelector('.band');
  if (band) { bd.classList.remove('hidden'); bd.style.left = clamp(band[0], 0, 1) * 100 + '%'; bd.style.width = (clamp(band[1], 0, 1) - clamp(band[0], 0, 1)) * 100 + '%'; }
  else bd.classList.add('hidden');
}
const tPct = (t) => (t + 40) / 100, cPct = (c) => (Math.log10(Math.max(10, c)) - 1) / 3, oPct = (o) => o / 30;
const eraName = (st) => (st.civ.on ? CIV_AGES[st.civ.age].name : LIFE[st.maxClass].age);

function updateHUD() {
  if (!s) return;
  const c = s.civ;
  setText($('#era'), eraName(s));
  setText($('#year'), `YEAR ${s.year.toFixed(2)} BILLION${s.zen ? ' · ZEN' : ''}`);
  setText($('#btnPause'), s.paused ? '▸' : 'II'); $('#btnPause').classList.toggle('on', s.paused);
  $('#btnPause').setAttribute('aria-label', s.paused ? 'Play' : 'Pause');
  setText($('#btnSpeed'), s.speed + '×');
  const next = s.maxClass + 1, bd = c.on ? { temp: [0, 36] } : (BANDS[next] || {});
  setVital('temp', Math.round(s.avgTemp) + '°', tPct(s.avgTemp), bd.temp && [tPct(bd.temp[0]), tPct(bd.temp[1])]);
  setVital('co2', s.co2 >= 9950 ? Math.round(s.co2 / 1000) + 'k' : String(Math.round(s.co2)), cPct(s.co2), null);
  setVital('o2', (s.o2 < 10 ? s.o2.toFixed(1) : Math.round(s.o2)) + '%', oPct(s.o2), bd.o2 != null && [oPct(bd.o2), 1]);
  setVital('life', Math.round(s.lifeFrac * 100) + '%', s.lifeFrac, null);
  // goal strip
  if (s.zen) { setText($('#goalLbl'), 'ZEN'); setText($('#goalTxt'), 'No goals. Just play.'); }
  else if (s.done) { setText($('#goalLbl'), 'DONE'); setText($('#goalTxt'), 'World complete. Keep playing.'); }
  else { setText($('#goalLbl'), `GOAL ${s.goal + 1}/5`); setText($('#goalTxt'), WORLDS[s.worldId].goals[s.goal].label); }
  // evolution strip
  const nx = $('#evorow .nx'), rq = $('#evorow .reqs'); let evo = 0;
  if (c.on) {
    if (c.ending === 'exodus') { setText(nx, '🚀 They left for the stars'); setHTML(rq, ''); }
    else if (c.choice) { setText(nx, 'A decision is waiting'); setHTML(rq, ''); }
    else if (c.age < 5) { setText(nx, `Next ${CIV_AGES[c.age + 1].icon} ${CIV_AGES[c.age + 1].name}`); setHTML(rq, `<span class="req ${s.avgTemp > 0 && s.avgTemp < 36 ? 'ok' : ''}">0–36°</span>`); evo = c.prog; }
    else { setText(nx, c.ending === 'harmony' ? '🌍 Living in balance' : '🚀 Space Age'); setHTML(rq, ''); }
  } else if (s.maxClass < 9 && s.reqs) {
    setText(nx, `Next ${LIFE[next].icon} ${LIFE[next].name}`);
    setHTML(rq, [...s.reqs].sort((a, b) => a.ok - b.ok).map((r) => `<span class="req ${r.ok ? 'ok' : ''}">${r.label}</span>`).join(''));
    evo = s.evo;
  } else { setText(nx, ''); setHTML(rq, ''); }
  $('#evobar div').style.width = clamp(evo, 0, 1) * 100 + '%';
  const hint = suggestTool();
  document.querySelectorAll('#tools button').forEach((b) => {
    const t = TOOLS.find((q) => q.id === b.dataset.tool);
    b.classList.toggle('pulse', hint === t.id && tool !== t.id);
    b.classList.toggle('on', b.dataset.tool === tool);
    b.classList.toggle('locked', !canUse(s, t.id));
    b.classList.toggle('poor', !s.zen && s.energy < t.cost);
  });
  updateOpts();
  if (sel) renderInspect();
}

// which tool helps with the current goal (gently highlighted)
function suggestTool() {
  if (!s || s.zen || s.done) return null;
  if (s.maxClass === 0 && s.warmSea > 0.1) return 'seed';
  const w = s.worldId, g = s.goal;
  if (w === 'genesis' && g === 1 && s.avgTemp > 34) return 'climate';
  if (w === 'aquaria' && g === 0) return 'shape';
  if (w === 'red' && g <= 1) return 'climate';
  return null;
}

// ---------- toast ----------
let toastTimer = 0;
function toast(text, secs = 3.2, good = false) {
  const t = $('#toast'); t.querySelector('span').textContent = text; t.classList.remove('hidden'); t.classList.toggle('good', good); toastTimer = secs;
}

// ---------- tile card ----------
function faunaFor(i) {
  const b = s.biome[i];
  if (s.civ.on) { const n = s.civ.towns.findIndex((t) => t.i === i); if (n >= 0) return n === 0 && s.civ.age >= 5 ? '🚀' : CIV_AGES[s.civ.age].icon; }
  if (s.bio[i] < 0.3 || s.maxClass < 1) return '';
  const list = isWater(b) ? (b === B.ICE ? null : SEA_FAUNA[s.maxClass]) : landFauna(s.maxClass, b);
  return list ? list[(s.hash[i] >> 4) % list.length] : (isWater(b) ? '' : '🌿');
}
function tileSwatch(i) {
  const d = tex && tex.img.data; if (!d) return 'transparent';
  const x = i % W, y = (i / W) | 0, o = ((y * 8 + 4) * W * 8 + x * 8 + 1) * 4;
  return `rgb(${d[o]},${d[o + 1]},${d[o + 2]})`;
}
function renderInspect() {
  const box = $('#inspect');
  if (!sel || screen !== 'game') { box.classList.add('hidden'); return; }
  const i = idx(sel.x, sel.y), b = s.biome[i], m = clamp(s.moist[i] + s.rainB[i], 0, 1);
  const wet = m < 0.25 ? 'dry' : m < 0.5 ? 'mild' : m < 0.75 ? 'wet' : 'very wet';
  const town = s.civ.on && s.civ.towns.some((t) => t.i === i);
  const lifeTxt = s.bio[i] > 0.02 ? `life ${Math.round(s.bio[i] * 100)}%` : 'no life';
  const bare = s.alt[i] >= 0 && s.bio[i] < 0.1 && b !== B.SNOW && b !== B.MOUNT && b !== B.SAND;
  const name = town ? `${CIV_AGES[s.civ.age].name} town` : (bare ? `Bare ${BIOME_NAME[b].toLowerCase()}` : BIOME_NAME[b]);
  const ic = box.querySelector('.ic'), sw = tileSwatch(i);
  setText(ic, faunaFor(i)); ic.style.background = sw;
  setText(box.querySelector('.nm'), name);
  setText(box.querySelector('.sub'), isWater(b) ? `${Math.round(s.temp[i])}° · ${lifeTxt}` : `${Math.round(s.temp[i])}° · ${wet} · ${lifeTxt}`);
  const why = s.bio[i] < 0.25 && !town ? limitReason(s, i) : '';
  setText(box.querySelector('.why'), why); box.querySelector('.why').classList.toggle('hidden', !why);
  if (box.classList.contains('hidden')) { box.classList.remove('hidden'); layoutFloating(); }
}

// ---------- cards ----------
function showModal(build) { modalQueue.push(build); if (!modalOpen) nextModal(); }
function nextModal() {
  const m = $('#modal'); const build = modalQueue.shift();
  if (!build) { m.classList.add('hidden'); modalOpen = false; return; }
  modalOpen = true; m.innerHTML = ''; const card = el('div', { class: 'card', role: 'dialog', 'aria-modal': 'true' });
  build(card, () => { sfx.tap(); nextModal(); }); m.appendChild(card); m.classList.remove('hidden');
  const first = card.querySelector('.actions button'); if (first) first.focus({ preventScroll: true });
}
function actions(card, list) {
  const a = el('div', { class: 'actions' });
  for (const it of list) { const b = el('button', { class: it.primary ? 'primary' : '' }, it.html); b.onclick = it.on; a.appendChild(b); }
  card.appendChild(a);
}
function trackHTML(upTo) {
  return `<div class="track" aria-hidden="true">${LIFE.slice(1).map((L, k) => `<span class="${k + 1 > upTo ? 'off' : ''}${k + 1 === upTo ? ' here' : ''}">${L.icon}</span>`).join('')}</div>`;
}
function reqHTML() {
  if (s.maxClass >= 9 || !s.reqs) return '';
  const next = s.maxClass + 1;
  return `<div class="list"><span class="lbl">NEXT · ${LIFE[next].name.toUpperCase()} ${LIFE[next].icon}</span>${s.reqs.map((r) => `<span class="${r.ok ? 'done' : 'now'}">${r.ok ? '✓' : '○'} ${r.label}${r.ok ? '' : `<br><span class="soft" style="font-size:18px">&nbsp;&nbsp;${r.tip}</span>`}</span>`).join('')}</div>`;
}

function openGoals() {
  sfx.tap();
  showModal((card, close) => {
    if (s.zen) { card.innerHTML = '<h2>Zen mode</h2><p>No goals and no energy. Every tool is open. Shape a world just for you.</p>'; }
    else {
      const gl = WORLDS[s.worldId].goals;
      card.innerHTML = `<span class="lbl">${WORLDS[s.worldId].name.toUpperCase()}</span><h2>Goals</h2>
      <div class="list">${gl.map((g, k) => `<span class="${k < s.goal ? 'done' : k === s.goal ? 'now' : 'later'}">${k < s.goal ? '✓' : k === s.goal ? '○' : '·'} ${g.label}</span>`).join('')}</div>` +
      (s.done ? '<p class="soft">Every goal met. This world is yours.</p>' : `<p><span class="lbl">HINT</span><br>${gl[s.goal].hint}</p><p class="soft">Each goal gives +20 energy.</p>`);
    }
    actions(card, [{ html: 'Back to the map', primary: true, on: close }]);
  });
}
function openEvolution() {
  sfx.tap();
  showModal((card, close) => {
    const c = s.civ;
    if (c.on) {
      card.innerHTML = `<span class="lbl">CIVILIZATION</span><h2>${CIV_AGES[c.age].name}</h2>
      <div class="track" aria-hidden="true" style="grid-template-columns:repeat(6,minmax(0,1fr))">${CIV_AGES.map((a, k) => `<span class="${k > c.age ? 'off' : ''}${k === c.age ? ' here' : ''}">${k === 5 ? '🚀' : a.icon}</span>`).join('')}</div>
      <p>${c.towns.length} towns. They grow on their own.</p><p class="soft">Keep the world between 0° and 36°. Factories add CO₂, so watch the heat.</p>`;
    } else {
      const pct = Math.round(s.evo * 100), next = s.maxClass + 1;
      card.innerHTML = `<span class="lbl">EVOLUTION</span><h2>${LIFE[s.maxClass].age}</h2>${trackHTML(s.maxClass)}` +
        (next <= 9 ? `${reqHTML()}<p class="soft">${s.reqs && s.reqs.every((r) => r.ok) ? `All needs met. ${LIFE[next].name} are on the way (${pct}%).` : 'Life climbs when every need is met.'}</p>` : '');
    }
    actions(card, [{ html: 'Back to the map', primary: true, on: close }]);
  });
}

function handleEvent(e) {
  if (e.type === 'toast') return toast(e.text);
  if (e.type === 'goal') { sfx.goal(); return toast(`Goal done: ${e.text}. +20 energy`, 4, true); }
  if (e.type === 'civ') { sfx.goal(); return toast(`${CIV_AGES[e.age].name} begins`, 4, true); }
  if (e.type === 'age') return showModal((card, close) => {
    sfx.age();
    const L = LIFE[e.cls];
    card.innerHTML = `<div class="big">${L.icon}</div><h2>${L.age}</h2><p>${L.desc}</p>${trackHTML(e.cls)}` +
      (e.cls < 9 ? reqHTML() : '<p class="soft">Their towns will grow on their own. Keep the world between 0° and 36°.</p>');
    actions(card, [{ html: 'Continue', primary: true, on: close }]);
  });
  if (e.type === 'setback') return showModal((card, close) => {
    sfx.sad();
    card.innerHTML = `<h2>${e.title}</h2><p>${e.text}</p><p class="soft">Setbacks are part of the story. Life always finds a way back.</p>`;
    actions(card, [{ html: 'OK', primary: true, on: close }]);
  });
  if (e.type === 'choice') return showModal((card, close) => {
    sfx.goal();
    const ch = CHOICES[e.age];
    card.innerHTML = `<span class="lbl">${CIV_AGES[e.age].name.toUpperCase()}</span><h2>${ch.title}</h2><p>${ch.text}</p>`;
    actions(card, ch.options.map((o, k) => ({ html: `<span>${o.label}</span><small>${o.note}</small>`, on: () => { choose(s, k); flushEvents(); close(); } })));
  });
  if (e.type === 'ending') return showModal((card, close) => {
    e.kind === 'collapse' ? sfx.sad() : sfx.age();
    const icon = e.kind === 'exodus' ? '🚀' : e.kind === 'harmony' ? '🌍' : '🍃';
    card.innerHTML = `<div class="big">${icon}</div><h2>${e.title}</h2><p>${e.text}</p>`;
    actions(card, [{ html: 'Keep watching', primary: true, on: close }, { html: 'Back to title', on: () => { close(); toTitle(); } }]);
  });
  if (e.type === 'complete') return showModal((card, close) => {
    sfx.age();
    card.innerHTML = `<div class="big">🌍</div><h2>${WORLDS[s.worldId].name} complete</h2><p>You met every goal on this world. It's yours to keep tending.</p>`;
    actions(card, [{ html: 'Keep playing', primary: true, on: close }, { html: 'Pick a new world', on: () => { close(); toTitle(); } }]);
  });
}
function flushEvents() { if (!s) return; for (const e of s.events.splice(0)) handleEvent(e); }

const HELP = `<h2>How to play</h2>
<p>Shape the land, tune the climate, and guide life from microbes to a civilization.</p>
<div class="list">
<span>· Tap a tool, then tap or drag on the map. Tap the tool again to put it away.</span>
<span>· No tool picked: drag to move, pinch to zoom, tap a tile to look at it.</span>
<span>· Life spreads on its own. You make the world it can live in.</span>
<span>· The outlined part of each bar is what the next life step needs.</span>
<span>· Tap the goal or the next step to see more.</span>
<span>· Energy refills over time. More life, faster refills.</span>
<span>· Nothing is lost for good. If life dies back, fix the climate and it climbs again.</span>
</div>`;
function openHelp() { showModal((card, close) => { card.innerHTML = HELP; actions(card, [{ html: 'Got it', primary: true, on: close }]); }); }
function openIntro() {
  showModal((card, close) => {
    const w = WORLDS[s.worldId];
    let first = false;
    try { first = !localStorage.getItem('gaia2-helped'); localStorage.setItem('gaia2-helped', '1'); } catch (e) {}
    card.innerHTML = s.zen
      ? `<span class="lbl">ZEN MODE</span><h2>A world of your own</h2><p>No goals and no energy. Every tool is open.</p>`
      : `<span class="lbl">${w.level.toUpperCase()}</span><h2>${w.name}</h2><p>${w.tag}</p><div class="list"><span class="lbl">FIRST GOAL</span><span class="now">${w.goals[0].label}</span><span class="soft">${w.goals[0].hint}</span></div>`;
    if (first) card.innerHTML += `<p class="soft">Tap a tool, then the map. Drag to move, pinch to zoom.</p>`;
    actions(card, [{ html: 'Begin', primary: true, on: close }]);
  });
}
function openMenu() {
  sfx.tap();
  showModal((card, close) => {
    card.innerHTML = `<span class="lbl">${s.zen ? 'ZEN MODE' : WORLDS[s.worldId].name.toUpperCase()}</span><h2>${eraName(s)}</h2>`;
    const snd = { html: `Sound <small>${soundOn() ? 'On' : 'Off'}</small>`, on: () => { setSound(!soundOn()); close(); openMenu(); } };
    actions(card, [
      { html: 'Back to the map', primary: true, on: close },
      { html: 'Gaia report <small>Charts and planet dials</small>', on: () => { close(); openReport(); } },
      { html: 'How to play', on: () => { close(); openHelp(); } },
      snd,
      { html: 'Restart this world', on: () => { close(); confirmNew(s.worldId, s.zen); } },
      { html: 'Back to title', on: () => { close(); toTitle(); } },
    ]);
  });
}

// ---------- report ----------
function openReport() {
  const r = $('#report'); r.classList.remove('hidden');
  const fmts = { sun: (v) => (v === 100 ? 'Normal' : (v > 100 ? '+' : '') + (v - 100) + '%'), clouds: (v) => v + '%', drift: (v) => (v < 25 ? 'Slow' : v < 65 ? 'Medium' : 'Fast') };
  const dial = (id, label, min, max, val, hint) => `<div class="dial"><label for="d-${id}"><span>${label}</span><span id="dv-${id}">${fmts[id](val)}</span></label><input id="d-${id}" type="range" min="${min}" max="${max}" value="${val}"><small>${hint}</small></div>`;
  r.innerHTML = `<div class="wrap"><div class="head"><h2>GAIA REPORT</h2><button class="sq" id="repBack">&lt; MAP</button></div>
  <div id="charts">${[['temp', 'TEMP', '°'], ['co2', 'CO₂', ''], ['o2', 'O₂', '%'], ['life', 'LIFE', '%']].map(([k, n, u]) => `<div class="chart"><div class="hd"><span class="lbl">${n}</span><span>${(s.hist[k].at(-1) ?? '—')}${u}</span></div><canvas data-k="${k}" aria-label="${n} over time"></canvas></div>`).join('')}</div>
  <section><span class="lbl">WORLD</span><div class="facts">
    <span>Ice ${Math.round(s.iceFrac * 100)}%</span><span>Land ${Math.round(s.landFrac * 100)}%</span>
    <span>Plants on land ${Math.round(s.vegFrac * 100)}%</span><span>Sea life ${Math.round((s.seaBio || 0) * 100)}%</span>
    <span>Sunlight ${Math.round(s.solar * s.dials.sun * 100)}%</span><span>Dust ${Math.round(s.dust * 100)}%</span></div></section>
  <section><span class="lbl">PLANET DIALS</span>
    ${dial('sun', 'Sun boost', 80, 120, Math.round(s.dials.sun * 100), 'A brighter sun warms the whole world.')}
    ${dial('clouds', 'Cloud cover', 0, 100, Math.round(s.dials.clouds * 100), 'More clouds bounce sunlight back to space.')}
    ${dial('drift', 'Continent drift', 0, 100, Math.round(s.dials.drift * 100), 'Faster drift means more volcanoes and more CO₂.')}
  </section></div>`;
  $('#repBack').onclick = () => { r.classList.add('hidden'); sfx.tap(); updateHUD(); };
  for (const k of ['sun', 'clouds', 'drift']) {
    $('#d-' + k).oninput = (ev) => { const v = +ev.target.value; s.dials[k] = v / 100; setText($('#dv-' + k), fmts[k](v)); };
  }
  r.querySelectorAll('canvas').forEach((cv) => {
    const k = cv.dataset.k, data = s.hist[k], w = cv.clientWidth, h = 64, d = Math.min(3, window.devicePixelRatio || 1);
    cv.width = w * d; cv.height = h * d; const x = cv.getContext('2d'); x.scale(d, d);
    if (data.length < 2) { x.fillStyle = '#6f8399'; x.font = '16px VT323'; x.fillText('Gathering data…', 4, h / 2 + 4); return; }
    let lo = Math.min(...data), hi = Math.max(...data); if (hi - lo < 1) { hi += 0.5; lo -= 0.5; }
    x.strokeStyle = { temp: '#ffc45a', co2: '#ff8a6a', o2: '#9fd0ff', life: '#9be07a' }[k]; x.lineWidth = 2; x.beginPath();
    data.forEach((v, n) => { const px = n / (data.length - 1) * w, py = h - 4 - (v - lo) / (hi - lo) * (h - 8); n ? x.lineTo(px, py) : x.moveTo(px, py); });
    x.stroke();
  });
}

// ---------- input ----------
const pointers = new Map(); let gesture = null, holdTimer = null, lastPaintSfx = 0;
function tileAt(x, y) { const t = screenToTile(cam, vw, vh, x, y); return t.y >= 0 && t.y < H ? t : null; }
function paintAt(x, y) {
  const t = tileAt(x, y); if (!t) return;
  brushAt = { x: t.x, y: t.y, r: tool === 'rain' ? 2 : 1 };
  if (applyBrush(s, tool, t.x, t.y, shapeDir)) { texDirty = true; const n = performance.now(); if (n - lastPaintSfx > 120) { lastPaintSfx = n; sfx.paint(); } }
  else { flushEvents(); stopPaint(); }
}
function stopPaint() { clearInterval(holdTimer); holdTimer = null; brushAt = null; if (gesture && gesture.mode === 'paint') gesture.mode = 'done'; }
canvas.addEventListener('pointerdown', (e) => {
  audioUnlock();
  if (screen !== 'game' || modalOpen) return;
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) {
    const brushTool = tool && TOOLS.find((t) => t.id === tool).brush;
    gesture = { mode: brushTool ? 'paint' : 'pan', sx: e.clientX, sy: e.clientY, t0: performance.now(), moved: false, camX: cam.x, camY: cam.y, last: null };
    if (brushTool) {
      paintAt(e.clientX, e.clientY); gesture.last = tileAt(e.clientX, e.clientY);
      clearInterval(holdTimer); holdTimer = setInterval(() => { if (gesture && gesture.mode === 'paint') { const p = [...pointers.values()][0]; if (p) paintAt(p.x, p.y); } }, 180);
    }
  } else if (pointers.size === 2) {
    stopPaint();
    const [a, b] = [...pointers.values()], mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    gesture = { mode: 'pinch', d0: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)), z0: cam.z, mid0: mid, camX: cam.x, camY: cam.y, moved: true };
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
    if (Math.hypot(dx, dy) > 7) gesture.moved = true;
    if (gesture.moved) { cam.x = gesture.camX - dx / cam.z; cam.y = gesture.camY - dy / cam.z; clampCam(cam, vw, vh); }
  } else if (gesture.mode === 'paint') {
    const t = tileAt(e.clientX, e.clientY);
    if (t && (!gesture.last || t.x !== gesture.last.x || t.y !== gesture.last.y)) { gesture.last = t; paintAt(e.clientX, e.clientY); }
  }
});
function endPointer(e) {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  if (gesture && gesture.mode === 'pan' && !gesture.moved && performance.now() - gesture.t0 < 500 && pointers.size === 0) tap(e.clientX, e.clientY);
  if (pointers.size === 0) { gesture = null; stopPaint(); }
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
window.addEventListener('keydown', (e) => {
  if (screen !== 'game' || !s || e.metaKey || e.ctrlKey) return;
  if (modalOpen) { if (e.key === 'Escape') nextModal(); return; }
  if (e.key === ' ') { e.preventDefault(); s.paused = !s.paused; updateHUD(); }
  else if (e.key === 'Escape') { tool = null; sel = null; buildOpts(); renderInspect(); updateHUD(); }
  else if (e.key >= '1' && e.key <= '6') pickTool(TOOLS[+e.key - 1].id);
  else if (e.key === 'l') $('#btnLayer').click();
});

function tap(x, y) {
  const t = tileAt(x, y); if (!t) return;
  const td = tool && TOOLS.find((q) => q.id === tool);
  if (td && td.tap) {
    if (applyTap(s, tool, t.x, t.y)) {
      texDirty = true; ripples.push({ x: t.x, y: t.y, t0: performance.now() / 1000, big: tool !== 'seed' });
      tool === 'seed' ? sfx.seed() : tool === 'erupt' ? sfx.rumble() : sfx.boom();
      if (navigator.vibrate) navigator.vibrate(tool === 'seed' ? 8 : 30);
    } else sfx.nope();
    flushEvents(); updateHUD(); return;
  }
  ripples.push({ x: t.x, y: t.y, t0: performance.now() / 1000 });
  sel = sel && sel.x === t.x && sel.y === t.y ? null : t; sfx.tap(); renderInspect();
}

// ---------- screens ----------
function showGameUI(show) {
  ['#top', '#bottom', '#layerChip'].forEach((q) => $(q).classList.toggle('hidden', !show));
  if (!show) ['#report', '#toast', '#inspect'].forEach((q) => $(q).classList.add('hidden'));
}
function startGame(state, intro) {
  s = state; screen = 'game'; tool = null; sel = null; acc = 0;
  $('#title').classList.add('hidden'); showGameUI(true);
  if (!tex) tex = createTexture();
  clouds = createClouds(s.hash[0] * 131 + s.hash[1]);
  setLayer('terrain');
  // frame the most interesting area: land and shallow sea near the equator
  let best = -1, bx = W / 2;
  for (let x = 0; x < W; x++) { let sc = 0; for (let y = 12; y < 32; y++) for (let dx = -7; dx <= 7; dx++) { const a = s.alt[idx(x + dx, y)]; if (a >= 0 && a < 0.6) sc += 2; else if (a < 0 && a > -0.3) sc += 1; } if (sc > best) { best = sc; bx = x; } }
  cam.x = bx; cam.y = H / 2; cam.z = clamp(vw < 500 ? 16 : 20, zMin(), 40); clampCam(cam, vw, vh);
  texDirty = true; buildOpts(); updateHUD(); layoutFloating();
  if (intro) openIntro();
  if (s.civ && s.civ.choice) s.events.push({ type: 'choice', age: s.civ.choice });
  flushEvents();
  save();
}
function confirmNew(worldId, zen) {
  const go = () => startGame(newWorld(worldId, zen), true);
  if ((s && screen === 'game') || hasSave()) {
    showModal((card, close) => {
      card.innerHTML = `<h2>Start ${zen ? 'Zen mode' : WORLDS[worldId].name}?</h2><p>This replaces your saved world.</p>`;
      actions(card, [{ html: 'Start', primary: true, on: () => { close(); go(); } }, { html: 'Cancel', on: close }]);
    });
  } else go();
}
function hasSave() { try { return !!localStorage.getItem(SAVE_KEY); } catch (e) { return false; } }
function save() { if (!s || screen !== 'game') return; try { localStorage.setItem(SAVE_KEY, serialize(s)); } catch (e) {} }
function load() { try { const str = localStorage.getItem(SAVE_KEY); return str ? deserialize(str) : null; } catch (e) { return null; } }

function toTitle() {
  if (s && screen === 'game') save();
  screen = 'title'; tool = null; sel = null; showGameUI(false);
  if (!demo) {
    demo = newWorld('blue'); demo.civ.on = true; demo.maxClass = 9; demo.civ.age = 2;
    const cands = []; for (let i = 0; i < N; i++) if (demo.alt[i] > 0.02 && demo.alt[i] < 0.4 && demo.bio[i] > 0.5) cands.push(i);
    for (let k = 0; k < 7 && cands.length; k++) demo.civ.towns.push({ i: cands[(Math.random() * cands.length) | 0] });
  }
  clouds = createClouds(77);
  if (!tex) tex = createTexture();
  cam.z = clamp(Math.max(17, vh / (H - 10)), zMin(), 40); cam.y = H * 0.55; clampCam(cam, vw, vh); texDirty = true;
  const saved = load();
  const t = $('#title'); t.innerHTML = '<div class="shade"></div>';
  const inner = el('div', { class: 'inner' });
  inner.innerHTML = `<h1>GAIA</h1><div class="tag">Tend a living planet.</div>`;
  if (saved) {
    const b = el('button', { class: 'world primary' }, `<span><div class="n">Continue</div><div class="d">${saved.zen ? 'Zen mode' : WORLDS[saved.worldId].name} · ${eraName(saved)}</div></span><span class="lv">▸</span>`);
    b.onclick = () => { audioUnlock(); sfx.tap(); startGame(saved, false); }; inner.appendChild(b);
  }
  inner.appendChild(el('span', { class: 'lbl', style: 'margin-top:4px' }, saved ? 'OR START A NEW WORLD' : 'CHOOSE A WORLD'));
  for (const id of WORLD_ORDER) {
    const w = WORLDS[id];
    const b = el('button', { class: 'world' }, `<span><div class="n">${w.name}</div><div class="d">${w.tag}</div></span><span class="lv">${w.level.toUpperCase()}</span>`);
    b.onclick = () => { audioUnlock(); sfx.tap(); confirmNew(id, false); }; inner.appendChild(b);
  }
  const zen = el('button', { class: 'world' }, `<span><div class="n">Zen mode</div><div class="d">No goals, no energy. Every tool open.</div></span><span class="lv">FREE</span>`);
  zen.onclick = () => { audioUnlock(); sfx.tap(); confirmNew('genesis', true); }; inner.appendChild(zen);
  const links = el('div', { class: 'links' });
  const help = el('button', {}, 'How to play'); help.onclick = () => { audioUnlock(); openHelp(); };
  links.append(help, el('a', { href: 'v1/' }, 'Play the original'));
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
    hudT -= dt; if (hudT <= 0) { hudT = 0.2; updateHUD(); }
    saveT -= dt; if (saveT <= 0) { saveT = 15; save(); }
  } else if (demo) { cam.x += dt * 0.7; clampCam(cam, vw, vh); }
  if (toastTimer > 0) { toastTimer -= dt; if (toastTimer <= 0) $('#toast').classList.add('hidden'); }
  while (ripples.length && now / 1000 - ripples[0].t0 > 1) ripples.shift();
  if (world && tex) {
    if (texDirty || now - lastPaint > 300) { paintTexture(tex, world, screen === 'game' ? layer : 'terrain'); lastPaint = now; texDirty = false; }
    drawFrame(ctx, tex, world, cam, vw, vh, {
      dpr, time: now / 1000, layer: screen === 'game' ? layer : 'terrain', sel: screen === 'game' ? sel : null,
      clouds, ripples, brush: screen === 'game' ? brushAt : null,
    });
  }
  requestAnimationFrame(loop);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { save(); audioSuspend(true); } else { audioSuspend(false); lastT = performance.now(); }
});
window.addEventListener('pagehide', save);

window.__gaia = { get s() { return s; }, step, flushEvents, updateHUD, set tex(v) { texDirty = v; } };
buildHUD(); resize(); toTitle(); requestAnimationFrame(loop);
