// Settings: "add a house with 2 floors", "add a big red house" (wider, red roof).
export const house = {
  names: ['house', 'home', 'cottage', 'hut'],
  params: { width: 4, depth: 3, floors: 1, wall: 'white', roof: 'red' },
  build: ({ width: w, depth: d, floors, wall, roof }) => {
    const h = 2.5 * floors;
    const parts = [
      { name: 'walls', shape: 'cube', size: [w, h, d], at: [0, 0, 0], color: wall },
      { name: 'roof', shape: 'wedge', size: [w + 0.4, 1.5, d + 0.4], at: [0, h, 0], color: roof },
      { name: 'door', shape: 'cube', size: [0.9, 2, 0.1], at: [0, 0, d / 2], color: 'black' },
      { name: 'chimney', shape: 'cube', size: [0.4, 1.4, 0.4], at: [w / 4, h + 0.3, -d / 5], color: 'red' },
    ];
    for (let f = 0; f < floors; f++)
      for (const x of [-w / 4, w / 4])
        parts.push({
          name: `window-${f}-${x < 0 ? 'l' : 'r'}`,
          shape: 'cube',
          size: [0.8, 0.8, 0.1],
          at: [x, 1.1 + 2.5 * f, d / 2],
          color: 'blue',
        });
    return parts;
  },
};
