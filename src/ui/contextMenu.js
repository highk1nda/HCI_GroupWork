
/**
 * Right-click menu for 3D objects.
 * Provides Copy, Paste, Cut, Group, Ungroup, Save as prefab and Edit shape.
 * Rename is displayed but is not implemented yet.
 */

import * as selection from '../scene/selection.js';
import * as groups from '../scene/groups.js';
import { dispatch, canPaste } from '../intents/dispatcher.js';
import * as editMode from '../scene/editMode.js';
import { canSave, openPrefabs } from './prefabPanel.js';

export function initContextMenu() {
  const workspace = document.getElementById('workspace');
  const menu = document.getElementById('object-context-menu');
  const buttons = [...menu.querySelectorAll('[data-action]')];

  // Hide the menu
  const close = () => {
    menu.hidden = true;
  };

  // Open menu at mouse position
  const open = (clientX, clientY) => {
    const selected = selection.getAll();
    const hasSelection = selected.length > 0;

    // Enable or disable buttons based on selection
    for (const button of buttons) {
      const action = button.dataset.action;

      button.disabled =
        action === 'rename' ||
        (action === 'editShape' && selected.length !== 1) ||
        ((action === 'copy' || action === 'cut') && !hasSelection) ||
        (action === 'paste' && !canPaste()) ||
        (action === 'group' && !groups.canGroup(selected)) ||
        (action === 'savePrefab' && !canSave()) ||
        (action === 'ungroup' &&
          groups.containing(selected).length === 0);
    }

    // Show menu
    menu.hidden = false;

    // Calculate menu position inside workspace
    const bounds = workspace.getBoundingClientRect();
    const width = menu.offsetWidth;
    const height = menu.offsetHeight;

    const x = Math.max(
      6,
      Math.min(
        clientX - bounds.left,
        bounds.width - width - 6
      )
    );

    const y = Math.max(
      6,
      Math.min(
        clientY - bounds.top,
        bounds.height - height - 6
      )
    );

    menu.style.left = `${x}px`;
    menu.style.top = `${y}px`;

    menu.focus({ preventScroll: true });
  };

  // Connect menu to the selection system
  selection.onContextMenu(open);

  // Handle menu button clicks
  menu.addEventListener('click', (event) => {
    const button = event.target.closest(
      'button[data-action]'
    );

    if (!button || button.disabled) return;

    const action = button.dataset.action;

    close();

    // Rename will be implemented later
    if (action === 'rename') return;

    // Edit mode is a view state (like selection), not a scene change, so it skips the dispatcher
    if (action === 'editShape') return editMode.enter(selection.get());

    if (action === 'savePrefab') return openPrefabs();

    dispatch({ type: action }, 'mouse');
  });

  // Close when clicking outside the menu
  document.addEventListener('pointerdown', (event) => {
    if (!menu.hidden && !menu.contains(event.target)) {
      close();
    }
  });

  // Close when pressing Escape
  document.addEventListener('keydown', (event) => {
    if (!menu.hidden && event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  });

  // Close menu in other situations
  window.addEventListener('blur', close);
  window.addEventListener('resize', close);

  workspace.addEventListener('wheel', close, {
    passive: true
  });

  // Close menu when selected objects change
  selection.onSelectionChange(close);
}
