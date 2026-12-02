import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import * as xb from 'xrblocks';
import {
  COUNTDOWN_SECONDS,
  GAME_MODES,
  PLAYER_CARS,
  RACE_LEVELS,
  RACER_LIVERIES,
} from '../constants';
import type {
  CameraMode,
  CarInput,
  CarState,
  GameMode,
  GameState,
  HudSnapshot,
  LevelConfig,
  LevelId,
  RaceResults,
  RacerLivery,
} from '../types';
import { RaceAudioEngine } from './audio';
import {
  createCarMesh,
  createSharedCarAssets,
  type CarMeshRig,
  type SharedCarAssets,
} from './carBuilder';
import {
  computeAIDriverInput,
  computePlayerAutoAssistInput,
  createInitialCarState,
  resolveCarCollisions,
  stepCarPhysics,
  updateSlipstreamStates,
} from './carPhysics';
import { HardwareGamepadPoller } from './gamepad';
import { RaceHudController } from './hud';
import { ParticlePool } from './particles';
import {
  computeFinalRaceScore,
  createScoreTracker,
  getScaledLiveScore,
  loadLevelRecords,
  saveLevelRecord,
  triggerScorePopup,
  type ScoreTrackerState,
  updateScoreTracker,
} from './scoring';
import { createProceduralTextures, type ProceduralTextures } from './textures';
import { buildTrackEnvironment, type TrackEnvironment } from './trackBuilder';
import { buildTrackData, computeForwardFromHeading, type TrackData } from './trackMath';

const _desiredCamPos = new THREE.Vector3();
const _desiredCamLook = new THREE.Vector3();
const _currentCamLook = new THREE.Vector3();
const _cockpitWorldEye = new THREE.Vector3();
const _cockpitWorldLook = new THREE.Vector3();
const _xrRigTarget = new THREE.Vector3();

export class RaceGameScript extends xb.Script {
  private readonly isSoftwareGl: boolean;
  private readonly isMobileDevice: boolean;
  private currentLevel: LevelConfig = RACE_LEVELS[0];
  private selectedCarId: string = PLAYER_CARS[0].id;
  private selectedMode: GameMode = 'race';
  private activeLiveries: RacerLivery[] = [];

  private track!: TrackData;
  private textures: ProceduralTextures | null = null;
  private trackEnv: TrackEnvironment | null = null;
  private sharedCarAssets!: SharedCarAssets;
  private particles!: ParticlePool;
  private audio = new RaceAudioEngine();
  private hud!: RaceHudController;
  private gamepadPoller = new HardwareGamepadPoller();

  private cars: CarState[] = [];
  private carMeshes: CarMeshRig[] = [];
  private wheelSpinAngles: number[] = [];

  private gameState: GameState = 'title';
  private cameraMode: CameraMode = 'chase';
  private autoDrive = false;
  private countdownTimer = COUNTDOWN_SECONDS;
  private lastCountdownStep = COUNTDOWN_SECONDS + 1;
  private goBannerTimer = 0;
  private raceTimeMs = 0;
  private titleFlyTime = 0;
  private cameraTrauma = 0;
  private currentFov = 64;
  private cameraInitialized = false;
  private hudUpdateAccum = 0;
  private scoreTracker: ScoreTrackerState = createScoreTracker(1);
  private connectedGamepadName: string | null = null;
  private celebrationTimer = 0;
  private fireworkTimer = 0;
  private celebrationPos = 1;
  private pendingResults: RaceResults | null = null;

  private keysHeld = new Set<string>();
  private smoothedKeySteer = 0;
  private touchState = {
    left: false,
    right: false,
    gas: false,
    brake: false,
    boost: false,
    drift: false,
  };
  private analogTouchSteer: number | null = null;
  private lastPlayerInput: CarInput = {
    throttle: 0,
    brake: 0,
    steer: 0,
    drift: false,
    boost: false,
  };

  private hemiLight!: THREE.HemisphereLight;
  private keyLight!: THREE.DirectionalLight;
  private rimLight!: THREE.DirectionalLight;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private xrHudCard: xb.UICard | null = null;
  private xrHudText: xb.UIText | null = null;
  private isInXR = false;
  private minimapPoints: { x: number; z: number }[] = [];

  private readonly onKeyDownHandler = (e: KeyboardEvent) => this.handleKeyDown(e);
  private readonly onKeyUpHandler = (e: KeyboardEvent) => this.handleKeyUp(e);
  private readonly onWindowBlurHandler = () => {
    this.keysHeld.clear();
    this.smoothedKeySteer = 0;
    this.clearTouchState();
  };
  private readonly onVisibilityChangeHandler = () => {
    if (document.hidden) {
      this.keysHeld.clear();
      this.smoothedKeySteer = 0;
      this.clearTouchState();
    }
  };
  private readonly onGamepadChangeHandler = () => {
    const poll = this.gamepadPoller.poll();
    this.connectedGamepadName = poll.connectedName;
    this.hud?.setGamepadConnected(this.connectedGamepadName);
  };

  constructor(isSoftwareGl: boolean, isMobileDevice: boolean = false) {
    super();
    this.isSoftwareGl = isSoftwareGl;
    this.isMobileDevice = isMobileDevice;
  }

  init() {
    const renderer = xb.core.renderer as THREE.WebGLRenderer;
    const scene = xb.core.scene;

    if (renderer instanceof THREE.WebGLRenderer) {
      const pmrem = new THREE.PMREMGenerator(renderer);
      this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
      scene.environment = this.envRT.texture;
      pmrem.dispose();
    }

    this.hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x4b5563, 1.0);
    this.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfff1d6, 2.45);
    this.keyLight.position.set(45, 70, 35);
    if (!this.isSoftwareGl) {
      this.keyLight.castShadow = true;
      const shadowSize = this.isMobileDevice ? 512 : 1024;
      this.keyLight.shadow.mapSize.set(shadowSize, shadowSize);
      this.keyLight.shadow.camera.near = 5;
      this.keyLight.shadow.camera.far = 210;
      const d = 42;
      this.keyLight.shadow.camera.left = -d;
      this.keyLight.shadow.camera.right = d;
      this.keyLight.shadow.camera.top = d;
      this.keyLight.shadow.camera.bottom = -d;
      this.keyLight.shadow.bias = -0.0005;
      this.keyLight.shadow.normalBias = 0.02;
    }
    this.add(this.keyLight);
    this.add(this.keyLight.target);

    this.rimLight = new THREE.DirectionalLight(0x93c5fd, 0.78);
    this.rimLight.position.set(-60, 28, -50);
    this.add(this.rimLight);

    this.particles = new ParticlePool();
    this.add(this.particles.mesh);

    this.xrHudText = new xb.UIText({
      text: 'P1 / 5  ·  LAP 1/2  ·  0 PTS\n0 KM/H  ·  GEAR 1',
      style: {
        fontSize: 21,
        fontWeight: 'bold',
        lineHeight: 1.35,
        textAlign: 'center',
        whiteSpace: 'pre-line',
      },
    });
    this.xrHudCard = new xb.UICard({
      size: { width: 0.48, height: 'auto' },
      style: { padding: 14, borderRadius: 16 },
      children: [this.xrHudText],
    });
    this.xrHudCard.add(
      new xb.FollowHead({ offset: new THREE.Vector3(0, 0.28, -1.1), smoothing: 0.14 }),
      new xb.FaceCamera({ mode: 'spherical', smoothing: 0.2 })
    );
    this.xrHudCard.visible = false;
    this.add(this.xrHudCard);

    this.hud = new RaceHudController({
      onSelectLevel: (levelId) => this.selectLevel(levelId),
      onSelectCar: (carId) => this.selectCar(carId),
      onSelectMode: (mode) => this.selectMode(mode),
      onCycleCamera: () => this.cycleCameraMode(),
      onToggleAutoDrive: () => this.toggleAutoDrive(),
      onStartRace: () => this.startNewRace(true),
      onNextLevel: () => this.advanceToNextLevel(),
      onResume: () => this.resumeRace(),
      onPause: () => this.pauseRace(),
      onRestart: () => this.startNewRace(true),
      onBackToTitle: () => this.returnToTitle(),
      onToggleMute: () => this.toggleMute(),
      onEnterXR: () => {
        void xb.core.webXRSessionManager?.startSession();
      },
      onTouchInput: (action, active) => {
        this.audio.unlock();
        this.touchState[action] = active;
      },
      onAnalogSteer: (steer) => {
        this.audio.unlock();
        this.analogTouchSteer = steer;
      },
      onSkipCelebration: () => this.completeCelebration(),
    });

    const checkXrSupport = async () => {
      try {
        const supported =
          typeof navigator !== 'undefined' &&
          'xr' in navigator &&
          navigator.xr !== undefined &&
          (await navigator.xr.isSessionSupported('immersive-vr'));
        this.hud.setXRSupported(supported);
      } catch {
        this.hud.setXRSupported(false);
      }
    };
    void checkXrSupport();

    // Parse URL parameters (?level=, ?car=, ?mode=, ?cam=, ?autostart=1)
    const params = new URLSearchParams(window.location.search);
    const paramLevel = params.get('level') as LevelId | null;
    const initialLevel = RACE_LEVELS.some((l) => l.id === paramLevel)
      ? (paramLevel as LevelId)
      : RACE_LEVELS[0].id;

    const paramCar = params.get('car');
    if (paramCar && PLAYER_CARS.some((c) => c.id === paramCar)) {
      this.selectedCarId = paramCar;
    }

    const paramMode = params.get('mode') as GameMode | null;
    if (paramMode && GAME_MODES.some((m) => m.id === paramMode)) {
      this.selectedMode = paramMode;
    }

    const paramCam = params.get('cam') as CameraMode | null;
    if (
      paramCam === 'chase' ||
      paramCam === 'cockpit' ||
      paramCam === 'hood' ||
      paramCam === 'broadcast'
    ) {
      this.cameraMode = paramCam;
    }

    this.loadLevelWorld(initialLevel);

    window.addEventListener('keydown', this.onKeyDownHandler);
    window.addEventListener('keyup', this.onKeyUpHandler);
    window.addEventListener('blur', this.onWindowBlurHandler);
    document.addEventListener('visibilitychange', this.onVisibilityChangeHandler);
    window.addEventListener('gamepadconnected', this.onGamepadChangeHandler);
    window.addEventListener('gamepaddisconnected', this.onGamepadChangeHandler);

    if (params.get('autostart') === '1') {
      this.startNewRace(false);
    } else {
      this.setState('title');
      this.updateTitleCamera(0.016);
    }
  }

  private getSelectedCarSpec() {
    return PLAYER_CARS.find((c) => c.id === this.selectedCarId) ?? PLAYER_CARS[0];
  }

  private getSelectedModeConfig() {
    return GAME_MODES.find((m) => m.id === this.selectedMode) ?? GAME_MODES[0];
  }

  private getEffectiveScoreMultiplier(): number {
    return this.currentLevel.scoreMultiplier * this.getSelectedModeConfig().scoreMultiplier;
  }

  private syncGarageHud() {
    this.hud.setGarageSelection({
      levelId: this.currentLevel.id,
      carId: this.selectedCarId,
      mode: this.selectedMode,
      cameraMode: this.cameraMode,
      records: loadLevelRecords(),
    });
  }

  private loadLevelWorld(levelId: LevelId) {
    const level = RACE_LEVELS.find((l) => l.id === levelId) ?? RACE_LEVELS[0];
    this.currentLevel = level;

    const renderer = xb.core.renderer as THREE.WebGLRenderer;
    const scene = xb.core.scene;
    const maxAniso =
      renderer instanceof THREE.WebGLRenderer ? renderer.capabilities.getMaxAnisotropy() : 4;

    if (this.trackEnv) {
      this.trackEnv.group.removeFromParent();
      this.trackEnv.dispose();
      this.trackEnv = null;
    }
    if (this.textures) {
      this.textures.dispose();
      this.textures = null;
    }

    const theme = level.theme;
    scene.background = new THREE.Color(theme.bgColor);
    scene.fog = new THREE.FogExp2(theme.fogColor, theme.fogDensity);
    this.hemiLight.color.setHex(theme.hemiSkyColor);
    this.hemiLight.groundColor.setHex(theme.hemiGroundColor);
    this.hemiLight.intensity = theme.hemiIntensity;
    this.keyLight.color.setHex(theme.keyLightColor);
    this.keyLight.intensity = theme.keyLightIntensity;
    this.rimLight.color.setHex(theme.rimLightColor);

    this.track = buildTrackData(level.controlPoints);
    this.textures = createProceduralTextures(theme, maxAniso);
    this.trackEnv = buildTrackEnvironment(this.track, this.textures, level, this.isSoftwareGl);
    this.add(this.trackEnv.group);

    if (!this.sharedCarAssets) {
      this.sharedCarAssets = createSharedCarAssets(this.textures.contactShadowMap);
    }

    this.minimapPoints = this.track.samples
      .filter((_, i) => i % 6 === 0)
      .map((s) => ({ x: s.point.x, z: s.point.z }));

    this.spawnGridCars();
    this.cameraInitialized = false;
    this.syncGarageHud();
    this.pushHudSnapshot();
  }

  private selectLevel(levelId: LevelId) {
    if (this.currentLevel.id === levelId) return;
    this.loadLevelWorld(levelId);
    if (this.gameState === 'title') {
      this.updateTitleCamera(0.016);
    }
  }

  private selectCar(carId: string) {
    if (this.selectedCarId === carId || !PLAYER_CARS.some((c) => c.id === carId)) return;
    this.selectedCarId = carId;
    this.spawnGridCars();
    this.syncGarageHud();
    this.pushHudSnapshot();
  }

  private selectMode(mode: GameMode) {
    if (this.selectedMode === mode || !GAME_MODES.some((m) => m.id === mode)) return;
    this.selectedMode = mode;
    this.spawnGridCars();
    this.syncGarageHud();
    this.pushHudSnapshot();
  }

  private advanceToNextLevel() {
    const idx = RACE_LEVELS.findIndex((l) => l.id === this.currentLevel.id);
    const next = RACE_LEVELS[(idx + 1) % RACE_LEVELS.length];
    this.loadLevelWorld(next.id);
    this.startNewRace(true);
  }

  onXRSessionStarted() {
    this.isInXR = true;
    if (this.xrHudCard) this.xrHudCard.visible = true;
    if (this.gameState === 'title') {
      this.startNewRace(true);
    }
  }

  onXRSessionEnded() {
    this.isInXR = false;
    if (this.xrHudCard) this.xrHudCard.visible = false;
    xb.core.user.position.set(0, 0, 0);
  }

  private spawnGridCars() {
    for (const rig of this.carMeshes) {
      rig.root.removeFromParent();
      rig.dispose();
    }
    this.cars = [];
    this.carMeshes = [];
    this.wheelSpinAngles = [];

    const playerSpec = this.getSelectedCarSpec();
    const modeConfig = this.getSelectedModeConfig();
    const playerLivery: RacerLivery = {
      id: 'player',
      name: `${playerSpec.name} (You)`,
      primaryColor: playerSpec.primaryColor,
      accentColor: playerSpec.accentColor,
      number: '01',
      bodyStyle: playerSpec.bodyStyle,
      aiSkill: 1.0,
      aiLineBias: 0,
    };

    const bots = RACER_LIVERIES.slice(1, 1 + modeConfig.botCount);
    this.activeLiveries = [playerLivery, ...bots];

    this.activeLiveries.forEach((livery, idx) => {
      const state = createInitialCarState(this.track, {
        id: livery.id,
        name: livery.name,
        isPlayer: idx === 0,
        gridSlot: idx,
      });
      const rig = createCarMesh(this.sharedCarAssets, livery, !this.isSoftwareGl, idx === 0);
      this.add(rig.root);
      this.cars.push(state);
      this.carMeshes.push(rig);
      this.wheelSpinAngles.push(0);
    });

    this.syncCarVisuals(0);
  }

  private setState(next: GameState) {
    this.gameState = next;
    this.hud.setState(next);
    if (next !== 'playing') {
      this.audio.silenceLoops();
      this.keysHeld.clear();
      this.smoothedKeySteer = 0;
      this.clearTouchState();
      this.carMeshes[0]?.setCockpitView(false);
    }
  }

  private clearTouchState() {
    this.touchState.left = false;
    this.touchState.right = false;
    this.touchState.gas = false;
    this.touchState.brake = false;
    this.touchState.boost = false;
    this.touchState.drift = false;
    this.analogTouchSteer = null;
  }

  private tryLockLandscape() {
    try {
      const orientation = screen?.orientation as unknown as {
        lock?: (mode: string) => Promise<void>;
      };
      orientation?.lock?.('landscape')?.catch(() => {});
    } catch {
      // Orientation lock is only permitted in fullscreen/installed contexts
    }
  }

  private startNewRace(fromUserGesture = true) {
    if (fromUserGesture) {
      this.audio.unlock();
      this.tryLockLandscape();
    }
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    this.spawnGridCars();
    this.countdownTimer = COUNTDOWN_SECONDS;
    this.lastCountdownStep = COUNTDOWN_SECONDS + 1;
    this.goBannerTimer = 0;
    this.celebrationTimer = 0;
    this.fireworkTimer = 0;
    this.pendingResults = null;
    this.raceTimeMs = 0;
    this.cameraTrauma = 0;
    this.cameraInitialized = false;
    this.smoothedKeySteer = 0;
    this.scoreTracker = createScoreTracker(1);
    this.lastPlayerInput = { throttle: 0, brake: 0, steer: 0, drift: false, boost: false };
    this.updateGantryLights(COUNTDOWN_SECONDS);
    this.setState('playing');
    this.syncCarVisuals(0);
    this.pushHudSnapshot();
  }

  private pauseRace() {
    if (this.gameState !== 'playing') return;
    document.exitPointerLock?.();
    this.setState('paused');
  }

  private resumeRace() {
    if (this.gameState !== 'paused') return;
    this.audio.unlock();
    this.setState('playing');
  }

  private returnToTitle() {
    this.spawnGridCars();
    this.countdownTimer = COUNTDOWN_SECONDS;
    this.updateGantryLights(-1);
    this.cameraInitialized = false;
    this.syncGarageHud();
    this.setState('title');
  }

  private toggleMute() {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.isMuted());
    this.pushHudSnapshot();
  }

  private cycleCameraMode() {
    const order: CameraMode[] = ['chase', 'cockpit', 'hood', 'broadcast'];
    const nextIdx = (order.indexOf(this.cameraMode) + 1) % order.length;
    this.cameraMode = order[nextIdx];
    this.cameraInitialized = false;
    if (this.gameState === 'title') {
      this.syncGarageHud();
    } else if (this.gameState === 'playing') {
      const labels: Record<CameraMode, string> = {
        chase: 'CHASE CAM',
        cockpit: '1ST PERSON COCKPIT',
        hood: 'HOOD CAM',
        broadcast: 'WIDE CAM',
      };
      triggerScorePopup(this.scoreTracker, labels[this.cameraMode], 0);
    }
    this.syncCarVisuals(0);
    this.pushHudSnapshot();
  }

  private toggleAutoDrive() {
    this.autoDrive = !this.autoDrive;
    if (this.gameState === 'playing') {
      triggerScorePopup(this.scoreTracker, this.autoDrive ? 'AUTO ASSIST ON' : 'MANUAL CONTROL', 0);
    }
    this.pushHudSnapshot();
  }

  private toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  }

  private handleKeyDown(e: KeyboardEvent) {
    const code = e.code;

    if (code === 'KeyF') {
      e.preventDefault();
      this.toggleFullscreen();
      return;
    }

    if (this.gameState === 'celebrating') {
      if (code === 'Enter' || code === 'Space' || code === 'Escape') {
        e.preventDefault();
        this.completeCelebration();
      }
      return;
    }

    if (this.gameState === 'title') {
      if (code === 'Enter' || code === 'Space') {
        e.preventDefault();
        this.startNewRace(true);
      } else if (code === 'KeyC') {
        this.cycleCameraMode();
      } else if (code === 'KeyT') {
        this.toggleAutoDrive();
      }
      return;
    }

    if (code === 'Escape' || code === 'KeyP') {
      e.preventDefault();
      if (this.gameState === 'playing') this.pauseRace();
      else if (this.gameState === 'paused') this.resumeRace();
      return;
    }

    if (code === 'KeyM') {
      this.toggleMute();
      return;
    }

    if (code === 'KeyT' && this.gameState === 'playing') {
      this.toggleAutoDrive();
      return;
    }

    if (code === 'KeyC' && this.gameState === 'playing') {
      this.cycleCameraMode();
      return;
    }

    if (this.gameState === 'playing') {
      this.audio.unlock();
      if (
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight' ||
        code === 'Space'
      ) {
        e.preventDefault();
      }
      this.keysHeld.add(code);
    }
  }

  private handleKeyUp(e: KeyboardEvent) {
    this.keysHeld.delete(e.code);
  }

  private readPlayerInput(gamepadInput: CarInput, dt: number): CarInput {
    let throttle =
      this.keysHeld.has('KeyW') || this.keysHeld.has('ArrowUp') || this.touchState.gas ? 1 : 0;
    let brake =
      this.keysHeld.has('KeyS') || this.keysHeld.has('ArrowDown') || this.touchState.brake ? 1 : 0;

    // Smooth progressive digital keyboard steering so taps steer cleanly instead of snapping full-lock
    let rawKeySteer = 0;
    if (this.keysHeld.has('KeyA') || this.keysHeld.has('ArrowLeft') || this.touchState.left) {
      rawKeySteer += 1;
    }
    if (this.keysHeld.has('KeyD') || this.keysHeld.has('ArrowRight') || this.touchState.right) {
      rawKeySteer -= 1;
    }

    if (rawKeySteer !== 0) {
      const reversing =
        Math.sign(this.smoothedKeySteer) !== 0 && Math.sign(this.smoothedKeySteer) !== rawKeySteer;
      const rampRate = reversing ? 14.0 : 7.2;
      const step = rampRate * dt;
      if (this.smoothedKeySteer < rawKeySteer) {
        this.smoothedKeySteer = Math.min(rawKeySteer, this.smoothedKeySteer + step);
      } else {
        this.smoothedKeySteer = Math.max(rawKeySteer, this.smoothedKeySteer - step);
      }
    } else {
      const returnStep = 14.5 * dt;
      if (Math.abs(this.smoothedKeySteer) <= returnStep) {
        this.smoothedKeySteer = 0;
      } else {
        this.smoothedKeySteer -= Math.sign(this.smoothedKeySteer) * returnStep;
      }
    }

    let steer = this.smoothedKeySteer;
    if (this.analogTouchSteer !== null) {
      steer = this.analogTouchSteer;
    }

    throttle = Math.max(throttle, gamepadInput.throttle);
    brake = Math.max(brake, gamepadInput.brake);
    if (Math.abs(gamepadInput.steer) > Math.abs(steer)) {
      steer = gamepadInput.steer;
    }

    let boost =
      this.keysHeld.has('ShiftLeft') ||
      this.keysHeld.has('ShiftRight') ||
      this.touchState.boost ||
      gamepadInput.boost;
    const drift = this.keysHeld.has('Space') || this.touchState.drift || gamepadInput.drift;

    if (this.isInXR) {
      for (const ctrl of xb.core.input.controllers) {
        const gp = (ctrl as unknown as { gamepad?: Gamepad }).gamepad;
        if (gp) {
          if (Math.abs(gp.axes[2] ?? 0) > 0.15) {
            steer = -(gp.axes[2] ?? 0);
          } else if (Math.abs(gp.axes[0] ?? 0) > 0.15) {
            steer = -(gp.axes[0] ?? 0);
          }
          if (gp.buttons[0]?.value > 0.1) {
            throttle = Math.max(throttle, gp.buttons[0].value);
          }
          if (gp.buttons[1]?.pressed) {
            brake = 1;
          }
          if (gp.buttons[4]?.pressed || gp.buttons[5]?.pressed) {
            boost = true;
          }
        }
      }
    }

    return {
      throttle,
      brake,
      steer,
      drift,
      boost,
    };
  }

  private updateGantryLights(countdownRemaining: number) {
    if (!this.trackEnv) return;
    const lights = this.trackEnv.gantryLights;
    if (countdownRemaining < 0) {
      for (const m of lights) {
        m.emissive.setHex(0x000000);
        m.emissiveIntensity = 0;
      }
      return;
    }
    if (countdownRemaining === 0) {
      for (const m of lights) {
        m.emissive.setHex(0x22c55e);
        m.emissiveIntensity = 2.6;
      }
      return;
    }
    const litCount = Math.min(5, Math.max(1, 5 - Math.floor(countdownRemaining)));
    lights.forEach((m, idx) => {
      if (idx < litCount) {
        m.emissive.setHex(0xef4444);
        m.emissiveIntensity = 2.4;
      } else {
        m.emissive.setHex(0x000000);
        m.emissiveIntensity = 0;
      }
    });
  }

  update() {
    const rawDt = xb.getDeltaTime();
    const dt = Math.max(0.001, Math.min(rawDt > 0 ? rawDt : 0.016, 0.2));

    const gpPoll = this.gamepadPoller.poll();
    if (gpPoll.connectedName !== this.connectedGamepadName) {
      this.connectedGamepadName = gpPoll.connectedName;
      this.hud.setGamepadConnected(this.connectedGamepadName);
    }

    if (gpPoll.startPressed) {
      if (this.gameState === 'title' || this.gameState === 'gameover') {
        this.startNewRace(true);
        return;
      } else if (this.gameState === 'celebrating') {
        this.completeCelebration();
        return;
      } else if (this.gameState === 'playing') {
        this.pauseRace();
        return;
      } else if (this.gameState === 'paused') {
        this.resumeRace();
        return;
      }
    }
    if (gpPoll.cameraPressed && this.gameState === 'playing') {
      this.cycleCameraMode();
    }

    if (this.gameState === 'title') {
      this.titleFlyTime += dt;
      this.trackEnv?.updateCrowd?.(performance.now() * 0.001, false);
      this.updateTitleCamera(dt);
      return;
    }

    if (this.gameState === 'celebrating') {
      this.updateCelebrating(dt);
      return;
    }

    if (this.gameState !== 'playing') {
      return;
    }

    const playerCar = this.cars[0];
    const nearGrandstandDist = playerCar ? Math.hypot(playerCar.x - 19.2, playerCar.z + 14) : 999;
    const isGalleryCheering = this.countdownTimer === 0 && nearGrandstandDist < 36;
    this.trackEnv?.updateCrowd?.(performance.now() * 0.001, isGalleryCheering);

    if (this.countdownTimer > 0) {
      this.countdownTimer = Math.max(0, this.countdownTimer - dt);
      const ceilStep = Math.ceil(this.countdownTimer);
      if (ceilStep < this.lastCountdownStep && ceilStep >= 1) {
        this.lastCountdownStep = ceilStep;
        this.audio.playCountdownBeep(false);
      }
      this.updateGantryLights(this.countdownTimer);
      if (this.countdownTimer === 0) {
        this.goBannerTimer = 1.1;
        this.updateGantryLights(0);
        this.audio.playCountdownBeep(true);
      }
      this.updateFollowCamera(dt, { throttle: 0, brake: 0, steer: 0, drift: false, boost: false });
      this.pushHudSnapshot();
      return;
    }

    if (this.goBannerTimer > 0) {
      this.goBannerTimer = Math.max(0, this.goBannerTimer - dt);
      if (this.goBannerTimer === 0) {
        this.updateGantryLights(-1);
      }
    }

    const rawInput = this.readPlayerInput(gpPoll.input, dt);
    const playerInput = computePlayerAutoAssistInput(
      playerCar,
      this.track,
      rawInput,
      this.autoDrive
    );
    this.lastPlayerInput = playerInput;
    const playerSpec = this.getSelectedCarSpec();
    const modeConfig = this.getSelectedModeConfig();
    const subSteps = Math.max(1, Math.ceil(dt / 0.033));
    const subDt = dt / subSteps;

    let playerCompletedLap = false;
    let playerHitWall = false;

    for (let step = 0; step < subSteps; step++) {
      this.raceTimeMs += subDt * 1000;
      updateSlipstreamStates(this.cars);

      for (let i = 0; i < this.cars.length; i++) {
        const car = this.cars[i];
        const livery = this.activeLiveries[i] ?? RACER_LIVERIES[0];
        const input = car.isPlayer
          ? playerInput
          : computeAIDriverInput(
              car,
              this.cars,
              this.track,
              livery.aiSkill,
              livery.aiLineBias,
              this.currentLevel.aiSpeedScale
            );

        const { completedLap, hitWall, triggeredDriftBoost } = stepCarPhysics(
          car,
          input,
          this.track,
          subDt,
          this.raceTimeMs,
          this.currentLevel.laps,
          car.isPlayer ? playerSpec.handling : undefined,
          car.isPlayer ? modeConfig.driftChargeScale : 1.0
        );

        if (car.isPlayer) {
          if (triggeredDriftBoost) {
            const boostPts = Math.round(120 * this.getEffectiveScoreMultiplier());
            this.scoreTracker.rawPoints += 120;
            triggerScorePopup(this.scoreTracker, 'DRIFT TURBO!', boostPts);
            this.audio.playExhaustPop();
          }
          if (hitWall) playerHitWall = true;
          if (hitWall && Math.abs(car.speed) > 12) {
            this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.24);
            this.audio.playImpact(0.55);
          }
          if (completedLap) {
            playerCompletedLap = true;
            this.audio.playLapChime();
          }
          if (car.finished) {
            this.startCelebration();
            return;
          }
        }
      }

      if (resolveCarCollisions(this.cars)) {
        this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.32);
        this.audio.playImpact(0.85);
      }
    }

    const sorted = this.getSortedStandings();
    const playerPosition = sorted.findIndex((c) => c.isPlayer) + 1;
    const scoreMult = this.getEffectiveScoreMultiplier();
    const driftBonusMult =
      playerSpec.handling.driftBonusMult * (this.selectedMode === 'drift_attack' ? 2.0 : 1.0);

    updateScoreTracker(this.scoreTracker, {
      dt,
      raceTimeMs: this.raceTimeMs,
      speedKmh: Math.abs(playerCar.speed) * 3.6,
      isDrifting: playerCar.driftSlip > 0.25,
      isOffTrack: playerCar.isOffTrack,
      inSlipstream: playerCar.inSlipstream,
      wrongWay: playerCar.wrongWay,
      currentPosition: playerPosition,
      completedLap: playerCompletedLap,
      hitWall: playerHitWall,
      scoreMultiplier: scoreMult,
      driftBonusMult,
    });

    for (let i = 0; i < this.cars.length; i++) {
      this.emitCarParticles(this.cars[i], dt);
    }

    this.syncCarVisuals(dt, playerInput);
    this.particles.update(dt);

    this.audio.updateVehicleAudio(
      playerCar.rpm,
      playerCar.speed,
      playerCar.driftSlip,
      playerCar.isBoosting,
      playerCar.onCurb,
      nearGrandstandDist,
      playerInput.throttle,
      false
    );

    if (!this.isSoftwareGl) {
      this.keyLight.position.set(playerCar.x + 45, playerCar.y + 70, playerCar.z + 35);
      this.keyLight.target.position.set(playerCar.x, playerCar.y, playerCar.z);
    }

    if (this.isInXR) {
      const fwd = computeForwardFromHeading(playerCar.heading);
      _xrRigTarget.set(playerCar.x - fwd.x * 4.4, playerCar.y + 1.35, playerCar.z - fwd.z * 4.4);
      xb.core.user.position.lerp(_xrRigTarget, 1 - Math.exp(-8 * dt));
      xb.core.user.rotation.y = playerCar.heading;
    } else {
      this.updateFollowCamera(dt, playerInput);
    }

    this.hudUpdateAccum += dt;
    if (this.hudUpdateAccum >= 0.06) {
      this.hudUpdateAccum = 0;
      this.pushHudSnapshot();
    }
  }

  private emitCarParticles(car: CarState, dt: number) {
    if (car.driftSlip > 0.25 && Math.abs(car.speed) > 12 && Math.random() < dt * 45) {
      const fwd = computeForwardFromHeading(car.heading);
      const rx = -fwd.z;
      const rz = fwd.x;
      const emitSparks = car.driftSlip > 0.42 && Math.abs(car.speed) > 14;
      for (const side of [-0.94, 0.94]) {
        const wx = car.x - fwd.x * 1.32 + rx * side;
        const wy = car.y + 0.14;
        const wz = car.z - fwd.z * 1.32 + rz * side;
        this.particles.emit(
          wx,
          wy,
          wz,
          (Math.random() - 0.5) * 1.2,
          0.6 + Math.random() * 0.7,
          (Math.random() - 0.5) * 1.2,
          0xdbeafe,
          0.5,
          0.55,
          1.6
        );
        if (emitSparks) {
          this.particles.emit(
            wx,
            wy + 0.04,
            wz,
            -fwd.x * 4.5 + (Math.random() - 0.5) * 2.2,
            1.4 + Math.random() * 2.0,
            -fwd.z * 4.5 + (Math.random() - 0.5) * 2.2,
            Math.random() < 0.55 ? 0xfbbf24 : 0xf97316,
            0.28,
            0.26,
            0.04,
            -7.0
          );
        }
      }
    }

    if (car.isOffTrack && Math.abs(car.speed) > 11 && Math.random() < dt * 32) {
      const fwd = computeForwardFromHeading(car.heading);
      this.particles.emit(
        car.x - fwd.x * 1.4 + (Math.random() - 0.5) * 1.6,
        car.y + 0.12,
        car.z - fwd.z * 1.4 + (Math.random() - 0.5) * 1.6,
        (Math.random() - 0.5) * 1.4,
        0.5 + Math.random() * 0.6,
        (Math.random() - 0.5) * 1.4,
        0x857458,
        0.42,
        0.48,
        1.2
      );
    }

    if (car.isBoosting && Math.random() < dt * 55) {
      const fwd = computeForwardFromHeading(car.heading);
      this.particles.emit(
        car.x - fwd.x * 2.45,
        car.y + 0.3,
        car.z - fwd.z * 2.45,
        -fwd.x * 6 + (Math.random() - 0.5) * 1.1,
        0.35,
        -fwd.z * 6 + (Math.random() - 0.5) * 1.1,
        car.driftBoostTimer > 0 ? 0xf97316 : 0x38bdf8,
        0.24,
        0.48,
        0.06
      );
    }
  }

  private syncCarVisuals(dt: number, playerInput?: CarInput) {
    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      const rig = this.carMeshes[i];
      rig.root.position.set(car.x, car.y, car.z);
      rig.root.rotation.y = car.heading;

      const curbJiggle =
        car.onCurb && Math.abs(car.speed) > 12 ? Math.sin(this.raceTimeMs * 0.08) * 0.015 : 0;
      const targetRoll =
        -car.steerAngle * Math.min(1, Math.abs(car.speed) / 35) * 0.085 + curbJiggle;
      const targetPitch = car.isBoosting ? -0.025 : car.isPlayer && playerInput?.brake ? 0.028 : 0;
      const isCockpitSelf =
        i === 0 && this.cameraMode === 'cockpit' && this.gameState === 'playing';
      const targetDriftYaw =
        !isCockpitSelf && car.driftSlip > 0.14
          ? Math.sign(car.lateralSpeed || car.steerAngle || 1) * car.driftSlip * 0.12
          : 0;
      rig.bodyGroup.rotation.z +=
        (targetRoll - rig.bodyGroup.rotation.z) * Math.min(1, dt * 10 + 0.1);
      rig.bodyGroup.rotation.x +=
        (targetPitch - rig.bodyGroup.rotation.x) * Math.min(1, dt * 10 + 0.1);
      rig.bodyGroup.rotation.y +=
        (targetDriftYaw - rig.bodyGroup.rotation.y) * Math.min(1, dt * 10 + 0.1);

      rig.frontLeftSteer.rotation.y = car.steerAngle;
      rig.frontRightSteer.rotation.y = car.steerAngle;
      this.wheelSpinAngles[i] += (car.speed / 0.36) * dt;
      for (const w of rig.wheels) {
        w.rotation.x = -this.wheelSpinAngles[i];
      }

      // 1st-Person Cockpit visibility, steering wheel & RPM shift LEDs
      if (i === 0) {
        const isCockpit = this.cameraMode === 'cockpit' && this.gameState === 'playing';
        rig.setCockpitView(isCockpit);
        if (rig.cockpitWheel) {
          rig.cockpitWheel.rotation.z = car.steerAngle * 1.7;
        }
        if (rig.shiftLedMats.length > 0) {
          const rpmNorm = Math.min(1, car.rpm / 8400);
          rig.shiftLedMats.forEach((ledMat, ledIdx) => {
            const threshold = 0.45 + ledIdx * 0.11;
            if (rpmNorm >= threshold) {
              const color = ledIdx < 2 ? 0x22c55e : ledIdx < 4 ? 0xf59e0b : 0xef4444;
              ledMat.emissive.setHex(color);
              ledMat.emissiveIntensity = 2.6;
            } else {
              ledMat.emissive.setHex(0x000000);
              ledMat.emissiveIntensity = 0;
            }
          });
        }
      }

      const braking = car.isPlayer && playerInput ? playerInput.brake > 0.1 : car.speed < 20;
      rig.brakeLightMat.emissiveIntensity = braking ? 3.0 : 0.75;
      rig.rotorMat.emissiveIntensity = braking && Math.abs(car.speed) > 14 ? 1.6 : 0;

      rig.leftFlame.visible = car.isBoosting;
      rig.rightFlame.visible = car.isBoosting;
      if (car.isBoosting) {
        const flicker = 0.85 + Math.random() * 0.45;
        rig.leftFlame.scale.set(1, flicker, 1);
        rig.rightFlame.scale.set(1, flicker, 1);
      }

      if (car.hitFlashTimer > 0) {
        rig.paintMat.emissive.setHex(0xffffff);
        rig.paintMat.emissiveIntensity = 0.45;
      } else {
        rig.paintMat.emissive.setHex(0x000000);
        rig.paintMat.emissiveIntensity = 0;
      }
    }
  }

  private updateTitleCamera(dt: number) {
    const cam = xb.core.camera;
    const playerCar = this.cars[0];
    if (!playerCar) return;

    const orbitAngle = this.titleFlyTime * 0.22 - 0.55;
    const radius = 11.2;
    _desiredCamPos.set(
      playerCar.x + Math.sin(orbitAngle) * radius,
      playerCar.y + 3.8 + Math.sin(this.titleFlyTime * 0.4) * 0.45,
      playerCar.z + Math.cos(orbitAngle) * radius - 3.6
    );
    _desiredCamLook.set(playerCar.x, playerCar.y + 0.95, playerCar.z - 4.0);

    if (!this.cameraInitialized) {
      cam.position.copy(_desiredCamPos);
      _currentCamLook.copy(_desiredCamLook);
      this.cameraInitialized = true;
    } else {
      const alpha = 1 - Math.exp(-3.5 * dt);
      cam.position.lerp(_desiredCamPos, alpha);
      _currentCamLook.lerp(_desiredCamLook, alpha);
    }
    cam.lookAt(_currentCamLook);
  }

  private updateFollowCamera(dt: number, input: CarInput) {
    const cam = xb.core.camera;
    const car = this.cars[0];
    const rig = this.carMeshes[0];
    const fwd = computeForwardFromHeading(car.heading);
    const rx = -fwd.z;
    const rz = fwd.x;

    if (this.cameraMode === 'cockpit' && rig) {
      rig.root.updateMatrixWorld(true);
      _cockpitWorldEye.set(0, 1.14, 0.02);
      rig.bodyGroup.localToWorld(_cockpitWorldEye);

      _cockpitWorldLook.set(-input.steer * 1.45, 0.99, -22);
      rig.bodyGroup.localToWorld(_cockpitWorldLook);

      cam.position.copy(_cockpitWorldEye);
      _currentCamLook.copy(_cockpitWorldLook);
      cam.lookAt(_currentCamLook);
      this.cameraInitialized = true;

      if (this.cameraTrauma > 0) {
        const shake = this.cameraTrauma * this.cameraTrauma;
        cam.rotation.z += (Math.random() - 0.5) * shake * 0.04;
        cam.rotation.x += (Math.random() - 0.5) * shake * 0.03;
        this.cameraTrauma = Math.max(0, this.cameraTrauma - dt * 2.4);
      }

      const speedRatio = Math.min(1, Math.max(0, car.speed) / 58);
      const targetFov = 74 + speedRatio * 9 + (car.isBoosting ? 6 : 0);
      this.currentFov += (targetFov - this.currentFov) * (1 - Math.exp(-8 * dt));
      if (Math.abs(cam.fov - this.currentFov) > 0.05) {
        cam.fov = this.currentFov;
        cam.updateProjectionMatrix();
      }
      return;
    }

    let distBack = 7.2;
    let heightUp = 2.75;
    let lookAhead = 12.0;
    let lookUp = 1.05;
    let posLambda = 11.0;

    if (this.cameraMode === 'hood') {
      distBack = -0.35;
      heightUp = 1.28;
      lookAhead = 18.0;
      lookUp = 1.0;
      posLambda = 35.0;
    } else if (this.cameraMode === 'broadcast') {
      distBack = 12.5;
      heightUp = 5.4;
      lookAhead = 9.0;
      lookUp = 0.8;
      posLambda = 7.0;
    }

    const lateralLead = input.steer * -0.45;
    _desiredCamPos.set(
      car.x - fwd.x * distBack + rx * lateralLead,
      car.y + heightUp,
      car.z - fwd.z * distBack + rz * lateralLead
    );
    _desiredCamLook.set(car.x + fwd.x * lookAhead, car.y + lookUp, car.z + fwd.z * lookAhead);

    if (!this.cameraInitialized) {
      cam.position.copy(_desiredCamPos);
      _currentCamLook.copy(_desiredCamLook);
      this.cameraInitialized = true;
    } else {
      const posAlpha = 1 - Math.exp(-posLambda * dt);
      const lookAlpha = 1 - Math.exp(-15 * dt);
      cam.position.lerp(_desiredCamPos, posAlpha);
      _currentCamLook.lerp(_desiredCamLook, lookAlpha);
    }

    cam.lookAt(_currentCamLook);

    if (this.cameraTrauma > 0) {
      const shake = this.cameraTrauma * this.cameraTrauma;
      cam.rotation.z += (Math.random() - 0.5) * shake * 0.07;
      cam.rotation.x += (Math.random() - 0.5) * shake * 0.04;
      this.cameraTrauma = Math.max(0, this.cameraTrauma - dt * 2.2);
    }

    const speedRatio = Math.min(1, Math.max(0, car.speed) / 58);
    const targetFov = 62 + speedRatio * 12 + (car.isBoosting ? 7 : 0) + (car.inSlipstream ? 3 : 0);
    this.currentFov += (targetFov - this.currentFov) * (1 - Math.exp(-6 * dt));
    if (Math.abs(cam.fov - this.currentFov) > 0.05) {
      cam.fov = this.currentFov;
      cam.updateProjectionMatrix();
    }
  }

  private getSortedStandings(): CarState[] {
    return [...this.cars].sort((a, b) => b.totalProgress - a.totalProgress);
  }

  private pushHudSnapshot() {
    const player = this.cars[0];
    if (!player) return;
    const sorted = this.getSortedStandings();
    const position = sorted.findIndex((c) => c.isPlayer) + 1;
    const scoreMult = this.getEffectiveScoreMultiplier();

    let countdownText = '';
    if (this.countdownTimer > 0) {
      countdownText = String(Math.ceil(this.countdownTimer));
    } else if (this.goBannerTimer > 0) {
      countdownText = 'GO!';
    }

    const score = getScaledLiveScore(this.scoreTracker, scoreMult);

    const snapshot: HudSnapshot = {
      levelNumber: this.currentLevel.levelNumber,
      levelName: this.currentLevel.name,
      gameMode: this.selectedMode,
      position,
      totalRacers: this.cars.length,
      lap: Math.min(this.currentLevel.laps, player.lap),
      totalLaps: this.currentLevel.laps,
      raceTimeMs: this.raceTimeMs,
      currentLapMs: this.raceTimeMs - player.lapStartTimeMs,
      bestLapMs: player.bestLapMs,
      score,
      scoreMultiplier: scoreMult,
      overtakes: this.scoreTracker.overtakes,
      speedKmh: Math.abs(player.speed) * 3.6,
      gear: player.gear,
      rpmNormalized: Math.min(1, player.rpm / 8500),
      boostEnergy: player.boostEnergy,
      isBoosting: player.isBoosting,
      isDrifting: player.driftSlip > 0.25,
      isDriftBoostActive: player.driftBoostTimer > 0,
      inSlipstream: player.inSlipstream,
      wrongWay: player.wrongWay,
      throttleInput: this.lastPlayerInput.throttle,
      brakeInput: this.lastPlayerInput.brake,
      steerInput: this.lastPlayerInput.steer,
      driftInput: this.lastPlayerInput.drift,
      boostInput: this.lastPlayerInput.boost,
      countdownText,
      cameraMode: this.cameraMode,
      autoDrive: this.autoDrive,
      muted: this.audio.isMuted(),
      gamepadName: this.connectedGamepadName,
      scorePopup: this.scoreTracker.popup,
      minimapPoints: this.minimapPoints,
      racerMarkers: this.cars.map((c, idx) => {
        const livery = this.activeLiveries[idx] ?? RACER_LIVERIES[0];
        return {
          x: c.x,
          z: c.z,
          isPlayer: c.isPlayer,
          color: `#${livery.primaryColor.toString(16).padStart(6, '0')}`,
        };
      }),
      standings: sorted.map((c, idx) => {
        const liveryIdx = this.cars.findIndex((car) => car.id === c.id);
        const livery = this.activeLiveries[Math.max(0, liveryIdx)] ?? RACER_LIVERIES[0];
        const deltaMeters = Math.max(
          0,
          (sorted[0].totalProgress - c.totalProgress) * this.track.totalLength
        );
        return {
          position: idx + 1,
          name: c.isPlayer
            ? `YOU · ${this.getSelectedCarSpec().name.toUpperCase()}`
            : livery.name.replace(' [BOT]', ''),
          color: `#${livery.primaryColor.toString(16).padStart(6, '0')}`,
          isPlayer: c.isPlayer,
          gapText: idx === 0 ? 'LEAD' : `+${Math.round(deltaMeters)}m`,
        };
      }),
    };

    this.hud.updateHud(snapshot);

    if (this.xrHudText && this.isInXR) {
      this.xrHudText.text = `P${position} / ${this.cars.length}  ·  LAP ${snapshot.lap}/${this.currentLevel.laps}  ·  ${score} PTS\n${Math.round(snapshot.speedKmh)} KM/H  ·  GEAR ${snapshot.gear}`;
    }
  }

  private startCelebration() {
    const sorted = this.getSortedStandings();
    const playerPos = sorted.findIndex((c) => c.isPlayer) + 1;
    const player = this.cars[0];
    const fastestLap = sorted.reduce(
      (min, c) => (c.bestLapMs !== null && (min === null || c.bestLapMs < min) ? c.bestLapMs : min),
      null as number | null
    );
    const gotFastestLap =
      player.bestLapMs !== null && fastestLap !== null && player.bestLapMs <= fastestLap;

    const scoreMult = this.getEffectiveScoreMultiplier();
    const finalScore = computeFinalRaceScore(
      this.scoreTracker,
      playerPos,
      scoreMult,
      gotFastestLap
    );
    const { record, isNewBestScore } = saveLevelRecord(
      this.currentLevel.id,
      finalScore,
      player.bestLapMs,
      playerPos
    );

    const levelIdx = RACE_LEVELS.findIndex((l) => l.id === this.currentLevel.id);
    const hasNextLevel = levelIdx >= 0 && levelIdx < RACE_LEVELS.length - 1;
    const playerSpec = this.getSelectedCarSpec();

    this.pendingResults = {
      levelId: this.currentLevel.id,
      levelNumber: this.currentLevel.levelNumber,
      levelName: this.currentLevel.name,
      lapDesignTag: this.currentLevel.lapDesign?.tag,
      gameMode: this.selectedMode,
      carName: playerSpec.name,
      hasNextLevel,
      position: playerPos,
      totalRacers: this.cars.length,
      totalTimeMs: player.finishTimeMs || this.raceTimeMs,
      bestLapMs: player.bestLapMs,
      topSpeedKmh: player.topSpeedKmh,
      score: finalScore,
      bestScore: record.bestScore,
      isNewBestScore,
      overtakes: this.scoreTracker.overtakes,
      driftScore: Math.round(this.scoreTracker.driftPoints * scoreMult),
      standings: sorted.map((c, i) => ({
        name: c.name,
        position: i + 1,
        isPlayer: c.isPlayer,
        timeMs: c.finished ? c.finishTimeMs : 0,
      })),
    };

    this.celebrationPos = playerPos;
    this.celebrationTimer = 2.6;
    this.fireworkTimer = 0;
    this.cameraInitialized = false;
    this.updateGantryLights(0);
    this.setState('celebrating');
    this.audio.playVictoryFanfare(playerPos === 1);
    this.hud.showCelebration({
      position: playerPos,
      levelNumber: this.currentLevel.levelNumber,
      levelName: this.currentLevel.name,
      carName: playerSpec.name,
      gameMode: this.selectedMode,
    });
  }

  private updateCelebrating(dt: number) {
    this.celebrationTimer -= dt;
    this.fireworkTimer -= dt;
    this.trackEnv?.updateCrowd?.(performance.now() * 0.001, true);

    const player = this.cars[0];
    if (this.fireworkTimer <= 0 && player) {
      this.fireworkTimer = 0.34;
      const finishPt = this.track.samples[0]?.point ?? { x: 0, y: 0, z: 0 };
      this.particles.emitFireworkBurst(
        finishPt.x + (Math.random() - 0.5) * 18,
        finishPt.y + 11 + Math.random() * 5,
        finishPt.z + (Math.random() - 0.5) * 18,
        24
      );
      this.particles.emitFireworkBurst(
        19.2 + (Math.random() - 0.5) * 14,
        12 + Math.random() * 5,
        -14 + (Math.random() - 0.5) * 18,
        20
      );
    }

    const subSteps = Math.max(1, Math.ceil(dt / 0.033));
    const subDt = dt / subSteps;
    const playerSpec = this.getSelectedCarSpec();
    for (let s = 0; s < subSteps; s++) {
      for (let i = 0; i < this.cars.length; i++) {
        const car = this.cars[i];
        const livery = this.activeLiveries[i] ?? RACER_LIVERIES[0];
        let input: CarInput;
        if (car.isPlayer) {
          const cruise = computePlayerAutoAssistInput(
            car,
            this.track,
            { throttle: 0, brake: 0, steer: 0, drift: false, boost: false },
            true
          );
          input = {
            ...cruise,
            throttle: Math.min(cruise.throttle, 0.44),
            boost: false,
            drift: false,
          };
        } else {
          input = computeAIDriverInput(
            car,
            this.cars,
            this.track,
            livery.aiSkill,
            livery.aiLineBias,
            this.currentLevel.aiSpeedScale
          );
        }
        stepCarPhysics(
          car,
          input,
          this.track,
          subDt,
          this.raceTimeMs,
          this.currentLevel.laps,
          car.isPlayer ? playerSpec.handling : undefined,
          1.0
        );
      }
      resolveCarCollisions(this.cars);
    }

    this.syncCarVisuals(dt);
    this.particles.update(dt);
    this.updateVictoryCamera(dt);

    if (this.celebrationTimer <= 0) {
      this.completeCelebration();
    }
  }

  private updateVictoryCamera(dt: number) {
    const cam = xb.core.camera;
    const car = this.cars[0];
    if (!car) return;

    const progress = Math.max(0, Math.min(1, 1 - this.celebrationTimer / 2.6));
    const orbitYaw = car.heading + 0.52 + progress * 0.72;
    const dist = 7.4 - progress * 0.9;
    _desiredCamPos.set(
      car.x - Math.sin(orbitYaw) * dist,
      car.y + 2.35 + Math.sin(progress * Math.PI) * 0.65,
      car.z - Math.cos(orbitYaw) * dist
    );
    _desiredCamLook.set(car.x, car.y + 1.15 + (this.celebrationPos === 1 ? 0.25 : 0), car.z);

    if (!this.cameraInitialized) {
      cam.position.copy(_desiredCamPos);
      _currentCamLook.copy(_desiredCamLook);
      this.cameraInitialized = true;
    } else {
      const alpha = 1 - Math.exp(-5.5 * dt);
      cam.position.lerp(_desiredCamPos, alpha);
      _currentCamLook.lerp(_desiredCamLook, alpha);
    }
    cam.lookAt(_currentCamLook);

    const targetFov = 68;
    this.currentFov += (targetFov - this.currentFov) * (1 - Math.exp(-5 * dt));
    if (Math.abs(cam.fov - this.currentFov) > 0.05) {
      cam.fov = this.currentFov;
      cam.updateProjectionMatrix();
    }
  }

  private completeCelebration() {
    if (this.gameState !== 'celebrating') return;
    const results = this.pendingResults;
    this.pendingResults = null;
    this.setState('gameover');
    if (results) {
      this.hud.showResults(results);
    }
  }

  dispose() {
    window.removeEventListener('keydown', this.onKeyDownHandler);
    window.removeEventListener('keyup', this.onKeyUpHandler);
    window.removeEventListener('blur', this.onWindowBlurHandler);
    document.removeEventListener('visibilitychange', this.onVisibilityChangeHandler);
    window.removeEventListener('gamepadconnected', this.onGamepadChangeHandler);
    window.removeEventListener('gamepaddisconnected', this.onGamepadChangeHandler);

    this.audio.dispose();
    this.hud.dispose();
    this.particles.dispose();
    this.trackEnv?.dispose();
    this.textures?.dispose();
    this.sharedCarAssets.dispose();
    for (const rig of this.carMeshes) rig.dispose();
    this.envRT?.dispose();
  }
}
