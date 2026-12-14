// Metres -> scene objects. Prefabs and the AI only talk about sizes and bottom-centres; the
// shape's own bounding box decides the scale, so nobody needs to know that a rod is 1.5 long.
import * as THREE from 'three';
import { geometryFor } from '../scene/presets.js';
import { colorHex } from './parts.js';

const rad = THREE.MathUtils.degToRad;

/** Size of the untouched shape (its bounding box). */
function baseSize(shape) {
  return geometryFor(shape).boundingBox.getSize(new THREE.Vector3()).toArray();
}

/** The scale that makes a shape exactly `size` metres big. @param {import('../types.js').Shape} shape @param {number[]} size */
export function sizeToScale(shape, size) {
  const base = baseSize(shape);
  return size.map((s, i) => s / base[i]);
}

/** Box around a scaled + rotated shape that stands at the origin (every vertex, so it's exact). */
function turnedBox(shape, scale, rotation) {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation, 'XYZ')),
    new THREE.Vector3(...scale),
  );
  const pos = geometryFor(shape).attributes.position;
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) box.expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(m));
  return box;
}

/** Part -> position / rotation / scale (position so that `at` is the bottom-centre), plus its box. */
export function partTransform(part) {
  const scale = sizeToScale(part.shape, part.size);
  const rotation = (part.rotate ?? [0, 0, 0]).map(rad);
  const box = turnedBox(part.shape, scale, rotation);
  const c = box.getCenter(new THREE.Vector3());
  const position = [part.at[0] - c.x, part.at[1] - box.min.y, part.at[2] - c.z];
  box.translate(new THREE.Vector3(...position));
  return { position, rotation, scale, box };
}

/** Box around a whole build. @returns {THREE.Box3} */
export function partsBox(parts) {
  const box = new THREE.Box3();
  for (const p of parts) box.union(partTransform(p).box);
  return box;
}

/**
 * Parts -> scene objects with ids like "house-1/roof", moved by `offset`.
 * @returns {import('../types.js').SceneObject[]}
 */
export function partsToObjects(groupId, parts, offset, defaultColor) {
  return parts.map((p) => {
    const { position, rotation, scale } = partTransform(p);
    return {
      id: `${groupId}/${p.name}`,
      shape: p.shape,
      position: /** @type {any} */ (position.map((v, i) => v + offset[i])),
      rotation: /** @type {any} */ (rotation),
      scale: /** @type {any} */ (scale),
      color: colorHex(p.color) ?? defaultColor,
      ...(p.mesh && { mesh: structuredClone(p.mesh) }),
    };
  });
}

/** The reverse, for "Save as prefab": objects -> parts, standing on the ground around (0, 0). */
export function objectsToParts(list) {
  const round = (v) => Math.round(v * 1e4) / 1e4;
  const parts = list.map((o) => {
    const scale = o.scale.map((v) => Math.abs(v) || 1e-4);
    const box = turnedBox(o.shape, scale, o.rotation).translate(new THREE.Vector3(...o.position));
    const c = box.getCenter(new THREE.Vector3());
    return {
      name: o.id.split('/').pop(),
      shape: o.shape,
      size: baseSize(o.shape).map((v, i) => v * scale[i]),
      at: [c.x, box.min.y, c.z],
      color: o.color,
      ...(o.rotation.some((v) => v) && { rotate: o.rotation.map(THREE.MathUtils.radToDeg) }),
      ...(o.mesh && { mesh: structuredClone(o.mesh) }),
    };
  });
  const box = partsBox(parts);
  const c = box.getCenter(new THREE.Vector3());
  for (const p of parts) {
    p.at = [p.at[0] - c.x, p.at[1] - box.min.y, p.at[2] - c.z].map(round);
    p.size = p.size.map(round);
    if (p.rotate) p.rotate = p.rotate.map(round);
  }
  return parts;
}
