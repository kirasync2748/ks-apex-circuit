import {
  CAR_RADIUS,
  PHYSICS_TUNING,
  TOTAL_LAPS,
  TRACK_CURB_WIDTH,
  TRACK_HALF_WIDTH,
  TRACK_WALL_HALF_WIDTH,
} from '../constants';
import type { CarHandlingProfile, CarInput, CarState } from '../types';
import {
  computeForwardFromHeading,
  evaluateLapProgress,
  findClosestTrackPoint,
  headingFromTangent,
  sampleTrackAtT,
  type TrackData,
} from './trackMath';

const DEFAULT_HANDLING: CarHandlingProfile = {
  topSpeedMult: 1.0,
  accelMult: 1.0,
  gripMult: 1.0,
  driftBonusMult: 1.0,
};

export function createInitialCarState(
  track: TrackData,
  options: {
    id: string;
    name: string;
    isPlayer: boolean;
    gridSlot: number; // 0 = pole, 1, 2, 3, 4
  }
): CarState {
  // Staggered 2-by-2 starting grid behind t = 0 finish line
  const row = Math.floor(options.gridSlot / 2);
  const col = options.gridSlot % 2 === 0 ? -1 : 1;
  const startT = (1 - (0.015 + row * 0.018)) % 1;
  const sample = sampleTrackAtT(track, startT);
  const lateral = col * 2.4;

  const x = sample.point.x + sample.right.x * lateral;
  const z = sample.point.z + sample.right.z * lateral;
  const heading = headingFromTangent(sample.tangent);

  return {
    id: options.id,
    name: options.name,
    isPlayer: options.isPlayer,
    x,
    y: sample.point.y,
    z,
    heading,
    vx: 0,
    vz: 0,
    speed: 0,
    lateralSpeed: 0,
    steerAngle: 0,
    driftSlip: 0,
    driftDuration: 0,
    driftBoostTimer: 0,
    boostEnergy: 100,
    isBoosting: false,
    inSlipstream: false,
    onCurb: false,
    isOffTrack: false,
    rpm: 1100,
    gear: 1,
    trackT: sample.t,
    sampleIndex: sample.index,
    lap: 1,
    passedHalfway: false,
    finished: false,
    finishTimeMs: 0,
    lapStartTimeMs: 0,
    bestLapMs: null,
    totalProgress: sample.t - 1,
    wrongWay: false,
    topSpeedKmh: 0,
    hitFlashTimer: 0,
  };
}

export function updateSlipstreamStates(cars: CarState[]): void {
  for (let i = 0; i < cars.length; i++) {
    const car = cars[i];
    car.inSlipstream = false;
    if (car.speed < 22) continue;

    const fwd = computeForwardFromHeading(car.heading);
    const rx = -fwd.z;
    const rz = fwd.x;

    for (let j = 0; j < cars.length; j++) {
      if (i === j) continue;
      const lead = cars[j];
      const dx = lead.x - car.x;
      const dz = lead.z - car.z;
      const ahead = dx * fwd.x + dz * fwd.z;
      if (ahead > 4.2 && ahead < 18.5) {
        const lat = Math.abs(dx * rx + dz * rz);
        if (lat < 2.3) {
          car.inSlipstream = true;
          break;
        }
      }
    }
  }
}

export function stepCarPhysics(
  car: CarState,
  input: CarInput,
  track: TrackData,
  dt: number,
  raceTimeMs: number,
  totalLaps: number = TOTAL_LAPS,
  handling: CarHandlingProfile = DEFAULT_HANDLING,
  driftChargeScale: number = 1.0
): { completedLap: boolean; hitWall: boolean; triggeredDriftBoost: boolean } {
  const clampedDt = Math.min(Math.max(dt, 0), 0.05);
  if (clampedDt === 0) return { completedLap: false, hitWall: false, triggeredDriftBoost: false };

  const forward = computeForwardFromHeading(car.heading);
  const rightX = -forward.z;
  const rightZ = forward.x;

  let fwdSpeed = car.vx * forward.x + car.vz * forward.z;
  let latSpeed = car.vx * rightX + car.vz * rightZ;

  if (car.driftBoostTimer > 0) {
    car.driftBoostTimer = Math.max(0, car.driftBoostTimer - clampedDt);
  }
  const hasDriftTurbo = car.driftBoostTimer > 0;
  const canBoost = input.boost && car.boostEnergy > 1 && input.throttle > 0.1;
  car.isBoosting = canBoost || hasDriftTurbo;

  const baseMaxFwd = PHYSICS_TUNING.maxSpeedForward * handling.topSpeedMult;
  const maxFwd =
    baseMaxFwd +
    (canBoost ? PHYSICS_TUNING.maxBoostBonusSpeed : 0) +
    (hasDriftTurbo ? PHYSICS_TUNING.driftTurboSpeedBonus : 0) +
    (car.inSlipstream ? PHYSICS_TUNING.slipstreamBonusSpeed : 0);

  if (input.throttle > 0) {
    const accel =
      PHYSICS_TUNING.accelForce * handling.accelMult * input.throttle +
      (canBoost ? PHYSICS_TUNING.boostAccelForce : 0) +
      (hasDriftTurbo ? PHYSICS_TUNING.driftTurboAccelForce : 0) +
      (car.inSlipstream ? 5.2 : 0);
    fwdSpeed += accel * clampedDt;
  }

  if (input.brake > 0) {
    if (fwdSpeed > 0.6) {
      fwdSpeed -= PHYSICS_TUNING.brakeForce * input.brake * clampedDt;
    } else {
      fwdSpeed -= PHYSICS_TUNING.accelForce * 0.55 * input.brake * clampedDt;
    }
  }

  const closestBefore = findClosestTrackPoint(track, car.x, car.z, car.sampleIndex);
  const absLateral = Math.abs(closestBefore.lateralOffset);
  car.onCurb =
    absLateral > TRACK_HALF_WIDTH - 0.15 && absLateral <= TRACK_HALF_WIDTH + TRACK_CURB_WIDTH;
  car.isOffTrack = absLateral > TRACK_HALF_WIDTH + TRACK_CURB_WIDTH;

  const isDrifting = input.drift && Math.abs(fwdSpeed) > 11 && Math.abs(input.steer) > 0.06;

  // Preserve forward momentum while sliding cleanly through corners on throttle
  const driftDragFactor = isDrifting && input.throttle > 0.2 ? 0.72 : 1.0;
  const dragCoeff =
    (PHYSICS_TUNING.rollingDrag + PHYSICS_TUNING.engineDrag * (Math.abs(fwdSpeed) / baseMaxFwd)) *
      driftDragFactor +
    (car.isOffTrack ? PHYSICS_TUNING.offTrackDrag : 0);
  fwdSpeed *= Math.max(0, 1 - dragCoeff * clampedDt);
  fwdSpeed = Math.max(-PHYSICS_TUNING.maxSpeedReverse, Math.min(maxFwd, fwdSpeed));

  // Speed-sensitive steering: responsive low-speed turn-in, nimble mid corners, planted high-speed precision
  const lowSpeedRamp = Math.min(1, 0.5 + (Math.min(Math.abs(fwdSpeed), 8.0) / 8.0) * 0.5);
  const highSpeedDamp = 1 - Math.min(0.32, (Math.max(0, fwdSpeed - 22) / 60) * 0.32);
  const steerDirection = fwdSpeed >= -0.2 ? 1 : -1;
  const steerMult = isDrifting ? PHYSICS_TUNING.driftSteerBonus : 1.0;

  const targetSteerAngle = input.steer * 0.45;
  car.steerAngle += (targetSteerAngle - car.steerAngle) * Math.min(1, clampedDt * 15);

  const yawRate =
    input.steer *
    PHYSICS_TUNING.steerRate *
    steerMult *
    lowSpeedRamp *
    highSpeedDamp *
    steerDirection;
  car.heading += yawRate * clampedDt;

  // Mild stability assist on straightaways when driver releases steering
  if (Math.abs(input.steer) < 0.04 && !isDrifting && Math.abs(fwdSpeed) > 10) {
    latSpeed *= Math.max(0, 1 - 19.0 * clampedDt);
  }

  const newFwd = computeForwardFromHeading(car.heading);
  const newRightX = -newFwd.z;
  const newRightZ = newFwd.x;

  let triggeredDriftBoost = false;
  if (isDrifting) {
    // Smooth, predictable drift slide with active counter-steer recovery
    const counterSteering =
      Math.sign(latSpeed) === Math.sign(input.steer) && Math.abs(latSpeed) > 1;
    const kickScale = counterSteering ? 0.14 : 0.22;
    latSpeed += -input.steer * Math.abs(fwdSpeed) * kickScale * clampedDt;
    car.driftSlip = Math.min(1, car.driftSlip + clampedDt * 5.2);
    car.driftDuration += clampedDt;
  } else {
    if (
      car.driftDuration >= PHYSICS_TUNING.driftTurboMinHold &&
      fwdSpeed > 15 &&
      input.throttle > 0.1
    ) {
      car.driftBoostTimer = PHYSICS_TUNING.driftTurboDuration;
      car.isBoosting = true;
      fwdSpeed = Math.min(maxFwd + PHYSICS_TUNING.driftTurboSpeedBonus, fwdSpeed + 4.0);
      triggeredDriftBoost = true;
    }
    car.driftDuration = 0;
    car.driftSlip = Math.max(0, car.driftSlip - clampedDt * 7.2);
  }

  const grip =
    (isDrifting
      ? PHYSICS_TUNING.lateralGripDrift
      : car.isOffTrack
        ? PHYSICS_TUNING.lateralGripNormal * 0.72
        : PHYSICS_TUNING.lateralGripNormal) * handling.gripMult;
  latSpeed *= Math.max(0, 1 - grip * clampedDt);

  if (canBoost) {
    car.boostEnergy = Math.max(0, car.boostEnergy - PHYSICS_TUNING.boostDrainPerSec * clampedDt);
  } else {
    const recharge = isDrifting
      ? PHYSICS_TUNING.boostDriftChargePerSec * car.driftSlip * driftChargeScale
      : PHYSICS_TUNING.boostRechargePerSec;
    car.boostEnergy = Math.min(100, car.boostEnergy + recharge * clampedDt);
  }

  car.vx = newFwd.x * fwdSpeed + newRightX * latSpeed;
  car.vz = newFwd.z * fwdSpeed + newRightZ * latSpeed;
  car.x += car.vx * clampedDt;
  car.z += car.vz * clampedDt;

  const closest = findClosestTrackPoint(track, car.x, car.z, closestBefore.sampleIndex);
  let hitWall = false;
  const maxAllowedOffset = TRACK_WALL_HALF_WIDTH - CAR_RADIUS * 0.65;
  if (Math.abs(closest.lateralOffset) > maxAllowedOffset) {
    hitWall = true;
    const sign = Math.sign(closest.lateralOffset);
    car.x = closest.point.x + closest.right.x * sign * maxAllowedOffset;
    car.z = closest.point.z + closest.right.z * sign * maxAllowedOffset;

    const vDotRight = car.vx * closest.right.x + car.vz * closest.right.z;
    if (vDotRight * sign > 0) {
      car.vx -= closest.right.x * vDotRight * 1.02;
      car.vz -= closest.right.z * vDotRight * 1.02;
    }

    // Gentle wall-glancing: nudge car heading smoothly along barrier tangent so it never snags
    const tangentHeading = headingFromTangent(closest.tangent);
    let deltaHeading = tangentHeading - car.heading;
    while (deltaHeading > Math.PI) deltaHeading -= Math.PI * 2;
    while (deltaHeading < -Math.PI) deltaHeading += Math.PI * 2;
    if (Math.abs(deltaHeading) < Math.PI * 0.65) {
      car.heading += deltaHeading * Math.min(0.45, clampedDt * 8.5);
    }

    const wallScrub = Math.max(0.86, 1 - 0.9 * clampedDt);
    car.vx *= wallScrub;
    car.vz *= wallScrub;
    const alignedFwd = computeForwardFromHeading(car.heading);
    fwdSpeed = car.vx * alignedFwd.x + car.vz * alignedFwd.z;
  }

  car.y = closest.point.y;
  car.speed = fwdSpeed;
  car.lateralSpeed = latSpeed;

  const speedKmh = Math.abs(fwdSpeed) * 3.6;
  if (speedKmh > car.topSpeedKmh) {
    car.topSpeedKmh = speedKmh;
  }

  const speedNorm = Math.min(1, Math.abs(fwdSpeed) / baseMaxFwd);
  const gearThresholds = [0, 0.16, 0.32, 0.5, 0.68, 0.84, 1.25];
  let gear = 1;
  for (let g = 1; g <= 6; g++) {
    if (speedNorm >= gearThresholds[g - 1]) {
      gear = g;
    }
  }
  const low = gearThresholds[gear - 1];
  const high = gearThresholds[gear];
  const gearFrac = Math.max(0, Math.min(1, (speedNorm - low) / (high - low)));
  car.gear = gear;
  car.rpm = 1600 + gearFrac * 6400 + (canBoost ? 480 : 0);

  const checkFwd = computeForwardFromHeading(car.heading);
  const fwdDotTrack = checkFwd.x * closest.tangent.x + checkFwd.z * closest.tangent.z;
  car.wrongWay = fwdSpeed > 3.5 && fwdDotTrack < -0.35;

  const prevT = car.trackT;
  car.trackT = closest.t;
  car.sampleIndex = closest.sampleIndex;

  let completedLap = false;
  if (!car.finished) {
    const lapUpdate = evaluateLapProgress(prevT, car.trackT, car.lap, car.passedHalfway, totalLaps);
    car.passedHalfway = lapUpdate.passedHalfway;
    if (lapUpdate.completedLap) {
      completedLap = true;
      const lapDuration = raceTimeMs - car.lapStartTimeMs;
      if (lapDuration > 2500 && (car.bestLapMs === null || lapDuration < car.bestLapMs)) {
        car.bestLapMs = lapDuration;
      }
      car.lapStartTimeMs = raceTimeMs;
      car.lap = lapUpdate.lap;
      if (lapUpdate.finished) {
        car.finished = true;
        car.finishTimeMs = raceTimeMs;
      }
    }
  }

  const effectiveT =
    car.lap === 1 && !car.passedHalfway && car.trackT > 0.75 ? car.trackT - 1 : car.trackT;
  car.totalProgress = car.finished
    ? totalLaps + 10 - car.finishTimeMs * 0.00001
    : car.lap - 1 + effectiveT;

  if (car.hitFlashTimer > 0) {
    car.hitFlashTimer = Math.max(0, car.hitFlashTimer - clampedDt);
  }

  return { completedLap, hitWall, triggeredDriftBoost };
}

export function resolveCarCollisions(cars: CarState[]): boolean {
  let anyCollision = false;
  const minDist = CAR_RADIUS * 1.9;
  const minDistSq = minDist * minDist;

  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const distSq = dx * dx + dz * dz;
      if (distSq > 0.0001 && distSq < minDistSq) {
        anyCollision = true;
        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const nz = dz / dist;
        const overlap = (minDist - dist) * 0.5;

        a.x -= nx * overlap;
        a.z -= nz * overlap;
        b.x += nx * overlap;
        b.z += nz * overlap;

        const rvx = b.vx - a.vx;
        const rvz = b.vz - a.vz;
        const relNormal = rvx * nx + rvz * nz;
        if (relNormal < 0) {
          const impulse = -relNormal * 0.52;
          a.vx -= nx * impulse;
          a.vz -= nz * impulse;
          b.vx += nx * impulse;
          b.vz += nz * impulse;
          a.hitFlashTimer = 0.06;
          b.hitFlashTimer = 0.06;
        }
      }
    }
  }

  return anyCollision;
}

export function computeAIDriverInput(
  car: CarState,
  allCars: CarState[],
  track: TrackData,
  skill: number,
  preferredBias: number,
  levelAiScale: number = 1.0
): CarInput {
  const lookAheadDist = 14 + Math.max(0, car.speed) * 0.48;
  const lookAheadT = (car.trackT + lookAheadDist / track.totalLength) % 1;
  const targetSample = sampleTrackAtT(track, lookAheadT);

  // Subtle competitive rubber-banding vs player so bot packs stay exciting
  let competitiveScale = levelAiScale;
  const player = allCars.find((c) => c.isPlayer);
  if (player && !player.finished) {
    const gapLaps = player.totalProgress - car.totalProgress;
    if (gapLaps > 0.08) {
      competitiveScale *= 1.07; // catch up if trailing far behind
    } else if (gapLaps < -0.14) {
      competitiveScale *= 0.94; // ease slightly if miles ahead
    }
  }

  // Active overtaking lateral shift if another car is ahead
  let dynamicBias = preferredBias;
  for (const other of allCars) {
    if (other.id === car.id) continue;
    const dx = other.x - car.x;
    const dz = other.z - car.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 12) {
      const fwd = computeForwardFromHeading(car.heading);
      const ahead = dx * fwd.x + dz * fwd.z;
      if (ahead > 0 && ahead < 11) {
        const rightX = -fwd.z;
        const rightZ = fwd.x;
        const lat = dx * rightX + dz * rightZ;
        dynamicBias += lat > 0 ? -3.1 : 3.1;
      }
    }
  }
  dynamicBias = Math.max(-4.8, Math.min(4.8, dynamicBias));

  const tx = targetSample.point.x + targetSample.right.x * dynamicBias;
  const tz = targetSample.point.z + targetSample.right.z * dynamicBias;

  const toTargetX = tx - car.x;
  const toTargetZ = tz - car.z;
  const desiredHeading = Math.atan2(-toTargetX, -toTargetZ);

  let angleDiff = desiredHeading - car.heading;
  while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
  while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;

  const steer = Math.max(-1, Math.min(1, angleDiff * 1.95));

  const farT = (car.trackT + 27 / track.totalLength) % 1;
  const farSample = sampleTrackAtT(track, farT);
  const maxCurvature = Math.max(targetSample.curvature, farSample.curvature);

  const cornerTargetSpeed =
    maxCurvature > 4.2 ? 29 : maxCurvature > 2.4 ? 40 : PHYSICS_TUNING.maxSpeedForward;
  const targetSpeed = cornerTargetSpeed * skill * competitiveScale;

  let throttle = 1.0;
  let brake = 0.0;
  if (car.speed > targetSpeed + 3) {
    throttle = 0.1;
    brake = 0.65;
  } else if (car.speed > targetSpeed) {
    throttle = 0.48;
  }

  const boost = maxCurvature < 1.35 && car.boostEnergy > 48 && Math.abs(angleDiff) < 0.15;
  const drift = maxCurvature > 4.5 && Math.abs(angleDiff) > 0.35 && car.speed > 24;

  return {
    throttle,
    brake,
    steer,
    drift,
    boost,
  };
}

/**
 * Computes player auto-assist / auto-drive inputs.
 * If autoDrive is active, seamlessly navigates along the racing line, controls speed for corners,
 * and activates boost on straights, while immediately blending with and yielding to manual controls.
 */
export function computePlayerAutoAssistInput(
  car: CarState,
  track: TrackData,
  manualInput: CarInput,
  autoDriveEnabled: boolean
): CarInput {
  if (!autoDriveEnabled) {
    return manualInput;
  }

  // Look ahead along racing line
  const lookAheadDist = 15 + Math.max(0, car.speed) * 0.44;
  const lookAheadT = (car.trackT + lookAheadDist / track.totalLength) % 1;
  const targetSample = sampleTrackAtT(track, lookAheadT);

  const tx = targetSample.point.x;
  const tz = targetSample.point.z;
  const toTargetX = tx - car.x;
  const toTargetZ = tz - car.z;
  const desiredHeading = Math.atan2(-toTargetX, -toTargetZ);

  let angleDiff = desiredHeading - car.heading;
  while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
  while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;

  const autoSteer = Math.max(-1, Math.min(1, angleDiff * 1.85));

  const farT = (car.trackT + 26 / track.totalLength) % 1;
  const farSample = sampleTrackAtT(track, farT);
  const maxCurvature = Math.max(targetSample.curvature, farSample.curvature);

  const cornerTargetSpeed =
    maxCurvature > 4.2 ? 31 : maxCurvature > 2.2 ? 43 : PHYSICS_TUNING.maxSpeedForward * 0.98;

  let autoThrottle = 1.0;
  let autoBrake = 0.0;
  if (car.speed > cornerTargetSpeed + 4) {
    autoThrottle = 0.0;
    autoBrake = 0.7;
  } else if (car.speed > cornerTargetSpeed + 1) {
    autoThrottle = 0.35;
    autoBrake = 0.15;
  }

  const autoBoost =
    maxCurvature < 1.3 && car.boostEnergy > 35 && Math.abs(angleDiff) < 0.12 && car.speed > 25;
  const autoDrift = maxCurvature > 4.2 && Math.abs(angleDiff) > 0.3 && car.speed > 26;

  // Seamless driver override: if user steers or pedals manually, yield immediately
  const hasManualSteer = Math.abs(manualInput.steer) > 0.05;
  const hasManualThrottle = manualInput.throttle > 0.05;
  const hasManualBrake = manualInput.brake > 0.05;

  const finalSteer = hasManualSteer ? manualInput.steer * 0.8 + autoSteer * 0.2 : autoSteer;
  const finalThrottle = hasManualBrake
    ? 0
    : hasManualThrottle
      ? Math.max(manualInput.throttle, autoThrottle)
      : autoThrottle;
  const finalBrake = hasManualBrake ? manualInput.brake : autoBrake;
  const finalBoost = manualInput.boost || autoBoost;
  const finalDrift = manualInput.drift || autoDrift;

  return {
    steer: Math.max(-1, Math.min(1, finalSteer)),
    throttle: Math.max(0, Math.min(1, finalThrottle)),
    brake: Math.max(0, Math.min(1, finalBrake)),
    boost: finalBoost,
    drift: finalDrift,
  };
}
