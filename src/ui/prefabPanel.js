// "Prefabs" dialog: every prefab as a button, plus save / delete / export / import of your own.
import * as objects from '../scene/objects.js';
import * as groups from '../scene/groups.js';
import * as selection from '../scene/selection.js';
import * as registry from '../prefabs/registry.js';
import { objectsToParts } from '../prefabs/convert.js';
import { dispatch } from '../intents/dispatcher.js';
import { toast } from './statusBar.js';

/** @type {HTMLDialogElement} */
let dialog;
/** @type {HTMLInputElement} */
let fileInput;
let name = ''; // text in the name field
let error = '';

/** The one group that is selected as a whole, or null. */
function selectedGroup() {
  if (selection.isPart()) return null;
  const found = groups.containing(selection.getAll());
  return found.length === 1 && found[0].members.length === selection.getAll().length ? found[0].id : null;
}

/** Can the selection be saved? (right-click menu) */
export const canSave = () => selectedGroup() !== null;

/** Parts of a group in the scene. */
const partsOf = (groupId) => objectsToParts(groups.members(groupId).filter(objects.has).map(objects.toData));

export function initPrefabPanel() {
  dialog = /** @type {HTMLDialogElement} */ (document.getElementById('prefab-dialog'));
  fileInput = /** @type {HTMLInputElement} */ (document.getElementById('prefab-input'));
  document.getElementById('btn-prefabs').addEventListener('click', () => openPrefabs());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    try {
      const n = registry.importPrefabs(await file.text());
      toast(`Imported ${n} prefab${n === 1 ? '' : 's'}`);
    } catch (err) {
      toast(`Couldn't import ${file.name}: ${err.message}`);
    }
  });
  registry.onPrefabsChange(() => dialog.open && render());
  registry.loadSaved();
  registry.loadTeam();
}

/** Open the dialog; with a name, the name field is ready to save the selected group. */
export function openPrefabs(suggested = '', problem = '') {
  const group = selectedGroup();
  name = suggested || (group && !group.startsWith('group-') ? group.replace(/-\d+$/, '').replace(/-/g, ' ') : '');
  error = problem;
  render();
  dialog.showModal();
  if (group) dialog.querySelector('input')?.select();
}

/**
 * Save a group as a prefab straight away (button under an AI build). Uses the group as it is now,
 * so fixes made after the build are kept. If the name is taken, the dialog asks for another one.
 * @returns {boolean} saved?
 */
export function saveGroup(groupId) {
  if (!groups.has(groupId)) {
    toast('That build is no longer in the scene');
    return false;
  }
  const wanted = groupId.replace(/-\d+$/, '').replace(/-/g, ' ');
  const problem = trySave(wanted, groupId);
  if (!problem) return true;
  selection.setMany(groups.members(groupId));
  openPrefabs(wanted, problem);
  return false;
}

/** @returns {string | null} what went wrong */
function trySave(as, groupId) {
  try {
    const { prefab, stored } = registry.savePrefab(as, partsOf(groupId));
    toast(`Saved. Say "add ${/^[aeiou]/.test(prefab.names[0]) ? 'an' : 'a'} ${prefab.names[0]}" to get it again${stored ? '' : ' (until you reload: browser storage is full or blocked)'}`);
    return null;
  } catch (err) {
    return err.message;
  }
}

function exportFile() {
  const url = URL.createObjectURL(new Blob([registry.serializePrefabs()], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'prefabs.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function button(text, onClick, className = '') {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.className = className;
  b.addEventListener('click', onClick);
  return b;
}

function render() {
  const group = selectedGroup();
  dialog.innerHTML = `
    <div class="hs-head"><h2>Prefabs</h2><button type="button" class="hs-x" aria-label="Close">×</button></div>
    <p class="dialog-lead">Click to add one, or say "add a house with 2 floors".</p>
    <div class="row prefab-list"></div>
    <h3>Your prefabs</h3>
    <div class="row prefab-own"></div>
    <form class="prefab-save">
      <input type="text" maxlength="40" placeholder="Name, e.g. castle" aria-label="Prefab name" />
      <button type="submit">Save selected group</button>
    </form>
    <p class="prefab-error" role="alert"></p>
    <div class="row prefab-files"></div>`;
  dialog.querySelector('.hs-x').addEventListener('click', () => dialog.close());

  const add = (p) => {
    dialog.close();
    dispatch({ type: 'build', name: p.id, parts: registry.expandPrefab(p), at: 'free' }, 'mouse');
  };
  for (const p of registry.allPrefabs()) {
    if (p.source === 'saved') continue;
    dialog.querySelector('.prefab-list').append(button(p.names[0], () => add(p)));
  }
  const own = dialog.querySelector('.prefab-own');
  for (const p of registry.savedPrefabs()) {
    const del = button('×', () => confirm(`Delete the prefab "${p.names[0]}"?`) && registry.deletePrefab(p.id), 'quiet');
    del.setAttribute('aria-label', `Delete prefab ${p.names[0]}`);
    own.append(button(p.names[0], () => add(p)), del);
  }
  if (!own.children.length) own.append('None yet. Select a group and save it here.');

  const form = /** @type {HTMLFormElement} */ (dialog.querySelector('.prefab-save'));
  const input = form.querySelector('input');
  input.value = name;
  input.addEventListener('input', () => (name = input.value));
  input.disabled = form.querySelector('button').disabled = !group;
  if (!group) input.placeholder = 'Select one group first';
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    error = trySave(input.value, group) ?? '';
    if (error) dialog.querySelector('.prefab-error').textContent = error;
    else dialog.close();
  });
  dialog.querySelector('.prefab-error').textContent = error;

  const exp = button('Export', exportFile, 'quiet');
  /** @type {HTMLButtonElement} */ (exp).disabled = !registry.savedPrefabs().length;
  dialog.querySelector('.prefab-files').append(exp, button('Import', () => fileInput.click(), 'quiet'));
}
