// Flat poses, the same as Pose.flat in src/frames/pose.py, and the page's puzzles.
// A pose is { x, y, a }: where a frame sits in its parent, and how far it is turned
// anticlockwise. x points ahead, y points left. No drawing code in here.

const TURN = 2 * Math.PI;
export const wrap = (a) => a - TURN * Math.round(a / TURN);

/** A point measured in the child frame, as the parent measures it. */
export const toParent = (pose, [x, y]) => [
  pose.x + Math.cos(pose.a) * x - Math.sin(pose.a) * y,
  pose.y + Math.sin(pose.a) * x + Math.cos(pose.a) * y,
];

/** world <- robot, then robot <- sensor, gives world <- sensor. */
export function chain(outer, inner) {
  const [x, y] = toParent(outer, [inner.x, inner.y]);
  return { x, y, a: wrap(outer.a + inner.a) };
}

export function inverse(pose) {
  const c = Math.cos(pose.a);
  const s = Math.sin(pose.a);
  return { x: -c * pose.x - s * pose.y, y: s * pose.x - c * pose.y, a: wrap(-pose.a) };
}

/** A world point as the robot and as its sensor measure it. */
export function views(scene, point) {
  return {
    world: point,
    robot: toParent(inverse(scene.robot), point),
    sensor: toParent(inverse(chain(scene.robot, scene.sensor)), point),
  };
}

export const YARD = { w: 14, h: 10 };
const inside = ([x, y], edge = 0.4) => x > edge && y > edge && x < YARD.w - edge && y < YARD.h - edge;
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * The usual mistakes. Each takes what the sensor measured and says where the software
 * would put the object in the world.
 */
export const MISTAKES = {
  sides: {
    name: 'Left and right are swapped', check: 'Put something on the robot’s left. Is y positive?',
    why: 'The sensor’s maker counts y to the right, and the robot counts it to the left.',
    place: (scene, [x, y]) => toParent(chain(scene.robot, scene.sensor), [x, -y]),
  },
  mount: {
    name: 'The sensor’s own angle is ignored', check: 'Is an object straight ahead of the robot at y = 0?',
    why: 'The sensor is turned on its bracket, and the software thinks that it looks straight ahead.',
    place: (scene, p) => toParent(chain(scene.robot, { ...scene.sensor, a: 0 }), p),
  },
  backwards: {
    name: 'The transform runs the wrong way', check: 'Does the robot’s own origin land on the robot?',
    why: 'It used robot-from-world where it needed world-from-robot.',
    place: (scene, p) => toParent(inverse(scene.robot), toParent(scene.sensor, p)),
  },
  compass: {
    name: 'A compass bearing is used as an angle', check: 'Does the heading go up when the robot turns left?',
    why: 'A compass counts clockwise from north. The maths counts anticlockwise from east.',
    place: (scene, p) => toParent({ ...scene.robot, a: Math.PI / 2 - scene.robot.a }, toParent(scene.sensor, p)),
  },
  degrees: {
    name: 'Degrees are read as radians', check: 'Is any angle in the code larger than 6.3?',
    why: 'The heading arrived in degrees, and the sine function took the number as radians.',
    place: (scene, p) => toParent({ ...scene.robot, a: scene.robot.a * 180 / Math.PI }, toParent(scene.sensor, p)),
  },
};

const random = (dice, a, b) => a + (b - a) * dice();
const round = (v, step) => Math.round(v / step) * step;

function anyScene(dice) {
  const robot = { x: round(random(dice, 2, 12), 0.5), y: round(random(dice, 2, 8), 0.5), a: round(random(dice, -Math.PI, Math.PI), Math.PI / 12) };
  const sensor = { x: 0.6, y: 0, a: round(random(dice, -1.2, 1.2), Math.PI / 12) };
  return { robot, sensor, thing: [round(random(dice, 0.8, 13.2), 0.1), round(random(dice, 0.8, 9.2), 0.1)] };
}

/** A round of "Where is it?": a scene and the frame its numbers are given in. */
export function hiddenRound(dice = Math.random) {
  for (;;) {
    const scene = anyScene(dice);
    const { robot, sensor } = views(scene, scene.thing);
    const far = Math.hypot(...robot);
    // Clearly to one side, so that mixing up left and right cannot pass.
    if (far > 1.8 && far < 7 && Math.abs(robot[1]) > 0.8 && Math.abs(sensor[1]) > 0.6 && Math.abs(scene.sensor.a) > 0.4 && Math.abs(Math.sin(scene.robot.a)) > 0.3) {
      return { ...scene, frame: dice() < 0.5 ? 'robot' : 'sensor' };
    }
  }
}

/** Which slip explains a tap that missed? Returns a sentence, or null. */
export function explainTap(round_, tap) {
  const given = views(round_, round_.thing)[round_.frame];
  const sensorPose = chain(round_.robot, round_.sensor);
  const pose = round_.frame === 'robot' ? round_.robot : sensorPose;
  const slips = [
    [toParent(pose, [given[0], -given[1]]), 'That is the spot if y counted to the right. Here y is positive to the left.'],
    [toParent({ ...pose, a: 0 }, given), 'That is the spot if “ahead” meant to the right of the screen. Ahead follows the arrow.'],
    [toParent({ ...pose, a: Math.PI / 2 }, given), 'That is the spot if “ahead” meant up the screen. Ahead follows the arrow.'],
    [toParent(round_.frame === 'robot' ? sensorPose : round_.robot, given), `Those numbers were the ${round_.frame}’s, and you started from the ${round_.frame === 'robot' ? 'sensor' : 'robot'}.`],
    [toParent(pose, [-given[0], given[1]]), 'You went backwards. Positive x is ahead, along the arrow.'],
    [toParent(pose, [given[1], given[0]]), 'You swapped the two numbers. The first is ahead, the second is left.'],
  ];
  const best = slips.map(([p, text]) => [apart(p, tap), text]).sort((a, b) => a[0] - b[0])[0];
  return best[0] < 0.9 ? best[1] : null;
}

/** A round of "Break it": one mistake, with a ghost that no other mistake would produce. */
export function brokenRound(dice = Math.random, wanted = null) {
  const keys = Object.keys(MISTAKES);
  const key = wanted || keys[Math.floor(dice() * keys.length)];
  for (;;) {
    const scene = anyScene(dice);
    const seen = views(scene, scene.thing).sensor;
    const ghosts = Object.fromEntries(keys.map((k) => [k, MISTAKES[k].place(scene, seen)]));
    const ghost = ghosts[key];
    if (!inside(ghost, 0.6) || apart(ghost, scene.thing) < 1.5 || apart(scene.thing, [scene.robot.x, scene.robot.y]) < 1.6) continue;
    if (keys.every((k) => k === key || apart(ghosts[k], ghost) > 1.2)) return { ...scene, mistake: key, ghost };
  }
}
