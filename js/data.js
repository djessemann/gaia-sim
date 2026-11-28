// GAIA v2 — static game data: biomes, life ladder, worlds, tools, civ ages.

export const W = 72, H = 44, N = W * H;

// ---- biomes ----
export const B = {
  DEEP: 0, SEA: 1, SHALLOW: 2, ICE: 3, SAND: 4, GRASS: 5, FOREST: 6, RAIN: 7,
  DESERT: 8, SAVANNA: 9, TUNDRA: 10, TAIGA: 11, SNOW: 12, MOUNT: 13, WETLAND: 14,
};
export const BIOME_NAME = ['Deep sea', 'Sea', 'Shallows', 'Sea ice', 'Beach', 'Grassland', 'Forest', 'Rainforest',
  'Desert', 'Savanna', 'Tundra', 'Taiga', 'Glacier', 'Mountains', 'Wetland'];
// how much plant life each biome can carry (0..1)
export const BIOME_CAP = [0.55, 0.8, 1.0, 0.05, 0.25, 0.7, 0.95, 1.0, 0.12, 0.6, 0.3, 0.6, 0.02, 0.2, 0.95];
export const isWater = (b) => b <= 3;

// Night-map palette (terrain layer). Land colors are the "fully alive" color;
// bare land is mixed toward rock until plants arrive.
export const PAL = {
  [B.DEEP]: [12, 35, 64], [B.SEA]: [18, 50, 90], [B.SHALLOW]: [28, 74, 122], [B.ICE]: [200, 214, 230],
  [B.SAND]: [181, 154, 98], [B.GRASS]: [85, 122, 60], [B.FOREST]: [58, 102, 52], [B.RAIN]: [44, 90, 48],
  [B.DESERT]: [176, 136, 72], [B.SAVANNA]: [143, 138, 62], [B.TUNDRA]: [111, 122, 108], [B.TAIGA]: [63, 94, 72],
  [B.SNOW]: [214, 222, 232], [B.MOUNT]: [98, 87, 80], [B.WETLAND]: [52, 96, 78],
};
export const ROCK_LO = [92, 80, 70], ROCK_HI = [118, 104, 94], HOT_SEA = [44, 52, 66];

// ---- life ladder ----
// req(s) returns a list of {label, ok}. All ok -> evolution progresses.
export const LIFE = [
  { name: 'Lifeless', icon: '·', age: 'The Barren Age', desc: '' },
  { name: 'Microbes', icon: '🦠', age: 'Age of Microbes', desc: 'Tiny cells drift in the warm sea. They start making oxygen.' },
  { name: 'Jellies', icon: '🪼', age: 'Age of Jellies', desc: 'With a little oxygen, the first soft animals pulse through the water.' },
  { name: 'Shellfish', icon: '🦐', age: 'Age of Shells', desc: 'Animals grow shells and legs. The sea floor fills with life.' },
  { name: 'Fish', icon: '🐟', age: 'Age of Fish', desc: 'Backbones! Fish rule the oceans.' },
  { name: 'Amphibians', icon: '🐸', age: 'Age of Amphibians', desc: 'Plants made the land green. Now animals crawl out to join them.' },
  { name: 'Reptiles', icon: '🦎', age: 'Age of Reptiles', desc: 'Scaly animals lay eggs on dry land and spread inland.' },
  { name: 'Dinosaurs', icon: '🦕', age: 'Age of Dinosaurs', desc: 'Your warm world let reptiles grow huge. They rule the land.' },
  { name: 'Mammals', icon: '🐘', age: 'Age of Mammals', desc: 'Warm-blooded animals thrive in a cooler world.' },
  { name: 'Thinkers', icon: '🧠', age: 'Age of Minds', desc: 'One species starts to use tools and talk. A civilization begins.' },
];

export function lifeReqs(next, s) {
  const r = [];
  const add = (label, ok, tip) => r.push({ label, ok, tip });
  const o2 = (v) => add(`O₂ ${v}%`, s.o2 >= v, 'Sea life and plants make oxygen. Spread them with Seed.');
  const plants = (v) => add(`Plants ${v}%`, s.vegFrac >= v / 100, 'Plants need mild, wet land. Rain and Seed help.');
  const temp = (lo, hi) => add(hi > 40 ? `${lo}°+` : `${lo}–${hi}°`, s.avgTemp >= lo && s.avgTemp <= hi, s.avgTemp < lo ? 'Too cold. Use Climate → Warm.' : 'Too hot. Use Climate → Cool.');
  switch (next) {
    case 1: add('Warm sea', s.warmSea > 0.1, 'The sea must be between 0° and 60° somewhere.'); add('Seed the sea', s.seeded, 'Pick Seed and tap open ocean.'); break;
    case 2: o2(2); break;
    case 3: o2(5); break;
    case 4: o2(8); break;
    case 5: o2(10); add('Land 15%', s.landFrac >= 0.15, 'Raise land with Shape or Erupt.'); plants(15); break;
    case 6: o2(12); plants(30); break;
    case 7: o2(15); temp(18, 99); break;
    case 8: o2(17); temp(8, 22); break;
    case 9: o2(18); temp(5, 25); add('Life 50%', s.lifeFrac >= 0.5, 'Fill the world with life: Seed, Rain, mild climate.'); break;
  }
  return r;
}
// seconds of good conditions needed to reach each step (at 1x)
export const EVO_TIME = [0, 20, 60, 90, 100, 115, 120, 130, 130, 140];
// temperature band the current top class survives in (setback outside it)
export const SURVIVE = [null, [-5, 75], [-5, 60], [-5, 55], [-5, 50], [-5, 45], [-5, 45], [-2, 45], [-5, 40], [-2, 38]];

// emoji shown on the map, by top class and habitat
export const SEA_FAUNA = {
  1: ['🦠'], 2: ['🪼', '🦠'], 3: ['🦐', '🪼'], 4: ['🐟', '🦐'], 5: ['🐟', '🦐'], 6: ['🐟', '🐢'],
  7: ['🐟', '🦈', '🐢'], 8: ['🐟', '🐋', '🐬'], 9: ['🐟', '🐋', '🐬'],
};
export function landFauna(cls, biome) {
  if (cls < 5) return null;
  if (cls === 5) return (biome === B.WETLAND || biome === B.RAIN || biome === B.FOREST) ? ['🐸'] : null;
  if (cls === 6) return ['🦎', '🐸'];
  if (cls === 7) return biome === B.DESERT ? ['🦎'] : ['🦕', '🦖', '🦎'];
  switch (biome) {
    case B.FOREST: return ['🦌', '🐻'];
    case B.RAIN: return ['🐒', '🐅'];
    case B.GRASS: return ['🐎', '🦬'];
    case B.SAVANNA: return ['🐘', '🦒'];
    case B.DESERT: return ['🐪'];
    case B.TUNDRA: case B.TAIGA: return ['🐺', '🦌'];
    case B.WETLAND: return ['🦆', '🐸'];
    default: return ['🐐'];
  }
}

// ---- civilization ----
export const CIV_AGES = [
  { name: 'Stone Age', icon: '🛖', smog: 0 },
  { name: 'Bronze Age', icon: '🏘️', smog: 0.05 },
  { name: 'Iron Age', icon: '🏛️', smog: 0.1 },
  { name: 'Industrial Age', icon: '🏭', smog: 1.0 },
  { name: 'Information Age', icon: '🏙️', smog: 0.8 },
  { name: 'Space Age', icon: '🏙️', smog: 0.4 },
];
export const CIV_AGE_TIME = 110; // seconds per age at 1x, before modifiers

export const CHOICES = {
  3: {
    title: 'Power the factories',
    text: 'Your people need energy to grow. How should they get it?',
    options: [
      { label: 'Burn coal', note: 'Faster growth, more smoke', apply: (c) => { c.techMul *= 1.5; c.smogMul *= 1.6; } },
      { label: 'Water and wind', note: 'Slower growth, cleaner air', apply: (c) => { c.techMul *= 0.8; c.smogMul *= 0.4; } },
    ],
  },
  4: {
    title: 'Room to grow',
    text: 'Cities are crowded. Where should new farms go?',
    options: [
      { label: 'Clear the forests', note: 'More towns, less wild life', apply: (c) => { c.growMul *= 1.6; c.clearing = true; } },
      { label: 'Protect the wild', note: 'Fewer towns, forests stay', apply: (c) => { c.growMul *= 0.6; c.clearing = false; } },
    ],
  },
  5: {
    title: 'Their future',
    text: 'They can reach the stars. What should they do?',
    options: [
      { label: 'Leave for the stars', note: 'They go. Nature carries on.', apply: (c) => { c.ending = 'exodus'; } },
      { label: 'Stay and tend Gaia', note: 'They stay, in balance.', apply: (c) => { c.ending = 'harmony'; } },
    ],
  },
};

// ---- tools ----
export const TOOLS = [
  { id: 'shape', name: 'Shape', cost: 0.5, brush: true, hint: 'Drag to raise land. Switch to Lower to sink it.' },
  { id: 'rain', name: 'Rain', cost: 0.5, brush: true, hint: 'Drag to make an area wetter.' },
  { id: 'climate', name: 'Climate', cost: 4, global: true, hint: 'Warm or cool the whole world by changing CO₂.' },
  { id: 'seed', name: 'Seed', cost: 4, tap: true, hint: 'Tap where life can grow.' },
  { id: 'erupt', name: 'Erupt', cost: 10, tap: true, unlock: 1, hint: 'Tap to make a volcano: new land, more CO₂.' },
  { id: 'impact', name: 'Impact', cost: 18, tap: true, unlock: 3, hint: 'Tap to drop a meteor. Big changes, big losses.' },
];

// ---- worlds ----
const G = (label, test, hint) => ({ label, test, hint });
export const WORLDS = {
  genesis: {
    name: 'Genesis', level: 'Easy', tag: 'Cool a young, hot world and start life.',
    setup: { landFrac: 0.35, solar: 0.86, co2: 5200, o2: 0.1, startYear: 0.2, maxClass: 0, drift: 0.5, seed: 11 },
    goals: [
      G('Seed first life in the sea', (s) => s.maxClass >= 1, 'Pick Seed and tap the ocean.'),
      G('Cool the world below 30°', (s) => s.avgTemp < 30, 'Life and rain pull CO₂ down. Climate → Cool helps.'),
      G('Raise oxygen to 5%', (s) => s.o2 >= 5, 'More sea life makes more oxygen.'),
      G('Grow plants on 30% of land', (s) => s.vegFrac >= 0.3, 'Plants need rain and mild heat. Seed on land.'),
      G('Guide life to thinkers', (s) => s.maxClass >= 9, 'Follow the hints on each new age.'),
    ],
  },
  aquaria: {
    name: 'Aquaria', level: 'Medium', tag: 'A world of ocean. Raise land for life to climb onto.',
    setup: { landFrac: 0.08, solar: 0.98, co2: 520, o2: 3, startYear: 1.1, maxClass: 2, drift: 0.2, seed: 23 },
    goals: [
      G('Raise land to 20% of the world', (s) => s.landFrac >= 0.2, 'Use Shape on shallow water, or Erupt.'),
      G('Grow plants on 30% of land', (s) => s.vegFrac >= 0.3, 'Wet, mild land turns green fastest.'),
      G('Animals walk on land', (s) => s.maxClass >= 5, 'They need 10% O₂, 15% land and green shores.'),
      G('Dinosaurs rise', (s) => s.maxClass >= 7, 'Dinosaurs like it warm: 18° or more.'),
      G('Guide life to thinkers', (s) => s.maxClass >= 9, 'Mammals need a cooler world.'),
    ],
  },
  red: {
    name: 'Red Planet', level: 'Hard', tag: 'Thicken the air and thaw a frozen desert.',
    setup: { landFrac: 0.62, solar: 0.82, co2: 60, o2: 0.05, startYear: 0.6, maxClass: 0, drift: 0.15, seed: 37, dry: true, rock: [[136, 68, 44], [160, 88, 60]] },
    goals: [
      G('Warm the world above 0°', (s) => s.avgTemp > 0, 'Erupt volcanoes and use Climate → Warm.'),
      G('Melt the ice below 20%', (s) => s.iceFrac < 0.2, 'Keep warming. Less ice means less sunlight bounced away.'),
      G('Seed first life', (s) => s.maxClass >= 1, 'Tap Seed on open water.'),
      G('Raise oxygen to 10%', (s) => s.o2 >= 10, 'Spread life widely. Rain helps plants.'),
      G('Guide life to thinkers', (s) => s.maxClass >= 9, 'Follow the hints on each new age.'),
    ],
  },
  blue: {
    name: 'Blue Marble', level: 'Hard', tag: 'A living Earth. Guide a civilization to the stars.',
    setup: { landFrac: 0.32, solar: 1.0, co2: 300, o2: 20.5, startYear: 4.0, maxClass: 8, drift: 0.2, seed: 53, alive: true },
    goals: [
      G('Thinkers emerge', (s) => s.maxClass >= 9, 'Keep the world mild (5–25°) with lots of life.'),
      G('Reach the Industrial Age', (s) => s.civ.on && s.civ.age >= 3, 'Towns grow by themselves. Give them time.'),
      G('Reach the Information Age under 24°', (s) => s.civ.on && s.civ.age >= 4 && s.avgTemp < 24, 'Factories add CO₂. Climate → Cool if needed.'),
      G('Reach the Space Age', (s) => s.civ.on && s.civ.age >= 5, 'Keep them safe from heat and cold.'),
      G('Choose their future', (s) => !!s.civ.ending, 'A choice will come.'),
    ],
  },
};
export const WORLD_ORDER = ['genesis', 'aquaria', 'red', 'blue'];

// target bands shown on the vitals bars for the next life step
export const BANDS = {
  1: { temp: [0, 60] }, 2: { o2: 2 }, 3: { o2: 5 }, 4: { o2: 8 }, 5: { o2: 10 }, 6: { o2: 12 },
  7: { o2: 15, temp: [18, 45] }, 8: { o2: 17, temp: [8, 22] }, 9: { o2: 18, temp: [5, 25] },
};
