import * as THREE from 'three';

const MAX_PARTICLES = 260;

interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
}

const FIREWORK_COLORS = [0xfbbf24, 0xef4444, 0x38bdf8, 0x4ade80, 0xf472b6, 0xf8fafc];

export class ParticlePool {
  readonly mesh: THREE.InstancedMesh;
  private readonly slots: ParticleSlot[] = [];
  private cursor = 0;
  private readonly dummy = new THREE.Object3D();
  private readonly colorScratch = new THREE.Color();

  constructor() {
    const geo = new THREE.DodecahedronGeometry(0.24, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_PARTICLES);
    this.mesh.frustumCulled = false;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.slots.push({
        active: false,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        gravity: 0.8,
        life: 0,
        maxLife: 1,
        startScale: 1,
        endScale: 0,
      });
      this.dummy.position.set(0, -100, 0);
      this.dummy.scale.setScalar(0.001);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.mesh.setColorAt(i, this.colorScratch.setHex(0xe2e8f0));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  emit(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    colorHex: number,
    maxLife: number,
    startScale: number,
    endScale: number,
    gravity: number = 0.8
  ) {
    const slotIdx = this.cursor;
    const slot = this.slots[slotIdx];
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;

    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.gravity = gravity;
    slot.life = 0;
    slot.maxLife = maxLife;
    slot.startScale = startScale;
    slot.endScale = endScale;

    this.colorScratch.setHex(colorHex);
    this.mesh.setColorAt(slotIdx, this.colorScratch);
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  emitFireworkBurst(x: number, y: number, z: number, count: number = 28) {
    const baseHex = FIREWORK_COLORS[Math.floor(Math.random() * FIREWORK_COLORS.length)];
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = 7 + Math.random() * 11;
      const color = i % 3 === 0 ? 0xfbbf24 : i % 4 === 0 ? 0xf8fafc : baseHex;
      this.emit(
        x,
        y,
        z,
        Math.sin(phi) * Math.cos(theta) * speed,
        Math.cos(phi) * speed + 4.5,
        Math.sin(phi) * Math.sin(theta) * speed,
        color,
        0.95 + Math.random() * 0.55,
        0.72,
        0.04,
        -9.5
      );
    }
  }

  update(dt: number) {
    let anyDirty = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const s = this.slots[i];
      if (!s.active) continue;
      anyDirty = true;
      s.life += dt;
      if (s.life >= s.maxLife) {
        s.active = false;
        this.dummy.position.set(0, -100, 0);
        this.dummy.scale.setScalar(0.001);
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }

      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.vy += s.gravity * dt;

      const t = s.life / s.maxLife;
      const scale = s.startScale + (s.endScale - s.startScale) * t;
      this.dummy.position.set(s.x, s.y, s.z);
      this.dummy.rotation.set(s.life * 2, s.life * 1.5, 0);
      this.dummy.scale.setScalar(Math.max(0.01, scale));
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }

    if (anyDirty) {
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
