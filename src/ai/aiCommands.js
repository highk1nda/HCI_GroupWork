import * as objects from '../scene/objects.js';
import * as groups from '../scene/groups.js';
import { prefabContext } from '../prefabs/registry.js';
import { asksForNewObjects } from '../input/parser.js';
import { askWithFallback, loadSettings } from './providers.js';
import { describeScene } from './sceneContext.js';
import { SYSTEM_PROMPT, EXAMPLES, REPLY_SCHEMA } from './prompt.js';
import { parseReply } from './validate.js';

// The AI part of the pipeline: only for sentences the premade commands couldn't handle.
// The AI only READS the scene (as text) and answers with raw actions; handle.js validates
// and runs them through dispatch(), like every other input.

/**
 * Ask the AI chosen in the chat's switch (Claude / Ollama / LM Studio), with fallback.
 * `previous` is one line about the last command (for corrections like "no, on the left
 * I meant"), added under the scene snapshot. A sentence that asks for something new also gets the
 * prefab names and the 3 most similar prefabs as examples.
 * @returns {Promise<{ reply: string, actions: object[], provider: string, ms: number, fellBack: boolean }>}
 */
export async function askAI(text, signal, previous = '', settings = loadSettings(), selectedId = null) {
  const scene = [
    describeScene(objects.all(), selectedId, groups.list()),
    previous,
    asksForNewObjects(text) ? prefabContext(text) : '',
  ].filter(Boolean).join('\n');
  const { result, provider, ms, fellBack } = await askWithFallback(settings, {
    scene,
    text,
    system: SYSTEM_PROMPT,
    examples: EXAMPLES,
    schema: REPLY_SCHEMA,
    signal,
  });
  return { ...parseReply(result), provider, ms, fellBack };
}
