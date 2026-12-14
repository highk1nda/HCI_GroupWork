// Tree, pine and snowman.
import { scaleParts } from './parts.js';

export const tree = {
  names: ['tree', 'oak'],
  params: { height: 5, color: 'green' },
  build: ({ height: h, color }) => [
    { name: 'trunk', shape: 'cylinder', size: [h * 0.08, h * 0.45, h * 0.08], at: [0, 0, 0], color: 'orange' },
    { name: 'crown', shape: 'sphere', size: [h * 0.6, h * 0.65, h * 0.6], at: [0, h * 0.35, 0], color },
  ],
};

export const pine = {
  names: ['pine', 'pine tree', 'fir', 'fir tree', 'christmas tree'],
  params: { height: 6, color: 'green' },
  build: ({ height: h, color }) => [
    { name: 'trunk', shape: 'cylinder', size: [h * 0.07, h * 0.2, h * 0.07], at: [0, 0, 0], color: 'orange' },
    { name: 'crown-1', shape: 'cone', size: [h * 0.5, h * 0.4, h * 0.5], at: [0, h * 0.15, 0], color },
    { name: 'crown-2', shape: 'cone', size: [h * 0.4, h * 0.36, h * 0.4], at: [0, h * 0.38, 0], color },
    { name: 'crown-3', shape: 'cone', size: [h * 0.3, h * 0.4, h * 0.3], at: [0, h * 0.6, 0], color },
  ],
};

export const snowman = {
  names: ['snowman'],
  params: { size: 1 },
  build: ({ size }) =>
    scaleParts(
      [
        { name: 'bottom', shape: 'sphere', size: [1, 1, 1], at: [0, 0, 0], color: 'white' },
        { name: 'middle', shape: 'sphere', size: [0.75, 0.75, 0.75], at: [0, 0.85, 0], color: 'white' },
        { name: 'head', shape: 'sphere', size: [0.5, 0.5, 0.5], at: [0, 1.48, 0], color: 'white' },
        // cone lying down, tip towards the front
        { name: 'nose', shape: 'cone', size: [0.1, 0.35, 0.1], at: [0, 1.68, 0.38], rotate: [90, 0, 0], color: 'orange' },
        { name: 'eye-l', shape: 'sphere', size: [0.07, 0.07, 0.07], at: [-0.09, 1.8, 0.2], color: 'black' },
        { name: 'eye-r', shape: 'sphere', size: [0.07, 0.07, 0.07], at: [0.09, 1.8, 0.2], color: 'black' },
        { name: 'arm-l', shape: 'rod', size: [0.06, 0.8, 0.06], at: [-0.6, 1.15, 0], rotate: [0, 0, 60], color: 'orange' },
        { name: 'arm-r', shape: 'rod', size: [0.06, 0.8, 0.06], at: [0.6, 1.15, 0], rotate: [0, 0, -60], color: 'orange' },
      ],
      size,
    ),
};
