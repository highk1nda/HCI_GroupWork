// Small math helpers for mesh editing. No Three.js in here, so they can be unit-tested.

/** @typedef {'flat'|'auto'|'smooth'} Shading */

/** The three edge styles, in the order the edit panel shows them. @type {readonly Shading[]} */
export const SHADINGS = ['flat', 'auto', 'smooth'];

/** Words the user sees for each shading. */
export const SHADING_LABELS = { flat: 'Sharp', auto: 'Auto', smooth: 'Smooth' };

/** Edges sharper than this stay hard in 'auto' shading (degrees). */
export const CREASE_ANGLE = 30;

/**
 * Soft drag ("proportional editing"): how strongly a vertex follows the drag.
 * 1 = moves fully (it is selected or right next to one), 0 = stays put (outside the radius).
 * Smoothstep curve, so the bend has no visible kink at the edge of the radius.
 * @param {number} distance  how far the vertex is from the nearest selected vertex
 * @param {number} radius
 */
export function falloff(distance, radius) {
  if (distance <= 0) return 1;
  if (radius <= 0 || distance >= radius) return 0;
  const t = 1 - distance / radius;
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
 * Same edited shape? Both null = both are the plain preset.
 * @param {import('../types.js').MeshData | null | undefined} a
 * @param {import('../types.js').MeshData | null | undefined} b
 */
export function sameMeshData(a, b, eps = 1e-6) {
  if (!a || !b) return !a && !b;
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
    m.positions.every(Number.isFinite)
  );
}
