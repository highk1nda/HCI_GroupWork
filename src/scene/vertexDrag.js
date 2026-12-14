// Dragging the selected points of a shape in edit mode (editMode.js decides WHICH points):
// points of the cage, or handles of the bend / lattice (deformEdit.js).
// The gizmo drags an invisible pivot. Each frame we work out how the pivot moved since the
// drag started (one matrix: "delta") and copy that onto the points. A selected point gets
// all of it; with soft drag on, nearby points get part of it (falloff), which bends the shape.
// One drag = one undo step.
import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { scene, camera, renderer, controls } from './viewport.js';
import * as objects from './objects.js';
import { dispatch } from '../intents/dispatcher.js';
import * as deform from './deformEdit.js';
import { falloff, sameMeshData, edgePairs, surfaceDistances } from './meshMath.js';

const VERB = { translate: 'Move', rotate: 'Rotate', scale: 'Scale' };

/**
 * @typedef {{ id: string, mode: 'points'|'bend'|'lattice', picked: Set<number>, pinned: Set<number>,
 *   soft: boolean, radius: number, curve: string, connected: boolean }} DragTarget
 *   pinned points never move; soft / radius / curve / connected only matter for points
 */

/** @type {() => DragTarget | null} asks edit mode what is being edited right now */
let getTarget = () => null;
/** @type {TransformControls} */
let gizmo;
/** invisible point the gizmo drags */
let pivot;
/** see-through ball showing how far soft drag reaches */
let softBall;
/** set while a drag is running */
let drag = null;

export const isDragging = () => drag !== null;
export const gizmoUnderMouse = () => gizmo.axis !== null && !!gizmo.object; // hovering an arrow / ring
export const setGizmoEnabled = (on) => (gizmo.enabled = on);
export const setGizmoMode = (mode) => gizmo.setMode(mode); // W / E / R

/** Create the gizmo and the soft-drag ball. @param {() => DragTarget | null} target */
export function initVertexDrag(target) {
  getTarget = target;
  gizmo = new TransformControls(camera, renderer.domElement);
  gizmo.setSize(0.8);
  scene.add(gizmo.getHelper());
  pivot = new THREE.Object3D();
  scene.add(pivot);

  const ballLook = { color: 0xff9800, wireframe: true, transparent: true, opacity: 0.18, depthTest: false };
  softBall = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), new THREE.MeshBasicMaterial(ballLook));
  softBall.visible = false;
  scene.add(softBall);

  gizmo.addEventListener('dragging-changed', (e) => {
    controls.enabled = !e.value; // don't orbit the view while dragging points
  });
  gizmo.addEventListener('mouseDown', startDrag);
  gizmo.addEventListener('objectChange', previewDrag);
  gizmo.addEventListener('mouseUp', endDrag);
}

/** Points in object space -> world space, as one flat list x, y, z, x, y, z ... */
export function toWorld(id, local) {
  const mesh = objects.get(id);
  mesh.updateMatrixWorld(true);
  const out = new Float32Array(local.length);
  const v = new THREE.Vector3();
  for (let i = 0; i < out.length; i += 3) v.fromArray(local, i).applyMatrix4(mesh.matrixWorld).toArray(out, i);
  return out;
}

/** World-space position of every draggable point: the cage's points, or the bend / lattice handles. */
export function worldPositions(id, mode) {
  return toWorld(id, mode === 'points' ? objects.getCage(id).attributes.position.array : deform.handles(mode));
}

/** Put the gizmo in the middle of the selected points, or hide it when none are selected. */
export function placeGizmo() {
  const t = getTarget();
  if (!t || t.picked.size === 0) return hideGizmo();
  const world = worldPositions(t.id, t.mode);
  const center = new THREE.Vector3();
  for (const i of t.picked) center.add(new THREE.Vector3().fromArray(world, i * 3));
  pivot.position.copy(center.divideScalar(t.picked.size));
  pivot.quaternion.identity();
  pivot.scale.set(1, 1, 1);
  pivot.updateMatrixWorld(true);
  gizmo.attach(pivot);
  showSoftBall();
}

export function hideGizmo() {
  if (drag && drag.kind !== 'points') deform.endPreview(false);
  drag = null;
  gizmo.detach();
  softBall.visible = false;
}

/** Show / move / resize the soft-drag ball (call after soft drag settings change). */
export function showSoftBall() {
  const t = getTarget();
  softBall.visible = !!t && t.mode === 'points' && t.soft && t.picked.size > 0;
  softBall.position.copy(pivot.position);
  if (t) softBall.scale.setScalar(t.radius);
}

// ---------- the drag itself ----------

/** Mouse down on the gizmo: remember where every point starts and how strongly it will follow. */
function startDrag() {
  const t = getTarget();
  if (!t || t.picked.size === 0) return;
  const world = worldPositions(t.id, t.mode);
  const weights = new Float32Array(world.length / 3);
  const soft = t.mode === 'points' && t.soft;
  // along the surface: distances over the mesh edges, so it doesn't pull across gaps
  const along = soft && t.connected ? surfaceDistances(world, edgePairs(objects.getCage(t.id).index.array), t.picked, t.radius) : null;
  const p = new THREE.Vector3();
  const q = new THREE.Vector3();
  for (let i = 0; i < weights.length; i++) {
    if (t.pinned.has(i)) continue;
    if (t.picked.has(i)) weights[i] = 1;
    else if (along) weights[i] = falloff(along[i], t.radius, t.curve);
    else if (soft) {
      p.fromArray(world, i * 3);
      let nearest = Infinity; // distance to the closest selected point
      for (const j of t.picked) nearest = Math.min(nearest, p.distanceTo(q.fromArray(world, j * 3)));
      weights[i] = falloff(nearest, t.radius, t.curve);
    }
  }
  pivot.updateMatrixWorld(true);
  drag = {
    id: t.id,
    kind: t.mode,
    moved: false,
    count: t.picked.size,
    mode: gizmo.getMode(),
    world,
    weights,
    startInverse: pivot.matrixWorld.clone().invert(),
    before: objects.getMeshData(t.id),
    startPositions: Float32Array.from(objects.getCage(t.id).attributes.position.array),
  };
}

/** Every frame of the drag: move the points by how far the pivot moved (scaled by their weight). */
function previewDrag() {
  if (!drag) return;
  pivot.updateMatrixWorld(true);
  const delta = pivot.matrixWorld.clone().multiply(drag.startInverse); // how the pivot moved
  const toLocal = objects.get(drag.id).matrixWorld.clone().invert(); // world -> object space
  const local = drag.kind === 'points' ? objects.getCage(drag.id).attributes.position.array : deform.handles(drag.kind);
  const start = new THREE.Vector3();
  const moved = new THREE.Vector3();
  for (let i = 0; i < drag.weights.length; i++) {
    const w = drag.weights[i];
    if (w === 0) continue;
    start.fromArray(drag.world, i * 3);
    moved.copy(start).applyMatrix4(delta);
    if (moved.distanceToSquared(start) > 1e-12) drag.moved = true;
    start.lerp(moved, w).applyMatrix4(toLocal); // w = 1: full move, w = 0.3: 30% of it
    start.toArray(local, i * 3);
  }
  if (drag.kind === 'points') objects.refreshShape(drag.id);
  else if (drag.moved) deform.previewHandles(drag.kind, local);
  showSoftBall();
}

/** Mouse up: turn the whole drag into one undoable step. */
function endDrag() {
  if (!drag) return;
  const { id, kind, moved, count, mode, before, startPositions } = drag;
  drag = null;
  if (kind !== 'points') {
    const what = kind === 'bend' ? 'point' : 'handle';
    deform.endPreview(moved, `${kind === 'bend' ? 'Bend' : 'Lattice'}: ${VERB[mode].toLowerCase()} ${count === 1 ? what : `${count} ${what}s`}`);
    return placeGizmo();
  }
  const shading = before?.shading ?? objects.getShading(id);
  const after = { positions: Float32Array.from(objects.getCage(id).attributes.position.array), shading, ...(before?.deform && { deform: before.deform }) };
  // a click on the gizmo without moving: nothing to undo
  if (!sameMeshData({ ...after, positions: startPositions }, after)) {
    const what = count === 1 ? 'vertex' : `${count} vertices`;
    dispatch({ type: 'editMesh', id, before, after, label: `${VERB[mode]} ${what}` }, 'mouse');
  }
  placeGizmo(); // re-centre on the points' new spot
}
