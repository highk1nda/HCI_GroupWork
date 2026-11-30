// All the 3D objects in the scene. Turns plain data into Three.js meshes and back,
// and tells the rest of the app when something was added, removed or changed.
import * as THREE from 'three';
import { scene } from './viewport.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { geometryFor, restHeight, createMaterial, editableBase } from './presets.js';
import { CREASE_ANGLE } from './meshMath.js';

/** Registry: id -> mesh. Commands only call these functions, so undo can rebuild from plain data. */
/** @type {Map<string, THREE.Mesh>} */
const meshes = new Map();
/** Per-shape id counters: cube-1, cube-2 ... */
const counters = {};
let defaultColor = '#1e88e5';

/** @typedef {'add'|'remove'|'update'|'clear'} ObjectsEvent */
/** @type {((event: ObjectsEvent, id: string | null) => void)[]} */
const listeners = [];

/** Subscribe to changes: fn(event, id) runs after every add/remove/update/clear. */
export function onObjectsChange(fn) {
  listeners.push(fn);
}

/** Tell every subscriber what changed. */
function emit(event, id) {
  for (const fn of listeners) fn(event, id);
}

export const has = (id) => meshes.has(id); // does this id exist?
export const get = (id) => meshes.get(id); // the mesh for an id
export const count = () => meshes.size; // how many objects
export const meshList = () => [...meshes.values()]; // all meshes (for click picking)

export const getDefaultColor = () => defaultColor; // color new objects get
/** Color for the next new object (palette click with nothing selected). */
export function setDefaultColor(color) {
  defaultColor = color;
  emit('update', null);
}

/**
 * Data for a new object: next id for the shape, sitting on the grid,
 * offset if something already stands at the origin.
 * @param {import('../types.js').Shape} shape
 * @param {string} [color]
 * @returns {import('../types.js').SceneObject}
 */
export function newData(shape, color) {
  const n = (counters[shape] ?? 0) + 1;
  counters[shape] = n;
  return {
    id: `${shape}-${n}`,
    shape,
    position: spawnPosition(shape),
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    color: (color ?? defaultColor).toLowerCase(),
  };
}

/** Closest free floor spot to the center, checked in rings 1.5 units apart. */
function spawnPosition(shape) {
  const y = restHeight(shape);
  const taken = meshList().map((m) => m.position);
  const step = 1.5;
  // ring 0 = the center, ring 1 = the 8 spots around it, ring 2 = the next square out, ...
  for (let ring = 0; ring < 10; ring++) {
    const spots = [];
    for (let i = -ring; i <= ring; i++) {
      for (let j = -ring; j <= ring; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) === ring) spots.push([i * step, j * step]); // only the edge of the square
      }
    }
    // try the spots closest to the center first (ties: right side first)
    spots.sort((a, b) => Math.hypot(...a) - Math.hypot(...b) || b[0] - a[0]);
    for (const [x, z] of spots) {
      // free = no object within 1.1 units on the floor
      if (taken.every((p) => Math.hypot(p.x - x, p.z - z) > 1.1)) return [x, y, z];
    }
  }
  return [0, y, 0];
}

/** Build a mesh from plain data and add it to the scene. @param {import('../types.js').SceneObject} data */
export function create(data) {
  if (meshes.has(data.id)) remove(data.id);
  const mesh = new THREE.Mesh(geometryFor(data.shape), createMaterial(data.color));
  // cage / meshData stay null until the shape is edited (see "Mesh editing" below)
  mesh.userData = { id: data.id, shape: data.shape, cage: null, meshData: null };
  mesh.position.fromArray(data.position);
  mesh.rotation.fromArray([...data.rotation, 'XYZ']);
  mesh.scale.fromArray(data.scale);
  scene.add(mesh);
  meshes.set(data.id, mesh);
  if (data.mesh) applyMeshData(mesh, data.mesh);

  // keep counters ahead of any id we see (redo, restore, load)
  const n = Number(data.id.split('-').pop());
  if (Number.isFinite(n)) counters[data.shape] = Math.max(counters[data.shape] ?? 0, n);

  emit('add', data.id);
}

/** Take an object out of the scene and free its material. */
export function remove(id) {
  const mesh = meshes.get(id);
  if (!mesh) return;
  scene.remove(mesh);
  /** @type {THREE.Material} */ (mesh.material).dispose(); // preset geometry is shared, keep it
  dropCage(mesh); // an edited shape has its own geometry: free that
  meshes.delete(id);
  emit('remove', id);
}

/** Remove everything and reset id counters (load / new scene). */
export function clear() {
  for (const id of [...meshes.keys()]) remove(id);
  for (const key of Object.keys(counters)) delete counters[key];
  emit('clear', null);
}

/** Read a mesh back into plain data (the reverse of create). @returns {import('../types.js').SceneObject} */
export function toData(id) {
  const mesh = meshes.get(id);
  if (!mesh) throw new Error(`No object ${id}`);
  const round = (v) => Math.round(v * 1e5) / 1e5; // cut float noise like 0.30000000004
  /** @type {import('../types.js').SceneObject} */
  const data = {
    id,
    shape: mesh.userData.shape,
    position: mesh.position.toArray().map(round),
    rotation: [mesh.rotation.x, mesh.rotation.y, mesh.rotation.z].map(round),
    scale: mesh.scale.toArray().map(round),
    color: '#' + /** @type {THREE.MeshStandardMaterial} */ (mesh.material).color.getHexString(),
  };
  // only edited shapes carry their vertices; untouched presets stay tiny
  const md = mesh.userData.meshData;
  if (md) data.mesh = { positions: Array.from(md.positions, round), shading: md.shading };
  return data;
}

/** Every object as plain data (used for saving). @returns {import('../types.js').SceneObject[]} */
export function all() {
  return [...meshes.keys()].map(toData);
}

/** Set an object's position, rotation and scale. @param {string} id @param {import('../types.js').Transform} t */
export function apply(id, t) {
  const mesh = meshes.get(id);
  if (!mesh) return;
  mesh.position.fromArray(t.position);
  mesh.rotation.set(t.rotation[0], t.rotation[1], t.rotation[2]);
  mesh.scale.fromArray(t.scale);
  emit('update', id);
}

/** Repaint an object. */
export function setColor(id, color) {
  const mesh = meshes.get(id);
  if (!mesh) return;
  /** @type {THREE.MeshStandardMaterial} */ (mesh.material).color.set(color);
  emit('update', id);
}

// ---------- Mesh editing ----------
// Untouched objects share one preset geometry per shape. The first time an object is
// edited it gets its own "cage": a welded copy of the shape whose vertices can be moved.
// What is drawn is made from the cage, with normals chosen by the shading:
//   flat   = every triangle lit on its own (hard edges everywhere)
//   smooth = normals averaged over neighbours (looks rounded)
//   auto   = hard where faces meet at more than CREASE_ANGLE, smooth elsewhere
// meshData ({ positions, shading }) is what gets saved and undone; it stays null
// until an edit is committed, so "just looking" in edit mode changes nothing.

/**
 * The editable vertices of an object (creates the cage on first use).
 * Moving its positions and then calling refreshShape() changes the shape on screen.
 * @returns {THREE.BufferGeometry | null}
 */
export function getCage(id) {
  const mesh = meshes.get(id);
  if (!mesh) return null;
  if (!mesh.userData.cage) {
    mesh.userData.cage = editableBase(mesh.userData.shape);
    rebuildDisplay(mesh);
  }
  return mesh.userData.cage;
}

/** Redraw after the cage's vertices were moved (live preview while dragging). */
export function refreshShape(id) {
  const mesh = meshes.get(id);
  if (!mesh?.userData.cage) return;
  mesh.userData.cage.attributes.position.needsUpdate = true;
  rebuildDisplay(mesh);
  emit('update', id);
}

/** Copy of the committed edit, or null for an untouched preset. @returns {import('../types.js').MeshData | null} */
export function getMeshData(id) {
  const md = meshes.get(id)?.userData.meshData;
  return md ? { positions: md.positions.slice(), shading: md.shading } : null;
}

/** Current edge style of an object (presets count as 'auto'). @returns {import('../types.js').Shading} */
export function getShading(id) {
  return meshes.get(id)?.userData.meshData?.shading ?? 'auto';
}

/**
 * Set an object's edited shape (null = back to the plain preset). Used by the EditMesh command.
 * @param {string} id
 * @param {import('../types.js').MeshData | null} data
 */
export function setMeshData(id, data) {
  const mesh = meshes.get(id);
  if (!mesh) return;
  applyMeshData(mesh, data);
  emit('update', id);
}

/** Back to the shared preset if nothing was ever committed (called when leaving edit mode). */
export function releaseCage(id) {
  const mesh = meshes.get(id);
  if (mesh && !mesh.userData.meshData) applyMeshData(mesh, null);
}

function applyMeshData(mesh, data) {
  if (!data) {
    dropCage(mesh);
    mesh.geometry = geometryFor(mesh.userData.shape);
    setFlat(mesh, false);
    return;
  }
  const cage = mesh.userData.cage ?? (mesh.userData.cage = editableBase(mesh.userData.shape));
  const pos = cage.attributes.position;
  if (data.positions.length !== pos.array.length) {
    // saved with a different vertex layout (e.g. the segment counts changed): keep the preset
    console.warn(`Ignoring saved shape for ${mesh.userData.id}: vertex count changed`);
    return applyMeshData(mesh, null);
  }
  pos.array.set(data.positions);
  pos.needsUpdate = true;
  mesh.userData.meshData = { positions: Float32Array.from(data.positions), shading: data.shading };
  rebuildDisplay(mesh);
}

/** Make the drawn geometry from the cage, with normals for the current shading. */
function rebuildDisplay(mesh) {
  const cage = mesh.userData.cage;
  const shading = mesh.userData.meshData?.shading ?? 'auto';
  const old = mesh.geometry;
  let display;
  if (shading === 'flat') {
    display = cage; // the material does the flat look itself
  } else if (shading === 'smooth') {
    display = cage.clone();
    display.computeVertexNormals();
  } else {
    display = toCreasedNormals(cage, THREE.MathUtils.degToRad(CREASE_ANGLE));
  }
  display.computeBoundingBox();
  display.computeBoundingSphere(); // needed for click picking after the shape changed
  mesh.geometry = display;
  setFlat(mesh, shading === 'flat');
  if (old !== display && old !== cage && old !== geometryFor(mesh.userData.shape)) old.dispose();
}

/** Throw away the object's own geometry (the preset one is shared and kept). */
function dropCage(mesh) {
  const { cage } = mesh.userData;
  if (!cage) return;
  if (mesh.geometry !== cage && mesh.geometry !== geometryFor(mesh.userData.shape)) mesh.geometry.dispose();
  cage.dispose();
  mesh.userData.cage = null;
  mesh.userData.meshData = null;
}

function setFlat(mesh, flat) {
  const material = /** @type {THREE.MeshStandardMaterial} */ (mesh.material);
  if (material.flatShading === flat) return;
  material.flatShading = flat;
  material.needsUpdate = true; // the shader has to be rebuilt for this
}
