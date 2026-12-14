// Table, chair and the dining set (which is made of those two). Front faces +z.
import { scaleParts, placeParts } from './parts.js';

const legs = (x, z, height, thick, color) =>
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz], n) => ({
    name: `leg-${n + 1}`,
    shape: 'cube',
    size: [thick, height, thick],
    at: [sx * x, 0, sz * z],
    color,
  }));

export const table = {
  names: ['table', 'desk'],
  params: { size: 1, color: 'orange' },
  build: ({ size, color }) =>
    scaleParts([{ name: 'top', shape: 'cube', size: [1.6, 0.06, 0.9], at: [0, 0.69, 0], color }, ...legs(0.72, 0.37, 0.69, 0.07, color)], size),
};

export const chair = {
  names: ['chair'],
  params: { size: 1, color: 'orange' },
  build: ({ size, color }) =>
    scaleParts(
      [
        { name: 'seat', shape: 'cube', size: [0.45, 0.05, 0.45], at: [0, 0.4, 0], color },
        { name: 'backrest', shape: 'cube', size: [0.45, 0.45, 0.05], at: [0, 0.45, -0.2], color },
        ...legs(0.2, 0.2, 0.4, 0.05, color),
      ],
      size,
    ),
};

export const diningSet = {
  names: ['dining set', 'dining table', 'dining room'],
  params: { chairs: 4, size: 1, color: 'orange' },
  build: ({ chairs, size, color }) => {
    const parts = placeParts(table.build({ size: 1, color }), { prefix: 'table' });
    // up to 4 chairs along the two long sides, the 5th and 6th at the ends; each turned to face the table
    const along = Math.min(chairs, 4);
    const front = Math.ceil(along / 2);
    const row = (n, z, turn) => (n === 1 ? [0] : [-0.4, 0.4]).slice(0, n).map((x) => ({ at: [x, 0, z], turn }));
    const spots = [...row(front, 0.65, 180), ...row(along - front, -0.65, 0)];
    if (chairs > 4) spots.push({ at: [1.05, 0, 0], turn: -90 });
    if (chairs > 5) spots.push({ at: [-1.05, 0, 0], turn: 90 });
    spots.forEach((spot, n) => parts.push(...placeParts(chair.build({ size: 1, color }), { ...spot, prefix: `chair-${n + 1}` })));
    return scaleParts(parts, size);
  },
};
