import { SHAPES, PALETTE } from '../types.js';

// Never trust an answer blindly: parse it carefully, then keep only actions the editor can
// actually do. Both the rule parser and the AI (Claude or LM Studio) produce the same raw
// action format (ai/prompt.js), and both go through validateActions(). Pure functions,
// unit-tested without any AI.

export const MAX_PER_REQUEST = 10; // new objects per sentence
export const OPS = ['add', 'color', 'scale', 'rotate', 'move', 'delete', 'select', 'focus', 'zoom', 'orbit', 'undo', 'redo', 'save', 'clear'];
export const DIRECTIONS = ['left', 'right', 'up', 'down', 'forward', 'back'];
export const SIDES = ['left', 'right', 'front', 'behind', 'on_top'];
const COLOR_BY_NAME = Object.fromEntries(PALETTE.map((c) => [c.name, c.hex]));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** The answer couldn't be read as our JSON. */
export class UnreadableReply extends Error {
  constructor() {
    super('AI gave an unreadable answer, try again.');
  }
}

/**
 * Raw model text -> { reply, actions }. Tolerates a leftover <think> block or text
 * around the JSON; anything else throws UnreadableReply.
 */
export function parseReply(text) {
  if (text && typeof text === 'object') return replyFrom(text); // the bridge already sends parsed JSON
  const cleaned = String(text ?? '')
    .replace(/<think>[\s\S]*?<\/think>/g, '')
    .trim();
  let data;
  try {
    data = JSON.parse(cleaned);
  } catch {
    // not pure JSON: try just the part from the first { to the last }
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    try {
      data = JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      throw new UnreadableReply();
    }
  }
  if (!data || typeof data !== 'object') throw new UnreadableReply();
  return replyFrom(data);
}

const replyFrom = (data) => ({
  reply: typeof data.reply === 'string' ? data.reply.trim() : '',
  actions: Array.isArray(data.actions) ? data.actions : [],
});

/**
 * A target string -> a reference (see resolveTarget in normalize.js), or null if unusable.
 *   "it" / "this"      -> made earlier in this sentence, else the selection, else the newest
 *   "selected"         -> the selection only
 *   "new:0"            -> the first object added in this sentence
 *   "cube-2"           -> that id
 *   "red cube", "cube" -> by shape (and color)
 *   "all cube"         -> every cube (delete only)
 */
export function parseTargetRef(target) {
  if (target === undefined || target === null || target === '') return { ref: 'it' };
  const t = String(target).trim().toLowerCase();
  if (/^(it|this|that)$/.test(t)) return { ref: 'it' };
  if (t === 'selected' || t === 'selection') return { ref: 'selected' };
  let m = t.match(/^new:(\d+)$/);
  if (m) return { ref: 'new', index: Number(m[1]) };
  m = t.match(/^([a-z]+)-(\d+)$/);
  if (m && SHAPES.includes(m[1])) return { ref: 'id', id: t };
  m = t.match(/^(all )?(?:([a-z]+) )?([a-z]+)$/);
  if (m && SHAPES.includes(m[3]) && (!m[2] || COLOR_BY_NAME[m[2]])) {
    const ref = { ref: m[1] ? 'all' : 'shape', shape: m[3] };
    if (m[2]) ref.color = m[2];
    return ref;
  }
  return null;
}

/** "near" + "side" (place next to another object), or nothing. */
function placement(a) {
  if (!a.near || !SIDES.includes(a.side)) return {};
  const near = parseTargetRef(a.near);
  return near && near.ref !== 'all' ? { near, side: a.side } : {};
}

/**
 * Keep only valid actions, with numbers clamped: count 1-10 (at most 10 new objects per
 * sentence), factor / size 0.1-10, degrees -360..360, distance 0-20.
 * Colors become palette hex ('default' -> undefined = the current default color).
 * @returns {{ actions: object[], dropped: number, capped: boolean }}
 */
export function validateActions(raw) {
  const actions = [];
  let total = 0;
  let dropped = 0;
  let capped = false;
  const drop = () => dropped++;

  for (const a of Array.isArray(raw) ? raw : []) {
    if (!a || typeof a !== 'object' || !OPS.includes(a.op)) {
      drop();
      continue;
    }
    const target = parseTargetRef(a.target);
    switch (a.op) {
      case 'add': {
        if (!SHAPES.includes(a.shape)) {
          drop();
          break;
        }
        if (total >= MAX_PER_REQUEST) {
          capped = true;
          break;
        }
        const asked = Math.max(1, Math.trunc(Number(a.count)) || 1); // missing or weird count -> 1
        const count = Math.min(asked, MAX_PER_REQUEST - total); // never more than what's left of the 10
        if (count < asked) capped = true;
        const color = COLOR_BY_NAME[a.color]; // 'default' or anything unknown -> undefined
        actions.push({ op: 'add', shape: a.shape, color, colorName: color ? a.color : 'default', count, ...placement(a) });
        total += count;
        break;
      }
      case 'color':
        if (!target || target.ref === 'all' || !COLOR_BY_NAME[a.color]) drop();
        else actions.push({ op: 'color', target, color: COLOR_BY_NAME[a.color], colorName: a.color });
        break;
      case 'scale': {
        const factor = Number(a.factor);
        const size = Number(a.size);
        if (!target || target.ref === 'all') drop();
        else if (size > 0) actions.push({ op: 'scale', target, size: clamp(size, 0.1, 10) });
        else if (factor > 0) actions.push({ op: 'scale', target, factor: clamp(factor, 0.1, 10) });
        else drop();
        break;
      }
      case 'rotate': {
        const deg = Number.isFinite(Number(a.degrees)) && a.degrees !== null && a.degrees !== '' ? Number(a.degrees) : 45;
        if (!target || target.ref === 'all' || deg === 0) {
          drop();
          break;
        }
        // left = counter-clockwise seen from above = positive
        const signed = a.direction === 'right' ? -Math.abs(deg) : a.direction === 'left' ? Math.abs(deg) : deg;
        actions.push({ op: 'rotate', target, degrees: clamp(signed, -360, 360) });
        break;
      }
      case 'move': {
        const place = placement(a);
        if (!target || target.ref === 'all') drop();
        else if (place.near) actions.push({ op: 'move', target, ...place });
        else if (!DIRECTIONS.includes(a.direction)) drop();
        else {
          const d = Number(a.distance);
          actions.push({ op: 'move', target, direction: a.direction, distance: clamp(Number.isFinite(d) && d > 0 ? d : 0.5, 0, 20) });
        }
        break;
      }
      case 'delete':
        if (!target) drop();
        else actions.push({ op: 'delete', target });
        break;
      case 'select':
        if (a.target === 'none') actions.push({ op: 'select', target: null });
        else if (!target || target.ref === 'all') drop();
        else actions.push({ op: 'select', target });
        break;
      case 'focus':
        if (!target || target.ref === 'all') drop();
        else actions.push({ op: 'focus', target });
        break;
      case 'zoom':
        if (a.direction !== 'in' && a.direction !== 'out') drop();
        else actions.push({ op: 'zoom', direction: a.direction });
        break;
      case 'orbit': {
        const deg = Math.abs(Number(a.degrees)) || 30;
        if (a.direction !== 'left' && a.direction !== 'right') drop();
        else actions.push({ op: 'orbit', degrees: clamp(a.direction === 'left' ? deg : -deg, -360, 360) });
        break;
      }
      default: // undo, redo, save, clear
        actions.push({ op: a.op });
    }
  }
  return { actions, dropped, capped };
}

const SIDE_WORDS = { left: 'left of', right: 'right of', front: 'in front of', behind: 'behind', on_top: 'on top of' };

/** A reference as words, for the chat: "it", "cube-2", "the red cube". */
export function refWords(ref) {
  if (!ref) return 'nothing';
  if (ref.ref === 'it' || ref.ref === 'selected') return 'it';
  if (ref.ref === 'new') return 'the new object';
  if (ref.ref === 'id') return ref.id;
  return `${ref.ref === 'all' ? 'every' : 'the'} ${ref.color ? `${ref.color} ` : ''}${ref.shape}`;
}

/** One validated action as a short line for the chat ("Add cube ×3", "Rotate it 90°"). */
export function describeAction(a) {
  switch (a.op) {
    case 'add':
      return `Add ${a.colorName !== 'default' ? `${a.colorName} ` : ''}${a.shape}${a.count > 1 ? ` ×${a.count}` : ''}${a.near ? ` ${SIDE_WORDS[a.side]} ${refWords(a.near)}` : ''}`;
    case 'color':
      return `Color ${refWords(a.target)} ${a.colorName}`;
    case 'scale':
      return a.size ? `Scale ${refWords(a.target)} to ${+a.size.toFixed(2)}` : `Scale ${refWords(a.target)} ×${+a.factor.toFixed(2)}`;
    case 'rotate':
      return `Rotate ${refWords(a.target)} ${Math.abs(a.degrees)}° ${a.degrees > 0 ? 'left' : 'right'}`;
    case 'move':
      return a.near ? `Move ${refWords(a.target)} ${SIDE_WORDS[a.side]} ${refWords(a.near)}` : `Move ${refWords(a.target)} ${a.direction} ${a.distance}`;
    case 'delete':
      return `Delete ${refWords(a.target)}`;
    case 'select':
      return a.target ? `Select ${refWords(a.target)}` : 'Deselect';
    case 'focus':
      return `Focus on ${refWords(a.target)}`;
    case 'zoom':
      return `Zoom ${a.direction}`;
    case 'orbit':
      return `Orbit ${a.degrees > 0 ? 'left' : 'right'} ${Math.abs(a.degrees)}°`;
    default:
      return a.op[0].toUpperCase() + a.op.slice(1);
  }
}
