// Shared contracts. Agreed in week 1 and frozen: every layer codes against these.
// (JSDoc instead of TypeScript: the same shapes, checked by the editor.)

/** @typedef {'cube'|'sphere'|'cone'|'cylinder'|'rod'|'heart'|'wedge'|'pyramid'} Shape */
/** @typedef {[number, number, number]} Vec3 */
/** @typedef {'mouse'|'keyboard'|'voice'|'gesture'|'ai'} Source */

/**
 * Plain data: what gets saved, undone and sent to an LLM later.
 * @typedef {object} SceneObject
 * @property {string} id         'cube-1', 'heart-2', or a named part of a group: 'house-1/roof'
 * @property {Shape} shape
 * @property {Vec3} position
 * @property {Vec3} rotation     radians (Euler XYZ)
 * @property {Vec3} scale
 * @property {string} color      '#4f8cff'
 * @property {MeshData} [mesh]   only on reshaped objects (edit mode); missing = the plain preset
 */

/** @typedef {'flat'|'auto'|'smooth'} Shading  edge style: sharp / sharp only at real corners / rounded */

/**
 * An edited shape: where every vertex of the shape's editable cage is (presets.editableBase),
 * in the object's own space, as x, y, z, x, y, z ...
 * @typedef {object} MeshData
 * @property {number[] | Float32Array} positions
 * @property {Shading} shading
 * @property {Deform[]} [deform]   bend / lattice on top of the points (stays editable)
 */

/**
 * @typedef {{ t: number, offset: Vec3, pinned?: boolean }} BendPoint  t: 0 = bottom, 1 = top; offset from the straight line
 * @typedef {{ type: 'bend', axis: 'x'|'y'|'z', mode: 'soft'|'hard', follow: boolean, points: BendPoint[] }} Bend
 * @typedef {{ type: 'lattice', res: Vec3, mode: 'soft'|'hard', offsets: number[] }} Lattice
 * @typedef {Bend | Lattice} Deform   in the object's own space
 */

/**
 * One shape of a prefab or an AI build, in metres (see src/prefabs/parts.js).
 * @typedef {{ name: string, shape: Shape, size: Vec3, at: Vec3, rotate?: Vec3, color: string, mesh?: MeshData }} Part
 */

/** @typedef {Pick<SceneObject, 'position'|'rotation'|'scale'>} Transform */


/**
 * What any input wants to happen (mouse, voice, gesture all emit these).
 * @typedef {{ type: 'add', shape: Shape, color?: string }
 *   | { type: 'build', name: string, parts: Part[], at?: 'free' | Vec3, nearId?: string, side?: string | null }
 *   | { type: 'delete', id: string, only?: boolean }   only = just this part, not its whole group
 *   | { type: 'select', id: string | null, part?: boolean }
 *   | { type: 'copy' }
 *   | { type: 'cut' }
 *   | { type: 'paste' }
 *   | { type: 'deleteSelected' }
 *   | { type: 'group' }
 *   | { type: 'ungroup' }
 *   | { type: 'transform', id: string, before: Transform, after: Transform }
 *   | { type: 'transformMany', mode: 'translate'|'rotate'|'scale', changes: {id: string, before: Transform, after: Transform}[] }
 *   | { type: 'setColor', id: string, color: string, only?: boolean }
 *   | { type: 'editMesh', id: string, before: MeshData | null, after: MeshData | null, label?: string }
 *   | { type: 'editDeform', id: string, before: Deform[], after: Deform[], label?: string }
 *   | { type: 'clear' }
 *   | { type: 'zoom', factor: number }
 *   | { type: 'orbit', degrees: number, pitchDegrees?: number }
 *   | { type: 'undo' } | { type: 'redo' } | { type: 'save' }} Intent
 */

/**
 * @typedef {object} Command
 * @property {string} label        shown in history panel: 'Scale cube'
 * @property {Source} source       icon in history panel
 * @property {string} [targetId]   small secondary text in the history panel
 * @property {string} [swatch]     color dot in the history panel
 * @property {() => void} do
 * @property {() => void} undo
 */

/** @type {readonly Shape[]} */
export const SHAPES = ['cube', 'sphere', 'cone', 'cylinder', 'rod', 'heart', 'wedge', 'pyramid'];

/** Button text from the mockup's Models row. */
export const SHAPE_LABELS = {
  cube: 'cube',
  sphere: 'sphere',
  cone: 'cone',
  cylinder: 'cyl',
  rod: 'rod',
  heart: 'heart',
  wedge: 'wedge',
  pyramid: 'pyramid',
};

/** The 8 fixed swatches from the mockup. */
export const PALETTE = [
  { name: 'red', hex: '#e53935' },
  { name: 'orange', hex: '#fb8c00' },
  { name: 'yellow', hex: '#fdd835' },
  { name: 'green', hex: '#43a047' },
  { name: 'blue', hex: '#1e88e5' },
  { name: 'purple', hex: '#8e24aa' },
  { name: 'white', hex: '#ffffff' },
  { name: 'black', hex: '#212121' },
];

/** Palette name for a hex color ('#e53935' -> 'red'), or the hex itself if it's not in the palette. @param {string} hex */
export function colorName(hex) {
  return PALETTE.find((c) => c.hex === hex.toLowerCase())?.name ?? hex;
}

/** Deep copy of a transform, so editing the copy never changes the original. @param {Transform} t @returns {Transform} */
export function cloneTransform(t) {
  return {
    position: [...t.position],
    rotation: [...t.rotation],
    scale: [...t.scale],
  };
}

/** Are two vectors equal? Uses a tiny tolerance because floats are never exact. @param {Vec3} a @param {Vec3} b */
export function sameVec(a, b, eps = 1e-6) {
  return Math.abs(a[0] - b[0]) < eps && Math.abs(a[1] - b[1]) < eps && Math.abs(a[2] - b[2]) < eps;
}

/** Same position, rotation and scale? @param {Transform} a @param {Transform} b */
export function sameTransform(a, b) {
  return sameVec(a.position, b.position) && sameVec(a.rotation, b.rotation) && sameVec(a.scale, b.scale);
}
