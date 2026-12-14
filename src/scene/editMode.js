// Edit mode: reshape ONE object (like Tab in Blender), in one of three ways:
//   points = move the points of its cage, bend = bend it along a line, lattice = a box of handles.
// This file: turning it on / off, drawing the dots and clicking them.
// Dragging is in vertexDrag.js, the bend / lattice settings in deformEdit.js, keys in mouseKeyboard.js.
import * as THREE from 'three';
import { camera, renderer, controls } from './viewport.js';
import * as objects from './objects.js';
import * as selection from './selection.js';
import * as drag from './vertexDrag.js';
import * as deform from './deformEdit.js';
import { dispatch } from '../intents/dispatcher.js';
import { edgePairs, SHADING_LABELS, pointsAt, everySecondRow } from './meshMath.js';

const DOT_COLOR = new THREE.Color(0x2b2b28);
const PICKED_COLOR = new THREE.Color(0xff9800); // same orange as the selection box
const PINNED_COLOR = new THREE.Color(0x1e6fe0);
const PICK_PIXELS = 14; // how close (in screen pixels) a click must be to a dot
const LINE_PIXELS = 10; // ... to the bend line, to add a point there

export const MODES = ['points', 'bend', 'lattice'];
/** What the shape looks like in each mode: up to that step of the deform stack. */
const STAGE = { points: 'cage', bend: 'bend', lattice: 'all' };

/** @type {string | null} the object being edited */
let editingId = null;
/** @type {'points'|'bend'|'lattice'} */
let mode = 'points';
/** numbers of the selected points / handles */
const picked = new Set();
/** pinned cage points (points mode; bend points keep their pins in the settings) */
const pins = new Set();
let soft = false;
let softRadius = 0.6;
let curve = 'smooth';
let connected = true; // soft drag follows the surface
let detail = 'high'; // 'low' = a dot on every second row only
/** @type {boolean[] | null} points with a dot, null = all */
let visible = null;
/** @type {{ cage: THREE.BufferGeometry, points: THREE.Points, wire: THREE.LineSegments, colors: THREE.BufferAttribute } | null} */
let overlay = null;

const listeners = [];
/** Subscribe: fn runs when edit mode turns on / off or its settings change. */
export function onEditModeChange(fn) {
  listeners.push(fn);
}
const emit = () => listeners.forEach((fn) => fn());

export const isActive = () => editingId !== null;
export const editing = () => editingId;
export const pickedCount = () => picked.size;
export const isSoft = () => soft;
export const getSoftRadius = () => softRadius;
export const getMode = () => mode;
export const getCurve = () => curve;
export const isConnected = () => connected;
export const getDetail = () => detail;

/** Soft or hard, for the mode that is on. Points: soft = a round falloff, hard = linear or constant. */
export const getStyle = () => (mode === 'points' ? (curve === 'smooth' || curve === 'sharp' ? 'soft' : 'hard') : deform.current(mode).mode);
const pinnedNow = () => (mode === 'points' ? pins : deform.pinned(mode));

/** Hook up the drag gizmo, clicks, keys and scene changes. */
export function initEditMode() {
  drag.initVertexDrag(() => (editingId ? { id: editingId, mode, picked, pinned: pinnedNow(), soft, radius: softRadius, curve, connected } : null));
  initPicking();

  selection.onSelectionChange(() => {
    if (!editingId) return;
    // selecting something else (click, voice, undo of an add ...) ends edit mode
    if (selection.get() !== editingId || selection.getAll().length !== 1) return exit();
    drag.setGizmoMode(selection.getMode()); // W / E / R also drive the point gizmo
  });

  objects.onObjectsChange((event, id) => {
    if (!editingId) return;
    if (event === 'clear' || (event === 'remove' && id === editingId)) return exit();
    if (event !== 'update' || id !== editingId) return;
    if (drag.isDragging()) syncHandles(); // the spine / box follows the handle being dragged
    else refresh(); // undo, redo, edges, object moved
  });
}

// ---------- on / off ----------

/** Tab: edit the selected object, or leave edit mode. */
export function toggle() {
  if (editingId) return exit();
  const ids = selection.getAll();
  if (ids.length === 1) enter(ids[0]);
}

/** Start editing one object. */
export function enter(id) {
  if (!objects.has(id) || editingId === id) return;
  if (editingId) exit();
  editingId = id;
  picked.clear();
  pins.clear();
  mode = 'points';
  deform.start(id);
  findVisible();
  objects.getCage(id);
  objects.setStage(id, STAGE[mode]);
  selection.setPaused(true); // the object gizmo and object clicks are off while editing points
  drag.setGizmoMode(selection.getMode());
  buildOverlay();
  drag.placeGizmo();
  emit();
}

/** Stop editing. An object that was only looked at goes back to the shared preset. */
export function exit() {
  if (!editingId) return;
  const id = editingId;
  drag.hideGizmo(); // drops a drag that is still running
  editingId = null;
  picked.clear();
  pins.clear();
  removeOverlay();
  objects.setStage(id, 'all');
  objects.releaseCage(id);
  selection.setPaused(false);
  emit();
}

/** Switch between points, bend and lattice (keys 1 / 2 / 3). @param {'points'|'bend'|'lattice'} next */
export function setMode(next) {
  if (!editingId || mode === next) return;
  drag.hideGizmo();
  picked.clear();
  removeOverlay();
  mode = next;
  objects.setStage(editingId, STAGE[mode]);
  buildOverlay();
  emit();
}

// ---------- dots and edges ----------

/**
 * Draw the shape's points as dots and its edges as thin lines, as children of the object
 * (so they follow it). They are see-through ("x-ray"), so back points can be reached too.
 */
function buildOverlay() {
  removeOverlay();
  const cage = objects.getCage(editingId);
  // points: shared with the cage, so when points move, dots and lines move too
  const isPoints = mode === 'points';
  const position = isPoints ? cage.attributes.position : new THREE.BufferAttribute(deform.handles(mode), 3);

  const colors = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
  const dotGeometry = new THREE.BufferGeometry();
  dotGeometry.setAttribute('position', position);
  dotGeometry.setAttribute('color', colors);
  const dotLook = { size: isPoints ? 6 : 11, sizeAttenuation: false, vertexColors: true, depthTest: false, transparent: true };
  const points = new THREE.Points(dotGeometry, new THREE.PointsMaterial(dotLook));

  const lineGeometry = new THREE.BufferGeometry();
  if (isPoints) {
    lineGeometry.setAttribute('position', position);
    lineGeometry.setIndex(edgePairs(cage.index.array));
  } else lineGeometry.setAttribute('position', new THREE.BufferAttribute(deform.lines(mode), 3));
  const lineLook = { color: mode === 'bend' ? 0x1e6fe0 : 0x2b2b28, transparent: true, opacity: mode === 'bend' ? 0.9 : 0.28, depthTest: false };
  const wire = new THREE.LineSegments(lineGeometry, new THREE.LineBasicMaterial(lineLook));

  for (const o of [points, wire]) {
    o.renderOrder = 10; // draw after the objects
    o.frustumCulled = false; // their bounds change while dragging
    o.raycast = () => {}; // never block object picking
    o.geometry.boundingBox = new THREE.Box3(); // empty: the orange selection box only hugs the object
    objects.get(editingId).add(o);
  }
  overlay = { cage, points, wire, colors };
  paintDots();
}

function removeOverlay() {
  if (!overlay) return;
  for (const o of [overlay.points, overlay.wire]) {
    o.removeFromParent();
    o.geometry.dispose();
    /** @type {THREE.Material} */ (o.material).dispose();
  }
  overlay = null;
}

/** Bend / lattice: put the dots and lines where the handles are now. */
function syncHandles() {
  if (mode === 'points' || !overlay) return;
  const { points, wire } = overlay;
  points.geometry.attributes.position.copyArray(deform.handles(mode)).needsUpdate = true;
  const line = deform.lines(mode);
  // the spine's number of pieces can differ after undo / redo, so make it new
  wire.geometry.setAttribute('position', new THREE.BufferAttribute(line, 3));
}

/** Selected dots orange, pinned ones blue, the rest dark. Low detail draws only every second row (and what's selected or pinned). */
function paintDots() {
  const { colors, points } = overlay;
  const pinned = pinnedNow();
  const shown = [];
  for (let i = 0; i < colors.count; i++) {
    const c = picked.has(i) ? PICKED_COLOR : pinned.has(i) ? PINNED_COLOR : DOT_COLOR;
    colors.setXYZ(i, c.r, c.g, c.b);
    if (isShown(i)) shown.push(i);
  }
  colors.needsUpdate = true;
  points.geometry.setIndex(shown);
}

/** Does this point have a dot? */
function isShown(i) {
  return mode !== 'points' || !visible || visible[i] || picked.has(i) || pins.has(i);
}

function findVisible() {
  visible = detail === 'low' && editingId ? everySecondRow(objects.baseCagePositions(editingId)) : null;
}

/** The shape changed from outside (undo, redo, reset, edges, object moved): redraw and re-centre. */
function refresh() {
  const cage = objects.getCage(editingId);
  const count = mode === 'points' ? cage.attributes.position.count : deform.handles(mode).length / 3;
  if (cage !== overlay?.cage || count !== overlay.colors.count) {
    // the cage was replaced (e.g. undo back to the plain preset), or handles were added: draw the dots again
    if (overlay && count !== overlay.colors.count) picked.clear();
    buildOverlay();
  } else {
    syncHandles();
    paintDots();
  }
  drag.placeGizmo();
  emit();
}

/** Change the selected points, then repaint and move the gizmo. */
function setPicked(ids) {
  picked.clear();
  for (const i of ids) picked.add(i);
  paintDots();
  drag.placeGizmo();
  emit();
}

// ---------- buttons in the edit panel ----------

/** Change how edges look: 'flat' (sharp), 'auto', 'smooth'. Undoable. */
export function setShading(shading) {
  if (!editingId || objects.getShading(editingId) === shading) return;
  const before = objects.getMeshData(editingId);
  const positions = Float32Array.from(objects.getCage(editingId).attributes.position.array);
  const label = `Edges: ${SHADING_LABELS[shading]}`;
  const after = { positions, shading, ...(before?.deform && { deform: before.deform }) };
  dispatch({ type: 'editMesh', id: editingId, before, after, label }, 'mouse');
}

/** Undo every reshape at once: back to the plain preset. Undoable itself. */
export function resetShape() {
  const before = editingId && objects.getMeshData(editingId);
  if (!before) return;
  dispatch({ type: 'editMesh', id: editingId, before, after: null, label: 'Reset shape' }, 'mouse');
}

/** Soft drag on / off. */
export function setSoft(value) {
  soft = value;
  drag.showSoftBall();
  emit();
}

/** How far soft drag reaches, in scene units. */
export function setSoftRadius(value) {
  softRadius = value;
  drag.showSoftBall();
  emit();
}

/** Falloff curve of soft drag: smooth, linear, sharp or constant. */
export function setCurve(value) {
  curve = value;
  emit();
}

/** Soft / hard for the current mode. */
export function setStyle(value) {
  if (mode === 'points') return value === getStyle() || setCurve(value === 'soft' ? 'smooth' : 'linear');
  deform.setMode(mode, value);
  emit();
}

/** Soft drag along the surface (true) or straight through space. */
export function setConnected(value) {
  connected = value;
  emit();
}

/** 'low' = fewer dots. Only what is drawn changes, the cage stays the same. */
export function setDetail(value) {
  detail = value;
  findVisible();
  paintDots();
  emit();
}

/** Top / Bottom / Ring buttons. */
export function quickSelect(where) {
  if (mode === 'points') setPicked(pointsAt(drag.worldPositions(editingId, mode), where));
}

/** P: pin the selected points (they never move), or let them go again. */
export function togglePins() {
  if (mode === 'bend') return deform.togglePins(picked);
  if (mode !== 'points' || !picked.size) return;
  const on = [...picked].some((i) => !pins.has(i));
  for (const i of picked) on ? pins.add(i) : pins.delete(i);
  paintDots();
  emit();
}

/** + : a new control point on the bend line (at height t, or in the biggest gap). */
export function addBendPoint(t) {
  if (mode !== 'bend') return;
  const n = deform.addPoint(t);
  if (n >= 0) setPicked([n]);
}

/** Delete: take the selected control points off the bend line. */
export function removeBendPoints() {
  if (mode === 'bend' && picked.size && deform.removePoints(picked)) setPicked([]);
}

/** Change a bend / lattice setting that isn't a drag, then redraw. */
export function setAxis(axis) {
  deform.setAxis(axis);
  setPicked([]);
  refresh();
}

export function setRes(n) {
  deform.setRes(n);
  setPicked([]);
  refresh();
}

/** Bake the bend and lattice into the points. */
export function applyDeform() {
  deform.apply();
}

/** Select every point, or none if they are all selected already. */
export function toggleAll() {
  const total = overlay.colors.count;
  setPicked(picked.size === total ? [] : Array.from({ length: total }, (_, i) => i));
}

// ---------- clicking dots ----------

function initPicking() {
  const el = renderer.domElement;
  let down = null;
  /** @type {HTMLElement | null} the selection box while Shift + dragging */
  let frame = null;

  // capture = runs before the gizmo; Shift/Ctrl+click switches the gizmo off for that click,
  // so a dot behind an arrow can still be added
  el.addEventListener(
    'pointerdown',
    (e) => {
      if (!editingId || e.button !== 0) return;
      const multi = e.shiftKey || e.ctrlKey || e.metaKey;
      if (multi) drag.setGizmoEnabled(false);
      if (e.shiftKey) controls.enabled = false; // Shift + drag draws a selection box instead of moving the view
      down = { box: e.shiftKey, x: e.clientX, y: e.clientY, multi, onGizmo: !multi && drag.gizmoUnderMouse() };
    },
    true,
  );
  const release = () => {
    drag.setGizmoEnabled(true);
    if (down?.box || frame) controls.enabled = true;
    frame?.remove();
    frame = null;
  };
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);

  el.addEventListener('pointerup', (e) => {
    const start = down;
    down = null;
    if (start?.box) controls.enabled = true;
    if (editingId && start?.box && frame) return pickBox(start, e);
    if (!editingId || !start || e.button !== 0 || start.onGizmo) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) return; // that was an orbit drag
    const hit = pickDot(e);
    if (hit === null && !start.multi && mode === 'bend') {
      const t = pickSpine(e);
      if (t !== null) return addBendPoint(t);
    }
    if (!start.multi) return setPicked(hit === null ? [] : [hit]);
    if (hit === null) return;
    if (picked.has(hit)) picked.delete(hit);
    else picked.add(hit);
    setPicked([...picked]);
  });

  el.addEventListener('pointermove', (e) => {
    if (editingId && down?.box && e.buttons & 1) {
      if (!frame && Math.hypot(e.clientX - down.x, e.clientY - down.y) <= 4) return;
      if (!frame) {
        frame = document.createElement('div');
        frame.className = 'select-box';
        document.body.append(frame);
      }
      const x = Math.min(e.clientX, down.x);
      const y = Math.min(e.clientY, down.y);
      Object.assign(frame.style, { left: `${x}px`, top: `${y}px`, width: `${Math.abs(e.clientX - down.x)}px`, height: `${Math.abs(e.clientY - down.y)}px` });
      return;
    }
    if (!editingId || e.buttons || drag.isDragging()) return;
    const over = !drag.gizmoUnderMouse() && (pickDot(e) !== null || (mode === 'bend' && pickSpine(e) !== null));
    el.style.cursor = over ? 'pointer' : '';
  });
}

/** World position -> pixels on the page; null if it's behind the camera. */
function toScreen(v, rect) {
  v.project(camera); // -> -1..1 screen coordinates
  if (v.z > 1) return null;
  return { x: ((v.x + 1) / 2) * rect.width + rect.left, y: ((1 - v.y) / 2) * rect.height + rect.top };
}

/** Add every dot inside the dragged rectangle to the selection. */
function pickBox(start, e) {
  const rect = renderer.domElement.getBoundingClientRect();
  const world = drag.worldPositions(editingId, mode);
  const hits = [...picked];
  for (let i = 0; i < world.length / 3; i++) {
    const s = isShown(i) && toScreen(new THREE.Vector3().fromArray(world, i * 3), rect);
    if (!s) continue;
    const inX = s.x >= Math.min(start.x, e.clientX) && s.x <= Math.max(start.x, e.clientX);
    const inY = s.y >= Math.min(start.y, e.clientY) && s.y <= Math.max(start.y, e.clientY);
    if (inX && inY) hits.push(i);
  }
  setPicked(hits);
}

/** Height t of the bend line under the mouse, or null. */
function pickSpine(e) {
  const rect = renderer.domElement.getBoundingClientRect();
  const line = deform.spine();
  const world = drag.toWorld(editingId, line.flatMap((s) => s.p));
  let best = null;
  let bestPx = LINE_PIXELS;
  line.forEach(({ t }, i) => {
    const s = toScreen(new THREE.Vector3().fromArray(world, i * 3), rect);
    const px = s ? Math.hypot(s.x - e.clientX, s.y - e.clientY) : Infinity;
    if (px < bestPx) [best, bestPx] = [t, px];
  });
  return best;
}

/** The point under the mouse (within PICK_PIXELS); the one closest to the camera wins. null if none. */
function pickDot(e) {
  const rect = renderer.domElement.getBoundingClientRect();
  const world = drag.worldPositions(editingId, mode);
  const v = new THREE.Vector3();
  let best = null;
  let bestDepth = Infinity;
  for (let i = 0; i < world.length / 3; i++) {
    if (!isShown(i)) continue;
    v.fromArray(world, i * 3);
    const depth = v.distanceTo(camera.position);
    const s = toScreen(v, rect);
    if (s && Math.hypot(s.x - e.clientX, s.y - e.clientY) <= PICK_PIXELS && depth < bestDepth) {
      best = i;
      bestDepth = depth;
    }
  }
  return best;
}
