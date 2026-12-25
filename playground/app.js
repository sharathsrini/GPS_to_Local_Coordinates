import { MISTAKES, YARD, brokenRound, chain, explainTap, hiddenRound, inverse, toParent, views } from './frames.js';

const $ = (id) => document.getElementById(id);
const canvas = $('yard');
const COLOURS = { world: '#f1f3f7', robot: '#6ea0ff', sensor: '#ffb400' };
const DEGREE = Math.PI / 180;

let mode = 'look';
let scene = { robot: { x: 5, y: 3.5, a: 30 * DEGREE }, sensor: { x: 0.6, y: 0, a: -40 * DEGREE }, thing: [9.5, 7] };
let round = null;      // the current puzzle
let answer = null;     // what the visitor said: { tap } or { key }
let aim = null;        // keyboard aim in "Find the box"
let held = null;       // 'thing' or 'robot'
let touched = false;
const score = { find: [], break: [] };
const PER_GAME = 8;

const say = (text) => { if ($('says').textContent !== text) $('says').textContent = text; };
const number = (v) => (Math.abs(v) < 0.05 ? '0.0' : v.toFixed(1)).replace('-', '−');
const pair = ([x, y]) => `x ${number(x)}  y ${number(y)}`;
function words([x, y]) {
  const a = Math.abs(x) < 0.05 ? '' : `${Math.abs(x).toFixed(1)} m ${x > 0 ? 'ahead' : 'behind'}`;
  const b = Math.abs(y) < 0.05 ? '' : `${Math.abs(y).toFixed(1)} m to the ${y > 0 ? 'left' : 'right'}`;
  return [a, b].filter(Boolean).join(', ') || 'right here';
}

// ---------------------------------------------------------------- drawing

function view() {
  const box = canvas.getBoundingClientRect();
  const scale = Math.min((box.width - 28) / YARD.w, (box.height - 34) / YARD.h);
  const left = (box.width - YARD.w * scale) / 2;
  const bottom = (box.height + YARD.h * scale) / 2;
  return { box, scale, to: ([x, y]) => [left + x * scale, bottom - y * scale], from: (px, py) => [(px - left) / scale, (bottom - py) / scale] };
}

function arrow(g, a, b, colour, width = 3) {
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
  g.strokeStyle = colour; g.fillStyle = colour; g.lineWidth = width; g.lineCap = 'round';
  g.beginPath(); g.moveTo(...a); g.lineTo(b[0] - 7 * Math.cos(angle), b[1] - 7 * Math.sin(angle)); g.stroke();
  g.beginPath(); g.moveTo(...b);
  for (const side of [-0.45, 0.45]) g.lineTo(b[0] - 13 * Math.cos(angle + side), b[1] - 13 * Math.sin(angle + side));
  g.fill();
}

function label(g, text, [x, y], colour, align = 'center') {
  g.font = '700 13px "JetBrains Mono", monospace'; g.textAlign = align; g.textBaseline = 'middle';
  g.strokeStyle = '#0b0e13'; g.lineWidth = 4; g.lineJoin = 'round'; g.strokeText(text, x, y);
  g.fillStyle = colour; g.fillText(text, x, y);
}

function axes(g, to, pose, colour, length) {
  const o = to([pose.x, pose.y]);
  for (const [name, p] of [['x', [length, 0]], ['y', [0, length]]]) {
    arrow(g, o, to(toParent(pose, p)), colour);
    label(g, name, to(toParent(pose, p.map((v) => v && v + 0.35))), colour);
  }
}

/** The two steps to a point along a frame's own axes: first x, then y. */
function steps(g, to, pose, point, colour, numbers = true) {
  const [x, y] = toParent(inverse(pose), point);
  const corner = toParent(pose, [x, 0]);
  g.setLineDash([6, 5]); g.lineWidth = 2; g.strokeStyle = colour; g.globalAlpha = 0.85;
  g.beginPath(); g.moveTo(...to([pose.x, pose.y])); g.lineTo(...to(corner)); g.lineTo(...to(point)); g.stroke();
  g.setLineDash([]); g.globalAlpha = 1;
  if (!numbers) return;
  if (Math.abs(x) > 1.2) label(g, number(x), to(toParent(pose, [Math.max(x * 0.68, x > 0 ? 0 : x), 0])), colour);
  if (Math.abs(y) > 0.7) label(g, number(y), to(toParent(pose, [x, y / 2])), colour);
}

function drawRobot(g, to, scale, s) {
  const { robot, sensor } = s;
  g.save(); g.translate(...to([robot.x, robot.y])); g.rotate(-robot.a);
  g.fillStyle = '#0b0e13';
  for (const y of [-0.52, 0.36]) { g.beginPath(); g.roundRect(-0.34 * scale, y * scale, 0.68 * scale, 0.16 * scale, 3); g.fill(); }
  g.fillStyle = '#c5ccd8'; g.beginPath(); g.roundRect(-0.55 * scale, -0.42 * scale, 1.2 * scale, 0.84 * scale, 0.2 * scale); g.fill();
  g.fillStyle = '#39414f'; g.beginPath(); g.moveTo(0.42 * scale, 0); g.lineTo(0.12 * scale, -0.2 * scale); g.lineTo(0.12 * scale, 0.2 * scale); g.fill();
  g.restore();
  const eye = chain(robot, sensor);
  g.save(); g.translate(...to([eye.x, eye.y])); g.rotate(-eye.a);
  const beam = g.createLinearGradient(0, 0, 3 * scale, 0);
  beam.addColorStop(0, 'rgba(255,180,0,.28)'); beam.addColorStop(1, 'rgba(255,180,0,0)');
  g.fillStyle = beam; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 3 * scale, -0.35, 0.35); g.fill();
  g.fillStyle = '#ffb400'; g.beginPath(); g.roundRect(-0.14 * scale, -0.2 * scale, 0.28 * scale, 0.4 * scale, 3); g.fill();
  g.restore();
}

function box(g, to, scale, point, fill, edge) {
  const [x, y] = to(point);
  const r = 0.34 * scale;
  g.beginPath(); g.roundRect(x - r, y - r, 2 * r, 2 * r, 4);
  if (fill) { g.fillStyle = fill; g.fill(); }
  g.strokeStyle = edge; g.lineWidth = 2; g.stroke();
}

function draw() {
  const { box: b, scale, to } = view();
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(b.width * ratio);
  const h = Math.round(b.height * ratio);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const g = canvas.getContext('2d');
  g.setTransform(ratio, 0, 0, ratio, 0, 0); g.clearRect(0, 0, b.width, b.height);

  g.strokeStyle = 'rgba(255,255,255,.07)'; g.lineWidth = 1; g.beginPath();
  for (let x = 0; x <= YARD.w; x++) { g.moveTo(...to([x, 0])); g.lineTo(...to([x, YARD.h])); }
  for (let y = 0; y <= YARD.h; y++) { g.moveTo(...to([0, y])); g.lineTo(...to([YARD.w, y])); }
  g.stroke();

  const s = mode === 'look' ? scene : round;
  const eye = chain(s.robot, s.sensor);
  const small = b.width < 500;
  if (mode === 'look') {
    steps(g, to, { x: 0, y: 0, a: 0 }, s.thing, COLOURS.world, !small);
    steps(g, to, s.robot, s.thing, COLOURS.robot, !small);
    steps(g, to, eye, s.thing, COLOURS.sensor, !small);
  }
  axes(g, to, { x: 0, y: 0, a: 0 }, COLOURS.world, 1.4);
  drawRobot(g, to, scale, s);
  if (mode === 'find') {
    const pose = round.frame === 'robot' ? round.robot : eye;
    axes(g, to, pose, COLOURS[round.frame], 1.7);
    if (answer) {
      steps(g, to, pose, round.thing, COLOURS[round.frame]);
      box(g, to, scale, round.thing, '#f1f3f7', '#f1f3f7');
      const right = Math.hypot(answer.tap[0] - round.thing[0], answer.tap[1] - round.thing[1]) < 0.9;
      cross(g, to(answer.tap), right ? '#1fd17f' : '#ff6a5e');
    } else if (aim) cross(g, to(aim), '#f1f3f7');
  } else {
    axes(g, to, s.robot, COLOURS.robot, 1.7);
    if (mode === 'look') axes(g, to, eye, COLOURS.sensor, 1.5);
    box(g, to, scale, s.thing, '#f1f3f7', '#f1f3f7');
  }
  if (mode === 'break') {
    const [a, c] = [to(round.thing), to(round.ghost)];
    g.setLineDash([3, 6]); g.strokeStyle = 'rgba(255,106,94,.6)'; g.lineWidth = 2; g.beginPath(); g.moveTo(...a); g.lineTo(...c); g.stroke();
    g.setLineDash([5, 4]); box(g, to, scale, round.ghost, 'rgba(255,106,94,.15)', '#ff6a5e'); g.setLineDash([]);
    label(g, 'really here', [a[0], a[1] - 0.34 * scale - 12], '#f1f3f7');
    label(g, 'thinks it is here', [Math.max(75, Math.min(b.width - 75, c[0])), c[1] + 0.34 * scale + 12], '#ff6a5e');
  }
  if (mode === 'look' && !touched) {
    const [x, y] = to(s.thing);
    g.font = '700 14px "Nunito Sans", sans-serif'; g.textAlign = 'center'; g.fillStyle = '#f1f3f7'; g.fillText('drag me', x, y - 0.34 * scale - 12);
  }
}

function cross(g, [x, y], colour) {
  g.strokeStyle = colour; g.lineWidth = 3; g.lineCap = 'round';
  g.beginPath(); g.arc(x, y, 13, 0, 7); g.moveTo(x - 5, y - 5); g.lineTo(x + 5, y + 5); g.moveTo(x + 5, y - 5); g.lineTo(x - 5, y + 5); g.stroke();
}

// ---------------------------------------------------------------- text

function show() {
  for (const m of ['look', 'find', 'break']) $(`mode-${m}`).setAttribute('aria-pressed', String(m === mode));
  $('dials').hidden = mode !== 'look';
  $('views').hidden = mode === 'break';
  $('choices').hidden = mode !== 'break';
  $('score').hidden = mode === 'look';
  const s = mode === 'look' ? scene : round;
  const seen = views(s, s.thing);
  for (const f of ['world', 'robot', 'sensor']) {
    const known = mode === 'look' || answer || f === round.frame;
    $(`v-${f}`).textContent = known ? pair(seen[f]) : 'x ?  y ?';
    $(`s-${f}`).textContent = !known ? '' : f === 'world' ? 'from the corner, right and up' : words(seen[f]);
    $(`v-${f}`).parentElement.classList.toggle('off', !known);
  }
  const degrees = (a) => `${Math.round(a / DEGREE)}°`.replace('-', '−');
  $('turn-says').textContent = degrees(scene.robot.a);
  $('mount-says').textContent = degrees(scene.sensor.a);
  if (mode === 'look') { $('next').hidden = true; draw(); return; }

  const done = score[mode];
  $('score').textContent = done.length ? `${done.filter(Boolean).length} right out of ${done.length}` : `Round 1 of ${PER_GAME}`;
  const over = answer && done.length >= PER_GAME;
  $('next').hidden = !answer;
  $('next').textContent = over ? 'Play again' : 'Next';
  if (mode === 'break') {
    for (const b of $('choices').children) {
      b.disabled = !!answer;
      b.classList.toggle('right', !!answer && b.dataset.key === round.mistake);
      b.classList.toggle('wrong', !!answer && b.dataset.key === answer.key && answer.key !== round.mistake);
    }
  }
  draw();
}

function ask() {
  answer = null; aim = null;
  if (mode === 'find') {
    round = hiddenRound();
    say(`The ${round.frame} says the box is ${words(views(round, round.thing)[round.frame])}. Tap where that is.`);
  } else {
    round = brokenRound();
    say('The software puts the box in the wrong place. Which mistake would do exactly that?');
  }
  show();
}

function tapAt(p) {
  answer = { tap: p };
  const off = Math.hypot(p[0] - round.thing[0], p[1] - round.thing[1]);
  score.find.push(off < 0.9);
  const slip = off < 0.9 ? null : explainTap(round, p);
  const end = score.find.length >= PER_GAME ? ` ${score.find.filter(Boolean).length} out of ${PER_GAME}.` : '';
  say(off < 0.9 ? `Right, ${off.toFixed(1)} m off.${end}` : `${off.toFixed(1)} m off. ${slip || `From the ${round.frame}’s arrows: first along x, then along y.`}${end}`);
  show();
}

function guess(key) {
  answer = { key };
  const right = key === round.mistake;
  score.break.push(right);
  const m = MISTAKES[round.mistake];
  const end = score.break.length >= PER_GAME ? ` ${score.break.filter(Boolean).length} out of ${PER_GAME}.` : '';
  say(`${right ? 'Yes.' : `No: ${m.name.toLowerCase()}.`} ${m.why} A quick check: ${m.check}${end}`);
  show();
}

function look() {
  const { robot, sensor } = views(scene, scene.thing);
  if (robot[1] * sensor[1] < 0 && Math.min(Math.abs(robot[1]), Math.abs(sensor[1])) > 0.2) {
    say(`The box is on the robot’s ${robot[1] > 0 ? 'left' : 'right'} and on the sensor’s ${sensor[1] > 0 ? 'left' : 'right'}. Both are right. Steer by the wrong one and you hit it.`);
  } else if (held === 'thing') say('All three change when the box moves.');
  else if (held === 'robot') say('The box has not moved, so the world’s numbers stay. The robot’s and the sensor’s change.');
  else say('Same box, three sets of numbers. Each is right, measured along its own arrows.');
}

// ---------------------------------------------------------------- controls

for (const [key, m] of Object.entries(MISTAKES)) {
  const b = document.createElement('button');
  b.textContent = m.name; b.dataset.key = key;
  b.addEventListener('click', () => guess(key));
  $('choices').append(b);
}
$('mode-look').addEventListener('click', () => { mode = 'look'; look(); show(); });
$('mode-find').addEventListener('click', () => { mode = 'find'; score.find = []; ask(); });
$('mode-break').addEventListener('click', () => { mode = 'break'; score.break = []; ask(); });
$('next').addEventListener('click', () => { if (score[mode].length >= PER_GAME) score[mode] = []; ask(); });
$('turn').addEventListener('input', () => { scene.robot.a = +$('turn').value * DEGREE; say('The robot turned. The world’s numbers did not notice.'); show(); });
$('mount').addEventListener('input', () => { scene.sensor.a = +$('mount').value * DEGREE; say('Only the sensor’s numbers changed. The software has to know this angle, or it steers the wrong way.'); show(); });

const spot = (e) => { const { box: b, from } = view(); return from(e.clientX - b.left, e.clientY - b.top); };
const limit = ([x, y]) => [Math.max(0.4, Math.min(YARD.w - 0.4, x)), Math.max(0.4, Math.min(YARD.h - 0.4, y))];
function under(p) {
  const reach = Math.max(0.7, 26 / view().scale);
  if (Math.hypot(p[0] - scene.thing[0], p[1] - scene.thing[1]) < reach) return 'thing';
  if (Math.hypot(p[0] - scene.robot.x, p[1] - scene.robot.y) < Math.max(0.9, reach)) return 'robot';
  return null;
}
canvas.addEventListener('pointerdown', (e) => {
  if (mode !== 'look') return;
  held = under(spot(e));
  if (!held) return;
  touched = true; canvas.setPointerCapture(e.pointerId); e.preventDefault();
});
canvas.addEventListener('touchstart', (e) => { if (mode === 'look' && under(spot(e.changedTouches[0]))) e.preventDefault(); }, { passive: false });
canvas.addEventListener('pointermove', (e) => {
  if (!held) { canvas.style.cursor = mode === 'find' && !answer ? 'crosshair' : mode === 'look' && under(spot(e)) ? 'grab' : 'default'; return; }
  const p = limit(spot(e));
  if (held === 'thing') scene.thing = p; else [scene.robot.x, scene.robot.y] = p;
  look(); show();
});
for (const kind of ['pointerup', 'pointercancel']) canvas.addEventListener(kind, () => { held = null; });
canvas.addEventListener('click', (e) => { if (mode === 'find' && !answer) tapAt(limit(spot(e))); });

const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
canvas.addEventListener('keydown', (e) => {
  const way = ARROWS[e.key];
  if (way && mode === 'look') { scene.thing = limit([scene.thing[0] + way[0] * 0.25, scene.thing[1] + way[1] * 0.25]); touched = true; look(); show(); e.preventDefault(); }
  if (way && mode === 'find' && !answer) { aim = aim || [YARD.w / 2, YARD.h / 2]; aim = limit([aim[0] + way[0] * 0.25, aim[1] + way[1] * 0.25]); draw(); e.preventDefault(); }
  if (e.key === 'Enter' && mode === 'find' && !answer && aim) tapAt(aim);
  if ('qeQE'.includes(e.key) && mode === 'look') { $('turn').value = +$('turn').value + (e.key.toLowerCase() === 'q' ? 5 : -5); $('turn').dispatchEvent(new Event('input')); }
});
new ResizeObserver(draw).observe(canvas);
document.fonts?.ready.then(draw);
look(); show();
