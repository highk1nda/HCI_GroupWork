// Where does a new build fit on the floor? Works with footprints: rectangles seen from above.
// Pure, so it is unit-tested.

/** @typedef {{ x0: number, x1: number, z0: number, z1: number }} Rect */

export const GAP = 0.4; // free space kept around a build
const STEP = 0.5;
const REACH = 40; // search rings

/** Do two rectangles come closer than `gap`? @param {Rect} a @param {Rect} b */
export function overlaps(a, b, gap = 0) {
  const e = 1e-6; // touching exactly is fine
  return a.x0 < b.x1 + gap - e && a.x1 > b.x0 - gap + e && a.z0 < b.z1 + gap - e && a.z1 > b.z0 - gap + e;
}

const at = (w, d, x, z) => ({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });

/**
 * Centre of the free spot closest to (0, 0) for a w x d footprint.
 * @param {Rect[]} taken
 * @returns {[number, number]}
 */
export function freeSpot(w, d, taken) {
  for (let ring = 0; ring <= REACH * 2; ring++) {
    const spots = [];
    for (let i = -ring; i <= ring; i++)
      for (let j = -ring; j <= ring; j++)
        if (Math.max(Math.abs(i), Math.abs(j)) === ring) spots.push([i * STEP, j * STEP]);
    spots.sort((a, b) => Math.hypot(...a) - Math.hypot(...b) || b[0] - a[0]); // closest first, ties: right side
    for (const [x, z] of spots) if (!taken.some((r) => overlaps(at(w, d, x, z), r, GAP))) return [x, z];
  }
  return [0, 0];
}

/**
 * Centre of a free spot next to `target`. side = left / right / front / behind, or null = the first
 * side that is free. If that side is taken, it slides further out.
 * @param {Rect} target @param {Rect[]} taken
 * @returns {[number, number]}
 */
export function spotNextTo(w, d, target, side, taken) {
  const cx = (target.x0 + target.x1) / 2;
  const cz = (target.z0 + target.z1) / 2;
  const place = (s, k) =>
    ({
      right: [target.x1 + GAP + w / 2 + k * STEP, cz],
      left: [target.x0 - GAP - w / 2 - k * STEP, cz],
      front: [cx, target.z1 + GAP + d / 2 + k * STEP],
      behind: [cx, target.z0 - GAP - d / 2 - k * STEP],
    })[s];
  const sides = side ? [side] : ['right', 'left', 'front', 'behind'];
  for (let k = 0; k <= REACH; k++)
    for (const s of sides) {
      const [x, z] = place(s, k);
      if (!taken.some((r) => overlaps(at(w, d, x, z), r, GAP / 2))) return [x, z];
    }
  return /** @type {any} */ (place(sides[0], 0));
}
