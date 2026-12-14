import { PALETTE, SHAPES } from '../types.js';
import { normalize, splitClauses, resolveNamed } from '../ai/normalize.js';
import { colorWord } from '../ai/sceneContext.js';
import { vocabulary } from '../prefabs/registry.js';
import { slug } from '../prefabs/parts.js';
import { parsePrefab } from './prefabParser.js';

// Step 3 of the chat / voice pipeline: premade commands. Each clause of a normalized
// sentence is matched against fixed patterns and becomes an action in the SAME format the
// AI answers in (see ai/prompt.js), so rules and AI share validation, undo and the chat UI.
// Pure: no scene access (handle.js passes in the names that exist as `vocab`). Text that no rule fits returns null and goes to the AI instead.

const COLORS = PALETTE.map((c) => c.name);
const C = `(${COLORS.join('|')})`; // one color word
const S = `(${SHAPES.join('|')})`; // one shape word (normalize() already mapped box -> cube etc.)
const N = '(\\d+(?:\\.\\d+)?)'; // a number
const DIRS = { left: 'left', right: 'right', up: 'up', down: 'down', forward: 'forward', back: 'back' };

// defaults from the plan (section 4)
export const SCALE_UP = 1.25;
export const SCALE_DOWN = 0.8;
export const SCALE_MUCH = 2;
export const ROTATE_DEFAULT = 45; // degrees
export const MOVE_DEFAULT = 0.5; // units
export const ORBIT_DEFAULT = 30; // degrees

const IT_WORDS = /^(it|this|that|selected|selection|selected object|object|thing|shape|them)$/;

/**
 * Words naming an object -> a target string the validator understands:
 * "it" (also when nothing is said), an id "cube-2", or "red cube" / "cube".
 * Names work too: "house", "house 2", "roof", "roof of house", "house roof".
 * null = not something we can point at ("biggest sphere" -> leave it to the AI).
 * @param {string | undefined} words
 * @param {import('../prefabs/registry.js').Vocab} [vocab]
 */
export function parseTarget(words, vocab = vocabulary()) {
  const t = (words ?? '').replace(/\b(one|object)$/, '').trim();
  if (!t || IT_WORDS.test(t)) return 'it';
  let m = t.match(new RegExp(`^${S}[- ](\\d+)$`));
  if (m) return `${m[1]}-${m[2]}`;
  m = t.match(new RegExp(`^(?:${C} )?${S}$`));
  if (m) return m[1] ? `${m[1]} ${m[2]}` : m[2];
  return parseNamed(t, vocab);
}

/** Groups and their parts -> "house", "house-2", "roof", "roof of house-2"; null if it's neither. */
function parseNamed(t, vocab) {
  const known = (map, w) => map.get(w) ?? (w.endsWith('s') ? map.get(w.slice(0, -1)) : undefined);
  const thing = (w) => {
    const m = w.match(/^(.+?)[- ](\d+)$/);
    const base = known(vocab.things, w) ?? (m && known(vocab.things, m[1]));
    return base ? (m && !known(vocab.things, w) ? `${base}-${m[2]}` : base) : null;
  };
  if (thing(t)) return thing(t);
  const part = (w) => (known(vocab.parts, w) ? slug(w) : null);
  if (part(t)) return part(t);
  let m = t.match(/^(.+) (?:of|from|on) (.+)$/);
  if (m && part(m[1]) && thing(m[2])) return `${part(m[1])} of ${thing(m[2])}`;
  // "house roof", "houses roof" (was: house's roof)
  for (let i = t.indexOf(' '); i > 0; i = t.indexOf(' ', i + 1)) {
    const [a, b] = [t.slice(0, i), t.slice(i + 1)];
    if (thing(a) && part(b)) return `${part(b)} of ${thing(a)}`;
  }
  return null;
}

/** Shorthand: match the whole clause against a pattern. */
const full = (re, t) => t.match(new RegExp(`^${re}$`));

/**
 * One clause -> one action (AI answer format), or null if no premade command fits.
 * @param {string} t  a normalized clause, e.g. "add 3 blue cone"
 * @param {import('../prefabs/registry.js').Vocab} [vocab]
 * @returns {object | null}
 */
export function parseClause(t, vocab = vocabulary()) {
  t = String(t ?? '').trim();
  if (!t) return null;
  let m;
  const targetOf = (words) => parseTarget(words, vocab);

  // ---- history, save, clear ----
  if (/^(undo|go back)( that| it| last| last action)?$/.test(t)) return { op: 'undo' };
  if (/^redo( that| it)?$/.test(t)) return { op: 'redo' };
  if (/^save( scene| it| work| workspace)?$/.test(t)) return { op: 'save' };
  if (/^(clear|reset)( scene| all| everything| workspace)?$/.test(t)) return { op: 'clear' };
  if (/^delete (everything|all|all objects|all shapes|scene|whole scene)$/.test(t)) return { op: 'clear' };
  if ((m = full(`delete all (?:${C} )?${S}`, t))) return { op: 'delete', target: m[1] ? `all ${m[1]} ${m[2]}` : `all ${m[2]}` };

  // ---- camera (no history) ----
  if ((m = full('zoom (in|out)(?: more| bit)?', t))) return { op: 'zoom', direction: m[1] };
  if ((m = full(`(?:orbit|rotate view|rotate camera|turn camera|turn view)(?: to)? (left|right)(?: ${N} degrees)?`, t))) {
    return { op: 'orbit', direction: m[1], degrees: m[2] ? Number(m[2]) : ORBIT_DEFAULT };
  }
  if ((m = full('(?:focus|look at|zoom to)(?: on)?(?: (.+))?', t))) {
    const target = targetOf(m[1]);
    return target ? { op: 'focus', target } : null;
  }

  // ---- add next to something: "add red cone on top of cylinder", "add cube left of heart" ----
  m = full(`(?:add|new|give me|get me|build|draw)(?: (?:another|more|new|extra))?(?: ${N})?(?: ${C})? ${S} (?:(?:to |on )?(left|right)(?: side)? of|(next to|beside|by|near)|(on top of|onto|on)|(in front of)|(behind)) (.+?)(?: on (left|right))?`, t);
  if (m) {
    const near = targetOf(m[9]);
    const count = m[1] ? Number(m[1]) : 1;
    if (near && near !== 'it' && Number.isInteger(count) && count >= 1) {
      const side = m[4] ?? (m[5] ? m[10] ?? 'right' : m[6] ? 'on_top' : m[7] ? 'front' : 'behind');
      return { op: 'add', shape: m[3], color: m[2] ?? 'default', count, near, side };
    }
  }

  // ---- add: "add 3 red cube", "add cube in blue", "another cube" ----
  m = full(`(?:add|make|put|new|give me|get me|build|draw)(?: (?:another|more|new|extra))?(?: ${N})?(?: ${C})? ${S}(?: in ${C})?`, t) ?? full(`another(?: ${C})? ${S}`, t);
  if (m) {
    if (m.length === 3) return { op: 'add', shape: m[2], color: m[1] ?? 'default', count: 1 };
    const count = m[1] ? Number(m[1]) : 1;
    if (!Number.isInteger(count) || count < 1) return null;
    return { op: 'add', shape: m[3], color: m[2] ?? m[4] ?? 'default', count };
  }

  // ---- prefabs: "add house", "add big red house with 2 floors", "add tree next to house" ----
  const prefab = parsePrefab(t, vocab, targetOf);
  if (prefab) return prefab;

  // ---- color: "make it red", "color cube-2 blue", "red", "change color of cube to green" ----
  if ((m = full(`(?:change|set) color of (.+?) to ${C}`, t))) {
    const target = targetOf(m[1]);
    return target ? { op: 'color', target, color: m[2] } : null;
  }
  if ((m = full(`(?:(?:color|make|turn|change|set)(?: (.+?))?(?: color)?(?: to| into)? )?${C}(?: color)?`, t))) {
    const target = targetOf(m[1]);
    return target ? { op: 'color', target, color: m[2] } : null;
  }

  // ---- scale ----
  // absolute: "scale it to 2", "set size of cube to 3"
  if ((m = full(`(?:scale|resize|size|set size of)(?: (.+?))? to ${N}`, t))) {
    const target = targetOf(m[1]);
    return target ? { op: 'scale', target, size: Number(m[2]) } : null;
  }
  // "scale it by 2", "scale cube 3"
  if ((m = full(`(?:scale|resize)(?: (.+?))?(?: by)? ${N}(?: times)?`, t))) {
    const target = targetOf(m[1]);
    return target ? { op: 'scale', target, factor: Number(m[2]) } : null;
  }
  // "make it 2 times bigger", "make it 2 times as big", "2 times it", "make it 0.5 times size", "3 times smaller"
  if ((m = full(`(?:make |scale )?(?:(.+?) )?${N} times(?: (bigger|as big|size|smaller))?(?: (.+?))?`, t))) {
    const target = m[1] && m[4] ? null : targetOf(m[1] ?? m[4]);
    const n = Number(m[2]);
    if (target && n > 0) return { op: 'scale', target, factor: m[3] === 'smaller' ? 1 / n : n };
  }
  // "bigger", "make it much bigger", "make cube smaller", "scale up"
  if ((m = full('(?:make |scale )?(?:(?!much |lot |way |really )(.+?) )?(?:(much|lot|way|really) )?(bigger|smaller)', t))) {
    const target = targetOf(m[1]);
    const up = m[3] === 'bigger';
    const factor = m[2] ? (up ? SCALE_MUCH : 1 / SCALE_MUCH) : up ? SCALE_UP : SCALE_DOWN;
    if (target) return { op: 'scale', target, factor };
  }
  if ((m = full('scale (?:(.+?) )?(up|down)', t))) {
    const target = targetOf(m[1]);
    if (target) return { op: 'scale', target, factor: m[2] === 'up' ? SCALE_UP : SCALE_DOWN };
  }

  // ---- rotate: "rotate it 90 degrees", "turn cube left", "spin it right by 30 degrees" ----
  if ((m = full(`(?:rotate|turn|spin)(?: (?!left|right|by |to |[0-9])(.+?))?(?: to)?(?: (left|right))?(?: by)?(?: ${N}(?: degrees)?)?(?: (left|right))?`, t))) {
    const target = targetOf(m[1]);
    if (!target) return null;
    const direction = m[2] ?? m[4];
    const out = { op: 'rotate', target, degrees: m[3] ? Number(m[3]) : ROTATE_DEFAULT };
    if (direction) out.direction = direction;
    return out;
  }

  // ---- move next to another object: "move it left of heart", "put cube next to heart on right",
  //      "move it on top of cylinder", "move it to right side of cone" ----
  const MOVE = '(?:move|put|push|slide|shift)';
  if ((m = full(`${MOVE}(?: (.+?))? (?:to |on )?(left|right)(?: side| hand side)? of (.+)`, t))) {
    const target = targetOf(m[1]);
    const near = targetOf(m[3]);
    if (target && near && near !== 'it') return { op: 'move', target, near, side: m[2] };
  }
  if ((m = full(`${MOVE}(?: (.+?))? (?:next to|beside|by|near)(?: (.+?))?(?: (?:on|to) (left|right)(?: side)?)?`, t))) {
    const target = targetOf(m[1]);
    const near = targetOf(m[2]);
    if (target && near && near !== 'it') return { op: 'move', target, near, side: m[3] ?? 'right' };
  }
  if ((m = full(`${MOVE}(?: (.+?))? (on top of|onto|on|in front of|behind) (.+)`, t))) {
    const target = targetOf(m[1]);
    const near = targetOf(m[3]);
    const side = { 'in front of': 'front', behind: 'behind' }[m[2]] ?? 'on_top';
    if (target && near && near !== 'it') return { op: 'move', target, near, side };
  }

  // ---- move: "move it left", "move it to the left", "move cube 2 up", "move it 2 left", "push it back a bit" ----
  if ((m = full(`(?:move|push|slide|shift)(?: (.+?))?(?: ${N}(?: units?| steps?)?)?(?: (?:to|towards|toward|bit|little|bit to|little to))? (left|right|up|down|forward|back)(?: side)?(?: by)?(?: ${N}(?: units?| steps?)?)?(?: bit| little| more)?`, t))) {
    const target = targetOf(m[1]);
    if (!target) return null;
    const distance = Number(m[2] ?? m[4] ?? MOVE_DEFAULT);
    return { op: 'move', target, direction: DIRS[m[3]], distance };
  }
  if ((m = full(`(lift|raise|lower|drop)(?: (.+?))?(?: by)?(?: ${N})?`, t))) {
    const target = targetOf(m[2]);
    if (!target) return null;
    return { op: 'move', target, direction: m[1] === 'lift' || m[1] === 'raise' ? 'up' : 'down', distance: Number(m[3] ?? MOVE_DEFAULT) };
  }

  // ---- delete: "delete it", "delete cube-2", "delete red heart" ----
  if ((m = full('delete(?: (.+))?', t))) {
    const target = targetOf(m[1]);
    return target ? { op: 'delete', target } : null;
  }

  // ---- select ----
  if (/^(deselect|unselect)( all| everything| it)?$|^select (none|nothing)$/.test(t)) return { op: 'select', target: 'none' };
  if ((m = full('(?:select|pick|choose)(?: (.+))?', t))) {
    const target = m[1] ? targetOf(m[1]) : null;
    return target && target !== 'it' ? { op: 'select', target } : null;
  }
  return null;
}

/**
 * A whole sentence -> actions, but only if EVERY clause matched a rule.
 * One unmatched clause -> null, and the whole sentence goes to the AI (never half-run).
 * @param {string} text  raw typed / spoken text
 * @param {import('../prefabs/registry.js').Vocab} [vocab]  names in the scene + prefab names
 * @returns {object[] | null}
 */
export function parseSentence(text, vocab = vocabulary()) {
  const clauses = splitClauses(normalize(text));
  if (!clauses.length) return null;
  const actions = clauses.flatMap((c) => parseClause(c, vocab) ?? parseAdds(c, vocab));
  return actions.every(Boolean) ? actions : null;
}

/** "add house and tree" = two adds with one verb. */
function parseAdds(clause, vocab) {
  const m = clause.match(/^(add|build|draw|give me|get me|new) (.+ and .+)$/);
  if (!m) return [null];
  return m[2].split(' and ').map((what) => {
    const a = parseClause(`${m[1]} ${what}`, vocab);
    return a?.op === 'add' || a?.op === 'prefab' ? a : null;
  });
}

/**
 * Does the sentence ask for NEW objects? Only then may the AI use "add" (safety check in
 * ai/handle.js), so "move it to the left" or "on the left I meant" can never duplicate a cube.
 * @param {string} text  raw text
 */
export function asksForNewObjects(text) {
  // "make a castle", "design an airport": the "a" is dropped by normalize(), so look before that
  if (/\b(make|build|construct|design|model|sculpt)( me| us)? (a|an|some|another)\b(?! (bit|little|lot|touch|tad))/i.test(text)) return true;
  const t = ` ${normalize(text)} `;
  if (/ (add|new|another|more|extra|duplicate|copy|clone|build|draw|stack|line up|row of|give me|get me|generate|spawn) /.test(t)) return true;
  // "make 3 cones", "put cube on ...", "make cube": a verb followed by a count or a shape
  const color = `(?:${C} )?`;
  return new RegExp(` (make|put) ([0-9]+ )?${color}${S} `).test(t) || new RegExp(` [0-9]+ ${color}${S} `).test(t);
}

// ---------- simple questions, answered without any AI ----------

const manyOf = (word) => (word.endsWith('s') ? word : /(ch|sh|x)$/.test(word) ? `${word}es` : `${word}s`);
const plural = (n, word) => `${n} ${n === 1 ? word : manyOf(word)}`;
const SHAPE_PLURAL = { cube: 'cubes', sphere: 'spheres', cone: 'cones', cylinder: 'cylinders', rod: 'rods', heart: 'hearts', wedge: 'wedges', pyramid: 'pyramids' };
const nameOf = (o) => `${colorWord(o.color) === 'custom' ? '' : `${colorWord(o.color)} `}${o.shape} (${o.id})`;

/**
 * "how many cubes", "what is selected", "what is in scene", "what color is heart".
 * Counted straight from the scene, so the answer is instant and always right.
 * @param {string} text  raw text
 * @param {{ id: string, shape: string, color: string }[]} list  objects.all()
 * @param {string | null} selectedId  an object, or a whole group ("house-1")
 * @param {{ id: string, members: string[] }[]} [groups]
 * @returns {string | null}  the answer, or null if it isn't one of these questions
 */
export function answerQuestion(text, list, selectedId, groups = []) {
  const t = normalize(text)
    .replace(/ , /g, ' ')
    .replace(/\b(right now|currently|at moment|in workspace|in scene|on screen|here|there|do i have|do we have|are there|is there|have i got|have we got)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  let m;
  // builds: "house-1" is one house, not 7 shapes
  const builds = groups.filter((g) => g.members.some((x) => x.startsWith(`${g.id}/`)));
  const baseOf = (g) => g.id.replace(/-\d+$/, '');
  const named = (g) => baseOf(g).replace(/-/g, ' ');
  if ((m = t.match(/^how many (.+?)(?: are)?$/))) {
    const base = vocabulary(groups).things.get(m[1]) ?? vocabulary(groups).things.get(m[1].replace(/s$/, ''));
    if (base) {
      const n = builds.filter((g) => baseOf(g) === base).length;
      const word = base.replace(/-/g, ' ');
      return `There ${n === 1 ? 'is' : 'are'} ${n === 0 ? 'no' : n} ${n === 1 ? word : manyOf(word)}.`;
    }
  }

  if ((m = t.match(new RegExp(`^how many(?: ${C})? (${SHAPES.join('|')}|objects|things|shapes|items)(?: are)?$`)))) {
    const [, color, what] = m;
    const hex = color ? PALETTE.find((c) => c.name === color).hex : null;
    const matches = list.filter((o) => (SHAPES.includes(what) ? o.shape === what : true) && (!hex || o.color.toLowerCase() === hex));
    const noun = SHAPES.includes(what) ? (matches.length === 1 ? what : SHAPE_PLURAL[what]) : matches.length === 1 ? 'object' : 'objects';
    const n = matches.length;
    return `There ${n === 1 ? 'is' : 'are'} ${n === 0 ? 'no' : n} ${color ? `${color} ` : ''}${noun}.`;
  }

  if (/^(what|which|what object|which object|which one) (is|are)? ?(selected|chosen)$|^what did i select$|^what have i selected$/.test(t)) {
    const g = groups.find((x) => x.id === selectedId);
    if (g) return `Selected: ${builds.includes(g) ? `${named(g)} ` : ''}${builds.includes(g) ? `(${g.id})` : g.id}, ${g.members.length} parts.`;
    const o = list.find((x) => x.id === selectedId);
    return o ? `Selected: ${nameOf(o)}.` : 'Nothing is selected.';
  }

  if (/^(what is|what)( in)?( scene| workspace)?$|^(list|describe|show)( all)?( objects| scene| everything| shapes)?$|^what (objects|shapes|things)( is| are)?$/.test(t)) {
    if (!list.length) return 'The scene is empty.';
    const counts = {};
    const inBuild = new Set(builds.flatMap((g) => g.members));
    const loose = list.filter((o) => !inBuild.has(o.id));
    builds.forEach((g) => (counts[named(g)] = (counts[named(g)] ?? 0) + 1));
    loose.forEach((o) => (counts[o.shape] = (counts[o.shape] ?? 0) + 1));
    const parts = Object.entries(counts).map(([what, n]) => (SHAPE_PLURAL[what] && n !== 1 ? `${n} ${SHAPE_PLURAL[what]}` : plural(n, what)));
    const sel = list.find((x) => x.id === selectedId);
    const picked = sel ? nameOf(sel) : builds.find((g) => g.id === selectedId)?.id;
    return `${plural(loose.length + builds.length, 'object')}: ${parts.join(', ')}.${picked ? ` Selected: ${picked}.` : ''}`;
  }

  if ((m = t.match(/^what color is (.+)$/) ?? t.match(/^what is color of (.+)$/))) {
    const target = parseTarget(m[1], vocabulary(groups));
    if (!target) return null;
    let o;
    const [name, of] = target.split(' of ');
    const part = list.find((x) => x.id === resolveNamed({ name, of }, { objects: list, selectedId, created: [], groups })[0]);
    if (part) o = part;
    else if (groups.some((g) => g.id === target || g.id.replace(/-\d+$/, '') === target)) return null; // a whole house has many colors: the AI explains
    else if (target === 'it') o = list.find((x) => x.id === selectedId) ?? null;
    else if (/-\d+$/.test(target)) o = list.find((x) => x.id === target);
    else {
      const [maybeColor, shape] = target.includes(' ') ? target.split(' ') : [null, target];
      const hex = maybeColor ? PALETTE.find((c) => c.name === maybeColor)?.hex : null;
      const found = list.filter((x) => !x.id.includes('/') && x.shape === shape && (!hex || x.color.toLowerCase() === hex));
      if (found.length > 1) return `There are ${found.length} ${SHAPE_PLURAL[shape]}: ${found.map((x) => `${x.id} is ${colorWord(x.color)}`).join(', ')}.`;
      o = found[0];
    }
    if (!o) return target === 'it' ? 'Nothing is selected.' : `There is no ${target.replace(/-/, ' ')} in the scene.`;
    const word = colorWord(o.color);
    return `${o.id} is ${word === 'custom' ? `a custom color (${o.color})` : word}.`;
  }
  return null;
}
