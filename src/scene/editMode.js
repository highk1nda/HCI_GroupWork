// Edit mode: reshape ONE object by moving its points (like Tab in Blender).
// This file: turning it on / off, drawing the points and clicking them.
// Dragging the selected points is in vertexDrag.js, the keys are in mouseKeyboard.js.
import * as THREE from 'three';
import { camera, renderer } from './viewport.js';
import * as objects from './objects.js';
import * as selection from './selection.js';
import * as drag from './vertexDrag.js';
import { dispatch } from '../intents/dispatcher.js';
import { edgePairs, SHADING_LABELS } from './meshMath.js';

const DOT_COLOR = new THREE.Color(0x2b2b28);
const PICKED_COLOR = new THREE.Color(0xff9800); // same orange as the selection box
const PICK_PIXELS = 14; // how close (in screen pixels) a click must be to a dot

/** @type {string | null} the object being edited */
let editingId = null;
/** numbers of the selected points */
const picked = new Set();
let soft = false;
let softRadius = 0.6;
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

/** Hook up the drag gizmo, clicks, keys and scene changes. */
export function initEditMode() {
  drag.initVertexDrag(() => (editingId ? { id: editingId, picked, soft, radius: softRadius } : null));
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
    if (event === 'update' && id === editingId && !drag.isDragging()) refresh(); // undo, redo, edges, object moved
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
  editingId = null;
  picked.clear();
  removeOverlay();
  drag.hideGizmo();
  objects.releaseCage(id);
  selection.setPaused(false);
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
  const position = cage.attributes.position; // shared: when points move, dots and lines move too

  const colors = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
  const dotGeometry = new THREE.BufferGeometry();
  dotGeometry.setAttribute('position', position);
  dotGeometry.setAttribute('color', colors);
  const dotLook = { size: 6, sizeAttenuation: false, vertexColors: true, depthTest: false, transparent: true };
  const points = new THREE.Points(dotGeometry, new THREE.PointsMaterial(dotLook));

  const lineGeometry = new THREE.BufferGeometry();
  lineGeometry.setAttribute('position', position);
  lineGeometry.setIndex(edgePairs(cage.index.array));
  const lineLook = { color: 0x2b2b28, transparent: true, opacity: 0.28, depthTest: false };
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

/** Selected dots orange, the rest dark. */
function paintDots() {
  const { colors } = overlay;
  for (let i = 0; i < colors.count; i++) {
    const c = picked.has(i) ? PICKED_COLOR : DOT_COLOR;
    colors.setXYZ(i, c.r, c.g, c.b);
  }
  colors.needsUpdate = true;
}

/** The shape changed from outside (undo, redo, reset, edges, object moved): redraw and re-centre. */
function refresh() {
  const cage = objects.getCage(editingId);
  if (cage !== overlay?.cage) {
    // the cage was replaced (e.g. undo back to the plain preset): draw the dots again
    if (overlay && cage.attributes.position.count !== overlay.colors.count) picked.clear();
    buildOverlay();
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
  dispatch({ type: 'editMesh', id: editingId, before, after: { positions, shading }, label }, 'mouse');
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

/** Select every point, or none if they are all selected already. */
export function toggleAll() {
  const total = overlay.colors.count;
  setPicked(picked.size === total ? [] : Array.from({ length: total }, (_, i) => i));
}

// ---------- clicking dots ----------

function initPicking() {
  const el = renderer.domElement;
  let down = null;

  // capture = runs before the gizmo; Shift/Ctrl+click switches the gizmo off for that click,
  // so a dot behind an arrow can still be added
  el.addEventListener(
    'pointerdown',
    (e) => {
      if (!editingId || e.button !== 0) return;
      const multi = e.shiftKey || e.ctrlKey || e.metaKey;
      if (multi) drag.setGizmoEnabled(false);
      down = { x: e.clientX, y: e.clientY, multi, onGizmo: !multi && drag.gizmoUnderMouse() };
    },
    true,
  );
  window.addEventListener('pointerup', () => drag.setGizmoEnabled(true));

  el.addEventListener('pointerup', (e) => {
    const start = down;
    down = null;
    if (!editingId || !start || e.button !== 0 || start.onGizmo) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) return; // that was an orbit drag
    const hit = pickDot(e);
    if (!start.multi) return setPicked(hit === null ? [] : [hit]);
    if (hit === null) return;
    if (picked.has(hit)) picked.delete(hit);
    else picked.add(hit);
    setPicked([...picked]);
  });

  el.addEventListener('pointermove', (e) => {
    if (!editingId || e.buttons || drag.isDragging()) return;
    el.style.cursor = !drag.gizmoUnderMouse() && pickDot(e) !== null ? 'pointer' : '';
  });
}

/** The point under the mouse (within PICK_PIXELS); the one closest to the camera wins. null if none. */
function pickDot(e) {
  const rect = renderer.domElement.getBoundingClientRect();
  const world = drag.worldPositions(editingId);
  const v = new THREE.Vector3();
  let best = null;
  let bestDepth = Infinity;
  for (let i = 0; i < world.length / 3; i++) {
    v.fromArray(world, i * 3);
    const depth = v.distanceTo(camera.position);
    v.project(camera); // -> -1..1 screen coordinates
    if (v.z > 1) continue; // behind the camera
    const x = ((v.x + 1) / 2) * rect.width + rect.left;
    const y = ((1 - v.y) / 2) * rect.height + rect.top;
    if (Math.hypot(x - e.clientX, y - e.clientY) <= PICK_PIXELS && depth < bestDepth) {
      best = i;
      bestDepth = depth;
    }
  }
  return best;
}
