import * as THREE from 'three';
import type { LevelEnvironmentTheme } from '../types';

export interface ProceduralTextures {
  asphaltMap: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  curbMap: THREE.CanvasTexture;
  checkerMap: THREE.CanvasTexture;
  terrainMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(
  theme: LevelEnvironmentTheme,
  maxAnisotropy: number = 4
): ProceduralTextures {
  const anisotropy = Math.max(1, maxAnisotropy);

  // 1. Asphalt road surface with micro-aggregate, rubber racing groove, center dashed line & crisp white edge stripes
  const asphaltCanvas = document.createElement('canvas');
  asphaltCanvas.width = 512;
  asphaltCanvas.height = 512;
  const actx = asphaltCanvas.getContext('2d')!;
  actx.fillStyle = '#242931';
  actx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 14000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 28 + Math.floor(Math.random() * 30);
    actx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    actx.fillRect(x, y, 2, 2);
  }

  const laneGradL = actx.createLinearGradient(104, 0, 214, 0);
  laneGradL.addColorStop(0, 'rgba(10,12,16,0)');
  laneGradL.addColorStop(0.5, 'rgba(10,12,16,0.34)');
  laneGradL.addColorStop(1, 'rgba(10,12,16,0)');
  actx.fillStyle = laneGradL;
  actx.fillRect(104, 0, 110, 512);

  const laneGradR = actx.createLinearGradient(298, 0, 408, 0);
  laneGradR.addColorStop(0, 'rgba(10,12,16,0)');
  laneGradR.addColorStop(0.5, 'rgba(10,12,16,0.34)');
  laneGradR.addColorStop(1, 'rgba(10,12,16,0)');
  actx.fillStyle = laneGradR;
  actx.fillRect(298, 0, 110, 512);

  // Crisp FIA white edge lines + subtle shoulder darkening
  actx.fillStyle = 'rgba(0,0,0,0.22)';
  actx.fillRect(0, 0, 14, 512);
  actx.fillRect(498, 0, 14, 512);

  actx.fillStyle = '#f1f5f9';
  actx.fillRect(14, 0, 11, 512);
  actx.fillRect(487, 0, 11, 512);

  // Dashed centerline
  actx.fillStyle = 'rgba(241, 245, 249, 0.78)';
  for (let y = 16; y < 512; y += 128) {
    actx.fillRect(252, y, 8, 66);
  }

  const asphaltMap = new THREE.CanvasTexture(asphaltCanvas);
  asphaltMap.colorSpace = THREE.SRGBColorSpace;
  asphaltMap.wrapS = THREE.RepeatWrapping;
  asphaltMap.wrapT = THREE.RepeatWrapping;
  asphaltMap.anisotropy = anisotropy;

  // Asphalt bump + specular roughness map
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 256;
  bumpCanvas.height = 256;
  const bctx = bumpCanvas.getContext('2d')!;
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 256, 256);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 256;
  roughCanvas.height = 256;
  const rctx = roughCanvas.getContext('2d')!;
  rctx.fillStyle = '#d4d4d4';
  rctx.fillRect(0, 0, 256, 256);

  const sheenL = rctx.createLinearGradient(52, 0, 107, 0);
  sheenL.addColorStop(0, '#d4d4d4');
  sheenL.addColorStop(0.5, '#9e9e9e');
  sheenL.addColorStop(1, '#d4d4d4');
  rctx.fillStyle = sheenL;
  rctx.fillRect(52, 0, 55, 256);

  const sheenR = rctx.createLinearGradient(149, 0, 204, 0);
  sheenR.addColorStop(0, '#d4d4d4');
  sheenR.addColorStop(0.5, '#9e9e9e');
  sheenR.addColorStop(1, '#d4d4d4');
  rctx.fillStyle = sheenR;
  rctx.fillRect(149, 0, 55, 256);

  for (let i = 0; i < 8500; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const g = 88 + Math.floor(Math.random() * 92);
    bctx.fillStyle = `rgb(${g},${g},${g})`;
    bctx.fillRect(x, y, 2, 2);

    const rg = 155 + Math.floor(Math.random() * 75);
    rctx.fillStyle = `rgba(${rg},${rg},${rg},0.28)`;
    rctx.fillRect(x, y, 2, 2);
  }
  const asphaltBump = new THREE.CanvasTexture(bumpCanvas);
  asphaltBump.wrapS = THREE.RepeatWrapping;
  asphaltBump.wrapT = THREE.RepeatWrapping;
  asphaltBump.anisotropy = anisotropy;

  const asphaltRoughness = new THREE.CanvasTexture(roughCanvas);
  asphaltRoughness.wrapS = THREE.RepeatWrapping;
  asphaltRoughness.wrapT = THREE.RepeatWrapping;
  asphaltRoughness.anisotropy = anisotropy;

  // 2. Biome-aware FIA rumble curb
  const curbCanvas = document.createElement('canvas');
  curbCanvas.width = 128;
  curbCanvas.height = 256;
  const cctx = curbCanvas.getContext('2d')!;
  const curbPrimary =
    theme.biome === 'canyon' ? '#c2410c' : theme.biome === 'sakura' ? '#be123c' : '#dc2626';
  const curbSecondary =
    theme.biome === 'canyon' ? '#fef3c7' : theme.biome === 'sakura' ? '#fdf2f8' : '#f8fafc';
  cctx.fillStyle = curbPrimary;
  cctx.fillRect(0, 0, 128, 128);
  cctx.fillStyle = curbSecondary;
  cctx.fillRect(0, 128, 128, 128);
  cctx.fillStyle = 'rgba(0,0,0,0.18)';
  for (let y = 0; y < 256; y += 16) {
    cctx.fillRect(0, y, 128, 4);
  }
  cctx.fillStyle = 'rgba(0,0,0,0.22)';
  cctx.fillRect(0, 0, 10, 256);
  cctx.fillRect(118, 0, 10, 256);

  const curbMap = new THREE.CanvasTexture(curbCanvas);
  curbMap.colorSpace = THREE.SRGBColorSpace;
  curbMap.wrapS = THREE.RepeatWrapping;
  curbMap.wrapT = THREE.RepeatWrapping;
  curbMap.anisotropy = anisotropy;

  // 3. Checkered start/finish banner
  const checkCanvas = document.createElement('canvas');
  checkCanvas.width = 512;
  checkCanvas.height = 128;
  const kctx = checkCanvas.getContext('2d')!;
  const size = 32;
  for (let y = 0; y < 128; y += size) {
    for (let x = 0; x < 512; x += size) {
      const dark = ((x / size + y / size) & 1) === 0;
      kctx.fillStyle = dark ? '#0f172a' : '#f8fafc';
      kctx.fillRect(x, y, size, size);
    }
  }
  const checkerMap = new THREE.CanvasTexture(checkCanvas);
  checkerMap.colorSpace = THREE.SRGBColorSpace;
  checkerMap.wrapS = THREE.RepeatWrapping;
  checkerMap.wrapT = THREE.RepeatWrapping;
  checkerMap.anisotropy = anisotropy;

  // 4. Level-themed terrain texture
  const terrainCanvas = document.createElement('canvas');
  terrainCanvas.width = 256;
  terrainCanvas.height = 256;
  const tctx = terrainCanvas.getContext('2d')!;
  tctx.fillStyle = theme.turfBaseHex;
  tctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    tctx.fillStyle = Math.random() > 0.5 ? theme.turfLightRgba : theme.turfDarkRgba;
    tctx.fillRect(x, y, 2, 2);
  }
  const terrainMap = new THREE.CanvasTexture(terrainCanvas);
  terrainMap.colorSpace = THREE.SRGBColorSpace;
  terrainMap.wrapS = THREE.RepeatWrapping;
  terrainMap.wrapT = THREE.RepeatWrapping;
  terrainMap.repeat.set(72, 72);
  terrainMap.anisotropy = anisotropy;

  // 5. Soft radial contact shadow disc
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 128;
  shadowCanvas.height = 128;
  const sctx = shadowCanvas.getContext('2d')!;
  const rad = sctx.createRadialGradient(64, 64, 12, 64, 64, 62);
  rad.addColorStop(0, 'rgba(0, 0, 0, 0.88)');
  rad.addColorStop(0.6, 'rgba(0, 0, 0, 0.48)');
  rad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  sctx.fillStyle = rad;
  sctx.fillRect(0, 0, 128, 128);
  const contactShadowMap = new THREE.CanvasTexture(shadowCanvas);
  contactShadowMap.colorSpace = THREE.SRGBColorSpace;

  return {
    asphaltMap,
    asphaltBump,
    asphaltRoughness,
    curbMap,
    checkerMap,
    terrainMap,
    contactShadowMap,
    dispose: () => {
      asphaltMap.dispose();
      asphaltBump.dispose();
      asphaltRoughness.dispose();
      curbMap.dispose();
      checkerMap.dispose();
      terrainMap.dispose();
      contactShadowMap.dispose();
    },
  };
}
