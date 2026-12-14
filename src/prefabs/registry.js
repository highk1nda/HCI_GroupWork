// All prefabs the app knows: built-in (JS recipes with settings), team (prefabs/*.json in the
// repo) and saved ones (localStorage 'demo3d.prefabs'). Same name -> same object, no AI needed.
import { PALETTE, SHAPES } from '../types.js';
import { normalize } from '../ai/normalize.js';
import { colorHex, slug, groupBase, validateParts, MAX_SAVED_PARTS } from './parts.js';
import { house } from './house.js';
import { table, chair, diningSet } from './furniture.js';
import { tree, pine, snowman } from './nature.js';
import { car, lampPost, bench, fence, tower, rocket } from './street.js';

const STORAGE_KEY = 'demo3d.prefabs';
const COLORS = PALETTE.map((c) => c.name);

/**
 * @typedef {object} Prefab
 * @property {string} id          'house', 'dining-set': also the base of the group id (house-1)
 * @property {string[]} names     what people call it
 * @property {Record<string, any>} params   settings with their defaults
 * @property {(params: any) => object[]} build
 * @property {string[]} tags      extra words, only used to pick examples for the AI
 * @property {string[]} [big]     settings that "big" / "small" change
 * @property {string} [tint]      setting that a plain color changes ("red house" = red roof)
 * @property {'built-in'|'team'|'saved'} source
 */

/** @type {Prefab[]} */
const BUILT_IN = [
  ['house', house, { big: ['width'], tint: 'roof', tags: ['building', 'garage', 'barn', 'church', 'school', 'shop', 'cabin', 'shed', 'hotel', 'castle', 'roof'] }],
  ['table', table, { big: ['size'], tint: 'color', tags: ['furniture', 'shelf', 'bed', 'counter', 'stand'] }],
  ['chair', chair, { big: ['size'], tint: 'color', tags: ['furniture', 'sofa', 'couch', 'throne', 'armchair', 'bed'] }],
  ['dining-set', diningSet, { big: ['size'], tint: 'color', tags: ['furniture', 'restaurant', 'kitchen'] }],
  ['tree', tree, { big: ['height'], tint: 'color', tags: ['plant', 'bush', 'forest', 'flower', 'garden', 'palm', 'park'] }],
  ['pine', pine, { big: ['height'], tint: 'color', tags: ['plant', 'forest', 'cone', 'tent'] }],
  ['snowman', snowman, { big: ['size'], tags: ['person', 'robot', 'animal', 'dog', 'cat', 'man', 'woman', 'bear', 'body'] }],
  ['car', car, { tint: 'color', tags: ['bus', 'truck', 'van', 'train', 'wheel', 'tractor', 'bike', 'boat'] }],
  ['lamp-post', lampPost, { big: ['height'], tint: 'color', tags: ['street', 'sign', 'traffic', 'flag', 'mushroom'] }],
  ['bench', bench, { big: ['length'], tint: 'color', tags: ['park', 'furniture', 'sofa', 'bed'] }],
  ['fence', fence, { big: ['length'], tint: 'color', tags: ['wall', 'gate', 'bridge', 'ladder', 'railing', 'garden'] }],
  ['tower', tower, { big: ['height'], tint: 'color', tags: ['castle', 'building', 'lighthouse', 'windmill', 'fort', 'church', 'well'] }],
  ['rocket', rocket, { big: ['height'], tint: 'color', tags: ['plane', 'airplane', 'ship', 'missile', 'space', 'satellite'] }],
].map(([id, p, meta]) => ({ id, .../** @type {any} */ (p), .../** @type {any} */ (meta), source: 'built-in' }));

/** What each setting may be: [smallest, biggest, whole numbers only]. */
const LIMITS = {
  width: [1, 20],
  depth: [1, 20],
  height: [0.5, 30],
  length: [0.8, 20],
  size: [0.2, 5],
  floors: [1, 10, true],
  chairs: [2, 6, true],
};

/** @type {Prefab[]} */
let team = [];
/** @type {Prefab[]} */
let saved = [];
const listeners = [];

export const onPrefabsChange = (fn) => listeners.push(fn);
/** @returns {Prefab[]} */
export const allPrefabs = () => [...BUILT_IN, ...team, ...saved];
export const savedPrefabs = () => [...saved];

/** A prefab by id or any of its names. @returns {Prefab | null} */
export function findPrefab(name) {
  const id = slug(name);
  const words = normalize(name);
  return allPrefabs().find((p) => p.id === id || p.names.some((n) => normalize(n) === words)) ?? null;
}

/** Keep only settings the prefab has, numbers inside their limits, colors from the palette. */
export function cleanParams(prefab, params) {
  const out = {};
  for (const [key, value] of Object.entries(params && typeof params === 'object' ? params : {})) {
    if (!(key in prefab.params)) continue;
    if (LIMITS[key]) {
      const [lo, hi, whole] = LIMITS[key];
      const n = Number(value);
      if (value === null || value === '' || !Number.isFinite(n)) continue;
      out[key] = Math.min(hi, Math.max(lo, whole ? Math.round(n) : n));
    } else if (colorHex(value)) out[key] = value;
  }
  return out;
}

/** The parts of a prefab with these settings (missing settings = their defaults). */
export function expandPrefab(prefab, params = {}) {
  return prefab.build({ ...prefab.params, ...cleanParams(prefab, params) });
}

// ---------- words the rule parser knows ----------

/**
 * Words -> what they mean. `things` covers everything that can stand in the scene
 * ("cottage" -> house), `parts` the part names ("roof", "window").
 * @typedef {{ prefabs: Map<string, string>, things: Map<string, string>, parts: Map<string, string> }} Vocab
 */

/**
 * @param {{ id: string, members: string[] }[]} [groups]  groups in the scene, so AI builds have names too
 * @returns {Vocab}
 */
export function vocabulary(groups = []) {
  const prefabs = new Map();
  const things = new Map();
  const parts = new Map();
  const reserved = new Set([...COLORS, ...SHAPES, 'left', 'right', 'up', 'down', 'forward', 'back', 'it', 'all', 'everything']);
  const put = (map, words, value) => {
    const w = normalize(words);
    if (w && !reserved.has(w) && !map.has(w)) map.set(w, value);
  };
  const addParts = (names) => {
    for (const n of names) {
      put(parts, n.replace(/-/g, ' '), n); // "tower 1 top", "wall front"
      const base = n.split('-')[0]; // "window-0-l" -> "window"
      put(parts, base, base);
    }
  };
  for (const g of groups) {
    const base = g.id.replace(/-\d+$/, '');
    if (base === 'group') continue;
    put(things, base.replace(/-/g, ' '), base);
    addParts(g.members.filter((m) => m.startsWith(`${g.id}/`)).map((m) => m.slice(g.id.length + 1)));
  }
  for (const p of allPrefabs()) {
    for (const n of p.names) {
      put(prefabs, n, p.id);
      put(things, n, p.id);
    }
    put(things, p.id.replace(/-/g, ' '), p.id);
    addParts(p.build(p.params).map((x) => x.name));
  }
  return { prefabs, things, parts };
}

// ---------- examples for the AI ----------

const round = (v) => Math.round(v * 100) / 100;

/** The parts of a prefab as plain, short JSON (what an AI "build" looks like). */
export function partsJson(parts) {
  return parts.map((p) => ({
    name: p.name,
    shape: p.shape,
    size: p.size.map(round),
    at: p.at.map(round),
    ...(p.rotate && { rotate: p.rotate.map(round) }),
    color: PALETTE.find((c) => c.hex === colorHex(p.color))?.name ?? 'default',
  }));
}

/**
 * The n prefabs most like the request, by shared words (names count more than tags).
 * Only small ones: the examples have to fit a 4k context.
 */
export function closestPrefabs(text, n = 3) {
  const words = new Set(normalize(text).split(/[\s-]+/).flatMap((w) => [w, w.replace(/s$/, '')]));
  const hits = (list) => list.filter((w) => normalize(w).split(' ').some((x) => words.has(x))).length;
  return allPrefabs()
    .map((p, order) => {
      const parts = expandPrefab(p);
      return { p, parts, order, score: 3 * hits(p.names) + 2 * hits(p.tags) + hits([...new Set(parts.map((x) => x.name.split('-')[0]))]) };
    })
    .filter((x) => x.parts.length <= 16)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, n)
    .map((x) => ({ prefab: x.p, parts: x.parts }));
}

/** The lines added to a request for something new: prefab names with settings + the examples. */
export function prefabContext(text) {
  const list = allPrefabs().map((p) => (Object.keys(p.params).length ? `${p.id} (${Object.keys(p.params).join(', ')})` : p.id));
  const examples = closestPrefabs(text).map(({ prefab, parts }) => JSON.stringify({ op: 'build', name: prefab.id, parts: partsJson(parts) }));
  return `Prefabs: ${list.join('; ')}.\nExamples of builds:\n${examples.join('\n')}`;
}

// ---------- saved and team prefabs ----------

/** Plain JSON -> Prefab. Throws if it's broken. */
function fromJson(raw, source) {
  const id = groupBase(raw?.name);
  if (!raw || typeof raw.name !== 'string' || !slug(raw.name)) throw new Error('a prefab has no name');
  const { parts, problem } = validateParts(raw.parts, { max: MAX_SAVED_PARTS, saved: true });
  if (problem) throw new Error(`"${raw.name}": ${problem}`);
  const text = (list) => (Array.isArray(list) ? list.filter((x) => typeof x === 'string' && normalize(x)) : []);
  return {
    id,
    names: [...new Set([raw.name.trim().toLowerCase().slice(0, 40), ...text(raw.names)])],
    tags: text(raw.tags),
    params: {},
    build: () => structuredClone(parts),
    source,
  };
}

const toJson = (p) => ({ name: p.names[0], ...(p.names.length > 1 && { names: p.names.slice(1) }), ...(p.tags.length && { tags: p.tags }), parts: p.build({}) });

/** Text of an export / team file -> prefabs. One prefab or { version: 1, prefabs: [...] }. Throws on bad files. */
export function parsePrefabs(text, source = 'saved') {
  const data = typeof text === 'string' ? JSON.parse(text) : text;
  if (data?.version !== undefined && data.version !== 1) throw new Error('not a version 1 prefab file');
  const list = Array.isArray(data?.prefabs) ? data.prefabs : data?.parts ? [data] : null;
  if (!list) throw new Error('not a prefab file');
  return list.map((raw) => fromJson(raw, source));
}

export const serializePrefabs = () => JSON.stringify({ version: 1, prefabs: saved.map(toJson) }, null, 2);

/** Is this name free for a saved prefab? (an own one may be replaced) @returns {string | null} the problem */
export function nameProblem(name) {
  const s = slug(name);
  if (!s) return 'Give it a name.';
  const words = normalize(name);
  if (!words) return 'Please pick another name.';
  if (SHAPES.includes(/** @type {any} */ (words)) || COLORS.includes(words)) return `"${words}" is already a shape or color name.`;
  const other = [...BUILT_IN, ...team].find((p) => p.id === groupBase(name) || p.names.some((n) => normalize(n) === words));
  return other ? `"${other.names[0]}" is already a ${other.source} prefab, pick another name.` : null;
}

/** Write the saved list; false if the browser refuses (the prefab still works until reload). */
function store(storage) {
  let ok = true;
  try {
    storage?.setItem(STORAGE_KEY, serializePrefabs());
  } catch {
    ok = false; // blocked or full
  }
  listeners.forEach((fn) => fn());
  return ok;
}

const keep = (p) => (saved = [...saved.filter((x) => x.id !== p.id), p]);

/** Save parts under a name. Throws with a readable message if that's not possible. */
export function savePrefab(name, parts, storage = globalThis.localStorage) {
  const problem = nameProblem(name);
  if (problem) throw new Error(problem);
  const p = fromJson({ name, parts }, 'saved');
  keep(p);
  return { prefab: p, stored: store(storage) };
}

/** Add prefabs from a file. All or nothing. @returns how many */
export function importPrefabs(text, storage = globalThis.localStorage) {
  const list = parsePrefabs(text);
  for (const p of list) {
    const problem = p.names.map(nameProblem).find(Boolean);
    if (problem) throw new Error(problem);
  }
  list.forEach(keep);
  store(storage);
  return list.length;
}

export function deletePrefab(id, storage = globalThis.localStorage) {
  saved = saved.filter((p) => p.id !== id);
  store(storage);
}

/** Load the saved ones (start of the app, tests). Broken data is ignored. */
export function loadSaved(storage = globalThis.localStorage) {
  saved = [];
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (raw) saved = parsePrefabs(raw);
  } catch (err) {
    console.warn('Ignoring unreadable saved prefabs', err);
  }
}

/** Load prefabs/*.json (a web page can't list a folder, so prefabs/index.json names the files). */
export async function loadTeam(fetchFn = globalThis.fetch) {
  team = [];
  let files = [];
  try {
    const r = await fetchFn('prefabs/index.json');
    if (r.ok) files = await r.json();
  } catch {
    // no team prefabs, that's fine
  }
  for (const file of Array.isArray(files) ? files : []) {
    if (!/^[\w-]+\.json$/.test(file)) continue;
    try {
      const r = await fetchFn(`prefabs/${file}`);
      if (!r.ok) throw new Error(`status ${r.status}`);
      for (const p of parsePrefabs(await r.text(), 'team')) {
        if ([...BUILT_IN, ...team].some((x) => x.id === p.id)) throw new Error(`"${p.names[0]}" exists already`);
        team.push(p);
      }
    } catch (err) {
      console.warn(`Ignoring team prefab ${file}:`, err);
    }
  }
  listeners.forEach((fn) => fn());
}
