// Boot: create scene, UI, history, wire inputs.
import { initViewport, onZoomChange, zoomBy } from './scene/viewport.js';
import { initSelection, onSelectionChange, getMode, get as getSelected, getAll as getSelectedAll } from './scene/selection.js';
import * as objects from './scene/objects.js';
import { history } from './commands/history.js';
import { dispatch } from './intents/dispatcher.js';
import * as save from './storage/save.js';
import * as camera from './input/camera.js';
import { initStatusBar, setBaseStatus, flashStatus, setZoom } from './ui/statusBar.js';
import { initToolbar } from './ui/toolbar.js';
import { initPalette } from './ui/palette.js';
import { initHistoryPanel } from './ui/historyPanel.js';
import { initInputMode } from './ui/inputMode.js';
import { initShortcuts } from './input/mouseKeyboard.js';
import * as gestureStore from './input/gestures/store.js';
import * as recognizer from './input/gestures/recognizer.js';
import { initHandSettings } from './ui/handSettings.js';
import { initGestureOverlay } from './ui/gestureOverlay.js';
import { initChatPanel } from './ui/chatPanel.js';
import { initContextMenu } from './ui/contextMenu.js';
import { initEditMode, onEditModeChange, isActive as isEditing, editing } from './scene/editMode.js';
import { initEditPanel } from './ui/editPanel.js';
import { initPrefabPanel } from './ui/prefabPanel.js';
import * as groups from './scene/groups.js';

const MODE_NAMES = { translate: 'Move', rotate: 'Rotate', scale: 'Scale' };

initStatusBar();
initViewport(document.getElementById('workspace'));
initSelection();
initContextMenu();
initToolbar();
initPalette();
initHistoryPanel();
initChatPanel();
initInputMode();
initShortcuts();
initEditMode();
initEditPanel();
initPrefabPanel();

// Gestures: every camera frame goes to the recognizer (or the recorder while recording)
gestureStore.initStore();
camera.onHandsFrame(recognizer.onFrame);
initHandSettings();
initGestureOverlay();

// Zoom bar: − / + buttons and the wheel both update the %
onZoomChange(setZoom);
document.getElementById('zoom-in').addEventListener('click', () => zoomBy(1 / 1.25));
document.getElementById('zoom-out').addEventListener('click', () => zoomBy(1.25));

// Status text: selection + gizmo mode (the mockup has no mode buttons, so W/E/R is shown here)
const refreshStatus = () => {
  const id = getSelected();
  const mode = `Gizmo: ${MODE_NAMES[getMode()]} · W move · E rotate · R scale`;
  const count = getSelectedAll().length;
  const group = id && groups.idFor(id);

  if (isEditing()) {
    return setBaseStatus(`Editing ${editing()} · 1 points · 2 bend · 3 lattice · W / E / R · P pin · Ctrl+Z undo · Tab / Esc done`);
  }

  setBaseStatus(group && count === groups.members(group).length
    ? `Selected ${group} (${count} parts) · double-click picks one part · ${mode}`
    : count > 1
    ? `Selected ${count} objects · W move · E rotate · R scale · Ctrl+C/X/V · Del delete`
    : id
      ? `Selected ${id} · ${mode} · F focus · Del delete`
      : `Nothing selected · click an object · ${mode}`);
};
onSelectionChange(refreshStatus);
onEditModeChange(refreshStatus);
refreshStatus();

history.onChange(({ kind, command }) => {
  if (kind === 'undo') flashStatus(`Undid: ${command.label}`);
  if (kind === 'redo') flashStatus(`Redid: ${command.label}`);
});

// Empty-scene start hint
const hint = document.getElementById('start-hint');
const refreshHint = () => hint.classList.toggle('hidden', objects.count() > 0);
objects.onObjectsChange(refreshHint);

// Restore the autosave, then autosave on every history change
save.restore();
history.onChange(save.toLocal);
refreshHint();

// Handy in the console while developing, and for later inputs
window.demo = { dispatch, objects, history, camera, gestureStore, recognizer };
