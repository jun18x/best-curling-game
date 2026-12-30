// FROSTLINE — Aurora Curling
// A complete curling match under the northern lights: top-down sheet,
// aim / weight / curl delivery, sweeping with a visible brush trail,
// stone physics with takeouts, an AI skip, ends, hammer and scoreboard.
// Vanilla JS + Canvas 2D. No assets, no network.

const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const W = 1280, H = 720;

// ---------- sheet geometry (pixels, stylised proportions) ----------
const SHEET = { x0: 64, x1: 1216, y0: 228, y1: 492 };
const CY = (SHEET.y0 + SHEET.y1) / 2;            // centre line y = 360
const HOUSE = { x: 1052, y: CY, r: 98 };         // the house (12-foot ring)
const HACK_X = 118;                              // delivery hack
const HOG_FAR = 862;                             // far hog line
const HOG_NEAR = 308;                            // near hog line
const TEE_X = HOUSE.x;
const BACK_X = 1186;                             // back line
const STONE_R = 12.5;
const FRICTION = 78;                             // px/s^2 on unswept ice
const ENDS = 4, STONES_PER_END = 6;

const TEAMS = [
  { name: 'CRIMSON', short: 'YOU', main: '#e23b4e', dark: '#8f1626', light: '#ff8b98' },
  { name: 'AZURE',   short: 'CPU', main: '#2e7fe8', dark: '#144a8f', light: '#8fc2ff' },
];

// ---------- state ----------
const G = {
  mode: 'title',            // title | aim | slide | settle | endcard | results
  t: 0,
  end: 1,
  hammer: 1,                // team with last stone this end (CPU starts)
  turn: 0,                  // team to throw
  thrown: [0, 0],           // stones thrown this end per team
  stones: [],               // {x,y,vx,vy,team,rot,spin,moving,dead,hit}
  score: [0, 0],
  endScores: [],            // per end [a,b]
  aim: { angle: 0, power: 0.36, curl: 1 },  // curl: +1 clockwise handle
  charging: false, chargeDir: 1,
  sweep: 0,                 // 0..1 current sweeping effort
  mouse: { x: 900, y: CY, down: false, speed: 0, lx: 900, ly: CY },
  banner: '', bannerT: 0,
  trail: [],                // brush-trail streaks {x,y,a,w}
  sparkles: [],
  message: '',
  aiTimer: 0,
  shotMode: null,
  result: null,
  shake: 0,
};

const params = new URLSearchParams(location.search);
G.shotMode = params.get('shot');

// ---------- audio (procedural, tiny) ----------
let AC = null;
function beep(freq, dur, type = 'sine', gain = 0.05, slide = 0) {
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    const o = AC.createOscillator(), g = AC.createGain();
    o.type = type; o.frequency.value = freq;
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), AC.currentTime + dur);
    g.gain.setValueAtTime(gain, AC.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, AC.currentTime + dur);
    o.connect(g).connect(AC.destination); o.start(); o.stop(AC.currentTime + dur);
  } catch (e) { /* audio is decoration */ }
}
const sfx = {
  release: () => beep(220, 0.25, 'triangle', 0.04, -120),
  clack: (v) => beep(900 + v * 4, 0.07, 'square', Math.min(0.09, 0.02 + v / 3000)),
  sweep: () => beep(1400 + Math.random() * 600, 0.05, 'sawtooth', 0.012),
  score: () => { beep(660, 0.18, 'triangle', 0.06); setTimeout(() => beep(990, 0.3, 'triangle', 0.06), 140); },
  ui: () => beep(520, 0.08, 'triangle', 0.04),
};

// ---------- helpers ----------
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function gauss(sd) { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v) * sd; }
function banner(text, dur = 2.2) { G.banner = text; G.bannerT = dur; }

function newMatch() {
  G.end = 1; G.hammer = 1; G.score = [0, 0]; G.endScores = []; G.result = null;
  startEnd();
}
function startEnd() {
  G.stones = []; G.thrown = [0, 0]; G.trail = []; G.sparkles = [];
  G.turn = 1 - G.hammer;                 // hammer team throws last
  G.mode = 'aim';
  G.message = G.turn === 0 ? 'Your stone — aim with the mouse' : 'Azure to throw…';
  if (G.turn === 1) G.aiTimer = 1.1;
  banner(`END ${G.end}  ·  ${TEAMS[G.hammer].name} HAS THE HAMMER 🔨`, 2.4);
}
function stonesLeft(team) { return STONES_PER_END - G.thrown[team]; }
function liveStones() { return G.stones.filter(s => !s.dead); }
function counting() {
  // returns {team, count, best} for stones in the house
  const inHouse = liveStones().filter(s => dist(s, HOUSE) <= HOUSE.r + STONE_R)
    .sort((a, b) => dist(a, HOUSE) - dist(b, HOUSE));
  if (!inHouse.length) return { team: -1, count: 0, best: null };
  const team = inHouse[0].team;
  const oppBest = inHouse.find(s => s.team !== team);
  const limit = oppBest ? dist(oppBest, HOUSE) : Infinity;
  return { team, count: inHouse.filter(s => s.team === team && dist(s, HOUSE) < limit).length, best: inHouse[0] };
}

// ---------- throwing ----------
function throwStone(team, angle, speed, curl) {
  const s = {
    x: HACK_X, y: CY, team, rot: Math.random() * 6.28,
    vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
    spin: curl, moving: true, dead: false, hit: false, fresh: true,
  };
  G.stones.push(s);
  G.thrown[team]++;
  G.mode = 'slide'; G.sweep = 0;
  G.message = team === 0 ? 'Sweep! Wiggle the mouse / hold SPACE' : 'Azure stone away…';
  sfx.release();
  return s;
}
function playerThrow() {
  const speed = 215 + G.aim.power * 470;         // 215..685 px/s
  throwStone(0, G.aim.angle, speed, G.aim.curl);
}
function aiThrow() {
  const c = counting();
  const myBest = liveStones().filter(s => s.team === 1).sort((a, b) => dist(a, HOUSE) - dist(b, HOUSE))[0];
  let tx, ty, speed;
  const playerCounting = c.team === 0 && c.best;
  if (playerCounting && Math.random() < 0.78) {
    // takeout: aim straight at the counting stone, hit weight
    tx = c.best.x; ty = c.best.y;
    speed = 575 + gauss(22);
  } else if (!myBest && G.thrown[1] === 0 && Math.random() < 0.4) {
    // centre guard
    tx = HOUSE.x - 190; ty = CY + gauss(14); speed = Math.sqrt(2 * FRICTION * (tx - HACK_X)) + gauss(6);
  } else {
    // draw to the button, offset to a free spot
    tx = HOUSE.x + gauss(26); ty = CY + gauss(30);
    speed = Math.sqrt(2 * FRICTION * Math.hypot(tx - HACK_X, ty - CY)) + gauss(7);
  }
  const curl = Math.random() < 0.5 ? 1 : -1;
  // compensate aim for expected curl drift
  const drift = curl * 26;
  const angle = Math.atan2(ty - drift - CY, tx - HACK_X) + gauss(0.004);
  throwStone(1, angle, clamp(speed, 220, 685), curl);
}

// ---------- physics ----------
function stepPhysics(dt) {
  const sub = 4, h = dt / sub;
  for (let k = 0; k < sub; k++) {
    for (const s of G.stones) {
      if (s.dead || !s.moving) continue;
      const sp = Math.hypot(s.vx, s.vy);
      if (sp < 2.2) { s.vx = s.vy = 0; s.moving = false; continue; }
      const sweeping = s.fresh && G.sweep > 0.05;
      const fric = FRICTION * (sweeping ? 1 - 0.42 * G.sweep : 1);
      // curl: lateral bend that grows as the stone slows
      const curlAcc = s.spin * 19 * clamp(1.15 - sp / 340, 0.08, 1) * (sweeping ? 1 - 0.65 * G.sweep : 1);
      const px = -s.vy / sp, py = s.vx / sp;      // perpendicular
      s.vx += px * curlAcc * h; s.vy += py * curlAcc * h;
      const dec = Math.min(sp, fric * h);
      s.vx -= (s.vx / sp) * dec; s.vy -= (s.vy / sp) * dec;
      s.x += s.vx * h; s.y += s.vy * h;
      s.rot += s.spin * h * (0.6 + sp / 260);
      // out of play
      if (s.y < SHEET.y0 + STONE_R * 0.4 || s.y > SHEET.y1 - STONE_R * 0.4 || s.x > BACK_X + STONE_R) {
        if (s.x > BACK_X + STONE_R || s.y < SHEET.y0 || s.y > SHEET.y1) s.dead = true;
      }
    }
    // collisions (equal mass, near-elastic)
    const live = liveStones();
    for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
      const a = live[i], b = live[j];
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), min = STONE_R * 2;
      if (d === 0 || d >= min) continue;
      const nx = dx / d, ny = dy / d, overlap = (min - d) / 2;
      a.x -= nx * overlap; a.y -= ny * overlap; b.x += nx * overlap; b.y += ny * overlap;
      const rvx = b.vx - a.vx, rvy = b.vy - a.vy, vn = rvx * nx + rvy * ny;
      if (vn < 0) {
        const rest = 0.96, imp = -(1 + rest) * vn / 2;
        a.vx -= imp * nx; a.vy -= imp * ny; b.vx += imp * nx; b.vy += imp * ny;
        a.moving = b.moving = true; a.hit = b.hit = true;
        if (Math.abs(vn) > 26) { sfx.clack(Math.abs(vn)); G.shake = Math.min(4, Math.abs(vn) / 60); burst((a.x + b.x) / 2, (a.y + b.y) / 2, 7, '#dff2ff'); }
      }
    }
  }
  // brush trail + sparkles under a swept fresh stone
  const fresh = G.stones.find(s => s.fresh && s.moving && !s.dead);
  if (fresh && G.sweep > 0.04) {
    G.trail.push({ x: fresh.x, y: fresh.y, a: 0.5 + G.sweep * 0.5, w: 15 + G.sweep * 15 });
    if (G.trail.length > 260) G.trail.shift();
    if (Math.random() < G.sweep) burst(fresh.x + gauss(14), fresh.y + gauss(14), 1, '#ffffff');
    if (Math.random() < 0.3) sfx.sweep();
  }
  for (const t of G.trail) t.a *= 0.995;
  G.trail = G.trail.filter(t => t.a > 0.03);
  updateSparkles(dt);
}
function burst(x, y, n, color) {
  for (let i = 0; i < n; i++) G.sparkles.push({ x, y, vx: gauss(46), vy: gauss(46) - 18, life: 0.55, color });
}
function updateSparkles(dt) {
  for (const p of G.sparkles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 130 * dt; p.life -= dt; }
  G.sparkles = G.sparkles.filter(p => p.life > 0);
}

function settleTurn() {
  const fresh = G.stones.find(s => s.fresh);
  if (fresh) {
    fresh.fresh = false;
    // hog-line rule: a stone that stops short of the far hog line
    // without touching another stone is removed
    if (!fresh.dead && !fresh.hit && fresh.x + STONE_R < HOG_FAR) {
      fresh.dead = true; banner('HOGGED — stone removed', 1.6);
    }
  }
  const c = counting();
  G.message = c.team === -1 ? 'House is empty' :
    `${TEAMS[c.team].name} counting ${c.count}`;
  if (stonesLeft(0) === 0 && stonesLeft(1) === 0) { endEnd(); return; }
  G.turn = 1 - G.turn;
  G.mode = 'aim';
  if (G.turn === 1) { G.aiTimer = 1.15; G.message += ' · Azure to throw…'; }
  else G.message += ' · your stone';
}
function endEnd() {
  const c = counting();
  const pts = [0, 0];
  if (c.team >= 0) pts[c.team] = c.count;
  G.endScores.push(pts);
  G.score[0] += pts[0]; G.score[1] += pts[1];
  if (c.team >= 0) { G.hammer = 1 - c.team; sfx.score(); }
  G.mode = 'endcard'; G.aiTimer = 3.0;
  banner(c.team === -1 ? `END ${G.end} BLANKED` :
    `${TEAMS[c.team].name} SCORES ${c.count}  ·  ${G.score[0]}–${G.score[1]}`, 3.0);
}
function nextAfterEnd() {
  if (G.end >= ENDS) {
    G.mode = 'results';
    G.result = G.score[0] > G.score[1] ? 0 : G.score[1] > G.score[0] ? 1 : -1;
    if (G.result === 0) for (let i = 0; i < 90; i++) burst(200 + Math.random() * 880, 120 + Math.random() * 160, 1, ['#ff8b98', '#8fc2ff', '#ffe9a3', '#b6ffd9'][i % 4]);
  } else { G.end++; startEnd(); }
}

// ---------- rendering ----------
let icePattern = null;
function makeIce() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#e9f4fb'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5200; i++) {
    g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,.75)' : 'rgba(168,205,232,.5)';
    g.fillRect(Math.random() * 256, Math.random() * 256, 1.6, 1.6);
  }
  for (let i = 0; i < 46; i++) {           // skate scratches
    g.strokeStyle = 'rgba(190,220,242,.35)'; g.lineWidth = 1;
    const x = Math.random() * 256, y = Math.random() * 256, a = Math.random() * 6.28, l = 14 + Math.random() * 40;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  return ctx.createPattern(c, 'repeat');
}
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function text(str, x, y, size, color, align = 'center', weight = 700, font = 'Verdana') {
  ctx.fillStyle = color; ctx.font = `${weight} ${size}px ${font}, sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillText(str, x, y);
}

function drawArena() {
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#0a1d3d'); sky.addColorStop(0.45, '#0d2a52'); sky.addColorStop(1, '#071426');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
  // aurora ribbons
  for (let b = 0; b < 3; b++) {
    ctx.beginPath();
    for (let x = 0; x <= W; x += 16) {
      const y = 34 + b * 26 + Math.sin(x / 210 + G.t * 0.35 + b * 1.7) * 17 + Math.sin(x / 67 + G.t * 0.6) * 5;
      x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.strokeStyle = ['rgba(84,255,178,.20)', 'rgba(96,200,255,.16)', 'rgba(196,132,255,.13)'][b];
    ctx.lineWidth = 21 - b * 5; ctx.lineCap = 'round'; ctx.stroke();
  }
  // crowd banks top & bottom
  for (const [y0, hh] of [[118, 92], [512, 92]]) {
    ctx.fillStyle = '#10294d'; ctx.fillRect(0, y0, W, hh);
    for (let i = 0; i < 620; i++) {
      const x = (i * 137.5 + (y0 * 7)) % W, y = y0 + 8 + ((i * 53.3) % (hh - 16));
      ctx.fillStyle = ['#274b7d', '#31598f', '#1d3c68', '#3d6aa8', '#5b7fae'][i % 5];
      ctx.beginPath(); ctx.arc(x, y + Math.sin(G.t * 2 + i) * 0.8, 3.1, 0, 6.29); ctx.fill();
    }
    ctx.fillStyle = 'rgba(140,200,255,.16)'; ctx.fillRect(0, y0, W, 3);
  }
  // advertising boards
  const ads = ['FROSTLINE', 'AURORA ICE', 'HOUSE OF FROST', 'SWEEP!', 'NORTHLIGHT', 'GRANITE CO.'];
  for (let i = 0; i < 6; i++) {
    const x = 24 + i * 208;
    for (const y of [182, 514]) {
      ctx.fillStyle = i % 2 ? '#123a6e' : '#0e2c55'; rr(x, y, 192, 26, 5); ctx.fill();
      ctx.strokeStyle = 'rgba(150,210,255,.35)'; ctx.stroke();
      text(ads[i], x + 96, y + 14, 14, i % 2 ? '#bfe3ff' : '#8fd0ff');
    }
  }
  // floodlight glow
  for (const x of [180, 640, 1100]) {
    const g = ctx.createRadialGradient(x, 210, 10, x, 210, 330);
    g.addColorStop(0, 'rgba(200,235,255,.20)'); g.addColorStop(1, 'rgba(200,235,255,0)');
    ctx.fillStyle = g; ctx.fillRect(x - 330, 0, 660, 560);
  }
}

function drawSheet() {
  icePattern = icePattern || makeIce();
  // apron + sheet
  ctx.fillStyle = '#cfe6f5'; rr(SHEET.x0 - 18, SHEET.y0 - 18, SHEET.x1 - SHEET.x0 + 36, SHEET.y1 - SHEET.y0 + 36, 16); ctx.fill();
  ctx.save();
  rr(SHEET.x0, SHEET.y0, SHEET.x1 - SHEET.x0, SHEET.y1 - SHEET.y0, 8); ctx.clip();
  ctx.fillStyle = icePattern; ctx.fillRect(SHEET.x0, SHEET.y0, SHEET.x1 - SHEET.x0, SHEET.y1 - SHEET.y0);
  const sheen = ctx.createLinearGradient(0, SHEET.y0, 0, SHEET.y1);
  sheen.addColorStop(0, 'rgba(255,255,255,.5)'); sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
  sheen.addColorStop(1, 'rgba(120,180,225,.28)');
  ctx.fillStyle = sheen; ctx.fillRect(SHEET.x0, SHEET.y0, SHEET.x1 - SHEET.x0, SHEET.y1 - SHEET.y0);
  // brush trail (swept frost streaks) under the stones
  for (const t of G.trail) {
    ctx.fillStyle = `rgba(255,255,255,${0.22 * t.a})`;
    ctx.beginPath(); ctx.ellipse(t.x, t.y, t.w, t.w * 0.62, 0, 0, 6.29); ctx.fill();
  }
  // house rings
  const rings = [[HOUSE.r, '#2e6fd8'], [HOUSE.r * 0.67, '#f4f9fd'], [HOUSE.r * 0.34, '#d83a4a'], [HOUSE.r * 0.13, '#f4f9fd']];
  for (const [r, col] of rings) {
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(HOUSE.x, HOUSE.y, r, 0, 6.29); ctx.fill();
    ctx.strokeStyle = 'rgba(20,50,90,.35)'; ctx.lineWidth = 1.4; ctx.stroke();
  }
  // lines
  ctx.lineWidth = 2.4;
  const vline = (x, col, w = 2.4) => { ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x, SHEET.y0); ctx.lineTo(x, SHEET.y1); ctx.stroke(); };
  vline(HOG_NEAR, '#d83a4a', 5); vline(HOG_FAR, '#d83a4a', 5);
  vline(TEE_X, 'rgba(30,70,130,.55)'); vline(BACK_X, 'rgba(30,70,130,.55)');
  ctx.strokeStyle = 'rgba(30,70,130,.4)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(SHEET.x0, CY); ctx.lineTo(SHEET.x1, CY); ctx.stroke();
  // hack
  ctx.fillStyle = '#274b7d'; rr(HACK_X - 26, CY - 17, 12, 34, 3); ctx.fill();
  ctx.fillStyle = '#d83a4a'; rr(HACK_X - 26, CY - 17, 12, 8, 3); ctx.fill(); rr(HACK_X - 26, CY + 9, 12, 8, 3); ctx.fill();
  text('HOG', HOG_FAR, SHEET.y0 + 16, 12, 'rgba(160,30,45,.75)');
  text('TEE', TEE_X, SHEET.y0 + 16, 12, 'rgba(30,70,130,.7)');
  ctx.restore();
  ctx.strokeStyle = 'rgba(90,150,205,.8)'; ctx.lineWidth = 2;
  rr(SHEET.x0, SHEET.y0, SHEET.x1 - SHEET.x0, SHEET.y1 - SHEET.y0, 8); ctx.stroke();
}

function drawStone(s) {
  const T = TEAMS[s.team];
  ctx.fillStyle = 'rgba(20,50,90,.30)';
  ctx.beginPath(); ctx.ellipse(s.x + 3, s.y + 5, STONE_R + 1, STONE_R * 0.82, 0, 0, 6.29); ctx.fill();
  const g = ctx.createRadialGradient(s.x - 4, s.y - 5, 2, s.x, s.y, STONE_R + 2);
  g.addColorStop(0, '#f2f6fa'); g.addColorStop(0.55, '#b9c7d4'); g.addColorStop(1, '#72869a');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(s.x, s.y, STONE_R, 0, 6.29); ctx.fill();
  ctx.strokeStyle = 'rgba(40,65,95,.65)'; ctx.lineWidth = 1.2; ctx.stroke();
  // coloured band + handle, rotating with the stone
  ctx.strokeStyle = T.main; ctx.lineWidth = 3.4;
  ctx.beginPath(); ctx.arc(s.x, s.y, STONE_R - 3.4, 0, 6.29); ctx.stroke();
  ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.rot);
  ctx.fillStyle = T.dark; rr(-8.5, -2.6, 17, 5.2, 2.6); ctx.fill();
  ctx.fillStyle = T.main; rr(-8.5, -2.6, 17, 2.6, 1.3); ctx.fill();
  ctx.fillStyle = '#e8f2fa'; ctx.beginPath(); ctx.arc(0, 0, 2.4, 0, 6.29); ctx.fill();
  ctx.restore();
  if (s.fresh && s.moving) {           // speed streaks
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 2;
    for (const off of [-7, 0, 7]) {
      ctx.beginPath(); ctx.moveTo(s.x - 16, s.y + off); ctx.lineTo(s.x - 34 - Math.hypot(s.vx, s.vy) / 14, s.y + off); ctx.stroke();
    }
  }
}

function drawSweepers(s) {
  // two little sweepers flanking the moving stone, brooms scrubbing
  const sp = Math.hypot(s.vx, s.vy) || 1;
  const ux = s.vx / sp, uy = s.vy / sp, px = -uy, py = ux;
  const effort = 0.35 + G.sweep;
  for (const side of [-1, 1]) {
    const bx = s.x + ux * 26 + px * side * 21, by = s.y + uy * 26 + py * side * 21;
    const scrub = Math.sin(G.t * (10 + G.sweep * 16) + side * 2.2) * (3 + G.sweep * 6);
    // broom
    ctx.strokeStyle = '#8a5a2b'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(bx, by - 6); ctx.lineTo(s.x + ux * 13 + px * side * 9 + scrub * px, s.y + uy * 13 + py * side * 9 + scrub * py); ctx.stroke();
    ctx.fillStyle = '#e8b23a';
    ctx.beginPath(); ctx.ellipse(s.x + ux * 12 + px * side * 8 + scrub * px, s.y + uy * 12 + py * side * 8 + scrub * py, 8, 4.4, Math.atan2(uy, ux), 0, 6.29); ctx.fill();
    // body
    const T = TEAMS[s.team];
    ctx.fillStyle = 'rgba(20,50,90,.3)'; ctx.beginPath(); ctx.ellipse(bx + 2, by + 8, 9, 4.5, 0, 0, 6.29); ctx.fill();
    ctx.fillStyle = T.main; ctx.beginPath(); ctx.arc(bx, by, 8.6, 0, 6.29); ctx.fill();
    ctx.fillStyle = T.dark; ctx.beginPath(); ctx.arc(bx, by, 8.6, Math.PI * 0.15, Math.PI * 0.85); ctx.fill();
    ctx.fillStyle = '#f4c99b'; ctx.beginPath(); ctx.arc(bx + ux * 3, by - 6.5, 4.6, 0, 6.29); ctx.fill();
    ctx.fillStyle = T.dark; ctx.beginPath(); ctx.arc(bx + ux * 3, by - 8.6, 4.4, Math.PI, 6.29); ctx.fill();
  }
  if (G.sweep > 0.05) text('SWEEP!', s.x, s.y - 44, 17, '#ffffff');
}

function panel(x, y, w, h) {
  ctx.fillStyle = 'rgba(8,24,48,.78)'; rr(x, y, w, h, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(150,210,255,.4)'; ctx.lineWidth = 1.4; ctx.stroke();
}
function drawScoreboard() {
  panel(24, 16, 560, 86);
  text('FROSTLINE', 44, 38, 19, '#dff2ff', 'left', 800);
  // end columns
  const x0 = 196, cw = 44;
  for (let e = 0; e < ENDS; e++) {
    const x = x0 + e * cw;
    if (e === G.end - 1 && G.mode !== 'results') { ctx.fillStyle = 'rgba(255,220,120,.16)'; rr(x - 4, 24, cw - 4, 70, 7); ctx.fill(); }
    text(String(e + 1), x + cw / 2 - 2, 36, 13, '#9fd0ff');
    for (let t = 0; t < 2; t++) {
      const v = G.endScores[e] ? G.endScores[e][t] : null;
      text(v === null ? '·' : String(v), x + cw / 2 - 2, 58 + t * 24, 17, v ? '#ffe9a3' : '#5f87ad');
    }
  }
  text('END', x0 - 8, 36, 10, '#7fb6e8', 'right');
  for (let t = 0; t < 2; t++) {
    ctx.fillStyle = TEAMS[t].main; ctx.beginPath(); ctx.arc(158, 58 + t * 24, 7.5, 0, 6.29); ctx.fill();
    text(TEAMS[t].name, 150, 58 + t * 24, 12.5, '#dff2ff', 'right');
  }
  const tx = x0 + ENDS * cw + 14;
  text('TOTAL', tx + 26, 36, 10.5, '#7fb6e8');
  text(String(G.score[0]), tx + 26, 58, 22, TEAMS[0].light, 'center', 800);
  text(String(G.score[1]), tx + 26, 82, 22, TEAMS[1].light, 'center', 800);
  // hammer + stones remaining, right panel
  panel(1052, 16, 204, 86);
  text(`END ${Math.min(G.end, ENDS)} / ${ENDS}`, 1154, 36, 15, '#dff2ff', 'center', 800);
  text(`🔨 ${TEAMS[G.hammer].name} HAMMER`, 1154, 58, 13, '#ffe9a3');
  for (let t = 0; t < 2; t++) for (let i = 0; i < STONES_PER_END; i++) {
    const x = 1082 + i * 24, y = 82;
    ctx.beginPath(); ctx.arc(x, y, 7, 0, 6.29);
    if (i < stonesLeft(t) && t === G.turn) { ctx.fillStyle = TEAMS[t].main; ctx.fill(); }
    else if (i < stonesLeft(t)) { ctx.fillStyle = 'rgba(160,200,235,.35)'; ctx.fill(); }
    else { ctx.strokeStyle = 'rgba(160,200,235,.4)'; ctx.lineWidth = 1.4; ctx.stroke(); }
  }
  // counting indicator
  const c = counting();
  if (c.team >= 0 && G.mode !== 'title') {
    panel(596, 16, 444, 40);
    ctx.fillStyle = TEAMS[c.team].main; ctx.beginPath(); ctx.arc(628, 36, 9, 0, 6.29); ctx.fill();
    text(`${TEAMS[c.team].name} COUNTING ${c.count}`, 646, 37, 17, '#ffffff', 'left', 800);
    if (c.best) { ctx.strokeStyle = '#ffe9a3'; ctx.lineWidth = 2.4; ctx.setLineDash([5, 5]);
      ctx.beginPath(); ctx.arc(c.best.x, c.best.y, STONE_R + 6 + Math.sin(G.t * 4) * 1.6, 0, 6.29); ctx.stroke(); ctx.setLineDash([]); }
  }
}

function drawAim() {
  if (G.mode !== 'aim' || G.turn !== 0) return;
  // predicted path (simulated, no collisions)
  let x = HACK_X, y = CY;
  const speed = 215 + G.aim.power * 470;
  let vx = Math.cos(G.aim.angle) * speed, vy = Math.sin(G.aim.angle) * speed;
  ctx.fillStyle = 'rgba(255,255,255,.85)';
  for (let i = 0; i < 240; i++) {
    const sp = Math.hypot(vx, vy); if (sp < 3) break;
    const curlAcc = G.aim.curl * 19 * clamp(1.15 - sp / 340, 0.08, 1);
    vx += (-vy / sp) * curlAcc * 0.045; vy += (vx / sp) * curlAcc * 0.045;
    const dec = Math.min(sp, FRICTION * 0.045);
    vx -= vx / sp * dec; vy -= vy / sp * dec;
    x += vx * 0.045; y += vy * 0.045;
    if (i % 4 === 0) { ctx.globalAlpha = 0.85 - i / 320; ctx.beginPath(); ctx.arc(x, y, 3.4, 0, 6.29); ctx.fill(); }
    if (y < SHEET.y0 || y > SHEET.y1 || x > SHEET.x1) break;
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = '#ffe9a3'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.arc(x, y, STONE_R + 3, 0, 6.29); ctx.stroke();
  // stone at hack
  drawStone({ x: HACK_X, y: CY, team: 0, rot: G.aim.curl * 0.7, vx: 0, vy: 0, fresh: false });
  // controls panel
  panel(24, 556, 1232, 148);
  text('AIM — move mouse', 210, 592, 15, '#9fd0ff');
  text('CURL — Q / E or click handle', 210, 640, 15, '#9fd0ff');
  // curl indicator
  ctx.save(); ctx.translate(210, 676); ctx.rotate(G.aim.curl * 0.8);
  ctx.fillStyle = TEAMS[0].dark; rr(-26, -6, 52, 12, 6); ctx.fill();
  ctx.fillStyle = TEAMS[0].main; rr(-26, -6, 52, 6, 3); ctx.fill(); ctx.restore();
  text(G.aim.curl > 0 ? '↻ in-turn' : '↺ out-turn', 300, 676, 14, '#dff2ff', 'left');
  // power meter
  const mx = 470, mw = 560;
  text('WEIGHT — hold SPACE / mouse, release to throw', mx + mw / 2, 592, 15, '#9fd0ff');
  const grad = ctx.createLinearGradient(mx, 0, mx + mw, 0);
  grad.addColorStop(0, '#3fa7e0'); grad.addColorStop(0.55, '#57d98d'); grad.addColorStop(0.8, '#ffd23e'); grad.addColorStop(1, '#e23b4e');
  ctx.fillStyle = 'rgba(255,255,255,.14)'; rr(mx, 616, mw, 30, 9); ctx.fill();
  ctx.fillStyle = grad; rr(mx, 616, mw * G.aim.power, 30, 9); ctx.fill();
  ctx.strokeStyle = 'rgba(200,235,255,.6)'; rr(mx, 616, mw, 30, 9); ctx.stroke();
  // draw-weight marker (stops at the button)
  const drawP = (Math.sqrt(2 * FRICTION * (HOUSE.x - HACK_X)) - 215) / 470;
  ctx.fillStyle = '#ffffff'; ctx.fillRect(mx + mw * drawP - 1.5, 608, 3, 46);
  text('DRAW', mx + mw * drawP, 672, 12, '#ffffff');
  text('GUARD', mx + mw * 0.16, 672, 12, '#9fd0ff');
  text('TAKEOUT', mx + mw * 0.88, 672, 12, '#ffb3ba');
  text(G.charging ? 'RELEASE!' : 'ready', mx + mw + 66, 631, 17, G.charging ? '#ffe9a3' : '#7fb6e8', 'center', 800);
}

function drawBottomBar() {
  if (G.mode === 'aim' && G.turn === 0) return;
  panel(24, 640, 1232, 64);
  text(G.message, 640, 660, 18, '#dff2ff', 'center', 700);
  if (G.mode === 'slide') {
    // sweep meter
    const mx = 440, mw = 400;
    ctx.fillStyle = 'rgba(255,255,255,.14)'; rr(mx, 682, mw, 13, 6); ctx.fill();
    ctx.fillStyle = '#57d98d'; rr(mx, 682, mw * clamp(G.sweep, 0, 1), 13, 6); ctx.fill();
    text('SWEEP', mx - 12, 689, 12, '#9fd0ff', 'right');
  } else {
    text('FROSTLINE · 4 ends · 6 stones each · hammer to the team that did not score', 640, 689, 13, '#7fb6e8');
  }
}

function drawTitle() {
  drawArena(); drawSheet();
  // decorative stones in the house
  const deco = [[HOUSE.x - 18, CY - 26, 0], [HOUSE.x + 34, CY + 14, 1], [HOUSE.x - 52, CY + 34, 1], [HOUSE.x + 8, CY - 58, 0], [HOUSE.x - 150, CY + 6, 0]];
  for (const [x, y, t] of deco) drawStone({ x, y, team: t, rot: x, vx: 0, vy: 0, fresh: false });
  ctx.fillStyle = 'rgba(5,16,34,.55)'; ctx.fillRect(0, 0, W, H);
  text('❄ FROSTLINE ❄', 640, 196, 84, '#ffffff', 'center', 900);
  text('A U R O R A   C U R L I N G', 640, 258, 27, '#8fd0ff', 'center', 700);
  text('Out-draw, out-guard and out-takeout the Azure skip over 4 ends.', 640, 312, 19, '#dff2ff');
  panel(390, 352, 500, 168);
  text('HOW TO PLAY', 640, 384, 17, '#ffe9a3', 'center', 800);
  text('Mouse — aim      Q / E — curl handle', 640, 420, 16.5, '#dff2ff');
  text('Hold SPACE — charge weight, release to throw', 640, 452, 16.5, '#dff2ff');
  text('Wiggle mouse / hold SPACE — SWEEP the stone home', 640, 484, 16.5, '#dff2ff');
  const pulse = 1 + Math.sin(G.t * 3.4) * 0.035;
  ctx.save(); ctx.translate(640, 586); ctx.scale(pulse, pulse);
  ctx.fillStyle = '#e23b4e'; rr(-170, -30, 340, 60, 30); ctx.fill();
  ctx.strokeStyle = '#ffb3ba'; ctx.lineWidth = 2; ctx.stroke();
  text('▶  START MATCH', 0, 2, 24, '#ffffff', 'center', 900);
  ctx.restore();
  text('Crimson (you) vs Azure (CPU) · hammer 🔨 throws last', 640, 656, 15, '#9fd0ff');
}

function drawResults() {
  ctx.fillStyle = 'rgba(5,16,34,.62)'; ctx.fillRect(0, 0, W, H);
  panel(340, 128, 600, 452);
  const title = G.result === 0 ? '🏆 CRIMSON WINS!' : G.result === 1 ? 'AZURE WINS' : '🤝 HONOURS EVEN';
  text(title, 640, 196, 46, G.result === 0 ? '#ffe9a3' : '#dff2ff', 'center', 900);
  text(`${G.score[0]} — ${G.score[1]}`, 640, 262, 58, '#ffffff', 'center', 900);
  // end-by-end table
  const x0 = 452, cw = 76;
  text('END', x0 - 26, 330, 13, '#7fb6e8', 'right');
  for (let e = 0; e < ENDS; e++) {
    text(String(e + 1), x0 + e * cw + cw / 2, 330, 15, '#9fd0ff');
    for (let t = 0; t < 2; t++)
      text(String(G.endScores[e] ? G.endScores[e][t] : 0), x0 + e * cw + cw / 2, 368 + t * 42, 24, TEAMS[t].light, 'center', 800);
  }
  for (let t = 0; t < 2; t++) {
    ctx.fillStyle = TEAMS[t].main; ctx.beginPath(); ctx.arc(408, 368 + t * 42, 9, 0, 6.29); ctx.fill();
    text(TEAMS[t].name, 396, 368 + t * 42, 14, '#dff2ff', 'right', 800);
  }
  text(G.result === 0 ? 'The aurora applauds. Fine sweeping, skip!' :
       G.result === 1 ? 'Azure takes the bonspiel. Run it back?' : 'A blank scoresheet of honour.',
       640, 478, 17, '#dff2ff');
  ctx.fillStyle = '#e23b4e'; rr(490, 508, 300, 52, 26); ctx.fill();
  text('↻  PLAY AGAIN', 640, 535, 21, '#ffffff', 'center', 900);
}

function draw() {
  ctx.save();
  if (G.shake > 0.1) { ctx.translate(gauss(G.shake), gauss(G.shake)); G.shake *= 0.82; }
  if (G.mode === 'title') { drawTitle(); ctx.restore(); return; }
  drawArena(); drawSheet();
  for (const s of liveStones()) if (!s.fresh) drawStone(s);
  const fresh = G.stones.find(s => s.fresh && !s.dead);
  if (fresh) { if (fresh.moving) drawSweepers(fresh); drawStone(fresh); }
  for (const p of G.sparkles) {
    ctx.globalAlpha = clamp(p.life * 1.8, 0, 1); ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, 2.4, 0, 6.29); ctx.fill();
  }
  ctx.globalAlpha = 1;
  drawScoreboard();
  drawAim(); drawBottomBar();
  if (G.mode === 'results') drawResults();
  if (G.bannerT > 0) {
    ctx.globalAlpha = clamp(G.bannerT, 0, 1);
    panel(290, 120, 700, 58);
    text(G.banner, 640, 150, 25, '#ffe9a3', 'center', 900);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

// ---------- input ----------
function toGame(e) {
  const r = cv.getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H };
}
cv.addEventListener('mousemove', (e) => {
  const p = toGame(e);
  G.mouse.speed = Math.hypot(p.x - G.mouse.lx, p.y - G.mouse.ly);
  G.mouse.lx = G.mouse.x = p.x; G.mouse.ly = G.mouse.y = p.y;
  if (G.mode === 'aim' && G.turn === 0 && !G.charging)
    G.aim.angle = clamp(Math.atan2(p.y - CY, Math.max(60, p.x - HACK_X)), -0.16, 0.16);
});
cv.addEventListener('mousedown', (e) => {
  const p = toGame(e); G.mouse.down = true;
  if (G.mode === 'title') { sfx.ui(); newMatch(); return; }
  if (G.mode === 'results') { sfx.ui(); G.mode = 'title'; return; }
  if (G.mode === 'aim' && G.turn === 0) {
    if (p.y > 620 && p.x < 420) { G.aim.curl *= -1; sfx.ui(); return; }  // handle toggle
    G.charging = true; G.chargeDir = 1;
  }
});
window.addEventListener('mouseup', () => {
  G.mouse.down = false;
  if (G.charging && G.mode === 'aim' && G.turn === 0) { G.charging = false; playerThrow(); }
});
let spaceDown = false;
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') {
    e.preventDefault();
    if (G.mode === 'title') { newMatch(); return; }
    if (G.mode === 'results') { G.mode = 'title'; return; }
    if (G.mode === 'aim' && G.turn === 0 && !spaceDown) { G.charging = true; G.chargeDir = 1; }
    spaceDown = true;
  }
  if (e.code === 'KeyQ' || e.code === 'KeyE') { if (G.mode === 'aim') { G.aim.curl = e.code === 'KeyQ' ? -1 : 1; sfx.ui(); } }
  if (e.code === 'Enter' && G.mode === 'title') newMatch();
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'Space') {
    spaceDown = false;
    if (G.charging && G.mode === 'aim' && G.turn === 0) { G.charging = false; playerThrow(); }
  }
});

// ---------- update ----------
let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05); last = now;
  G.t += dt;
  if (G.bannerT > 0) G.bannerT -= dt;
  // sweeping effort from mouse wiggle / held space (player stone)
  // or automatic for the CPU stone
  const fresh = G.stones.find(s => s.fresh && s.moving && !s.dead);
  if (G.mode === 'slide') {
    if (fresh && fresh.team === 0) {
      const effort = clamp(G.mouse.speed / 46, 0, 1) * 0.85 + (spaceDown || G.mouse.down ? 0.45 : 0);
      G.sweep += (clamp(effort, 0, 1) - G.sweep) * Math.min(1, dt * 7);
    } else if (fresh) {
      G.sweep += ((Math.hypot(fresh.vx, fresh.vy) > 110 ? 0.72 : 0.25) - G.sweep) * Math.min(1, dt * 3);
    }
    G.mouse.speed *= 0.55;
    stepPhysics(dt);
    if (!G.stones.some(s => s.moving && !s.dead)) { G.mode = 'settle'; G.aiTimer = 0.85; }
  } else if (G.mode === 'settle') {
    updateSparkles(dt);
    G.aiTimer -= dt; if (G.aiTimer <= 0) settleTurn();
  } else if (G.mode === 'aim' && G.turn === 1) {
    G.aiTimer -= dt; if (G.aiTimer <= 0) aiThrow();
  } else if (G.mode === 'endcard') {
    updateSparkles(dt);
    G.aiTimer -= dt; if (G.aiTimer <= 0) nextAfterEnd();
  } else {
    updateSparkles(dt);
    if (G.trail.length) { for (const t of G.trail) t.a *= 0.99; G.trail = G.trail.filter(t => t.a > 0.03); }
  }
  if (G.charging && G.mode === 'aim') {
    G.aim.power += G.chargeDir * dt * 0.62;
    if (G.aim.power >= 1) { G.aim.power = 1; G.chargeDir = -1; }
    if (G.aim.power <= 0.04) { G.aim.power = 0.04; G.chargeDir = 1; }
  }
  draw();
  requestAnimationFrame(frame);
}

// ---------- screenshot scenes (?shot=…) ----------
function placeStone(x, y, team, rot = 1) {
  const s = { x, y, vx: 0, vy: 0, team, rot, spin: 1, moving: false, dead: false, hit: true, fresh: false };
  G.stones.push(s); return s;
}
function setupShot(name) {
  if (name === 'title') { G.mode = 'title'; return; }
  newMatch();
  G.end = 3; G.score = [4, 3]; G.endScores = [[2, 0], [0, 2], [2, 1]].slice(0, 2);
  G.endScores = [[2, 0], [0, 3]]; G.score = [2, 3]; G.hammer = 0;
  if (name === 'sheet' || name === 'sweep') {
    // mid-end: stones from both teams around the house, a guard up front
    placeStone(HOUSE.x - 16, CY - 30, 0, 0.6);
    placeStone(HOUSE.x + 40, CY + 22, 1, 2.1);
    placeStone(HOUSE.x - 58, CY + 40, 1, 4.0);
    placeStone(HOUSE.x + 6, CY - 66, 0, 1.2);
    placeStone(HOUSE.x - 196, CY + 4, 0, 2.8);          // centre guard
    placeStone(HOUSE.x - 128, CY - 84, 1, 5.1);
    G.thrown = [3, 3]; G.turn = 0; G.mode = 'aim';
    G.message = 'Crimson counting 1 · your stone'; G.bannerT = 0;
    if (name === 'sweep') {
      const s = placeStone(648, CY - 34, 0, 0.9);
      s.fresh = true; s.moving = true; s.vx = 255; s.vy = 17; s.hit = false;
      G.thrown = [4, 3]; G.mode = 'slide'; G.sweep = 0.92;
      G.message = 'Sweep! Wiggle the mouse / hold SPACE';
      for (let i = 0; i < 90; i++) {
        const x = 648 - i * 4.6;
        G.trail.push({ x, y: CY - 34 + Math.sin(i / 9) * 9 + (648 - x) * 0.055, a: 1 - i / 110, w: 27 - i * 0.12 });
      }
      G.banner = ''; G.bannerT = 0;
    }
  } else if (name === 'results') {
    G.endScores = [[2, 0], [0, 3], [2, 0], [1, 0]]; G.score = [5, 3]; G.end = 4;
    placeStone(HOUSE.x - 14, CY - 22, 0, 0.6);
    placeStone(HOUSE.x + 44, CY + 26, 1, 2.1);
    placeStone(HOUSE.x - 62, CY + 44, 1, 4.0);
    G.mode = 'results'; G.result = 0; G.bannerT = 0;
  }
}
if (G.shotMode) setupShot(G.shotMode);

// hooks for automated play-testing
window.__game = {
  G, newMatch, playerThrow, aiThrow, counting,
  throwAt(power, angle, curl) { G.aim.power = power; G.aim.angle = angle; G.aim.curl = curl; playerThrow(); },
};

requestAnimationFrame(frame);
