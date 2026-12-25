import assert from 'node:assert/strict';
import test from 'node:test';
import { MISTAKES, YARD, brokenRound, chain, explainTap, hiddenRound, toParent, views } from '../playground/frames.js';

let seed = 1;
const dice = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

test('each broken scene fits exactly one of the five mistakes', () => {
  for (const key of Object.keys(MISTAKES)) {
    for (let i = 0; i < 200; i++) {
      const r = brokenRound(dice, key);
      const seen = views(r, r.thing).sensor;
      const near = Object.keys(MISTAKES).filter((k) => apart(MISTAKES[k].place(r, seen), r.ghost) < 1.2);
      assert.deepEqual(near, [key]);
      assert.ok(apart(r.ghost, r.thing) >= 1.5);
      assert.ok(r.ghost[0] > 0 && r.ghost[0] < YARD.w && r.ghost[1] > 0 && r.ghost[1] < YARD.h);
    }
  }
});

test('the numbers given lead back to the hidden box', () => {
  for (let i = 0; i < 500; i++) {
    const r = hiddenRound(dice);
    const given = views(r, r.thing);
    assert.ok(apart(toParent(r.robot, given.robot), r.thing) < 1e-9);
    assert.ok(apart(toParent(chain(r.robot, r.sensor), given.sensor), r.thing) < 1e-9);
  }
});

test('a mirrored tap is recognised as a mirrored tap', () => {
  for (let i = 0; i < 200; i++) {
    const r = hiddenRound(dice);
    const pose = r.frame === 'robot' ? r.robot : chain(r.robot, r.sensor);
    const [x, y] = views(r, r.thing)[r.frame];
    const tap = toParent(pose, [x, -y]);
    assert.ok(apart(tap, r.thing) > 0.9, 'a mirrored tap must not count as right');
    assert.ok(explainTap(r, tap));
  }
});
