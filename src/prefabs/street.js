// Car, lamp post, bench, fence, tower and rocket.

export const car = {
  names: ['car', 'auto', 'vehicle'],
  params: { color: 'red' },
  build: ({ color }) => [
    { name: 'body', shape: 'cube', size: [1.7, 0.6, 4.4], at: [0, 0.35, 0], color },
    { name: 'cabin', shape: 'cube', size: [1.5, 0.55, 2.2], at: [0, 0.95, -0.2], color: 'white' },
    // a cylinder stands upright: turned 90 degrees it becomes a wheel
    ...[['fl', -1, 1], ['fr', 1, 1], ['bl', -1, -1], ['br', 1, -1]].map(([n, sx, sz]) => ({
      name: `wheel-${n}`,
      shape: 'cylinder',
      size: [0.65, 0.25, 0.65],
      at: [sx * 0.8, 0, sz * 1.35],
      rotate: [0, 0, 90],
      color: 'black',
    })),
    { name: 'light-l', shape: 'sphere', size: [0.25, 0.25, 0.1], at: [-0.6, 0.55, 2.2], color: 'yellow' },
    { name: 'light-r', shape: 'sphere', size: [0.25, 0.25, 0.1], at: [0.6, 0.55, 2.2], color: 'yellow' },
  ],
};

export const lampPost = {
  names: ['lamp post', 'lamppost', 'lamp', 'street lamp', 'street light', 'streetlight'],
  params: { height: 4, color: 'black' },
  build: ({ height: h, color }) => [
    { name: 'base', shape: 'cylinder', size: [0.4, 0.2, 0.4], at: [0, 0, 0], color },
    { name: 'post', shape: 'rod', size: [0.12, h - 0.55, 0.12], at: [0, 0.15, 0], color },
    { name: 'light', shape: 'sphere', size: [0.45, 0.45, 0.45], at: [0, h - 0.45, 0], color: 'yellow' },
  ],
};

export const bench = {
  names: ['bench'],
  params: { length: 1.6, color: 'orange' },
  build: ({ length: l, color }) => [
    { name: 'seat', shape: 'cube', size: [l, 0.08, 0.45], at: [0, 0.42, 0], color },
    { name: 'backrest', shape: 'cube', size: [l, 0.4, 0.06], at: [0, 0.5, -0.2], color },
    { name: 'leg-l', shape: 'cube', size: [0.08, 0.42, 0.4], at: [-l / 2 + 0.15, 0, 0], color: 'black' },
    { name: 'leg-r', shape: 'cube', size: [0.08, 0.42, 0.4], at: [l / 2 - 0.15, 0, 0], color: 'black' },
  ],
};

export const fence = {
  names: ['fence'],
  params: { length: 3, color: 'white' },
  build: ({ length: l, color }) => {
    const gaps = Math.max(1, Math.round(l));
    const parts = [];
    for (let i = 0; i <= gaps; i++)
      parts.push({ name: `post-${i + 1}`, shape: 'cube', size: [0.1, 1, 0.1], at: [-l / 2 + (l * i) / gaps, 0, 0], color });
    for (const [n, y] of [[1, 0.3], [2, 0.7]])
      parts.push({ name: `rail-${n}`, shape: 'rod', size: [0.07, l, 0.07], at: [0, y, 0], rotate: [0, 0, 90], color });
    return parts;
  },
};

export const tower = {
  names: ['tower'],
  params: { height: 6, color: 'white' },
  build: ({ height: h, color }) => [
    { name: 'body', shape: 'cylinder', size: [2, h * 0.75, 2], at: [0, 0, 0], color },
    { name: 'roof', shape: 'cone', size: [2.5, h * 0.25, 2.5], at: [0, h * 0.75, 0], color: 'red' },
    { name: 'door', shape: 'cube', size: [0.8, 1.6, 0.2], at: [0, 0, 0.95], color: 'black' },
    { name: 'window', shape: 'cube', size: [0.5, 0.7, 0.2], at: [0, h * 0.55, 0.95], color: 'blue' },
  ],
};

export const rocket = {
  names: ['rocket', 'spaceship', 'space ship'],
  params: { height: 5, color: 'white' },
  build: ({ height: h, color }) => {
    const w = h * 0.22;
    // a fin is a thin wedge half inside the body
    const fin = (n, x, z, turn) => ({
      name: `fin-${n}`,
      shape: 'wedge',
      size: [w * 1.1, h * 0.28, 0.1],
      at: [x, 0, z],
      rotate: [0, turn, 0],
      color: 'red',
    });
    return [
      { name: 'body', shape: 'cylinder', size: [w, h * 0.72, w], at: [0, 0, 0], color },
      { name: 'nose', shape: 'cone', size: [w, h * 0.28, w], at: [0, h * 0.72, 0], color: 'red' },
      { name: 'window', shape: 'sphere', size: [w * 0.45, w * 0.45, w * 0.3], at: [0, h * 0.5, w / 2], color: 'blue' },
      fin(1, w / 2, 0, 0),
      fin(2, -w / 2, 0, 0),
      fin(3, 0, w / 2, 90),
      fin(4, 0, -w / 2, 90),
    ];
  },
};
