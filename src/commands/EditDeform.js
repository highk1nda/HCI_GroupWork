// Undoable change to an object's bend / lattice settings (the points themselves stay as they are).
import * as objects from '../scene/objects.js';

/** @implements {import('../types.js').Command} */
export class EditDeform {
  /**
   * @param {string} id
   * @param {import('../types.js').Deform[]} before  [] = not deformed
   * @param {import('../types.js').Deform[]} after
   * @param {string} label  e.g. 'Bend: move point'
   * @param {import('../types.js').Source} source
   */
  constructor(id, before, after, label, source) {
    this.id = id;
    this.before = structuredClone(before);
    this.after = structuredClone(after);
    this.label = label;
    this.source = source;
    this.targetId = id;
  }

  /** Apply the new settings. */
  do() {
    objects.setDeform(this.id, this.after);
  }

  /** Put the old settings back. */
  undo() {
    objects.setDeform(this.id, this.before);
  }
}
