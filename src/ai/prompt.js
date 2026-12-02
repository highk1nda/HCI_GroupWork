import { SHAPES, PALETTE } from '../types.js';
import { OPS, DIRECTIONS, SIDES } from './validate.js';

// What the LOCAL model (LM Studio) is told: the system prompt, a few worked examples (for
// a 4B model these matter more than the instructions) and the JSON schema its answer must
// follow. Claude gets the same schema (bridge/schema.json, checked by a unit test) with its
// own, longer prompt in bridge/editor_prompt.txt.

const COLOR_LIST = PALETTE.map((c) => c.name).join(', ');

export const SYSTEM_PROMPT = `/no_think
You are the assistant inside a small 3D editor. The user types or says one sentence.
Turn it into actions, or answer a question about the scene.

Shapes: ${SHAPES.join(', ')}. Colors: ${COLOR_LIST} (or "default" when no color is given).
Synonyms: ball, circle, globe = sphere. box, square, block = cube. pyramid, triangle = cone.
stick, pole, bar = rod. can, tube = cylinder.

Actions (only these ops): ${OPS.join(', ')}.
- add: shape, color, count (1-10). Optional near (an id) + side (${SIDES.join(', ')}) to place it next to an object.
- color: target, color. scale: target + factor (2 = twice as big) or size (absolute).
- rotate: target, degrees, direction left/right. move: target + direction (${DIRECTIONS.join(', ')}) + distance,
  or target + near + side. delete / select / focus: target. zoom: direction in/out. orbit: direction left/right, degrees.
- target is an id from the scene ("cube-1"), "selected", or "new:0" (the first object added in this sentence).
Only use "add" when the user asks for NEW objects. "it" / "the cube" mean existing objects: moving or fixing
them is move / color / scale on their id. If the snapshot ends with "Previous command", a correction
("no, on the left") changes the objects that command made; never add again.
Use ONLY ids that are in the scene snapshot. Never invent objects. For "how many", use the Counts line.
If a shape or request is not possible, return no actions and say so briefly.
"reply" is one short sentence the user sees.`;

// small helpers to write the example chat turns below
const json = (o) => JSON.stringify(o);
const user = (scene, command) => ({ role: 'user', content: `${scene}\n\nCommand: ${command}` });
const assistant = (reply, actions = []) => ({ role: 'assistant', content: json({ reply, actions }) });

const EMPTY = 'Scene: 0 objects. Selected: none.\nCounts: none.';
const TWO = [
  'Scene: 2 objects. Selected: cube-1.',
  '- cube-1: cube, blue, at (0, 0.5, 0), size 1',
  '- cylinder-1: cylinder, white, at (1.5, 0.5, 0), size 1',
  'Counts: cube 1, cylinder 1.',
].join('\n');

// fake past conversation: shows the model what a good answer looks like
export const EXAMPLES = [
  user(EMPTY, 'add a red ball'),
  assistant('Added a red sphere.', [{ op: 'add', shape: 'sphere', color: 'red', count: 1 }]),
  user(TWO, 'put a green cone on top of the cylinder'),
  assistant('Added a green cone on top of the cylinder.', [{ op: 'add', shape: 'cone', color: 'green', count: 1, near: 'cylinder-1', side: 'on_top' }]),
  user(TWO, 'make the cube twice as big and move it left'),
  assistant('Made the cube twice as big and moved it left.', [
    { op: 'scale', target: 'cube-1', factor: 2 },
    { op: 'move', target: 'cube-1', direction: 'left', distance: 0.5 },
  ]),
  user(TWO, 'move it to the left'),
  assistant('Moved the cube to the left.', [{ op: 'move', target: 'cube-1', direction: 'left', distance: 0.5 }]),
  user(TWO, 'what color is the cube?'),
  assistant('The cube (cube-1) is blue.'),
  user(TWO, "what's the weather?"),
  assistant('I can only edit the scene and answer questions about it.'),
];

/** Build the full message list for one command. */
export function buildMessages(scene, command) {
  return [{ role: 'system', content: SYSTEM_PROMPT }, ...EXAMPLES, user(scene, command)];
}

/** The answer can only have this shape (LM Studio structured output, Claude --json-schema). */
export const REPLY_SCHEMA = {
  type: 'object',
  properties: {
    reply: { type: 'string' },
    actions: {
      type: 'array',
      maxItems: 20,
      items: {
        type: 'object',
        properties: {
          op: { enum: [...OPS] },
          shape: { enum: [...SHAPES] },
          color: { enum: [...PALETTE.map((c) => c.name), 'default'] },
          count: { type: 'integer', minimum: 1, maximum: 10 },
          target: { type: 'string' },
          factor: { type: 'number' },
          size: { type: 'number' },
          degrees: { type: 'number' },
          direction: { enum: [...DIRECTIONS, 'in', 'out'] },
          distance: { type: 'number' },
          near: { type: 'string' },
          side: { enum: [...SIDES] },
        },
        required: ['op'],
        additionalProperties: false,
      },
    },
  },
  required: ['reply', 'actions'],
  additionalProperties: false,
};
