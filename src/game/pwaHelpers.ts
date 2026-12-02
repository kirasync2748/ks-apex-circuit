export type PwaInstallChannel = 'hidden' | 'native' | 'ios' | 'guide';

export interface PwaInstallEvalInput {
  isStandalone: boolean;
  isInstalled: boolean;
  hasDeferredPrompt: boolean;
  isIOS: boolean;
}

export function detectIOSUserAgent(userAgent: string): boolean {
  return /iphone|ipad|ipod/i.test(userAgent);
}

export function isRunningStandalone(win: Window = window): boolean {
  const matchStandalone = win.matchMedia?.('(display-mode: standalone)')?.matches ?? false;
  const navigatorStandalone =
    (win.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return Boolean(matchStandalone || navigatorStandalone);
}

export function getInstallActionChannel(input: PwaInstallEvalInput): PwaInstallChannel {
  if (input.isStandalone || input.isInstalled) {
    return 'hidden';
  }
  if (input.hasDeferredPrompt) {
    return 'native';
  }
  if (input.isIOS) {
    return 'ios';
  }
  return 'guide';
}
