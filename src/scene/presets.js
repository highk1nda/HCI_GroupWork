// The shape "recipes": how each shape is built in Three.js, its material,
// and the little preview pictures used on buttons.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { SHAPES } from '../types.js';

/** Geometries are shared between meshes (materials are not), so build each shape once. */
const cache = new Map();

/** Make a fresh geometry for a shape. @param {import('../types.js').Shape} shape */
function build(shape) {
  switch (shape) {
    case 'cube':
      return new THREE.BoxGeometry(1, 1, 1);
    case 'sphere':
      return new THREE.SphereGeometry(0.5, 32, 16);
    case 'cone':
      return new THREE.ConeGeometry(0.5, 1, 32);
    case 'cylinder':
      return new THREE.CylinderGeometry(0.5, 0.5, 1, 32);
    case 'rod':
      return new THREE.CylinderGeometry(0.08, 0.08, 1.5, 16);
    case 'heart': {
      // draw a flat 2D heart outline with 4 curves, then extrude it to give it depth
      const h = new THREE.Shape();
      h.moveTo(0, 0.5);
      h.bezierCurveTo(0, 0.8, -0.5, 0.8, -0.5, 0.4);
      h.bezierCurveTo(-0.5, 0.1, 0, -0.1, 0, -0.5);
      h.bezierCurveTo(0, -0.1, 0.5, 0.1, 0.5, 0.4);
      h.bezierCurveTo(0.5, 0.8, 0, 0.8, 0, 0.5);
      return new THREE.ExtrudeGeometry(h, {
        depth: 0.3,
        bevelEnabled: true,
        bevelSize: 0.05,
        bevelThickness: 0.05,
        curveSegments: 24,
      }).center();
    }
    case 'wedge': {
      // triangular prism: a triangle (seen from the front) with depth, ridge along z
      const t = new THREE.Shape();
      t.moveTo(-0.5, -0.5);
      t.lineTo(0.5, -0.5);
      t.lineTo(0, 0.5);
      return new THREE.ExtrudeGeometry(t, { depth: 1, bevelEnabled: false }).center();
    }
    case 'pyramid':
      return pyramid(1);
    default:
      throw new Error(`Unknown shape: ${shape}`);
  }
}

/** 4-sided pyramid with a 1 x 1 base (a cone with 4 sides, turned so the base lines up with x and z). */
function pyramid(rows) {
  const cone = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, rows).rotateY(Math.PI / 4);
  const flat = cone.toNonIndexed(); // every face lit on its own: a pyramid has no round sides
  flat.computeVertexNormals();
  cone.dispose();
  return flat;
}

/** Rows of points along an editable shape: a bend needs about 10 to look smooth. */
const ROWS = 10;

/**
 * Editable wedge / pyramid: a box grid whose width (and depth) shrinks to the top.
 * That gives rows of points in every direction, unlike the 5 or 6 corners of the preset.
 * @param {boolean} both  false = only x shrinks (wedge), true = x and z (pyramid)
 */
function taperedBox(both) {
  const g = new THREE.BoxGeometry(1, 1, 1, ROWS, ROWS, ROWS);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const k = 0.5 - pos.getY(i); // 1 at the bottom, 0 at the top
    pos.setX(i, pos.getX(i) * k);
    if (both) pos.setZ(i, pos.getZ(i) * k);
  }
  return g;
}

/** The shared geometry for a shape, built on first use. @param {import('../types.js').Shape} shape @returns {THREE.BufferGeometry} */
export function geometryFor(shape) {
  if (!cache.has(shape)) {
    const geometry = build(shape);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    cache.set(shape, geometry);
  }
  return cache.get(shape);
}

/** Editable versions of the shapes, built once (see editableBase). */
const editableCache = new Map();

/**
 * The shape as an editable "cage": same size as the preset, but
 *  - with more rows of vertices (segments), so it can bend instead of only stretching, and
 *  - with corners welded. A plain BoxGeometry is 6 separate sheets (24 corners, not 8),
 *    so dragging one corner would tear a face off. mergeVertices joins points at the same spot.
 * Built the same way every time, so saved vertex lists always line up with it.
 * Returns a fresh copy the caller owns.
 * @param {import('../types.js').Shape} shape
 * @returns {THREE.BufferGeometry}
 */
export function editableBase(shape) {
  if (!editableCache.has(shape)) {
    let g;
    switch (shape) {
      case 'cube':
        g = new THREE.BoxGeometry(1, 1, 1, ROWS, ROWS, ROWS);
        break;
      case 'sphere':
        g = new THREE.SphereGeometry(0.5, 32, 16);
        break;
      case 'cone':
        g = new THREE.ConeGeometry(0.5, 1, 32, ROWS);
        break;
      case 'cylinder':
        g = new THREE.CylinderGeometry(0.5, 0.5, 1, 32, ROWS);
        break;
      case 'rod':
        g = new THREE.CylinderGeometry(0.08, 0.08, 1.5, 16, ROWS);
        break;
      case 'wedge':
        g = taperedBox(false);
        break;
      case 'pyramid':
        g = taperedBox(true);
        break;
      default:
        g = geometryFor(shape).clone(); // heart: already detailed enough
    }
    // normals and texture coordinates differ per face, which stops corners from welding: drop them
    g.deleteAttribute('normal');
    g.deleteAttribute('uv');
    const welded = dropEmptyTriangles(mergeVertices(g, 1e-4));
    g.dispose();
    editableCache.set(shape, welded);
  }
  return editableCache.get(shape).clone();
}

/** Welding can squash triangles to a line (at the tip of a pyramid): leave those out. */
function dropEmptyTriangles(g) {
  const keep = [];
  const { array } = g.index;
  for (let i = 0; i < array.length; i += 3) {
    const [a, b, c] = [array[i], array[i + 1], array[i + 2]];
    if (a !== b && b !== c && a !== c) keep.push(a, b, c);
  }
  g.setIndex(keep);
  return g;
}

/** Height to lift a new object by so it sits on the grid. */
export function restHeight(shape) {
  // shapes are centered on 0, so the bottom is below the floor; lift by that much
  return -geometryFor(shape).boundingBox.min.y;
}

/** A new material per object, so recoloring one doesn't recolor others. */
export function createMaterial(color) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05 });
}

let iconCache = null; // icons are made once, then reused

/** Shape icons, rendered once and shared (toolbar, Hand settings, gesture ring). */
export function shapeIcons() {
  return (iconCache ??= renderIcons());
}

/**
 * Render each preset once with a small offscreen renderer and return data URLs,
 * so toolbar icons always match the real models.
 * @returns {Partial<Record<import('../types.js').Shape, string>>}
 */
export function renderIcons(color = '#8d97a8') {
  const icons = {};
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(64, 64, false);

    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8a80, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 2);
    sun.position.set(3, 6, 5);
    scene.add(sun);
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
    camera.position.set(2.2, 1.7, 3.2);
    camera.lookAt(0, 0, 0);

    const material = createMaterial(color);
    for (const shape of SHAPES) {
      const geometry = geometryFor(shape);
      const mesh = new THREE.Mesh(geometry, material);
      // scale every shape to the same size and center it, so all icons look evenly framed
      const center = geometry.boundingSphere.center;
      const fit = 0.95 / geometry.boundingSphere.radius;
      mesh.scale.setScalar(fit);
      mesh.position.copy(center).multiplyScalar(-fit);
      scene.add(mesh);
      renderer.render(scene, camera);
      icons[shape] = renderer.domElement.toDataURL('image/png');
      scene.remove(mesh);
    }
    material.dispose();
  } catch (err) {
    console.warn('Icon rendering failed, falling back to text buttons', err);
  } finally {
    renderer?.dispose();
    renderer?.forceContextLoss();
  }
  return icons;
}
