// Lattice: a box of 2-4 handles per side around the object. Every point remembers where it sits
// in the box; moving a handle stretches the space around it. Plain math, unit-tested.
import { boxOfPoints } from './bend.js';

/** @returns {import('../../types.js').Lattice} an untouched lattice */
export function newLattice(n = 3) {
  return { type: 'lattice', res: [n, n, n], mode: 'soft', offsets: new Array(n * n * n * 3).fill(0) };
}

const CHOOSE = [[1], [1, 1], [1, 2, 1], [1, 3, 3, 1]];

/** How strongly each of the n handles along one side pulls at u (0..1). Soft = Bernstein (Bezier), hard = linear. */
export function weights(n, u, soft) {
  if (soft) return CHOOSE[n - 1].map((c, i) => c * u ** i * (1 - u) ** (n - 1 - i));
  const x = u * (n - 1);
  return Array.from({ length: n }, (_, i) => Math.max(0, 1 - Math.abs(x - i)));
}

/** Untouched handle positions, x running fastest. @param {{ min: number[], max: number[] }} box */
export function restHandles(box, [nx, ny, nz]) {
  const at = (i, n, k) => box.min[k] + ((box.max[k] - box.min[k]) * i) / (n - 1);
  const out = [];
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) out.push(at(x, nx, 0), at(y, ny, 1), at(z, nz, 2));
  return out;
}

/** How far the lattice moves the spot (u, v, w) of its box. */
export function shiftAt(lattice, u, v, w) {
  const [nx, ny, nz] = lattice.res;
  const soft = lattice.mode === 'soft';
  const [wx, wy, wz] = [weights(nx, u, soft), weights(ny, v, soft), weights(nz, w, soft)];
  const out = [0, 0, 0];
  for (let z = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        const k = wx[x] * wy[y] * wz[z];
        if (k === 0) continue;
        const i = (z * ny * nx + y * nx + x) * 3;
        for (let c = 0; c < 3; c++) out[c] += k * lattice.offsets[i + c];
      }
  return out;
}

/** The same shape change with another number of handles (as close as it gets). */
export function resample(lattice, n) {
  const next = { ...newLattice(n), mode: lattice.mode };
  const uvw = restHandles({ min: [0, 0, 0], max: [1, 1, 1] }, next.res);
  for (let i = 0; i < uvw.length; i += 3) shiftAt(lattice, uvw[i], uvw[i + 1], uvw[i + 2]).forEach((d, c) => (next.offsets[i + c] = d));
  return next;
}

/** Deform a point list. @param {ArrayLike<number>} positions @param {import('../../types.js').Lattice} lattice @returns {Float32Array} */
export function applyLattice(positions, lattice) {
  const out = Float32Array.from(positions);
  if (!lattice.offsets.some((v) => v)) return out;
  const { min, max } = boxOfPoints(positions);
  for (let i = 0; i < out.length; i += 3) {
    const uvw = [0, 1, 2].map((c) => (max[c] - min[c] > 1e-9 ? (positions[i + c] - min[c]) / (max[c] - min[c]) : 0.5));
    const d = shiftAt(lattice, uvw[0], uvw[1], uvw[2]);
    for (let c = 0; c < 3; c++) out[i + c] += d[c];
  }
  return out;
}
