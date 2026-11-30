import * as THREE from './assets/vendor/three/three.module.js';

// The preview's plan dimensions, with Three's +X facing forward and +Y up.
const HULL = [[-90, -14], [-65, -22], [-11, -20], [41, -13], [106, -4], [116, 0],
  [106, 4], [41, 13], [-11, 20], [-65, 22], [-90, 14]];
const ARMOR = [[-76, -13], [-54, -18], [-3, -17], [42, -10], [105, -3], [113, 0],
  [105, 3], [42, 10], [-3, 17], [-54, 18], [-76, 13]];
const COLORS = {
  keel: '#526a85', hull: '#758ba4', armor: '#9bb2cc', wing: '#556d89', spar: '#9bb2cc',
  engine: '#556d89', nozzle: '#344b65', collar: '#7891ac', sink: '#48627e', rib: '#a2bbd2',
  spine: '#48627e', hatch: '#48627e', glassBase: '#172e47', glass: '#39afc7',
  frame: '#bbcddd', light: '#8df2ff', fastener: '#304a66',
};

function roundedPlan(x, side, width, depth, radius) {
  const r = Math.min(radius, width / 2, depth / 2);
  const corners = [[x + width - r, side + r], [x + width - r, side + depth - r],
    [x + r, side + depth - r], [x + r, side + r]];
  const ring = [];
  for (let corner = 0; corner < corners.length; corner++) {
    const [cx, cz] = corners[corner];
    for (let step = 0; step <= 2; step++) {
      const angle = (corner - 1 + step / 2) * Math.PI / 2;
      ring.push([cx + Math.cos(angle) * r, cz + Math.sin(angle) * r]);
    }
  }
  return ring;
}

/** Returns a single shared-material mesh, centered with a two-unit hull length. */
export function createStarshipModel() {
  const positions = [];
  const colors = [];
  const palette = Object.fromEntries(Object.entries(COLORS).map(([name, color]) => [name, new THREE.Color(color)]));
  const keyLight = new THREE.Vector3(-.25, .91, -.32).normalize();
  const topNormal = new THREE.Vector3(0, 1, 0);
  const bottomNormal = new THREE.Vector3(0, -1, 0);
  const edgeA = new THREE.Vector3();
  const edgeB = new THREE.Vector3();
  const normal = new THREE.Vector3();

  // Bake the model's facet colors so it stays legible with the galaxy's unlit rendering.
  function triangle(a, b, c, part, outward) {
    normal.crossVectors(edgeA.subVectors(b, a), edgeB.subVectors(c, a));
    if (normal.lengthSq() < 1e-10) return;
    if (normal.dot(outward) < 0) {
      [b, c] = [c, b];
      normal.negate();
    }
    normal.normalize();
    const diffuse = Math.max(0, normal.dot(keyLight));
    const shade = part === 'light' ? .78 + diffuse * .22 : .42 + .51 * diffuse + .07 * Math.max(0, normal.y);
    const color = palette[part];
    for (const vertex of [a, b, c]) {
      positions.push(vertex.x, vertex.y, vertex.z);
      colors.push(color.r * shade, color.g * shade, color.b * shade);
    }
  }

  function solid(plan, bottom, thickness, part) {
    const ring = plan.map(([x, side, top = bottom + thickness]) => ({
      point: new THREE.Vector2(x, side),
      upper: new THREE.Vector3(x, top, side),
      lower: new THREE.Vector3(x, bottom, side),
    }));
    if (THREE.ShapeUtils.area(ring.map(vertex => vertex.point)) < 0) ring.reverse();
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(ring.map(vertex => vertex.point), [])) {
      triangle(ring[a].upper, ring[b].upper, ring[c].upper, part, topNormal);
      triangle(ring[a].lower, ring[b].lower, ring[c].lower, part, bottomNormal);
    }
    const outward = new THREE.Vector3();
    for (let index = 0; index < ring.length; index++) {
      const a = ring[index];
      const b = ring[(index + 1) % ring.length];
      outward.set(b.point.y - a.point.y, 0, a.point.x - b.point.x);
      triangle(a.lower, b.lower, b.upper, part, outward);
      triangle(a.lower, b.upper, a.upper, part, outward);
    }
  }

  function slab(x, side, width, depth, bottom, thickness, part, radius = 2) {
    solid(roundedPlan(x, side, width, depth, radius), bottom, thickness, part);
  }

  function fastener(x, side, height) {
    const ring = Array.from({length: 6}, (_, index) => {
      const angle = index * Math.PI / 3;
      return [x + Math.cos(angle) * 1.25, side + Math.sin(angle) * 1.25];
    });
    solid(ring, height, .23, 'fastener');
  }

  for (const sign of [-1, 1]) {
    const mirror = plan => plan.map(([x, side]) => [x, side * sign]);
    solid(mirror([[-69, 12], [41, 11], [-4, 24], [-72, 48], [-107, 43], [-91, 26]]), 1, 4, 'wing');
    solid(mirror([[-101, 42], [-72, 47], [-19, 28], [-42, 27]]), 5, 1.2, 'spar');
    solid(mirror([[-103, 41], [-85, 44], [-82, 47], [-100, 44]]), 5.1, 1.3, 'light');

    const engine = 34 * sign;
    slab(-109, engine - 8, 68, 16, 4.5, 11, 'engine', 5);
    slab(-116, engine - 8.5, 10, 17, 4.2, 11.5, 'nozzle', 3);
    slab(-108, engine - 9.2, 6, 18.4, 3.9, 12.8, 'collar');
    slab(-47, engine - 7, 11, 14, 5, 8, 'collar');
    slab(-96, engine - 4, 43, 8, 15.5, 1.5, 'sink');
    for (const x of [-91, -84, -77, -70, -63, -56]) slab(x, engine - 3.8, 2, 7.6, 17, 1, 'rib', .4);
    slab(-115, engine - 4.2, 2.5, 8.4, 15.7, 1.1, 'light', .4);
    for (const side of [engine - 4, engine + 4]) {
      fastener(-105, side, 16.7);
      fastener(-45, side, 15.55);
    }

    const hatch = 12 * sign;
    slab(-58, hatch - 2.5, 29, 5, 15, 1.15, 'hatch');
    for (const x of [-53, -47, -41, -35]) slab(x, hatch - 1.4, 1.6, 2.8, 16.15, .6, 'rib', .35);
    slab(-23, hatch - 2, 9, 4, 15, 1, 'hatch', 1);
    for (const x of [-61, -25, -12, 2]) fastener(x, hatch, 15);
  }

  solid(HULL, -3.5, 9, 'keel');
  solid(HULL, 5.5, 5.5, 'hull');
  solid(ARMOR, 11, 4, 'armor');
  solid([[-74, -8], [-53, -11], [-15, -9], [-8, -6], [-8, 6], [-15, 9], [-53, 11], [-74, 8]], 15, 5, 'spine');
  solid([[-10, -10], [29, -7], [49, 0], [29, 7], [-10, 10]], 15, 4, 'armor');
  solid([[-9, -9, 21], [30, -6, 19.2], [46, 0, 15.2], [28, 6, 19.2], [-9, 9, 21]], 15, 0, 'glassBase');
  solid([[-9, -8, 22], [23, -5, 21], [33, 0, 19.2], [22, 5, 21], [-9, 8, 22]], 19, 0, 'glass');
  solid([[9, -7.2, 22.2], [12, -6.5, 22.1], [12, 6.5, 22.1], [9, 7.2, 22.2]], 20.9, 0, 'frame');
  solid([[52, -2], [92, -1.1], [104, 0], [92, 1.1], [52, 2]], 15, .85, 'light');

  const geometry = new THREE.BufferGeometry();
  geometry.name = 'galaxy-starship-geometry';
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeBoundingBox();
  const center = geometry.boundingBox.getCenter(new THREE.Vector3());
  const length = geometry.boundingBox.max.x - geometry.boundingBox.min.x;
  geometry.translate(-center.x, -center.y, -center.z);
  geometry.scale(2 / length, 2 / length, 2 / length);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  const material = new THREE.MeshBasicMaterial({vertexColors: true, toneMapped: false});
  material.name = 'galaxy-starship-material';
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'galaxy-starship-model';
  return mesh;
}
