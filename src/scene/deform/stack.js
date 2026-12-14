// The deform stack: cage points -> bend -> lattice. At most one of each, always in this order.
import { applyBend } from './bend.js';
import { applyLattice } from './lattice.js';

/**
 * @param {ArrayLike<number>} positions  the cage
 * @param {import('../../types.js').Deform[]} deform
 * @param {'cage'|'bend'|'all'} [stage]  how far to go (edit modes show the shape as it enters their step)
 * @returns {Float32Array}
 */
export function applyDeform(positions, deform, stage = 'all') {
  const bend = stage !== 'cage' && deform.find((d) => d.type === 'bend');
  const lattice = stage === 'all' && deform.find((d) => d.type === 'lattice');
  let out = Float32Array.from(positions);
  if (bend) out = applyBend(out, /** @type {any} */ (bend));
  if (lattice) out = applyLattice(out, /** @type {any} */ (lattice));
  return out;
}

/** The list with one entry replaced or added. */
export function withDeform(deform, type, entry) {
  const all = [...deform.filter((d) => d.type !== type), entry];
  return ['bend', 'lattice'].map((t) => all.find((d) => d.type === t)).filter(Boolean);
}
