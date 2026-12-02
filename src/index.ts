import './index.scss';
import * as THREE from 'three';
import * as xb from 'xrblocks';
import { RaceGameScript } from './game/RaceGameScript';
import { registerPwaServiceWorker } from './game/pwa';

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function startSoftwareLoop(renderer: THREE.WebGLRenderer) {
  xb.core.pause();
  let frameId = 0;
  let lastTime = performance.now();

  const afterDraw = (cb: () => void) => {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        frameId = window.setTimeout(cb, 16);
      }
    };
    frameId = window.setTimeout(poll, 5);
  };

  let stepping = false;
  const safeStep = (dtMs: number) => {
    if (stepping || renderer.xr.isPresenting) return;
    stepping = true;
    try {
      xb.core.stepFrame(dtMs);
    } finally {
      stepping = false;
    }
  };

  const tick = () => {
    const now = performance.now();
    const dtMs = Math.min(200, Math.max(16, now - lastTime));
    lastTime = now;
    safeStep(dtMs);
    afterDraw(tick);
  };

  const onResize = () => {
    safeStep(16.67);
  };
  window.addEventListener('resize', onResize);

  // Draw initial frame then enter paced loop
  safeStep(16.67);
  afterDraw(tick);

  window.addEventListener('beforeunload', () => {
    window.clearTimeout(frameId);
    window.removeEventListener('resize', onResize);
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  registerPwaServiceWorker();
  const isSoftwareGl = detectSoftwareGl();

  const options = new xb.Options();
  options.setAppTitle('KS Apex Circuit GP');
  options.setAppDescription('3D Grand Prix Car Racing');
  options.antialias = !isSoftwareGl;
  options.xrButton.enabled = false;
  options.enableSimulator = false;
  options.reticles.enabled = false;
  options.camera.near = 0.2;
  options.camera.far = 1600;
  options.enableVR();

  const isMobileDevice =
    window.matchMedia?.('(pointer: coarse)')?.matches || navigator.maxTouchPoints > 0;

  const gameScript = new RaceGameScript(isSoftwareGl, isMobileDevice);
  xb.add(gameScript);
  await xb.init(options);

  const renderer = xb.core.renderer;
  if (renderer instanceof THREE.WebGLRenderer) {
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.14;
    const dpr = window.devicePixelRatio || 1;
    renderer.setPixelRatio(
      isSoftwareGl ? 0.75 : isMobileDevice ? Math.min(dpr, 1.35) : Math.min(dpr, 2)
    );
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    if (isSoftwareGl) {
      startSoftwareLoop(renderer);
    }
  }
});
