import type { CarInput } from '../types';

export interface GamepadSnapshot {
  axes: readonly number[];
  buttons: readonly { pressed: boolean; value: number }[];
  id?: string;
}

export interface GamepadPollResult {
  connectedName: string | null;
  input: CarInput;
  startPressed: boolean;
  cameraPressed: boolean;
  pausePressed: boolean;
}

export function applyStickDeadzone(raw: number, deadzone: number = 0.14): number {
  if (Math.abs(raw) < deadzone) return 0;
  const sign = Math.sign(raw);
  const mag = (Math.abs(raw) - deadzone) / (1 - deadzone);
  // Subtle non-linear response curve for precise high-speed steering
  return sign * Math.pow(Math.min(1, Math.max(0, mag)), 1.35);
}

export function normalizeGamepadState(pad: GamepadSnapshot | null): {
  input: CarInput;
  startHeld: boolean;
  cameraHeld: boolean;
} {
  if (!pad) {
    return {
      input: { throttle: 0, brake: 0, steer: 0, drift: false, boost: false },
      startHeld: false,
      cameraHeld: false,
    };
  }

  const axisSteer = -applyStickDeadzone(pad.axes[0] ?? 0, 0.14);
  const dpadLeft = pad.buttons[14]?.pressed ? 1 : 0;
  const dpadRight = pad.buttons[15]?.pressed ? -1 : 0;
  const steer = Math.max(-1, Math.min(1, axisSteer !== 0 ? axisSteer : dpadLeft + dpadRight));

  const rtValue = pad.buttons[7]?.value ?? 0;
  const btnA = pad.buttons[0]?.pressed ? 1 : 0;
  const throttle = Math.max(rtValue > 0.06 ? rtValue : 0, btnA);

  const ltValue = pad.buttons[6]?.value ?? 0;
  const btnX = pad.buttons[2]?.pressed ? 1 : 0;
  const brake = Math.max(ltValue > 0.06 ? ltValue : 0, btnX);

  const drift = Boolean(pad.buttons[1]?.pressed || pad.buttons[5]?.pressed);
  const boost = Boolean(pad.buttons[3]?.pressed || pad.buttons[4]?.pressed);
  const startHeld = Boolean(pad.buttons[9]?.pressed);
  const cameraHeld = Boolean(pad.buttons[8]?.pressed || pad.buttons[11]?.pressed);

  return {
    input: { throttle, brake, steer, drift, boost },
    startHeld,
    cameraHeld,
  };
}

export class HardwareGamepadPoller {
  private prevStartHeld = false;
  private prevCameraHeld = false;

  poll(): GamepadPollResult {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return {
        connectedName: null,
        input: { throttle: 0, brake: 0, steer: 0, drift: false, boost: false },
        startPressed: false,
        cameraPressed: false,
        pausePressed: false,
      };
    }

    const pads = navigator.getGamepads();
    let activePad: Gamepad | null = null;
    for (let i = 0; i < pads.length; i++) {
      const candidate = pads[i];
      if (candidate && candidate.connected) {
        activePad = candidate;
        break;
      }
    }

    const { input, startHeld, cameraHeld } = normalizeGamepadState(activePad);
    const startEdge = startHeld && !this.prevStartHeld;
    const cameraEdge = cameraHeld && !this.prevCameraHeld;
    this.prevStartHeld = startHeld;
    this.prevCameraHeld = cameraHeld;

    return {
      connectedName: activePad ? activePad.id.split('(')[0].trim() || 'Controller' : null,
      input,
      startPressed: startEdge,
      cameraPressed: cameraEdge,
      pausePressed: startEdge,
    };
  }
}
