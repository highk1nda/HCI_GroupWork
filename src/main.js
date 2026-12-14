// Boot: create scene, UI, history, wire inputs.
import { initViewport, onZoomChange, zoomBy } from './scene/viewport.js';
import { initSelection, onSelectionChange, getMode, get as getSelected, getAll as getSelectedAll } from './scene/selection.js';
import * as objects from './scene/objects.js';
import { history } from './commands/history.js';
import { dispatch, canPaste } from './intents/dispatcher.js';
import * as save from './storage/save.js';
import * as camera from './input/camera.js';
import { initStatusBar, setBaseStatus, setShortcutHints, flashStatus, setZoom } from './ui/statusBar.js';
import { initToolbar } from './ui/toolbar.js';
import { initPalette } from './ui/palette.js';
import { initHistoryPanel } from './ui/historyPanel.js';
import { initInputMode } from './ui/inputMode.js';
import { initShortcuts } from './input/mouseKeyboard.js';
import * as gestureStore from './input/gestures/store.js';
import * as recognizer from './input/gestures/recognizer.js';
import * as handCursor from './input/gestures/handCursor.js';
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

// Initialize the virtual hand mouse.
handCursor.initHandCursor();

// Process hand movements for the virtual cursor.
camera.onHandsFrame(handCursor.onFrame);

// Existing gesture recognition.
camera.onHandsFrame(recognizer.onFrame);

// Existing hand settings.
initHandSettings();

initGestureOverlay();

// Zoom bar: − / + buttons and the wheel both update the %
onZoomChange(setZoom);
document.getElementById('zoom-in').addEventListener('click', () => zoomBy(1 / 1.25));
document.getElementById('zoom-out').addEventListener('click', () => zoomBy(1.25));


/*
 * Bottom status bar:
 * Display the available shortcuts depending on
 * object selection, input mode, and edit mode.
 */
const refreshStatus = () => {
  const id = getSelected();
  const count = getSelectedAll().length;
  const mode = getMode();
  const inEditMode = isEditing();
  const group = id && groups.idFor(id);

  // Detect whether microphone input is enabled.
  const currentModeButton = document.querySelector(
    '#input-buttons .input-btn.active'
  );

  const micActive = ['Mic', 'Both'].includes(
    currentModeButton?.textContent?.trim()
  );

  // Shortcuts available throughout the application.
  const global = [
    ...(!inEditMode ? [
      { key: '1', action: 'Cube' },
      { key: '2', action: 'Sphere' },
      { key: '3', action: 'Cone' },
      { key: '4', action: 'Cylinder' },
      { key: '5', action: 'Rod' },
      { key: '6', action: 'Heart' },
      { key: '7', action: 'Wedge' },
      { key: '8', action: 'Pyramid' },
    ] : []),

    {
      key: 'Ctrl+Z',
      action: 'Undo',
      enabled: history.canUndo
    },
    {
      key: 'Ctrl+Y / Ctrl+Shift+Z',
      action: 'Redo',
      enabled: history.canRedo
    },
    { key: 'Ctrl+S', action: 'Save' },
    {
      key: 'Ctrl+V',
      action: 'Paste',
      enabled: canPaste()
    },
    { key: '/', action: 'Chat' },

    ...(micActive
      ? [{ key: 'Space', action: 'Hold to talk' }]
      : []),
  ];

  // Mouse controls for the 3D workspace.
  const view = [
    { key: 'LMB', action: 'Select object' },
    { key: 'LMB drag', action: 'Rotate view' },
    { key: 'RMB drag', action: 'Move camera' },
    { key: 'Wheel', action: 'Zoom' },
    { key: 'Quick RMB', action: 'Context menu' },
  ];

  // Object transformation shortcuts.
  const gizmo = [
    {
      key: 'W',
      action: 'Move',
      active: mode === 'translate'
    },
    {
      key: 'E',
      action: 'Rotate',
      active: mode === 'rotate'
    },
    {
      key: 'R',
      action: 'Scale',
      active: mode === 'scale'
    },
  ];

  let actions = [];

  // EDIT SHAPE MODE
  if (inEditMode) {
    setBaseStatus(
      `Editing ${editing()} · Gizmo: ${MODE_NAMES[mode]}`
    );

    actions = [
      ...gizmo,
      { key: 'LMB', action: 'Select point' },
      {
        key: 'Ctrl/Shift+LMB',
        action: 'Multi-select points'
      },
      { key: '1', action: 'Points' },
      { key: '2', action: 'Bend' },
      { key: '3', action: 'Lattice' },
      { key: 'A', action: 'Select all points' },
      { key: 'O', action: 'Soft drag' },
      { key: 'P', action: 'Pin' },
      { key: 'Tab / Esc', action: 'Finish editing' },
    ];
  }

  // ONE OR MORE OBJECTS SELECTED
  else if (count > 0) {
    setBaseStatus(
      group && count === groups.members(group).length
        ? `Selected ${group} (${count} parts) · double-click picks one part · Gizmo: ${MODE_NAMES[mode]}`
        : count > 1
        ? `Selected ${count} objects · Gizmo: ${MODE_NAMES[mode]}`
        : `Selected ${id} · Gizmo: ${MODE_NAMES[mode]}`
    );

    actions = [
      ...gizmo,
      {
        key: 'F',
        action: count > 1
          ? 'Focus last selected'
          : 'Focus object'
      },

      ...(count === 1
        ? [{
            key: 'Tab',
            action: 'Edit shape (canvas focused)'
          }]
        : []),

      { key: 'Ctrl+C', action: 'Copy' },
      { key: 'Ctrl+X', action: 'Cut' },
      { key: 'Del / Backspace', action: 'Delete' },
      { key: 'Esc', action: 'Deselect' },
      { key: 'Ctrl+LMB', action: 'Multi-select' },
    ];
  }

  // NOTHING SELECTED
  else {
    setBaseStatus(
      'Nothing selected · Click an object or press 1–8 to add a model'
    );
  }

  // Display the shortcut groups in the bottom bar.
  setShortcutHints([
    {
      label: 'General',
      items: global
    },
    {
      label: inEditMode
        ? 'Edit shape'
        : count > 0
          ? 'Selected'
          : 'View',
      items: actions.length ? actions : view
    },

    ...(actions.length
      ? [{ label: 'View', items: view }]
      : []),
  ]);
};

// Update when the selected object changes.
onSelectionChange(refreshStatus);

// Update when edit mode changes.
onEditModeChange(refreshStatus);

// Display initial shortcuts.
refreshStatus();

// Refresh Paste after copying or cutting an object.
window.addEventListener('keyup', refreshStatus);

// Refresh when the context menu is used.
document.getElementById('object-context-menu')
  ?.addEventListener('click', refreshStatus);

// Update the microphone shortcuts after changing input mode.
const modeRow = document.getElementById('input-buttons');

if (modeRow) {
  new MutationObserver(refreshStatus).observe(modeRow, {
    attributes: true,
    subtree: true,
    attributeFilter: ['aria-checked'],
  });
}



history.onChange(({ kind, command }) => {
  if (kind === 'undo') {
    flashStatus(`Undid: ${command.label}`);
  }

  if (kind === 'redo') {
    flashStatus(`Redid: ${command.label}`);
  }

  // Refresh available shortcuts after every history change.
  refreshStatus();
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
