// Undoable change to an object's shape (vertices moved, edge style changed, shape reset).
import * as objects from '../scene/objects.js';

/** @implements {import('../types.js').Command} */
export class EditMesh {
  /**
   * @param {string} id
   * @param {import('../types.js').MeshData | null} before  null = the plain preset
   * @param {import('../types.js').MeshData | null} after
   * @param {string} label  e.g. 'Move 3 vertices'
   * @param {import('../types.js').Source} source
   */
  constructor(id, before, after, label, source) {
    this.id = id;
    this.before = copy(before);
    this.after = copy(after);
    this.label = label;
    this.source = source;
    this.targetId = id;
  }

  /** Apply the new shape. */
  do() {
    objects.setMeshData(this.id, this.after);
  }

  /** Put the old shape back. */
  undo() {
    objects.setMeshData(this.id, this.before);
  }
}

/** Own copy, so later edits to the live mesh never change what undo restores. */
function copy(data) {
  if (!data) return null;
  return {
    positions: Float32Array.from(data.positions),
    shading: data.shading,
    ...(data.deform?.length && { deform: structuredClone(data.deform) }),
  };
}
