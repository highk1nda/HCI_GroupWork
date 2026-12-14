import { PALETTE } from '../types.js';

// "Reading the workspace": the model can't see the 3D view, so before each request
// the scene becomes a few short lines of text. That text is all the model knows.
// Pure function (pass in objects.all() and selection.get()), so it's unit-tested.

export const MAX_LISTED = 40; // keeps the prompt small for a 4k context

/** Palette name for a hex color; anything else is 'custom'. Words work better than hex for the model. */
export function colorWord(hex) {
  return PALETTE.find((c) => c.hex === String(hex).toLowerCase())?.name ?? 'custom';
}

/** " (reshaped, bent)" for an edited shape, '' for an untouched one. */
function reshaped(mesh) {
  if (!mesh) return '';
  const moved = (d) => (d.type === 'bend' ? d.points.some((p) => p.offset.some((v) => v)) : d.offsets.some((v) => v));
  const bent = (mesh.deform ?? []).some((d) => d.type === 'bend' && moved(d));
  return bent ? ' (reshaped, bent)' : ' (reshaped)';
}

const round1 = (n) => +n.toFixed(1); // also turns -0.0 into 0
const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

/**
 * @param {import('../types.js').SceneObject[]} list
 * @param {string | null} selectedId
 * @param {{ id: string, members: string[] }[]} [groups]  named groups are one line with their parts
 * @returns {string} e.g.
 *   Scene: 2 objects. Selected: heart-1.
 *   - cube-1: cube, red, at (0, 0.5, 0), size 1
 *   - heart-1: heart, purple, at (-1.5, 0.5, 0), size 1.2
 *   Counts: cube 1, heart 1.
 */
export function describeScene(list, selectedId, groups = []) {
  const counts = {}; // { cube: 2, heart: 1 }
  const inGroup = new Map(); // object id -> its named group (a prefab or a build)
  for (const g of groups) for (const m of g.members) if (m.startsWith(`${g.id}/`)) inGroup.set(m, g);
  const loose = list.filter((o) => !inGroup.has(o.id));
  loose.forEach((o) => (counts[o.shape] = (counts[o.shape] ?? 0) + 1));
  // one line per object; "size" is the average of the x/y/z scale
  const lines = loose
    .map(
      (o) =>
        // reshaped objects only get one word: the model doesn't need thousands of vertex numbers
        `- ${o.id}: ${o.shape}${reshaped(o.mesh)}, ${colorWord(o.color)}, at (${o.position.map(round1).join(', ')}), size ${round1(avg(o.scale))}`,
    );
  for (const g of groups) {
    const members = list.filter((o) => g.members.includes(o.id));
    if (!members.length) continue;
    const named = members.filter((o) => inGroup.get(o.id) === g);
    if (!named.length) {
      lines.push(`- ${g.id}: group of ${members.map((o) => o.id).join(', ')}`);
      continue;
    }
    const base = g.id.replace(/-\d+$/, '');
    counts[base] = (counts[base] ?? 0) + 1;
    const at = [0, 1, 2].map((i) => round1(avg(named.map((o) => o.position[i]))));
    const parts = named.map((o) => `${o.id.slice(g.id.length + 1)} (${colorWord(o.color)} ${o.shape}${reshaped(o.mesh)})`);
    lines.push(`- ${g.id}: ${base} at (${at.join(', ')}), parts: ${parts.join(', ')}`);
  }
  const shown = lines.slice(0, MAX_LISTED);
  if (lines.length > MAX_LISTED) shown.push(`...and ${lines.length - MAX_LISTED} more`);
  const n = loose.length + new Set(inGroup.values()).size;
  return [
    `Scene: ${n} object${n === 1 ? '' : 's'}. Selected: ${selectedId ?? 'none'}.`,
    ...shown,
    `Counts: ${Object.entries(counts).map(([shape, k]) => `${shape} ${k}`).join(', ') || 'none'}.`,
  ].join('\n');
}
