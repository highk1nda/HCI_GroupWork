// Which object is selected. Handles clicking objects, the orange highlight box,
// and the move / rotate / scale handles (the "gizmo") you drag with the mouse.
import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { scene, camera, renderer, controls } from './viewport.js';
import * as objects from './objects.js';
import { dispatch } from '../intents/dispatcher.js';
import { cloneTransform } from '../types.js';

/** @typedef {'translate'|'rotate'|'scale'} GizmoMode */

/** @type {string | null} */
let selectedId = null;// Stores the last selected object
let selectedIds = new Set();// Stores all selected objects
/** @type {GizmoMode} */
let mode = 'translate';
/** @type {TransformControls} */
let gizmo;
/** @type {Map<string, THREE.BoxHelper>} */
const highlights = new Map(); // Stores orange highlight boxes

/** @type {import('../types.js').Transform | null} */
let dragBefore = null;

const listeners = [];
/** Subscribe: fn runs when the selection or gizmo mode changes. @param {() => void} fn */
export function onSelectionChange(fn) {
  listeners.push(fn);
}
const emit = () => listeners.forEach((fn) => fn());

export const get = () => selectedId; // id of the selected object, or null
export const getAll = () => [...selectedIds];// ids of all selected objects
export const getMode = () => mode; // current gizmo mode

/** Create the gizmo and hook up dragging and click picking. */
export function initSelection() {
  gizmo = new TransformControls(camera, renderer.domElement);
  gizmo.setMode(mode);
  scene.add(gizmo.getHelper());

  gizmo.addEventListener('dragging-changed', (e) => {
    controls.enabled = !e.value; // don't rotate the view while dragging an object
  });
  // One drag = one undo step: snapshot on mouseDown, commit before/after on mouseUp.
  gizmo.addEventListener('mouseDown', () => {
    dragBefore = selectedId && selectedIds.size === 1
    ? cloneTransform(objects.toData(selectedId))
    : null;
  });
  gizmo.addEventListener('objectChange', () => {
    highlights.get(selectedId)?.update();
  });
  gizmo.addEventListener('mouseUp', () => {
    if (!selectedId || !dragBefore) return;
    const before = dragBefore;
    dragBefore = null;
    const after = cloneTransform(objects.toData(selectedId));
    dispatch({ type: 'transform', id: selectedId, before, after }, 'mouse');
  });

  objects.onObjectsChange((event, id) => {
  // Remove deleted objects from the selection
    if (event === 'remove' && selectedIds.has(id)) {
      setMany(getAll().filter((selected) => objects.has(selected)));
    }

    // Update the orange outline when an object changes
    if (event === 'update') {
      highlights.get(id)?.update();
    }
  });

  initPicking();
}

/** Click an object to select it; click empty space to deselect. */
function initPicking() {
  const el = renderer.domElement;
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  // Shoot a ray from the camera through the mouse; return the id of the first object hit
  const pick = (e) => {
    const rect = el.getBoundingClientRect();
    // mouse pixels -> -1..1 on both axes (y flipped), which is what Three.js expects
    ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObjects(objects.meshList(), false)[0];
    return hit ? hit.object.userData.id : null;
  };

  // The gizmo's own pointerdown runs first (registered earlier), so gizmo.axis is fresh here.
  let down = null;
  el.addEventListener('pointerdown', (e) => {
    down = {
      x: e.clientX,
      y: e.clientY,
      button: e.button,
      ctrl: e.ctrlKey || e.metaKey,
      onGizmo: !!selectedId && gizmo.axis !== null
    };
  });
  el.addEventListener('pointerup', (e) => {
    const start = down;
    down = null;
    if (!start || start.button !== 0 || e.button !== 0 || start.onGizmo) return;
    // ignore clicks that were really orbit drags
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) return;
    const id = pick(e);

    if (start.ctrl || e.ctrlKey || e.metaKey) {
      if (id) toggle(id);// Ctrl + Left Click adds or removes an object
    } else {
      dispatch({ type: 'select', id }, 'mouse');// Normal Left Click selects only one object
    }
  });
  el.addEventListener('pointermove', (e) => {
    if (e.buttons || gizmo.dragging) return;
    // hand cursor over objects, normal cursor over the gizmo or empty space
    el.style.cursor = gizmo.axis !== null && selectedId ? '' : pick(e) ? 'pointer' : '';
  });
}


/**
 * Selects one object or clears the selection.
 * Keeps normal single-object selection working.
 */
export function set(id) {
  setMany(id ? [id] : []);
}

/**
 * Selects multiple objects and adds orange outlines.
 * The last selected object becomes the primary selection.
 */
export function setMany(ids) {
  const valid = [...new Set(ids)].filter((id) => objects.has(id));
  const previous = getAll();

  // Skip if selection hasn't changed
  if (
    valid.length === previous.length &&
    valid.every((id, i) => id === previous[i])
  ) return;

  selectedIds = new Set(valid);
  selectedId = valid.at(-1) ?? null;

  // Remove previous highlight boxes
  for (const helper of highlights.values()) {
    scene.remove(helper);
    helper.dispose();
  }
  highlights.clear();

  // Add an orange outline to every selected object
  for (const id of valid) {
    const helper = new THREE.BoxHelper(objects.get(id), 0xff9800);
    highlights.set(id, helper);
    scene.add(helper);
  }

  // Show transform controls only when one object is selected
  if (valid.length === 1) {
    gizmo.attach(objects.get(selectedId));
  } else {
    gizmo.detach();
  }

  emit();
}

/**
 * Ctrl + Left Click adds or removes an object from selection.
 */
export function toggle(id) {
  if (!objects.has(id)) return;

  const ids = getAll();

  if (selectedIds.has(id)) {
    setMany(ids.filter((item) => item !== id));
  } else {
    setMany([...ids, id]);
  }
}


/** Switch the gizmo between move, rotate and scale (W / E / R). @param {GizmoMode} next */
export function setMode(next) {
  mode = next;
  gizmo.setMode(next);
  emit();
}
