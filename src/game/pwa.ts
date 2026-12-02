import { registerSW } from 'virtual:pwa-register';
import {
  detectIOSUserAgent,
  getInstallActionChannel,
  isRunningStandalone,
  type PwaInstallChannel,
} from './pwaHelpers';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export interface PwaStatusSnapshot {
  channel: PwaInstallChannel;
  isIOS: boolean;
  isOnline: boolean;
}

export function registerPwaServiceWorker(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  registerSW({
    immediate: true,
    onRegisterError(error) {
      console.warn('PWA service worker registration skipped:', error);
    },
  });
}

export class PwaInstallController {
  private deferredPrompt: BeforeInstallPromptEvent | null = null;
  private isInstalled = false;
  private readonly isIOS: boolean;
  private isOnline: boolean;
  private readonly onChange: (snapshot: PwaStatusSnapshot) => void;

  private readonly onBeforeInstallPrompt = (e: Event) => {
    e.preventDefault();
    this.deferredPrompt = e as BeforeInstallPromptEvent;
    this.emit();
  };

  private readonly onAppInstalled = () => {
    this.isInstalled = true;
    this.deferredPrompt = null;
    this.emit();
  };

  private readonly onOnline = () => {
    this.isOnline = true;
    this.emit();
  };

  private readonly onOffline = () => {
    this.isOnline = false;
    this.emit();
  };

  constructor(onChange: (snapshot: PwaStatusSnapshot) => void) {
    this.onChange = onChange;
    this.isInstalled = isRunningStandalone(window);
    this.isIOS = detectIOSUserAgent(window.navigator.userAgent);
    this.isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

    window.addEventListener('beforeinstallprompt', this.onBeforeInstallPrompt);
    window.addEventListener('appinstalled', this.onAppInstalled);
    window.addEventListener('online', this.onOnline);
    window.addEventListener('offline', this.onOffline);
    this.emit();
  }

  getSnapshot(): PwaStatusSnapshot {
    const channel = getInstallActionChannel({
      isStandalone: isRunningStandalone(window),
      isInstalled: this.isInstalled,
      hasDeferredPrompt: this.deferredPrompt !== null,
      isIOS: this.isIOS,
    });
    return {
      channel,
      isIOS: this.isIOS,
      isOnline: this.isOnline,
    };
  }

  async triggerInstall(): Promise<'accepted' | 'dismissed' | 'guide'> {
    if (!this.deferredPrompt) {
      return 'guide';
    }
    await this.deferredPrompt.prompt();
    const { outcome } = await this.deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      this.isInstalled = true;
      this.deferredPrompt = null;
      this.emit();
    }
    return outcome;
  }

  private emit() {
    this.onChange(this.getSnapshot());
  }

  dispose() {
    window.removeEventListener('beforeinstallprompt', this.onBeforeInstallPrompt);
    window.removeEventListener('appinstalled', this.onAppInstalled);
    window.removeEventListener('online', this.onOnline);
    window.removeEventListener('offline', this.onOffline);
  }
}
