// Status text (hints, mode, later "Heard: ..."), zoom readout and toasts.

let statusEl;
let shortcutsEl;
let zoomEl;
let toastEl;
let baseText = '';
let flashTimer = 0; // non-zero while a flash message is showing
let toastTimer = 0;

/** Find the status, zoom and toast elements on the page. */
export function initStatusBar() {
  statusEl = document.getElementById('status-text');
  shortcutsEl = document.getElementById('shortcut-hints');
  zoomEl = document.getElementById('zoom-value');
  toastEl = document.getElementById('toast');
}

/** The resting status text, shown whenever no flash message is up. */
export function setBaseStatus(text) {
  baseText = text;
  if (!flashTimer) statusEl.textContent = text;
}

/** A short-lived status message that falls back to the resting text. */
export function flashStatus(text, ms = 2500) {
  statusEl.textContent = text;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => {
    flashTimer = 0;
    statusEl.textContent = baseText;
  }, ms);
}


/**
 * Display shortcuts based on the current selection
 * and editing mode.
 *
 * Each group contains:
 * {
 *   label: 'General',
 *   items: [
 *     { key: 'Ctrl+Z', action: 'Undo' }
 *   ]
 * }
 */
export function setShortcutHints(groups) {
  if (!shortcutsEl) return;

  const fragment = document.createDocumentFragment();

  for (const group of groups) {
    if (!group.items.length) continue;

    // Create a container for the shortcut group.
    const groupEl = document.createElement('div');
    groupEl.className = 'shortcut-group';

    // Add the group heading.
    const heading = document.createElement('span');
    heading.className = 'shortcut-group-label';
    heading.textContent = group.label;

    groupEl.append(heading);

    // Add each shortcut.
    for (const item of group.items) {
      const chip = document.createElement('span');
      chip.className = 'shortcut-chip';

      // Dim shortcuts that cannot currently be used.
      if (item.enabled === false) {
        chip.classList.add('is-unavailable');
      }

      // Highlight the currently selected gizmo mode.
      if (item.active) {
        chip.classList.add('is-current');
      }

      // Show extra information when hovering.
      chip.title =
        `${item.key} — ${item.action}` +
        (item.enabled === false
          ? ' (unavailable now)'
          : '');

      // Display the keyboard shortcut.
      const key = document.createElement('kbd');
      key.textContent = item.key;

      // Display the action name.
      const action = document.createElement('span');
      action.textContent = item.action;

      chip.append(key, action);
      groupEl.append(chip);
    }

    fragment.append(groupEl);
  }

  // Replace old shortcuts with the current ones.
  shortcutsEl.replaceChildren(fragment);
}


/** Show the zoom % in the bottom bar. */
export function setZoom(percent) {
  zoomEl.textContent = `${percent}%`;
}

/**
 * Pop up a short message near the top for about 2 seconds.
 * With an action ({ label, onClick }) it gets a button and stays a bit longer.
 */
export function toast(message, action) {
  if (!toastEl) return;
  toastEl.replaceChildren(message);
  if (action) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = action.label;
    btn.addEventListener('click', () => {
      toastEl.classList.remove('show');
      action.onClick();
    });
    toastEl.append(btn);
  }
  toastEl.classList.toggle('has-action', !!action);
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), action ? 5000 : 2200);
}
