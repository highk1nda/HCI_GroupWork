// Central switchboard: every input says WHAT it wants (an intent), and this file decides
// HOW it happens. Scene changes become undoable commands; camera moves are done directly.
import { history } from '../commands/history.js';
import { AddObject } from '../commands/AddObject.js';
import { DeleteObject } from '../commands/DeleteObject.js';
import { TransformCmd } from '../commands/Transform.js';
import { SetColor } from '../commands/SetColor.js';
import { ClearAll } from '../commands/ClearAll.js';
import { BatchCommand } from '../commands/Batch.js';
import * as objects from '../scene/objects.js';
import * as selection from '../scene/selection.js';
import * as save from '../storage/save.js';
import { zoomBy, orbitBy } from '../scene/viewport.js';
import { sameTransform } from '../types.js';


/** Stores copied 3D objects in memory. */
let objectClipboard = [];
let pasteCount = 0;

/**
 * Copies selected objects while preserving their properties.
 * Stores copies in memory for later pasting.
 */
function copySelected() {
  const ids = selection.getAll();

  if (!ids.length) return false;

  objectClipboard = ids
    .filter(objects.has)
    .map((id) => structuredClone(objects.toData(id)));

  pasteCount = 0;

  return objectClipboard.length > 0;
}


/**
 * Intent -> Command. The ONLY function that creates commands; every input
 * (mouse, keyboard, later voice and gesture) goes through here.
 * select, zoom, orbit, undo, redo and save are handled directly and don't enter history.
 * @param {import('../types.js').Intent} i
 * @param {import('../types.js').Source} source
 */
export function dispatch(i, source) {
  switch (i.type) {
    case 'add': {
      const data = objects.newData(i.shape, i.color);
      history.execute(new AddObject(data, source));
      return selection.set(data.id);
    }
    case 'delete':
      if (!objects.has(i.id)) return;
      return history.execute(new DeleteObject(objects.toData(i.id), source));

    
    // Deletes all selected objects as one undoable action.
    case 'deleteSelected': {
      const ids = selection.getAll();

      if (!ids.length) return;

      if (ids.length === 1) {
        return dispatch({ type: 'delete', id: ids[0] }, source);
      }

      const commands = ids.map(
        (id) => new DeleteObject(objects.toData(id), source)
      );

      return history.execute(
        new BatchCommand(
          commands,
          `Delete ${ids.length} objects`,
          source
        )
      );
    }

    // Copies selected objects without changing the workspace.
    case 'copy':
      return copySelected();

    // Copies selected objects and removes them from the workspace.
    case 'cut': {
      if (!copySelected()) return;

      const commands = objectClipboard.map(
        (data) => new DeleteObject(data, source)
      );

      const label = commands.length === 1
        ? `Cut ${objectClipboard[0].shape}`
        : `Cut ${commands.length} objects`;

      return history.execute(
        new BatchCommand(commands, label, source)
      );
    }

    // Creates new objects using the copied data.
    case 'paste': {
      if (!objectClipboard.length) return;

      pasteCount += 1;
      const offset = 0.7 * pasteCount;

      const pasted = objectClipboard.map((data) => ({
        ...structuredClone(data),
        id: objects.newData(data.shape, data.color).id,
        position: [
          data.position[0] + offset,
          data.position[1],
          data.position[2] + offset
        ]
      }));

      const commands = pasted.map(
        (data) => new AddObject(data, source)
      );

      const label = pasted.length === 1
        ? `Paste ${pasted[0].shape}`
        : `Paste ${pasted.length} objects`;

      history.execute(
        new BatchCommand(commands, label, source)
      );

      return selection.setMany(
        pasted.map((data) => data.id)
      );
    }
    case 'transform':
      // skip "changes" that didn't move anything, so a plain click doesn't fill the history
      if (!objects.has(i.id) || sameTransform(i.before, i.after)) return;
      return history.execute(new TransformCmd(i.id, i.before, i.after, source));

    
    // Saves multiple object transformations as one undoable action.
    case 'transformMany': {
      const changes = i.changes.filter(
        (change) =>
          objects.has(change.id) &&
          !sameTransform(change.before, change.after)
      );

      if (!changes.length) return;

      const commands = changes.map(
        ({ id, before, after }) =>
          new TransformCmd(id, before, after, source)
      );

      const verb = {
        translate: 'Move',
        rotate: 'Rotate',
        scale: 'Scale'
      }[i.mode];

      const label = `${verb} ${changes.length} objects`;

      return history.execute(
        new BatchCommand(commands, label, source)
      );
    }

    case 'setColor': {
      if (!objects.has(i.id)) return;
      const oldColor = objects.toData(i.id).color;
      const newColor = i.color.toLowerCase();
      if (oldColor === newColor) return;
      return history.execute(new SetColor(i.id, oldColor, newColor, source));
    }
    case 'clear':
      if (!objects.count()) return;
      return history.execute(new ClearAll(objects.all(), source));
    case 'select':
      return selection.set(i.id);
    case 'zoom': // camera, not the scene: no history
      return zoomBy(1 / i.factor); // intent factor >1 = closer, zoomBy wants <1 for closer, so flip it
    case 'orbit':
      return orbitBy(i.degrees);
    case 'undo':
      return history.undo();
    case 'redo':
      return history.redo();
    case 'save':
      return save.saveScene();
  }
}
