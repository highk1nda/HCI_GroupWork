// Dragging the selected points of a shape in edit mode (editMode.js decides WHICH points).
// The gizmo drags an invisible pivot. Each frame we work out how the pivot moved since the
// drag started (one matrix: "delta") and copy that onto the points. A selected point gets
// all of it; with soft drag on, nearby points get part of it (falloff), which bends the shape.
// One drag = one undo step.
import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { scene, camera, renderer, controls } from './viewport.js';
import * as objects from './objects.js';
import { dispatch } from '../intents/dispatcher.js';
import { falloff, sameMeshData } from './meshMath.js';

const VERB = { translate: 'Move', rotate: 'Rotate', scale: 'Scale' };

/** @typedef {{ id: string, picked: Set<number>, soft: boolean, radius: number }} DragTarget */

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

/** World-space position of every point of an object's cage, as one flat list x, y, z, x, y, z ... */
export function worldPositions(id) {
  const mesh = objects.get(id);
  mesh.updateMatrixWorld(true);
  const pos = objects.getCage(id).attributes.position;
  const out = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i)
      .applyMatrix4(mesh.matrixWorld)
      .toArray(out, i * 3);
  }
  return out;
}

/** Put the gizmo in the middle of the selected points, or hide it when none are selected. */
export function placeGizmo() {
  const t = getTarget();
  if (!t || t.picked.size === 0) return hideGizmo();
  const world = worldPositions(t.id);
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
  drag = null;
  gizmo.detach();
  softBall.visible = false;
}

/** Show / move / resize the soft-drag ball (call after soft drag settings change). */
export function showSoftBall() {
  const t = getTarget();
  softBall.visible = !!t && t.soft && t.picked.size > 0;
  softBall.position.copy(pivot.position);
  if (t) softBall.scale.setScalar(t.radius);
}

// ---------- the drag itself ----------

/** Mouse down on the gizmo: remember where every point starts and how strongly it will follow. */
function startDrag() {
  const t = getTarget();
  if (!t || t.picked.size === 0) return;
  const world = worldPositions(t.id);
  const weights = new Float32Array(world.length / 3);
  const p = new THREE.Vector3();
  const q = new THREE.Vector3();
  for (let i = 0; i < weights.length; i++) {
    if (t.picked.has(i)) weights[i] = 1;
    else if (t.soft) {
      p.fromArray(world, i * 3);
      let nearest = Infinity; // distance to the closest selected point
      for (const j of t.picked) nearest = Math.min(nearest, p.distanceTo(q.fromArray(world, j * 3)));
      weights[i] = falloff(nearest, t.radius);
    }
  }
  pivot.updateMatrixWorld(true);
  drag = {
    id: t.id,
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
  const pos = objects.getCage(drag.id).attributes.position;
  const start = new THREE.Vector3();
  const moved = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const w = drag.weights[i];
    if (w === 0) continue;
    start.fromArray(drag.world, i * 3);
    moved.copy(start).applyMatrix4(delta);
    start.lerp(moved, w).applyMatrix4(toLocal); // w = 1: full move, w = 0.3: 30% of it
    pos.setXYZ(i, start.x, start.y, start.z);
  }
  objects.refreshShape(drag.id);
  showSoftBall();
}

/** Mouse up: turn the whole drag into one undoable step. */
function endDrag() {
  if (!drag) return;
  const { id, count, mode, before, startPositions } = drag;
  drag = null;
  const shading = before?.shading ?? objects.getShading(id);
  const after = { positions: Float32Array.from(objects.getCage(id).attributes.position.array), shading };
  // a click on the gizmo without moving: nothing to undo
  if (!sameMeshData({ positions: startPositions, shading }, after)) {
    const what = count === 1 ? 'vertex' : `${count} vertices`;
    dispatch({ type: 'editMesh', id, before, after, label: `${VERB[mode]} ${what}` }, 'mouse');
  }
  placeGizmo(); // re-centre on the points' new spot
}
