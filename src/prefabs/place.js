// Puts a build into the real scene: free ground or next to something, next free group id.
import * as THREE from 'three';
import * as objects from '../scene/objects.js';
import * as groups from '../scene/groups.js';
import { groupBase } from './parts.js';
import { partsBox, partsToObjects } from './convert.js';
import { freeSpot, spotNextTo } from './layout.js';

/** Box around an object, or around a whole group ("house-1"). */
export function boxOf(id) {
  const box = new THREE.Box3();
  for (const x of groups.has(id) ? groups.members(id) : [id]) {
    const mesh = objects.get(x);
    if (mesh) box.expandByObject(mesh);
  }
  return box;
}

const rect = (b) => ({ x0: b.min.x, x1: b.max.x, z0: b.min.z, z1: b.max.z });

/** Footprints of everything on the floor; a group counts as one (nothing lands under a table). */
function footprints() {
  const boxes = groups.list().map((g) => boxOf(g.id));
  for (const { id } of objects.meshList().map((m) => m.userData)) if (!groups.idFor(id)) boxes.push(boxOf(id));
  return boxes.filter((b) => !b.isEmpty()).map(rect);
}

/** Next free id for this name ("house-2"), also skipping parts left over from an ungrouped house. */
function newGroupId(name) {
  const ids = objects.meshList().map((m) => m.userData.id);
  let id;
  do id = groups.newId(groupBase(name));
  while (ids.some((x) => x === id || x.startsWith(`${id}/`)));
  return id;
}

/**
 * The objects for a 'build' intent, placed in the scene (nothing is added yet).
 * @param {{ name: string, parts: any[], at?: 'free' | number[], nearId?: string, side?: string | null }} i
 */
export function buildData({ name, parts, at = 'free', nearId, side = null }) {
  const box = partsBox(parts);
  const size = box.getSize(new THREE.Vector3());
  const c = box.getCenter(new THREE.Vector3());
  const ground = -box.min.y;
  const target = nearId ? boxOf(nearId) : null;
  let offset;
  if (target && !target.isEmpty()) {
    if (side === 'on_top') {
      const t = target.getCenter(new THREE.Vector3());
      offset = [t.x - c.x, target.max.y + ground, t.z - c.z];
    } else {
      const [x, z] = spotNextTo(size.x, size.z, rect(target), side, footprints());
      offset = [x - c.x, ground, z - c.z];
    }
  } else if (Array.isArray(at)) offset = at;
  else {
    const [x, z] = freeSpot(size.x, size.z, footprints());
    offset = [x - c.x, ground, z - c.z];
  }
  const id = newGroupId(name);
  return { id, list: partsToObjects(id, parts, offset, objects.getDefaultColor()) };
}
