import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { TRACK_CURB_WIDTH, TRACK_HALF_WIDTH, TRACK_WALL_HALF_WIDTH } from '../constants';
import type { LevelConfig } from '../types';
import type { ProceduralTextures } from './textures';
import { findClosestTrackPoint, sampleTrackAtT, type TrackData } from './trackMath';

export interface TrackEnvironment {
  group: THREE.Group;
  gantryLights: THREE.MeshStandardMaterial[];
  updateCrowd?: (time: number, cheeringActive?: boolean) => void;
  dispose: () => void;
}

export function buildTrackEnvironment(
  track: TrackData,
  textures: ProceduralTextures,
  level: LevelConfig,
  isSoftwareGl: boolean
): TrackEnvironment {
  const group = new THREE.Group();
  group.name = `KSApexCircuit_${level.id}`;

  const theme = level.theme;
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  // 1. Level-Themed Sky Dome + Sun
  const sky = new Sky();
  sky.scale.setScalar(1300);
  const skyUniforms = sky.material.uniforms;
  skyUniforms['turbidity'].value = theme.skyTurbidity;
  skyUniforms['rayleigh'].value = theme.skyRayleigh;
  skyUniforms['mieCoefficient'].value = 0.005;
  skyUniforms['mieDirectionalG'].value = 0.82;
  const sun = new THREE.Vector3();
  const phi = THREE.MathUtils.degToRad(90 - theme.sunElevationDeg);
  const theta = THREE.MathUtils.degToRad(theme.sunAzimuthDeg);
  sun.setFromSphericalCoords(1, phi, theta);
  skyUniforms['sunPosition'].value.copy(sun);
  group.add(sky);

  // 2. Sculpted Terrain Ground (depressed cleanly under track corridor)
  const terrainSize = 720;
  const terrainSegs = isSoftwareGl ? 64 : 84;
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, terrainSegs, terrainSegs);
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    const closest = findClosestTrackPoint(track, vx, vz);
    const distFromTrack = Math.abs(closest.lateralOffset);

    const hillScale = theme.hasSnowPeaks ? 1.55 : theme.hasCanyonMesas ? 1.25 : 1.0;
    const hillWave =
      (Math.sin(vx * 0.018) * Math.cos(vz * 0.016) * 5.5 + Math.sin(vx * 0.045 + vz * 0.03) * 1.4) *
      hillScale;
    const outerRise = Math.max(0, (distFromTrack - 28) * (theme.hasSnowPeaks ? 0.22 : 0.14));
    const blend = THREE.MathUtils.smoothstep(distFromTrack, TRACK_WALL_HALF_WIDTH + 5.5, 28);
    const baseRoadY = closest.point.y - 0.78;
    const naturalY = Math.max(-0.5, closest.point.y - 0.35 + hillWave * 0.65 + outerRise);
    posAttr.setY(i, THREE.MathUtils.lerp(baseRoadY, naturalY, blend));
  }
  terrainGeo.computeVertexNormals();
  geometries.push(terrainGeo);

  const terrainMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.terrainMap,
    roughness: 0.92,
    metalness: 0.0,
  });
  materials.push(terrainMat);

  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = !isSoftwareGl;
  group.add(terrainMesh);

  // 3. Continuous 3D Asphalt Ribbon + Curbs + Armco Guardrails (Correct +Y winding)
  const samples = track.samples;
  const n = samples.length;

  const buildRibbon = (
    innerOffset: number,
    outerOffset: number,
    yOffset: number,
    uRepeatPerSample: number,
    mat: THREE.Material,
    receiveShadow: boolean
  ) => {
    const vertCount = (n + 1) * 2;
    const positions = new Float32Array(vertCount * 3);
    const normals = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const indices: number[] = [];

    for (let i = 0; i <= n; i++) {
      const s = samples[i % n];
      const vCoord = i * uRepeatPerSample;

      const lx = s.point.x + s.right.x * innerOffset;
      const lz = s.point.z + s.right.z * innerOffset;
      const rx = s.point.x + s.right.x * outerOffset;
      const rz = s.point.z + s.right.z * outerOffset;
      const py = s.point.y + yOffset;

      const idx2 = i * 2;
      positions[idx2 * 3] = lx;
      positions[idx2 * 3 + 1] = py;
      positions[idx2 * 3 + 2] = lz;
      normals[idx2 * 3] = 0;
      normals[idx2 * 3 + 1] = 1;
      normals[idx2 * 3 + 2] = 0;
      uvs[idx2 * 2] = 0;
      uvs[idx2 * 2 + 1] = vCoord;

      positions[(idx2 + 1) * 3] = rx;
      positions[(idx2 + 1) * 3 + 1] = py;
      positions[(idx2 + 1) * 3 + 2] = rz;
      normals[(idx2 + 1) * 3] = 0;
      normals[(idx2 + 1) * 3 + 1] = 1;
      normals[(idx2 + 1) * 3 + 2] = 0;
      uvs[(idx2 + 1) * 2] = 1;
      uvs[(idx2 + 1) * 2 + 1] = vCoord;

      if (i < n) {
        const a = idx2;
        const b = idx2 + 1;
        const c = idx2 + 2;
        const d = idx2 + 3;
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    geometries.push(geo);

    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = receiveShadow;
    group.add(mesh);
  };

  const asphaltMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.asphaltMap,
    bumpMap: textures.asphaltBump,
    bumpScale: 0.045,
    roughnessMap: textures.asphaltRoughness,
    roughness: 0.84,
    metalness: 0.08,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  materials.push(asphaltMat);
  buildRibbon(-TRACK_HALF_WIDTH, TRACK_HALF_WIDTH, 0.04, 0.25, asphaltMat, !isSoftwareGl);

  const curbMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.curbMap,
    roughness: 0.62,
    metalness: 0.06,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  materials.push(curbMat);
  buildRibbon(
    -TRACK_HALF_WIDTH - TRACK_CURB_WIDTH,
    -TRACK_HALF_WIDTH + 0.1,
    0.06,
    0.45,
    curbMat,
    !isSoftwareGl
  );
  buildRibbon(
    TRACK_HALF_WIDTH - 0.1,
    TRACK_HALF_WIDTH + TRACK_CURB_WIDTH,
    0.06,
    0.45,
    curbMat,
    !isSoftwareGl
  );

  // Vertical Armco Guardrails along both outer walls
  const railColor = theme.hasNightLights ? 0x94a3b8 : theme.hasCanyonMesas ? 0xd6d3d1 : 0xcbd5e1;
  const railMat = new THREE.MeshStandardMaterial({
    color: railColor,
    roughness: 0.34,
    metalness: 0.8,
    side: THREE.DoubleSide,
  });
  materials.push(railMat);

  const buildBarrierWall = (lateralDist: number) => {
    const vertCount = (n + 1) * 2;
    const positions = new Float32Array(vertCount * 3);
    const indices: number[] = [];
    for (let i = 0; i <= n; i++) {
      const s = samples[i % n];
      const wx = s.point.x + s.right.x * lateralDist;
      const wz = s.point.z + s.right.z * lateralDist;
      const base = i * 2;
      positions[base * 3] = wx;
      positions[base * 3 + 1] = s.point.y + 0.2;
      positions[base * 3 + 2] = wz;

      positions[(base + 1) * 3] = wx;
      positions[(base + 1) * 3 + 1] = s.point.y + 0.88;
      positions[(base + 1) * 3 + 2] = wz;

      if (i < n) {
        indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    geometries.push(geo);
    const wall = new THREE.Mesh(geo, railMat);
    group.add(wall);
  };

  buildBarrierWall(-TRACK_WALL_HALF_WIDTH);
  buildBarrierWall(TRACK_WALL_HALF_WIDTH);

  // Instanced guardrail posts
  const postGeo = new THREE.BoxGeometry(0.15, 0.96, 0.15);
  geometries.push(postGeo);
  const postMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.5,
    metalness: 0.7,
  });
  materials.push(postMat);
  const postStep = 6;
  const postCount = Math.floor(n / postStep) * 2;
  const postsMesh = new THREE.InstancedMesh(postGeo, postMat, postCount);
  const dummy = new THREE.Object3D();
  let pIdx = 0;
  for (let i = 0; i < n; i += postStep) {
    const s = samples[i];
    for (const side of [-1, 1]) {
      if (pIdx >= postCount) break;
      dummy.position.set(
        s.point.x + s.right.x * side * (TRACK_WALL_HALF_WIDTH + 0.1),
        s.point.y + 0.44,
        s.point.z + s.right.z * side * (TRACK_WALL_HALF_WIDTH + 0.1)
      );
      dummy.rotation.set(0, Math.atan2(-s.tangent.x, -s.tangent.z), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      postsMesh.setMatrixAt(pIdx++, dummy.matrix);
    }
  }
  postsMesh.instanceMatrix.needsUpdate = true;
  postsMesh.computeBoundingSphere();
  group.add(postsMesh);

  // 4. Start / Finish Line + Grid Boxes + Custom Lap Finish Gantry + Countdown Race Lights
  const finishSample = sampleTrackAtT(track, 0);
  const finishLineGeo = new THREE.PlaneGeometry(TRACK_HALF_WIDTH * 2 - 0.6, 2.2);
  finishLineGeo.rotateX(-Math.PI / 2);
  geometries.push(finishLineGeo);
  const finishLineMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.checkerMap,
    roughness: 0.68,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  materials.push(finishLineMat);
  const finishLine = new THREE.Mesh(finishLineGeo, finishLineMat);
  finishLine.position.set(finishSample.point.x, finishSample.point.y + 0.08, finishSample.point.z);
  finishLine.rotation.y = Math.atan2(-finishSample.tangent.x, -finishSample.tangent.z);
  group.add(finishLine);

  // Painted starting grid brackets
  const gridBoxGeo = new THREE.PlaneGeometry(2.3, 0.24);
  gridBoxGeo.rotateX(-Math.PI / 2);
  const gridBoxMat = new THREE.MeshBasicMaterial({
    color: 0xf8fafc,
    transparent: true,
    opacity: 0.72,
    polygonOffset: true,
    polygonOffsetFactor: -3,
  });
  geometries.push(gridBoxGeo);
  materials.push(gridBoxMat);
  for (let slot = 0; slot < 5; slot++) {
    const row = Math.floor(slot / 2);
    const col = slot % 2 === 0 ? -1 : 1;
    const tSlot = (1 - (0.015 + row * 0.018)) % 1;
    const s = sampleTrackAtT(track, tSlot);
    const box = new THREE.Mesh(gridBoxGeo, gridBoxMat);
    box.position.set(
      s.point.x + s.right.x * col * 2.4 - s.tangent.x * 2.35,
      s.point.y + 0.08,
      s.point.z + s.right.z * col * 2.4 - s.tangent.z * 2.35
    );
    box.rotation.y = Math.atan2(-s.tangent.x, -s.tangent.z);
    group.add(box);
  }

  const gantryGroup = new THREE.Group();
  gantryGroup.position.set(finishSample.point.x, finishSample.point.y, finishSample.point.z);
  gantryGroup.rotation.y = Math.atan2(-finishSample.tangent.x, -finishSample.tangent.z);
  group.add(gantryGroup);

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.36,
    metalness: 0.78,
  });
  const gantryAccentHex = theme.hasNightLights
    ? 0x0ea5e9
    : theme.hasCanyonMesas
      ? 0xea580c
      : theme.hasSakuraArches
        ? 0xe11d48
        : 0xdc2626;
  const gantryAccentMat = new THREE.MeshStandardMaterial({
    color: gantryAccentHex,
    emissive: theme.hasNightLights ? 0x0ea5e9 : 0x000000,
    emissiveIntensity: theme.hasNightLights ? 1.2 : 0,
    roughness: 0.4,
    metalness: 0.3,
  });
  materials.push(steelMat, gantryAccentMat);

  // Map-specific Lap Design Finish Gantries
  const archType = level.lapDesign?.finishArchType || 'coastal_fia';
  const lightPodGeo = new THREE.SphereGeometry(0.3, 12, 12);
  geometries.push(lightPodGeo);

  let bulbY = 6.22;
  let bulbZ = 0.45;

  if (archType === 'sakura_torii') {
    // Ornate vermilion Torii Finish Portal with gold imperial crest & lanterns
    const toriiMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      roughness: 0.35,
      metalness: 0.15,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      roughness: 0.28,
      metalness: 0.85,
    });
    materials.push(toriiMat, goldMat);

    const pGeo = new THREE.CylinderGeometry(0.65, 0.75, 8.8, 12);
    const kasagiGeo = new THREE.BoxGeometry(TRACK_WALL_HALF_WIDTH * 2 + 5.5, 0.95, 1.4);
    const nukiGeo = new THREE.BoxGeometry(TRACK_WALL_HALF_WIDTH * 2 + 3.8, 0.55, 0.9);
    const crestGeo = new THREE.CylinderGeometry(0.85, 0.85, 0.22, 16);
    crestGeo.rotateX(Math.PI / 2);
    geometries.push(pGeo, kasagiGeo, nukiGeo, crestGeo);

    const leftCol = new THREE.Mesh(pGeo, toriiMat);
    leftCol.position.set(-TRACK_WALL_HALF_WIDTH - 0.6, 4.4, 0);
    const rightCol = new THREE.Mesh(pGeo, toriiMat);
    rightCol.position.set(TRACK_WALL_HALF_WIDTH + 0.6, 4.4, 0);
    const kasagi = new THREE.Mesh(kasagiGeo, toriiMat);
    kasagi.position.set(0, 8.8, 0);
    const nuki = new THREE.Mesh(nukiGeo, toriiMat);
    nuki.position.set(0, 7.1, 0);
    const crest = new THREE.Mesh(crestGeo, goldMat);
    crest.position.set(0, 8.8, 0.8);
    const finishBanner = new THREE.Mesh(
      new THREE.BoxGeometry(TRACK_HALF_WIDTH * 2, 0.95, 0.4),
      finishLineMat
    );
    finishBanner.position.set(0, 7.1, 0);
    geometries.push(finishBanner.geometry);

    gantryGroup.add(leftCol, rightCol, kasagi, nuki, crest, finishBanner);
    bulbY = 6.2;
    bulbZ = 0.55;
  } else if (archType === 'cyber_neon') {
    // High-tech Dual Hex Portal with Cyan/Magenta Neon Glow (Level 3 Neon Horizon)
    const neonCyanMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 2.8,
      roughness: 0.2,
    });
    const neonPinkMat = new THREE.MeshStandardMaterial({
      color: 0xf43f5e,
      emissive: 0xe11d48,
      emissiveIntensity: 2.5,
      roughness: 0.2,
    });
    materials.push(neonCyanMat, neonPinkMat);

    const pGeo = new THREE.BoxGeometry(1.2, 8.4, 1.4);
    const beamGeo = new THREE.BoxGeometry(TRACK_WALL_HALF_WIDTH * 2 + 2.8, 1.6, 1.4);
    const neonStripGeo = new THREE.BoxGeometry(TRACK_WALL_HALF_WIDTH * 2 + 3.0, 0.2, 1.46);
    geometries.push(pGeo, beamGeo, neonStripGeo);

    const leftCol = new THREE.Mesh(pGeo, steelMat);
    leftCol.position.set(-TRACK_WALL_HALF_WIDTH - 0.5, 4.2, 0);
    const rightCol = new THREE.Mesh(pGeo, steelMat);
    rightCol.position.set(TRACK_WALL_HALF_WIDTH + 0.5, 4.2, 0);
    const beam = new THREE.Mesh(beamGeo, steelMat);
    beam.position.set(0, 7.6, 0);
    const cyanStrip = new THREE.Mesh(neonStripGeo, neonCyanMat);
    cyanStrip.position.set(0, 8.45, 0);
    const pinkStrip = new THREE.Mesh(neonStripGeo, neonPinkMat);
    pinkStrip.position.set(0, 6.75, 0);
    const displayGeo = new THREE.BoxGeometry(TRACK_HALF_WIDTH * 2 - 0.5, 1.1, 1.42);
    geometries.push(displayGeo);
    const display = new THREE.Mesh(displayGeo, finishLineMat);
    display.position.set(0, 7.6, 0);

    gantryGroup.add(leftCol, rightCol, beam, cyanStrip, pinkStrip, display);
    bulbY = 6.45;
    bulbZ = 0.5;
  } else if (archType === 'alpine_timber') {
    // Rustic Alpine Mountain Chalet Timber Arch with Snow-Dusted Cap
    const timberMat = new THREE.MeshStandardMaterial({
      color: 0x78350f,
      roughness: 0.85,
      metalness: 0.05,
    });
    const snowMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.65,
    });
    materials.push(timberMat, snowMat);

    const pGeo = new THREE.BoxGeometry(1.4, 7.8, 1.4);
    const beamGeo = new THREE.BoxGeometry(TRACK_WALL_HALF_WIDTH * 2 + 3.2, 1.4, 1.5);
    const snowCapGeo = new THREE.BoxGeometry(TRACK_WALL_HALF_WIDTH * 2 + 3.4, 0.35, 1.6);
    geometries.push(pGeo, beamGeo, snowCapGeo);

    const leftCol = new THREE.Mesh(pGeo, timberMat);
    leftCol.position.set(-TRACK_WALL_HALF_WIDTH - 0.6, 3.9, 0);
    const rightCol = new THREE.Mesh(pGeo, timberMat);
    rightCol.position.set(TRACK_WALL_HALF_WIDTH + 0.6, 3.9, 0);
    const beam = new THREE.Mesh(beamGeo, timberMat);
    beam.position.set(0, 7.2, 0);
    const snowCap = new THREE.Mesh(snowCapGeo, snowMat);
    snowCap.position.set(0, 7.95, 0);
    const banner = new THREE.Mesh(
      new THREE.BoxGeometry(TRACK_HALF_WIDTH * 2, 1.0, 1.52),
      finishLineMat
    );
    banner.position.set(0, 7.2, 0);
    geometries.push(banner.geometry);

    gantryGroup.add(leftCol, rightCol, beam, snowCap, banner);
    bulbY = 6.2;
    bulbZ = 0.52;
  } else if (archType === 'canyon_stone') {
    // Red Sandstone Monolith Gateway with Weathered Bronze Truss
    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0xc2410c,
      roughness: 0.94,
      flatShading: true,
    });
    materials.push(stoneMat);

    const pGeo = new THREE.BoxGeometry(1.8, 8.2, 1.8);
    const beamGeo = new THREE.BoxGeometry(TRACK_WALL_HALF_WIDTH * 2 + 3.0, 1.5, 1.5);
    geometries.push(pGeo, beamGeo);

    const leftCol = new THREE.Mesh(pGeo, stoneMat);
    leftCol.position.set(-TRACK_WALL_HALF_WIDTH - 0.8, 4.1, 0);
    const rightCol = new THREE.Mesh(pGeo, stoneMat);
    rightCol.position.set(TRACK_WALL_HALF_WIDTH + 0.8, 4.1, 0);
    const beam = new THREE.Mesh(beamGeo, steelMat);
    beam.position.set(0, 7.5, 0);
    const banner = new THREE.Mesh(
      new THREE.BoxGeometry(TRACK_HALF_WIDTH * 2, 1.1, 1.52),
      finishLineMat
    );
    banner.position.set(0, 7.5, 0);
    geometries.push(banner.geometry);

    gantryGroup.add(leftCol, rightCol, beam, banner);
    bulbY = 6.35;
    bulbZ = 0.5;
  } else {
    // Coastal FIA Professional Aerodynamic Racing Gantry
    const pillarGeo = new THREE.BoxGeometry(0.95, 7.6, 0.95);
    const beamGeo = new THREE.BoxGeometry(TRACK_WALL_HALF_WIDTH * 2 + 2.0, 1.45, 1.4);
    const bannerGeo = new THREE.BoxGeometry(TRACK_HALF_WIDTH * 2, 1.15, 1.46);
    geometries.push(pillarGeo, beamGeo, bannerGeo);

    const leftPillar = new THREE.Mesh(pillarGeo, steelMat);
    leftPillar.position.set(-TRACK_WALL_HALF_WIDTH - 0.35, 3.8, 0);
    const rightPillar = new THREE.Mesh(pillarGeo, steelMat);
    rightPillar.position.set(TRACK_WALL_HALF_WIDTH + 0.35, 3.8, 0);
    const topBeam = new THREE.Mesh(beamGeo, steelMat);
    topBeam.position.set(0, 7.2, 0);
    const banner = new THREE.Mesh(bannerGeo, finishLineMat);
    banner.position.set(0, 7.2, 0);
    const accentTrim = new THREE.Mesh(
      new THREE.BoxGeometry(TRACK_WALL_HALF_WIDTH * 2 + 2.1, 0.24, 1.5),
      gantryAccentMat
    );
    accentTrim.position.set(0, 7.98, 0);
    geometries.push(accentTrim.geometry);
    gantryGroup.add(leftPillar, rightPillar, topBeam, banner, accentTrim);
    bulbY = 6.22;
    bulbZ = 0.45;
  }

  const gantryLights: THREE.MeshStandardMaterial[] = [];
  for (let i = 0; i < 5; i++) {
    const lMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.25,
    });
    materials.push(lMat);
    gantryLights.push(lMat);
    const bulb = new THREE.Mesh(lightPodGeo, lMat);
    bulb.position.set((i - 2) * 1.4, bulbY, bulbZ);
    gantryGroup.add(bulb);
  }

  // 5. Grandstand Stadium Gallery with Spectators (Men, Women, Kids & Waving Flags!)
  const standGroup = new THREE.Group();
  standGroup.position.set(19.2, 0, -14);
  group.add(standGroup);

  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.85 });
  const roofMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.32,
    metalness: 0.24,
  });
  const pitDoorMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.45,
    metalness: 0.65,
  });
  materials.push(concreteMat, roofMat, pitDoorMat);

  const standLength = 48;
  for (let tier = 0; tier < 4; tier++) {
    const tierGeo = new THREE.BoxGeometry(2.2, 1.0 + tier * 0.95, standLength);
    geometries.push(tierGeo);
    const tierMesh = new THREE.Mesh(tierGeo, tier % 2 === 0 ? concreteMat : gantryAccentMat);
    tierMesh.position.set(tier * 2.1, (1.0 + tier * 0.95) / 2, 0);
    tierMesh.castShadow = !isSoftwareGl;
    tierMesh.receiveShadow = !isSoftwareGl;
    standGroup.add(tierMesh);
  }
  const canopyRoofGeo = new THREE.BoxGeometry(10.8, 0.42, standLength + 2);
  geometries.push(canopyRoofGeo);
  const canopyRoof = new THREE.Mesh(canopyRoofGeo, roofMat);
  canopyRoof.position.set(3.5, 7.2, 0);
  canopyRoof.rotation.z = -0.15;
  standGroup.add(canopyRoof);

  // Stadium Gallery Spectators: Men, Women, Kids with waving flags (Instanced for 60 FPS!)
  const SPECTATOR_COUNT = 88;
  const MAX_FLAGS = 24;

  const torsoGeo = new THREE.CylinderGeometry(0.22, 0.2, 0.68, 8);
  const headGeo = new THREE.SphereGeometry(0.17, 8, 8);
  const hairCapGeo = new THREE.SphereGeometry(0.19, 8, 8);
  const flagPoleGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.85, 6);
  const flagBannerGeo = new THREE.PlaneGeometry(0.44, 0.28);

  const torsoMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.58 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xf6c8a2, roughness: 0.8 });
  const hairCapMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72 });
  const flagBannerMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.35,
    side: THREE.DoubleSide,
  });

  geometries.push(torsoGeo, headGeo, hairCapGeo, flagPoleGeo, flagBannerGeo);
  materials.push(torsoMat, skinMat, hairCapMat, flagBannerMat);

  const torsoInstanced = new THREE.InstancedMesh(torsoGeo, torsoMat, SPECTATOR_COUNT);
  const headInstanced = new THREE.InstancedMesh(headGeo, skinMat, SPECTATOR_COUNT);
  const hairCapInstanced = new THREE.InstancedMesh(hairCapGeo, hairCapMat, SPECTATOR_COUNT);
  const flagPoleInstanced = new THREE.InstancedMesh(flagPoleGeo, steelMat, MAX_FLAGS);
  const flagBannerInstanced = new THREE.InstancedMesh(flagBannerGeo, flagBannerMat, MAX_FLAGS);

  const menPalette = [0xdc2626, 0x2563eb, 0x16a34a, 0xf59e0b];
  const womenPalette = [0xec4899, 0x8b5cf6, 0x06b6d4, 0xf8fafc];
  const kidsPalette = [0xfacc15, 0x38bdf8, 0x4ade80];
  const capHairPalette = [0xef4444, 0x3b82f6, 0x1e293b, 0x5c3a21];

  interface SpectatorState {
    x: number;
    baseY: number;
    z: number;
    yaw: number;
    scaleXZ: number;
    scaleY: number;
    phase: number;
    speed: number;
  }
  interface FlagState {
    x: number;
    baseY: number;
    z: number;
    yaw: number;
    phase: number;
  }

  const spectatorStates: SpectatorState[] = [];
  const flagStates: FlagState[] = [];
  const specDummy = new THREE.Object3D();
  const specColor = new THREE.Color();

  let specIdx = 0;
  let flagIdx = 0;
  for (let tier = 0; tier < 4; tier++) {
    const tierX = tier * 2.1;
    const tierBaseY = 1.0 + tier * 0.95;
    const countOnTier = 22;

    for (let c = 0; c < countOnTier; c++) {
      const zPos = -standLength * 0.45 + (c / (countOnTier - 1)) * (standLength * 0.9);
      const yaw = Math.PI / 2 + Math.sin(c * 1.3) * 0.15;

      const typeRoll = (c * 7 + tier * 13) % 100;
      const isKid = tier <= 1 && (typeRoll < 35 || c % 4 === 1);
      const isWoman = !isKid && typeRoll % 2 === 0;

      const scaleXZ = isKid ? 0.72 : isWoman ? 0.92 : 1.05;
      const scaleY = isKid ? 0.68 : isWoman ? 0.94 : 1.04;

      const shirtHex = isKid
        ? kidsPalette[c % kidsPalette.length]
        : isWoman
          ? womenPalette[c % womenPalette.length]
          : menPalette[c % menPalette.length];

      const hairOrCapHex = isKid
        ? 0x5c3a21
        : isWoman
          ? c % 2 === 0
            ? 0x5c3a21
            : 0x1e293b
          : capHairPalette[c % 2]; // team caps on men

      spectatorStates.push({
        x: tierX,
        baseY: tierBaseY,
        z: zPos,
        yaw,
        scaleXZ,
        scaleY,
        phase: c * 0.45 + tier * 1.2,
        speed: 4.6 + (c % 5) * 0.45,
      });

      torsoInstanced.setColorAt(specIdx, specColor.setHex(shirtHex));
      hairCapInstanced.setColorAt(specIdx, specColor.setHex(hairOrCapHex));

      if (isKid && c % 2 === 0 && flagIdx < MAX_FLAGS) {
        flagStates.push({
          x: tierX - 0.16,
          baseY: tierBaseY + 0.36,
          z: zPos + 0.22,
          yaw,
          phase: c * 0.7,
        });
        flagBannerInstanced.setColorAt(
          flagIdx,
          specColor.setHex(c % 4 === 0 ? 0xef4444 : 0xfbbf24)
        );
        flagIdx++;
      }

      specIdx++;
    }
  }

  flagPoleInstanced.count = flagIdx;
  flagBannerInstanced.count = flagIdx;
  if (torsoInstanced.instanceColor) torsoInstanced.instanceColor.needsUpdate = true;
  if (hairCapInstanced.instanceColor) hairCapInstanced.instanceColor.needsUpdate = true;
  if (flagBannerInstanced.instanceColor) flagBannerInstanced.instanceColor.needsUpdate = true;

  const applyCrowdPose = (time: number, cheering: boolean) => {
    for (let i = 0; i < spectatorStates.length; i++) {
      const s = spectatorStates[i];
      const jump = cheering ? Math.max(0, Math.sin(time * s.speed + s.phase)) * 0.18 : 0;
      const yBase = s.baseY + jump;

      specDummy.position.set(s.x, yBase + 0.34 * s.scaleY, s.z);
      specDummy.rotation.set(0, s.yaw, 0);
      specDummy.scale.set(s.scaleXZ, s.scaleY, s.scaleXZ);
      specDummy.updateMatrix();
      torsoInstanced.setMatrixAt(i, specDummy.matrix);

      specDummy.position.set(s.x, yBase + 0.76 * s.scaleY, s.z);
      specDummy.scale.setScalar(s.scaleXZ);
      specDummy.updateMatrix();
      headInstanced.setMatrixAt(i, specDummy.matrix);

      specDummy.position.set(s.x, yBase + 0.84 * s.scaleY, s.z);
      specDummy.scale.set(s.scaleXZ * 1.04, s.scaleXZ * 0.82, s.scaleXZ * 1.04);
      specDummy.updateMatrix();
      hairCapInstanced.setMatrixAt(i, specDummy.matrix);
    }

    for (let f = 0; f < flagStates.length; f++) {
      const fl = flagStates[f];
      const wave = cheering ? Math.sin(time * 8.2 + fl.phase) * 0.45 : 0.08;
      specDummy.position.set(fl.x, fl.baseY + 0.42, fl.z);
      specDummy.rotation.set(0, fl.yaw, wave);
      specDummy.scale.set(1, 1, 1);
      specDummy.updateMatrix();
      flagPoleInstanced.setMatrixAt(f, specDummy.matrix);

      specDummy.position.set(fl.x - Math.sin(wave) * 0.64, fl.baseY + 0.66, fl.z + 0.21);
      specDummy.rotation.set(0, fl.yaw, wave);
      specDummy.scale.set(1, 1, 1);
      specDummy.updateMatrix();
      flagBannerInstanced.setMatrixAt(f, specDummy.matrix);
    }

    torsoInstanced.instanceMatrix.needsUpdate = true;
    headInstanced.instanceMatrix.needsUpdate = true;
    hairCapInstanced.instanceMatrix.needsUpdate = true;
    flagPoleInstanced.instanceMatrix.needsUpdate = true;
    flagBannerInstanced.instanceMatrix.needsUpdate = true;
  };

  applyCrowdPose(0, false);
  standGroup.add(
    torsoInstanced,
    headInstanced,
    hairCapInstanced,
    flagPoleInstanced,
    flagBannerInstanced
  );

  // Sponsor & Championship Banners along Grandstand Front Railing
  const bannerMatKS = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    roughness: 0.4,
    metalness: 0.1,
  });
  const bannerMatGP = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.4,
    metalness: 0.2,
  });
  materials.push(bannerMatKS, bannerMatGP);
  for (let b = 0; b < 6; b++) {
    const bGeo = new THREE.BoxGeometry(0.12, 0.85, 6.8);
    geometries.push(bGeo);
    const bMesh = new THREE.Mesh(bGeo, b % 2 === 0 ? bannerMatKS : bannerMatGP);
    bMesh.position.set(-1.15, 1.45, -standLength * 0.42 + b * 7.4);
    standGroup.add(bMesh);
  }

  // Pit garage complex on left side of main straight
  const pitBuildingGeo = new THREE.BoxGeometry(7.2, 4.4, 38);
  geometries.push(pitBuildingGeo);
  const pitBuilding = new THREE.Mesh(pitBuildingGeo, concreteMat);
  pitBuilding.position.set(-18.5, 2.2, -16);
  pitBuilding.castShadow = !isSoftwareGl;
  group.add(pitBuilding);

  const pitFasciaGeo = new THREE.BoxGeometry(7.5, 0.55, 38.4);
  geometries.push(pitFasciaGeo);
  const pitFascia = new THREE.Mesh(pitFasciaGeo, gantryAccentMat);
  pitFascia.position.set(-18.5, 4.35, -16);
  group.add(pitFascia);

  // 6. Trackside Floodlight Towers & Glowing Curb Beacons (Level 3 Neon Horizon GP)
  if (theme.hasNightLights) {
    const towerPoleGeo = new THREE.BoxGeometry(0.45, 13.5, 0.45);
    const towerHeadGeo = new THREE.BoxGeometry(2.8, 1.1, 0.6);
    const towerBulbGeo = new THREE.BoxGeometry(2.5, 0.75, 0.2);
    const bulbGlowMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xe0f2fe,
      emissiveIntensity: 3.0,
    });
    const beaconGeo = new THREE.BoxGeometry(0.28, 0.16, 0.6);
    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 2.2,
    });
    geometries.push(towerPoleGeo, towerHeadGeo, towerBulbGeo, beaconGeo);
    materials.push(bulbGlowMat, beaconMat);

    for (let i = 0; i < n; i += 40) {
      const s = samples[i];
      const side = (i / 40) % 2 === 0 ? 1 : -1;
      const lx = s.point.x + s.right.x * side * (TRACK_WALL_HALF_WIDTH + 3.2);
      const lz = s.point.z + s.right.z * side * (TRACK_WALL_HALF_WIDTH + 3.2);

      const tower = new THREE.Group();
      tower.position.set(lx, s.point.y, lz);
      tower.lookAt(s.point.x, s.point.y + 4, s.point.z);
      const pole = new THREE.Mesh(towerPoleGeo, steelMat);
      pole.position.y = 6.75;
      const head = new THREE.Mesh(towerHeadGeo, steelMat);
      head.position.set(0, 13.4, 0.3);
      head.rotation.x = 0.35;
      const glow = new THREE.Mesh(towerBulbGeo, bulbGlowMat);
      glow.position.set(0, 13.3, 0.56);
      glow.rotation.x = 0.35;
      tower.add(pole, head, glow);
      group.add(tower);
    }

    const beaconCount = Math.floor(n / 12) * 2;
    const beaconsMesh = new THREE.InstancedMesh(beaconGeo, beaconMat, beaconCount);
    let bIdx = 0;
    for (let i = 0; i < n; i += 12) {
      const s = samples[i];
      for (const side of [-1, 1]) {
        if (bIdx >= beaconCount) break;
        dummy.position.set(
          s.point.x + s.right.x * side * (TRACK_WALL_HALF_WIDTH - 0.12),
          s.point.y + 0.92,
          s.point.z + s.right.z * side * (TRACK_WALL_HALF_WIDTH - 0.12)
        );
        dummy.rotation.set(0, Math.atan2(-s.tangent.x, -s.tangent.z), 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        beaconsMesh.setMatrixAt(bIdx++, dummy.matrix);
      }
    }
    beaconsMesh.instanceMatrix.needsUpdate = true;
    group.add(beaconsMesh);
  }

  // 7. Distant Snow-Capped Alpine Peaks (Level 2)
  if (theme.hasSnowPeaks) {
    const peakGeo = new THREE.ConeGeometry(42, 76, 6);
    const snowGeo = new THREE.ConeGeometry(16, 28, 6);
    const peakMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.9 });
    const snowMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.72 });
    geometries.push(peakGeo, snowGeo);
    materials.push(peakMat, snowMat);

    for (let k = 0; k < 12; k++) {
      const ang = (k / 12) * Math.PI * 2;
      const dist = 250 + (k % 3) * 35;
      const px = Math.cos(ang) * dist - 45;
      const pz = Math.sin(ang) * dist;
      const scale = 0.9 + (k % 4) * 0.25;
      const peak = new THREE.Mesh(peakGeo, peakMat);
      peak.position.set(px, 30 * scale, pz);
      peak.scale.set(scale, scale, scale);
      peak.rotation.y = ang;
      const cap = new THREE.Mesh(snowGeo, snowMat);
      cap.position.set(px, 55 * scale, pz);
      cap.scale.set(scale, scale, scale);
      cap.rotation.y = ang;
      group.add(peak, cap);
    }
  }

  // 7b. Towering Red-Rock Canyon Mesas & Buttes (Level 4: Desert Canyon)
  if (theme.hasCanyonMesas) {
    const mesaBaseGeo = new THREE.CylinderGeometry(24, 38, 42, 7);
    const mesaCapGeo = new THREE.CylinderGeometry(18, 22, 16, 7);
    const mesaMat = new THREE.MeshStandardMaterial({
      color: 0x9a3412,
      roughness: 0.92,
      flatShading: true,
    });
    const mesaBandMat = new THREE.MeshStandardMaterial({
      color: 0xd97706,
      roughness: 0.88,
      flatShading: true,
    });
    geometries.push(mesaBaseGeo, mesaCapGeo);
    materials.push(mesaMat, mesaBandMat);

    for (let k = 0; k < 14; k++) {
      const ang = (k / 14) * Math.PI * 2;
      const dist = 215 + (k % 3) * 38;
      const mx = Math.cos(ang) * dist - 70;
      const mz = Math.sin(ang) * dist;
      const scale = 0.85 + (k % 4) * 0.28;
      const base = new THREE.Mesh(mesaBaseGeo, mesaMat);
      base.position.set(mx, 18 * scale, mz);
      base.scale.set(scale * 1.15, scale, scale);
      base.rotation.y = ang;

      const cap = new THREE.Mesh(mesaCapGeo, mesaBandMat);
      cap.position.set(mx, 44 * scale, mz);
      cap.scale.set(scale * 1.1, scale, scale);
      cap.rotation.y = ang + 0.4;
      group.add(base, cap);
    }
  }

  // 7c. Vermilion Torii Gates & Warm Lanterns (Level 5: Sakura Temple)
  if (theme.hasSakuraArches) {
    const toriiPillarGeo = new THREE.CylinderGeometry(0.45, 0.52, 8.8, 10);
    const toriiKasagiGeo = new THREE.BoxGeometry(TRACK_WALL_HALF_WIDTH * 2 + 5.2, 0.8, 1.25);
    const toriiNukiGeo = new THREE.BoxGeometry(TRACK_WALL_HALF_WIDTH * 2 + 3.6, 0.45, 0.8);
    const lanternPostGeo = new THREE.BoxGeometry(0.28, 2.2, 0.28);
    const lanternHeadGeo = new THREE.BoxGeometry(0.65, 0.72, 0.65);

    const vermilionMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.38,
      metalness: 0.12,
    });
    const lanternGlowMat = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xfbbf24,
      emissiveIntensity: 1.5,
      roughness: 0.3,
    });
    geometries.push(toriiPillarGeo, toriiKasagiGeo, toriiNukiGeo, lanternPostGeo, lanternHeadGeo);
    materials.push(vermilionMat, lanternGlowMat);

    // Grand vermilion Torii arches spanning track at iconic temple sectors
    for (const tFrac of [0.22, 0.54, 0.82]) {
      const s = sampleTrackAtT(track, tFrac);
      const torii = new THREE.Group();
      torii.position.set(s.point.x, s.point.y, s.point.z);
      torii.rotation.y = Math.atan2(-s.tangent.x, -s.tangent.z);

      const pL = new THREE.Mesh(toriiPillarGeo, vermilionMat);
      pL.position.set(-TRACK_WALL_HALF_WIDTH - 1.0, 4.4, 0);
      const pR = new THREE.Mesh(toriiPillarGeo, vermilionMat);
      pR.position.set(TRACK_WALL_HALF_WIDTH + 1.0, 4.4, 0);
      const kasagi = new THREE.Mesh(toriiKasagiGeo, vermilionMat);
      kasagi.position.set(0, 8.95, 0);
      const nuki = new THREE.Mesh(toriiNukiGeo, vermilionMat);
      nuki.position.set(0, 7.25, 0);
      const capStrip = new THREE.Mesh(toriiKasagiGeo, steelMat);
      capStrip.scale.set(1.03, 0.32, 1.08);
      capStrip.position.set(0, 9.42, 0);

      torii.add(pL, pR, kasagi, nuki, capStrip);
      group.add(torii);
    }

    // Trackside stone & paper lanterns
    for (let i = 18; i < n; i += 32) {
      const s = samples[i];
      for (const side of [-1, 1]) {
        const lx = s.point.x + s.right.x * side * (TRACK_WALL_HALF_WIDTH + 2.4);
        const lz = s.point.z + s.right.z * side * (TRACK_WALL_HALF_WIDTH + 2.4);
        const post = new THREE.Mesh(lanternPostGeo, concreteMat);
        post.position.set(lx, s.point.y + 1.1, lz);
        const head = new THREE.Mesh(lanternHeadGeo, lanternGlowMat);
        head.position.set(lx, s.point.y + 2.45, lz);
        group.add(post, head);
      }
    }
  }

  // 8. Instanced Biome Foliage (Sakura Blossoms / Pines / Desert Scrub) & Rock Outcrops
  const treeFoliageGeo: THREE.BufferGeometry = theme.hasSakuraArches
    ? new THREE.IcosahedronGeometry(3.4, 1)
    : theme.hasCanyonMesas
      ? new THREE.DodecahedronGeometry(1.5, 0)
      : new THREE.ConeGeometry(2.2, 8.6, 7);
  if (theme.hasSakuraArches) {
    treeFoliageGeo.scale(1.15, 0.82, 1.15);
    treeFoliageGeo.translate(0, 4.6, 0);
  } else if (theme.hasCanyonMesas) {
    treeFoliageGeo.scale(1.1, 1.35, 1.1);
    treeFoliageGeo.translate(0, 1.8, 0);
  } else {
    treeFoliageGeo.translate(0, 5.2, 0);
  }
  const treeTrunkGeo = new THREE.CylinderGeometry(0.32, 0.45, 2.4, 6);
  treeTrunkGeo.translate(0, 1.2, 0);
  geometries.push(treeFoliageGeo, treeTrunkGeo);

  const treeFoliageMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.85,
    metalness: 0.0,
  });
  const treeTrunkMat = new THREE.MeshStandardMaterial({
    color: theme.hasSakuraArches ? 0x452b29 : 0x5c4033,
    roughness: 0.92,
  });
  materials.push(treeFoliageMat, treeTrunkMat);

  const treeCount = theme.hasCanyonMesas ? 80 : 145;
  const foliageMesh = new THREE.InstancedMesh(treeFoliageGeo, treeFoliageMat, treeCount);
  const trunkMesh = new THREE.InstancedMesh(treeTrunkGeo, treeTrunkMat, treeCount);

  const treeColor = new THREE.Color();
  let tPlaced = 0;
  let attempts = 0;
  let seed = 4219 + level.levelNumber * 137;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  while (tPlaced < treeCount && attempts < 1400) {
    attempts++;
    const sample = samples[Math.floor(rand() * n)];
    const side = rand() > 0.5 ? 1 : -1;
    const offset = TRACK_WALL_HALF_WIDTH + 6.5 + rand() * 62;
    const tx = sample.point.x + sample.right.x * side * offset + (rand() - 0.5) * 6;
    const tz = sample.point.z + sample.right.z * side * offset + (rand() - 0.5) * 6;

    const check = findClosestTrackPoint(track, tx, tz);
    if (Math.abs(check.lateralOffset) < TRACK_WALL_HALF_WIDTH + 5) continue;
    if (tx > -28 && tx < 36 && tz > -48 && tz < 18) continue;

    const scale = 0.85 + rand() * 0.48;
    dummy.position.set(tx, check.point.y - 0.25, tz);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.set(scale, scale * (0.9 + rand() * 0.25), scale);
    dummy.updateMatrix();
    foliageMesh.setMatrixAt(tPlaced, dummy.matrix);
    trunkMesh.setMatrixAt(tPlaced, dummy.matrix);

    treeColor.setHSL(
      theme.foliageHue + (rand() - 0.5) * 0.04,
      theme.foliageSat,
      theme.foliageLight + rand() * 0.08
    );
    foliageMesh.setColorAt(tPlaced, treeColor);
    tPlaced++;
  }
  foliageMesh.count = tPlaced;
  trunkMesh.count = tPlaced;
  foliageMesh.instanceMatrix.needsUpdate = true;
  trunkMesh.instanceMatrix.needsUpdate = true;
  if (foliageMesh.instanceColor) foliageMesh.instanceColor.needsUpdate = true;
  foliageMesh.computeBoundingSphere();
  trunkMesh.computeBoundingSphere();
  group.add(foliageMesh, trunkMesh);

  // Rock outcrops (angular facets, clear of start/grandstand)
  const rockGeo = new THREE.DodecahedronGeometry(1.9, 0);
  rockGeo.scale(1.25, 0.8, 1.05);
  geometries.push(rockGeo);
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.94,
    metalness: 0.02,
    flatShading: true,
  });
  materials.push(rockMat);

  const rockCount = theme.hasCanyonMesas ? 64 : 48;
  const rocksMesh = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  const rockColor = new THREE.Color();
  let rPlaced = 0;
  attempts = 0;
  while (rPlaced < rockCount && attempts < 900) {
    attempts++;
    const sample = samples[Math.floor(rand() * n)];
    const side = rand() > 0.5 ? 1 : -1;
    const offset = TRACK_WALL_HALF_WIDTH + 12 + rand() * 75;
    const rx = sample.point.x + sample.right.x * side * offset;
    const rz = sample.point.z + sample.right.z * side * offset;
    const check = findClosestTrackPoint(track, rx, rz);
    if (Math.abs(check.lateralOffset) < TRACK_WALL_HALF_WIDTH + 8.5) continue;
    if (rx > -34 && rx < 42 && rz > -52 && rz < 26) continue;

    const s = (theme.hasCanyonMesas ? 0.9 : 0.65) + rand() * 1.05;
    dummy.position.set(rx, check.point.y + s * 0.32, rz);
    dummy.rotation.set(rand() * 0.3, rand() * Math.PI * 2, rand() * 0.3);
    dummy.scale.set(s * (0.9 + rand() * 0.35), s * (0.7 + rand() * 0.4), s);
    dummy.updateMatrix();
    rocksMesh.setMatrixAt(rPlaced, dummy.matrix);
    rockColor.setHSL(
      theme.rockHue,
      theme.rockSat,
      Math.min(0.42, theme.rockLight * 0.72 + rand() * 0.08)
    );
    rocksMesh.setColorAt(rPlaced, rockColor);
    rPlaced++;
  }
  rocksMesh.count = rPlaced;
  rocksMesh.instanceMatrix.needsUpdate = true;
  if (rocksMesh.instanceColor) rocksMesh.instanceColor.needsUpdate = true;
  rocksMesh.computeBoundingSphere();
  group.add(rocksMesh);

  // Corner chevron warning boards (instanced) & trackside apex speed boards
  const boardGeo = new THREE.BoxGeometry(3.6, 1.25, 0.24);
  geometries.push(boardGeo);
  const boardMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    emissive: theme.hasNightLights ? 0x38bdf8 : theme.hasSakuraArches ? 0xf43f5e : 0xf59e0b,
    emissiveIntensity: theme.hasNightLights ? 0.75 : 0.48,
    roughness: 0.35,
  });
  materials.push(boardMat);

  const boardTransforms: Array<{ x: number; y: number; z: number; yaw: number }> = [];
  for (let i = 16; i < n; i += 24) {
    const s = samples[i];
    if (s.curvature > 1.8) {
      boardTransforms.push({
        x: s.point.x + s.right.x * (TRACK_WALL_HALF_WIDTH + 0.85),
        y: s.point.y + 1.15,
        z: s.point.z + s.right.z * (TRACK_WALL_HALF_WIDTH + 0.85),
        yaw: Math.atan2(-s.tangent.x, -s.tangent.z),
      });
    }
  }
  if (boardTransforms.length > 0) {
    const boardsMesh = new THREE.InstancedMesh(boardGeo, boardMat, boardTransforms.length);
    boardTransforms.forEach((b, idx) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      boardsMesh.setMatrixAt(idx, dummy.matrix);
    });
    boardsMesh.instanceMatrix.needsUpdate = true;
    boardsMesh.computeBoundingSphere();
    group.add(boardsMesh);
  }

  let crowdWasCheering = false;
  const updateCrowd = (time: number, cheeringActive: boolean = false) => {
    if (!cheeringActive) {
      if (crowdWasCheering) {
        applyCrowdPose(0, false);
        crowdWasCheering = false;
      }
      return;
    }
    crowdWasCheering = true;
    applyCrowdPose(time, true);
  };

  return {
    group,
    gantryLights,
    updateCrowd,
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      sky.geometry.dispose();
      sky.material.dispose();
    },
  };
}
