import * as objects from '../scene/objects.js';
import * as groups from '../scene/groups.js';
import * as selection from '../scene/selection.js';
import { history } from '../commands/history.js';
import { toast } from '../ui/statusBar.js';
import { SHAPES } from '../types.js';
import { isMeshData } from '../scene/meshMath.js';

// Saving and loading: autosave in the browser, download / upload of scene.json, New scene.
// Save the scene, not the history: the format stays tiny and stable.
const STORAGE_KEY = 'demo3d.scene';

/** Save objects and their group membership. */
export function serialize() {
  const list = objects.all();

  return {
    version: 1,
    objects: list,
    groups: groups.serialize(
      new Set(list.map((o) => o.id))
    )
  };
}


/** Autosave to localStorage (called on every history change). */
export function toLocal() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(serialize()));
  } catch {
    // storage blocked or full: the editor keeps working without autosave
  }
}

/** Restore the autosaved scene on page load. Returns true if anything was restored. */
export function restore() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    replaceScene(validate(JSON.parse(raw)));
    return objects.count() > 0;
  } catch (err) {
    console.warn('Ignoring unreadable autosave', err);
    return false;
  }
}

/** Save button / Ctrl+S: autosave now and download scene.json. */
export function saveScene() {
  toLocal();
  // make a temporary file link in memory and "click" it to start the download
  const blob = new Blob([JSON.stringify(serialize(), null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'scene.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Saved · scene.json downloaded');
}


/** Load a saved scene, including object groups. */
export async function loadFile(file) {
  try {
    const data = validate(JSON.parse(await file.text()));

    replaceScene(data);
    history.clear();
    toLocal();

    toast(
      `Loaded ${file.name} · ${data.objects.length} object${data.objects.length === 1 ? '' : 's'}`
    );
  } catch (err) {
    console.warn(err);
    toast(`Couldn't load ${file.name}: ${err.message}`);
  }
}


/** New button: empty scene, empty history. */
export function clearScene() {
  replaceScene({ objects: [], groups: [] });
  history.clear();
  toLocal();
}


/** Replace scene objects and restore their groups. */
function replaceScene(data) {
  selection.set(null);

  // Remove old objects and group information
  objects.clear();
  groups.clear();

  // Restore all saved objects
  data.objects.forEach(objects.create);

  // Restore their group relationships
  groups.restore(data.groups);
}



/**
 * Validate saved objects and group membership.
 * Older version 1 saves without groups still work.
 */
function validate(data) {
  if (
    !data ||
    data.version !== 1 ||
    !Array.isArray(data.objects)
  ) {
    throw new Error('not a version 1 scene file');
  }

  const isVec3 = (v) =>
    Array.isArray(v) &&
    v.length === 3 &&
    v.every(Number.isFinite);

  const ids = new Set();

  // Validate all 3D objects
  const list = data.objects.map((o, n) => {
    const ok =
      o &&
      typeof o.id === 'string' &&
      !ids.has(o.id) &&
      SHAPES.includes(o.shape) &&
      isVec3(o.position) &&
      isVec3(o.rotation) &&
      isVec3(o.scale) &&
      /^#[0-9a-f]{6}$/i.test(o.color) &&
      (o.mesh === undefined || isMeshData(o.mesh)); // reshaped objects also carry their points

    if (!ok) {
      throw new Error(`object ${n + 1} is invalid`);
    }

    ids.add(o.id);

    return {
      id: o.id,
      shape: o.shape,
      position: o.position,
      rotation: o.rotation,
      scale: o.scale,
      color: o.color.toLowerCase(),
      ...(o.mesh && {
        mesh: {
          positions: o.mesh.positions,
          shading: o.mesh.shading,
          ...(o.mesh.deform?.length && { deform: o.mesh.deform })
        }
      })
    };
  });

  // Older save files may not have a groups property
  const savedGroups = data.groups ?? [];

  if (!Array.isArray(savedGroups)) {
    throw new Error('invalid groups');
  }

  const grouped = new Set();
  const groupIds = new Set();

  // Validate group relationships
  const validGroups = savedGroups.map((g) => {
    if (
      !g ||
      typeof g.id !== 'string' ||
      !/^[a-z0-9][a-z0-9-]*-[1-9]\d*$/.test(g.id) ||
      ids.has(g.id) ||
      groupIds.has(g.id) ||
      !Array.isArray(g.members) ||
      g.members.length < 2 ||
      g.members.some(
        (id) =>
          typeof id !== 'string' ||
          !ids.has(id) ||
          grouped.has(id)
      ) ||
      new Set(g.members).size !== g.members.length
    ) {
      throw new Error('invalid group membership');
    }

    groupIds.add(g.id);

    for (const id of g.members) {
      grouped.add(id);
    }

    return {
      id: g.id,
      members: [...g.members]
    };
  });

  return {
    objects: list,
    groups: validGroups
  };
}

