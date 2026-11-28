
import * as groups from '../scene/groups.js';

/**
 * Groups multiple objects into one logical group.
 * Supports undo and redo through the history system.
 */
export class GroupObjects {
  constructor(id, members, source) {
    this.id = id;
    this.members = [...members];
    this.source = source;
    this.label = `Group ${members.length} objects`;
    this.targetId = id;
  }

  // Groups the selected objects
  do() {
    groups.set(this.id, this.members);
  }

  // Undoes grouping
  undo() {
    groups.remove(this.id);
  }
}

/**
 * Separates grouped objects without deleting them.
 * Undo restores their original group membership.
 */
export class UngroupObjects {
  constructor(entries, source) {
    this.entries = entries.map(({ id, members }) => ({
      id,
      members: [...members]
    }));

    this.source = source;
    this.label = this.entries.length === 1
      ? 'Ungroup objects'
      : `Ungroup ${this.entries.length} groups`;
  }

  // Removes the selected groups
  do() {
    for (const group of this.entries) {
      groups.remove(group.id);
    }
  }

  // Restores the groups when undoing
  undo() {
    for (const group of this.entries) {
      groups.set(group.id, group.members);
    }
  }
}
