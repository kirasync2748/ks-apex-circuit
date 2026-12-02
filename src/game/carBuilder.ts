import * as THREE from 'three';
import type { RacerLivery } from '../types';

export interface CarMeshRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  frontLeftSteer: THREE.Group;
  frontRightSteer: THREE.Group;
  wheels: THREE.Group[];
  brakeLightMat: THREE.MeshStandardMaterial;
  rotorMat: THREE.MeshStandardMaterial;
  paintMat: THREE.MeshStandardMaterial;
  leftFlame: THREE.Mesh;
  rightFlame: THREE.Mesh;
  cockpitGroup: THREE.Group | null;
  cockpitWheel: THREE.Group | null;
  shiftLedMats: THREE.MeshStandardMaterial[];
  setCockpitView: (active: boolean) => void;
  dispose: () => void;
}

export interface SharedCarAssets {
  bodyGeo: THREE.ExtrudeGeometry;
  canopyGeo: THREE.ExtrudeGeometry;
  roofScoopGeo: THREE.BoxGeometry;
  grilleGeo: THREE.BoxGeometry;
  splitterGeo: THREE.BoxGeometry;
  diffuserGeo: THREE.BoxGeometry;
  sidePodGeo: THREE.BoxGeometry;
  mirrorGeo: THREE.BoxGeometry;
  wingBladeGeo: THREE.BoxGeometry;
  wingEndplateGeo: THREE.BoxGeometry;
  wingPylonGeo: THREE.BoxGeometry;
  stripeGeo: THREE.BoxGeometry;
  headlightGeo: THREE.BoxGeometry;
  taillightGeo: THREE.BoxGeometry;
  rainLightGeo: THREE.BoxGeometry;
  exhaustGeo: THREE.CylinderGeometry;
  flameGeo: THREE.ConeGeometry;
  tireGeo: THREE.CylinderGeometry;
  rimGeo: THREE.CylinderGeometry;
  spokeGeo: THREE.BoxGeometry;
  rotorGeo: THREE.CylinderGeometry;
  hubGeo: THREE.CylinderGeometry;
  shadowGeo: THREE.PlaneGeometry;
  // Body style attachments
  sharkFinGeo: THREE.BoxGeometry;
  muscleScoopGeo: THREE.BoxGeometry;
  formulaNoseGeo: THREE.BoxGeometry;
  haloBarGeo: THREE.TorusGeometry;
  // Cockpit interior geometries
  dashGeo: THREE.BoxGeometry;
  cowlGeo: THREE.BoxGeometry;
  pillarGeo: THREE.BoxGeometry;
  wheelRimGeo: THREE.TorusGeometry;
  wheelSpokeGeo: THREE.BoxGeometry;
  wheelCenterGeo: THREE.CylinderGeometry;
  shiftLedGeo: THREE.BoxGeometry;
  carbonMat: THREE.MeshStandardMaterial;
  tireMat: THREE.MeshStandardMaterial;
  rimMat: THREE.MeshStandardMaterial;
  glassMat: THREE.MeshStandardMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  flameMat: THREE.MeshBasicMaterial;
  shadowMat: THREE.MeshBasicMaterial;
  dispose: () => void;
}

export function createSharedCarAssets(shadowMapTexture: THREE.Texture): SharedCarAssets {
  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(-2.16, 0.22);
  bodyShape.lineTo(2.14, 0.2);
  bodyShape.lineTo(2.22, 0.36);
  bodyShape.lineTo(1.62, 0.62);
  bodyShape.lineTo(0.82, 0.72);
  bodyShape.lineTo(0.24, 0.82);
  bodyShape.lineTo(-1.38, 0.79);
  bodyShape.lineTo(-2.14, 0.69);
  bodyShape.lineTo(-2.16, 0.22);

  const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
    depth: 1.88,
    bevelEnabled: true,
    bevelThickness: 0.07,
    bevelSize: 0.055,
    bevelSegments: 2,
    steps: 1,
  });
  bodyGeo.center();
  bodyGeo.rotateY(Math.PI / 2);
  bodyGeo.computeVertexNormals();

  const canopyShape = new THREE.Shape();
  canopyShape.moveTo(-0.92, 0.0);
  canopyShape.lineTo(0.78, 0.0);
  canopyShape.lineTo(0.32, 0.43);
  canopyShape.lineTo(-0.56, 0.41);
  canopyShape.lineTo(-0.92, 0.0);
  const canopyGeo = new THREE.ExtrudeGeometry(canopyShape, {
    depth: 1.24,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.04,
    bevelSegments: 2,
    steps: 1,
  });
  canopyGeo.center();
  canopyGeo.rotateY(Math.PI / 2);
  canopyGeo.computeVertexNormals();

  const roofScoopGeo = new THREE.BoxGeometry(0.38, 0.12, 0.72);
  const grilleGeo = new THREE.BoxGeometry(1.36, 0.18, 0.12);
  const splitterGeo = new THREE.BoxGeometry(1.98, 0.06, 0.5);
  const diffuserGeo = new THREE.BoxGeometry(1.8, 0.16, 0.42);
  const sidePodGeo = new THREE.BoxGeometry(2.08, 0.14, 2.36);
  const mirrorGeo = new THREE.BoxGeometry(0.2, 0.09, 0.18);
  const wingBladeGeo = new THREE.BoxGeometry(2.04, 0.055, 0.36);
  const wingEndplateGeo = new THREE.BoxGeometry(0.05, 0.32, 0.44);
  const wingPylonGeo = new THREE.BoxGeometry(0.06, 0.36, 0.26);
  const stripeGeo = new THREE.BoxGeometry(0.34, 0.03, 3.72);
  const headlightGeo = new THREE.BoxGeometry(0.38, 0.09, 0.09);
  const taillightGeo = new THREE.BoxGeometry(1.74, 0.085, 0.07);
  const rainLightGeo = new THREE.BoxGeometry(0.14, 0.1, 0.07);
  const exhaustGeo = new THREE.CylinderGeometry(0.055, 0.068, 0.26, 12);
  exhaustGeo.rotateX(Math.PI / 2);
  const flameGeo = new THREE.ConeGeometry(0.095, 0.65, 10);
  flameGeo.rotateX(Math.PI / 2);

  const tireGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.3, 22);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.312, 16);
  rimGeo.rotateZ(Math.PI / 2);
  const spokeGeo = new THREE.BoxGeometry(0.32, 0.42, 0.055);
  const rotorGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.308, 16);
  rotorGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.325, 10);
  hubGeo.rotateZ(Math.PI / 2);

  const shadowGeo = new THREE.PlaneGeometry(2.9, 5.4);
  shadowGeo.rotateX(-Math.PI / 2);

  // Body style aero variations
  const sharkFinGeo = new THREE.BoxGeometry(0.06, 0.34, 1.35);
  const muscleScoopGeo = new THREE.BoxGeometry(0.64, 0.14, 0.96);
  const formulaNoseGeo = new THREE.BoxGeometry(0.62, 0.16, 1.05);
  const haloBarGeo = new THREE.TorusGeometry(0.42, 0.032, 8, 20, Math.PI);

  // Cockpit interior details (1st-Person View)
  const dashGeo = new THREE.BoxGeometry(1.22, 0.24, 0.36);
  const cowlGeo = new THREE.BoxGeometry(0.42, 0.1, 0.22);
  const pillarGeo = new THREE.BoxGeometry(0.06, 0.56, 0.07);
  const wheelRimGeo = new THREE.TorusGeometry(0.165, 0.022, 10, 24);
  const wheelSpokeGeo = new THREE.BoxGeometry(0.29, 0.04, 0.024);
  const wheelCenterGeo = new THREE.CylinderGeometry(0.046, 0.046, 0.045, 12);
  wheelCenterGeo.rotateX(Math.PI / 2);
  const shiftLedGeo = new THREE.BoxGeometry(0.038, 0.014, 0.02);

  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x161920,
    roughness: 0.68,
    metalness: 0.24,
  });

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x14161a,
    roughness: 0.9,
    metalness: 0.04,
  });

  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xd8dee6,
    roughness: 0.2,
    metalness: 0.9,
  });

  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0b1628,
    roughness: 0.08,
    metalness: 0.38,
    envMapIntensity: 1.65,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xe0f2fe,
    emissiveIntensity: 2.0,
    roughness: 0.15,
  });

  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.88,
  });

  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowMapTexture,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });

  return {
    bodyGeo,
    canopyGeo,
    roofScoopGeo,
    grilleGeo,
    splitterGeo,
    diffuserGeo,
    sidePodGeo,
    mirrorGeo,
    wingBladeGeo,
    wingEndplateGeo,
    wingPylonGeo,
    stripeGeo,
    headlightGeo,
    taillightGeo,
    rainLightGeo,
    exhaustGeo,
    flameGeo,
    tireGeo,
    rimGeo,
    spokeGeo,
    rotorGeo,
    hubGeo,
    shadowGeo,
    sharkFinGeo,
    muscleScoopGeo,
    formulaNoseGeo,
    haloBarGeo,
    dashGeo,
    cowlGeo,
    pillarGeo,
    wheelRimGeo,
    wheelSpokeGeo,
    wheelCenterGeo,
    shiftLedGeo,
    carbonMat,
    tireMat,
    rimMat,
    glassMat,
    headlightMat,
    flameMat,
    shadowMat,
    dispose: () => {
      bodyGeo.dispose();
      canopyGeo.dispose();
      roofScoopGeo.dispose();
      grilleGeo.dispose();
      splitterGeo.dispose();
      diffuserGeo.dispose();
      sidePodGeo.dispose();
      mirrorGeo.dispose();
      wingBladeGeo.dispose();
      wingEndplateGeo.dispose();
      wingPylonGeo.dispose();
      stripeGeo.dispose();
      headlightGeo.dispose();
      taillightGeo.dispose();
      rainLightGeo.dispose();
      exhaustGeo.dispose();
      flameGeo.dispose();
      tireGeo.dispose();
      rimGeo.dispose();
      spokeGeo.dispose();
      rotorGeo.dispose();
      hubGeo.dispose();
      shadowGeo.dispose();
      sharkFinGeo.dispose();
      muscleScoopGeo.dispose();
      formulaNoseGeo.dispose();
      haloBarGeo.dispose();
      dashGeo.dispose();
      cowlGeo.dispose();
      pillarGeo.dispose();
      wheelRimGeo.dispose();
      wheelSpokeGeo.dispose();
      wheelCenterGeo.dispose();
      shiftLedGeo.dispose();
      carbonMat.dispose();
      tireMat.dispose();
      rimMat.dispose();
      glassMat.dispose();
      headlightMat.dispose();
      flameMat.dispose();
      shadowMat.dispose();
    },
  };
}

export function createCarMesh(
  assets: SharedCarAssets,
  livery: RacerLivery,
  castShadow: boolean,
  enableCockpit: boolean = false
): CarMeshRig {
  const root = new THREE.Group();
  root.name = `Car_${livery.id}`;

  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const paintMat = new THREE.MeshStandardMaterial({
    color: livery.primaryColor,
    roughness: 0.16,
    metalness: 0.65,
    envMapIntensity: 1.55,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: livery.accentColor,
    roughness: 0.32,
    metalness: 0.32,
  });

  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 0.75,
    roughness: 0.2,
  });

  const rotorMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    emissive: 0xf97316,
    emissiveIntensity: 0.0,
    roughness: 0.4,
    metalness: 0.85,
  });

  const exteriorCanopyParts: THREE.Object3D[] = [];

  // 1. Primary Sculpted Body
  const bodyMesh = new THREE.Mesh(assets.bodyGeo, paintMat);
  bodyMesh.position.set(0, 0.5, 0);
  bodyMesh.castShadow = castShadow;
  bodyMesh.receiveShadow = true;
  bodyGroup.add(bodyMesh);

  // 2. Aerodynamic Cockpit Canopy + Roof Intake Scoop
  const canopyMesh = new THREE.Mesh(assets.canopyGeo, assets.glassMat);
  canopyMesh.position.set(0, 0.93, 0.08);
  bodyGroup.add(canopyMesh);
  exteriorCanopyParts.push(canopyMesh);

  const scoop = new THREE.Mesh(assets.roofScoopGeo, assets.carbonMat);
  scoop.position.set(0, 1.15, 0.26);
  bodyGroup.add(scoop);
  exteriorCanopyParts.push(scoop);

  // 3. Front Grille, Splitter, Side Pods & Mirrors
  const grille = new THREE.Mesh(assets.grilleGeo, assets.carbonMat);
  grille.position.set(0, 0.34, -2.23);
  const splitter = new THREE.Mesh(assets.splitterGeo, assets.carbonMat);
  splitter.position.set(0, 0.2, -2.16);
  const sidePods = new THREE.Mesh(assets.sidePodGeo, assets.carbonMat);
  sidePods.position.set(0, 0.24, 0);
  const mirrorL = new THREE.Mesh(assets.mirrorGeo, paintMat);
  mirrorL.position.set(-0.92, 0.88, -0.52);
  const mirrorR = new THREE.Mesh(assets.mirrorGeo, paintMat);
  mirrorR.position.set(0.92, 0.88, -0.52);
  bodyGroup.add(grille, splitter, sidePods, mirrorL, mirrorR);

  // 4. Rear Diffuser + Multi-part GT Wing with Endplates
  const diffuser = new THREE.Mesh(assets.diffuserGeo, assets.carbonMat);
  diffuser.position.set(0, 0.23, 2.1);
  const wingBlade = new THREE.Mesh(assets.wingBladeGeo, paintMat);
  wingBlade.position.set(0, 1.14, 2.0);
  wingBlade.rotation.x = 0.14;
  const endL = new THREE.Mesh(assets.wingEndplateGeo, accentMat);
  endL.position.set(-1.02, 1.11, 2.0);
  const endR = new THREE.Mesh(assets.wingEndplateGeo, accentMat);
  endR.position.set(1.02, 1.11, 2.0);
  const pylonL = new THREE.Mesh(assets.wingPylonGeo, assets.carbonMat);
  pylonL.position.set(-0.56, 0.95, 2.0);
  const pylonR = new THREE.Mesh(assets.wingPylonGeo, assets.carbonMat);
  pylonR.position.set(0.56, 0.95, 2.0);
  bodyGroup.add(diffuser, wingBlade, endL, endR, pylonL, pylonR);

  // 4b. Body-style aero variations so each selectable car looks distinct
  const style = livery.bodyStyle ?? 'gt3';
  if (style === 'prototype') {
    const fin = new THREE.Mesh(assets.sharkFinGeo, accentMat);
    fin.position.set(0, 1.06, 1.12);
    bodyGroup.add(fin);
    wingBlade.position.y = 1.06;
  } else if (style === 'muscle') {
    const hoodScoop = new THREE.Mesh(assets.muscleScoopGeo, assets.carbonMat);
    hoodScoop.position.set(0, 0.84, -1.05);
    bodyGroup.add(hoodScoop);
    wingBlade.position.set(0, 0.88, 2.1);
    pylonL.scale.y = 0.45;
    pylonR.scale.y = 0.45;
    pylonL.position.y = 0.78;
    pylonR.position.y = 0.78;
    endL.position.y = 0.86;
    endR.position.y = 0.86;
  } else if (style === 'hypercar') {
    const upperWing = new THREE.Mesh(assets.wingBladeGeo, accentMat);
    upperWing.position.set(0, 1.24, 2.06);
    upperWing.scale.set(0.84, 0.8, 0.65);
    bodyGroup.add(upperWing);
  } else if (style === 'formula') {
    const fNose = new THREE.Mesh(assets.formulaNoseGeo, paintMat);
    fNose.position.set(0, 0.38, -2.36);
    const fWing = new THREE.Mesh(assets.wingBladeGeo, accentMat);
    fWing.position.set(0, 0.24, -2.56);
    fWing.scale.set(1.06, 0.85, 0.9);
    const halo = new THREE.Mesh(assets.haloBarGeo, assets.carbonMat);
    halo.position.set(0, 0.92, -0.32);
    halo.rotation.x = Math.PI / 2;
    bodyGroup.add(fNose, fWing, halo);
    exteriorCanopyParts.push(halo);
    wingBlade.position.set(0, 1.24, 2.08);
  }

  // 5. Center Racing Livery Stripe
  const stripe = new THREE.Mesh(assets.stripeGeo, accentMat);
  stripe.position.set(0, 0.82, -0.15);
  bodyGroup.add(stripe);

  // 6. Dual LED Headlights + Rear Light Bar + F1 Rain Light
  const headL = new THREE.Mesh(assets.headlightGeo, assets.headlightMat);
  headL.position.set(-0.68, 0.44, -2.23);
  const headR = new THREE.Mesh(assets.headlightGeo, assets.headlightMat);
  headR.position.set(0.68, 0.44, -2.23);
  const tailBar = new THREE.Mesh(assets.taillightGeo, brakeLightMat);
  tailBar.position.set(0, 0.63, 2.24);
  const rainLight = new THREE.Mesh(assets.rainLightGeo, brakeLightMat);
  rainLight.position.set(0, 0.34, 2.25);
  bodyGroup.add(headL, headR, tailBar, rainLight);

  // 7. Dual Exhausts + Boost Flames
  const exhaustL = new THREE.Mesh(assets.exhaustGeo, assets.rimMat);
  exhaustL.position.set(-0.44, 0.27, 2.25);
  const exhaustR = new THREE.Mesh(assets.exhaustGeo, assets.rimMat);
  exhaustR.position.set(0.44, 0.27, 2.25);
  bodyGroup.add(exhaustL, exhaustR);

  const leftFlame = new THREE.Mesh(assets.flameGeo, assets.flameMat);
  leftFlame.position.set(-0.44, 0.27, 2.6);
  leftFlame.visible = false;
  const rightFlame = new THREE.Mesh(assets.flameGeo, assets.flameMat);
  rightFlame.position.set(0.44, 0.27, 2.6);
  rightFlame.visible = false;
  bodyGroup.add(leftFlame, rightFlame);

  // 8. Detailed 1st-Person Interior Cockpit (visible only when cockpit camera is active)
  let cockpitGroup: THREE.Group | null = null;
  let cockpitWheel: THREE.Group | null = null;
  const shiftLedMats: THREE.MeshStandardMaterial[] = [];

  if (enableCockpit) {
    cockpitGroup = new THREE.Group();
    cockpitGroup.visible = false;

    const tubFloor = new THREE.Mesh(assets.dashGeo, assets.carbonMat);
    tubFloor.scale.set(1.06, 0.35, 2.6);
    tubFloor.position.set(0, 0.81, -0.18);

    const dash = new THREE.Mesh(assets.dashGeo, assets.carbonMat);
    dash.position.set(0, 0.87, -0.66);
    const cowl = new THREE.Mesh(assets.cowlGeo, assets.carbonMat);
    cowl.position.set(0, 0.98, -0.58);

    // A-pillars framing left & right windshield corners cleanly without blocking forward sightline
    const pillarL = new THREE.Mesh(assets.pillarGeo, assets.carbonMat);
    pillarL.position.set(-0.62, 1.11, -0.45);
    pillarL.rotation.x = 0.56;
    pillarL.rotation.z = -0.14;
    const pillarR = new THREE.Mesh(assets.pillarGeo, assets.carbonMat);
    pillarR.position.set(0.62, 1.11, -0.45);
    pillarR.rotation.x = 0.56;
    pillarR.rotation.z = 0.14;

    cockpitGroup.add(tubFloor, dash, cowl, pillarL, pillarR);

    // 5 live RPM shift LEDs across dash cowl
    for (let i = 0; i < 5; i++) {
      const ledMat = new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        emissive: 0x000000,
        emissiveIntensity: 0,
        roughness: 0.2,
      });
      shiftLedMats.push(ledMat);
      const led = new THREE.Mesh(assets.shiftLedGeo, ledMat);
      led.position.set((i - 2) * 0.055, 1.02, -0.47);
      cockpitGroup.add(led);
    }

    // Rotating GT/Formula Steering Wheel
    cockpitWheel = new THREE.Group();
    cockpitWheel.position.set(0, 0.94, -0.34);
    cockpitWheel.rotation.x = -0.22;

    const wheelRim = new THREE.Mesh(assets.wheelRimGeo, assets.carbonMat);
    const wheelSpoke = new THREE.Mesh(assets.wheelSpokeGeo, assets.rimMat);
    const wheelHub = new THREE.Mesh(assets.wheelCenterGeo, accentMat);
    const topMarker = new THREE.Mesh(assets.shiftLedGeo, brakeLightMat);
    topMarker.position.set(0, 0.165, 0.015);
    cockpitWheel.add(wheelRim, wheelSpoke, wheelHub, topMarker);
    cockpitGroup.add(cockpitWheel);

    bodyGroup.add(cockpitGroup);
  }

  // 9. Four Articulated Multi-Spoke Wheels + Glowing Brake Rotors
  const wheels: THREE.Group[] = [];
  const createWheel = () => {
    const wg = new THREE.Group();
    const tire = new THREE.Mesh(assets.tireGeo, assets.tireMat);
    const rim = new THREE.Mesh(assets.rimGeo, assets.rimMat);
    const rotor = new THREE.Mesh(assets.rotorGeo, rotorMat);
    const spokeA = new THREE.Mesh(assets.spokeGeo, assets.carbonMat);
    const spokeB = new THREE.Mesh(assets.spokeGeo, assets.carbonMat);
    spokeB.rotation.x = Math.PI / 3;
    const spokeC = new THREE.Mesh(assets.spokeGeo, assets.carbonMat);
    spokeC.rotation.x = (2 * Math.PI) / 3;
    const hub = new THREE.Mesh(assets.hubGeo, accentMat);
    wg.add(tire, rotor, rim, spokeA, spokeB, spokeC, hub);
    wheels.push(wg);
    return wg;
  };

  const frontLeftSteer = new THREE.Group();
  frontLeftSteer.position.set(-0.98, 0.36, -1.36);
  frontLeftSteer.add(createWheel());

  const frontRightSteer = new THREE.Group();
  frontRightSteer.position.set(0.98, 0.36, -1.36);
  frontRightSteer.add(createWheel());

  const rearLeft = createWheel();
  rearLeft.position.set(-0.98, 0.36, 1.32);

  const rearRight = createWheel();
  rearRight.position.set(0.98, 0.36, 1.32);

  root.add(frontLeftSteer, frontRightSteer, rearLeft, rearRight);

  // 10. Grounded Contact Shadow Disc
  const contactShadow = new THREE.Mesh(assets.shadowGeo, assets.shadowMat);
  contactShadow.position.set(0, 0.025, 0);
  root.add(contactShadow);

  const setCockpitView = (active: boolean) => {
    for (const part of exteriorCanopyParts) {
      part.visible = !active;
    }
    if (cockpitGroup) {
      cockpitGroup.visible = active;
    }
  };

  return {
    root,
    bodyGroup,
    frontLeftSteer,
    frontRightSteer,
    wheels,
    brakeLightMat,
    rotorMat,
    paintMat,
    leftFlame,
    rightFlame,
    cockpitGroup,
    cockpitWheel,
    shiftLedMats,
    setCockpitView,
    dispose: () => {
      paintMat.dispose();
      accentMat.dispose();
      brakeLightMat.dispose();
      rotorMat.dispose();
      for (const m of shiftLedMats) m.dispose();
    },
  };
}
