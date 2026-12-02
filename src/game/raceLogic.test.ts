import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_MODES, PLAYER_CARS, RACE_LEVELS, TRACK_WALL_HALF_WIDTH } from '../constants';
import {
  buildTrackData,
  evaluateLapProgress,
  findClosestTrackPoint,
  sampleTrackAtT,
} from './trackMath';
import {
  computeAIDriverInput,
  computePlayerAutoAssistInput,
  createInitialCarState,
  resolveCarCollisions,
  stepCarPhysics,
  updateSlipstreamStates,
} from './carPhysics';
import {
  computeFinalRaceScore,
  createScoreTracker,
  getScaledLiveScore,
  updateScoreTracker,
} from './scoring';
import { applyStickDeadzone, normalizeGamepadState } from './gamepad';
import { detectIOSUserAgent, getInstallActionChannel } from './pwaHelpers';

test('all 5 RACE_LEVELS splines are closed, continuous, and long enough for racing', () => {
  assert.equal(RACE_LEVELS.length, 5);
  const ids = RACE_LEVELS.map((l) => l.id);
  assert.deepEqual(ids, ['coastal', 'alpine', 'twilight', 'canyon', 'sakura']);

  for (const level of RACE_LEVELS) {
    const track = buildTrackData(level.controlPoints);
    assert.ok(
      track.totalLength >= 350,
      `Level ${level.id} expected track >= 350m, got ${track.totalLength}`
    );
    const s0 = sampleTrackAtT(track, 0);
    const sEnd = sampleTrackAtT(track, 0.9999);
    const gap = Math.hypot(s0.point.x - sEnd.point.x, s0.point.z - sEnd.point.z);
    assert.ok(gap < 2.5, `Level ${level.id} endpoints should meet smoothly, gap was ${gap}`);
  }

  const archTypes = new Set(RACE_LEVELS.map((l) => l.lapDesign.finishArchType));
  assert.equal(archTypes.size, 5, 'All 5 maps should have unique finish gantry arch designs');
  const lapCounts = RACE_LEVELS.map((l) => l.laps);
  assert.deepEqual(lapCounts, [2, 3, 4, 3, 5]);
});

test('PLAYER_CARS and GAME_MODES define valid garage specs and mod profiles', () => {
  assert.equal(PLAYER_CARS.length, 5);
  for (const car of PLAYER_CARS) {
    assert.ok(car.handling.topSpeedMult >= 0.9 && car.handling.topSpeedMult <= 1.2);
    assert.ok(car.handling.gripMult >= 0.9 && car.handling.gripMult <= 1.25);
  }

  assert.equal(GAME_MODES.length, 3);
  const tt = GAME_MODES.find((m) => m.id === 'time_trial');
  const drift = GAME_MODES.find((m) => m.id === 'drift_attack');
  assert.equal(tt?.botCount, 0);
  assert.ok((drift?.driftChargeScale ?? 1) > 1.2);
});

test('lap progression requires halfway checkpoint before counting lap completion', () => {
  const earlyCross = evaluateLapProgress(0.98, 0.02, 1, false, 3);
  assert.equal(earlyCross.lap, 1);
  assert.equal(earlyCross.completedLap, false);
  assert.equal(earlyCross.finished, false);

  const midLap = evaluateLapProgress(0.45, 0.52, 1, false, 3);
  assert.equal(midLap.passedHalfway, true);
  assert.equal(midLap.lap, 1);

  const lapDone = evaluateLapProgress(0.97, 0.03, 1, true, 3);
  assert.equal(lapDone.lap, 2);
  assert.equal(lapDone.completedLap, true);
  assert.equal(lapDone.passedHalfway, false);
  assert.equal(lapDone.finished, false);

  const raceDone = evaluateLapProgress(0.96, 0.02, 3, true, 3);
  assert.equal(raceDone.completedLap, true);
  assert.equal(raceDone.finished, true);
});

test('car accelerates forward, applies handling profile, glides smoothly off walls, and stays bounded', () => {
  const track = buildTrackData();
  const fastSpec = PLAYER_CARS.find((c) => c.id === 'phantom_f1')!;
  const car = createInitialCarState(track, {
    id: 'player',
    name: fastSpec.name,
    isPlayer: true,
    gridSlot: 0,
  });

  const startZ = car.z;
  for (let i = 0; i < 120; i++) {
    stepCarPhysics(
      car,
      { throttle: 1, brake: 0, steer: 0, drift: false, boost: true },
      track,
      1 / 60,
      i * 16.67,
      3,
      fastSpec.handling,
      1.75
    );
  }
  assert.ok(car.speed > 25, `Car should accelerate strongly, got ${car.speed}`);
  assert.ok(car.z < startZ - 20, 'Car should advance forward along -Z main straight');
  assert.ok(car.boostEnergy < 100, 'Boost should consume energy');

  // Force car into right barrier and verify wall boundary + glancing recovery speed
  for (let i = 0; i < 90; i++) {
    stepCarPhysics(
      car,
      { throttle: 1, brake: 0, steer: -1, drift: false, boost: false },
      track,
      1 / 60,
      2000 + i * 16.67,
      3,
      fastSpec.handling
    );
  }
  const closest = findClosestTrackPoint(track, car.x, car.z, car.sampleIndex);
  assert.ok(
    Math.abs(closest.lateralOffset) <= TRACK_WALL_HALF_WIDTH,
    `Car lateral offset ${closest.lateralOffset} exceeded wall boundary ${TRACK_WALL_HALF_WIDTH}`
  );
  assert.ok(car.speed > 10, `Wall glancing should preserve recoverable momentum, got ${car.speed}`);
});

test('car-to-car collision separates overlapping vehicles', () => {
  const track = buildTrackData();
  const a = createInitialCarState(track, { id: 'a', name: 'A', isPlayer: true, gridSlot: 0 });
  const b = createInitialCarState(track, { id: 'b', name: 'B', isPlayer: false, gridSlot: 1 });
  a.x = 0;
  a.z = 0;
  b.x = 0.5;
  b.z = 0;
  a.vx = 10;
  b.vx = -5;

  const collided = resolveCarCollisions([a, b]);
  assert.equal(collided, true);
  assert.ok(Math.hypot(b.x - a.x, b.z - a.z) > 0.5, 'Cars should be pushed apart');
});

test('AI driver navigates all 5 maps cleanly without driving wrong way', () => {
  for (const level of RACE_LEVELS) {
    const track = buildTrackData(level.controlPoints);
    const aiCar = createInitialCarState(track, {
      id: 'ai',
      name: 'Rival',
      isPlayer: false,
      gridSlot: 1,
    });

    for (let i = 0; i < 240; i++) {
      const input = computeAIDriverInput(aiCar, [aiCar], track, 0.94, 0, level.aiSpeedScale);
      stepCarPhysics(aiCar, input, track, 1 / 60, i * 16.67, level.laps);
    }

    assert.ok(
      aiCar.speed > 18,
      `Map ${level.id}: AI car should maintain racing pace, got ${aiCar.speed}`
    );
    assert.equal(aiCar.wrongWay, false, `Map ${level.id}: AI car should not go wrong way`);
  }
});

test('updateSlipstreamStates detects drafting directly behind another car and clears otherwise', () => {
  const track = buildTrackData();
  const trailer = createInitialCarState(track, {
    id: 'player',
    name: 'Player',
    isPlayer: true,
    gridSlot: 0,
  });
  const leader = createInitialCarState(track, {
    id: 'bot',
    name: 'Bot',
    isPlayer: false,
    gridSlot: 1,
  });

  trailer.x = 0;
  trailer.z = 0;
  trailer.heading = 0;
  trailer.speed = 35;

  leader.x = 0.8;
  leader.z = -10;
  leader.heading = 0;
  leader.speed = 35;

  updateSlipstreamStates([trailer, leader]);
  assert.equal(trailer.inSlipstream, true);
  assert.equal(leader.inSlipstream, false);

  leader.x = 5.0;
  updateSlipstreamStates([trailer, leader]);
  assert.equal(trailer.inSlipstream, false);

  leader.x = 0;
  trailer.speed = 15;
  updateSlipstreamStates([trailer, leader]);
  assert.equal(trailer.inSlipstream, false);
});

test('scoring system tracks pace, drift bonus multiplier, overtakes, and laps', () => {
  const tracker = createScoreTracker(5);

  updateScoreTracker(tracker, {
    dt: 1.0,
    raceTimeMs: 3000,
    speedKmh: 200,
    isDrifting: true,
    isOffTrack: false,
    inSlipstream: true,
    wrongWay: false,
    currentPosition: 3,
    completedLap: true,
    hitWall: false,
    scoreMultiplier: 1.5,
    driftBonusMult: 2.0,
  });

  assert.equal(tracker.overtakes, 2);
  assert.ok(tracker.driftPoints >= 319, '2x drift bonus should double drift points');
  assert.equal(tracker.popup?.label, 'LAP COMPLETE');
  assert.equal(tracker.popup?.points, 750);

  const liveScaled = getScaledLiveScore(tracker, 1.5);
  assert.ok(liveScaled > 1700);

  const p1Score = computeFinalRaceScore(tracker, 1, 1.5, true);
  const p3Score = computeFinalRaceScore(tracker, 3, 1.5, false);
  const p1LowMult = computeFinalRaceScore(tracker, 1, 1.0, true);
  assert.ok(p1Score > p3Score);
  assert.ok(p1Score > p1LowMult);
});

test('gamepad deadzone and normalization map analog triggers, steering, D-pad, and action buttons', () => {
  assert.equal(applyStickDeadzone(0.1, 0.14), 0);
  assert.equal(applyStickDeadzone(-0.13, 0.14), 0);
  assert.ok(applyStickDeadzone(1, 0.14) > 0.99);
  assert.ok(applyStickDeadzone(-1, 0.14) < -0.99);

  const empty = normalizeGamepadState(null);
  assert.deepEqual(empty.input, {
    throttle: 0,
    brake: 0,
    steer: 0,
    drift: false,
    boost: false,
  });

  const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
  buttons[7] = { pressed: true, value: 0.85 };
  buttons[1] = { pressed: true, value: 1 };
  buttons[3] = { pressed: true, value: 1 };
  buttons[9] = { pressed: true, value: 1 };
  buttons[8] = { pressed: true, value: 1 };

  const analog = normalizeGamepadState({ axes: [-1, 0], buttons });
  assert.ok(analog.input.steer > 0.99);
  assert.equal(analog.input.throttle, 0.85);
  assert.equal(analog.input.drift, true);
  assert.equal(analog.input.boost, true);
  assert.equal(analog.startHeld, true);
  assert.equal(analog.cameraHeld, true);
});

test('PWA helpers detect iOS user agents and resolve install channel visibility cleanly', () => {
  assert.equal(detectIOSUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)'), true);
  assert.equal(
    detectIOSUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36'),
    false
  );

  assert.equal(
    getInstallActionChannel({
      isStandalone: true,
      isInstalled: false,
      hasDeferredPrompt: true,
      isIOS: false,
    }),
    'hidden'
  );
  assert.equal(
    getInstallActionChannel({
      isStandalone: false,
      isInstalled: true,
      hasDeferredPrompt: false,
      isIOS: true,
    }),
    'hidden'
  );
  assert.equal(
    getInstallActionChannel({
      isStandalone: false,
      isInstalled: false,
      hasDeferredPrompt: true,
      isIOS: false,
    }),
    'native'
  );
  assert.equal(
    getInstallActionChannel({
      isStandalone: false,
      isInstalled: false,
      hasDeferredPrompt: false,
      isIOS: true,
    }),
    'ios'
  );
  assert.equal(
    getInstallActionChannel({
      isStandalone: false,
      isInstalled: false,
      hasDeferredPrompt: false,
      isIOS: false,
    }),
    'guide'
  );
});

test('computePlayerAutoAssistInput drives racing line when enabled and yields to manual input', () => {
  const track = buildTrackData();
  const car = createInitialCarState(track, {
    id: 'player',
    name: 'Player',
    isPlayer: true,
    gridSlot: 0,
  });

  const neutral: {
    throttle: number;
    brake: number;
    steer: number;
    drift: boolean;
    boost: boolean;
  } = {
    throttle: 0,
    brake: 0,
    steer: 0,
    drift: false,
    boost: false,
  };

  // Disabled returns manual input verbatim
  assert.deepEqual(computePlayerAutoAssistInput(car, track, neutral, false), neutral);

  // Enabled applies automatic throttle & keeps steering within bounds
  const autoOut = computePlayerAutoAssistInput(car, track, neutral, true);
  assert.ok(autoOut.throttle > 0.8, 'Auto assist should accelerate from standstill');
  assert.ok(Math.abs(autoOut.steer) <= 1);

  // Manual brake + steering override auto inputs immediately
  const manualOverride = {
    throttle: 0,
    brake: 1,
    steer: -0.9,
    drift: false,
    boost: false,
  };
  const overriddenOut = computePlayerAutoAssistInput(car, track, manualOverride, true);
  assert.equal(overriddenOut.throttle, 0, 'Manual brake must cut auto throttle');
  assert.equal(overriddenOut.brake, 1, 'Manual brake must apply immediately');
  assert.ok(overriddenOut.steer < -0.5, 'Manual steer should dominate auto steering');
});

test('sustained drift preserves forward speed and triggers mini-turbo boost on release', () => {
  const track = buildTrackData();
  const car = createInitialCarState(track, {
    id: 'player',
    name: 'Apex GT-R',
    isPlayer: true,
    gridSlot: 0,
  });

  // Accelerate up to cornering speed
  for (let i = 0; i < 90; i++) {
    stepCarPhysics(
      car,
      { throttle: 1, brake: 0, steer: 0, drift: false, boost: false },
      track,
      1 / 60,
      i * 16.67,
      3
    );
  }
  const entrySpeed = car.speed;
  assert.ok(entrySpeed > 22, 'Car should reach drift entry speed');

  // Hold drift + steer along wide sweep for ~0.55s (stays on asphalt)
  for (let i = 0; i < 33; i++) {
    stepCarPhysics(
      car,
      { throttle: 1, brake: 0, steer: 0.24, drift: true, boost: false },
      track,
      1 / 60,
      1500 + i * 16.67,
      3
    );
  }
  assert.ok(car.driftSlip > 0.4, 'Drift slip should build up while drifting');
  assert.ok(car.driftDuration >= 0.45, 'Drift duration should reach mini-turbo threshold');
  assert.ok(car.speed > entrySpeed * 0.85, 'Drift should preserve forward momentum');

  // Release drift on throttle to trigger mini-turbo exit boost
  const exitResult = stepCarPhysics(
    car,
    { throttle: 1, brake: 0, steer: 0, drift: false, boost: false },
    track,
    1 / 60,
    2200,
    3
  );
  assert.equal(
    exitResult.triggeredDriftBoost,
    true,
    'Releasing sustained drift triggers Drift Turbo'
  );
  assert.ok(car.driftBoostTimer > 0.5, 'Drift boost timer should activate on release');
  assert.equal(car.isBoosting, true, 'Car should be boosting during Drift Turbo');
});
