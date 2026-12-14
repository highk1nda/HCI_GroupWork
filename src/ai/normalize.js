import { PALETTE } from '../types.js';

// Step 1 + 2 of the chat / voice pipeline (plan: chat-voice-commands-plan.pdf).
// Typed and spoken text both pass through here before anything tries to understand it.
// Pure functions, no scene access, so they are unit-tested.

/** Words that only make a sentence polite or are speech noise. Removed whole. */
const FILLER_PHRASES = [
  'could you please', 'can you please', 'would you please', 'could you', 'can you', 'would you', 'will you',
  'i want you to', 'i would like you to', 'i would like to', 'i would like', 'i want to', 'i want', 'i need',
  'id like you to', 'id like to', 'id like', 'go ahead and', 'lets', 'let us', 'for me', 'thank you', 'thanks',
];
const FILLER_WORDS = ['um', 'umm', 'uh', 'uhh', 'er', 'erm', 'hmm', 'please', 'just', 'hey', 'ok', 'okay', 'so', 'well', 'kindly', 'a', 'an', 'the', 'quickly'];

const NUMBER_WORDS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70,
  eighty: 80, ninety: 90, hundred: 100,
};

/** Shape synonyms and plurals -> our shape names. */
export const SHAPE_SYNONYMS = {
  cube: 'cube', cubes: 'cube', box: 'cube', boxes: 'cube', square: 'cube', squares: 'cube', block: 'cube', blocks: 'cube',
  sphere: 'sphere', spheres: 'sphere', ball: 'sphere', balls: 'sphere', circle: 'sphere', circles: 'sphere', orb: 'sphere', orbs: 'sphere', globe: 'sphere', globes: 'sphere',
  cone: 'cone', cones: 'cone', triangle: 'cone', triangles: 'cone',
  cylinder: 'cylinder', cylinders: 'cylinder', can: 'cylinder', cans: 'cylinder', tube: 'cylinder', tubes: 'cylinder',
  rod: 'rod', rods: 'rod', stick: 'rod', sticks: 'rod', pole: 'rod', poles: 'rod', bar: 'rod', bars: 'rod',
  heart: 'heart', hearts: 'heart', love: 'heart',
  wedge: 'wedge', wedges: 'wedge', ramp: 'wedge', ramps: 'wedge', prism: 'wedge', prisms: 'wedge',
  pyramid: 'pyramid', pyramids: 'pyramid',
};

/** Verb synonyms -> one verb per command. "make" and "turn" stay: they can mean add/color/rotate. */
const WORD_SYNONYMS = {
  colour: 'color', paint: 'color', recolor: 'color', recolour: 'color',
  spawn: 'add', create: 'add', insert: 'add', place: 'add',
  remove: 'delete', erase: 'delete', destroy: 'delete',
  larger: 'bigger', enlarge: 'bigger', grow: 'bigger', shrink: 'smaller',
  forwards: 'forward', backward: 'back', backwards: 'back',
  degree: 'degrees', deg: 'degrees',
  twice: '2 times', double: '2 times', triple: '3 times', half: '0.5 times',
};

/**
 * Common speech-recognition slips -> what was meant. Multi-word keys are matched first.
 * Grow this table from test sessions.
 */
export const MISHEARINGS = {
  'rot ate': 'rotate', 'row tate': 'rotate', 'zoom inn': 'zoom in',
  read: 'red', reds: 'red', blew: 'blue', bleu: 'blue', grin: 'green', yellows: 'yellow', purpel: 'purple',
  queue: 'cube', cute: 'cube', cue: 'cube', cubed: 'cube',
  fear: 'sphere', spear: 'sphere', sphear: 'sphere', sfere: 'sphere',
  hart: 'heart', harts: 'hearts', cohn: 'cone',
  ad: 'add', addd: 'add', undue: 'undo', redough: 'redo', 're do': 'redo',
};

const COLOR_NAMES = new Set(PALETTE.map((c) => c.name));

/** Replace whole words / phrases from a table (longest keys first). */
function replaceWords(text, table) {
  const keys = Object.keys(table).sort((a, b) => b.split(' ').length - a.split(' ').length || b.length - a.length);
  let out = ` ${text} `;
  for (const k of keys) out = out.replaceAll(` ${k} `, ` ${table[k]} `).replaceAll(` ${k} `, ` ${table[k]} `);
  return out.trim();
}

/**
 * Messy typed / spoken text -> one clean lowercase line our rules can read.
 * Keeps commas (as " , ") because they separate clauses. Ids like "cube-2" survive.
 *   "Um, can you please add THREE boxes!" -> "add 3 cube"
 * @param {string} text
 */
export function normalize(text) {
  let t = String(text ?? '')
    .toLowerCase()
    .replace(/[’']/g, '') // what's -> whats, i'd -> id
    .replace(/(\d),(\d)/g, '$1$2')
    .replace(/,/g, ' , ')
    .replace(/[^a-z0-9.,\s-]/g, ' ')
    .replace(/(^|\s)-+|-+(\s|$)/g, ' ') // lone dashes, keep cube-2
    .replace(/\.(?!\d)/g, ' ') // sentence dots, keep 1.5
    .replace(/\s+/g, ' ')
    .trim();
  t = ` ${t} `.replace(/ whats /g, ' what is ').replace(/ wheres /g, ' where is ').replace(/ thats /g, ' that ').trim();
  t = replaceWords(t, MISHEARINGS);
  for (const p of FILLER_PHRASES) t = ` ${t} `.replaceAll(` ${p} `, ' ').trim();
  // "put a cone on ..." / "place two cubes ..." = NEW objects (the "a" is dropped below, so decide now)
  t = t.replace(/\b(put|place|set) (a|an|another|some|one|two|three|four|five|six|seven|eight|nine|ten|[0-9]+)\b/g, 'add $2');
  t = ` ${t} `;
  for (const w of FILLER_WORDS) t = t.replaceAll(` ${w} `, ' ').replaceAll(` ${w} `, ' ');
  t = t.trim();
  // "this one" / "that one" mean "it", not the number 1
  t = t.replace(/\b(this|that|selected|new|last|other) one\b/g, '$1');
  // number words -> digits ("twenty five" -> 25)
  t = t.replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety) (one|two|three|four|five|six|seven|eight|nine)\b/g, (_, a, b) => String(NUMBER_WORDS[a] + NUMBER_WORDS[b]));
  t = t.replace(/\b[a-z]+\b/g, (w) => (w in NUMBER_WORDS ? String(NUMBER_WORDS[w]) : w));
  t = replaceWords(t, WORD_SYNONYMS);
  t = t.replace(/\b[a-z]+\b/g, (w) => SHAPE_SYNONYMS[w] ?? w);
  // "cube 2" / "cube-2" stay ids; tidy commas
  return t.replace(/\s*,\s*/g, ' , ').replace(/^(\s*,\s*)+|(\s*,\s*)+$/g, '').replace(/( , )+/g, ' , ').replace(/\s+/g, ' ').trim();
}

/** Words a new clause can start with. "it" too: "add a cube, it should be red" stays rare but works. */
const CLAUSE_STARTS = new Set([
  'add', 'make', 'color', 'turn', 'change', 'set', 'scale', 'resize', 'bigger', 'smaller', 'rotate', 'spin', 'move', 'push',
  'slide', 'shift', 'lift', 'raise', 'lower', 'drop', 'delete', 'select', 'pick', 'choose', 'deselect', 'undo', 'redo', 'save',
  'clear', 'zoom', 'orbit', 'focus', 'put', 'new', 'build', 'draw', 'give', 'it', 'then', 'also',
]);

/**
 * Step 2: one sentence -> clauses. Splits on "and", "then", "and then", "after that" and commas,
 * but only when the right side starts with a verb or "it", so "add red and blue cube" stays whole.
 * Expects normalized text.
 * @param {string} text
 * @returns {string[]}
 */
export function splitClauses(text) {
  const words = String(text).split(' ').filter(Boolean);
  const clauses = [];
  let cur = [];
  let i = 0;
  while (i < words.length) {
    // a separator is ",", "and", "then", "after that", or any run of them ("and then", ", then")
    let j = i;
    while (j < words.length) {
      if (words[j] === ',' || words[j] === 'and' || words[j] === 'then') j++;
      else if (words[j] === 'after' && words[j + 1] === 'that') j += 2;
      else break;
    }
    if (j > i) {
      let next = words[j];
      if (next === 'also') next = words[j + 1];
      const split = cur.length > 0 && next !== undefined && CLAUSE_STARTS.has(next);
      if (split) {
        clauses.push(cur.join(' '));
        cur = [];
        if (words[j] === 'also') j++;
      } else {
        // not a clause break: keep the words ("red and blue"), drop bare commas
        for (let k = i; k < j; k++) if (words[k] !== ',') cur.push(words[k]);
      }
      i = j;
      continue;
    }
    cur.push(words[i]);
    i++;
  }
  if (cur.length) clauses.push(cur.join(' '));
  return clauses.map((c) => c.replace(/^(then|also) /, '').trim()).filter(Boolean);
}

/**
 * @typedef {{ ref: 'it' } | { ref: 'selected' } | { ref: 'id', id: string } | { ref: 'new', index: number }
 *   | { ref: 'shape', shape: string, color?: string } | { ref: 'named', name: string, of?: string }} Ref
 *   it       = made earlier in this sentence, else the selection, else the newest object
 *   shape    = "the (red) cube": the only match; several -> the selected one, else the newest
 *              (loose objects first: "the cone" means a cone, not the roof of the tower)
 *   named    = "the house", "the roof", "the roof of the house" (groups and their parts)
 */

/**
 * @typedef {object} RefContext
 * @property {{ id: string, shape: string, color: string }[]} objects   current scene, oldest first
 * @property {string | null} selectedId
 * @property {string[]} created   ids made earlier in this sentence (placeholders while planning)
 * @property {Record<string, { shape: string, color: string, name?: string, parts?: string[] }>} [createdInfo]   shape + hex of those
 * @property {{ id: string, members: string[] }[]} [groups]   house-1 with its parts, oldest first
 */

/**
 * Who does "it" / "the red cube" / "cube-2" mean? Returns an id, or null if nothing fits.
 * @param {Ref} ref
 * @param {RefContext} ctx
 */
export function resolveTarget(ref, ctx) {
  const list = ctx.objects ?? [];
  const created = ctx.created ?? [];
  const groups = ctx.groups ?? [];
  const exists = (id) => created.includes(id) || list.some((o) => o.id === id) || groups.some((g) => g.id === id);
  const whole = (id) => groups.find((g) => g.members.includes(id))?.id ?? id; // a part -> its group
  switch (ref?.ref) {
    case 'it':
      return created.at(-1) ?? (ctx.selectedId && exists(ctx.selectedId) ? ctx.selectedId : null) ?? (list.length ? whole(list.at(-1).id) : null);
    case 'selected':
      return ctx.selectedId && exists(ctx.selectedId) ? ctx.selectedId : null;
    case 'new':
      return created[ref.index] ?? null;
    case 'id':
      return exists(ref.id) ? ref.id : null;
    case 'shape': {
      const hex = ref.color ? PALETTE.find((c) => c.name === ref.color)?.hex : null;
      // objects made earlier in this sentence count too (as "shape:color" placeholders while planning)
      const pending = created.filter((id) => ctx.createdInfo?.[id]?.shape === ref.shape && (!hex || ctx.createdInfo[id].color === hex));
      const matches = list.filter((o) => o.shape === ref.shape && (!hex || o.color.toLowerCase() === hex)).map((o) => o.id);
      const loose = [...matches.filter((id) => !id.includes('/')), ...pending];
      const all = loose.length ? loose : matches;
      if (!all.length) return null;
      if (all.length === 1) return all[0];
      if (ctx.selectedId && all.includes(ctx.selectedId)) return ctx.selectedId;
      return all.at(-1);
    }
    case 'named':
      return resolveNamed(ref, ctx)[0] ?? null;
    default:
      return null;
  }
}

/** Parts called `name`: exactly, as singular / plural, or numbered ("window" -> window-0-l, window-0-r). */
function matchParts(parts, name) {
  const one = name.replace(/s$/, '');
  for (const n of [name, `${name}s`, one]) if (parts.includes(n)) return [n];
  return parts.filter((p) => p.startsWith(`${one}-`));
}

/**
 * "house" -> [house-1]; "roof" / "roof of house" -> [house-1/roof]; "windows" -> all of them.
 * Several houses: the selected one, else the newest. [] = there is none.
 * @param {{ name: string, of?: string }} ref
 * @param {RefContext} ctx
 * @returns {string[]}
 */
export function resolveNamed({ name, of }, ctx) {
  const things = (ctx.groups ?? []).map((g) => ({
    id: g.id,
    base: g.id.replace(/-\d+$/, ''),
    parts: g.members.filter((m) => m.startsWith(`${g.id}/`)).map((m) => m.slice(g.id.length + 1)),
  }));
  for (const id of ctx.created ?? []) {
    const info = ctx.createdInfo?.[id];
    if (info?.name) things.push({ id, base: info.name, parts: info.parts ?? [] });
  }
  const called = (n) => things.filter((t) => t.id === n || t.base === n || t.base === n.replace(/s$/, ''));
  const best = (list) => list.find((t) => ctx.selectedId === t.id || ctx.selectedId?.startsWith(`${t.id}/`)) ?? list.at(-1);
  if (!of) {
    const thing = best(called(name));
    if (thing) return [thing.id];
  }
  const owners = (of ? called(of) : things).filter((t) => matchParts(t.parts, name).length);
  const owner = best(owners);
  return owner ? matchParts(owner.parts, name).map((p) => `${owner.id}/${p}`) : [];
}

/** Is this word one of our 8 color names? */
export const isColor = (w) => COLOR_NAMES.has(w);
