// Central switchboard: every input says WHAT it wants (an intent), and this file decides
// HOW it happens. Scene changes become undoable commands; camera moves are done directly.
import { history } from '../commands/history.js';
import { AddObject } from '../commands/AddObject.js';
import { DeleteObject } from '../commands/DeleteObject.js';
import { TransformCmd } from '../commands/Transform.js';
import { SetColor } from '../commands/SetColor.js';
import { ClearAll } from '../commands/ClearAll.js';
import { BatchCommand } from '../commands/Batch.js';
import { GroupObjects, UngroupObjects } from '../commands/GroupObjects.js';
import { EditMesh } from '../commands/EditMesh.js';
import { sameMeshData, sameDeform } from '../scene/meshMath.js';
import * as groups from '../scene/groups.js';
import * as objects from '../scene/objects.js';
import * as selection from '../scene/selection.js';
import * as save from '../storage/save.js';
import { buildData } from '../prefabs/place.js';
import { EditDeform } from '../commands/EditDeform.js';
import { zoomBy, orbitBy } from '../scene/viewport.js';
import { sameTransform } from '../types.js';


/** Stores copied objects and their group membership. */
let objectClipboard = { objects: [], groups: [] };
let pasteCount = 0;

/** Checks whether copied objects are available to paste. */
export const canPaste = () => objectClipboard.objects.length > 0;


/** The selected objects: whole groups, or just the one part that was picked inside a group. */
const selectedObjects = () =>
  (selection.isPart() ? selection.getAll() : groups.expand(selection.getAll())).filter(objects.has);


/**
 * Copies selected objects and their group membership.
 * Pasted groups remain separate from the originals.
 */
function copySelected() {
  const ids = selectedObjects();

  if (!ids.length) return false;

  const copiedIds = ids.filter(objects.has);
  const copiedSet = new Set(copiedIds);

  objectClipboard = {
    objects: copiedIds.map((id) =>
      structuredClone(objects.toData(id))
    ),

    groups: groups.containing(copiedIds).filter((group) =>
      group.members.every((member) => copiedSet.has(member))
    )
  };

  pasteCount = 0;

  return canPaste();
}


/**
 * Deletes objects and removes their group membership.
 * If only part of a group is deleted, the rest stays a group.
 * Undo restores both the objects and their original groups.
 */
function deleteObjects(ids, source, label) {
  const validIds = [...new Set(ids)].filter(objects.has);

  if (!validIds.length) return;

  const affectedGroups = groups.containing(validIds);
  const commands = [];

  if (affectedGroups.length) {
    commands.push(new UngroupObjects(affectedGroups, source));
  }

  for (const id of validIds) {
    commands.push(
      new DeleteObject(objects.toData(id), source)
    );
  }

  for (const group of affectedGroups) {
    const rest = group.members.filter((id) => !validIds.includes(id));
    if (rest.length >= 2) commands.push(new GroupObjects(group.id, rest, source));
  }

  return history.execute(
    commands.length === 1
      ? commands[0]
      : new BatchCommand(commands, label, source)
  );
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

    
    // A prefab or an AI build: all parts at once, as one named group ("house-1").
    case 'build': {
      const { id, list } = buildData(i);
      const commands = list.map((data) => new AddObject(data, source));
      if (list.length > 1) commands.push(new GroupObjects(id, list.map((d) => d.id), source));
      history.execute(new BatchCommand(commands, `Add ${id}`, source));
      return selection.setMany(list.map((d) => d.id));
    }

    case 'delete': {
      if (!objects.has(i.id)) return;

      const ids = i.only ? [i.id] : groups.membersFor(i.id);

      return deleteObjects(
        ids,
        source,
        i.only ? `Delete ${i.id}` : `Delete ${ids.length} objects`
      );
    }

  
// Deletes all selected objects and groups as one undoable action.
    case 'deleteSelected': {
      const ids = selectedObjects();

      return deleteObjects(
        ids,
        source,
        `Delete ${ids.length} objects`
      );
    }


    // Copies selected objects without changing the workspace.
    case 'copy':
      return copySelected();

// Copies selected objects and removes them from the workspace.
    case 'cut': {
      if (!copySelected()) return;

      const ids = objectClipboard.objects.map((data) => data.id);

      const label = ids.length === 1
        ? `Cut ${objectClipboard.objects[0].shape}`
        : `Cut ${ids.length} objects`;

      return deleteObjects(ids, source, label);
    }


    // Creates new objects using the copied data.
    
    case 'paste': {
      if (!canPaste()) return;

      pasteCount += 1;
      const offset = 0.7 * pasteCount;
      const idMap = new Map();
      // named groups stay named: house-1 and house-1/roof become house-2 and house-2/roof
      const groupIds = new Map(
        objectClipboard.groups.map((g) => [g.id, groups.newId(g.id.replace(/-\d+$/, ''))])
      );

      const pasted = objectClipboard.objects.map((data) => {
        const [owner, part] = data.id.split('/');
        const id = part && groupIds.has(owner)
          ? `${groupIds.get(owner)}/${part}`
          : objects.newData(data.shape, data.color).id;
        idMap.set(data.id, id);

        return {
          ...structuredClone(data),
          id,
          position: [
            data.position[0] + offset,
            data.position[1],
            data.position[2] + offset
          ]
        };
      });

      /** @type {import('../types.js').Command[]} */
      const commands = pasted.map(
        (data) => new AddObject(data, source)
      );

      // Recreate groups with new object IDs
      for (const group of objectClipboard.groups) {
        commands.push(
          new GroupObjects(
            groupIds.get(group.id),
            group.members.map((member) => idMap.get(member)),
            source
          )
        );
      }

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


// Group selected objects into one group
    case 'group': {
      const ids = selection.getAll().filter(objects.has);

      if (!groups.canGroup(ids)) return;

      return history.execute(
        new GroupObjects(groups.newId(), ids, source)
      );
    }

    // Ungroup selected objects without deleting them
    case 'ungroup': {
      const selected = groups.containing(selection.getAll());

      if (!selected.length) return;

      return history.execute(
        new UngroupObjects(selected, source)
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

    //change the color of all objects in a group with one action.
    case 'setColor': {
      if (!objects.has(i.id)) return;

      const newColor = i.color.toLowerCase();

      const changes = (i.only ? [i.id] : groups.membersFor(i.id))
        .filter(objects.has)
        .map((id) => ({
          id,
          oldColor: objects.toData(id).color
        }))
        .filter(({ oldColor }) => oldColor !== newColor);

      if (!changes.length) return;

      const commands = changes.map(({ id, oldColor }) =>
        new SetColor(id, oldColor, newColor, source)
      );

      return history.execute(
        commands.length === 1
          ? commands[0]
          : new BatchCommand(
              commands,
              `Change color of ${commands.length} objects`,
              source
            )
      );
    }

    // Reshaping in edit mode (moved vertices, edge style, reset). before/after are whole
    // vertex lists: a few thousand numbers at most, so a full copy keeps undo simple.
    case 'editMesh': {
      if (!objects.has(i.id) || sameMeshData(i.before, i.after)) return;
      return history.execute(new EditMesh(i.id, i.before, i.after, i.label ?? 'Edit mesh', source));
    }

    // Bend / lattice settings (handle moved, point added, Soft / Hard ...)
    case 'editDeform': {
      if (!objects.has(i.id) || sameDeform(i.before, i.after)) return;
      return history.execute(new EditDeform(i.id, i.before, i.after, i.label ?? 'Bend shape', source));
    }

   //This allows Clear Scene to remove both objects and groups while preserving the ability to undo.
    case 'clear': {
      if (!objects.count()) return;

      const allObjects = objects.all();

      const affectedGroups = groups.containing(
        allObjects.map((data) => data.id)
      );

      const clearCommand = new ClearAll(allObjects, source);

      if (!affectedGroups.length) {
        return history.execute(clearCommand);
      }

      return history.execute(
        new BatchCommand(
          [
            new UngroupObjects(affectedGroups, source),
            clearCommand
          ],
          'Clear scene',
          source
        )
      );
    }

    case 'select':
      return i.part && i.id ? selection.setPart(i.id) : selection.set(i.id);
    case 'zoom': // camera, not the scene: no history
      return zoomBy(1 / i.factor); // intent factor >1 = closer, zoomBy wants <1 for closer, so flip it
    case 'orbit':
      return orbitBy(i.degrees, i.pitchDegrees ?? 0);
    case 'undo':
      return history.undo();
    case 'redo':
      return history.redo();
    case 'save':
      return save.saveScene();
  }
}
