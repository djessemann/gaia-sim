// GAIA v2 — simulation. Pure logic, no DOM. Time unit: seconds of play at 1x.
import {
  W, H, N, B, BIOME_CAP, isWater, LIFE, lifeReqs, EVO_TIME, SURVIVE, CIV_AGES, CIV_AGE_TIME, CHOICES, TOOLS, WORLDS,
} from './data.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrapX = (x) => ((x % W) + W) % W;
export const idx = (x, y) => y * W + wrapX(x);

function rng(seed) {
  let a = seed >>> 0 || 1;
  return () => { a ^= a << 13; a >>>= 0; a ^= a >> 17; a ^= a << 5; a >>>= 0; return a / 4294967296; };
}

// value noise that wraps in x
function fractal(rand, octaves, base) {
  const out = new Float32Array(N); let amp = 1, tot = 0;
  for (let o = 0; o < octaves; o++) {
    const gw = base * (1 << o), gh = Math.max(2, Math.round(gw * H / W));
    const g = new Float32Array((gh + 1) * gw); for (let i = 0; i < g.length; i++) g[i] = rand();
    for (let y = 0; y < H; y++) {
      const fy = y / H * gh, y0 = fy | 0; let ty = fy - y0; ty = ty * ty * (3 - 2 * ty);
      for (let x = 0; x < W; x++) {
        const fx = x / W * gw, x0 = fx | 0, x1 = (x0 + 1) % gw; let tx = fx - x0; tx = tx * tx * (3 - 2 * tx);
        const a = g[y0 * gw + x0], b = g[y0 * gw + x1], c = g[(y0 + 1) * gw + x0], d = g[(y0 + 1) * gw + x1];
        out[y * W + x] += amp * ((a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty);
      }
    }
    tot += amp; amp *= 0.5;
  }
  for (let i = 0; i < N; i++) out[i] /= tot;
  return out;
}

function rankTo(arr) { // uniform 0..1 by rank
  const order = Array.from(arr, (v, i) => i).sort((a, b) => arr[a] - arr[b]);
  const r = new Float32Array(N); order.forEach((i, k) => { r[i] = k / (N - 1); }); return r;
}

const LAT = new Float32Array(H);
for (let y = 0; y < H; y++) LAT[y] = Math.abs((y + 0.5) / H * 2 - 1);

export function newWorld(worldId, zen = false) {
  const w = WORLDS[worldId], st = w.setup, rand = rng(st.seed * 7919 + (Date.now() % 100000));
  const s = {
    v: 2, worldId, zen, t: 0, year: st.startYear, speed: 1, paused: false, rock: st.rock || null,
    alt: new Float32Array(N), rainB: new Float32Array(N), bio: new Float32Array(N),
    moist: new Float32Array(N), temp: new Float32Array(N), biome: new Uint8Array(N), hash: new Uint8Array(N),
    solar: st.solar, co2: st.co2, o2: st.o2, dust: 0, avgTemp: 15,
    iceFrac: 0, vegFrac: 0, lifeFrac: 0, landFrac: 0, warmSea: 0,
    maxClass: st.maxClass, peakClass: st.maxClass, evo: 0, seeded: st.maxClass > 0, badTime: 0,
    energy: zen ? 999 : 50, energyMax: 100,
    goal: 0, done: false,
    dials: { sun: 1, clouds: 0.5, drift: st.drift },
    civ: { on: false, age: 0, prog: 0, towns: [], techMul: 1, smogMul: 1, growMul: 1, clearing: false, ending: null, badTime: 0, asked: {} },
    push: 0, hist: { temp: [], co2: [], o2: [], life: [] }, histT: 0,
    events: [], dirtyTerrain: true, moistT: 0,
  };
  // terrain
  const n1 = fractal(rand, 5, 3), n2 = fractal(rand, 4, 6);
  const mix = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const y = (i / W) | 0;
    mix[i] = n1[i] * 0.8 + n2[i] * 0.2 - (LAT[y] > 0.9 ? 0.15 : 0); // keep poles mostly sea
  }
  const r = rankTo(mix), sq = 1 - st.landFrac;
  for (let i = 0; i < N; i++) s.alt[i] = r[i] < sq ? -Math.pow((sq - r[i]) / sq, 0.7) : Math.pow((r[i] - sq) / (1 - sq), 1.8) * 0.95;
  for (let i = 0; i < N; i++) s.hash[i] = (rand() * 256) | 0;
  if (st.dry) for (let i = 0; i < N; i++) s.rainB[i] = -0.25;
  recomputeMoisture(s);
  // settle climate quickly so the first frame is right
  s.avgTemp = targetTemp(s);
  for (let k = 0; k < 6; k++) { updateTiles(s); s.avgTemp = targetTemp(s); }
  if (st.alive || st.maxClass > 0) {
    for (let i = 0; i < N; i++) s.bio[i] = st.alive ? capacity(s, i) * 0.9 : (isWater(s.biome[i]) ? capacity(s, i) * 0.5 : 0);
  }
  updateTiles(s); summarize(s);
  return s;
}

// ---- moisture from distance to water and rain belts ----
export function recomputeMoisture(s) {
  const dist = new Int16Array(N).fill(99); const q = [];
  for (let i = 0; i < N; i++) if (s.alt[i] < 0) { dist[i] = 0; q.push(i); }
  for (let h = 0; h < q.length; h++) {
    const i = q[h], x = i % W, y = (i / W) | 0, d = dist[i] + 1;
    const nb = [idx(x + 1, y), idx(x - 1, y), y > 0 ? i - W : -1, y < H - 1 ? i + W : -1];
    for (const j of nb) if (j >= 0 && dist[j] > d) { dist[j] = d; q.push(j); }
  }
  for (let i = 0; i < N; i++) {
    const y = (i / W) | 0, lat = LAT[y];
    const belt = 0.55 + 0.45 * Math.cos(lat * Math.PI * 3); // wet equator, dry 30°, wet 60°, dry poles
    const near = clamp(1 - dist[i] / 9, 0, 1);
    s.moist[i] = clamp(0.12 + 0.5 * near + 0.38 * belt - Math.max(0, s.alt[i] - 0.6) * 0.4, 0, 1);
  }
  s.dirtyTerrain = true;
}

// ---- climate ----
function targetTemp(s) {
  const gh = 9 * Math.log2(Math.max(5, s.co2) / 280);
  const albedo = 0.30 + 0.30 * s.iceFrac - 0.04 * s.vegFrac + 0.10 * (s.dials.clouds - 0.5);
  return 15 + 70 * (s.solar * s.dials.sun - 1) + gh - 60 * (albedo - 0.30) - 14 * s.dust;
}

function classify(s, i, t) {
  const a = s.alt[i];
  if (a < 0) {
    if (t < -2) return B.ICE;
    return a < -0.45 ? B.DEEP : a < -0.08 ? B.SEA : B.SHALLOW;
  }
  const m = clamp(s.moist[i] + s.rainB[i], 0, 1);
  if (t < -8) return m > 0.3 ? B.SNOW : (a > 0.6 ? B.MOUNT : B.DESERT);
  if (a > 0.6) return t < 2 && m > 0.2 ? B.SNOW : B.MOUNT;
  if (t < -1) return B.TUNDRA;
  if (a < 0.03 && m < 0.7) return B.SAND;
  if (t < 7) return m > 0.35 ? B.TAIGA : B.TUNDRA;
  if (m > 0.86 && a < 0.2) return B.WETLAND;
  if (t >= 23) return m < 0.3 ? B.DESERT : m < 0.55 ? B.SAVANNA : B.RAIN;
  return m < 0.22 ? B.DESERT : m < 0.45 ? B.GRASS : B.FOREST;
}

function updateTiles(s) {
  let ice = 0;
  for (let i = 0; i < N; i++) {
    const y = (i / W) | 0;
    const t = s.avgTemp + 18.3 - 44 * Math.pow(LAT[y], 1.4) - 30 * Math.max(0, s.alt[i]);
    s.temp[i] = t;
    const b = classify(s, i, t); s.biome[i] = b;
    if (b === B.ICE || b === B.SNOW) ice++;
  }
  s.iceFrac = ice / N;
}

const tempFit = (t, lo, hi) => (t <= lo - 8 || t >= hi + 10 ? 0 : t < lo ? (t - lo + 8) / 8 : t > hi ? (hi + 10 - t) / 10 : 1);

// how much life a tile can hold right now
export function capacity(s, i) {
  if (s.maxClass < 1) return 0;
  const b = s.biome[i], t = s.temp[i];
  if (b === B.ICE) return 0;
  if (isWater(b)) return BIOME_CAP[b] * tempFit(t, 2, 32);
  // land: plants need an ozone layer
  if (s.o2 < 2) return 0;
  const m = clamp(s.moist[i] + s.rainB[i], 0, 1);
  return BIOME_CAP[b] * tempFit(t, 5, 30) * clamp(0.3 + m, 0, 1) * clamp((s.o2 - 2) / 4, 0, 1);
}

function summarize(s) {
  let land = 0, veg = 0, life = 0, sea = 0, warm = 0, seaBio = 0, alive = 0;
  for (let i = 0; i < N; i++) {
    if (s.bio[i] > 0.01) alive++;
    if (s.alt[i] >= 0) { land++; if (s.bio[i] > 0.2) veg++; }
    else { sea++; seaBio += s.bio[i]; if (s.temp[i] > 0 && s.temp[i] < 60) warm++; }
    life += s.bio[i];
  }
  s.landFrac = land / N; s.vegFrac = land ? veg / land : 0; s.lifeFrac = clamp(life / N / 0.75, 0, 1);
  s.warmSea = sea ? warm / sea : 0; s.seaBio = sea ? seaBio / sea : 0; s.aliveTiles = alive;
}

// ---- main step ----
export function step(s, dt) {
  s.t += dt; s.year += dt * 0.0016;
  // climate
  const tgt = targetTemp(s);
  s.avgTemp += (tgt - s.avgTemp) * Math.min(1, 0.06 * dt);
  s.dust = Math.max(0, s.dust - s.dust * 0.05 * dt);
  // slow brightening sun, like the real one
  if (s.solar < 1.02) s.solar += 0.00002 * dt;
  // carbon: volcanoes add, rock weathering and life remove
  const f = clamp(Math.exp((s.avgTemp - 15) / 18), 0.2, 3);
  let civSmog = 0;
  if (s.civ.on) civSmog = s.civ.towns.length * CIV_AGES[s.civ.age].smog * s.civ.smogMul * 0.35;
  const add = 1.0 + 4.5 * s.dials.drift + civSmog;
  const lifeT = clamp((s.avgTemp - 2) / 16, 0.05, 1); // cold life grows slowly and draws down less carbon
  const remove = s.co2 / Math.pow(1.3, s.push || 0) * (0.004 * s.landFrac * f + 0.012 * s.lifeFrac * lifeT);
  if (s.push) s.push = Math.abs(s.push) < 0.01 ? 0 : s.push - Math.sign(s.push) * dt / 400;
  s.co2 = Math.max(5, s.co2 + (add - remove) * dt);
  // oxygen: photosynthesis makes it, rocks and decay use it
  const photo = s.maxClass >= 1 ? 0.18 * (s.seaBio * 0.8 + s.vegFrac * 0.6) : 0;
  s.o2 = clamp(s.o2 + (photo - 0.006 * s.o2) * dt, 0, 35);

  // tiles
  s.moistT -= dt;
  for (let i = 0; i < N; i++) if (s.rainB[i] > 0) s.rainB[i] = Math.max(0, s.rainB[i] - 0.004 * dt);
  updateTiles(s);
  // life
  for (let i = 0; i < N; i++) {
    const cap = capacity(s, i), v = s.bio[i], r = s.alt[i] < 0 ? 0.16 : 0.09;
    if (v > cap) s.bio[i] = Math.max(0, v - (v - cap) * 0.25 * dt);
    else if (v > 0) s.bio[i] = Math.min(cap, v + r * v * (1 - v / Math.max(cap, 0.01)) * dt);
  }
  // spreading
  const tries = Math.round(1100 * dt);
  for (let k = 0; k < tries; k++) {
    const i = (Math.random() * N) | 0; if (s.bio[i] < 0.25) continue;
    const x = i % W, y = (i / W) | 0, d = (Math.random() * 4) | 0;
    const j = d === 0 ? idx(x + 1, y) : d === 1 ? idx(x - 1, y) : d === 2 ? (y > 0 ? i - W : i) : (y < H - 1 ? i + W : i);
    if (s.bio[j] < 0.05 && capacity(s, j) > 0.05) s.bio[j] = 0.06;
  }
  // first plants reach land from the shore once there is an ozone layer
  if (s.o2 >= 2 && s.maxClass >= 1) {
    for (let k = 0; k < Math.round(40 * dt); k++) {
      const i = (Math.random() * N) | 0;
      if (s.alt[i] >= 0 && s.bio[i] < 0.05 && s.moist[i] > 0.55 && capacity(s, i) > 0.1) s.bio[i] = 0.06;
    }
  }
  summarize(s);
  evolve(s, dt);
  civStep(s, dt);
  tectonics(s, dt);
  // energy
  if (!s.zen) s.energy = Math.min(s.energyMax, s.energy + (0.35 + 1.4 * s.lifeFrac) * dt);
  goals(s);
  // history
  s.histT -= dt;
  if (s.histT <= 0) {
    s.histT = 2;
    const h = s.hist; h.temp.push(+s.avgTemp.toFixed(1)); h.co2.push(Math.round(s.co2)); h.o2.push(+s.o2.toFixed(1)); h.life.push(Math.round(s.lifeFrac * 100));
    for (const k in h) if (h[k].length > 240) h[k].shift();
  }
}

function evolve(s, dt) {
  // setback: top class can't take the heat or cold for long
  const band = SURVIVE[s.maxClass];
  // sea life only needs some warm water somewhere; land life feels the whole climate
  const tooCold = band && (s.maxClass <= 4 ? s.warmSea < 0.04 : s.avgTemp < band[0]);
  const tooHot = band && (s.maxClass <= 4 ? s.warmSea < 0.04 && s.avgTemp > 30 : s.avgTemp > band[1]);
  if (band && !s.civ.on && (tooCold || tooHot)) {
    s.badTime += dt;
    if (s.badTime > 20) {
      s.badTime = 0;
      const lost = LIFE[s.maxClass].name;
      s.maxClass = Math.max(s.maxClass >= 5 ? 4 : 1, s.maxClass - 1);
      s.evo = 0;
      for (let i = 0; i < N; i++) s.bio[i] *= 0.6;
      s.events.push({ type: 'setback', title: `${lost} died out`, text: tooHot ? 'The world got too hot. Cool it to let life climb back.' : 'The world got too cold. Warm it to let life climb back.' });
    }
  } else s.badTime = Math.max(0, s.badTime - dt);
  if (s.maxClass >= 1 && s.aliveTiles === 0) {
    s.maxClass = 0; s.seeded = false; s.evo = 0;
    s.events.push({ type: 'setback', title: 'Life is gone', text: 'Nothing survived. Fix the climate, then Seed again.' });
  }
  if (s.maxClass >= 9) return;
  const next = s.maxClass + 1, reqs = lifeReqs(next, s);
  s.reqs = reqs;
  if (reqs.every((r) => r.ok)) {
    s.evo += dt / EVO_TIME[next] * (0.6 + 0.8 * Math.max(s.lifeFrac, next <= 2 ? 0.5 : 0));
    if (s.evo >= 1) {
      s.evo = 0; s.maxClass = next; s.peakClass = Math.max(s.peakClass, next);
      if (!s.zen) s.energy = Math.min(s.energyMax, s.energy + 25);
      s.events.push({ type: 'age', cls: next });
      if (next === 1) currents(s);
      if (next === 9) startCiv(s);
    }
  }
}

// ocean currents carry new microbes far from where they started
function currents(s) {
  for (let i = 0; i < N; i++) if (isWater(s.biome[i]) && s.bio[i] === 0 && capacity(s, i) > 0.1 && Math.random() < 0.04) s.bio[i] = 0.08;
}

// ---- civilization ----
function goodTownTile(s, i) {
  const b = s.biome[i];
  return s.alt[i] >= 0 && s.alt[i] < 0.55 && s.temp[i] > 0 && s.temp[i] < 32 &&
    (b === B.GRASS || b === B.FOREST || b === B.SAVANNA || b === B.WETLAND || b === B.RAIN || b === B.TAIGA);
}
function startCiv(s) {
  const c = s.civ; c.on = true; c.age = 0; c.prog = 0; c.towns = []; c.ending = null; c.choice = null;
  c.asked = {}; c.techMul = 1; c.smogMul = 1; c.growMul = 1; c.clearing = false; c.badTime = 0;
  const cands = []; for (let i = 0; i < N; i++) if (goodTownTile(s, i)) cands.push(i);
  cands.sort((a, b) => s.bio[b] - s.bio[a] + (Math.random() - 0.5) * 0.3);
  for (const i of cands) {
    if (c.towns.length >= 3) break;
    if (c.towns.every((t) => tileDist(t.i, i) > 8)) c.towns.push({ i, born: s.t });
  }
}
function tileDist(a, b) {
  const ax = a % W, ay = (a / W) | 0, bx = b % W, by = (b / W) | 0;
  const dx = Math.min(Math.abs(ax - bx), W - Math.abs(ax - bx)); return Math.max(dx, Math.abs(ay - by));
}
function civStep(s, dt) {
  const c = s.civ; if (!c.on || c.ending === 'exodus') return;
  // collapse if the world turns hostile
  if (s.avgTemp > 36 || s.avgTemp < 0) {
    c.badTime += dt;
    if (c.badTime > 15) {
      c.on = false; c.towns = []; c.badTime = 0; s.maxClass = 8; s.evo = 0;
      s.events.push({ type: 'ending', kind: 'collapse', title: 'They vanished', text: 'The climate turned against them. Their towns are gone, but nature carries on. Thinkers may rise again.' });
      return;
    }
  } else c.badTime = Math.max(0, c.badTime - dt);
  if (c.choice) return; // waiting on the player
  if (c.age < 5) {
    c.prog += dt / CIV_AGE_TIME * c.techMul * (0.7 + 0.1 * Math.min(c.towns.length, 6));
    if (c.prog >= 1) {
      c.prog = 0; c.age++;
      s.events.push({ type: 'civ', age: c.age });
      if (CHOICES[c.age] && !c.asked[c.age]) { c.asked[c.age] = true; c.choice = c.age; s.events.push({ type: 'choice', age: c.age }); }
    }
  } else if (!c.ending && !c.asked[5]) { c.asked[5] = true; c.choice = 5; s.events.push({ type: 'choice', age: 5 }); }
  // grow towns
  const maxTowns = 3 + c.age * 3;
  if (c.towns.length < maxTowns && Math.random() < dt * 0.12 * c.growMul) {
    const from = c.towns[(Math.random() * c.towns.length) | 0];
    if (from) {
      const fx = from.i % W, fy = (from.i / W) | 0;
      for (let k = 0; k < 12; k++) {
        const j = idx(fx + ((Math.random() * 9) | 0) - 4, clamp(fy + ((Math.random() * 7) | 0) - 3, 0, H - 1));
        if (goodTownTile(s, j) && c.towns.every((t) => tileDist(t.i, j) > 2)) { c.towns.push({ i: j, born: s.t }); break; }
      }
    }
  }
  if (c.clearing) for (const t of c.towns) {
    const x = t.i % W, y = (t.i / W) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const j = idx(x + dx, clamp(y + dy, 0, H - 1)); s.bio[j] = Math.min(s.bio[j], 0.35); }
  }
  c.towns = c.towns.filter((t) => s.alt[t.i] >= 0 && s.temp[t.i] > -5);
}

export function choose(s, optIndex) {
  const c = s.civ, ch = CHOICES[c.choice]; if (!ch) return;
  ch.options[optIndex].apply(c);
  const age = c.choice; c.choice = null;
  if (age === 5) {
    if (c.ending === 'exodus') {
      s.events.push({ type: 'ending', kind: 'exodus', title: 'They left for the stars', text: 'Rockets rise from every city. The towns grow quiet, and the wild returns.' });
      c.towns = [];
    } else {
      s.events.push({ type: 'ending', kind: 'harmony', title: 'They stayed', text: 'Your thinkers chose to live in balance with Gaia. The world is in good hands.' });
      c.smogMul = 0.05;
    }
  }
}

// ---- slow geology ----
function tectonics(s, dt) {
  const d = s.dials.drift; if (d <= 0) return;
  if (Math.random() < dt * 0.006 * d) {
    let i = (Math.random() * N) | 0; for (let k = 0; k < 20 && s.alt[i] < -0.4; k++) i = (Math.random() * N) | 0;
    volcano(s, i, 0.6);
    s.events.push({ type: 'toast', text: 'A volcano erupts on its own' });
  }
  // erosion wears peaks down slowly
  for (let k = 0; k < Math.round(30 * dt); k++) {
    const i = (Math.random() * N) | 0; if (s.alt[i] > 0.5) { s.alt[i] -= 0.002; s.dirtyTerrain = true; }
  }
}

function brush(s, cx, cy, rad, fn) {
  for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) {
    const y = cy + dy; if (y < 0 || y >= H) continue;
    const d = Math.hypot(dx, dy); if (d > rad + 0.5) continue;
    fn(idx(cx + dx, y), 1 - d / (rad + 1));
  }
}
function volcano(s, i, k = 1) {
  const x = i % W, y = (i / W) | 0;
  brush(s, x, y, 2, (j, f) => { s.alt[j] = clamp(s.alt[j] + 0.35 * f * k + (f > 0.6 ? 0.2 * k : 0), -1, 1); if (f > 0.5) s.bio[j] = 0; });
  s.co2 += 80 * k; s.dust = Math.min(1, s.dust + 0.12 * k);
  recomputeMoisture(s);
}

// ---- player tools ----
export function canUse(s, toolId) {
  const t = TOOLS.find((x) => x.id === toolId);
  if (s.zen) return true;
  if (t.unlock && s.goal < t.unlock && !s.done) return false;
  return true;
}
function pay(s, cost) {
  if (s.zen) return true;
  if (s.energy < cost) { s.events.push({ type: 'toast', text: 'Not enough energy. Life makes more.' }); return false; }
  s.energy -= cost; return true;
}
export function applyBrush(s, toolId, x, y, opt) {
  const t = TOOLS.find((q) => q.id === toolId);
  if (!pay(s, t.cost)) return false;
  if (toolId === 'shape') {
    const dir = opt === 'lower' ? -1 : 1;
    brush(s, x, y, 1, (j, f) => { s.alt[j] = clamp(s.alt[j] + dir * 0.14 * f, -1, 1); });
    s.moistT = 0.4; s.dirtyTerrain = true;
  } else if (toolId === 'rain') {
    brush(s, x, y, 2, (j, f) => { s.rainB[j] = clamp(s.rainB[j] + 0.12 * f, -0.3, 0.6); });
  }
  return true;
}
export function applyTap(s, toolId, x, y) {
  const t = TOOLS.find((q) => q.id === toolId), i = idx(x, y);
  if (toolId === 'seed') {
    if (s.maxClass === 0) {
      if (!isWater(s.biome[i]) || s.biome[i] === B.ICE) { s.events.push({ type: 'toast', text: 'First life needs open sea. Tap the ocean.' }); return false; }
      if (s.temp[i] > 60 || s.temp[i] < 0) { s.events.push({ type: 'toast', text: `Too ${s.temp[i] > 60 ? 'hot' : 'cold'} here for life (${Math.round(s.temp[i])}°).` }); return false; }
      if (!pay(s, t.cost)) return false;
      s.seeded = true; s.maxClass = 1; s.peakClass = Math.max(1, s.peakClass); s.evo = 0;
      brush(s, x, y, 2, (j) => { if (isWater(s.biome[j])) s.bio[j] = 0.25; });
      currents(s);
      s.events.push({ type: 'age', cls: 1 });
      return true;
    }
    s.maxClass >= 1 && (s.seeded = true);
    let ok = false;
    brush(s, x, y, 1, (j) => { if (capacity(s, j) > 0.05) ok = true; });
    if (!ok) { s.events.push({ type: 'toast', text: s.o2 < 2 && s.alt[i] >= 0 ? 'Land plants need 2% oxygen first.' : 'Nothing can grow here right now.' }); return false; }
    if (!pay(s, t.cost)) return false;
    brush(s, x, y, 1, (j) => { const c = capacity(s, j); if (c > 0.05) s.bio[j] = Math.max(s.bio[j], c * 0.6); });
    return true;
  }
  if (toolId === 'erupt') {
    if (!pay(s, t.cost)) return false;
    volcano(s, i, 1);
    s.events.push({ type: 'toast', text: 'Eruption! New land and +CO₂' });
    return true;
  }
  if (toolId === 'impact') {
    if (!pay(s, t.cost)) return false;
    brush(s, x, y, 3, (j, f) => { s.alt[j] = clamp(s.alt[j] - 0.45 * f + (f < 0.3 ? 0.12 : 0), -1, 1); s.bio[j] = 0; });
    for (let j = 0; j < N; j++) s.bio[j] *= 0.8;
    s.dust = Math.min(1, s.dust + 0.6);
    recomputeMoisture(s);
    if (s.maxClass === 7) { s.evo = Math.max(s.evo, 0.6); s.events.push({ type: 'toast', text: 'Dust blots out the sun. Small mammals hide and wait…' }); }
    else s.events.push({ type: 'toast', text: 'Impact! Dust cools the world for a while' });
    return true;
  }
  return false;
}
export function climate(s, dir) {
  if (!pay(s, 4)) return false;
  s.co2 = Math.max(5, dir > 0 ? s.co2 * 1.3 : s.co2 / 1.3);
  s.push = clamp((s.push || 0) + (dir > 0 ? 1 : -1), -6, 6);
  return true;
}

// ---- goals ----
function goals(s) {
  if (s.zen || s.done) return;
  if (s.goalCool > 0) { s.goalCool -= 0.1; return; }
  const list = WORLDS[s.worldId].goals;
  const g = list[s.goal];
  if (g && g.test(s)) {
    s.goal++; s.goalCool = 3;
    s.energy = Math.min(s.energyMax, s.energy + 20);
    if (s.goal >= list.length) { s.done = true; s.events.push({ type: 'complete' }); }
    else s.events.push({ type: 'goal', text: g.label });
  }
}

export function frame(s) { if (s.moistT <= 0 && s.moistT > -1) { s.moistT = -1; recomputeMoisture(s); } }

// ---- save / load ----
const F32 = ['alt', 'rainB', 'bio'];
export function serialize(s) {
  const o = {};
  for (const k in s) {
    if (k === 'events' || k === 'reqs' || k === 'moist' || k === 'temp' || k === 'biome') continue;
    const v = s[k];
    if (F32.includes(k)) o[k] = Array.from(v, (x) => Math.round(x * 1000));
    else if (k === 'hash') o[k] = Array.from(v);
    else o[k] = v;
  }
  return JSON.stringify(o);
}
export function deserialize(str) {
  const o = JSON.parse(str); if (o.v !== 2) return null;
  const s = { ...o, events: [], moist: new Float32Array(N), temp: new Float32Array(N), biome: new Uint8Array(N) };
  for (const k of F32) s[k] = Float32Array.from(o[k], (x) => x / 1000);
  s.hash = Uint8Array.from(o.hash);
  s.civ.choice = s.civ.choice || null;
  recomputeMoisture(s); updateTiles(s); summarize(s);
  return s;
}

// plain-language reason a tile holds little life (for the tile card)
export function limitReason(s, i) {
  const b = s.biome[i], t = s.temp[i], water = isWater(b);
  if (s.maxClass < 1) return water ? (t > 60 ? 'Too hot for life' : t < 0 ? 'Frozen' : 'Ready for first life') : 'No life yet';
  if (b === B.ICE) return 'Frozen over';
  if (!water && s.o2 < 2) return 'Land plants need 2% O₂';
  if (water) return t < -6 ? 'Too cold' : t > 40 ? 'Too hot' : '';
  if (t < -3) return 'Too cold for plants';
  if (t > 38) return 'Too hot for plants';
  const m = clamp(s.moist[i] + s.rainB[i], 0, 1);
  if (m < 0.25) return 'Too dry. Try Rain';
  if (b === B.MOUNT || b === B.SNOW) return 'Too high and rocky';
  return '';
}
