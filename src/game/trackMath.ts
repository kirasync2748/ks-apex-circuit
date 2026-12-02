import * as THREE from 'three';
import { TRACK_CONTROL_POINTS, TRACK_SAMPLE_COUNT } from '../constants';
import type { ClosestTrackResult, TrackSample, Vec3 } from '../types';

export interface TrackData {
  curve: THREE.CatmullRomCurve3;
  samples: TrackSample[];
  totalLength: number;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export function buildTrackData(
  controlPoints: Vec3[] = TRACK_CONTROL_POINTS,
  sampleCount: number = TRACK_SAMPLE_COUNT
): TrackData {
  const vectors = controlPoints.map((p) => new THREE.Vector3(p.x, p.y, p.z));
  const curve = new THREE.CatmullRomCurve3(vectors, true, 'catmullrom', 0.45);
  const totalLength = curve.getLength();
  const samples: TrackSample[] = [];

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  const pt = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const tanPrev = new THREE.Vector3();
  const tanNext = new THREE.Vector3();

  for (let i = 0; i < sampleCount; i++) {
    const t = i / sampleCount;
    curve.getPointAt(t, pt);
    curve.getTangentAt(t, tan).normalize();

    const tPrev = (t - 1 / sampleCount + 1) % 1;
    const tNext = (t + 1 / sampleCount) % 1;
    curve.getTangentAt(tPrev, tanPrev).normalize();
    curve.getTangentAt(tNext, tanNext).normalize();

    // Right vector on XZ plane relative to forward tangent
    const rx = -tan.z;
    const rz = tan.x;
    const rLen = Math.hypot(rx, rz) || 1;

    // Signed horizontal curvature approximation
    const dTanX = tanNext.x - tanPrev.x;
    const dTanZ = tanNext.z - tanPrev.z;
    const curvature = Math.hypot(dTanX, dTanZ) * sampleCount * 0.5;

    minX = Math.min(minX, pt.x);
    maxX = Math.max(maxX, pt.x);
    minZ = Math.min(minZ, pt.z);
    maxZ = Math.max(maxZ, pt.z);

    samples.push({
      index: i,
      t,
      distance: t * totalLength,
      point: { x: pt.x, y: pt.y, z: pt.z },
      tangent: { x: tan.x, y: tan.y, z: tan.z },
      right: { x: rx / rLen, y: 0, z: rz / rLen },
      curvature,
    });
  }

  return {
    curve,
    samples,
    totalLength,
    bounds: { minX, maxX, minZ, maxZ },
  };
}

export function sampleTrackAtT(track: TrackData, rawT: number): TrackSample {
  const t = ((rawT % 1) + 1) % 1;
  const n = track.samples.length;
  const exact = t * n;
  const i0 = Math.floor(exact) % n;
  const i1 = (i0 + 1) % n;
  const alpha = exact - Math.floor(exact);
  const s0 = track.samples[i0];
  const s1 = track.samples[i1];

  const tx = s0.tangent.x + (s1.tangent.x - s0.tangent.x) * alpha;
  const ty = s0.tangent.y + (s1.tangent.y - s0.tangent.y) * alpha;
  const tz = s0.tangent.z + (s1.tangent.z - s0.tangent.z) * alpha;
  const tLen = Math.hypot(tx, ty, tz) || 1;

  const rx = s0.right.x + (s1.right.x - s0.right.x) * alpha;
  const rz = s0.right.z + (s1.right.z - s0.right.z) * alpha;
  const rLen = Math.hypot(rx, rz) || 1;

  return {
    index: i0,
    t,
    distance: t * track.totalLength,
    point: {
      x: s0.point.x + (s1.point.x - s0.point.x) * alpha,
      y: s0.point.y + (s1.point.y - s0.point.y) * alpha,
      z: s0.point.z + (s1.point.z - s0.point.z) * alpha,
    },
    tangent: { x: tx / tLen, y: ty / tLen, z: tz / tLen },
    right: { x: rx / rLen, y: 0, z: rz / rLen },
    curvature: s0.curvature + (s1.curvature - s0.curvature) * alpha,
  };
}

export function findClosestTrackPoint(
  track: TrackData,
  x: number,
  z: number,
  hintIndex?: number
): ClosestTrackResult {
  const samples = track.samples;
  const n = samples.length;
  let bestIdx = 0;
  let bestDistSq = Infinity;

  if (hintIndex !== undefined && hintIndex >= 0 && hintIndex < n) {
    const window = 24;
    for (let offset = -window; offset <= window; offset++) {
      const idx = (hintIndex + offset + n) % n;
      const p = samples[idx].point;
      const dx = x - p.x;
      const dz = z - p.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = idx;
      }
    }
  }

  // Fallback global search if hint missed or wasn't provided
  if (bestDistSq > 400 || hintIndex === undefined) {
    for (let i = 0; i < n; i++) {
      const p = samples[i].point;
      const dx = x - p.x;
      const dz = z - p.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }
  }

  // Project onto adjacent segment for smooth sub-sample t
  const curr = samples[bestIdx];
  const nextIdx = (bestIdx + 1) % n;
  const next = samples[nextIdx];
  const segX = next.point.x - curr.point.x;
  const segZ = next.point.z - curr.point.z;
  const segLenSq = segX * segX + segZ * segZ || 1;
  const relX = x - curr.point.x;
  const relZ = z - curr.point.z;
  const proj = Math.max(0, Math.min(1, (relX * segX + relZ * segZ) / segLenSq));

  const subT = (bestIdx + proj) / n;
  const interp = sampleTrackAtT(track, subT);
  const dx = x - interp.point.x;
  const dz = z - interp.point.z;
  const lateralOffset = dx * interp.right.x + dz * interp.right.z;

  return {
    sampleIndex: bestIdx,
    t: interp.t,
    point: interp.point,
    tangent: interp.tangent,
    right: interp.right,
    lateralOffset,
    curvature: interp.curvature,
  };
}

export interface LapUpdateResult {
  lap: number;
  passedHalfway: boolean;
  completedLap: boolean;
  finished: boolean;
}

export function evaluateLapProgress(
  prevT: number,
  nextT: number,
  currentLap: number,
  passedHalfway: boolean,
  totalLaps: number
): LapUpdateResult {
  let nextHalfway = passedHalfway;
  if (nextT >= 0.4 && nextT <= 0.65) {
    nextHalfway = true;
  }

  // Detect forward wrap across t = 1 -> 0
  const crossedForward = prevT > 0.8 && nextT < 0.2;
  if (crossedForward && nextHalfway) {
    if (currentLap >= totalLaps) {
      return {
        lap: currentLap,
        passedHalfway: false,
        completedLap: true,
        finished: true,
      };
    }
    return {
      lap: currentLap + 1,
      passedHalfway: false,
      completedLap: true,
      finished: false,
    };
  }

  return {
    lap: currentLap,
    passedHalfway: nextHalfway,
    completedLap: false,
    finished: false,
  };
}

export function headingFromTangent(tangent: Vec3): number {
  // Forward in car local space is -Z.
  // When heading = 0, forward = (0, -1).
  // Rotating (0, -1) around +Y by `heading` gives (-sin(heading), -cos(heading)).
  // Therefore sin(heading) = -tx, cos(heading) = -tz -> atan2(-tx, -tz).
  return Math.atan2(-tangent.x, -tangent.z);
}

export function computeForwardFromHeading(heading: number): { x: number; z: number } {
  return {
    x: -Math.sin(heading),
    z: -Math.cos(heading),
  };
}
