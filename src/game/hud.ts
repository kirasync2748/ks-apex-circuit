import { GAME_MODES, PLAYER_CARS, RACE_LEVELS } from '../constants';
import type {
  CameraMode,
  GameMode,
  GameState,
  HudSnapshot,
  LevelBestRecord,
  LevelId,
  RaceResults,
} from '../types';
import { PwaInstallController, type PwaStatusSnapshot } from './pwa';

export interface HudCallbacks {
  onSelectLevel: (levelId: LevelId) => void;
  onSelectCar: (carId: string) => void;
  onSelectMode: (mode: GameMode) => void;
  onCycleCamera: () => void;
  onToggleAutoDrive: () => void;
  onStartRace: () => void;
  onNextLevel: () => void;
  onResume: () => void;
  onPause: () => void;
  onRestart: () => void;
  onBackToTitle: () => void;
  onToggleMute: () => void;
  onEnterXR: () => void;
  onTouchInput: (
    action: 'left' | 'right' | 'gas' | 'brake' | 'boost' | 'drift',
    active: boolean
  ) => void;
  onAnalogSteer: (steer: number | null) => void;
  onSkipCelebration?: () => void;
}

export function formatLapTime(ms: number): string {
  const safe = Math.max(0, ms);
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const tenths = Math.floor((safe % 1000) / 100);
  return `${mins}:${secs.toString().padStart(2, '0')}.${tenths}`;
}

export function formatRaceClock(ms: number): string {
  const safe = Math.max(0, ms);
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const millis = Math.floor(safe % 1000);
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}.${millis
    .toString()
    .padStart(3, '0')}`;
}

function ordinalSuffix(pos: number): string {
  if (pos === 1) return 'ST';
  if (pos === 2) return 'ND';
  if (pos === 3) return 'RD';
  return 'TH';
}

const RPM_ARC_LENGTH = 114;

const CAMERA_DISPLAY_LABELS: Record<CameraMode, string> = {
  chase: 'Chase',
  cockpit: '1st Person',
  hood: 'Hood',
  broadcast: 'Wide',
};

export class RaceHudController {
  private readonly root: HTMLElement;
  private readonly callbacks: HudCallbacks;

  private raceClockEl!: HTMLElement;
  private scoreValEl!: HTMLElement;
  private scoreMultEl!: HTMLElement;
  private scorePopupEl!: HTMLElement;
  private slipstreamEl!: HTMLElement;
  private driftPillEl!: HTMLElement;

  private posNumEl!: HTMLElement;
  private posTotalEl!: HTMLElement;
  private lapKickerEl!: HTMLElement;
  private lapFracEl!: HTMLElement;
  private standingsListEl!: HTMLElement;
  private standingRowCache: Array<{
    row: HTMLElement;
    pos: HTMLElement;
    swatch: HTMLElement;
    name: HTMLElement;
    gap: HTMLElement;
  }> = [];

  private brakeMeterFillEl!: HTMLElement;
  private gasMeterFillEl!: HTMLElement;
  private rpmArcFillEl!: SVGPathElement;
  private speedNumEl!: HTMLElement;
  private gearValEl!: HTMLElement;
  private nitroFillEl!: HTMLElement;
  private nitroPctEl!: HTMLElement;

  private countdownEl!: HTMLElement;
  private wrongWayEl!: HTMLElement;
  private muteBtnEl!: HTMLButtonElement;
  private camBtnEl!: HTMLButtonElement;
  private autoDriveBtnEl!: HTMLButtonElement;
  private titleAutoBtnEl!: HTMLButtonElement;
  private fullscreenTitleBtnEl!: HTMLButtonElement;
  private fullscreenHudBtnEl!: HTMLButtonElement;
  private titleCamBtnEl!: HTMLButtonElement;
  private titleCamLabelEl!: HTMLElement;
  private padToggleBtnEl!: HTMLButtonElement;
  private xrBtnEl!: HTMLButtonElement;
  private installPwaBtnEl!: HTMLButtonElement;
  private installPwaLabelEl!: HTMLElement;
  private pwaGuideModalEl!: HTMLElement;
  private pwaGuideTitleEl!: HTMLElement;
  private pwaGuideStepsEl!: HTMLElement;
  private offlineBannerEl!: HTMLElement;
  private gamepadBadgeEl!: HTMLElement;
  private gamepadBadgeLabelEl!: HTMLElement;
  private titleMetaEl!: HTMLElement;
  private pauseSubtitleEl!: HTMLElement;

  private analogPadEl!: HTMLElement;
  private analogThumbEl!: HTMLElement;
  private steerLeftArrowEl!: HTMLElement;
  private steerRightArrowEl!: HTMLElement;
  private padBrakeEl!: HTMLElement;
  private padGasEl!: HTMLElement;
  private padDriftEl!: HTMLElement;
  private padNitroEl!: HTMLElement;

  private minimapPathEl!: SVGPathElement;
  private minimapDotsGroup!: SVGGElement;
  private victoryOverlayEl!: HTMLElement;
  private victoryKickerEl!: HTMLElement;
  private victoryHeadlineEl!: HTMLElement;
  private victorySubEl!: HTMLElement;
  private resultsTrophyBadgeEl!: HTMLElement;
  private resultsTitleEl!: HTMLElement;
  private resultsSubtitleEl!: HTMLElement;
  private resultsStatsEl!: HTMLElement;
  private resultsStandingsEl!: HTMLElement;
  private nextLevelBtnEl!: HTMLButtonElement;

  private minimapInitialized = false;
  private minimapBounds = { minX: -100, maxX: 100, minZ: -100, maxZ: 100 };
  private padVisible = true;
  private touchActiveActions = new Set<'gas' | 'brake' | 'boost' | 'drift'>();
  private touchSteeringActive = false;
  private readonly onResizeCheckOrientation = () => this.updateOrientationGuard();
  private readonly pwaController: PwaInstallController;

  constructor(callbacks: HudCallbacks) {
    this.callbacks = callbacks;
    const mount = document.getElementById('root') || document.body;
    this.root = document.createElement('div');
    this.root.className = 'game-shell';
    mount.appendChild(this.root);
    this.renderShell();
    this.bindEvents();
    this.pwaController = new PwaInstallController((snapshot) => this.updatePwaStatus(snapshot));
    this.updateOrientationGuard();
    window.addEventListener('resize', this.onResizeCheckOrientation);
    window.addEventListener('orientationchange', this.onResizeCheckOrientation);
  }

  private renderShell() {
    const modeButtonsHtml = GAME_MODES.map(
      (mode, idx) => `
      <button
        type="button"
        class="mode-pill-btn"
        data-mode-id="${mode.id}"
        aria-pressed="${idx === 0 ? 'true' : 'false'}"
        aria-label="Game Mode: ${mode.label}"
      >
        <span class="mode-pill-name">${mode.label}</span>
        <span class="mode-pill-desc">${mode.shortDesc}</span>
      </button>
    `
    ).join('');

    const carButtonsHtml = PLAYER_CARS.map(
      (car, idx) => `
      <button
        type="button"
        class="car-card-btn"
        data-car-id="${car.id}"
        aria-pressed="${idx === 0 ? 'true' : 'false'}"
        aria-label="Car: ${car.name}"
      >
        <div class="car-card-head">
          <span class="car-swatch" style="background:#${car.primaryColor.toString(16).padStart(6, '0')};"></span>
          <span class="car-card-name">${car.name}</span>
        </div>
        <span class="car-card-cat">${car.category}</span>
        <div class="car-stats-bars">
          <div class="car-stat-line">
            <span>SPD</span>
            <div class="car-stat-track"><div class="car-stat-fill" style="width:${car.statBars.speed * 10}%"></div></div>
          </div>
          <div class="car-stat-line">
            <span>GRP</span>
            <div class="car-stat-track"><div class="car-stat-fill" style="width:${car.statBars.grip * 10}%"></div></div>
          </div>
        </div>
      </button>
    `
    ).join('');

    const levelButtonsHtml = RACE_LEVELS.map(
      (lvl, idx) => `
      <button
        type="button"
        class="level-card-btn"
        data-level-id="${lvl.id}"
        aria-pressed="${idx === 0 ? 'true' : 'false'}"
        aria-label="Map ${lvl.levelNumber}: ${lvl.name}"
      >
        <span class="level-card-kicker">MAP ${lvl.levelNumber} · ${lvl.difficultyLabel}</span>
        <span class="level-card-name">${lvl.name}</span>
        <span class="level-card-meta font-mono-num" id="lvl-meta-${lvl.id}">${lvl.laps}L · ${lvl.lapDesign?.tag.split('·')[1]?.trim() || 'GP'}</span>
      </button>
    `
    ).join('');

    this.root.innerHTML = `
      <!-- Landscape Orientation Lock Overlay -->
      <section class="landscape-guard" role="alertdialog" aria-label="Rotate device to landscape">
        <svg width="72" height="72" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="3" y="6" width="18" height="12" rx="2"/>
          <path d="M16 3l3 3-3 3"/>
          <path d="M8 21l-3-3 3-3"/>
        </svg>
        <h2 class="landscape-guard-title">Landscape Required</h2>
        <p class="landscape-guard-sub">Rotate your screen to landscape mode to drive KS Apex Circuit GP with full cockpit &amp; racing pad controls.</p>
      </section>

      <!-- Title Screen Overlay -->
      <section class="title-screen" aria-label="Title screen">
        <div class="title-top-row">
          <div class="title-meta" id="title-meta">
            <span>MAP 1 · Coastal Circuit</span>
            <span aria-hidden="true">·</span>
            <span>Grand Prix</span>
            <span aria-hidden="true">·</span>
            <span>Apex GT-R</span>
          </div>
          <div class="gamepad-badge" id="title-gamepad-badge" hidden>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <rect x="2" y="6" width="20" height="12" rx="4"/>
              <path d="M6 12h4M8 10v4M15 11h.01M18 13h.01"/>
            </svg>
            <span id="title-gamepad-name">Controller Connected</span>
          </div>
        </div>

        <div class="title-hero">
          <div class="title-brand-lockup">
            <img
              class="title-brand-icon"
              src="/icon.svg"
              alt="KS Apex Circuit GP car icon"
              referrerpolicy="no-referrer"
            />
            <svg class="title-logo-svg" width="370" height="74" viewBox="0 0 460 96" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="KS Apex Circuit GP">
              <defs>
                <linearGradient id="ks-grad" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stop-color="#DC2626"/>
                  <stop offset="100%" stop-color="#991B1B"/>
                </linearGradient>
                <linearGradient id="ks-accent" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stop-color="#F59E0B"/>
                  <stop offset="100%" stop-color="#FCD34D"/>
                </linearGradient>
              </defs>
              <polygon points="12,78 28,18 108,18 92,78" fill="url(#ks-grad)" stroke="#F8FAFC" stroke-width="2"/>
              <polygon points="98,18 108,18 92,78 82,78" fill="url(#ks-accent)"/>
              <text x="56" y="62" text-anchor="middle" font-style="italic" font-weight="900" font-size="44" fill="#FFFFFF" font-family="'Chakra Petch', sans-serif" letter-spacing="-2">KS</text>
              <text x="124" y="50" fill="#F8FAFC" font-family="'Chakra Petch', sans-serif" font-size="38" font-weight="800" letter-spacing="3">KS APEX</text>
              <text x="126" y="78" fill="#CBD5E1" font-family="'Chakra Petch', sans-serif" font-size="20" font-weight="700" letter-spacing="7">CIRCUIT</text>
              <rect x="296" y="56" width="46" height="24" rx="4" fill="#DC2626"/>
              <text x="319" y="73" text-anchor="middle" fill="#FFFFFF" font-family="'Chakra Petch', sans-serif" font-size="15" font-weight="800" letter-spacing="1">GP</text>
            </svg>
          </div>

          <!-- Mode ("Mod") + Auto Drive Assist + Camera Preset -->
          <div class="mode-camera-bar">
            <div class="mode-pills-group" role="group" aria-label="Select Race Mod">
              ${modeButtonsHtml}
            </div>
            <button type="button" class="mode-pill-btn auto-drive-pill-btn" id="btn-title-auto" aria-pressed="false" aria-label="Toggle Auto Drive Assist">
              <span class="mode-pill-name">Auto Drive</span>
              <span class="mode-pill-desc">AI Line Assist</span>
            </button>
            <button type="button" class="camera-preset-btn" id="btn-title-cam" aria-label="Starting Camera View">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>
              </svg>
              <span>Cam: <strong id="title-cam-label">Chase</strong></span>
            </button>
          </div>

          <!-- 5-Car Garage Selector -->
          <div class="garage-row-header">
            <span class="garage-section-label">Select Vehicle</span>
          </div>
          <div class="car-selector" role="group" aria-label="Select Car">
            ${carButtonsHtml}
          </div>

          <!-- 5-Map Circuit Selector with Lap Designs -->
          <div class="garage-row-header">
            <span class="garage-section-label">Select Circuit Map (5 Custom Tracks)</span>
          </div>
          <div class="level-selector" role="group" aria-label="Select Track Map">
            ${levelButtonsHtml}
          </div>

          <div class="title-actions">
            <button type="button" class="btn-primary-race" data-start="true" id="btn-start-race">
              <span>Start Race</span>
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polygon points="5 3 19 12 5 21 5 3"></polygon>
              </svg>
            </button>
            <button type="button" class="btn-fullscreen-toggle" id="btn-fullscreen-title" aria-label="Toggle Fullscreen">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>
              </svg>
              <span>Fullscreen</span>
            </button>
            <button type="button" class="btn-install-pwa" id="btn-install-pwa" aria-label="Install KS Apex Circuit GP App">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M4 16v1a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-1"/>
                <polyline points="8 11 12 15 16 11"/>
                <line x1="12" y1="3" x2="12" y2="15"/>
              </svg>
              <span id="btn-install-pwa-label">Install App</span>
            </button>
            <button type="button" class="btn-secondary-race" id="btn-enter-xr" hidden>
              <span>Enter XR</span>
            </button>
          </div>
        </div>

        <div class="title-controls-hint">
          [WASD / Arrows] Drive · [Space] Drift · [Shift] Nitro · [T] Auto Assist · [C] 1st Person · [F] Fullscreen  |  Gamepad &amp; Touch Pad Ready
        </div>
      </section>

      <!-- Live Playing HUD -->
      <section class="playing-hud" aria-label="Race telemetry">
        <!-- Top-Left Utility Rail + Clock + Score + Minimap -->
        <div class="hud-top-left-shell">
          <div class="hud-icon-rail">
            <button type="button" class="hud-rail-btn" id="btn-pause" tabindex="-1" aria-label="Pause Race" title="Pause [P]">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
                <line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/>
              </svg>
            </button>
            <button type="button" class="hud-rail-btn" id="btn-auto-drive" tabindex="-1" aria-pressed="false" aria-label="Toggle Auto Drive" title="Toggle Auto Drive [T]">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>
              </svg>
              <span class="hud-auto-badge">AUTO</span>
            </button>
            <button type="button" class="hud-rail-btn" id="btn-hud-fullscreen" tabindex="-1" aria-label="Toggle Fullscreen" title="Toggle Fullscreen [F]">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>
              </svg>
            </button>
            <button type="button" class="hud-rail-btn" id="btn-pad-toggle" tabindex="-1" aria-pressed="true" aria-label="Toggle On-Screen Gamepad" title="Toggle Touch Pad">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="2" y="6" width="20" height="12" rx="4"/><path d="M6 12h4M8 10v4M15 11h.01M18 13h.01"/>
              </svg>
            </button>
            <button type="button" class="hud-rail-btn" id="btn-cam" tabindex="-1" aria-label="Cycle Camera" title="Cycle Camera [C]">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>
              </svg>
            </button>
            <button type="button" class="hud-rail-btn" id="btn-mute" tabindex="-1" aria-label="Toggle Sound" title="Toggle Sound [M]">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>
              </svg>
            </button>
          </div>

          <div class="hud-left-telemetry">
            <div class="hud-timer-row">
              <span class="hud-race-clock hud-text-outline" id="hud-race-clock">00:00.000</span>
              <div class="hud-score-chip">
                <span class="hud-score-chip-label" id="hud-score-mult">LVL 1 · 1.0X</span>
                <span class="hud-score-chip-val" id="hud-score-val">0</span>
              </div>
            </div>
            <div class="hud-minimap" aria-label="Circuit Minimap">
              <svg viewBox="0 0 120 120" width="100%" height="100%">
                <path id="minimap-track-path" d="" fill="none" stroke="rgba(226,232,240,0.45)" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
                <g id="minimap-dots"></g>
              </svg>
            </div>
          </div>
        </div>

        <div class="hud-score-popup" id="hud-score-popup">OVERTAKE +250</div>

        <!-- Top-Right Position + Lap + Live Standings -->
        <div class="hud-top-right-board" aria-label="Race standings">
          <div class="hud-pos-lap-header">
            <div class="hud-pos-cluster">
              <span class="hud-pos-big" id="hud-pos-num">1</span>
              <div class="hud-pos-meta">
                <span class="hud-pos-caption">POSITION</span>
                <span class="hud-pos-total" id="hud-pos-total">/ 5</span>
              </div>
            </div>
            <div class="hud-lap-cluster">
              <span class="hud-lap-kicker" id="hud-lap-kicker">LAP</span>
              <span class="hud-lap-frac" id="hud-lap-val">1/2</span>
            </div>
          </div>
          <div class="hud-standings-list" id="hud-standings-list"></div>
        </div>

        <div class="hud-countdown hud-text-outline" id="hud-countdown"></div>
        <div class="hud-wrongway" id="hud-wrongway">WRONG WAY</div>

        <!-- Bottom-Center Motorsport Gauge -->
        <div class="hud-bottom-center-cluster">
          <div class="hud-status-pills">
            <div class="hud-slipstream-pill" id="hud-slipstream">SLIPSTREAM +SPEED</div>
            <div class="hud-drift-pill" id="hud-drift">DRIFTING</div>
          </div>
          <div class="hud-center-gauge">
            <div class="hud-pedal-meter" aria-label="Brake meter">
              <div class="hud-pedal-fill is-brake" id="hud-brake-fill"></div>
            </div>

            <div class="hud-gauge-core">
              <svg class="hud-rpm-arc" viewBox="0 0 126 18" aria-hidden="true">
                <defs>
                  <linearGradient id="rpm-grad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stop-color="#e2e8f0"/>
                    <stop offset="68%" stop-color="#f59e0b"/>
                    <stop offset="100%" stop-color="#ef4444"/>
                  </linearGradient>
                </defs>
                <path d="M 8 15 Q 63 1 118 15" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="3.5" stroke-linecap="round"/>
                <path id="hud-rpm-fill" d="M 8 15 Q 63 1 118 15" fill="none" stroke="url(#rpm-grad)" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="114" stroke-dashoffset="114"/>
              </svg>

              <div class="hud-gauge-numbers">
                <div class="hud-speed-block">
                  <span class="hud-speed-num" id="hud-speed-num">0</span>
                  <span class="hud-speed-unit">km/h</span>
                </div>
                <div class="hud-gauge-divider"></div>
                <div class="hud-gear-block">
                  <span class="hud-gear-val" id="hud-gear-val">1</span>
                  <span class="hud-gear-at">AT</span>
                </div>
              </div>

              <div class="hud-nitro-mini">
                <div class="hud-nitro-track">
                  <div class="hud-nitro-fill" id="hud-nitro-fill"></div>
                </div>
                <span class="hud-nitro-pct" id="hud-nitro-pct">100%</span>
              </div>
            </div>

            <div class="hud-pedal-meter" aria-label="Throttle meter">
              <div class="hud-pedal-fill is-gas" id="hud-gas-fill"></div>
            </div>
          </div>
        </div>

        <!-- Translucent Motorsport User Pad -->
        <div class="gamepad-overlay" aria-label="On-screen racing pad">
          <div class="pad-steer-hex-wrap" id="pad-analog-steer" role="slider" aria-label="Steering Touch Pad" aria-valuemin="-100" aria-valuemax="100" aria-valuenow="0">
            <svg class="pad-steer-svg" viewBox="0 0 214 98" aria-hidden="true">
              <polygon class="pad-hex-polygon" points="28,4 186,4 210,49 186,94 28,94 4,49"/>
            </svg>
            <div class="pad-steer-arrows">
              <span class="pad-steer-arrow" id="pad-arrow-left">◀</span>
              <span class="pad-steer-arrow" id="pad-arrow-right">▶</span>
            </div>
            <div class="pad-steer-thumb" id="pad-steer-thumb"></div>
          </div>

          <div class="pad-right-cluster">
            <div class="pad-action-top-row">
              <button type="button" class="pad-hex-btn is-nitro" id="pad-btn-nitro" data-touch="boost" aria-label="Nitro Boost">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>
                </svg>
                <span>NITRO</span>
              </button>
              <button type="button" class="pad-hex-btn is-drift" id="pad-btn-drift" data-touch="drift" aria-label="Handbrake Drift">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M5 17l9-10 3 3-9 10H5v-3z"/>
                  <path d="M13 18c3.5 0 6-2.5 6-6"/>
                </svg>
                <span>DRIFT</span>
              </button>
            </div>

            <button type="button" class="pad-pedal-brake" id="pad-btn-brake" data-touch="brake" aria-label="Brake Pedal">
              <svg width="22" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 5v14M5 12l7 7 7-7"/>
              </svg>
              <span>BRAKE</span>
            </button>

            <button type="button" class="pad-pedal-gas" id="pad-btn-gas" data-touch="gas" aria-label="Accelerator Gas Pedal">
              <svg viewBox="0 0 82 152" preserveAspectRatio="none" aria-hidden="true">
                <polygon class="gas-pedal-shape" points="28,3 79,3 79,149 3,149 3,42"/>
              </svg>
              <svg style="position:relative;width:24px;height:24px;margin-bottom:4px;z-index:1;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 19V5M5 12l7-7 7 7"/>
              </svg>
              <span class="pad-label-z">GAS</span>
            </button>
          </div>
        </div>
      </section>

      <!-- Pause Modal -->
      <section class="modal-backdrop modal-pause" role="dialog" aria-modal="true" aria-label="Game Paused">
        <div class="modal-card">
          <div>
            <h2 class="modal-title">Race Paused</h2>
            <p class="modal-subtitle" id="pause-subtitle">Coastal Circuit</p>
          </div>
          <div class="modal-actions">
            <button type="button" class="btn-primary-race" id="btn-resume">Resume Race</button>
            <button type="button" class="btn-secondary-race" id="btn-restart-paused">Restart Race</button>
            <button type="button" class="btn-secondary-race" id="btn-title-paused">Back to Title</button>
          </div>
        </div>
      </section>

      <!-- Victory Celebration Banner (Shown during finish fireworks orbit) -->
      <section class="victory-overlay" id="victory-overlay" role="status" aria-live="polite" aria-label="Race Finish Celebration">
        <svg class="victory-trophy-icon" width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/>
          <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/>
          <path d="M4 22h16"/>
          <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/>
          <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/>
          <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>
        </svg>
        <span class="victory-kicker" id="victory-kicker">CHECKERED FLAG</span>
        <h2 class="victory-headline" id="victory-headline">CHAMPION!</h2>
        <p class="victory-sub" id="victory-sub">Tap or wait for official race standings</p>
      </section>

      <!-- Race Finish / Results Modal -->
      <section class="modal-backdrop modal-results" role="dialog" aria-modal="true" aria-label="Race Results">
        <div class="modal-card">
          <div class="results-header-row">
            <div class="results-trophy-badge" id="results-trophy-badge" aria-hidden="true">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/>
                <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/>
                <path d="M4 22h16"/>
                <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/>
                <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/>
                <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>
              </svg>
            </div>
            <div>
              <h2 class="modal-title" id="results-title">Checkered Flag</h2>
              <p class="modal-subtitle" id="results-subtitle">Race Completed</p>
            </div>
          </div>
          <div class="stats-grid" id="results-stats"></div>
          <div class="results-standings-list" id="results-standings"></div>
          <div class="modal-actions">
            <button type="button" class="btn-primary-race" id="btn-next-level">Next Map</button>
            <button type="button" class="btn-secondary-race" data-start="true" id="btn-race-again">Race Again</button>
            <button type="button" class="btn-secondary-race" id="btn-title-results">Title Screen</button>
          </div>
        </div>
      </section>

      <!-- PWA Install Instructions Modal (iOS Safari / Manual Fallback) -->
      <section class="modal-backdrop modal-pwa-guide" id="modal-pwa-guide" role="dialog" aria-modal="true" aria-label="Install KS Apex Circuit GP">
        <div class="modal-card">
          <div class="pwa-guide-header">
            <img
              class="pwa-guide-app-icon"
              src="/pwa-192x192.png"
              alt="KS Apex Circuit GP Icon"
              referrerpolicy="no-referrer"
            />
            <div>
              <h2 class="modal-title" id="pwa-guide-title">Install KS Apex Circuit GP</h2>
              <p class="modal-subtitle">Add to your device for full-screen offline racing</p>
            </div>
          </div>
          <ol class="pwa-guide-steps" id="pwa-guide-steps"></ol>
          <div class="modal-actions">
            <button type="button" class="btn-primary-race" id="btn-close-pwa-guide">Got It</button>
          </div>
        </div>
      </section>

      <!-- Non-intrusive Offline Connectivity Toast -->
      <div class="offline-indicator" id="offline-indicator" role="status" aria-live="polite" hidden>
        <span class="offline-dot" aria-hidden="true"></span>
        <span>Offline Mode · Cached Tracks Active</span>
      </div>
    `;

    this.raceClockEl = this.root.querySelector('#hud-race-clock')!;
    this.scoreValEl = this.root.querySelector('#hud-score-val')!;
    this.scoreMultEl = this.root.querySelector('#hud-score-mult')!;
    this.scorePopupEl = this.root.querySelector('#hud-score-popup')!;
    this.slipstreamEl = this.root.querySelector('#hud-slipstream')!;
    this.driftPillEl = this.root.querySelector('#hud-drift')!;

    this.posNumEl = this.root.querySelector('#hud-pos-num')!;
    this.posTotalEl = this.root.querySelector('#hud-pos-total')!;
    this.lapKickerEl = this.root.querySelector('#hud-lap-kicker')!;
    this.lapFracEl = this.root.querySelector('#hud-lap-val')!;
    this.standingsListEl = this.root.querySelector('#hud-standings-list')!;

    this.brakeMeterFillEl = this.root.querySelector('#hud-brake-fill')!;
    this.gasMeterFillEl = this.root.querySelector('#hud-gas-fill')!;
    this.rpmArcFillEl = this.root.querySelector('#hud-rpm-fill')!;
    this.speedNumEl = this.root.querySelector('#hud-speed-num')!;
    this.gearValEl = this.root.querySelector('#hud-gear-val')!;
    this.nitroFillEl = this.root.querySelector('#hud-nitro-fill')!;
    this.nitroPctEl = this.root.querySelector('#hud-nitro-pct')!;

    this.countdownEl = this.root.querySelector('#hud-countdown')!;
    this.wrongWayEl = this.root.querySelector('#hud-wrongway')!;
    this.muteBtnEl = this.root.querySelector('#btn-mute')!;
    this.camBtnEl = this.root.querySelector('#btn-cam')!;
    this.autoDriveBtnEl = this.root.querySelector('#btn-auto-drive')!;
    this.titleAutoBtnEl = this.root.querySelector('#btn-title-auto')!;
    this.fullscreenTitleBtnEl = this.root.querySelector('#btn-fullscreen-title')!;
    this.fullscreenHudBtnEl = this.root.querySelector('#btn-hud-fullscreen')!;
    this.titleCamBtnEl = this.root.querySelector('#btn-title-cam')!;
    this.titleCamLabelEl = this.root.querySelector('#title-cam-label')!;
    this.padToggleBtnEl = this.root.querySelector('#btn-pad-toggle')!;
    this.xrBtnEl = this.root.querySelector('#btn-enter-xr')!;
    this.installPwaBtnEl = this.root.querySelector('#btn-install-pwa')!;
    this.installPwaLabelEl = this.root.querySelector('#btn-install-pwa-label')!;
    this.pwaGuideModalEl = this.root.querySelector('#modal-pwa-guide')!;
    this.pwaGuideTitleEl = this.root.querySelector('#pwa-guide-title')!;
    this.pwaGuideStepsEl = this.root.querySelector('#pwa-guide-steps')!;
    this.offlineBannerEl = this.root.querySelector('#offline-indicator')!;
    this.gamepadBadgeEl = this.root.querySelector('#title-gamepad-badge')!;
    this.gamepadBadgeLabelEl = this.root.querySelector('#title-gamepad-name')!;
    this.titleMetaEl = this.root.querySelector('#title-meta')!;
    this.pauseSubtitleEl = this.root.querySelector('#pause-subtitle')!;

    this.analogPadEl = this.root.querySelector('#pad-analog-steer')!;
    this.analogThumbEl = this.root.querySelector('#pad-steer-thumb')!;
    this.steerLeftArrowEl = this.root.querySelector('#pad-arrow-left')!;
    this.steerRightArrowEl = this.root.querySelector('#pad-arrow-right')!;
    this.padBrakeEl = this.root.querySelector('#pad-btn-brake')!;
    this.padGasEl = this.root.querySelector('#pad-btn-gas')!;
    this.padDriftEl = this.root.querySelector('#pad-btn-drift')!;
    this.padNitroEl = this.root.querySelector('#pad-btn-nitro')!;

    this.minimapPathEl = this.root.querySelector('#minimap-track-path')!;
    this.minimapDotsGroup = this.root.querySelector('#minimap-dots')!;
    this.victoryOverlayEl = this.root.querySelector('#victory-overlay')!;
    this.victoryKickerEl = this.root.querySelector('#victory-kicker')!;
    this.victoryHeadlineEl = this.root.querySelector('#victory-headline')!;
    this.victorySubEl = this.root.querySelector('#victory-sub')!;
    this.resultsTrophyBadgeEl = this.root.querySelector('#results-trophy-badge')!;
    this.resultsTitleEl = this.root.querySelector('#results-title')!;
    this.resultsSubtitleEl = this.root.querySelector('#results-subtitle')!;
    this.resultsStatsEl = this.root.querySelector('#results-stats')!;
    this.resultsStandingsEl = this.root.querySelector('#results-standings')!;
    this.nextLevelBtnEl = this.root.querySelector('#btn-next-level')!;
  }

  private bindEvents() {
    this.root.querySelectorAll<HTMLButtonElement>('[data-mode-id]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        (e.currentTarget as HTMLElement).blur();
        const modeId = btn.dataset.modeId as GameMode;
        this.callbacks.onSelectMode(modeId);
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-car-id]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        (e.currentTarget as HTMLElement).blur();
        const carId = btn.dataset.carId as string;
        this.callbacks.onSelectCar(carId);
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-level-id]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        (e.currentTarget as HTMLElement).blur();
        const levelId = btn.dataset.levelId as LevelId;
        this.callbacks.onSelectLevel(levelId);
      });
    });

    this.titleCamBtnEl.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      this.callbacks.onCycleCamera();
    });

    this.titleAutoBtnEl.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      this.callbacks.onToggleAutoDrive();
    });

    this.fullscreenTitleBtnEl.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      this.toggleFullscreen();
    });

    this.fullscreenHudBtnEl.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      this.toggleFullscreen();
    });

    this.autoDriveBtnEl.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      this.callbacks.onToggleAutoDrive();
    });

    this.root.querySelector('#btn-start-race')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      this.callbacks.onStartRace();
    });

    this.xrBtnEl.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      this.callbacks.onEnterXR();
    });

    this.installPwaBtnEl.addEventListener('click', async (e) => {
      (e.currentTarget as HTMLElement).blur();
      const outcome = await this.pwaController.triggerInstall();
      if (outcome === 'guide') {
        this.openPwaGuideModal();
      }
    });

    this.root.querySelector('#btn-close-pwa-guide')!.addEventListener('click', () => {
      this.pwaGuideModalEl.classList.remove('is-open');
    });

    this.pwaGuideModalEl.addEventListener('click', (e) => {
      if (e.target === this.pwaGuideModalEl) {
        this.pwaGuideModalEl.classList.remove('is-open');
      }
    });

    this.camBtnEl.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      this.callbacks.onCycleCamera();
    });

    this.padToggleBtnEl.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      this.padVisible = !this.padVisible;
      document.body.classList.toggle('virtual-pad-hidden', !this.padVisible);
      this.padToggleBtnEl.setAttribute('aria-pressed', String(this.padVisible));
    });

    this.muteBtnEl.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      this.callbacks.onToggleMute();
    });

    this.root.querySelector('#btn-pause')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      this.callbacks.onPause();
    });

    this.root.querySelector('#btn-resume')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      this.callbacks.onResume();
    });

    this.root.querySelector('#btn-restart-paused')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      this.callbacks.onRestart();
    });

    this.root.querySelector('#btn-title-paused')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      this.callbacks.onBackToTitle();
    });

    this.nextLevelBtnEl.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      this.callbacks.onNextLevel();
    });

    this.root.querySelector('#btn-race-again')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      this.callbacks.onRestart();
    });

    this.root.querySelector('#btn-title-results')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      this.callbacks.onBackToTitle();
    });

    this.victoryOverlayEl.addEventListener('click', () => {
      this.callbacks.onSkipCelebration?.();
    });

    this.root.querySelectorAll<HTMLElement>('[data-touch]').forEach((btn) => {
      const action = btn.dataset.touch as 'gas' | 'brake' | 'boost' | 'drift';
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        btn.setPointerCapture?.(e.pointerId);
        this.touchActiveActions.add(action);
        btn.classList.add('active');
        this.callbacks.onTouchInput(action, true);
      });
      const release = () => {
        if (!this.touchActiveActions.has(action)) return;
        this.touchActiveActions.delete(action);
        btn.classList.remove('active');
        this.callbacks.onTouchInput(action, false);
      };
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointercancel', release);
      btn.addEventListener('lostpointercapture', release);
    });

    let activePointerId: number | null = null;
    const updateSteerFromPointer = (clientX: number) => {
      const rect = this.analogPadEl.getBoundingClientRect();
      const rawNorm = Math.max(
        -1,
        Math.min(1, ((clientX - rect.left) / (rect.width || 1)) * 2 - 1)
      );
      const shaped = Math.sign(rawNorm) * Math.pow(Math.abs(rawNorm), 0.78);
      const steerVal = -shaped; // +1 = left, -1 = right
      this.callbacks.onAnalogSteer(steerVal);
      this.renderSteeringVisual(steerVal, true);
    };
    const stopSteer = (pointerId?: number) => {
      if (activePointerId === null) return;
      if (pointerId !== undefined && pointerId !== activePointerId) return;
      activePointerId = null;
      this.touchSteeringActive = false;
      this.callbacks.onAnalogSteer(null);
      this.renderSteeringVisual(0, false);
    };
    this.analogPadEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      activePointerId = e.pointerId;
      this.touchSteeringActive = true;
      this.analogPadEl.setPointerCapture?.(e.pointerId);
      updateSteerFromPointer(e.clientX);
    });
    this.analogPadEl.addEventListener('pointermove', (e) => {
      if (activePointerId === e.pointerId) updateSteerFromPointer(e.clientX);
    });
    this.analogPadEl.addEventListener('pointerup', (e) => stopSteer(e.pointerId));
    this.analogPadEl.addEventListener('pointercancel', (e) => stopSteer(e.pointerId));
    this.analogPadEl.addEventListener('lostpointercapture', (e) => stopSteer(e.pointerId));
  }

  private renderSteeringVisual(steerVal: number, isPointerActive: boolean) {
    const clamped = Math.max(-1, Math.min(1, steerVal));
    const horizontalNorm = -clamped;
    this.analogThumbEl.style.left = `${50 + horizontalNorm * 35}%`;
    this.analogPadEl.setAttribute('aria-valuenow', String(Math.round(clamped * 100)));
    this.analogPadEl.classList.toggle('is-active', isPointerActive || Math.abs(clamped) > 0.08);
    this.steerLeftArrowEl.classList.toggle('lit', clamped > 0.12);
    this.steerRightArrowEl.classList.toggle('lit', clamped < -0.12);
  }

  updateOrientationGuard() {
    const isPortrait = window.innerHeight > window.innerWidth;
    document.body.classList.toggle('is-portrait', isPortrait);
  }

  setGarageSelection(params: {
    levelId: LevelId;
    carId: string;
    mode: GameMode;
    cameraMode: CameraMode;
    records: Partial<Record<LevelId, LevelBestRecord>>;
  }) {
    this.minimapInitialized = false;
    const selectedLevel = RACE_LEVELS.find((l) => l.id === params.levelId) ?? RACE_LEVELS[0];
    const selectedCar = PLAYER_CARS.find((c) => c.id === params.carId) ?? PLAYER_CARS[0];
    const selectedMode = GAME_MODES.find((m) => m.id === params.mode) ?? GAME_MODES[0];

    this.titleMetaEl.innerHTML = `
      <span>MAP ${selectedLevel.levelNumber} · ${selectedLevel.name}</span>
      <span aria-hidden="true">·</span>
      <span>${selectedMode.label}</span>
      <span aria-hidden="true">·</span>
      <span>${selectedCar.name}</span>
    `;
    this.pauseSubtitleEl.textContent = `${selectedLevel.name} · ${selectedMode.label} · ${selectedCar.name}`;
    this.titleCamLabelEl.textContent = CAMERA_DISPLAY_LABELS[params.cameraMode];

    this.root.querySelectorAll<HTMLButtonElement>('[data-mode-id]').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.modeId === params.mode));
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-car-id]').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.carId === params.carId));
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-level-id]').forEach((btn) => {
      const id = btn.dataset.levelId as LevelId;
      btn.setAttribute('aria-pressed', String(id === params.levelId));
      const lvl = RACE_LEVELS.find((l) => l.id === id);
      const rec = params.records[id];
      const metaEl = this.root.querySelector(`#lvl-meta-${id}`);
      if (lvl && metaEl) {
        metaEl.textContent =
          rec && rec.bestScore > 0
            ? `${lvl.laps}L · Best ${rec.bestScore.toLocaleString()}`
            : `${lvl.laps}L · ${lvl.lapDesign?.tag.split('·')[1]?.trim() || 'GP'}`;
      }
    });
  }

  setGamepadConnected(name: string | null) {
    if (name) {
      this.gamepadBadgeEl.hidden = false;
      this.gamepadBadgeLabelEl.textContent = `Gamepad Ready: ${name}`;
    } else {
      this.gamepadBadgeEl.hidden = true;
    }
  }

  setXRSupported(supported: boolean) {
    this.xrBtnEl.hidden = !supported;
  }

  private updatePwaStatus(snapshot: PwaStatusSnapshot) {
    this.offlineBannerEl.hidden = snapshot.isOnline;

    if (snapshot.channel === 'hidden') {
      this.installPwaBtnEl.hidden = true;
      this.pwaGuideModalEl.classList.remove('is-open');
      return;
    }

    this.installPwaBtnEl.hidden = false;
    this.installPwaBtnEl.classList.toggle('is-native-ready', snapshot.channel === 'native');
    this.installPwaLabelEl.textContent =
      snapshot.channel === 'ios' ? 'Install on iOS' : 'Install App';
  }

  private openPwaGuideModal() {
    const snap = this.pwaController.getSnapshot();
    if (snap.isIOS) {
      this.pwaGuideTitleEl.textContent = 'Install on iPhone / iPad';
      this.pwaGuideStepsEl.innerHTML = `
        <li>Tap the <strong>Share</strong> icon in the Safari toolbar.</li>
        <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
        <li>Tap <strong>Add</strong> to launch KS Apex Circuit GP in standalone landscape mode.</li>
      `;
    } else {
      this.pwaGuideTitleEl.textContent = 'Install KS Apex Circuit GP';
      this.pwaGuideStepsEl.innerHTML = `
        <li>Open your browser menu or click the <strong>Install App</strong> icon in the address bar.</li>
        <li>Select <strong>Install KS Apex Circuit GP</strong> (or <strong>Add to Home Screen</strong> on Android).</li>
        <li>Launch anytime directly from your home screen or desktop app dock — even offline.</li>
      `;
    }
    this.pwaGuideModalEl.classList.add('is-open');
  }

  setState(state: GameState) {
    document.body.dataset.state = state;
  }

  updateHud(snapshot: HudSnapshot) {
    this.raceClockEl.textContent = formatRaceClock(snapshot.raceTimeMs);
    const modeTag =
      snapshot.gameMode === 'time_trial'
        ? 'TT'
        : snapshot.gameMode === 'drift_attack'
          ? 'DRIFT'
          : 'GP';
    this.scoreMultEl.textContent = `M${snapshot.levelNumber} ${modeTag} · ${snapshot.scoreMultiplier.toFixed(2).replace(/\.00$/, '.0')}X`;
    this.scoreValEl.textContent = snapshot.score.toLocaleString();

    if (snapshot.scorePopup) {
      this.scorePopupEl.textContent =
        snapshot.scorePopup.points > 0
          ? `${snapshot.scorePopup.label} +${snapshot.scorePopup.points}`
          : snapshot.scorePopup.label;
      this.scorePopupEl.classList.add('visible');
    } else {
      this.scorePopupEl.classList.remove('visible');
    }

    this.posNumEl.textContent = String(snapshot.position);
    this.posTotalEl.textContent = `/ ${snapshot.totalRacers}`;
    const isFinalLap = snapshot.lap >= snapshot.totalLaps;
    this.lapKickerEl.textContent = isFinalLap ? 'FINAL LAP' : 'LAP';
    this.lapKickerEl.classList.toggle('final-lap', isFinalLap);
    this.lapFracEl.textContent = `${snapshot.lap}/${snapshot.totalLaps}`;

    if (snapshot.standings.length > 0) {
      if (this.standingRowCache.length !== snapshot.standings.length) {
        this.standingsListEl.innerHTML = '';
        this.standingRowCache = snapshot.standings.map(() => {
          const row = document.createElement('div');
          row.className = 'standing-row';
          const pos = document.createElement('span');
          pos.className = 'standing-pos';
          const swatch = document.createElement('span');
          swatch.className = 'standing-swatch';
          const name = document.createElement('span');
          name.className = 'standing-name';
          const gap = document.createElement('span');
          gap.className = 'standing-gap';
          row.append(pos, swatch, name, gap);
          this.standingsListEl.appendChild(row);
          return { row, pos, swatch, name, gap };
        });
      }
      for (let i = 0; i < snapshot.standings.length; i++) {
        const data = snapshot.standings[i];
        const cached = this.standingRowCache[i];
        cached.row.classList.toggle('is-player', data.isPlayer);
        if (cached.pos.textContent !== String(data.position)) {
          cached.pos.textContent = String(data.position);
        }
        if (cached.swatch.style.background !== data.color) {
          cached.swatch.style.background = data.color;
        }
        if (cached.name.textContent !== data.name) {
          cached.name.textContent = data.name;
        }
        if (cached.gap.textContent !== data.gapText) {
          cached.gap.textContent = data.gapText;
        }
      }
    }

    this.slipstreamEl.classList.toggle('visible', snapshot.inSlipstream);
    const showDrift = snapshot.isDrifting || snapshot.isDriftBoostActive;
    this.driftPillEl.classList.toggle('visible', showDrift);
    this.driftPillEl.classList.toggle('is-turbo', snapshot.isDriftBoostActive);
    if (showDrift) {
      this.driftPillEl.textContent = snapshot.isDriftBoostActive ? 'DRIFT TURBO!' : 'DRIFTING';
    }
    this.brakeMeterFillEl.style.transform = `scaleY(${Math.max(0, Math.min(1, snapshot.brakeInput))})`;
    this.gasMeterFillEl.style.transform = `scaleY(${Math.max(0, Math.min(1, snapshot.throttleInput))})`;

    const rpmOffset = RPM_ARC_LENGTH * (1 - Math.max(0, Math.min(1, snapshot.rpmNormalized)));
    this.rpmArcFillEl.style.strokeDashoffset = rpmOffset.toFixed(1);

    this.speedNumEl.textContent = String(Math.round(snapshot.speedKmh));
    this.gearValEl.textContent = String(snapshot.gear);

    const pct = Math.round(snapshot.boostEnergy);
    this.nitroPctEl.textContent = `${pct}%`;
    this.nitroFillEl.style.transform = `scaleX(${Math.max(0, Math.min(1, snapshot.boostEnergy / 100))})`;

    if (!this.touchSteeringActive) {
      this.renderSteeringVisual(snapshot.steerInput, false);
    }
    this.padGasEl.classList.toggle(
      'active',
      this.touchActiveActions.has('gas') || snapshot.throttleInput > 0.1
    );
    this.padBrakeEl.classList.toggle(
      'active',
      this.touchActiveActions.has('brake') || snapshot.brakeInput > 0.1
    );
    this.padDriftEl.classList.toggle(
      'active',
      this.touchActiveActions.has('drift') || snapshot.driftInput
    );
    this.padNitroEl.classList.toggle(
      'active',
      this.touchActiveActions.has('boost') || snapshot.boostInput
    );

    if (snapshot.countdownText) {
      this.countdownEl.textContent = snapshot.countdownText;
      this.countdownEl.classList.add('visible');
    } else {
      this.countdownEl.classList.remove('visible');
    }

    this.wrongWayEl.classList.toggle('visible', snapshot.wrongWay);

    const camLabel = `Camera: ${CAMERA_DISPLAY_LABELS[snapshot.cameraMode]} [C]`;
    this.camBtnEl.setAttribute('aria-label', camLabel);
    this.camBtnEl.setAttribute('title', camLabel);
    this.titleCamLabelEl.textContent = CAMERA_DISPLAY_LABELS[snapshot.cameraMode];

    this.muteBtnEl.setAttribute('aria-pressed', String(!snapshot.muted));
    this.muteBtnEl.setAttribute('aria-label', snapshot.muted ? 'Sound Muted [M]' : 'Sound On [M]');

    this.autoDriveBtnEl.classList.toggle('active', snapshot.autoDrive);
    this.autoDriveBtnEl.setAttribute('aria-pressed', String(snapshot.autoDrive));
    this.titleAutoBtnEl.classList.toggle('active', snapshot.autoDrive);
    this.titleAutoBtnEl.setAttribute('aria-pressed', String(snapshot.autoDrive));

    this.updateMinimap(snapshot);
  }

  private toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  }

  private mapCoord(x: number, z: number): { mx: number; my: number } {
    const { minX, maxX, minZ, maxZ } = this.minimapBounds;
    const spanX = maxX - minX || 1;
    const spanZ = maxZ - minZ || 1;
    const scale = 96 / Math.max(spanX, spanZ);
    const offsetX = 60 - (minX + maxX) * 0.5 * scale;
    const offsetY = 60 - (minZ + maxZ) * 0.5 * scale;
    return {
      mx: x * scale + offsetX,
      my: z * scale + offsetY,
    };
  }

  private updateMinimap(snapshot: HudSnapshot) {
    if (!this.minimapInitialized && snapshot.minimapPoints.length > 0) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const p of snapshot.minimapPoints) {
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minZ = Math.min(minZ, p.z);
        maxZ = Math.max(maxZ, p.z);
      }
      this.minimapBounds = { minX, maxX, minZ, maxZ };

      const cmds = snapshot.minimapPoints.map((p, idx) => {
        const { mx, my } = this.mapCoord(p.x, p.z);
        return `${idx === 0 ? 'M' : 'L'}${mx.toFixed(1)} ${my.toFixed(1)}`;
      });
      cmds.push('Z');
      this.minimapPathEl.setAttribute('d', cmds.join(' '));
      this.minimapInitialized = true;
    }

    if (this.minimapDotsGroup.childElementCount !== snapshot.racerMarkers.length) {
      this.minimapDotsGroup.innerHTML = '';
      for (const m of snapshot.racerMarkers) {
        const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        c.setAttribute('r', m.isPlayer ? '5.2' : '3.8');
        c.setAttribute('fill', m.color);
        c.setAttribute('stroke', m.isPlayer ? '#ffffff' : '#0f172a');
        c.setAttribute('stroke-width', m.isPlayer ? '1.8' : '1');
        this.minimapDotsGroup.appendChild(c);
      }
    }

    snapshot.racerMarkers.forEach((m, idx) => {
      const node = this.minimapDotsGroup.children[idx];
      if (!node) return;
      const { mx, my } = this.mapCoord(m.x, m.z);
      node.setAttribute('cx', mx.toFixed(1));
      node.setAttribute('cy', my.toFixed(1));
    });
  }

  showCelebration(params: {
    position: number;
    levelNumber: number;
    levelName: string;
    carName: string;
    gameMode: GameMode;
  }) {
    const isWin = params.position === 1;
    this.victoryKickerEl.textContent =
      params.gameMode === 'time_trial'
        ? `MAP ${params.levelNumber} · CHECKERED FLAG`
        : isWin
          ? `MAP ${params.levelNumber} · GRAND PRIX CHAMPION`
          : `MAP ${params.levelNumber} · CHECKERED FLAG`;
    this.victoryHeadlineEl.textContent =
      params.gameMode === 'time_trial'
        ? 'HOTLAP COMPLETE!'
        : isWin
          ? '1ST PLACE VICTORY!'
          : `${params.position}${ordinalSuffix(params.position)} PLACE FINISH!`;
    this.victorySubEl.textContent = `${params.levelName} · ${params.carName}`;
  }

  showResults(results: RaceResults) {
    const isWin = results.position === 1;
    this.resultsTrophyBadgeEl.classList.toggle('is-win', isWin);
    if (results.gameMode === 'time_trial') {
      this.resultsTitleEl.textContent = results.isNewBestScore
        ? 'New Time Trial Record!'
        : 'Time Trial Complete';
    } else {
      this.resultsTitleEl.textContent = isWin
        ? `MAP ${results.levelNumber} Victory!`
        : `${results.position}${ordinalSuffix(results.position)} Place Finish`;
    }

    const modeName = GAME_MODES.find((m) => m.id === results.gameMode)?.label ?? 'Grand Prix';
    const tag = results.lapDesignTag ? ` · ${results.lapDesignTag}` : '';
    this.resultsSubtitleEl.textContent = results.isNewBestScore
      ? `${results.levelName}${tag} · ${modeName} · ${results.carName} · New High Score!`
      : `${results.levelName}${tag} · ${modeName} · ${results.carName}`;

    this.nextLevelBtnEl.hidden = !results.hasNextLevel;

    this.resultsStatsEl.innerHTML = `
      <div class="stat-tile">
        <span class="stat-kicker">Race Score</span>
        <span class="stat-value is-gold">${results.score.toLocaleString()}</span>
      </div>
      <div class="stat-tile">
        <span class="stat-kicker">Best / Overtakes</span>
        <span class="stat-value">${results.bestScore.toLocaleString()} · ${results.overtakes}</span>
      </div>
      <div class="stat-tile">
        <span class="stat-kicker">Total Time</span>
        <span class="stat-value">${formatLapTime(results.totalTimeMs)}</span>
      </div>
      <div class="stat-tile">
        <span class="stat-kicker">Best Lap / Top</span>
        <span class="stat-value">${results.bestLapMs !== null ? formatLapTime(results.bestLapMs) : '—'} · ${Math.round(results.topSpeedKmh)}</span>
      </div>
    `;

    this.resultsStandingsEl.innerHTML = results.standings
      .map(
        (s) => `
        <div class="results-standing-row${s.isPlayer ? ' is-player' : ''}">
          <span class="font-mono-num">${s.position}. ${s.name}</span>
          <span class="results-standing-time">${s.timeMs > 0 ? formatLapTime(s.timeMs) : 'Racing'}</span>
        </div>`
      )
      .join('');
  }

  dispose() {
    this.pwaController.dispose();
    window.removeEventListener('resize', this.onResizeCheckOrientation);
    window.removeEventListener('orientationchange', this.onResizeCheckOrientation);
    this.root.remove();
  }
}
