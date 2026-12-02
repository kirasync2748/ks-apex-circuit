export type GameState = 'title' | 'playing' | 'paused' | 'celebrating' | 'gameover';

export type CameraMode = 'chase' | 'cockpit' | 'hood' | 'broadcast';

export type LevelId = 'coastal' | 'alpine' | 'twilight' | 'canyon' | 'sakura';

export type GameMode = 'race' | 'time_trial' | 'drift_attack';

export type CarBodyStyle = 'gt3' | 'prototype' | 'muscle' | 'hypercar' | 'formula';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface TrackSample {
  index: number;
  t: number;
  distance: number;
  point: Vec3;
  tangent: Vec3;
  right: Vec3;
  curvature: number;
}

export interface ClosestTrackResult {
  sampleIndex: number;
  t: number;
  point: Vec3;
  tangent: Vec3;
  right: Vec3;
  lateralOffset: number;
  curvature: number;
}

export interface CarInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (right) .. +1 (left)
  drift: boolean;
  boost: boolean;
}

export interface CarHandlingProfile {
  topSpeedMult: number;
  accelMult: number;
  gripMult: number;
  driftBonusMult: number;
}

export interface PlayerCarSpec {
  id: string;
  name: string;
  category: string;
  primaryColor: number;
  accentColor: number;
  bodyStyle: CarBodyStyle;
  handling: CarHandlingProfile;
  statBars: {
    speed: number; // 1..10
    accel: number; // 1..10
    grip: number; // 1..10
  };
}

export interface RacerLivery {
  id: string;
  name: string;
  primaryColor: number;
  accentColor: number;
  number: string;
  bodyStyle: CarBodyStyle;
  aiSkill: number;
  aiLineBias: number;
}

export interface LevelEnvironmentTheme {
  biome: LevelId;
  skyTurbidity: number;
  skyRayleigh: number;
  sunElevationDeg: number;
  sunAzimuthDeg: number;
  fogColor: number;
  fogDensity: number;
  bgColor: number;
  hemiSkyColor: number;
  hemiGroundColor: number;
  hemiIntensity: number;
  keyLightColor: number;
  keyLightIntensity: number;
  rimLightColor: number;
  turfBaseHex: string;
  turfLightRgba: string;
  turfDarkRgba: string;
  foliageHue: number;
  foliageSat: number;
  foliageLight: number;
  rockHue: number;
  rockSat: number;
  rockLight: number;
  hasNightLights: boolean;
  hasSnowPeaks: boolean;
  hasCanyonMesas?: boolean;
  hasSakuraArches?: boolean;
}

export interface LevelConfig {
  id: LevelId;
  levelNumber: number;
  name: string;
  subtitle: string;
  difficultyLabel: string;
  laps: number;
  aiSpeedScale: number;
  scoreMultiplier: number;
  controlPoints: Vec3[];
  theme: LevelEnvironmentTheme;
  lapDesign?: {
    tag: string;
    badgeColor: string;
    finishArchType:
      'coastal_fia' | 'alpine_timber' | 'cyber_neon' | 'canyon_stone' | 'sakura_torii';
  };
}

export interface LevelBestRecord {
  bestScore: number;
  bestLapMs: number | null;
  bestPosition: number | null;
}

export interface CarState {
  id: string;
  name: string;
  isPlayer: boolean;
  x: number;
  y: number;
  z: number;
  heading: number; // radians, 0 = -Z forward, +CCW (left turn increases heading)
  vx: number;
  vz: number;
  speed: number; // signed forward speed m/s
  lateralSpeed: number;
  steerAngle: number; // visual wheel angle rad
  driftSlip: number; // 0..1 intensity
  driftDuration: number; // seconds sustained in current drift
  driftBoostTimer: number; // remaining drift mini-turbo exit boost seconds
  boostEnergy: number; // 0..100
  isBoosting: boolean;
  inSlipstream: boolean;
  onCurb: boolean;
  isOffTrack: boolean;
  rpm: number; // 1000..8500
  gear: number; // 1..6
  trackT: number;
  sampleIndex: number;
  lap: number; // 1..totalLaps
  passedHalfway: boolean;
  finished: boolean;
  finishTimeMs: number;
  lapStartTimeMs: number;
  bestLapMs: number | null;
  totalProgress: number; // lap + trackT for ranking
  wrongWay: boolean;
  topSpeedKmh: number;
  hitFlashTimer: number;
}

export interface ScoreFeedEvent {
  label: string;
  points: number;
}

export interface HudSnapshot {
  levelNumber: number;
  levelName: string;
  gameMode: GameMode;
  position: number;
  totalRacers: number;
  lap: number;
  totalLaps: number;
  raceTimeMs: number;
  currentLapMs: number;
  bestLapMs: number | null;
  score: number;
  scoreMultiplier: number;
  overtakes: number;
  speedKmh: number;
  gear: number;
  rpmNormalized: number;
  boostEnergy: number;
  isBoosting: boolean;
  isDrifting: boolean;
  isDriftBoostActive: boolean;
  inSlipstream: boolean;
  wrongWay: boolean;
  throttleInput: number;
  brakeInput: number;
  steerInput: number;
  driftInput: boolean;
  boostInput: boolean;
  countdownText: string;
  cameraMode: CameraMode;
  muted: boolean;
  autoDrive: boolean;
  gamepadName: string | null;
  scorePopup: ScoreFeedEvent | null;
  minimapPoints: { x: number; z: number }[];
  racerMarkers: { x: number; z: number; isPlayer: boolean; color: string }[];
  standings: {
    position: number;
    name: string;
    color: string;
    isPlayer: boolean;
    gapText: string;
  }[];
}

export interface RaceResults {
  levelId: LevelId;
  levelNumber: number;
  levelName: string;
  gameMode: GameMode;
  carName: string;
  hasNextLevel: boolean;
  position: number;
  totalRacers: number;
  totalTimeMs: number;
  bestLapMs: number | null;
  topSpeedKmh: number;
  score: number;
  bestScore: number;
  isNewBestScore: boolean;
  overtakes: number;
  driftScore: number;
  lapDesignTag?: string;
  standings: { name: string; position: number; isPlayer: boolean; timeMs: number }[];
}
