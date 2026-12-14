import { PALETTE } from '../types.js';
import { findPrefab } from '../prefabs/registry.js';

// "add a big red house with 2 floors" -> { op: 'prefab', name: 'house', params: {...} }.
// Known names never reach the AI. Anything in the sentence that isn't understood -> null, so the
// whole sentence goes to the AI instead (never half-run). Expects a normalized clause.

const COLORS = PALETTE.map((c) => c.name).join('|');
const NUM = '(\\d+(?:\\.\\d+)?)';
/** word -> [how much, which settings it means (null = whatever "big" means for this prefab)] */
const SIZE_WORDS = {
  big: [1.5, null], large: [1.5, null], huge: [2, null], giant: [2, null],
  small: [0.67, null], little: [0.67, null], tiny: [0.5, null],
  tall: [1.5, ['height', 'floors']], short: [0.67, ['height', 'length']], long: [1.5, ['length', 'depth']], wide: [1.5, ['width', 'length']],
};
const DIMENSION = { tall: 'height', high: 'height', height: 'height', long: 'length', length: 'length', wide: 'width', width: 'width', deep: 'depth', depth: 'depth' };

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * @param {string} t  normalized clause
 * @param {import('../prefabs/registry.js').Vocab} vocab
 * @param {(words: string) => string | null} parseTarget
 * @returns {object | null}
 */
export function parsePrefab(t, vocab, parseTarget) {
  const m = t.match(/^(add|make|build|put|new|give me|get me|draw)(?: (?:another|more|new|extra))? (.+)$/) ?? t.match(/^(another) (.+)$/);
  if (!m) return null;
  let rest = m[2];
  let place = {};

  // "... next to house", "... left of house" (not for "make" / "put": "put tree next to house" moves the tree)
  const near = rest.match(/^(.+?) (?:(?:to |on )?(left|right)(?: side)? of|(next to|beside|by|near)|(on top of|onto|on)|(in front of)|(behind)) (.+?)(?: on (left|right))?$/);
  if (near) {
    if (m[1] === 'make' || m[1] === 'put') return null;
    const target = parseTarget(near[7]);
    if (!target || target === 'it') return null;
    const side = near[2] ?? (near[3] ? near[8] : near[4] ? 'on_top' : near[5] ? 'front' : 'behind');
    place = { near: target, ...(side && { side }) };
    rest = near[1];
  }

  // which prefab: the longest name in the sentence ("dining table" before "table")
  const names = [...vocab.prefabs.keys()].sort((a, b) => b.length - a.length);
  let hit = null;
  for (const name of names) {
    hit = rest.match(new RegExp(`^(?:(.*?) )?${escape(name)}(?:s|es)?(?: (.*))?$`));
    if (hit) {
      hit = { id: vocab.prefabs.get(name), pre: hit[1] ?? '', post: hit[2] ?? '' };
      break;
    }
  }
  if (!hit) return null;
  if (hit.post && !/^(with|in|and|that|having) /.test(hit.post)) return null; // "make house blue" colors a house

  // "table with 4 chairs" is the dining set
  if (hit.id === 'table' && /\b\d+ chairs?\b/.test(hit.post)) hit.id = 'dining-set';
  const prefab = findPrefab(hit.id);
  if (!prefab) return null;

  const params = {};
  let ok = true;
  const has = (key) => key in prefab.params;
  const set = (key, value) => {
    if (has(key)) params[key] = value;
    else ok = false; // "a tree with 2 floors": not something we can do
  };
  let s = ` ${hit.pre} | ${hit.post} `;
  /** Cut every match out of the sentence; if fn returns false it stays in. */
  const take = (re, fn) => {
    s = s.replace(new RegExp(` ${re}(?= )`, 'g'), (all, ...groups) => (fn(...groups) === false ? all : ''));
  };

  take(`${NUM}[- ](?:floors?|stor(?:e?y|ies|eys)|levels?)`, (n) => set('floors', Number(n)));
  take(`${NUM} chairs?`, (n) => set('chairs', Number(n)));
  take(`${NUM}[- ]?(?:m |meters? |metres? )?(tall|high|long|wide|deep)`, (n, d) => set(DIMENSION[d], Number(n)));
  take(`(height|length|width|depth) (?:of )?${NUM}(?: m| meters?| metres?)?`, (d, n) => set(DIMENSION[d], Number(n)));
  take(`(${COLORS}) ([a-z]+)`, (color, word) => {
    // "blue roof", "white walls": only if the prefab has that color setting
    const key = [word, word.replace(/s$/, '')].find((k) => has(k) && typeof prefab.params[k] === 'string');
    if (!key) return false;
    set(key, color);
  });

  // what's left, word by word: a count in front, a color, big / small
  let count = 1;
  for (const [i, word] of s.trim().split(/\s+/).entries()) {
    if (/^(\||with|in|and|that|has|having|is)$/.test(word)) continue;
    if (i === 0 && /^[1-9]\d*$/.test(word)) count = Number(word);
    else if (new RegExp(`^(${COLORS})$`).test(word)) {
      if (!prefab.tint) return null;
      set(prefab.tint, word);
    } else if (Object.hasOwn(SIZE_WORDS, word)) {
      const [k, only] = SIZE_WORDS[word];
      const keys = only ? only.filter(has).slice(0, 1) : (prefab.big ?? []);
      if (!keys.length) return null;
      for (const key of keys) params[key] = key === 'floors' ? Math.max(1, prefab.params.floors + (k > 1 ? 1 : 0)) : (params[key] ?? prefab.params[key]) * k;
    } else return null; // a word we don't know
  }
  return ok ? { op: 'prefab', name: prefab.id, params, count, ...place } : null;
}
