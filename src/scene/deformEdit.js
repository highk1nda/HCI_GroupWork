// Edit mode for bend and lattice: the handles you see, and what moving them does to the settings.
// Settings live in the object's meshData.deform; until the first change there is only a draft
// (straight spine, untouched box), so just looking changes nothing.
import * as THREE from 'three';
import * as objects from './objects.js';
import { dispatch } from '../intents/dispatcher.js';
import { AXES, boxOfPoints, newBend, restPoint, spinePoints, spineAt } from './deform/bend.js';
import { newLattice, resample, restHandles } from './deform/lattice.js';
import { withDeform } from './deform/stack.js';

/** @typedef {'bend'|'lattice'} Kind */

/** @type {string | null} */
let id = null;
let draft = {}; // { bend, lattice } for settings that aren't committed yet

export function start(objectId) {
  id = objectId;
  draft = { bend: newBend(), lattice: newLattice() };
}

/** Settings as they are now: dragged (preview), committed, or the draft. @param {Kind} kind */
export function current(kind) {
  const list = objects.get(id)?.userData.preview ?? objects.getDeform(id);
  return list.find((d) => d.type === kind) ?? draft[kind];
}

const committed = (kind) => objects.getDeform(id).some((d) => d.type === kind);

/** The box the settings refer to: the cage for the bend, the bent shape for the lattice. @param {Kind} kind */
const boxFor = (kind) => boxOfPoints(objects.shapedPositions(id, kind === 'bend' ? 'cage' : 'bend'));

/** Handle positions in object space, x, y, z, ... @param {Kind} kind @returns {Float32Array} */
export function handles(kind) {
  const d = current(kind);
  if (kind === 'bend') return Float32Array.from(spinePoints(d, boxFor(kind)).flatMap(({ p }) => p.toArray()));
  return Float32Array.from(restHandles(boxFor(kind), d.res), (v, i) => v + d.offsets[i]);
}

/** Handles that must not move. @param {Kind} kind @returns {Set<number>} */
export function pinned(kind) {
  if (kind !== 'bend') return new Set();
  return new Set(current('bend').points.flatMap((p, i) => (p.pinned ? [i] : [])));
}

/** The spine as many short pieces: [{ t, p: [x, y, z] }] in object space (for drawing and clicking it). */
export function spine(steps = 48) {
  const d = current('bend');
  const pts = spinePoints(d, boxFor('bend'));
  const ts = new Set(d.points.map((p) => p.t)); // exactly through the control points
  for (let i = 0; i <= steps; i++) ts.add(i / steps);
  return [...ts].sort((a, b) => a - b).map((t) => ({ t, p: spineAt(pts, t, d.mode === 'soft').toArray() }));
}

/** Lines to draw: the spine curve, or the edges of the lattice box. Pairs of points, x, y, z, ... @param {Kind} kind */
export function lines(kind) {
  const out = [];
  if (kind === 'bend') {
    const pts = spine();
    for (let i = 1; i < pts.length; i++) out.push(...pts[i - 1].p, ...pts[i].p);
    return Float32Array.from(out);
  }
  const h = handles('lattice');
  const [nx, ny, nz] = current('lattice').res;
  const at = (x, y, z) => h.subarray((z * ny * nx + y * nx + x) * 3, (z * ny * nx + y * nx + x) * 3 + 3);
  for (let z = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        if (x + 1 < nx) out.push(...at(x, y, z), ...at(x + 1, y, z));
        if (y + 1 < ny) out.push(...at(x, y, z), ...at(x, y + 1, z));
        if (z + 1 < nz) out.push(...at(x, y, z), ...at(x, y, z + 1));
      }
  return Float32Array.from(out);
}

/** Show handles at new positions (object space) without committing. @param {Kind} kind */
export function previewHandles(kind, positions) {
  const d = current(kind);
  let next;
  if (kind === 'bend') {
    const box = boxFor(kind);
    const points = d.points.map((p, i) => ({
      ...p,
      offset: new THREE.Vector3().fromArray(positions, i * 3).sub(restPoint(box, d.axis, p.t)).toArray(),
    }));
    next = { ...d, points };
  } else {
    const rest = restHandles(boxFor(kind), d.res);
    next = { ...d, offsets: rest.map((v, i) => positions[i] - v) };
  }
  objects.previewDeform(id, withDeform(objects.getDeform(id), kind, next));
}

/** End of a drag: the previewed settings become one undo step (or are dropped if `keep` is false). */
export function endPreview(keep, label) {
  const after = objects.get(id)?.userData.preview;
  if (!after) return;
  const before = objects.getDeform(id);
  objects.previewDeform(id, null);
  if (keep) dispatch({ type: 'editDeform', id, before, after, label }, 'mouse');
}

/** One settings change = one undo step. @param {Kind} kind */
function change(kind, patch, label) {
  const before = objects.getDeform(id);
  const entry = { ...current(kind), ...patch };
  dispatch({ type: 'editDeform', id, before, after: withDeform(before, kind, entry), label }, 'mouse');
}

// ---------- bend ----------

/** Add a control point on the spine at t (default: the middle of the biggest gap). Returns its number, or -1. */
export function addPoint(t) {
  const d = current('bend');
  const ts = d.points.map((p) => p.t);
  if (t === undefined) {
    const gaps = ts.slice(1).map((v, i) => [v - ts[i], (v + ts[i]) / 2]);
    t = gaps.sort((a, b) => b[0] - a[0])[0][1];
  }
  t = Math.round(t * 1e4) / 1e4;
  if (ts.some((v) => Math.abs(v - t) < 0.02)) return -1; // right on an existing one
  const box = boxFor('bend');
  const offset = spineAt(spinePoints(d, box), t, d.mode === 'soft').sub(restPoint(box, d.axis, t)).toArray();
  const points = [...d.points, { t, offset }].sort((p, q) => p.t - q.t);
  change('bend', { points }, 'Bend: add point');
  return points.findIndex((p) => p.t === t);
}

/** Remove control points (the two ends always stay). Returns true if something was removed. */
export function removePoints(picked) {
  const d = current('bend');
  const points = d.points.filter((_, i) => i === 0 || i === d.points.length - 1 || !picked.has(i));
  if (points.length === d.points.length) return false;
  change('bend', { points }, 'Bend: remove point');
  return true;
}

/** Pin the points, or unpin them if they are all pinned. */
export function togglePins(picked) {
  const d = current('bend');
  if (!picked.size) return;
  const on = [...picked].some((i) => d.points[i] && !d.points[i].pinned);
  const points = d.points.map(({ pinned: was, ...p }, i) => ((picked.has(i) ? on : was) ? { ...p, pinned: true } : p));
  change('bend', { points }, on ? 'Bend: pin point' : 'Bend: unpin point');
}

export const setFollow = (follow) => change('bend', { follow }, follow ? 'Bend: slices square' : 'Bend: slices level');

/**
 * Which way do the object's own axes point? The panel's X / Y / Z are directions in the scene
 * ("a rod lying along X"); the settings store the object's own axis. Best match, none used twice.
 * @returns {Record<string, string>} scene axis -> own axis
 */
function axisMap() {
  const q = objects.get(id).quaternion;
  const own = AXES.map((_, i) => new THREE.Vector3().setComponent(i, 1).applyQuaternion(q));
  const fit = (order) => order.reduce((sum, o, sceneAxis) => sum + Math.abs(own[o].getComponent(sceneAxis)), 0);
  const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  const best = orders.reduce((a, b) => (fit(b) > fit(a) + 1e-6 ? b : a));
  return Object.fromEntries(AXES.map((a, i) => [a, AXES[best[i]]]));
}

/** Axis of the bend as the panel shows it. */
export function getAxis() {
  const map = axisMap();
  return AXES.find((a) => map[a] === current('bend').axis);
}

/** Another axis starts a new, straight spine. */
export function setAxis(sceneAxis) {
  const axis = axisMap()[sceneAxis];
  const d = current('bend');
  if (axis === d.axis) return;
  const points = newBend(axis).points;
  // nothing committed yet: just look along the other axis
  if (!committed('bend')) draft.bend = { ...d, axis, points };
  else change('bend', { axis, points }, `Bend: axis ${sceneAxis.toUpperCase()}`);
}

// ---------- lattice ----------

/** 2, 3 or 4 handles per side. */
export function setRes(n) {
  const d = current('lattice');
  if (d.res[0] === n) return;
  if (!committed('lattice')) draft.lattice = { ...newLattice(n), mode: d.mode };
  else change('lattice', resample(d, n), `Lattice: ${n} handles per side`);
}

// ---------- both ----------

/** Soft / hard. @param {Kind} kind */
export function setMode(kind, mode) {
  if (current(kind).mode !== mode) change(kind, { mode }, `${kind === 'bend' ? 'Bend' : 'Lattice'}: ${mode}`);
}

/** Is there anything to apply? */
export const hasDeform = () => objects.getDeform(id).length > 0;

/** Bake bend and lattice into the points (one EditMesh step), to go on editing points on the bent shape. */
export function apply() {
  const before = objects.getMeshData(id);
  if (!before?.deform) return;
  const after = { positions: objects.shapedPositions(id, 'all'), shading: before.shading };
  draft = { bend: newBend(), lattice: newLattice() };
  dispatch({ type: 'editMesh', id, before, after, label: 'Apply bend / lattice' }, 'mouse');
}
