// One client for three AI back ends (plan: 3D_Demo_-_AI_Selection_Plan.pdf).
// Every provider takes the same request and returns the same JSON: { reply, actions }.
//   Claude    -> the local Claude Code bridge (bridge/bridge.py)        POST /ai
//   Ollama    -> local model, /api/chat with format = our JSON schema
//   LM Studio -> local model, /v1/chat/completions with response_format json_schema
// Settings (chosen provider, addresses, models, fallback) live in localStorage 'demo3d.ai'.
// No scene access here: aiCommands.js builds the request, handle.js validates the answer.

export const PROVIDERS = {
  'claude-code': {
    label: 'Claude',
    detail: 'Claude Code · your subscription · needs internet',
    defaultUrl: 'http://localhost:8787',
    defaultModel: 'haiku',
    timeoutMs: 90000, // each call starts a Claude Code process
    setup: 'Run the bridge on this laptop: cd bridge, then python bridge.py (needs Claude Code installed and logged in). Personal use only.',
  },
  ollama: {
    label: 'Ollama',
    detail: 'Local model · free · offline',
    defaultUrl: 'http://localhost:11434',
    defaultModel: 'qwen3.5:4b',
    timeoutMs: 120000, // small local models can be slow on some laptops
    setup: 'Start Ollama (tray icon) with the model pulled: ollama pull qwen3.5:4b. If the dot stays grey, run setx OLLAMA_ORIGINS "http://localhost:5173" and restart Ollama.',
  },
  lmstudio: {
    label: 'LM Studio',
    detail: 'Local model · free · offline',
    defaultUrl: 'http://localhost:1234',
    defaultModel: 'qwen3-4b',
    timeoutMs: 60000,
    setup: 'LM Studio → Developer → start the server and turn on "Enable CORS". Copy the exact model id into Model.',
  },
};

export const PROVIDER_IDS = Object.keys(PROVIDERS);
export const CLAUDE_MODELS = ['haiku', 'sonnet', 'opus'];
const KEY = 'demo3d.ai';

/** A failed request, with a message that can be shown as is. kind: 'offline' | 'timeout' | 'cancelled' | 'http' | 'bad' */
export class LlmError extends Error {
  constructor(message, kind) {
    super(message);
    this.kind = kind;
  }
}

// ---------- settings ----------

/** Defaults: Claude chosen, fallback on, each provider's default address and model. */
export function defaultSettings() {
  return {
    provider: 'claude-code',
    fallback: true,
    cfg: Object.fromEntries(PROVIDER_IDS.map((id) => [id, { url: PROVIDERS[id].defaultUrl, model: PROVIDERS[id].defaultModel }])),
  };
}

/** Saved settings merged over the defaults (unknown or broken values are ignored). */
export function loadSettings(storage = globalThis.localStorage) {
  const s = defaultSettings();
  try {
    const saved = JSON.parse(storage?.getItem(KEY) || 'null');
    if (saved && typeof saved === 'object') {
      if (PROVIDERS[saved.provider]) s.provider = saved.provider;
      if (typeof saved.fallback === 'boolean') s.fallback = saved.fallback;
      for (const id of PROVIDER_IDS) {
        const c = saved.cfg?.[id];
        if (typeof c?.url === 'string' && /^https?:\/\//.test(c.url.trim())) s.cfg[id].url = c.url.trim();
        if (typeof c?.model === 'string' && c.model.trim()) s.cfg[id].model = c.model.trim();
      }
    }
  } catch {
    // storage blocked or broken JSON: defaults
  }
  return s;
}

export function saveSettings(settings, storage = globalThis.localStorage) {
  try {
    storage?.setItem(KEY, JSON.stringify(settings));
  } catch {
    // not remembered, that's fine
  }
}

// ---------- requests ----------

const trim = (u) => String(u || '').replace(/\/+$/, '');
const withTimeout = (ms, signal) => (signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms));

/** fetch that turns network failures into LlmError with a clear kind. */
async function call(fetchFn, url, init, label, ms) {
  let r;
  try {
    r = await fetchFn(url, init);
  } catch (err) {
    if (err?.name === 'TimeoutError') throw new LlmError(`${label} didn't answer within ${Math.round(ms / 1000)} s.`, 'timeout');
    if (err?.name === 'AbortError') throw new LlmError('Cancelled.', 'cancelled');
    throw new LlmError(`${label} offline: nothing answers at ${trim(url).replace(/\/(api|v1|ai).*$/, '')}.`, 'offline');
  }
  let data = null;
  try {
    data = await r.json();
  } catch {
    // no JSON body
  }
  if (!r.ok) {
    const detail = typeof data?.error === 'string' ? data.error : data?.error?.message;
    throw new LlmError(`${label} error ${r.status}${detail ? `: ${detail}` : ''}`, 'http');
  }
  return data;
}

/**
 * Is it running, and which models does it have?
 * @returns {Promise<{ ok: boolean, models: string[], error: string | null }>}
 */
export async function health(id, cfg, fetchFn = globalThis.fetch) {
  const url = trim(cfg.url);
  const label = PROVIDERS[id]?.label ?? id;
  const path = { 'claude-code': '/health', ollama: '/api/tags', lmstudio: '/v1/models' }[id];
  if (!path) return { ok: false, models: [], error: 'Unknown provider' };
  try {
    const d = await call(fetchFn, `${url}${path}`, { signal: AbortSignal.timeout(3000) }, label, 3000);
    if (id === 'claude-code') {
      if (!d?.claude) return { ok: false, models: CLAUDE_MODELS, error: "Bridge is running but can't find the claude command." };
      return { ok: true, models: d.models ?? CLAUDE_MODELS, error: null };
    }
    const models = id === 'ollama' ? (d?.models ?? []).map((m) => m.name) : (d?.data ?? []).map((m) => m.id);
    return { ok: true, models, error: null };
  } catch {
    return { ok: false, models: [], error: `Not reachable at ${url} (not running, or the page isn't allowed).` };
  }
}

/**
 * Ask one provider. req = { scene, text, system, examples, schema, signal }.
 * Returns the raw answer: an object (bridge) or JSON text (local models) for parseReply().
 */
export async function ask(id, cfg, req, fetchFn = globalThis.fetch) {
  const p = PROVIDERS[id];
  if (!p) throw new LlmError('Unknown provider', 'bad');
  const url = trim(cfg.url);
  const signal = withTimeout(p.timeoutMs, req.signal);
  const user = `${req.scene}\n\nCommand: ${req.text}`;
  const messages = [{ role: 'system', content: req.system }, ...(req.examples ?? []), { role: 'user', content: user }];
  const post = (path, body) => call(fetchFn, `${url}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal, body: JSON.stringify(body) }, p.label, p.timeoutMs);

  if (id === 'claude-code') {
    // the bridge holds Claude's own prompt + schema; it only needs the scene, the sentence and the model
    const model = CLAUDE_MODELS.includes(cfg.model) ? cfg.model : 'haiku';
    return post('/ai', { scene: req.scene, text: req.text, model });
  }
  if (id === 'ollama') {
    const d = await post('/api/chat', {
      model: cfg.model,
      messages,
      stream: false,
      think: false, // qwen3 models: answer directly, no hidden reasoning (much faster)
      format: req.schema,
      options: { temperature: 0, num_ctx: 8192 }, // room for the knowledge pack and the prefab examples
      keep_alive: '30m',
    });
    return d?.message?.content ?? '';
  }
  const d = await post('/v1/chat/completions', {
    model: cfg.model,
    messages,
    temperature: 0,
    max_tokens: 2500, // a build with many parts is long
    response_format: { type: 'json_schema', json_schema: { name: 'editor_reply', strict: true, schema: req.schema } },
  });
  return d?.choices?.[0]?.message?.content ?? '';
}

/**
 * The chosen provider first; if it fails (and fallback is on), the others that are up, in order.
 * Esc (req.signal) cancels at once, whichever provider is running.
 * @returns {Promise<{ result: any, provider: string, ms: number, fellBack: boolean }>}
 */
export async function askWithFallback(settings, req, fetchFn = globalThis.fetch) {
  const order = [settings.provider, ...(settings.fallback ? PROVIDER_IDS.filter((p) => p !== settings.provider) : [])];
  const errors = [];
  for (const id of order) {
    if (req.signal?.aborted) throw new LlmError('Cancelled.', 'cancelled');
    if (id !== settings.provider && !(await health(id, settings.cfg[id], fetchFn)).ok) continue;
    const t0 = performance.now();
    try {
      const result = await ask(id, settings.cfg[id], req, fetchFn);
      return { result, provider: id, ms: Math.round(performance.now() - t0), fellBack: id !== settings.provider };
    } catch (err) {
      if (err.kind === 'cancelled') throw err;
      errors.push(err);
    }
  }
  if (errors.length > 1 || errors[0]?.kind === 'offline') {
    const chosen = PROVIDERS[settings.provider].label;
    throw new LlmError(
      `AI offline: ${chosen} isn't reachable${settings.fallback ? ' and no other AI answered' : ''}. Premade commands like "add a red cube" still work.`,
      'offline',
    );
  }
  throw errors[0] ?? new LlmError('No AI provider is reachable.', 'offline');
}
