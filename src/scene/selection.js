// Which object is selected. Handles clicking objects, the orange highlight box,
// and the move / rotate / scale handles (the "gizmo") you drag with the mouse.
import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { scene, camera, renderer, controls } from './viewport.js';
import * as objects from './objects.js';
import * as groups from './groups.js';
import { dispatch } from '../intents/dispatcher.js';
import { cloneTransform } from '../types.js';

/** @typedef {'translate'|'rotate'|'scale'} GizmoMode */

/** @type {string | null} */
let selectedId = null;// Stores the last selected object
let selectedIds = new Set();// Stores all selected objects
let partOnly = false; // true when one part inside a group was picked (double-click)
/** @type {GizmoMode} */
let mode = 'translate';
/** @type {TransformControls} */
let gizmo;
/** @type {Map<string, THREE.BoxHelper>} */
const highlights = new Map(); // Stores orange highlight boxes

/** @type {import('../types.js').Transform | null} */
let dragBefore = null;

/** True while edit mode owns the mouse: no object picking, no object gizmo. */
let paused = false;

/** Shared transformation point for multiple selected objects. */
/** @type {THREE.Object3D} */
let groupPivot;

/** Stores original object positions during group dragging. */
let groupDrag = null;

/** Places the shared gizmo at the center of selected objects. */
function resetGroupPivot() {
  if (!groupPivot || selectedIds.size < 2) return;

  const selected = getAll().map(objects.get).filter(Boolean);
  if (!selected.length) return;

  groupPivot.position.set(0, 0, 0);

  for (const mesh of selected) {
    groupPivot.position.add(mesh.position);
  }

  groupPivot.position.divideScalar(selected.length);
  groupPivot.quaternion.identity();
  groupPivot.scale.set(1, 1, 1);
  groupPivot.updateMatrixWorld(true);
}

/** Moves, rotates or scales all selected objects together. */
function previewGroupTransform() {
  if (!groupDrag) return;

  const { entries, center, dragMode } = groupDrag;

  const translation = groupPivot.position.clone().sub(center);
  const rotation = groupPivot.quaternion.clone();
  const scale = groupPivot.scale.clone();

  for (const entry of entries) {
    const mesh = objects.get(entry.id);
    if (!mesh) continue;

    mesh.position.copy(entry.position);
    mesh.quaternion.copy(entry.quaternion);
    mesh.scale.copy(entry.scale);

    if (dragMode === 'translate') {
      mesh.position.add(translation);
    } else if (dragMode === 'rotate') {
      mesh.position.sub(center).applyQuaternion(rotation).add(center);
      mesh.quaternion.premultiply(rotation);
    } else if (dragMode === 'scale') {
      mesh.position.sub(center).multiply(scale).add(center);
      mesh.scale.multiply(scale);
    }

    mesh.updateMatrixWorld(true);
    highlights.get(entry.id)?.update();
  }
}

const listeners = [];

let onRightClick = () => {};

/** Set the callback for the canvas right-click menu. */
export function onContextMenu(fn) {
  onRightClick = fn;
}


/**
 * Open the existing context menu using the virtual hand mouse.
 * Uses the cursor's screen position to find the 3D object.
 */
export function openContextMenuAt(clientX, clientY) {
  if (paused || !renderer?.domElement) return;

  const rect = renderer.domElement.getBoundingClientRect();

  // Only allow right-clicks inside the 3D canvas.
  if (
    clientX < rect.left ||
    clientX > rect.right ||
    clientY < rect.top ||
    clientY > rect.bottom ||
    !rect.width ||
    !rect.height
  ) {
    return;
  }

  // Convert the cursor's screen position to Three.js coordinates.
  const ndc = new THREE.Vector2(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1
  );

  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(ndc, camera);

  // Check which 3D object is underneath the cursor.
  const hit = raycaster.intersectObjects(
    objects.meshList(),
    false
  )[0];

  const id = hit?.object?.userData?.id ?? null;

  // Preserve multi-selection if the object is already selected.
  if (id && !selectedIds.has(id)) {
    set(id);
  }

  // Open the existing object context menu.
  onRightClick(clientX, clientY);
}


/** Subscribe: fn runs when the selection or gizmo mode changes. @param {() => void} fn */
export function onSelectionChange(fn) {
  listeners.push(fn);
}
const emit = () => listeners.forEach((fn) => fn());

export const get = () => selectedId; // id of the selected object, or null
export const getAll = () => [...selectedIds];// ids of all selected objects
export const isPart = () => partOnly; // one part inside a group is selected, not the whole group
export const getMode = () => mode; // current gizmo mode

/**
 * Hand the mouse over to edit mode (true) or take it back (false).
 * The selection itself is kept, only clicks and the object gizmo are switched off.
 */
export function setPaused(value) {
  paused = value;
  attachGizmo();
}

/** Create the gizmo and hook up dragging and click picking. */
export function initSelection() {
  gizmo = new TransformControls(camera, renderer.domElement);
  gizmo.setMode(mode);
  scene.add(gizmo.getHelper());

  // Create an invisible pivot for transforming multiple objects
  groupPivot = new THREE.Object3D();
  scene.add(groupPivot);

  gizmo.addEventListener('dragging-changed', (e) => {
    controls.enabled = !e.value; // don't rotate the view while dragging an object
  });
  // One drag = one undo step: snapshot on mouseDown, commit before/after on mouseUp.
  
// Save original transforms when dragging starts
  gizmo.addEventListener('mouseDown', () => {
    if (selectedIds.size > 1) {
      groupPivot.updateMatrixWorld(true);

      groupDrag = {
        dragMode: mode,
        center: groupPivot.position.clone(),
        entries: getAll().filter(objects.has).map((id) => {
          const mesh = objects.get(id);

          return {
            id,
            before: cloneTransform(objects.toData(id)),
            position: mesh.position.clone(),
            quaternion: mesh.quaternion.clone(),
            scale: mesh.scale.clone()
          };
        })
      };

      dragBefore = null;
    } else {
      groupDrag = null;
      dragBefore = selectedId
        ? cloneTransform(objects.toData(selectedId))
        : null;
    }
  });

  // Update the selected objects while dragging
  gizmo.addEventListener('objectChange', () => {
    if (groupDrag) {
      previewGroupTransform();
    } else if (selectedId) {
      highlights.get(selectedId)?.update();
    }
  });

  // Save the transformation when dragging finishes
  gizmo.addEventListener('mouseUp', () => {
    if (groupDrag) {
      const { dragMode, entries } = groupDrag;

      const changes = entries
        .filter((entry) => objects.has(entry.id))
        .map((entry) => ({
          id: entry.id,
          before: entry.before,
          after: cloneTransform(objects.toData(entry.id))
        }));

      groupDrag = null;
      resetGroupPivot();

      dispatch({
        type: 'transformMany',
        mode: dragMode,
        changes
      }, 'mouse');

      return;
    }

    // Single-object transformation stays unchanged
    if (!selectedId || !dragBefore) return;

    const before = dragBefore;
    dragBefore = null;
    const after = cloneTransform(objects.toData(selectedId));

    dispatch({
      type: 'transform',
      id: selectedId,
      before,
      after
    }, 'mouse');
  });


  objects.onObjectsChange((event, id) => {
  // Remove deleted objects from the selection
    if (event === 'remove' && selectedIds.has(id)) {
      apply(getAll().filter((selected) => objects.has(selected)), false);
    }

    // Update the orange outline when an object changes
    if (event === 'update') {
      highlights.get(id)?.update();

  // Reposition the group gizmo after undo or redo
      if (selectedIds.size > 1 && !groupDrag) {
        resetGroupPivot();
      }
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
  
  // Allow Ctrl+click selection even when the gizmo overlaps an object.
  let pausedGizmoForMulti = false;

  el.addEventListener('pointerdown', (e) => {
    if (e.button === 0 && (e.ctrlKey || e.metaKey) && gizmo.enabled) {
      gizmo.enabled = false;
      pausedGizmoForMulti = true;
    }
  }, true);

  // Restore the gizmo after the mouse button is released.
  const resumeGizmo = () => {
    if (pausedGizmoForMulti) {
      gizmo.enabled = true;
      pausedGizmoForMulti = false;
    }
  };

  window.addEventListener('pointerup', resumeGizmo);
  window.addEventListener('pointercancel', resumeGizmo);
  window.addEventListener('blur', resumeGizmo);

  let down = null;
  el.addEventListener('pointerdown', (e) => {
    const multiSelect = e.ctrlKey || e.metaKey;

    down = {
      x: e.clientX,
      y: e.clientY,
      button: e.button,
      ctrl: multiSelect,
      onGizmo: !multiSelect && !!selectedId && gizmo.axis !== null
    };
  });

  el.addEventListener('pointerup', (e) => {
    const start = down;
    down = null;
    if (paused) return; // edit mode handles its own clicks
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

  // Double-click a grouped object: pick just that part ("the roof"), not the whole group.
  el.addEventListener('dblclick', (e) => {
    if (paused || e.button !== 0 || e.ctrlKey || e.metaKey || gizmo.axis !== null) return;
    const id = pick(e);
    if (id && groups.idFor(id)) dispatch({ type: 'select', id, part: true }, 'mouse');
  });

  // Open the object context menu with right-click.
  
  // Right-click menu opens only after a short RMB click.
  // Holding RMB or dragging the camera will not open it.

  let rightPress = null;

  const RIGHT_CLICK_MAX_MS = 350;
  const RIGHT_CLICK_MOVE_PX = 5;

  // Remember when RMB is pressed.
  el.addEventListener('pointerdown', (e) => {
    if (paused || e.button !== 2) return;

    rightPress = {
      x: e.clientX,
      y: e.clientY,
      startTime: performance.now(),
      moved: false
    };
  });

  // Detect camera movement while holding RMB.
  el.addEventListener('pointermove', (e) => {
    if (!rightPress) return;

    const distance = Math.hypot(
      e.clientX - rightPress.x,
      e.clientY - rightPress.y
    );

    if (distance > RIGHT_CLICK_MOVE_PX) {
      rightPress.moved = true;
    }
  });

  // Open the menu only when RMB is released quickly.
  window.addEventListener('pointerup', (e) => {
    if (e.button !== 2 || !rightPress) return;

    const press = rightPress;
    rightPress = null;

    if (paused) return;

    const duration = performance.now() - press.startTime;

    const distance = Math.hypot(
      e.clientX - press.x,
      e.clientY - press.y
    );

    const bounds = el.getBoundingClientRect();

    const insideCanvas =
      e.clientX >= bounds.left &&
      e.clientX <= bounds.right &&
      e.clientY >= bounds.top &&
      e.clientY <= bounds.bottom;

    // Ignore long holds, drags and releases outside the canvas.
    if (
      duration > RIGHT_CLICK_MAX_MS ||
      press.moved ||
      distance > RIGHT_CLICK_MOVE_PX ||
      !insideCanvas
    ) {
      return;
    }

    const id = pick(e);

    // Keep multi-selection when clicking a selected object.
    if (id && !selectedIds.has(id)) {
      set(id);
    }

    onRightClick(e.clientX, e.clientY);
  });

  // Cancel unfinished right-clicks.
  window.addEventListener('pointercancel', () => {
    rightPress = null;
  });

  window.addEventListener('blur', () => {
    rightPress = null;
  });

  // Prevent the browser's default right-click menu.
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
  });


  el.addEventListener('pointermove', (e) => {
    if (paused || e.buttons || gizmo.dragging) return;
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

/** Select one part of a group on its own (its group stays a group). */
export function setPart(id) {
  if (!objects.has(id)) return;
  apply([id], !!groups.idFor(id));
}

/**
 * Selects multiple objects and adds orange outlines.
 * The last selected object becomes the primary selection.
 */
export function setMany(ids) {
  apply(groups.expand(ids).filter((id) => objects.has(id)), false);
}

/** Make exactly these objects the selection. */
function apply(valid, part) {
  const previous = getAll();
  const samePart = part === partOnly;
  partOnly = part;

  // Skip if selection hasn't changed
  if (
    samePart &&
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


  attachGizmo();
  emit();
}

/**
 * Single object uses its own gizmo.
 * Multiple objects share a gizmo at their center.
 * No gizmo while edit mode is on.
 */
function attachGizmo() {
  if (paused || selectedIds.size === 0) {
    gizmo.detach();
  } else if (selectedIds.size === 1) {
    gizmo.attach(objects.get(selectedId));
  } else {
    resetGroupPivot();
    gizmo.attach(groupPivot);
  }
}

/**
 * Ctrl + Left Click selects or deselects objects.
 * If an object belongs to an existing group,
 * the entire group is selected or deselected.
 * This does NOT create a new group.
 */
export function toggle(id) {
  if (!objects.has(id)) return;

  const ids = getAll();
  const members = groups.membersFor(id).filter(objects.has);

  if (members.every((member) => selectedIds.has(member))) {
    setMany(ids.filter((item) => !members.includes(item)));
  } else {
    setMany([...ids, ...members]);
  }
}



/** Switch the gizmo between move, rotate and scale (W / E / R). @param {GizmoMode} next */
export function setMode(next) {
  mode = next;
  gizmo.setMode(next);
  emit();
}
