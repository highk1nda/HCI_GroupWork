// Small math helpers for mesh editing. No Three.js in here, so they can be unit-tested.

/** @typedef {'flat'|'auto'|'smooth'} Shading */

/** The three edge styles, in the order the edit panel shows them. @type {readonly Shading[]} */
export const SHADINGS = ['flat', 'auto', 'smooth'];

/** Words the user sees for each shading. */
export const SHADING_LABELS = { flat: 'Sharp', auto: 'Auto', smooth: 'Smooth' };

/** Edges sharper than this stay hard in 'auto' shading (degrees). */
export const CREASE_ANGLE = 30;

/** How soft drag fades out, in the order the panel shows them. */
export const CURVES = ['smooth', 'linear', 'sharp', 'constant'];

/**
 * Soft drag ("proportional editing"): how strongly a vertex follows the drag.
 * 1 = moves fully (it is selected or right next to one), 0 = stays put (outside the radius).
 * smooth = smoothstep, no visible kink at the edge of the radius; linear = straight; sharp = pointy;
 * constant = everything inside the radius moves as one block.
 * @param {number} distance  how far the vertex is from the nearest selected vertex
 * @param {number} radius
 * @param {string} [curve]
 */
export function falloff(distance, radius, curve = 'smooth') {
  if (distance <= 0) return 1;
  if (radius <= 0 || distance >= radius) return 0;
  const t = 1 - distance / radius;
  if (curve === 'linear') return t;
  if (curve === 'sharp') return t * t;
  if (curve === 'constant') return 1;
  return t * t * (3 - 2 * t);
}

/**
 * Every edge of a triangle mesh once, as pairs of vertex numbers [a0, b0, a1, b1, ...].
 * Triangles share edges, so an edge seen twice is only kept once.
 * @param {ArrayLike<number>} index  3 vertex numbers per triangle
 */
export function edgePairs(index) {
  const seen = new Set();
  const out = [];
  for (let i = 0; i < index.length; i += 3) {
    const tri = [index[i], index[i + 1], index[i + 2]];
    for (let k = 0; k < 3; k++) {
      const a = Math.min(tri[k], tri[(k + 1) % 3]);
      const b = Math.max(tri[k], tri[(k + 1) % 3]);
      const key = a * 1e6 + b; // one number per edge, faster than a string key
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(a, b);
    }
  }
  return out;
}

/**
 * Distance from the nearest source point ALONG the mesh edges (shortest path), so soft drag
 * doesn't jump across gaps. Points further than `max` stay Infinity.
 * @param {ArrayLike<number>} positions  x, y, z, ...
 * @param {ArrayLike<number>} pairs  edgePairs()
 * @param {Iterable<number>} sources
 * @param {number} max
 * @returns {Float64Array}
 */
export function surfaceDistances(positions, pairs, sources, max) {
  const n = positions.length / 3;
  /** @type {[number, number][][]} neighbours of each point: [point, edge length] */
  const next = Array.from({ length: n }, () => []);
  for (let i = 0; i < pairs.length; i += 2) {
    const [a, b] = [pairs[i] * 3, pairs[i + 1] * 3];
    const d = Math.hypot(positions[a] - positions[b], positions[a + 1] - positions[b + 1], positions[a + 2] - positions[b + 2]);
    next[pairs[i]].push([pairs[i + 1], d]);
    next[pairs[i + 1]].push([pairs[i], d]);
  }
  const dist = new Float64Array(n).fill(Infinity);
  let front = new Set(sources);
  for (const s of front) dist[s] = 0;
  // spread outwards; a point that got a shorter way is visited again
  while (front.size) {
    const changed = new Set();
    for (const i of front) {
      for (const [j, len] of next[i]) {
        const d = dist[i] + len;
        if (d < dist[j] && d <= max) {
          dist[j] = d;
          changed.add(j);
        }
      }
    }
    front = changed;
  }
  return dist;
}

/**
 * Quick select: the points at the top, the bottom or the middle row (by height).
 * @param {ArrayLike<number>} positions  world space
 * @param {'top'|'bottom'|'ring'} where
 * @returns {number[]}
 */
export function pointsAt(positions, where) {
  const ys = Array.from({ length: positions.length / 3 }, (_, i) => positions[i * 3 + 1]);
  const min = Math.min(...ys);
  const max = Math.max(...ys);
  const slack = (max - min) * 0.02 + 1e-6;
  let goal = where === 'top' ? max : min;
  if (where === 'ring') {
    const mid = (min + max) / 2;
    goal = ys.reduce((best, y) => (Math.abs(y - mid) < Math.abs(best - mid) ? y : best), Infinity);
  }
  return ys.flatMap((y, i) => (Math.abs(y - goal) <= slack ? [i] : []));
}

/**
 * Detail Low: which points get a dot = every second row (by height in the untouched cage).
 * The top row always stays.
 * @param {ArrayLike<number>} positions
 * @returns {boolean[]}
 */
export function everySecondRow(positions) {
  const keys = Array.from({ length: positions.length / 3 }, (_, i) => Math.round(positions[i * 3 + 1] * 1e3));
  const rows = [...new Set(keys)].sort((a, b) => a - b);
  const shown = new Set(rows.filter((_, r) => r % 2 === 0 || r === rows.length - 1));
  return keys.map((k) => shown.has(k));
}

/** Same bend / lattice settings? */
export function sameDeform(a, b) {
  return JSON.stringify(a ?? []) === JSON.stringify(b ?? []);
}

/** Is this a valid saved deform list (at most one bend and one lattice)? */
export function isDeform(list) {
  const vec = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
  const bend = (d) =>
    ['x', 'y', 'z'].includes(d.axis) &&
    typeof d.follow === 'boolean' &&
    Array.isArray(d.points) &&
    d.points.length >= 2 &&
    d.points.every((p, i) => p && vec(p.offset) && p.t >= 0 && p.t <= 1 && (i === 0 || p.t > d.points[i - 1].t));
  const lattice = (d) =>
    vec(d.res) &&
    d.res.every((n) => Number.isInteger(n) && n >= 2 && n <= 4) &&
    Array.isArray(d.offsets) &&
    d.offsets.length === d.res[0] * d.res[1] * d.res[2] * 3 &&
    d.offsets.every(Number.isFinite);
  return (
    Array.isArray(list) &&
    list.every((d) => d && (d.mode === 'soft' || d.mode === 'hard') && (d.type === 'bend' ? bend(d) : d.type === 'lattice' && lattice(d))) &&
    new Set(list.map((d) => d.type)).size === list.length
  );
}

/**
 * Same edited shape? Both null = both are the plain preset.
 * @param {import('../types.js').MeshData | null | undefined} a
 * @param {import('../types.js').MeshData | null | undefined} b
 */
export function sameMeshData(a, b, eps = 1e-6) {
  if (!a || !b) return !a && !b;
  if (!sameDeform(a.deform, b.deform)) return false;
  if (a.shading !== b.shading || a.positions.length !== b.positions.length) return false;
  for (let i = 0; i < a.positions.length; i++) {
    if (Math.abs(a.positions[i] - b.positions[i]) > eps) return false;
  }
  return true;
}

/** Is this a valid saved mesh (from a file or the autosave)? */
export function isMeshData(m) {
  return (
    !!m &&
    SHADINGS.includes(m.shading) &&
    Array.isArray(m.positions) &&
    m.positions.length > 0 &&
    m.positions.length % 3 === 0 &&
    m.positions.every(Number.isFinite) &&
    (m.deform === undefined || isDeform(m.deform))
  );
}
