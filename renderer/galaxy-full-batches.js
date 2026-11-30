import * as THREE from './assets/vendor/three/three.module.js';

const ORBIT_SEGMENTS = 128;
const TAU = Math.PI * 2;
const WHITE = new THREE.Color(0xffffff);
const ORIGIN = new THREE.Vector3();

function attribute(size, components) {
  return new THREE.InstancedBufferAttribute(new Float32Array(size * components), components)
    .setUsage(THREE.DynamicDrawUsage);
}

function useInstanceOpacity(material, varyingName, attributeName) {
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float ${attributeName};
        varying float ${varyingName};`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${varyingName} = ${attributeName};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float ${varyingName};`)
      .replace('#include <opaque_fragment>', `diffuseColor.a *= ${varyingName};
        #include <opaque_fragment>`);
  };
}

function createSphereBatches(scene, geometry, capacity, glowCapacity, surfaceMaterial, glowMaterial) {
  const surface = new THREE.InstancedMesh(geometry, surfaceMaterial, capacity);
  surface.name = 'galaxy-batched-surfaces';
  surface.count = 0;
  surface.frustumCulled = false;
  surface.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  surface.setColorAt(0, WHITE);
  surface.instanceColor.setUsage(THREE.DynamicDrawUsage);
  scene.add(surface);

  if (!glowCapacity) return {surface, glow:null, glowOpacity:null};
  const glowGeometry = geometry.clone();
  const glowOpacity = attribute(glowCapacity, 1);
  glowGeometry.setAttribute('instanceGlowOpacity', glowOpacity);
  const glow = new THREE.InstancedMesh(glowGeometry, glowMaterial, glowCapacity);
  glow.name = 'galaxy-batched-glows';
  glow.count = 0;
  glow.frustumCulled = false;
  glow.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  glow.setColorAt(0, WHITE);
  glow.instanceColor.setUsage(THREE.DynamicDrawUsage);
  scene.add(glow);
  return {surface,glow,glowOpacity};
}

function createOrbitBatch(scene, bodies, orbitOpacity) {
  const tracks = bodies.filter(body => body.orbitEnabled).map(body => {
    const {orbitRadius, orbitInclination, orbitEccentricity} = body.node.orbitParams;
    return {body, center: body.orbitParent?.group.position ?? ORIGIN, depth: 0,
      shape: [orbitRadius,Math.sin(orbitInclination),orbitEccentricity],
      opacity: orbitOpacity[body.node.type] ?? .06};
  });
  if (!tracks.length) return null;

  // A shared set of 128 line segments recreates each original orbit's curve.
  // The shape and the moving parent position are supplied once per curve.
  const unit = new Float32Array(ORBIT_SEGMENTS * 6);
  for (let segment = 0; segment < ORBIT_SEGMENTS; segment++) {
    const start = TAU * segment / ORBIT_SEGMENTS;
    const end = TAU * (segment + 1) / ORBIT_SEGMENTS;
    unit.set([Math.cos(start),0,Math.sin(start),Math.cos(end),0,Math.sin(end)],segment*6);
  }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(unit,3));
  const centers = attribute(tracks.length,3), shapes = attribute(tracks.length,3);
  const colors = attribute(tracks.length,3), opacities = attribute(tracks.length,1);
  geometry.setAttribute('orbitCenter',centers);
  geometry.setAttribute('orbitShape',shapes);
  geometry.setAttribute('color',colors);
  geometry.setAttribute('orbitAlpha',opacities);

  const material = new THREE.LineBasicMaterial({vertexColors:true,transparent:true,depthWrite:false});
  useInstanceOpacity(material,'vOrbitAlpha','orbitAlpha');
  const baseShader = material.onBeforeCompile;
  material.onBeforeCompile = shader => {
    baseShader(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 orbitCenter;
        attribute vec3 orbitShape;`)
      .replace('#include <begin_vertex>', `
        float radius = orbitShape.x * (1.0 - orbitShape.z * orbitShape.z)
          / (1.0 + orbitShape.z * position.x);
        float orbitZ = radius * position.z;
        vec3 transformed = orbitCenter + vec3(radius * position.x, orbitZ * orbitShape.y, orbitZ);`);
  };
  material.customProgramCacheKey = () => 'munin-full-orbit-lines';
  const mesh = new THREE.LineSegments(geometry,material);
  mesh.name = 'galaxy-batched-orbits';
  mesh.frustumCulled = false;
  scene.add(mesh);

  const rendered = [];
  function update(camera) {
    rendered.length = 0;
    const matrix = camera.matrixWorldInverse.elements;
    for (const track of tracks) {
      if (!track.body.orbitVisible) continue;
      const {x,y,z} = track.center;
      track.depth = matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14];
      rendered.push(track);
    }
    rendered.sort((first,second) => first.depth - second.depth);
    for (let index = 0; index < rendered.length; index++) {
      const {center,shape,body,opacity} = rendered[index];
      centers.setXYZ(index,center.x,center.y,center.z);
      shapes.setXYZ(index,shape[0],shape[1],shape[2]);
      colors.setXYZ(index,body.color.r,body.color.g,body.color.b);
      opacities.setX(index,opacity * body.fade);
    }
    geometry.instanceCount = rendered.length;
    mesh.visible = rendered.length > 0;
    for (const attribute of [centers,shapes,colors,opacities]) attribute.needsUpdate = true;
  }
  return {update};
}

export function createFullGalaxyBatches(scene, details, bodies, orbitOpacity) {
  if (!bodies.length) return null;
  const surfaceMaterial = new THREE.MeshBasicMaterial();
  const glowMaterial = new THREE.MeshBasicMaterial({
    transparent:true,depthWrite:false,side:THREE.BackSide,blending:THREE.AdditiveBlending,
  });
  useInstanceOpacity(glowMaterial,'vGlowOpacity','instanceGlowOpacity');
  glowMaterial.customProgramCacheKey = () => 'munin-full-body-glows';
  const glowCapacity = bodies.filter(body => body.hasGlow).length;
  const spheres = details.map(geometry => createSphereBatches(scene,geometry,bodies.length,
    glowCapacity,surfaceMaterial,glowMaterial));
  if (!glowCapacity) glowMaterial.dispose();
  const orbit = createOrbitBatch(scene,bodies,orbitOpacity);
  const matrix = new THREE.Matrix4();

  function writeSphere(mesh,index,position,scale,color) {
    matrix.makeScale(scale,scale,scale).setPosition(position);
    mesh.setMatrixAt(index,matrix);
    mesh.setColorAt(index,color);
  }

  function update(camera) {
    for (const {surface,glow} of spheres) {
      surface.count = 0;
      if (glow) glow.count = 0;
    }
    for (const body of bodies) {
      if (!body.group.visible) continue;
      const {surface,glow,glowOpacity} = spheres[body.meshDetail];
      const scale = body.radius * body.group.scale.x;
      writeSphere(surface,surface.count++,body.group.position,scale,body.surfaceColor);
      if (body.hasGlow) {
        const index = glow.count++;
        writeSphere(glow,index,body.group.position,scale * 1.5,body.glowColor);
        glowOpacity.setX(index,body.glowOpacity);
      }
    }
    for (const {surface,glow,glowOpacity} of spheres) {
      for (const mesh of [surface,glow]) {
        if (!mesh) continue;
        mesh.visible = mesh.count > 0;
        if (!mesh.visible) continue;
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor.needsUpdate = true;
      }
      if (glow?.visible) glowOpacity.needsUpdate = true;
    }
    orbit?.update(camera);
  }

  function dispose() {
    for (const {surface,glow} of spheres) {
      surface.dispose();
      glow?.dispose();
    }
  }
  return {update,dispose};
}
