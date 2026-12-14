// A "part" is one shape of a prefab / AI build:
//   { name, shape, size: [x, y, z] in metres, at: [x, y, z] = bottom-centre, rotate?: degrees, color }
// size is the part's own size BEFORE rotating; `at` is the bottom-centre AFTER rotating, so a
// part always stands on `at`. y = 0 is the ground, the front faces +z. Pure, no Three.js.
import { SHAPES, PALETTE } from '../types.js';
import { isMeshData } from '../scene/meshMath.js';

export const MAX_PARTS = 40; // AI builds
export const MAX_SAVED_PARTS = 200; // your own saved groups may be bigger
export const MIN_SIZE = 0.05;
export const MAX_SIZE = 50;

const isVec3 = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
const HEX = /^#[0-9a-f]{6}$/i;

/** Palette name or hex -> hex; anything else (also "default") -> undefined. */
export function colorHex(color) {
  if (typeof color !== 'string') return undefined;
  if (HEX.test(color)) return color.toLowerCase();
  return PALETTE.find((c) => c.name === color)?.hex;
}

/** Any text -> a safe id part: "Corner Tower!" -> "corner-tower". */
export function slug(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
}

/**
 * Name of a build -> the base of its group id ("castle" -> castle-1). Never a shape name or
 * "group", because cube-1 and group-1 are already used for other things.
 */
export function groupBase(name) {
  const s = slug(name).replace(/(-\d+)+$/, '') || 'build';
  return SHAPES.includes(/** @type {any} */ (s)) || s === 'group' || /^\d+$/.test(s) ? `${s}-build` : s;
}

/** The same parts, everything k times as big. */
export function scaleParts(parts, k) {
  return parts.map((p) => ({ ...p, size: p.size.map((v) => v * k), at: p.at.map((v) => v * k) }));
}

/**
 * Prefab inside a prefab: move parts to `at`, turned around y by `turn` degrees, with `prefix-`
 * in front of their names. Only for parts that aren't rotated themselves.
 */
export function placeParts(parts, { at = [0, 0, 0], turn = 0, prefix }) {
  const a = (turn * Math.PI) / 180;
  return parts.map((p) => {
    if (p.rotate) throw new Error('placeParts: rotated parts are not supported');
    const [x, y, z] = p.at;
    const out = {
      ...p,
      name: `${prefix}-${p.name}`,
      at: [at[0] + x * Math.cos(a) + z * Math.sin(a), at[1] + y, at[2] - x * Math.sin(a) + z * Math.cos(a)],
    };
    if (turn) out.rotate = [0, turn, 0];
    return out;
  });
}

/**
 * Check parts from the AI, a file or localStorage. Sizes are clamped to 0.05-50 m, names made
 * unique; a build that goes below the ground is lifted as a whole, so its layout stays the same.
 * @param {any} raw
 * @param {{ max?: number, saved?: boolean }} [opts]  saved = own prefab: hex colors, reshaped parts, any size
 * @returns {{ parts: object[], problem: string | null }}
 */
export function validateParts(raw, { max = MAX_PARTS, saved = false } = {}) {
  const fail = (problem) => ({ parts: [], problem });
  if (!Array.isArray(raw) || raw.length < 2) return fail('it needs at least 2 parts');
  if (raw.length > max) return fail(`it has ${raw.length} parts (at most ${max})`);
  const names = new Set();
  const parts = [];
  for (const [n, p] of raw.entries()) {
    const label = `part ${n + 1}`;
    if (!p || typeof p !== 'object') return fail(`${label} is unreadable`);
    if (!SHAPES.includes(p.shape)) return fail(`${label} has an unknown shape`);
    if (!isVec3(p.size) || p.size.some((v) => v <= 0)) return fail(`${label} has no valid size`);
    if (!isVec3(p.at) || p.at.some((v) => Math.abs(v) > 100)) return fail(`${label} has no valid position`);
    if (p.rotate !== undefined && p.rotate !== null && !isVec3(p.rotate)) return fail(`${label} has no valid rotation`);
    const base = slug(p.name) || `${p.shape}-${n + 1}`;
    let name = base;
    for (let k = 2; names.has(name); k++) name = `${base}-${k}`;
    names.add(name);
    const size = p.size.map((v) => Math.min(MAX_SIZE, Math.max(saved ? 1e-4 : MIN_SIZE, v)));
    const part = { name, shape: p.shape, size, at: [...p.at], color: colorHex(p.color) ? p.color.toLowerCase() : 'default' };
    if (p.rotate?.some((v) => v)) part.rotate = [...p.rotate];
    if (saved && p.mesh !== undefined) {
      if (!isMeshData(p.mesh)) return fail(`${label} has a broken shape`);
      part.mesh = p.mesh;
    }
    parts.push(part);
  }
  const lowest = Math.min(...parts.map((p) => p.at[1]));
  if (lowest < 0) for (const p of parts) p.at[1] -= lowest;
  return { parts, problem: null };
}
