// "Edit shape" panel shown while reshaping an object: hint, soft drag, edges, reset, done.
import * as editMode from '../scene/editMode.js';
import * as objects from '../scene/objects.js';

/** Hook up the panel from index.html; it only shows while edit mode is on. */
export function initEditPanel() {
  const panel = document.getElementById('edit-panel');
  const softBox = /** @type {HTMLInputElement} */ (document.getElementById('edit-soft'));
  const radius = /** @type {HTMLInputElement} */ (document.getElementById('edit-radius'));
  const shadingButtons = [...panel.querySelectorAll('[data-shading]')];
  const resetBtn = document.getElementById('edit-reset');

  softBox.addEventListener('change', () => editMode.setSoft(softBox.checked));
  radius.addEventListener('input', () => editMode.setSoftRadius(Number(radius.value)));
  for (const btn of shadingButtons) {
    btn.addEventListener('click', () => editMode.setShading(btn.dataset.shading));
  }
  resetBtn.addEventListener('click', () => editMode.resetShape());
  document.getElementById('edit-done').addEventListener('click', () => editMode.exit());

  // Show the current state: what's selected, soft drag, which edge style is on
  const refresh = () => {
    const id = editMode.editing();
    panel.hidden = !id;
    if (!id) return;
    const n = editMode.pickedCount();
    document.getElementById('edit-target').textContent = id;
    document.getElementById('edit-hint').textContent = n
      ? `${n} point${n === 1 ? '' : 's'} selected · drag the arrows · W move · E rotate · R scale`
      : 'Click a point to select it · Shift+click for more · A for all';
    softBox.checked = editMode.isSoft();
    radius.value = String(editMode.getSoftRadius());
    document.getElementById('edit-radius-value').textContent = editMode.getSoftRadius().toFixed(2);
    document.getElementById('edit-reach').classList.toggle('off', !editMode.isSoft());
    const shading = objects.getShading(id);
    for (const btn of shadingButtons) {
      const active = btn.dataset.shading === shading;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
    resetBtn.disabled = !objects.getMeshData(id); // nothing to reset on an untouched shape
  };
  editMode.onEditModeChange(refresh);
  objects.onObjectsChange(refresh);
}
