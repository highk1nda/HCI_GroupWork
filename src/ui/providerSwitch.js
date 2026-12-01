// The AI choice at the top of the chat: Claude · Ollama · LM Studio, one status dot each
// (green = reachable, grey = offline, amber = answering), and a gear with a settings popover
// (address, model with suggestions, Test connection, Defaults, setup hint, fallback).
// Settings are saved in localStorage by providers.js. Styles: .aips-* in style.css.
import { PROVIDERS, PROVIDER_IDS, CLAUDE_MODELS, loadSettings, saveSettings, defaultSettings, health } from '../ai/providers.js';

const CHECK_EVERY_MS = 30000;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/**
 * Draw the switch into `container`.
 * @param {HTMLElement} container
 * @param {{ onChange?: (settings: object) => void }} [opts]
 */
export function mountProviderSwitch(container, { onChange } = {}) {
  const settings = loadSettings();
  const state = Object.fromEntries(PROVIDER_IDS.map((id) => [id, { ok: null, models: [], error: null }]));
  let busy = false;

  const root = document.createElement('div');
  root.className = 'aips';
  root.innerHTML = `
    <div class="aips-row">
      <div class="aips-seg" role="radiogroup" aria-label="Which AI answers">
        ${PROVIDER_IDS.map(
          (id) => `<button type="button" role="radio" data-id="${id}" title="${esc(PROVIDERS[id].detail)}">
            <span class="aips-dot" data-dot="${id}"></span>${PROVIDERS[id].label}</button>`,
        ).join('')}
      </div>
      <button type="button" class="aips-gear" aria-label="AI settings" aria-expanded="false" aria-controls="aips-pop" title="AI settings">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>
      </button>
    </div>
    <div class="aips-status" aria-live="polite"></div>
    <div class="aips-pop" id="aips-pop" role="dialog" aria-label="AI settings" hidden>
      <h4 data-f="title"></h4>
      <p class="aips-sub" data-f="detail"></p>
      <label for="aips-url">Address</label>
      <input type="text" id="aips-url" data-f="url" spellcheck="false" autocomplete="off" />
      <label for="aips-model">Model</label>
      <input type="text" id="aips-model" data-f="model" list="aips-models" spellcheck="false" autocomplete="off" />
      <datalist id="aips-models"></datalist>
      <div class="aips-actions">
        <button type="button" class="aips-btn" data-f="test">Test connection</button>
        <button type="button" class="aips-btn ghost" data-f="reset">Defaults</button>
      </div>
      <p class="aips-result" data-f="result" role="status"></p>
      <p class="aips-hint" data-f="hint"></p>
      <label class="aips-check"><input type="checkbox" data-f="fallback" />
        <span>If this one doesn't answer, try the others automatically</span></label>
    </div>`;
  container.append(root);

  const pop = root.querySelector('.aips-pop');
  const gear = root.querySelector('.aips-gear');
  const status = root.querySelector('.aips-status');
  const f = (name) => root.querySelector(`[data-f="${name}"]`);

  function render() {
    const cur = settings.provider;
    for (const btn of root.querySelectorAll('.aips-seg button')) btn.setAttribute('aria-checked', String(btn.dataset.id === cur));
    for (const id of PROVIDER_IDS) {
      const s = state[id];
      const dot = root.querySelector(`[data-dot="${id}"]`);
      dot.className = `aips-dot${busy && id === cur ? ' busy' : s.ok === true ? ' ok' : s.ok === false ? ' bad' : ''}`;
      dot.title = s.ok === null ? 'checking…' : s.ok ? 'reachable' : 'offline';
    }
    const s = state[cur];
    const p = PROVIDERS[cur];
    const others = PROVIDER_IDS.filter((id) => id !== cur && state[id].ok);
    status.textContent = busy
      ? `${p.label} is answering… (Esc cancels)`
      : s.ok === null
        ? `Checking ${p.label}…`
        : s.ok
          ? `${p.label} ready · ${settings.cfg[cur].model}`
          : `${p.label} offline${settings.fallback && others.length ? ` · will use ${PROVIDERS[others[0]].label}` : ' · premade commands still work'}`;
    status.dataset.state = busy ? 'busy' : s.ok ? 'ok' : s.ok === false ? 'bad' : '';
    // popover for the chosen provider
    f('title').textContent = p.label;
    f('detail').textContent = p.detail;
    if (document.activeElement !== f('url')) f('url').value = settings.cfg[cur].url;
    if (document.activeElement !== f('model')) f('model').value = settings.cfg[cur].model;
    f('hint').textContent = p.setup;
    f('fallback').checked = settings.fallback;
    const models = cur === 'claude-code' ? CLAUDE_MODELS : s.models;
    root.querySelector('#aips-models').innerHTML = models.map((m) => `<option value="${esc(m)}">`).join('');
  }

  async function check(id) {
    state[id] = { ...state[id], ...(await health(id, settings.cfg[id])) };
    render();
    return state[id];
  }
  const checkAll = () => Promise.all(PROVIDER_IDS.map(check));

  function commit() {
    saveSettings(settings);
    render();
    onChange?.(structuredClone(settings));
  }

  function setOpen(open) {
    pop.hidden = !open;
    gear.setAttribute('aria-expanded', String(open));
    f('result').textContent = '';
    if (open) f('url').focus();
  }

  root.querySelector('.aips-seg').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-id]');
    if (!btn || busy) return;
    settings.provider = btn.dataset.id;
    f('result').textContent = '';
    commit();
    check(settings.provider);
  });
  // arrow keys move between the three options, like any radio group
  root.querySelector('.aips-seg').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const i = PROVIDER_IDS.indexOf(settings.provider);
    const next = PROVIDER_IDS[(i + (e.key === 'ArrowRight' ? 1 : PROVIDER_IDS.length - 1)) % PROVIDER_IDS.length];
    root.querySelector(`button[data-id="${next}"]`).click();
    root.querySelector(`button[data-id="${next}"]`).focus();
  });
  gear.addEventListener('click', () => setOpen(pop.hidden));
  document.addEventListener('pointerdown', (e) => {
    if (!pop.hidden && !root.contains(e.target)) setOpen(false);
  });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !pop.hidden) {
      e.stopPropagation();
      setOpen(false);
      gear.focus();
    }
  });
  f('url').addEventListener('change', () => {
    const v = f('url').value.trim();
    if (!/^https?:\/\/\S+$/.test(v)) {
      f('result').className = 'aips-result bad';
      f('result').textContent = 'Address must start with http:// or https://';
      return;
    }
    settings.cfg[settings.provider].url = v.replace(/\/+$/, '');
    commit();
    check(settings.provider);
  });
  f('model').addEventListener('change', () => {
    const v = f('model').value.trim();
    if (!v) return;
    settings.cfg[settings.provider].model = v;
    commit();
  });
  f('fallback').addEventListener('change', () => {
    settings.fallback = f('fallback').checked;
    commit();
  });
  f('reset').addEventListener('click', () => {
    settings.cfg[settings.provider] = { ...defaultSettings().cfg[settings.provider] };
    commit();
    check(settings.provider);
  });
  f('test').addEventListener('click', async () => {
    const r = f('result');
    r.className = 'aips-result';
    r.textContent = 'Testing…';
    const s = await check(settings.provider);
    const model = settings.cfg[settings.provider].model;
    const missing = s.ok && settings.provider !== 'claude-code' && s.models.length && !s.models.includes(model);
    r.className = `aips-result ${s.ok && !missing ? 'ok' : 'bad'}`;
    r.textContent = !s.ok ? s.error : missing ? `Connected, but "${model}" isn't installed. Pick one from the Model list.` : `Connected · ${settings.provider === 'claude-code' ? 'Claude Code found' : `${s.models.length} model(s)`}`;
  });

  render();
  checkAll();
  const timer = setInterval(() => {
    if (!busy) checkAll();
  }, CHECK_EVERY_MS);

  return {
    getSettings: () => structuredClone(settings),
    /** amber dot + "answering" while a request runs */
    setBusy(on) {
      busy = on;
      root.classList.toggle('busy', on);
      render();
    },
    /** a request just failed or succeeded: update that provider's dot without waiting 30 s */
    markResult(id, ok) {
      if (!state[id]) return;
      if (ok) state[id].ok = true;
      else check(id);
      render();
    },
    refresh: checkAll,
    destroy() {
      clearInterval(timer);
      root.remove();
    },
  };
}
