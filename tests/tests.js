// Tiny in-browser test runner (stands in for Vitest until the project has a Node toolchain).
import { History, CompositeCommand } from '../src/commands/history.js';
import { parseClause, parseSentence, parseTarget, answerQuestion, asksForNewObjects } from '../src/input/parser.js';
import { normalize, splitClauses, resolveTarget } from '../src/ai/normalize.js';
import { planActions } from '../src/ai/plan.js';
import { poseFeatures, poseDistance, handSpeed, handSpread, OneEuroFilter, HandLandmarkSmoother, classifyHandPose, classifyHands, mapHandednessLabel, movedTransform, scaledTransform, orbitSwipeDegrees, palmCenter } from '../src/input/gestures/features.js';
import { parseGestures, emptyData } from '../src/input/gestures/store.js';
import { checkPose } from '../src/input/gestures/recorder.js';
import { distancesPerShape, pickBest, nearestOtherShape, HoldTrigger, FrameDebouncer } from '../src/input/gestures/poseMatcher.js';
import { dtw, resample, autoTrim, buildTemplate, MotionWatcher, TEMPLATE_LEN } from '../src/input/gestures/motionMatcher.js';
import { describeScene, colorWord, MAX_LISTED } from '../src/ai/sceneContext.js';
import { parseReply, validateActions, UnreadableReply, parseTargetRef, describeAction, OPS } from '../src/ai/validate.js';
import { buildMessages, REPLY_SCHEMA, SYSTEM_PROMPT } from '../src/ai/prompt.js';
import { loadSettings, saveSettings, defaultSettings, askWithFallback, health, PROVIDER_IDS } from '../src/ai/providers.js';
import { falloff, edgePairs, sameMeshData, isMeshData } from '../src/scene/meshMath.js';

// bridge/schema.json must stay the same as REPLY_SCHEMA (checked below)
const BRIDGE_SCHEMA = await fetch('../bridge/schema.json').then((r) => r.json()).catch(() => null);

const results = [];
// run one test and record pass / fail (a thrown error = fail)
const running = []; // async tests still running
function test(name, fn) {
  const entry = { name, ok: true };
  results.push(entry);
  try {
    const r = fn();
    // async test: it passes unless its promise rejects
    if (r && typeof r.then === 'function') running.push(r.catch((err) => Object.assign(entry, { ok: false, err })));
  } catch (err) {
    Object.assign(entry, { ok: false, err });
  }
}
function assert(cond, msg = 'assertion failed') {
  if (!cond) throw new Error(msg);
}
// deep equality by comparing the JSON text
function eq(actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`expected ${e}\n     got ${a}`);
}
const near = (a, b) => Math.abs(a - b) < 1e-9;

/** A command that appends to a log, so order of do/undo is visible. */
function cmd(log, name) {
  return { label: name, source: 'mouse', do: () => log.push(`do ${name}`), undo: () => log.push(`undo ${name}`) };
}

// ---------- History ----------

test('execute runs do() and enables undo', () => {
  const h = new History();
  const log = [];
  h.execute(cmd(log, 'a'));
  eq(log, ['do a']);
  assert(h.canUndo && !h.canRedo);
});

test('undo and redo move commands between stacks in order', () => {
  const h = new History();
  const log = [];
  h.execute(cmd(log, 'a'));
  h.execute(cmd(log, 'b'));
  h.undo();
  h.undo();
  h.redo();
  eq(log, ['do a', 'do b', 'undo b', 'undo a', 'do a']);
  eq(h.undoStack.map((c) => c.label), ['a']);
  eq(h.redoStack.map((c) => c.label), ['b']);
});

test('undo/redo on empty stacks are no-ops', () => {
  const h = new History();
  let events = 0;
  h.onChange(() => events++);
  h.undo();
  h.redo();
  eq(events, 0);
});

test('a new action clears the redo stack', () => {
  const h = new History();
  const log = [];
  h.execute(cmd(log, 'a'));
  h.undo();
  assert(h.canRedo);
  h.execute(cmd(log, 'b'));
  assert(!h.canRedo);
  eq(h.undoStack.map((c) => c.label), ['b']);
});

test('history is capped at the limit, dropping the oldest', () => {
  const h = new History(100);
  const log = [];
  for (let i = 0; i < 105; i++) h.execute(cmd(log, `c${i}`));
  eq(h.undoStack.length, 100);
  eq(h.undoStack[0].label, 'c5');
});

test('onChange reports kind and command; unsubscribe works', () => {
  const h = new History();
  const seen = [];
  const off = h.onChange((e) => seen.push(`${e.kind}:${e.command?.label ?? '-'}`));
  const log = [];
  h.execute(cmd(log, 'a'));
  h.undo();
  h.redo();
  h.clear();
  off();
  h.execute(cmd(log, 'b'));
  eq(seen, ['execute:a', 'undo:a', 'redo:a', 'clear:-']);
});

test('clear empties both stacks', () => {
  const h = new History();
  const log = [];
  h.execute(cmd(log, 'a'));
  h.execute(cmd(log, 'b'));
  h.undo();
  h.clear();
  assert(!h.canUndo && !h.canRedo);
});

// ---------- Chat / voice: normalize, clauses, references ----------

test('normalize: case, punctuation, fillers, number words', () => {
  eq(normalize('Add a Cube!'), 'add cube');
  eq(normalize('um can you please add a cube'), 'add cube');
  eq(normalize('three blue cones'), '3 blue cone');
  eq(normalize('Add twenty five spheres.'), 'add 25 sphere');
  eq(normalize("What's selected?"), 'what is selected');
  eq(normalize('scale it to 1.5'), 'scale it to 1.5');
  eq(normalize('delete cube-2'), 'delete cube-2');
});

test('normalize: synonyms and speech slips', () => {
  eq(normalize('spawn a box'), 'add cube');
  eq(normalize('paint the ball purple'), 'color sphere purple');
  eq(normalize('remove the pyramid'), 'delete cone');
  eq(normalize('add a read queue'), 'add red cube');
  eq(normalize('make it blew'), 'make it blue');
  eq(normalize('rot ate it left'), 'rotate it left');
  eq(normalize('twice as big'), '2 times as big');
  eq(normalize('select this one'), 'select this');
});

test('splitClauses: splits on and / then / commas only before a verb or "it"', () => {
  eq(splitClauses(normalize('add a cube and make it red')), ['add cube', 'make it red']);
  eq(splitClauses(normalize('add a ball then make it twice as big')), ['add sphere', 'make it 2 times as big']);
  eq(splitClauses(normalize('add a heart, paint it purple and rotate it 90 degrees')), ['add heart', 'color it purple', 'rotate it 90 degrees']);
  eq(splitClauses(normalize('add a cube and then after that delete it')), ['add cube', 'delete it']);
  eq(splitClauses(normalize('add a red and blue cube')), ['add red and blue cube']);
  eq(splitClauses(normalize('undo, undo')), ['undo', 'undo']);
});

const so = (id, shape, color = '#1e88e5') => ({ id, shape, color });
const SCENE = [so('cube-1', 'cube', '#e53935'), so('cube-2', 'cube'), so('sphere-1', 'sphere')];

test('resolveTarget: "it" = made in this sentence, else selected, else newest', () => {
  eq(resolveTarget({ ref: 'it' }, { objects: SCENE, selectedId: 'cube-1', created: ['new#0'] }), 'new#0');
  eq(resolveTarget({ ref: 'it' }, { objects: SCENE, selectedId: 'cube-1', created: [] }), 'cube-1');
  eq(resolveTarget({ ref: 'it' }, { objects: SCENE, selectedId: null, created: [] }), 'sphere-1');
  eq(resolveTarget({ ref: 'it' }, { objects: [], selectedId: null, created: [] }), null);
});

test('resolveTarget: "the cube" / "the red cube" / ids', () => {
  const ctx = { objects: SCENE, selectedId: null, created: [] };
  eq(resolveTarget({ ref: 'shape', shape: 'sphere' }, ctx), 'sphere-1'); // the only one
  eq(resolveTarget({ ref: 'shape', shape: 'cube' }, ctx), 'cube-2'); // several: the newest
  eq(resolveTarget({ ref: 'shape', shape: 'cube' }, { ...ctx, selectedId: 'cube-1' }), 'cube-1'); // several: the selected one
  eq(resolveTarget({ ref: 'shape', shape: 'cube', color: 'red' }, ctx), 'cube-1');
  eq(resolveTarget({ ref: 'shape', shape: 'heart' }, ctx), null);
  eq(resolveTarget({ ref: 'id', id: 'cube-2' }, ctx), 'cube-2');
  eq(resolveTarget({ ref: 'id', id: 'cube-9' }, ctx), null);
});

// ---------- Chat / voice: premade commands ----------

const clause = (text) => parseClause(splitClauses(normalize(text))[0]);

test('parser: add with count, color and synonyms', () => {
  eq(clause('add a cube'), { op: 'add', shape: 'cube', color: 'default', count: 1 });
  eq(clause('add 3 blue cones'), { op: 'add', shape: 'cone', color: 'blue', count: 3 });
  eq(clause('create a heart in red'), { op: 'add', shape: 'heart', color: 'red', count: 1 });
  eq(clause('add another ball'), { op: 'add', shape: 'sphere', color: 'default', count: 1 });
  eq(clause('add fifty cubes').count, 50); // capped to 10 by validation, not here
  eq(clause('add a sparkly cube'), null);
});

test('parser: color, with "it", a shape or an id as target', () => {
  eq(clause('make it red'), { op: 'color', target: 'it', color: 'red' });
  eq(clause('Purple!'), { op: 'color', target: 'it', color: 'purple' });
  eq(clause('paint the red cube green'), { op: 'color', target: 'red cube', color: 'green' });
  eq(clause('turn cube 2 yellow'), { op: 'color', target: 'cube-2', color: 'yellow' });
  eq(clause('change the color of the ball to white'), { op: 'color', target: 'sphere', color: 'white' });
  eq(clause('make the biggest sphere green'), null); // -> AI
});

test('parser: scale steps, factors and absolute size', () => {
  eq(clause('bigger'), { op: 'scale', target: 'it', factor: 1.25 });
  eq(clause('make it smaller'), { op: 'scale', target: 'it', factor: 0.8 });
  eq(clause('make it much bigger'), { op: 'scale', target: 'it', factor: 2 });
  eq(clause('make it twice as big'), { op: 'scale', target: 'it', factor: 2 });
  eq(clause('make the cone 3 times bigger'), { op: 'scale', target: 'cone', factor: 3 });
  eq(clause('scale it to 2'), { op: 'scale', target: 'it', size: 2 });
  eq(clause('double it'), { op: 'scale', target: 'it', factor: 2 });
});

test('parser: rotate and move with defaults and numbers', () => {
  eq(clause('rotate it'), { op: 'rotate', target: 'it', degrees: 45 });
  eq(clause('rotate left'), { op: 'rotate', target: 'it', degrees: 45, direction: 'left' });
  eq(clause('turn the heart right by 30 degrees'), { op: 'rotate', target: 'heart', degrees: 30, direction: 'right' });
  eq(clause('rotate it 90 degrees'), { op: 'rotate', target: 'it', degrees: 90 });
  eq(clause('move it left'), { op: 'move', target: 'it', direction: 'left', distance: 0.5 });
  eq(clause('move the cube 2 forward'), { op: 'move', target: 'cube', direction: 'forward', distance: 2 });
  eq(clause('move up'), { op: 'move', target: 'it', direction: 'up', distance: 0.5 });
  eq(clause('raise it'), { op: 'move', target: 'it', direction: 'up', distance: 0.5 });
});

test('parser: delete, select, undo / redo / save / clear, camera', () => {
  eq(clause('delete it'), { op: 'delete', target: 'it' });
  eq(clause('remove heart-2'), { op: 'delete', target: 'heart-2' });
  eq(clause('delete everything'), { op: 'clear' });
  eq(clause('delete all cubes'), { op: 'delete', target: 'all cube' });
  eq(clause('select the red cube'), { op: 'select', target: 'red cube' });
  eq(clause('deselect'), { op: 'select', target: 'none' });
  eq(clause('Undo'), { op: 'undo' });
  eq(clause('redo that'), { op: 'redo' });
  eq(clause('save'), { op: 'save' });
  eq(clause('clear the scene'), { op: 'clear' });
  eq(clause('zoom in'), { op: 'zoom', direction: 'in' });
  eq(clause('orbit left'), { op: 'orbit', direction: 'left', degrees: 30 });
  eq(clause('focus on the sphere'), { op: 'focus', target: 'sphere' });
});

test('parseSentence: every clause must match, or the whole sentence goes to the AI', () => {
  eq(parseSentence('add a cube and make it red'), [{ op: 'add', shape: 'cube', color: 'default', count: 1 }, { op: 'color', target: 'it', color: 'red' }]);
  eq(parseSentence('um can you add a ball please').length, 1);
  eq(parseSentence('add a cube and put it on top of the cylinder').length, 2); // both clauses are rules now
  eq(parseSentence('add a cube and make it look shiny'), null); // one unknown clause: never half-run
  eq(parseSentence('line up three cubes in a row'), null);
  eq(parseSentence("what's the weather?"), null);
  eq(parseSentence(''), null);
});

test('parseTarget: it, ids, shapes with colors', () => {
  eq(parseTarget(''), 'it');
  eq(parseTarget('this'), 'it');
  eq(parseTarget('cube 3'), 'cube-3');
  eq(parseTarget('red heart'), 'red heart');
  eq(parseTarget('biggest sphere'), null);
});

test('answerQuestion: counts, selection, scene, colors (no AI)', () => {
  const list = [so('cube-1', 'cube', '#e53935'), so('cube-2', 'cube'), so('heart-1', 'heart', '#8e24aa')];
  eq(answerQuestion('how many cubes are there?', list, null), 'There are 2 cubes.');
  eq(answerQuestion('How many red cubes?', list, null), 'There is 1 red cube.');
  eq(answerQuestion('how many spheres', list, null), 'There are no spheres.');
  eq(answerQuestion('how many objects are there', list, null), 'There are 3 objects.');
  eq(answerQuestion("what's selected?", list, 'heart-1'), 'Selected: purple heart (heart-1).');
  eq(answerQuestion('what is selected', list, null), 'Nothing is selected.');
  eq(answerQuestion("what's in the scene?", list, null), '3 objects: 2 cubes, 1 heart.');
  eq(answerQuestion("what's in the scene?", [], null), 'The scene is empty.');
  eq(answerQuestion('what color is the heart', list, null), 'heart-1 is purple.');
  eq(answerQuestion('what color is the cube', list, null), 'There are 2 cubes: cube-1 is red, cube-2 is blue.');
  eq(answerQuestion("what's the weather?", list, null), null);
  eq(answerQuestion('add a cube', list, null), null);
});

// ---------- Chat / voice: one undo step per sentence ----------

test('history batch: one sentence = one undo step, undone in reverse order', () => {
  const h = new History();
  const log = [];
  const events = [];
  h.onChange((e) => events.push(e.kind));
  h.beginBatch('add a cube and make it red', 'ai');
  h.execute(cmd(log, 'a'));
  h.execute(cmd(log, 'b'));
  eq(events, []); // nothing announced until the sentence is done
  const c = h.endBatch();
  assert(c instanceof CompositeCommand);
  eq(h.undoStack.length, 1);
  eq(c.label, 'add a cube and make it red');
  eq(c.source, 'ai');
  h.undo();
  eq(log, ['do a', 'do b', 'undo b', 'undo a']);
  h.redo();
  eq(log.slice(-2), ['do a', 'do b']);
  eq(events, ['execute', 'undo', 'redo']);
});

test('history batch: an empty batch leaves no entry; undo closes an open batch first', () => {
  const h = new History();
  h.beginBatch('nothing', 'ai');
  eq(h.endBatch(), null);
  eq(h.undoStack.length, 0);
  const log = [];
  h.beginBatch('one', 'ai');
  h.execute(cmd(log, 'a'));
  h.undo();
  eq(log, ['do a', 'undo a']);
  eq(h.batch, null);
});

// ---------- Gestures: features, store, recorder ----------

// A made-up hand: 21 points around the wrist (cx, cy), size s. Right hands are mirrored.
const BASE = Array.from({ length: 21 }, (_, i) =>
  i === 0 ? [0, 0] : [((i - 1) % 4) * 0.12 - 0.2 + Math.floor((i - 1) / 4) * 0.05, -0.3 - Math.floor((i - 1) / 4) * 0.18],
);
function makeHand(label, cx, cy, s = 0.1, wiggle = 0, seed = 0) {
  const flip = label === 'Right' ? -1 : 1;
  return {
    label,
    points: BASE.map(([dx, dy], i) => ({
      x: cx + flip * dx * s + wiggle * Math.sin(i * 7 + seed),
      y: cy + dy * s + wiggle * Math.cos(i * 3 + seed),
    })),
  };
}
const twoHands = (dx = 0, dy = 0, s = 0.1, gap = 0.2) => [
  makeHand('Left', 0.4 + dx, 0.6 + dy, s),
  makeHand('Right', 0.4 + gap + dx, 0.6 + dy, s),
];
const sameNums = (a, b) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 1e-9);

test('poseFeatures: 84 numbers for two hands, 42 for one', () => {
  eq(poseFeatures(twoHands()).length, 84);
  eq(poseFeatures([makeHand('Left', 0.5, 0.5)]).length, 42);
});

test('poseFeatures: unchanged when hands move across the screen', () => {
  assert(sameNums(poseFeatures(twoHands()), poseFeatures(twoHands(0.25, -0.2))));
});

test('poseFeatures: unchanged when hands are closer or farther (uniform scale)', () => {
  // scale everything (hand size AND the gap between hands) by 1.8
  assert(sameNums(poseFeatures(twoHands(0, 0, 0.1, 0.2)), poseFeatures(twoHands(0, 0, 0.18, 0.36))));
});

test('poseFeatures: hand order is stable (Left first, whatever order MediaPipe gives)', () => {
  const [l, r] = twoHands();
  assert(sameNums(poseFeatures([l, r]), poseFeatures([r, l])));
});

test('poseDistance: 0 for the same pose, Infinity for different hand counts', () => {
  const f = poseFeatures(twoHands());
  eq(poseDistance(f, f), 0);
  eq(poseDistance(f, poseFeatures([makeHand('Left', 0.5, 0.5)])), Infinity);
});

test('handSpeed and handSpread', () => {
  const a = twoHands();
  const b = twoHands(0.1); // moved by 0.1 in 100 ms
  assert(handSpeed(a, b, 100) > 5, 'moving hands are fast');
  eq(handSpeed(a, a, 100), 0);
  assert(handSpread(twoHands(0, 0, 0.1, 0.4)) > handSpread(twoHands()), 'farther apart = bigger spread');
});

test('FrameDebouncer: enter and exit require consecutive frames', () => {
  const debouncer = new FrameDebouncer({ enterFrames: 2, exitFrames: 3 });
  eq(debouncer.update('cube'), null);
  eq(debouncer.update('cube'), 'cube');
  eq(debouncer.update(null), 'cube');
  eq(debouncer.update(null), 'cube');
  eq(debouncer.update(null), null);
});

test('FrameDebouncer: a changed candidate changes only after debounce', () => {
  const debouncer = new FrameDebouncer({ enterFrames: 2, exitFrames: 2 });
  debouncer.update('cube');
  eq(debouncer.update('cube'), 'cube');
  eq(debouncer.update('sphere'), 'cube');
  eq(debouncer.update('sphere'), 'sphere');
});

test('One Euro filter: steady jitter is reduced', () => {
  const filter = new OneEuroFilter({ minCutoff: 0.5, beta: 0.05 });
  let rawError = 0;
  let filteredError = 0;
  let filtered = 0;
  for (let i = 0; i < 60; i++) {
    const raw = (i % 2 ? 0.08 : -0.08);
    filtered = filter.filter(raw, i * 16.667);
    rawError += Math.abs(raw);
    filteredError += Math.abs(filtered);
  }
  assert(filteredError < rawError * 0.5, 'filtered signal should have much less jitter');
});

test('One Euro filter: movement step responds quickly', () => {
  const filter = new OneEuroFilter({ minCutoff: 1.2, beta: 0.35 });
  filter.filter(0, 0);
  let value = 0;
  for (let i = 1; i <= 12; i++) value = filter.filter(1, i * 16.667);
  assert(value > 0.8, 'a fast step should be mostly followed within 200 ms');
});

test('hand landmark smoother: each hand and reset stay independent', () => {
  const smoother = new HandLandmarkSmoother({ minCutoff: 1.2, beta: 0.12, dCutoff: 1 });
  const first = smoother.filter([makeHand('Left', 0.5, 0.5)], 0);
  const second = smoother.filter([makeHand('Left', 0.55, 0.5)], 16);
  assert(second[0].points.length === 21);
  assert(first[0].points[0].x !== second[0].points[0].x);
  smoother.reset();
  const reset = smoother.filter([makeHand('Left', 0.5, 0.5)], 32);
  eq(reset[0].points[0].x, 0.5);
});

function semanticHand(kind) {
  const points = Array.from({ length: 21 }, () => ({ x: 0, y: 0 }));
  points[0] = { x: 0, y: 0 };
  points[2] = { x: 0.5, y: 0.5 };
  points[5] = { x: 0, y: 1 };
  points[9] = { x: 0, y: 1 };
  points[13] = { x: 0.4, y: 1 };
  points[17] = { x: -0.4, y: 1 };
  const fingers = [[8, 5], [12, 9], [16, 13], [20, 17]];
  const pips = { 8: 6, 12: 10, 16: 14, 20: 18 };
  for (const [tip, mcp] of fingers) {
    const extended = kind === 'open' || (kind === 'pinch' && tip === 8) || (kind === 'pointing' && tip === 8);
    points[pips[tip]] = extended
      ? { x: points[mcp].x, y: 1.2 }
        : { x: points[mcp].x, y: 1.05 };
    points[tip] = extended
      ? { x: points[mcp].x, y: 2 }
        : { x: points[mcp].x, y: 1.25 };
  }
  if (kind === 'pinch') points[5] = { x: 0.7, y: 1.1 };
  points[4] = kind === 'pinch' ? { x: 0.1, y: 1.1 } : { x: 0.5, y: 1 };
  points[8] = kind === 'pinch' ? { x: 0.05, y: 1.1 } : points[8];
  return { label: 'Right', points };
}

test('semantic poses: pinch, open, fist, and pointing use normalized landmarks', () => {
  const settings = { pinchEnter: 0.2, pinchExit: 0.3, fingerExtended: 0.75, fingerCurled: 0.55 };
  const pinch = classifyHandPose(semanticHand('pinch'), settings);
  const open = classifyHandPose(semanticHand('open'), settings);
  const fist = classifyHandPose(semanticHand('fist'), settings);
  const pointing = classifyHandPose(semanticHand('pointing'), settings);
  assert(pinch.pinch && pinch.pinchDistance < 0.3, 'thumb-index pinch should activate');
  assert(open.open, 'flat open hand should activate');
  assert(fist.fist, 'closed fingers should activate');
  assert(pointing.pointing, 'index-only pointing should activate');
});

test('semantic poses: two-hand pinch requires both hands', () => {
  const settings = { pinchEnter: 0.2, pinchExit: 0.3, fingerExtended: 0.75, fingerCurled: 0.55 };
  const left = { ...semanticHand('pinch'), label: 'Left' };
  const right = semanticHand('pinch');
  assert(classifyHands([left, right], settings).twoHandPinch);
  assert(!classifyHands([left, semanticHand('open')], settings).twoHandPinch);
});

test('semantic poses: two-hand pinch accepts slightly wider finger spacing', () => {
  const settings = { pinchEnter: 0.2, pinchExit: 0.3, twoHandPinchExit: 0.45, pinchIndexMin: 0.3, fingerExtended: 0.75, fingerCurled: 0.55 };
  const left = { ...semanticHand('pinch'), label: 'Left' };
  const right = { ...semanticHand('pinch'), label: 'Right' };
  left.points[4] = { x: 0.1, y: 1.35 };
  right.points[4] = { x: 0.1, y: 1.35 };
  assert(classifyHands([left, right], settings).twoHandPinch);
});

test('semantic poses: rotating a fist in the image keeps fist classification', () => {
  const settings = { pinchEnter: 0.2, pinchExit: 0.3, fingerExtended: 0.75, fingerCurled: 0.55 };
  const hand = semanticHand('fist');
  const rotated = {
    ...hand,
    points: hand.points.map((point) => ({ x: -point.y, y: point.x, z: point.z })),
  };
  assert(classifyHandPose(hand, settings).fist);
  assert(classifyHandPose(rotated, settings).fist);
  assert(!classifyHandPose(rotated, settings).pinch);
});

test('semantic poses: different one-hand signals are marked mixed', () => {
  const settings = { pinchEnter: 0.2, pinchExit: 0.3, fingerExtended: 0.75, fingerCurled: 0.55 };
  const left = { ...semanticHand('pointing'), label: 'Left' };
  const right = { ...semanticHand('fist'), label: 'Right' };
  const result = classifyHands([left, right], settings);
  assert(result.mixed, 'conflicting patterns should not become one gesture');
  assert(result.conflict?.type === 'mixed');
});

test('semantic poses: fist plus open is the dedicated orbit-swipe combo', () => {
  const settings = { pinchEnter: 0.2, pinchExit: 0.3, fingerExtended: 0.75, fingerCurled: 0.55 };
  const left = { ...semanticHand('fist'), label: 'Left' };
  const right = { ...semanticHand('open'), label: 'Right' };
  const result = classifyHands([left, right], settings);
  assert(result.orbitSwipe);
  assert(result.mixed);
});

test('semantic poses: open is never classified as fist', () => {
  const settings = { pinchEnter: 0.2, pinchExit: 0.3, fingerExtended: 0.75, fingerCurled: 0.55 };
  const open = classifyHandPose(semanticHand('open'), settings);
  assert(open.open && !open.fist && open.pattern === 'open');
});

test('semantic poses: open/fist pair is visibly mixed', () => {
  const settings = { pinchEnter: 0.2, pinchExit: 0.3, fingerExtended: 0.75, fingerCurled: 0.55 };
  const left = { ...semanticHand('open'), label: 'Left' };
  const right = { ...semanticHand('fist'), label: 'Right' };
  const result = classifyHands([left, right], settings);
  assert(result.mixed);
  assert(result.conflict.message.includes('open'));
  assert(result.conflict.message.includes('fist'));
});

test('semantic poses: left/right labels are included in mixed messages', () => {
  const settings = { pinchEnter: 0.2, pinchExit: 0.3, fingerExtended: 0.75, fingerCurled: 0.55 };
  const left = { ...semanticHand('open'), label: 'Left' };
  const right = { ...semanticHand('fist'), label: 'Right' };
  const message = classifyHands([left, right], settings).conflict.message;
  assert(message.startsWith('Left:'));
  assert(message.includes('/ Right:'));
});

test('handedness mapping: camera label swap is explicit and reversible', () => {
  eq(mapHandednessLabel('Left', true), 'Right');
  eq(mapHandednessLabel('Right', true), 'Left');
  eq(mapHandednessLabel('Left', false), 'Left');
  eq(mapHandednessLabel('Right', false), 'Right');
});

test('gesture transform helpers: pinch movement is relative and scale is bounded', () => {
  const before = { position: [1, 2, 3], rotation: [0, 0, 0], scale: [1, 1, 1] };
  const moved = movedTransform(before, { x: 0.4, y: 0.5 }, { x: 0.5, y: 0.3 }, 5);
  eq(moved.position, [1.5, 2, 2]);
  eq(before.position, [1, 2, 3]);
  eq(scaledTransform(before, 2).scale, [2, 2, 2]);
  eq(scaledTransform(before, 100).scale, [5, 5, 5]);
});

test('open-palm swipe direction: right-to-left orbits to the right', () => {
  assert(orbitSwipeDegrees(0.7, 0.3, 240) > 0);
  assert(orbitSwipeDegrees(0.3, 0.7, 240) < 0);
});

test('palmCenter tracks the open hand independently of wrist position', () => {
  const points = Array.from({ length: 21 }, () => ({ x: 0, y: 0 }));
  points[0] = { x: 0.2, y: 0.5 };
  points[5] = { x: 0.4, y: 0.4 };
  points[9] = { x: 0.5, y: 0.4 };
  points[13] = { x: 0.6, y: 0.4 };
  points[17] = { x: 0.7, y: 0.4 };
  const center = palmCenter({ points });
  assert(near(center.x, 0.48) && near(center.y, 0.42));
});

test('store: export/import round-trips the same data', () => {
  const data = emptyData();
  data.settings.threshold = 0.42;
  data.poses.cube = [{ hands: 2, frames: [poseFeatures(twoHands())], recordedAt: '2026-11-02T22:40:00Z' }];
  data.motions.zoomIn = { rawFrames: [], trim: [0.2, 1.1], template: { hands: 2, duration: 0.9, delta: { x: 0, spread: 1 }, frames: [[0, 1], [1, 2]] } };
  eq(parseGestures(JSON.stringify(data)), data);
});

test('store: import rejects bad files', () => {
  const bad = (obj, what) => {
    let threw = false;
    try {
      parseGestures(typeof obj === 'string' ? obj : JSON.stringify(obj));
    } catch {
      threw = true;
    }
    assert(threw, `accepted ${what}`);
  };
  bad('not json', 'non-JSON');
  bad({ version: 2 }, 'wrong version');
  bad({ version: 1, poses: { pyramid: [] } }, 'unknown shape');
  bad({ version: 1, poses: { cube: [{ hands: 2, frames: [[1, 2, 3]] }] } }, 'wrong frame length');
  bad({ version: 1, motions: { jump: {} } }, 'unknown motion');
});

const frames = (fn, n = 60) => Array.from({ length: n }, (_, i) => ({ t: i / 30, hands: fn(i) }));

test('checkPose: a still two-hand pose passes and keeps 10 frames', () => {
  const r = checkPose(frames((i) => [makeHand('Left', 0.4, 0.6, 0.1, 0.001, i), makeHand('Right', 0.6, 0.6, 0.1, 0.001, i)]));
  assert(r.ok, r.reasons.join());
  eq(r.hands, 2);
  eq(r.sample.frames.length, 10);
  eq(r.sample.frames[0].length, 84);
});

test('checkPose: fails when a hand is missing too often', () => {
  const r = checkPose(frames((i) => (i % 3 === 0 ? twoHands().slice(0, 1) : twoHands())));
  assert(!r.ok && r.reasons[0].includes('Both hands'), r.reasons.join());
});

test('checkPose: fails when the hands move', () => {
  const r = checkPose(frames((i) => [makeHand('Left', 0.4, 0.6, 0.1, 0.03, i), makeHand('Right', 0.6, 0.6, 0.1, 0.03, i * 2)]));
  assert(!r.ok && r.reasons.some((x) => x.includes('moved')), r.reasons.join());
});

test('checkPose: fails when the hands slide across the screen (same shape)', () => {
  const r = checkPose(frames((i) => twoHands(0.15 * Math.sin(i / 4))));
  assert(!r.ok && r.reasons.some((x) => x.includes('moved')), r.reasons.join());
});

test('checkPose: no hands at all', () => {
  const r = checkPose(frames(() => []));
  assert(!r.ok && r.sample === null);
});

// ---------- Gestures: pose matching ----------

// two different made-up poses: "open" fingers vs the base hand
const openHand = (label, cx, cy) => {
  const h = makeHand(label, cx, cy);
  h.points = h.points.map((p, i) => ({ x: p.x + (i % 4) * 0.01 * (label === 'Right' ? -1 : 1), y: p.y - (i % 3) * 0.01 }));
  return h;
};
const poseA = poseFeatures(twoHands());
const poseB = poseFeatures([openHand('Left', 0.4, 0.6), openHand('Right', 0.6, 0.6)]);
const POSES = { cube: [{ hands: 2, frames: [poseA] }], cone: [{ hands: 2, frames: [poseB] }], rod: [{ hands: 1, frames: [poseFeatures([makeHand('Left', 0.5, 0.5)])] }] };

test('distancesPerShape: nearest sample per shape, other hand counts ignored', () => {
  const d = distancesPerShape(poseA, 2, POSES);
  eq(d.cube, 0);
  assert(d.cone > 0 && Number.isFinite(d.cone));
  eq(d.rod, Infinity);
  eq(d.heart, Infinity);
});

test('pickBest: needs the threshold AND a 20% margin over the second best', () => {
  eq(pickBest({ cube: 0.1, cone: 0.5 }, 0.35).key, 'cube');
  eq(pickBest({ cube: 0.4, cone: 0.9 }, 0.35).key, null); // over the threshold
  eq(pickBest({ cube: 0.3, cone: 0.33 }, 0.35).key, null); // too close to the runner-up
  eq(pickBest({ cube: 0.3, cone: Infinity }, 0.35).key, 'cube');
  eq(pickBest({}, 0.35).key, null);
});

test('nearestOtherShape: finds the shape a new sample looks like', () => {
  const r = nearestOtherShape({ hands: 2, frames: [poseA] }, POSES, 'heart');
  eq(r.shape, 'cube');
  eq(r.distance, 0);
  eq(nearestOtherShape({ hands: 2, frames: [poseA] }, POSES, 'cube').shape, 'cone');
});

test('HoldTrigger: fires after the hold, then waits for cooldown and a pose change', () => {
  const t = new HoldTrigger();
  const opts = { holdMs: 600, cooldownMs: 1500 };
  eq(t.update('cube', 0, opts).fired, null);
  assert(near(t.update('cube', 300, opts).progress, 0.5));
  eq(t.update('cube', 600, opts).fired, 'cube');
  eq(t.update('cube', 3000, opts).fired, null, 'same pose still held: no repeat');
  eq(t.update(null, 3100, opts).fired, null); // hands leave the pose
  eq(t.update('cube', 3200, opts).fired, null);
  eq(t.update('cube', 3800, opts).fired, 'cube'); // held again for 600 ms
});

test('HoldTrigger: cooldown blocks a different pose too', () => {
  const t = new HoldTrigger();
  const opts = { holdMs: 0, cooldownMs: 1500 };
  eq(t.update('cube', 0, opts).fired, 'cube');
  eq(t.update('cone', 500, opts).fired, null);
  eq(t.update('cone', 1600, opts).fired, 'cone');
});

// ---------- Gestures: motions ----------

// A recording: still for `pre` s, then the hands move apart (or together / sideways) for 1 s, then still.
// gap/x are functions of motion progress p in 0..1.
function recording({ pre = 0.8, post = 0.8, gap = () => 0.2, x = () => 0.5, fps = 30, dur = 1 } = {}) {
  const out = [];
  const total = pre + dur + post;
  for (let i = 0; i <= total * fps; i++) {
    const t = i / fps;
    const p = Math.min(1, Math.max(0, (t - pre) / dur));
    const g = gap(p);
    const cx = x(p);
    out.push({ t, hands: [makeHand('Left', cx - g / 2, 0.6), makeHand('Right', cx + g / 2, 0.6)] });
  }
  return out;
}
const apart = recording({ gap: (p) => 0.15 + 0.35 * p });
const together = recording({ gap: (p) => 0.5 - 0.35 * p });
const sweepLeft = recording({ x: (p) => 0.7 - 0.4 * p });

test('dtw: identical sequences have distance 0', () => {
  const seq = [[0, 0, 1], [1, 0, 2], [2, 1, 3]];
  eq(dtw(seq, seq), 0);
});

test('dtw: a slower version of the same movement is closer than a different movement', () => {
  const ramp = (n, k = 1) => Array.from({ length: n }, (_, i) => [((i / (n - 1)) * 3) * k, 0, 0]);
  assert(dtw(ramp(32), ramp(20)) < dtw(ramp(32), ramp(32, -1)));
});

test('resample: fixed length, keeps the ends', () => {
  const r = resample([{ t: 0, v: [0] }, { t: 1, v: [10] }, { t: 3, v: [30] }], 7);
  eq(r.length, 7);
  eq(r[0], [0]);
  eq(r[6], [30]);
  assert(near(r[3][0], 15));
});

test('autoTrim: cuts the still parts before and after the motion', () => {
  const [a, b] = autoTrim(apart, 'zoomIn');
  assert(a > 0.5 && a < 0.9, `start ${a}`);
  assert(b > 1.7 && b < 2.1, `end ${b}`);
});

test('autoTrim: one glitchy frame does not pull the trim onto it', () => {
  const glitchy = apart.map((f, i) => (i === 65 ? { t: f.t, hands: twoHands(0.3) } : f)); // one jumpy frame at 2.17 s
  const [a, b] = autoTrim(glitchy, 'zoomIn');
  assert(a > 0.5 && a < 0.9 && b > 1.7 && b < 2.1, `${a}-${b}`);
});

test('buildTemplate: fixed length, records the direction of the motion', () => {
  const tpl = buildTemplate(apart, autoTrim(apart));
  eq(tpl.hands, 2);
  eq(tpl.frames.length, TEMPLATE_LEN);
  assert(tpl.delta.spread > 1, 'spread grows when hands move apart');
  const orbit = buildTemplate(sweepLeft, autoTrim(sweepLeft, 'orbit'));
  assert(orbit.delta.x < 0 && orbit.mirrored.length === TEMPLATE_LEN, 'sweep left = negative x');
});

test('MotionWatcher: matches zoom in vs zoom out, and orbit in both directions', () => {
  const templates = {
    zoomIn: buildTemplate(apart, autoTrim(apart)),
    zoomOut: buildTemplate(together, autoTrim(together)),
    orbit: buildTemplate(sweepLeft, autoTrim(sweepLeft, 'orbit')),
  };
  const play = (rec) => {
    const w = new MotionWatcher();
    // live: a bit faster than recorded, ends right after the motion
    rec.filter((f) => f.t <= 1.9).forEach((f) => w.push(f.hands, f.t * 900));
    return w.match(templates, 0.35);
  };
  eq(play(recording({ gap: (p) => 0.18 + 0.3 * p })).key, 'zoomIn');
  eq(play(recording({ gap: (p) => 0.48 - 0.3 * p })).key, 'zoomOut');
  const left = play(recording({ x: (p) => 0.65 - 0.35 * p }));
  eq([left.key, left.dirs.orbit], ['orbit', -1]);
  const right = play(recording({ x: (p) => 0.35 + 0.35 * p }));
  eq([right.key, right.dirs.orbit], ['orbit', 1]);
  eq(play(recording({})).key, null); // no movement: nothing
});

test('MotionWatcher: one right hand recorded sweeping left also matches sweeping right', () => {
  const oneHand = (x) => {
    const out = [];
    for (let i = 0; i <= 78; i++) {
      const t = i / 30;
      const p = Math.min(1, Math.max(0, (t - 0.8) / 1));
      out.push({ t, hands: [makeHand('Right', x(p), 0.6)] });
    }
    return out;
  };
  const rec = oneHand((p) => 0.7 - 0.4 * p);
  const templates = { orbit: buildTemplate(rec, autoTrim(rec, 'orbit')) };
  const play = (r) => {
    const w = new MotionWatcher();
    r.filter((f) => f.t <= 1.9).forEach((f) => w.push(f.hands, f.t * 1000));
    return w.match(templates, 0.35);
  };
  const right = play(oneHand((p) => 0.3 + 0.4 * p));
  eq([right.key, right.dirs.orbit], ['orbit', 1]);
  const left = play(oneHand((p) => 0.7 - 0.4 * p));
  eq([left.key, left.dirs.orbit], ['orbit', -1]);
});

// ---------- AI assistant: scene snapshot, validation ----------

const obj = (id, shape, color, position = [0, 0.5, 0], scale = [1, 1, 1]) => ({ id, shape, position, rotation: [0, 0, 0], scale, color });

test('describeScene: lines, counts, selection', () => {
  const text = describeScene(
    [obj('cube-1', 'cube', '#e53935'), obj('sphere-1', 'sphere', '#1e88e5', [1.5, 0.5, 0]), obj('cube-2', 'cube', '#e53935', [3, 0.5, 0])],
    'cube-1',
  );
  eq(text.split('\n'), [
    'Scene: 3 objects. Selected: cube-1.',
    '- cube-1: cube, red, at (0, 0.5, 0), size 1',
    '- sphere-1: sphere, blue, at (1.5, 0.5, 0), size 1',
    '- cube-2: cube, red, at (3, 0.5, 0), size 1',
    'Counts: cube 2, sphere 1.',
  ]);
});

test('describeScene: rounds to 1 decimal, size = average scale, no -0', () => {
  const line = describeScene([obj('heart-1', 'heart', '#8e24aa', [-1.4567, 0.5049, -0.01], [1.2, 1.25, 1.15])], null).split('\n')[1];
  eq(line, '- heart-1: heart, purple, at (-1.5, 0.5, 0), size 1.2');
});

test('describeScene: empty scene', () => {
  eq(describeScene([], null), 'Scene: 0 objects. Selected: none.\nCounts: none.');
});

test('describeScene: lists at most 40 objects, counts all of them', () => {
  const many = Array.from({ length: 52 }, (_, i) => obj(`cube-${i + 1}`, 'cube', '#ffffff'));
  const lines = describeScene(many, null).split('\n');
  eq(lines.length, 1 + MAX_LISTED + 1 + 1);
  eq(lines.at(-2), '...and 12 more');
  eq(lines.at(-1), 'Counts: cube 52.');
});

test('colorWord: palette names, anything else is custom', () => {
  eq(colorWord('#E53935'), 'red');
  eq(colorWord('#212121'), 'black');
  eq(colorWord('#123456'), 'custom');
});

test('prompt: starts with /no_think, scene + command last, schema allows every op', () => {
  assert(SYSTEM_PROMPT.startsWith('/no_think'));
  const msgs = buildMessages('Scene: 0 objects. Selected: none.\nCounts: none.', 'add a cube');
  eq(msgs[0].role, 'system');
  assert(msgs.at(-1).content.endsWith('Command: add a cube'));
  eq(REPLY_SCHEMA.properties.actions.items.properties.op.enum, OPS);
  // the examples are valid JSON and pass validation without dropping anything
  msgs.filter((m) => m.role === 'assistant').forEach((m) => eq(validateActions(parseReply(m.content).actions).dropped, 0));
});

test('bridge/schema.json is the same schema the editor uses', () => {
  assert(BRIDGE_SCHEMA, 'could not load bridge/schema.json');
  eq(BRIDGE_SCHEMA, REPLY_SCHEMA);
});

test('parseReply: plain JSON, a leftover <think> block, text around it, an object', () => {
  eq(parseReply('{"reply":"Hi","actions":[]}'), { reply: 'Hi', actions: [] });
  eq(parseReply('<think>hmm</think>\n{"reply":"Ok","actions":[]}').reply, 'Ok');
  eq(parseReply('Sure! {"reply":"Ok","actions":[{"op":"add"}]} done').actions.length, 1);
  eq(parseReply({ reply: 'Hi', actions: [{ op: 'undo' }] }), { reply: 'Hi', actions: [{ op: 'undo' }] });
});

test('parseReply: garbage throws UnreadableReply', () => {
  let err = null;
  try {
    parseReply('I think you want a cube');
  } catch (e) {
    err = e;
  }
  assert(err instanceof UnreadableReply, 'should throw');
  eq(err.message, 'AI gave an unreadable answer, try again.');
});

test('validateActions: add - bad shape and unknown op dropped, colors mapped', () => {
  const r = validateActions([
    { op: 'add', shape: 'cube', color: 'red', count: 1 },
    { op: 'add', shape: 'banana', color: 'purple', count: 1 },
    { op: 'fly', target: 'cube-1' },
    { op: 'add', shape: 'sphere', color: 'default', count: 2 },
  ]);
  eq(r.dropped, 2);
  eq(r.actions, [
    { op: 'add', shape: 'cube', color: '#e53935', colorName: 'red', count: 1 },
    { op: 'add', shape: 'sphere', color: undefined, colorName: 'default', count: 2 },
  ]);
});

test('validateActions: count clamped to 1-10, at most 10 objects per request', () => {
  eq(validateActions([{ op: 'add', shape: 'cube', color: 'red', count: 50 }]).actions[0].count, 10);
  eq(validateActions([{ op: 'add', shape: 'cube', color: 'red', count: 0 }]).actions[0].count, 1);
  eq(validateActions([{ op: 'add', shape: 'cube', color: 'red', count: 'x' }]).actions[0].count, 1);
  const r = validateActions([
    { op: 'add', shape: 'cube', color: 'red', count: 6 },
    { op: 'add', shape: 'cone', color: 'blue', count: 6 },
    { op: 'add', shape: 'rod', color: 'blue', count: 1 },
  ]);
  eq(r.actions.map((a) => a.count), [6, 4]);
  assert(r.capped, 'capped');
  eq(validateActions(undefined).actions, []);
});

test('validateActions: edits - targets, clamps and directions', () => {
  const r = validateActions([
    { op: 'color', target: 'cube-1', color: 'blue' },
    { op: 'color', target: 'cube-1', color: 'pink' }, // not a palette color
    { op: 'scale', target: 'selected', factor: 50 },
    { op: 'scale', target: 'new:0', size: 0.01 },
    { op: 'rotate', target: 'it', degrees: 90, direction: 'right' },
    { op: 'rotate', target: 'it', degrees: 1000 },
    { op: 'move', target: 'red cube', direction: 'up' },
    { op: 'move', target: 'cube-1', direction: 'sideways' },
    { op: 'move', target: 'cone-1', near: 'cylinder-1', side: 'on_top' },
    { op: 'delete', target: 'all cube' },
    { op: 'select', target: 'none' },
    { op: 'orbit', direction: 'right' },
    { op: 'undo' },
  ]);
  eq(r.dropped, 2);
  eq(r.actions, [
    { op: 'color', target: { ref: 'id', id: 'cube-1' }, color: '#1e88e5', colorName: 'blue' },
    { op: 'scale', target: { ref: 'selected' }, factor: 10 },
    { op: 'scale', target: { ref: 'new', index: 0 }, size: 0.1 },
    { op: 'rotate', target: { ref: 'it' }, degrees: -90 },
    { op: 'rotate', target: { ref: 'it' }, degrees: 360 },
    { op: 'move', target: { ref: 'shape', shape: 'cube', color: 'red' }, direction: 'up', distance: 0.5 },
    { op: 'move', target: { ref: 'id', id: 'cone-1' }, near: { ref: 'id', id: 'cylinder-1' }, side: 'on_top' },
    { op: 'delete', target: { ref: 'all', shape: 'cube' } },
    { op: 'select', target: null },
    { op: 'orbit', degrees: -30 },
    { op: 'undo' },
  ]);
});

test('parseTargetRef: strings -> references', () => {
  eq(parseTargetRef(undefined), { ref: 'it' });
  eq(parseTargetRef('new:2'), { ref: 'new', index: 2 });
  eq(parseTargetRef('heart-3'), { ref: 'id', id: 'heart-3' });
  eq(parseTargetRef('green cone'), { ref: 'shape', shape: 'cone', color: 'green' });
  eq(parseTargetRef('banana-1'), null);
  eq(parseTargetRef('biggest sphere'), null);
});

test('planActions: "add a cube and make it red" colors the new cube', () => {
  const { actions } = validateActions(parseSentence('add a cube and make it red'));
  const { steps, error } = planActions(actions, { objects: [obj('sphere-1', 'sphere', '#1e88e5')], selectedId: 'sphere-1' });
  eq(error, null);
  eq(steps[0].ids, ['new#0']);
  eq(steps[1].id, 'new#0');
});

test('planActions: missing targets stop the whole sentence', () => {
  const empty = { objects: [], selectedId: null };
  eq(planActions(validateActions(parseSentence('make it red')).actions, empty).error, "There's nothing to color yet.");
  const scene = { objects: [obj('cube-1', 'cube', '#e53935')], selectedId: null };
  const r = planActions(validateActions(parseSentence('add a sphere and delete the heart')).actions, scene);
  eq(r.error, "I can't find the heart in the scene.");
  eq(r.steps, []);
  eq(planActions(validateActions(parseSentence('delete all cones')).actions, scene).error, "There's no cone to delete.");
});

test('planActions: select changes "it"; delete all; near targets', () => {
  const scene = { objects: [obj('cube-1', 'cube', '#e53935'), obj('cube-2', 'cube', '#1e88e5'), obj('cylinder-1', 'cylinder', '#ffffff')], selectedId: null };
  const s1 = planActions(validateActions(parseSentence('select the red cube and make it bigger')).actions, scene);
  eq(s1.steps[1].id, 'cube-1');
  const s2 = planActions(validateActions(parseSentence('delete all cubes')).actions, scene);
  eq(s2.steps[0].ids, ['cube-1', 'cube-2']);
  const s3 = planActions(validateActions([{ op: 'add', shape: 'cone', color: 'red', count: 1, near: 'cylinder-1', side: 'on_top' }]).actions, scene);
  eq(s3.steps[0].nearId, 'cylinder-1');
});

test('describeAction: short chat lines', () => {
  const lines = validateActions([
    { op: 'add', shape: 'cube', color: 'red', count: 3 },
    { op: 'rotate', target: 'it', degrees: 90, direction: 'left' },
    { op: 'move', target: 'cube-2', direction: 'up', distance: 1 },
    { op: 'undo' },
  ]).actions.map(describeAction);
  eq(lines, ['Add red cube ×3', 'Rotate it 90° left', 'Move cube-2 up 1', 'Undo']);
});

// ---------- mesh editing (meshMath) ----------

test('falloff: 1 at the dragged point, 0 at and past the radius, smooth in between', () => {
  eq([falloff(0, 1), falloff(1, 1), falloff(2, 1), falloff(0.5, 0)], [1, 0, 0, 0]);
  assert(near(falloff(0.5, 1), 0.5), 'halfway = 0.5');
  assert(falloff(0.25, 1) > falloff(0.5, 1) && falloff(0.5, 1) > falloff(0.75, 1), 'shrinks with distance');
});

test('edgePairs: two triangles sharing an edge give 5 edges, not 6', () => {
  const pairs = edgePairs([0, 1, 2, 2, 1, 3]);
  eq(pairs.length / 2, 5);
  const keys = new Set();
  for (let i = 0; i < pairs.length; i += 2) keys.add(`${pairs[i]}-${pairs[i + 1]}`);
  assert(keys.has('1-2') && keys.size === 5, 'shared edge listed once');
});

test('sameMeshData: null = preset, compares shading and points', () => {
  const a = { positions: [0, 0, 0, 1, 1, 1], shading: 'auto' };
  assert(sameMeshData(null, undefined), 'both preset');
  assert(!sameMeshData(null, a), 'preset vs edited');
  assert(sameMeshData(a, { positions: Float32Array.from(a.positions), shading: 'auto' }), 'array vs Float32Array');
  assert(!sameMeshData(a, { ...a, shading: 'smooth' }), 'shading differs');
  assert(!sameMeshData(a, { ...a, positions: [0, 0, 0, 1, 1, 1.01] }), 'a point moved');
});

test('isMeshData: accepts saved shapes, rejects broken ones', () => {
  assert(isMeshData({ positions: [0, 1, 2], shading: 'flat' }));
  assert(!isMeshData({ positions: [0, 1], shading: 'flat' }), 'not x,y,z triples');
  assert(!isMeshData({ positions: [0, 1, NaN], shading: 'flat' }), 'NaN');
  assert(!isMeshData({ positions: [0, 1, 2], shading: 'shiny' }), 'unknown shading');
  assert(!isMeshData(null));
});

test('describeScene marks reshaped objects with one word, not their points', () => {
  const o = obj('cube-1', 'cube', '#e53935', [0, 0.5, 0], [1, 1, 1]);
  const line = describeScene([{ ...o, mesh: { positions: [0, 0, 0], shading: 'auto' } }], null).split('\n')[1];
  assert(line.startsWith('- cube-1: cube (reshaped), red'), line);
});

test('parser: "move it to the left", "a bit", and placing next to another object', () => {
  eq(clause('move it to the left'), { op: 'move', target: 'it', direction: 'left', distance: 0.5 });
  eq(clause('move the cube a bit to the right'), { op: 'move', target: 'cube', direction: 'right', distance: 0.5 });
  eq(clause('move cube left of the heart'), { op: 'move', target: 'cube', near: 'heart', side: 'left' });
  eq(clause('move it to the right side of the cone'), { op: 'move', target: 'it', near: 'cone', side: 'right' });
  eq(clause('move next to heart on the right'), { op: 'move', target: 'it', near: 'heart', side: 'right' });
  eq(clause('put the cone on top of the cylinder'), { op: 'move', target: 'cone', near: 'cylinder', side: 'on_top' });
  eq(clause('move the sphere behind the cube'), { op: 'move', target: 'sphere', near: 'cube', side: 'behind' });
  eq(parseSentence('ad a cube and make it red and move next to heart on the right').length, 3); // typo "ad"
});

test('parser: "put A cone on ..." is a NEW object; "put THE cone on ..." moves the existing one', () => {
  eq(clause('put a red cone on top of the cylinder'), { op: 'add', shape: 'cone', color: 'red', count: 1, near: 'cylinder', side: 'on_top' });
  eq(clause('place two cubes next to the heart on the left'), { op: 'add', shape: 'cube', color: 'default', count: 2, near: 'heart', side: 'left' });
  eq(clause('add a ball behind the cube'), { op: 'add', shape: 'sphere', color: 'default', count: 1, near: 'cube', side: 'behind' });
  eq(clause('put the red cone on top of the cylinder'), { op: 'move', target: 'red cone', near: 'cylinder', side: 'on_top' });
});

test('asksForNewObjects: only real "add" sentences may let the AI create objects', () => {
  for (const yes of ['add a cube', 'ad a cube', 'put a red cone on top of the cylinder', 'line up three cubes in a row', 'make 3 cones', 'another one', 'duplicate it', 'stack two boxes']) {
    assert(asksForNewObjects(yes), `should allow: ${yes}`);
  }
  for (const no of ['on the left i meant', 'move it to the left', 'no, the other side', 'make it red', 'put it next to the heart', 'make the biggest sphere green']) {
    assert(!asksForNewObjects(no), `should block: ${no}`);
  }
});

// ---------- AI switch: settings + fallback (fake fetch, no AI) ----------

const memStore = (init = {}) => {
  const m = { ...init };
  return { getItem: (k) => m[k] ?? null, setItem: (k, v) => (m[k] = String(v)), m };
};

test('providers: defaults, save + load round trip, broken data ignored', () => {
  const d = loadSettings(memStore());
  eq(d.provider, 'claude-code');
  eq(d.fallback, true);
  eq(d.cfg.ollama, { url: 'http://localhost:11434', model: 'qwen3.5:4b' });
  eq(PROVIDER_IDS, ['claude-code', 'ollama', 'lmstudio']);
  const store = memStore();
  const s = defaultSettings();
  s.provider = 'ollama';
  s.fallback = false;
  s.cfg.lmstudio.model = 'my-model';
  saveSettings(s, store);
  eq(loadSettings(store), s);
  const bad = memStore({ 'demo3d.ai': JSON.stringify({ provider: 'gpt', fallback: 'yes', cfg: { ollama: { url: 'javascript:alert(1)', model: '' } } }) });
  eq(loadSettings(bad), defaultSettings());
  eq(loadSettings(memStore({ 'demo3d.ai': '{not json' })), defaultSettings());
  eq(loadSettings(null), defaultSettings()); // storage blocked
});

/** Fake fetch: `up` = providers that answer; records every URL it was asked for. */
function fakeFetch(up) {
  const calls = [];
  const port = { 8787: 'claude-code', 11434: 'ollama', 1234: 'lmstudio' };
  const fn = async (url, init) => {
    calls.push(url);
    const id = port[new URL(url).port];
    if (!up.includes(id)) throw new TypeError('Failed to fetch');
    const json = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const answer = { reply: `from ${id}`, actions: [] };
    if (url.endsWith('/health')) return json({ ok: true, claude: true });
    if (url.endsWith('/api/tags')) return json({ models: [{ name: 'qwen3.5:4b' }] });
    if (url.endsWith('/v1/models')) return json({ data: [{ id: 'qwen3-4b' }] });
    if (url.endsWith('/ai')) return json(answer);
    if (url.endsWith('/api/chat')) return json({ message: { content: JSON.stringify(answer) } });
    return json({ choices: [{ message: { content: JSON.stringify(answer) } }] });
  };
  return { fn, calls };
}
const REQ = { scene: 'Scene: 0 objects.', text: 'hi', system: 's', examples: [], schema: {} };
const settingsFor = (provider, fallback = true) => ({ ...defaultSettings(), provider, fallback });


test('askWithFallback: the chosen provider answers first', async () => {
  const f = fakeFetch(['claude-code', 'ollama', 'lmstudio']);
  const r = await askWithFallback(settingsFor('ollama'), REQ, f.fn);
  eq([r.provider, r.fellBack, r.result.message ?? null], ['ollama', false, null]);
  eq(f.calls, ['http://localhost:11434/api/chat']);
});

test('askWithFallback: chosen offline -> next one that is up, in order', async () => {
  const f = fakeFetch(['lmstudio']);
  const r = await askWithFallback(settingsFor('claude-code'), REQ, f.fn);
  eq([r.provider, r.fellBack], ['lmstudio', true]);
  eq(f.calls, ['http://localhost:8787/ai', 'http://localhost:11434/api/tags', 'http://localhost:1234/v1/models', 'http://localhost:1234/v1/chat/completions']);
});

test('askWithFallback: fallback off -> only the chosen one, clear offline error', async () => {
  const f = fakeFetch(['ollama']);
  let err = null;
  try {
    await askWithFallback(settingsFor('lmstudio', false), REQ, f.fn);
  } catch (e) {
    err = e;
  }
  eq(err?.kind, 'offline');
  eq(f.calls, ['http://localhost:1234/v1/chat/completions']);
});

test('askWithFallback: Esc (abort) stops at once, no fallback', async () => {
  const f = fakeFetch(['ollama']);
  const ctl = new AbortController();
  ctl.abort();
  let err = null;
  try {
    await askWithFallback(settingsFor('claude-code'), { ...REQ, signal: ctl.signal }, f.fn);
  } catch (e) {
    err = e;
  }
  eq(err?.kind, 'cancelled');
  eq(f.calls, []);
});

test('health: green only when the bridge found claude', async () => {
  const noClaude = async () => new Response(JSON.stringify({ ok: true, claude: false }), { status: 200 });
  eq((await health('claude-code', { url: 'http://localhost:8787' }, noClaude)).ok, false);
  eq((await health('ollama', { url: 'http://localhost:11434' }, fakeFetch(['ollama']).fn)).models, ['qwen3.5:4b']);
});

// ---------- report ----------

await Promise.all(running);
const list = document.getElementById('results');
for (const r of results) {
  const li = document.createElement('li');
  li.className = r.ok ? 'pass' : 'fail';
  li.textContent = r.name;
  if (!r.ok) {
    const pre = document.createElement('pre');
    pre.textContent = r.err.message;
    li.append(pre);
  }
  list.append(li);
}
const failed = results.filter((r) => !r.ok).length;
const summary = document.getElementById('summary');
summary.textContent = failed ? `${failed} of ${results.length} failed` : `All ${results.length} tests passed`;
summary.className = failed ? 'bad' : 'ok';
document.title = failed ? `✗ ${failed} failed` : `✓ ${results.length} passed`;
