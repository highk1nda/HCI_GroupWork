// Keyboard shortcuts: Ctrl+C/V/X/Z/Y/S, 1-8 shapes, W/E/R gizmo, Del, Esc, F focus,
// Tab edit shape (inside edit mode: 1/2/3 points / bend / lattice, A select all, O soft drag,
// P pin, + add a bend point, Del remove it, Esc done).
import { dispatch } from '../intents/dispatcher.js';
import * as selection from '../scene/selection.js';
import * as objects from '../scene/objects.js';
import { focusOn } from '../scene/viewport.js';
import * as editMode from '../scene/editMode.js';
import { SHAPES } from '../types.js';

const MODE_KEYS = { w: 'translate', e: 'rotate', r: 'scale' };

/** Shortcuts never fire while focus is in a text field. */
function isTyping(target) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.matches('input, textarea, select, [role="textbox"]'))
  );
}

/** Listen for keys and turn each shortcut into an intent. */
export function initShortcuts() {
  window.addEventListener('keydown', (e) => {
    if (isTyping(e.target) || document.querySelector('dialog[open]')) return; // not while a dialog is open
    const key = e.key.toLowerCase();

    
    if (e.ctrlKey || e.metaKey) {
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        dispatch({ type: 'undo' }, 'keyboard');

      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        dispatch({ type: 'redo' }, 'keyboard');

      } else if (key === 'c' || key === 'x') {
        // Copy or cut the selected 3D objects
        if (selection.getAll().length) {
          e.preventDefault();
          dispatch({
            type: key === 'c' ? 'copy' : 'cut'
          }, 'keyboard');
        }

      } else if (key === 'v') {
        // Paste previously copied or cut objects
        e.preventDefault();
        dispatch({ type: 'paste' }, 'keyboard');

      } else if (key === 's') {
        e.preventDefault();
        dispatch({ type: 'save' }, 'keyboard');
      }
      return;
    }

    if (e.altKey) return;

    // Tab = edit shape on / off. Only while the 3D view has focus, so Tab still moves
    // keyboard focus through the buttons for people who don't use a mouse.
    const inView = e.target === document.body || e.target instanceof HTMLCanvasElement;
    if (key === 'tab' && !e.shiftKey && inView && (editMode.isActive() || selection.getAll().length === 1)) {
      e.preventDefault();
      return editMode.toggle();
    }

    // In edit mode these keys act on the shape's points, not on whole objects
    if (editMode.isActive()) {
      if (key === 'escape') return editMode.exit();
      if (key === 'a') return editMode.toggleAll();
      if (key === 'o') return editMode.setSoft(!editMode.isSoft());
      if (key === 'p') return editMode.togglePins();
      if (key === '+' || key === '=') return editMode.addBendPoint();
      if (key === 'delete' || key === 'backspace') {
        e.preventDefault();
        return editMode.removeBendPoints();
      }
      if (/^\d$/.test(key)) {
        const next = editMode.MODES[Number(key) - 1];
        return next && editMode.setMode(next);
      }
    }

    const shapeIndex = Number(e.key) - 1; // key "1" -> first shape (cube), "2" -> sphere, ...
    if (SHAPES[shapeIndex] && !e.repeat) {
      dispatch({ type: 'add', shape: SHAPES[shapeIndex] }, 'keyboard');
      return;
    }

    const id = selection.get();
    if (MODE_KEYS[key]) {
      selection.setMode(MODE_KEYS[key]);
    } else if (
      (key === 'delete' || key === 'backspace') &&
      selection.getAll().length
    ) {
      e.preventDefault();
      dispatch({ type: 'deleteSelected' }, 'keyboard');
    } else if (key === 'escape') {
      dispatch({ type: 'select', id: null }, 'keyboard');
    } else if (key === 'f' && id) {
      focusOn(selection.getAll().map(objects.get));
    }
  });
}
