import { PALETTE } from '../types.js';
import { resolveTarget, resolveNamed } from './normalize.js';
import { refWords } from './validate.js';

// Before anything runs: work out WHICH object every "it" / "the red cube" / "new:0" means,
// simulating the sentence step by step (adds make placeholder ids, deletes remove ids,
// selects move the selection). If any reference finds nothing, nothing runs at all:
// never half-run a sentence. Pure, so it is unit-tested.

const VERB = { color: 'color', scale: 'scale', rotate: 'rotate', move: 'move', delete: 'delete', select: 'select', focus: 'focus on' };

/**
 * @param {object[]} actions  validated actions (validateActions)
 * @param {{ objects: { id: string, shape: string, color: string }[], selectedId: string | null, groups?: { id: string, members: string[] }[] }} scene
 * @returns {{ steps: object[], error: string | null }}
 *   steps: the actions with `id` / `ids` / `nearId` filled in ("new#0" = made by this sentence)
 */
export function planActions(actions, scene) {
  let list = scene.objects.map((o) => ({ id: o.id, shape: o.shape, color: String(o.color).toLowerCase() }));
  let groups = scene.groups ?? [];
  let selectedId = scene.selectedId;
  const created = [];
  const createdInfo = {};
  const gone = new Set(); // ids deleted earlier in this sentence
  const ctx = () => ({ objects: list, groups, selectedId, created: created.filter((id) => !gone.has(id)), createdInfo });
  const steps = [];

  const find = (ref, op) => {
    const id = resolveTarget(ref, ctx());
    if (id) return { id };
    const nothing = !list.length && !created.some((c) => !gone.has(c));
    if (nothing || ref.ref === 'it' || ref.ref === 'selected') return { error: `There's nothing to ${VERB[op] ?? op} yet.` };
    return { error: `I can't find ${refWords(ref)} in the scene.` };
  };

  for (const a of actions) {
    const step = { ...a };
    if (a.op === 'add' || a.op === 'prefab' || a.op === 'build') {
      if (a.near) {
        const r = find(a.near, 'move');
        if (r.error) return { steps: [], error: r.error };
        step.nearId = r.id;
      }
      const named = a.op === 'add' ? null : { name: a.group, parts: a.parts.map((p) => p.name) };
      step.ids = [];
      for (let k = 0; k < a.count; k++) {
        const id = `new#${created.length}`;
        created.push(id);
        createdInfo[id] = { shape: a.shape, color: a.color ?? null, ...named };
        step.ids.push(id);
      }
      selectedId = step.ids.at(-1);
    } else if (a.op === 'delete' && a.target.ref === 'all') {
      step.ids = [...list.map((o) => o.id), ...created.filter((id) => !gone.has(id))].filter((id) => {
        const o = list.find((x) => x.id === id) ?? { shape: createdInfo[id]?.shape, color: createdInfo[id]?.color ?? '' };
        return o.shape === a.target.shape && (!a.target.color || colorMatches(o.color, a.target.color));
      });
      if (!step.ids.length) return { steps: [], error: `There's no ${a.target.color ? `${a.target.color} ` : ''}${a.target.shape} to delete.` };
      forget(step.ids);
    } else if (a.target) {
      const r = find(a.target, a.op);
      if (r.error) return { steps: [], error: r.error };
      // "the windows" can be several parts: the same step for each of them
      if (a.target.ref === 'named' && !a.near && a.op !== 'select' && a.op !== 'focus') {
        const ids = resolveNamed(a.target, ctx());
        if (ids.length > 1) {
          steps.push(...ids.map((id) => ({ ...step, id })));
          if (a.op === 'delete') forget(ids);
          continue;
        }
      }
      step.id = r.id;
      if (a.near) {
        const n = find(a.near, 'move');
        if (n.error) return { steps: [], error: n.error };
        if (n.id === r.id) return { steps: [], error: "An object can't be placed next to itself." };
        step.nearId = n.id;
      }
      if (a.op === 'delete') forget([r.id]);
      if (a.op === 'select') selectedId = r.id;
      if (a.op === 'color' && list.some((o) => o.id === r.id)) list.find((o) => o.id === r.id).color = a.color;
      if (a.op === 'color' && createdInfo[r.id]) createdInfo[r.id].color = a.color;
    } else if (a.op === 'select') {
      selectedId = null;
    } else if (a.op === 'clear') {
      forget([...list.map((o) => o.id), ...created]);
    }
    steps.push(step);
  }
  return { steps, error: null };

  function forget(ids) {
    ids = ids.flatMap((id) => [id, ...(groups.find((g) => g.id === id)?.members ?? [])]);
    groups = groups.filter((g) => !ids.includes(g.id)).map((g) => ({ ...g, members: g.members.filter((m) => !ids.includes(m)) }));
    list = list.filter((o) => !ids.includes(o.id));
    ids.forEach((id) => gone.add(id));
    if (ids.includes(selectedId)) selectedId = null;
  }
}

/** Does a stored hex color match a palette name ("red")? */
function colorMatches(hex, name) {
  return String(hex ?? '').toLowerCase() === PALETTE.find((c) => c.name === name)?.hex;
}
