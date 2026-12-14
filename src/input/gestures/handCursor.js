// Virtual hand mouse: one hand points, the OTHER hand clicks.
// Works inside the browser app. Never moves the Windows system pointer.
import * as THREE from 'three';
import { camera, renderer } from '../../scene/viewport.js';
import * as objects from '../../scene/objects.js';
import * as selection from '../../scene/selection.js';
import { dispatch } from '../../intents/dispatcher.js';
import { isActive as isEditing } from '../../scene/editMode.js';
import { onCameraStop } from '../camera.js';

const KEY = 'demo3d.handCursor.v1'; // reuse earlier Move/Select examples
const MAX_EXAMPLES = 12;
const MATCH_THRESHOLD = 0.39;
const MATCH_MARGIN = 0.028;
const STABLE_FRAMES = 3;
const CLICK_COOLDOWN_MS = 550;
const CURSOR_GAIN = 1.65;

// Move: pointing finger. Select: other hand's thumbs-up. Right: other hand's fist.
const patterns = { point: [], select: [], right: [] };
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const TARGETS = [
  'button:not(:disabled)',
  'a[href]',
  'input:not(:disabled):not([type="hidden"])',
  'select:not(:disabled)',
  'textarea:not(:disabled)',
  '[role="button"]:not([aria-disabled="true"])',
  'label[for]'
].join(', ');

let cursor = null;
let hovered = null;
let pointerHand = null; // 'Left' or 'Right' (never the hand used to click)
let pointerFrames = 0;
let missingFrames = 0;
let cursorXY = null;
let latestHands = [];
let controlling = false;
let clickCandidate = null;
let clickFrames = 0;
let clickReady = false;
let lastClick = -Infinity;

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** Palm-scale normalized 3D landmark vector, mirrored for anatomical handedness. */
function features(hand) {
  if (!hand || !Array.isArray(hand.points) || hand.points.length !== 21) return null;
  const p = hand.points;
  if (p.some((v) => !Number.isFinite(v.x) || !Number.isFinite(v.y))) return null;
  const size = distance(p[0], p[9]);
  if (size < 0.035) return null;
  const flip = hand.label === 'Right' ? -1 : 1;
  return p.flatMap((v) => [
    flip * (v.x - p[0].x) / size,
    (v.y - p[0].y) / size,
    ((v.z ?? 0) - (p[0].z ?? 0)) / size * 0.45,
  ]);
}

/** Weigh thumb landmarks heavily so thumb-open and fist are distinct. */
function error(a, b) {
  if (!a || !b || a.length !== b.length) return Infinity;
  let sum = 0, weightSum = 0;
  for (let i = 0; i < a.length; i += 3) {
    const landmark = i / 3;
    const weight = landmark === 4 ? 8 : landmark === 3 ? 5 : landmark === 2 ? 3 : landmark === 8 ? 2 : 1;
    sum += weight * Math.hypot(a[i] - b[i], a[i + 1] - b[i + 1], a[i + 2] - b[i + 2]);
    weightSum += weight;
  }
  return sum / weightSum;
}

function classify(hand) {
  const f = features(hand);
  if (!f) return null;
  const scores = Object.entries(patterns).map(([type, samples]) => ({
    type,
    score: Math.min(Infinity, ...samples.map((sample) => error(f, sample))),
  })).sort((a, b) => a.score - b.score);
  if (!scores.length || scores[0].score > MATCH_THRESHOLD) return null;
  if (scores[1] && scores[1].score - scores[0].score < MATCH_MARGIN) return null;
  return { hand, type: scores[0].type, score: scores[0].score };
}

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(patterns)); }
  catch (e) { console.warn('Could not save virtual mouse calibration', e); }
}

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    for (const kind of Object.keys(patterns)) {
      if (Array.isArray(saved?.[kind])) {
        patterns[kind] = saved[kind].filter((v) =>
          Array.isArray(v) && v.length === 63 && v.every(Number.isFinite)
        ).slice(-MAX_EXAMPLES);
      }
    }
  } catch (e) { console.warn('Ignoring unreadable virtual mouse calibration', e); }
}

export const counts = () => ({
  point: patterns.point.length,
  select: patterns.select.length,
  right: patterns.right.length,
});
export const isReady = () => patterns.point.length > 0 && patterns.select.length > 0;
export const isControlling = () => controlling;

/** Record ONE hand in camera view at a time; right-click training is optional. */
export function capture(kind) {
  if (!Object.hasOwn(patterns, kind)) return { ok: false, message: 'Unknown pose' };
  if (latestHands.length !== 1) return {
    ok: false,
    message: 'Show exactly ONE hand for recording. Hide the other hand.',
  };
  const pose = features(latestHands[0]);
  if (!pose) return { ok: false, message: 'Keep your hand fully visible and closer to the camera.' };
  patterns[kind].push(pose);
  if (patterns[kind].length > MAX_EXAMPLES) patterns[kind].shift();
  save();
  clearTracking();
  const label = { point: 'Move', select: 'Left click', right: 'Right click' }[kind];
  return { ok: true, message: `${label} sample saved (${patterns[kind].length}).` };
}

export function clearCalibration() {
  for (const kind of Object.keys(patterns)) patterns[kind] = [];
  save();
  clearTracking();
}

function updateHover(next) {
  if (next === hovered) return;
  hovered?.classList.remove('hand-hover');
  hovered = next;
  hovered?.classList.add('hand-hover');
}

function clearTracking() {
  pointerHand = null;
  pointerFrames = 0;
  missingFrames = 0;
  cursorXY = null;
  controlling = false;
  clickCandidate = null;
  clickFrames = 0;
  clickReady = false;
  updateHover(null);
  if (cursor) cursor.hidden = true;
}

/** Fixed overlay on the whole page, not just the 3D workspace. */
export function initHandCursor() {
  cursor = document.createElement('div');
  cursor.className = 'hand-cursor';
  cursor.hidden = true;
  cursor.setAttribute('aria-hidden', 'true');
  document.body.append(cursor);
  load();
  onCameraStop(() => { latestHands = []; clearTracking(); });
}

/** Camera callback: keep the pointer hand separate from the clicking hand. */
export function onFrame(hands, now) {
  latestHands = hands;
  if (!isReady() || document.getElementById('hand-dialog')?.open || isEditing()) {
    clearTracking();
    return;
  }

  const matches = hands.map(classify).filter(Boolean);
  const pointers = matches.filter((m) => m.type === 'point');
  const pointer = pointers.find((m) => m.hand.label === pointerHand)
    ?? pointers.sort((a, b) => a.score - b.score)[0];

  if (!pointer) {
    // Brief webcam detection dropouts shouldn't make the cursor flicker.
    if (++missingFrames > 4) clearTracking();
    return;
  }
  missingFrames = 0;

  if (pointerHand !== pointer.hand.label) {
    pointerHand = pointer.hand.label;
    pointerFrames = 0;
    cursorXY = null;
    clickReady = false; // require a released click hand after switching pointer hands
  }
  if (++pointerFrames < STABLE_FRAMES) return;

  // Only the OTHER hand may click. Never use it to calculate the cursor position.
  const other = matches.find((m) =>
    m.hand !== pointer.hand && m.hand.label !== pointer.hand.label &&
    (m.type === 'select' || m.type === 'right')
  );
  controlling = true;
  // Freeze the cursor immediately while the click hand makes a recognized pose.
  moveCursor(pointer.hand, !!other);
  if (!other) {
    clickReady = true; // allow one click after the click hand is released
    clickCandidate = null;
    clickFrames = 0;
    cursor.classList.remove('selecting', 'right-clicking');
    return;
  }

  if (clickCandidate === other.type) clickFrames++;
  else { clickCandidate = other.type; clickFrames = 1; }
  if (clickFrames < STABLE_FRAMES || !clickReady || now - lastClick < CLICK_COOLDOWN_MS) return;

  clickReady = false; // one action per gesture hold
  lastClick = now;
  cursor.classList.toggle('selecting', other.type === 'select');
  cursor.classList.toggle('right-clicking', other.type === 'right');
  if (other.type === 'select') leftClick();
  else rightClick();
}

/** Cursor follows only the index finger of the pointing hand. */
function moveCursor(hand, frozen = false) {
  if (!frozen || !cursorXY) {
    const p = hand.points;
    const x = p[8].x * 0.55 + p[5].x * 0.45;
    const y = p[8].y * 0.55 + p[5].y * 0.45;
    const targetX = clamp(0.5 + (x - 0.5) * CURSOR_GAIN, 0.01, 0.99);
    const targetY = clamp(0.5 + (y - 0.5) * CURSOR_GAIN, 0.01, 0.99);
    if (!cursorXY) cursorXY = { x: targetX, y: targetY };
    else {
      cursorXY.x += (targetX - cursorXY.x) * 0.38;
      cursorXY.y += (targetY - cursorXY.y) * 0.38;
    }
  }
  const { x: clientX, y: clientY } = screenPosition();
  cursor.hidden = false;
  cursor.style.left = `${clientX}px`;
  cursor.style.top = `${clientY}px`;
  const target = document.elementFromPoint(clientX, clientY)?.closest?.(TARGETS) ?? null;
  updateHover(target);
  cursor.classList.toggle('over-control', !!target);
}

function screenPosition() {
  return {
    x: cursorXY.x * window.innerWidth,
    y: cursorXY.y * window.innerHeight,
  };
}

/** Click real app buttons (including swatches), or ray-select inside Three.js canvas. */
function leftClick() {
  if (!cursorXY) return;
  const { x, y } = screenPosition();
  const atPoint = document.elementFromPoint(x, y);
  const target = atPoint?.closest?.(TARGETS);
  if (target) {
    // HTML button activation invokes the same click handlers as normal mouse use.
    target.click();
    return;
  }
  if (atPoint !== renderer.domElement) return; // do not select through overlays
  const rect = renderer.domElement.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  ndc.set(((x - rect.left) / rect.width) * 2 - 1,
          -((y - rect.top) / rect.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObjects(objects.meshList(), false)[0];
  dispatch({ type: 'select', id: hit?.object?.userData?.id ?? null }, 'gesture');
}

/** Open the editor's existing RMB context menu over the canvas. */
function rightClick() {
  if (!cursorXY) return;
  const { x, y } = screenPosition();
  if (document.elementFromPoint(x, y) !== renderer.domElement) return;
  selection.openContextMenuAt(x, y);
}