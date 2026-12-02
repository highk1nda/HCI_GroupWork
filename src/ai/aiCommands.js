import * as objects from '../scene/objects.js';
import * as selection from '../scene/selection.js';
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
 * I meant"), added under the scene snapshot.
 * @returns {Promise<{ reply: string, actions: object[], provider: string, ms: number, fellBack: boolean }>}
 */
export async function askAI(text, signal, previous = '', settings = loadSettings()) {
  const scene = describeScene(objects.all(), selection.get()) + (previous ? `\n${previous}` : '');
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
