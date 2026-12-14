import * as THREE from 'three';
import * as objects from '../scene/objects.js';
import * as selection from '../scene/selection.js';
import * as groups from '../scene/groups.js';
import { boxOf } from '../prefabs/place.js';
import { vocabulary } from '../prefabs/registry.js';
import { focusOn } from '../scene/viewport.js';
import { history } from '../commands/history.js';
import { dispatch } from '../intents/dispatcher.js';
import { cloneTransform } from '../types.js';
import { parseSentence, answerQuestion, asksForNewObjects } from '../input/parser.js';
import { validateActions, describeAction } from './validate.js';
import { planActions } from './plan.js';
import { askAI } from './aiCommands.js';

// ONE entry point for every sentence, typed or spoken (plan: chat-voice-commands-plan.pdf):
//   1. simple question?            -> answered from the scene, no AI
//   2. every clause a premade rule? -> run locally, instant and free
//   3. otherwise                    -> the WHOLE sentence goes to the AI (Claude / LM Studio)
// Rules and AI produce the same actions, go through the same validation, and one sentence
// becomes one undo step in Past actions, labelled with the sentence.

const LABEL_MAX = 60;
const CONTEXT_MS = 3 * 60 * 1000; // the AI is told about the previous command for 3 minutes

/** The last sentence that changed the scene, so "no, on the left I meant" can fix it. */
let lastTurn = null; // { text, did, ids, at }

/** What "it" / "the selection" is: an object, one picked part, or a whole group ("house-1"). */
function selectedThing() {
  const id = selection.get();
  return id && !selection.isPart() ? (groups.idFor(id) ?? id) : id;
}

/** One line for the AI about the previous command, or '' if there is none (or it's stale / undone). */
function previousCommand() {
  if (!lastTurn || Date.now() - lastTurn.at > CONTEXT_MS || history.undoStack.at(-1) !== lastTurn.command) return '';
  const ids = lastTurn.ids.filter(exists);
  return `Previous command: "${lastTurn.text}" -> ${lastTurn.did}${ids.length ? ` Objects it made or changed: ${ids.join(', ')}.` : ''}`;
}

/**
 * @param {string} text
 * @param {import('../types.js').Source} source   'ai' when typed in the chat, 'voice' when spoken
 * @param {{ signal?: AbortSignal, alternatives?: string[], settings?: object }} [opts]
 *   alternatives: other speech guesses; settings: the chat switch's AI choice (providers.js)
 * @returns {Promise<{ reply: string, actions: object[], path: 'local' | 'rules' | 'claude-code' | 'ollama' | 'lmstudio',
 *   ran: boolean, ms?: number, fellBack?: boolean, built?: string[] }>}   built = group ids of AI builds
 */
export async function handle(text, source, { signal, alternatives = [], settings } = {}) {
  text = String(text ?? '').trim();
  if (!text) return { reply: '', actions: [], path: 'rules', ran: false };

  // 1. questions about the scene, counted straight from it
  const answer = answerQuestion(text, objects.all(), selectedThing(), groups.list());
  if (answer) return { reply: answer, actions: [], path: 'local', ran: false };

  // 2. premade commands: the first wording (speech guesses too) where every clause matches
  const vocab = vocabulary(groups.list());
  for (const candidate of [text, ...alternatives]) {
    const raw = parseSentence(candidate, vocab);
    if (!raw) continue;
    const result = run(raw, candidate, source);
    const reply = result.reply ?? (result.capped ? `${summary(result.actions).slice(0, -1)} (at most 10 new objects per sentence).` : summary(result.actions));
    return { ...result, reply, path: 'rules' };
  }

  // 3. the AI
  const ai = await askAI(text, signal, previousCommand(), settings, selectedThing());
  const meta = { path: ai.provider, ms: ai.ms, fellBack: ai.fellBack };

  // Safety: the AI may only create objects when the sentence asks for new ones. If it wants to
  // add anyway (e.g. it re-did the previous "add" for "on the left I meant"), run NOTHING.
  const unasked = ai.actions.filter((a) => a?.op === 'add' || a?.op === 'prefab' || a?.op === 'build').length;
  if (unasked && !asksForNewObjects(text)) {
    return {
      reply: "I didn't change anything: that would have created a new object, but you didn't ask for one. To move or fix an existing object, name it (\"move the red cube left of the heart\"); to make one, say \"add …\".",
      actions: [],
      ...meta,
      ran: false,
      blocked: true,
    };
  }
  // Never half-run: if any step of the AI's answer is invalid, run none of it.
  const check = validateActions(ai.actions);
  if (check.dropped) {
    const label = { 'claude-code': 'Claude', ollama: 'Ollama', lmstudio: 'LM Studio' }[ai.provider] ?? 'The AI';
    return {
      reply: `I didn't change anything: ${check.dropped} of the ${ai.actions.length} steps ${label} suggested ${check.dropped === 1 ? "wasn't" : "weren't"} valid${check.problems.length ? ` (${check.problems.join('; ')})` : ''}, and I don't run half a sentence. Try again, or say it in smaller parts.`,
      actions: [],
      ...meta,
      ran: false,
      blocked: true,
    };
  }
  const result = run(ai.actions, text, source);
  let reply = result.reply ?? ai.reply;
  if (!result.error) {
    if (ai.actions.length && !result.actions.length) reply = "I couldn't do that. I can add, build, color, scale, rotate, move, select and delete shapes.";
    else if (result.capped) reply = `${summary(result.actions).slice(0, -1)} (at most 10 new objects per sentence).`;
  }
  if (!reply) reply = result.actions.length ? summary(result.actions) : "Sorry, I didn't get that.";
  return { ...result, reply, ...meta };
}

/** Validate -> plan -> run as one undo step. reply is set only when something went wrong. */
function run(rawActions, text, source) {
  const { actions, dropped, capped } = validateActions(rawActions);
  const { steps, error } = planActions(actions, { objects: objects.all(), selectedId: selectedThing(), groups: groups.list() });
  if (error) return { actions: [], dropped, capped, error, reply: error, ran: false };
  const before = history.undoStack.at(-1);
  const { ids, built } = execute(steps, labelFor(text), source);
  const command = history.undoStack.at(-1);
  if (command !== before) lastTurn = { text: labelFor(text), did: summary(actions), ids, at: Date.now(), command };
  return { actions, dropped, capped, error: null, reply: null, ran: steps.length > 0, built };
}

const summary = (actions) => (actions.length ? `${actions.map(describeAction).join(', ')}.` : 'Done.');
const labelFor = (text) => {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > LABEL_MAX ? `${t.slice(0, LABEL_MAX - 1)}…` : t;
};

// ---------- running the planned steps ----------

const AXIS = { left: [0, -1], right: [0, 1], up: [1, 1], down: [1, -1], forward: [2, -1], back: [2, 1] };
const GAP = 0.1; // space between an object and the one it's placed next to

/** Run the steps; scene changes in between are collected into one history entry. Returns the ids made or changed, and the AI builds. */
function execute(steps, label, source) {
  const real = new Map(); // "new#0" -> the real id made by this sentence
  const id = (x) => {
    const [thing, part] = String(x).split('/'); // "new#0/roof" = a part of something made by this sentence
    const made = real.get(thing) ?? thing;
    return part ? `${made}/${part}` : made;
  };
  const built = [];
  let focus = null;
  history.beginBatch(label, source);
  try {
    for (const s of steps) {
      switch (s.op) {
        case 'add':
          for (const placeholder of s.ids) {
            dispatch({ type: 'add', shape: s.shape, color: s.color }, source);
            const made = selection.get();
            real.set(placeholder, made);
            if (s.nearId) placeNear(made, id(s.nearId), s.side, source);
          }
          break;
        case 'prefab':
        case 'build':
          for (const placeholder of s.ids) {
            dispatch({ type: 'build', name: s.group, parts: s.parts, at: s.at, nearId: s.nearId && id(s.nearId), side: s.side }, source);
            const made = groups.idFor(selection.get());
            real.set(placeholder, made);
            if (s.op === 'build') built.push(made);
          }
          break;
        case 'color':
          dispatch({ type: 'setColor', ...one(id(s.id)), color: s.color }, source);
          break;
        case 'scale':
          transform(id(s.id), source, (t) => {
            t.scale = /** @type {any} */ (t.scale.map((v) => clamp(s.size ?? v * s.factor, 0.1, 10)));
          });
          break;
        case 'rotate':
          transform(id(s.id), source, (t) => {
            t.rotation[1] += THREE.MathUtils.degToRad(s.degrees);
          });
          break;
        case 'move':
          if (s.nearId) placeNear(id(s.id), id(s.nearId), s.side, source);
          else {
            const [axis, sign] = AXIS[s.direction];
            transform(id(s.id), source, (t) => {
              t.position[axis] += sign * s.distance;
            });
          }
          break;
        case 'delete':
          for (const x of s.ids ?? [s.id]) if (exists(id(x))) dispatch({ type: 'delete', ...one(id(x)) }, source);
          break;
        case 'select':
          {
            const t = s.id ? one(id(s.id)) : { id: null, only: false };
            dispatch({ type: 'select', id: t.id, part: t.only }, source);
          }
          break;
        case 'focus':
          focus = id(s.id);
          break;
        case 'zoom':
          dispatch({ type: 'zoom', factor: s.direction === 'in' ? 1.25 : 0.8 }, source);
          break;
        case 'orbit':
          dispatch({ type: 'orbit', degrees: s.degrees }, source);
          break;
        case 'undo':
        case 'redo':
          // undo / redo work on finished steps: close this sentence's part first
          history.endBatch();
          dispatch({ type: s.op }, source);
          history.beginBatch(label, source);
          break;
        case 'save':
        case 'clear':
          dispatch({ type: s.op }, source);
          break;
      }
    }
  } finally {
    history.endBatch();
  }
  if (focus && exists(focus)) focusOn(membersOf(focus).map(objects.get));
  const touched = steps.flatMap((s) => (s.op === 'add' || s.op === 'prefab' || s.op === 'build' ? s.ids : s.id ? [s.id] : [])).map(id);
  return { ids: [...new Set(touched)].filter(exists), built };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Is there an object or a group with this id? */
const exists = (id) => objects.has(id) || groups.has(id);
/** A group's members, or just the object itself. */
const membersOf = (id) => (groups.has(id) ? groups.members(id) : [id]).filter(objects.has);

/**
 * Which object an intent should name. A group: any member (the dispatcher takes the whole group).
 * A named part, or the part that is picked right now: only that one.
 */
function one(id) {
  if (groups.has(id)) return { id: groups.members(id)[0], only: false };
  return { id, only: id.includes('/') || (selection.isPart() && selection.get() === id) };
}

/** Move / turn / scale a whole group around its bottom-centre, as one. */
function transformGroup(groupId, source, change) {
  const box = boxOf(groupId);
  const c = box.getCenter(new THREE.Vector3());
  const pivot = new THREE.Vector3(c.x, box.min.y, c.z);
  // what the change does to something standing at the pivot with scale 1
  const t = { position: pivot.toArray(), rotation: [0, 0, 0], scale: [1, 1, 1] };
  change(t);
  const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(...t.rotation, 'XYZ'));
  const changes = membersOf(groupId).map((id) => {
    const before = cloneTransform(objects.toData(id));
    const position = new THREE.Vector3(...before.position).sub(pivot).multiply(new THREE.Vector3(...t.scale));
    position.applyQuaternion(turn).add(new THREE.Vector3(...t.position));
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...before.rotation, 'XYZ')).premultiply(turn);
    const e = new THREE.Euler().setFromQuaternion(q, 'XYZ');
    return { id, before, after: { position: position.toArray(), rotation: [e.x, e.y, e.z], scale: before.scale.map((v, i) => v * t.scale[i]) } };
  });
  dispatch({ type: 'transformMany', mode: 'translate', changes: /** @type {any} */ (changes) }, source);
}

/** Change the transform of one object (or a whole group) through a normal transform intent. */
function transform(objectId, source, change) {
  if (groups.has(objectId)) return transformGroup(objectId, source, change);
  if (!objects.has(objectId)) return;
  const d = objects.toData(objectId);
  const before = cloneTransform(d);
  const after = cloneTransform(d);
  change(after);
  dispatch({ type: 'transform', id: objectId, before, after }, source);
}

/** Put an object left / right / in front / behind / on top of another one (by their bounding boxes). */
function placeNear(objectId, nearId, side, source) {
  if (!exists(objectId) || !exists(nearId)) return;
  const box = boxOf(objectId);
  const other = boxOf(nearId);
  const c = other.getCenter(new THREE.Vector3());
  transform(objectId, source, (t) => {
    const [x, y, z] = t.position;
    // offsets from the object's origin to its box edges
    const below = y - box.min.y;
    let nx = c.x;
    let ny = other.min.y + below;
    let nz = c.z;
    if (side === 'on_top') ny = other.max.y + below;
    else if (side === 'left') nx = other.min.x - GAP - (box.max.x - x);
    else if (side === 'right') nx = other.max.x + GAP + (x - box.min.x);
    else if (side === 'front') nz = other.max.z + GAP + (z - box.min.z);
    else if (side === 'behind') nz = other.min.z - GAP - (box.max.z - z);
    t.position = [nx, ny, nz];
  });
}
