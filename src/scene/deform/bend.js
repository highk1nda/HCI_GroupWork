// Bend: a line (spine) through the middle of the object. Every point of the object knows its
// height t along that line and its offset from it; when the line bends, each slice moves along
// and turns to stay square to the curve. Plain math on point lists, so it's unit-tested.
import * as THREE from 'three';

export const AXES = ['x', 'y', 'z'];

/** @typedef {{ min: number[], max: number[] }} Box */
/** @typedef {{ t: number, p: THREE.Vector3, rest?: THREE.Vector3 }} SpinePoint   rest = the untouched direction (pinned points keep it) */

/** Box around a flat point list. @param {ArrayLike<number>} positions @returns {Box} */
export function boxOfPoints(positions) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    min[i % 3] = Math.min(min[i % 3], positions[i]);
    max[i % 3] = Math.max(max[i % 3], positions[i]);
  }
  return { min, max };
}

/** Where height t is on the straight, untouched spine. @param {Box} box */
export function restPoint(box, axis, t) {
  const p = [0, 1, 2].map((i) => (box.min[i] + box.max[i]) / 2);
  const a = AXES.indexOf(axis);
  p[a] = box.min[a] + t * (box.max[a] - box.min[a]);
  return new THREE.Vector3(...p);
}

/** A new bend: straight, base pinned, one more point at the top. @returns {import('../../types.js').Bend} */
export function newBend(axis = 'y') {
  return {
    type: 'bend',
    axis: /** @type {any} */ (axis),
    mode: 'soft',
    follow: true,
    points: [
      { t: 0, offset: [0, 0, 0], pinned: true },
      { t: 1, offset: [0, 0, 0] },
    ],
  };
}

/** Saved settings -> control points in object space. @returns {SpinePoint[]} */
export function spinePoints(bend, box) {
  const along = restPoint(box, bend.axis, 1).sub(restPoint(box, bend.axis, 0));
  return bend.points.map(({ t, offset, pinned }) => ({
    t,
    p: restPoint(box, bend.axis, t).add(new THREE.Vector3(...offset)),
    ...(pinned && { rest: along.clone() }),
  }));
}

/** Which piece of the spine is t on? */
function segment(pts, t) {
  const i = pts.findIndex((_, k) => k < pts.length - 1 && t <= pts[k + 1].t);
  return i < 0 ? pts.length - 2 : i;
}

/** Direction of the soft curve at control point i (per unit of t). */
function slope(pts, i) {
  if (pts[i].rest) return pts[i].rest;
  const a = pts[Math.max(0, i - 1)];
  const b = pts[Math.min(pts.length - 1, i + 1)];
  return b.p.clone().sub(a.p).divideScalar(b.t - a.t || 1);
}

/**
 * Point on the spine. Soft = Catmull-Rom through every control point (the version that respects
 * uneven t, so an untouched spine stays exactly straight); hard = straight pieces.
 * @param {SpinePoint[]} pts  sorted by t (0 = bottom, 1 = top)
 */
export function spineAt(pts, t, soft) {
  const i = segment(pts, t);
  const a = pts[i];
  const b = pts[i + 1];
  const dt = b.t - a.t || 1;
  const u = (t - a.t) / dt;
  if (!soft) return a.p.clone().lerp(b.p, u);
  const u2 = u * u;
  const u3 = u2 * u;
  return new THREE.Vector3()
    .addScaledVector(a.p, 2 * u3 - 3 * u2 + 1)
    .addScaledVector(slope(pts, i), (u3 - 2 * u2 + u) * dt)
    .addScaledVector(b.p, -2 * u3 + 3 * u2)
    .addScaledVector(slope(pts, i + 1), (u3 - u2) * dt);
}

/** Direction of the spine at t (length 1), or null if it has none. */
export function tangentAt(pts, t, soft) {
  const i = segment(pts, t);
  const a = pts[i];
  const b = pts[i + 1];
  const dt = b.t - a.t || 1;
  const d = new THREE.Vector3();
  if (soft) {
    const u = (t - a.t) / dt;
    d.addScaledVector(a.p, (6 * u * u - 6 * u) / dt)
      .addScaledVector(slope(pts, i), 3 * u * u - 4 * u + 1)
      .addScaledVector(b.p, (-6 * u * u + 6 * u) / dt)
      .addScaledVector(slope(pts, i + 1), 3 * u * u - 2 * u);
  } else {
    const k = pts.findIndex((q) => Math.abs(q.t - t) < 1e-6); // right on a control point?
    if (k >= 0 && pts[k].rest) d.copy(pts[k].rest);
    else {
      const dir = (j) => pts[j + 1].p.clone().sub(pts[j].p).normalize();
      // on a kink: halfway between the two pieces
      if (k > 0 && k < pts.length - 1) d.copy(dir(k - 1)).add(dir(k));
      else d.copy(dir(i));
    }
  }
  return d.lengthSq() > 1e-12 ? d.normalize() : null;
}

/**
 * Bend a point list. @param {ArrayLike<number>} positions @param {import('../../types.js').Bend} bend
 * @returns {Float32Array}
 */
export function applyBend(positions, bend) {
  const box = boxOfPoints(positions);
  const a = AXES.indexOf(bend.axis);
  const length = box.max[a] - box.min[a];
  const out = Float32Array.from(positions);
  if (!(length > 1e-9)) return out;
  const soft = bend.mode === 'soft';
  const pts = spinePoints(bend, box);
  const up = new THREE.Vector3().setComponent(a, 1);
  const rows = new Map(); // points of one row share the spine point and the turn
  const v = new THREE.Vector3();
  for (let i = 0; i < out.length; i += 3) {
    v.fromArray(positions, i);
    const t = Math.min(1, Math.max(0, (v.getComponent(a) - box.min[a]) / length));
    let row = rows.get(t);
    if (!row) {
      const tangent = bend.follow ? tangentAt(pts, t, soft) : null;
      row = {
        rest: restPoint(box, bend.axis, t),
        center: spineAt(pts, t, soft),
        turn: tangent ? new THREE.Quaternion().setFromUnitVectors(up, tangent) : null,
      };
      rows.set(t, row);
    }
    v.sub(row.rest);
    if (row.turn) v.applyQuaternion(row.turn);
    v.add(row.center).toArray(out, i);
  }
  return out;
}
