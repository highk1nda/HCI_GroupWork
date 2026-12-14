// "Edit shape" panel shown while reshaping an object: mode, soft / hard, the settings of that mode,
// edges, apply, reset, done.
import * as editMode from '../scene/editMode.js';
import * as deform from '../scene/deformEdit.js';
import * as objects from '../scene/objects.js';

const HINTS = {
  points: 'Click a point · Shift+click or Shift+drag for more · A all · P pin',
  bend: 'Select a point and drag it · click the line or + to add one · Del removes · P pins',
  lattice: 'Click a handle and drag it · Shift+click or Shift+drag for more',
};

/** Hook up the panel from index.html; it only shows while edit mode is on. */
export function initEditPanel() {
  const panel = document.getElementById('edit-panel');
  const input = (id) => /** @type {HTMLInputElement} */ (document.getElementById(id));
  const softBox = input('edit-soft');
  const radius = input('edit-radius');
  const connected = input('edit-connected');
  const curve = input('edit-curve');
  const axis = input('edit-axis');
  const follow = input('edit-follow');
  const resetBtn = input('edit-reset');
  const applyBtn = input('edit-apply');
  const buttons = (name) => [...panel.querySelectorAll(`[data-${name}]`)];
  /** Buttons with data-<name>: a click calls fn(value). */
  const onClick = (name, fn) => buttons(name).forEach((b) => b.addEventListener('click', () => fn(b.dataset[name])));

  onClick('mode', editMode.setMode);
  onClick('style', editMode.setStyle);
  onClick('shading', editMode.setShading);
  onClick('select', editMode.quickSelect);
  onClick('detail', editMode.setDetail);
  onClick('res', (n) => editMode.setRes(Number(n)));
  softBox.addEventListener('change', () => editMode.setSoft(softBox.checked));
  radius.addEventListener('input', () => editMode.setSoftRadius(Number(radius.value)));
  connected.addEventListener('change', () => editMode.setConnected(connected.checked));
  curve.addEventListener('change', () => editMode.setCurve(curve.value));
  axis.addEventListener('change', () => editMode.setAxis(axis.value));
  follow.addEventListener('change', () => deform.setFollow(follow.checked));
  input('edit-add').addEventListener('click', () => editMode.addBendPoint());
  panel.querySelectorAll('.edit-pin').forEach((b) => b.addEventListener('click', () => editMode.togglePins()));
  applyBtn.addEventListener('click', () => editMode.applyDeform());
  resetBtn.addEventListener('click', () => editMode.resetShape());
  input('edit-done').addEventListener('click', () => editMode.exit());
  // give the focus back, so Tab / Delete / 1-3 work on the shape again
  for (const el of [curve, axis]) el.addEventListener('change', () => el.blur());
  for (const el of [softBox, connected, follow, radius]) el.addEventListener('change', () => el.blur());

  /** Mark the button whose value is on. */
  const mark = (name, value) => {
    for (const b of buttons(name)) {
      const active = b.dataset[name] === String(value);
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    }
  };

  // Show the current state
  const refresh = () => {
    const id = editMode.editing();
    panel.hidden = !id;
    if (!id) return;
    const mode = editMode.getMode();
    const n = editMode.pickedCount();
    const what = { points: 'point', bend: 'point', lattice: 'handle' }[mode];
    document.getElementById('edit-target').textContent = id;
    const hidden = mode !== 'lattice' && deform.hasDeform() && objects.getDeform(id).some((d) => mode === 'points' || d.type === 'lattice');
    document.getElementById('edit-hint').textContent =
      (n ? `${n} ${what}${n === 1 ? '' : 's'} selected · drag the arrows · W move · E rotate · R scale` : HINTS[mode]) +
      (hidden ? ` · ${mode === 'points' ? 'bend / lattice' : 'lattice'} hidden in this mode (Apply bakes it in)` : '');
    for (const s of panel.querySelectorAll('.edit-section')) /** @type {HTMLElement} */ (s).hidden = /** @type {HTMLElement} */ (s).dataset.for !== mode;
    mark('mode', mode);
    mark('style', editMode.getStyle());
    mark('shading', objects.getShading(id));
    mark('detail', editMode.getDetail());
    mark('res', deform.current('lattice').res[0]);
    softBox.checked = editMode.isSoft();
    radius.value = String(editMode.getSoftRadius());
    document.getElementById('edit-radius-value').textContent = editMode.getSoftRadius().toFixed(2);
    document.getElementById('edit-reach').classList.toggle('off', !editMode.isSoft());
    connected.checked = editMode.isConnected();
    curve.value = editMode.getCurve();
    axis.value = deform.getAxis();
    follow.checked = deform.current('bend').follow;
    applyBtn.disabled = !deform.hasDeform();
    resetBtn.disabled = !objects.getMeshData(id); // nothing to reset on an untouched shape
  };
  editMode.onEditModeChange(refresh);
  objects.onObjectsChange(refresh);
}
