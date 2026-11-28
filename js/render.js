// GAIA v2 — map rendering: an 8px-per-tile texture, drawn scaled, plus emoji and glows.
import { W, H, N, B, PAL, ROCK_LO, ROCK_HI, HOT_SEA, isWater, SEA_FAUNA, landFauna, CIV_AGES } from './data.js';

export const TS = 8; // texture pixels per tile
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export function createTexture() {
  const c = document.createElement('canvas'); c.width = W * TS; c.height = H * TS;
  const ctx = c.getContext('2d');
  return { canvas: c, ctx, img: ctx.createImageData(c.width, c.height) };
}

function tempColor(t) {
  const stops = [[-40, [40, 60, 160]], [-10, [70, 140, 220]], [5, [90, 190, 200]], [15, [110, 190, 100]], [27, [230, 200, 80]], [40, [230, 110, 60]], [60, [170, 40, 50]]];
  if (t <= stops[0][0]) return stops[0][1];
  for (let k = 1; k < stops.length; k++) if (t <= stops[k][0]) {
    const [t0, c0] = stops[k - 1], [t1, c1] = stops[k]; return mix(c0, c1, (t - t0) / (t1 - t0));
  }
  return stops[stops.length - 1][1];
}

function tileColor(s, i, layer) {
  const b = s.biome[i], t = s.temp[i], bio = s.bio[i], water = isWater(b);
  if (layer === 'climate') { const c = tempColor(t); return water ? mix(c, [10, 20, 40], 0.35) : c; }
  if (layer === 'life') {
    if (water) return b === B.ICE ? [40, 50, 62] : mix([12, 24, 40], [60, 180, 190], clamp(bio * 1.1, 0, 1));
    return mix([30, 32, 36], [130, 220, 90], clamp(bio * 1.2, 0, 1));
  }
  if (layer === 'air') {
    const m = clamp(s.moist[i] + s.rainB[i], 0, 1);
    if (water) return b === B.ICE ? [200, 210, 225] : [18, 44, 80];
    return mix([150, 118, 78], [70, 140, 210], m);
  }
  // terrain
  if (water) {
    let c = PAL[b];
    if (b !== B.ICE) {
      if (t > 45) c = mix(c, HOT_SEA, clamp((t - 45) / 30, 0, 1));
      if (bio > 0) c = mix(c, [24, 92, 100], clamp(bio * 0.4, 0, 0.4));
    }
    return c;
  }
  const rock = s.rock ? s.rock[s.alt[i] > 0.45 ? 1 : 0] : (s.alt[i] > 0.45 ? ROCK_HI : ROCK_LO);
  let c;
  if (b === B.SNOW) c = PAL[b];
  else if (b === B.MOUNT || b === B.SAND || b === B.TUNDRA || b === B.DESERT) c = mix(rock, PAL[b], 0.55 + 0.45 * clamp(bio / 0.3, 0, 1));
  else c = mix(rock, PAL[b], clamp(bio / 0.55, 0, 1));
  if (t > 50 && b !== B.SNOW) c = mix(c, [120, 64, 46], clamp((t - 50) / 30, 0, 0.6));
  return c;
}

export function paintTexture(tex, s, layer) {
  const d = tex.img.data, TW = W * TS;
  for (let i = 0; i < N; i++) {
    const x = i % W, y = (i / W) | 0, b = s.biome[i], h = s.hash[i], water = isWater(b);
    const base = tileColor(s, i, layer);
    const veg = s.bio[i];
    // neighbours for coastlines
    const nE = s.alt[y * W + (x + 1) % W] >= 0, nW = s.alt[y * W + (x + W - 1) % W] >= 0;
    const nN = y > 0 && s.alt[i - W] >= 0, nS = y < H - 1 && s.alt[i + W] >= 0;
    const land = s.alt[i] >= 0;
    for (let py = 0; py < TS; py++) {
      for (let px = 0; px < TS; px++) {
        let r = base[0], g = base[1], bl = base[2];
        const bay = BAYER[(py & 3) * 4 + (px & 3)];
        if (layer === 'terrain') {
          if ((b === B.FOREST || b === B.RAIN || b === B.TAIGA || b === B.WETLAND) && veg > 0.35 && bay < 4) { r *= 0.8; g *= 0.8; bl *= 0.8; }
          else if ((b === B.GRASS || b === B.SAVANNA) && veg > 0.3 && ((px + h) % 5 === 0) && ((py + (h >> 3)) % 4 === 0)) { r *= 1.18; g *= 1.18; bl *= 1.1; }
          else if (b === B.DESERT && ((py + (px >> 2) + h) % 5 === 0)) { r *= 1.08; g *= 1.08; bl *= 1.06; }
          if ((b === B.MOUNT || (b === B.SNOW && s.alt[i] > 0.62)) && py >= 2 && py <= 5) {
            const k = 5 - py; if (px === 1 + k || px === 6 - k + 0 || (py === 2 && (px === 3 || px === 4))) {
              if (b === B.MOUNT) { r = 160; g = 146; bl = 134; } else { r = 140; g = 156; bl = 180; }
            }
          }
          if (water && b !== B.ICE) {
            if ((b === B.DEEP || b === B.SEA) && h % 6 === 0 && py === 3 + (h >> 6) % 3 && px >= (h % 4) && px < (h % 4) + 3) { r *= 1.25; g *= 1.25; bl *= 1.2; }
            // foam on the sea side of coasts
            const edge = (nE && px === TS - 1) || (nW && px === 0) || (nN && py === 0) || (nS && py === TS - 1);
            if (edge && ((px + py + h) % 3 !== 0)) { r = 47; g = 106; bl = 168; }
          }
        } else if (land) {
          // thin dark coastline on other layers
          const edge = (!nE && px === TS - 1) || (!nW && px === 0) || (y > 0 && !nN && py === 0) || (y < H - 1 && !nS && py === TS - 1);
          if (edge) { r *= 0.55; g *= 0.55; bl *= 0.55; }
          if (layer === 'air' && s.moist[i] + s.rainB[i] > 0.75 && bay < 5) { r = r * 0.6 + 230 * 0.4; g = g * 0.6 + 236 * 0.4; bl = bl * 0.6 + 245 * 0.4; }
        }
        const o = ((y * TS + py) * TW + x * TS + px) * 4;
        d[o] = r; d[o + 1] = g; d[o + 2] = bl; d[o + 3] = 255;
      }
    }
  }
  tex.ctx.putImageData(tex.img, 0, 0);
}

// ---- drifting pixel clouds (made once, scrolled over the map) ----
export function createClouds(seed = 1) {
  const cw = W * TS, ch = H * TS, c = document.createElement('canvas'); c.width = cw; c.height = ch;
  const x = c.getContext('2d'), img = x.createImageData(cw, ch), d = img.data;
  let a = seed >>> 0 || 7; const rand = () => { a ^= a << 13; a >>>= 0; a ^= a >> 17; a ^= a << 5; a >>>= 0; return a / 4294967296; };
  const field = new Float32Array(cw * ch); let amp = 1, tot = 0;
  for (let o = 0; o < 4; o++) {
    const gw = 6 << o, gh = Math.max(2, Math.round(gw * ch / cw * 1.6)), g = new Float32Array((gh + 1) * gw);
    for (let i = 0; i < g.length; i++) g[i] = rand();
    for (let py = 0; py < ch; py++) {
      const fy = py / ch * gh, y0 = fy | 0; let ty = fy - y0; ty = ty * ty * (3 - 2 * ty);
      for (let px = 0; px < cw; px++) {
        const fx = px / cw * gw, x0 = fx | 0, x1 = (x0 + 1) % gw; let tx = fx - x0; tx = tx * tx * (3 - 2 * tx);
        const v = (g[y0 * gw + x0] * (1 - tx) + g[y0 * gw + x1] * tx) * (1 - ty) + (g[(y0 + 1) * gw + x0] * (1 - tx) + g[(y0 + 1) * gw + x1] * tx) * ty;
        field[py * cw + px] += v * amp;
      }
    }
    tot += amp; amp *= 0.5;
  }
  for (let i = 0; i < cw * ch; i++) {
    const v = field[i] / tot, px = i % cw, py = (i / cw) | 0, bay = BAYER[(py & 3) * 4 + (px & 3)] / 16;
    const k = (v - 0.6) / 0.12;
    if (k > bay) { d[i * 4] = 236; d[i * 4 + 1] = 242; d[i * 4 + 2] = 250; d[i * 4 + 3] = 255; }
  }
  x.putImageData(img, 0, 0);
  return c;
}

// ---- emoji cache ----
const emojiCache = new Map();
function emojiImg(e, size) {
  const px = Math.max(8, Math.round(size));
  const key = e + '|' + px; let c = emojiCache.get(key);
  if (!c) {
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    c = document.createElement('canvas'); c.width = c.height = Math.ceil(px * 1.25 * dpr);
    const x = c.getContext('2d'); x.scale(dpr, dpr);
    x.font = `${px}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(e, px * 0.625, px * 0.68);
    c._css = px * 1.25;
    emojiCache.set(key, c);
  }
  return c;
}

// camera: x,y = tile coords at view centre; z = css px per tile
export function clampCam(cam, vw, vh) {
  const mapH = H * cam.z;
  if (mapH <= vh) cam.y = H / 2; else cam.y = clamp(cam.y, vh / 2 / cam.z, H - vh / 2 / cam.z);
  cam.x = ((cam.x % W) + W) % W;
}
export function screenToTile(cam, vw, vh, sx, sy) {
  const x = Math.floor(cam.x + (sx - vw / 2) / cam.z), y = Math.floor(cam.y + (sy - vh / 2) / cam.z);
  return { x: ((x % W) + W) % W, y };
}

export function drawFrame(ctx, tex, s, cam, vw, vh, opts) {
  const dpr = opts.dpr, z = cam.z;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#070f1a'; ctx.fillRect(0, 0, vw, vh);
  ctx.imageSmoothingEnabled = false;
  const ox = vw / 2 - cam.x * z, oy = vh / 2 - cam.y * z, mw = W * z;
  let startK = Math.floor(-ox / mw) - 1;
  for (let k = startK; ox + k * mw < vw; k++) ctx.drawImage(tex.canvas, ox + k * mw, oy, mw, H * z);

  const t = opts.time;
  const x0 = Math.floor(cam.x - vw / 2 / z) - 1, x1 = Math.ceil(cam.x + vw / 2 / z) + 1;
  const y0 = Math.max(0, Math.floor(cam.y - vh / 2 / z) - 1), y1 = Math.min(H - 1, Math.ceil(cam.y + vh / 2 / z) + 1);
  const toScreen = (tx, ty) => [ox + tx * z, oy + ty * z];

  // town glows
  const towns = s.civ && s.civ.on ? s.civ.towns : [];
  const townSet = new Set(towns.map((tw) => tw.i));
  for (const tw of towns) {
    const tx = tw.i % W, ty = (tw.i / W) | 0;
    let wx = tx; while (wx < x0) wx += W; while (wx > x1) wx -= W;
    const [sx, sy] = toScreen(wx + 0.5, ty + 0.5), rad = Math.max(10, z * 1.3);
    const gr = ctx.createRadialGradient(sx, sy, 0, sx, sy, rad);
    gr.addColorStop(0, 'rgba(255,200,100,0.55)'); gr.addColorStop(1, 'rgba(255,200,100,0)');
    ctx.fillStyle = gr; ctx.fillRect(sx - rad, sy - rad, rad * 2, rad * 2);
  }

  // fauna emoji (close zoom only)
  if (z >= 11 && s.maxClass >= 1 && opts.layer !== 'climate' && opts.layer !== 'air') {
    const size = z * 0.92;
    for (let ty = y0; ty <= y1; ty++) for (let wx = x0; wx <= x1; wx++) {
      const tx = ((wx % W) + W) % W, i = ty * W + tx; if (townSet.has(i)) continue;
      const bio = s.bio[i], h = s.hash[i], b = s.biome[i];
      let list = null;
      if (isWater(b)) { if (b !== B.ICE && bio > 0.3 && h % 14 === 0) list = SEA_FAUNA[s.maxClass]; }
      else if (bio > 0.3 && h % 6 === 0) list = landFauna(s.maxClass, b);
      if (!list) continue;
      const e = list[(h >> 4) % list.length];
      const img = emojiImg(e, size);
      const drift = Math.sin(t * 0.25 + h) * z * 0.12, bob = Math.sin(t * 1.1 + h * 0.7) * 0.6;
      const [sx, sy] = toScreen(wx + 0.5, ty + 0.5);
      ctx.drawImage(img, sx - img._css / 2 + drift, sy - img._css / 2 + bob, img._css, img._css);
    }
  }
  // towns
  if (towns.length && z >= 6) {
    const age = s.civ.age, icon = CIV_AGES[age].icon;
    towns.forEach((tw, n) => {
      const tx = tw.i % W, ty = (tw.i / W) | 0;
      let wx = tx; while (wx < x0) wx += W; while (wx > x1) wx -= W;
      const e = n === 0 && age >= 5 ? '🚀' : icon;
      const img = emojiImg(e, Math.max(12, z * 1.0));
      const [sx, sy] = toScreen(wx + 0.5, ty + 0.5);
      ctx.drawImage(img, sx - img._css / 2, sy - img._css / 2, img._css, img._css);
    });
  }
  // clouds drift slowly east
  if (opts.clouds && opts.layer === 'terrain') {
    ctx.globalAlpha = 0.2;
    const cox = ox + ((t * 0.18) % W) * z;
    for (let k = Math.floor(-cox / mw) - 1; cox + k * mw < vw; k++) ctx.drawImage(opts.clouds, cox + k * mw, oy, mw, H * z);
    ctx.globalAlpha = 1;
  }
  // tap ripples
  if (opts.ripples) for (const r of opts.ripples) {
    const age = t - r.t0; if (age > 0.7) continue;
    let wx = r.x; while (wx < x0) wx += W; while (wx > x1) wx -= W;
    const [sx, sy] = toScreen(wx + 0.5, r.y + 0.5), rad = z * (0.6 + age * (r.big ? 6 : 3));
    ctx.strokeStyle = `rgba(255,255,255,${(1 - age / 0.7) * 0.8})`; ctx.lineWidth = 2;
    ctx.strokeRect(Math.round(sx - rad), Math.round(sy - rad), Math.round(rad * 2), Math.round(rad * 2));
  }
  // brush outline while painting
  if (opts.brush) {
    let wx = opts.brush.x; while (wx < x0) wx += W; while (wx > x1) wx -= W;
    const r = opts.brush.r, [sx, sy] = toScreen(wx - r, opts.brush.y - r);
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1.5; ctx.setLineDash([4, 3]);
    ctx.strokeRect(sx, sy, (r * 2 + 1) * z, (r * 2 + 1) * z); ctx.setLineDash([]);
  }
  // dust haze after eruptions and impacts
  if (s.dust > 0.03) { ctx.fillStyle = `rgba(150,138,118,${Math.min(0.4, s.dust * 0.45)})`; ctx.fillRect(0, 0, vw, vh); }
  // selection
  if (opts.sel) {
    let wx = opts.sel.x; while (wx < x0) wx += W; while (wx > x1) wx -= W;
    const [sx, sy] = toScreen(wx, opts.sel.y);
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.strokeRect(sx - 1, sy - 1, z + 2, z + 2);
    ctx.strokeStyle = '#0a1626'; ctx.lineWidth = 1; ctx.strokeRect(sx - 3, sy - 3, z + 6, z + 6);
  }
}
