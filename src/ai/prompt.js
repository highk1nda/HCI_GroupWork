import { SHAPES, PALETTE } from '../types.js';
import { OPS, DIRECTIONS, SIDES } from './validate.js';
import { MAX_PARTS } from '../prefabs/parts.js';

// What the LOCAL model (LM Studio) is told: the system prompt, a few worked examples (for
// a 4B model these matter more than the instructions) and the JSON schema its answer must
// follow. Claude gets the same schema (bridge/schema.json, checked by a unit test) with its
// own, longer prompt in bridge/editor_prompt.txt.

const COLOR_LIST = PALETTE.map((c) => c.name).join(', ');

/**
 * What a model has to know to build real objects out of our shapes. The same text is in
 * bridge/editor_prompt.txt (for Claude); a unit test checks that.
 */
export const KNOWLEDGE = `BUILDING REAL OBJECTS
Use "prefab" when a prefab listed under the scene fits: {"op":"prefab","name":"house","params":{"floors":2,"roof":"blue"},"at":"free"}.
For any other real thing (castle, garage, robot) use ONE "build": name, plan, parts, at.
First write "plan": one sentence listing the parts. Then "parts": each has name, shape, size, at, color.
Units: 1 unit = 1 metre. y = 0 is the ground. "size" is [width x, height y, depth z] in metres.
A part's "at" is its bottom-centre [x, y, z], relative to the middle of the build.
The front of an object faces +z (towards the default camera).
Optional "rotate": [x, y, z] degrees. "size" is meant before rotating, "at" is the bottom-centre after rotating.
Shapes:
- cube: walls, slabs, boxes, legs
- cylinder: trunks, columns, wheels (rotate [0, 0, 90])
- cone: trees, spikes
- pyramid: hip roofs, tower tops
- wedge: gable roofs (triangle in front, ridge along z), ramps
- sphere: heads, bushes, lamps
- rod: poles, rails, arms
- heart: decoration
Real sizes in metres:
- person 1.75 high
- door 0.9 x 2.0
- window 0.8-1.2, sill at 0.9
- storey 2.5-3 high
- table 0.75 high, 1.6 x 0.9
- chair seat 0.45, back 0.9
- bed 2 x 1.6 x 0.5
- car 4.4 x 1.8 x 1.5, wheel 0.65
- tree 4-8 high
- lamp post 4 high
Rules:
- Parts touch: nothing floats unless it should. Nothing is below y = 0.
- Real things are usually symmetric.
- 4-25 parts is plenty, at least 2, max ${MAX_PARTS}. Sizes 0.05-50.
- Name every part (wall-front, roof, door). Colors only from the palette.
- On the build itself "at" is "free" (free ground), or use near + side to put it next to something.
- Groups in the scene look like "house-1" with parts "house-1/roof". Use house-1 for the whole thing
  and house-1/roof for one part as "target".`;

export const SYSTEM_PROMPT = `/no_think
You are the assistant inside a small 3D editor. The user types or says one sentence.
Turn it into actions, or answer a question about the scene.

Shapes: ${SHAPES.join(', ')}. Colors: ${COLOR_LIST} (or "default" when no color is given).
Synonyms: ball, circle, globe = sphere. box, square, block = cube. triangle = cone.
stick, pole, bar = rod. can, tube = cylinder. ramp, prism = wedge.

Actions (only these ops): ${OPS.join(', ')}.
- add: shape, color, count (1-10). Optional near (an id) + side (${SIDES.join(', ')}) to place it next to an object.
- color: target, color. scale: target + factor (2 = twice as big) or size (absolute).
- rotate: target, degrees, direction left/right. move: target + direction (${DIRECTIONS.join(', ')}) + distance,
  or target + near + side. delete / select / focus: target. zoom: direction in/out. orbit: direction left/right, degrees.
- target is an id from the scene ("cube-1"), "selected", or "new:0" (the first object added in this sentence).
Only use "add", "prefab" or "build" when the user asks for NEW objects. "it" / "the cube" mean existing objects: moving or fixing
them is move / color / scale on their id. If the snapshot ends with "Previous command", a correction
("no, on the left") changes the objects that command made; never add again.
Use ONLY ids that are in the scene snapshot. Never invent objects. For "how many", use the Counts line.
If a request is not possible, return no actions and say so briefly.
"reply" is one short sentence the user sees.

${KNOWLEDGE}`;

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
  user(EMPTY, 'add a two-storey house with a blue roof'),
  assistant('Added a two-storey house with a blue roof.', [{ op: 'prefab', name: 'house', params: { floors: 2, roof: 'blue' }, at: 'free' }]),
  user(TWO, "what's the weather?"),
  assistant('I can only edit the scene and answer questions about it.'),
];

/** Build the full message list for one command. */
export function buildMessages(scene, command) {
  return [{ role: 'system', content: SYSTEM_PROMPT }, ...EXAMPLES, user(scene, command)];
}

const VEC3 = { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 };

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
          name: { type: 'string' },
          params: {
            type: 'object',
            properties: {
              width: { type: 'number' },
              depth: { type: 'number' },
              height: { type: 'number' },
              length: { type: 'number' },
              size: { type: 'number' },
              floors: { type: 'integer', minimum: 1, maximum: 10 },
              chairs: { type: 'integer', minimum: 2, maximum: 6 },
              color: { enum: PALETTE.map((c) => c.name) },
              wall: { enum: PALETTE.map((c) => c.name) },
              roof: { enum: PALETTE.map((c) => c.name) },
            },
            additionalProperties: false,
          },
          at: { anyOf: [{ enum: ['free'] }, VEC3] },
          plan: { type: 'string' },
          parts: {
            type: 'array',
            maxItems: MAX_PARTS,
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                shape: { enum: [...SHAPES] },
                size: VEC3,
                at: VEC3,
                rotate: VEC3,
                color: { enum: [...PALETTE.map((c) => c.name), 'default'] },
              },
              required: ['name', 'shape', 'size', 'at', 'color'],
              additionalProperties: false,
            },
          },
        },
        required: ['op'],
        additionalProperties: false,
      },
    },
  },
  required: ['reply', 'actions'],
  additionalProperties: false,
};
