import { useCallback, useEffect, useState } from 'react';

/**
 * "Install the app" (Phase PWA). Chrome and Edge (desktop and Android) fire `beforeinstallprompt`;
 * we keep that event and show the browser's own install dialog only when the person picks the item
 * in the profile menu. iPhone and iPad have no such event: the item opens short Safari instructions
 * instead. Browsers with neither (desktop Firefox, for example) show no item.
 */

export type InstallPlatform = 'ios' | 'android' | 'desktop';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

// Module-level, because the browser fires the event once, early, often before the menu exists.
let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installedNow = false;
let capturing = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());

const onBeforeInstallPrompt = (e: Event) => {
  e.preventDefault(); // no automatic mini-infobar: the menu item is the only way in
  deferredPrompt = e as BeforeInstallPromptEvent;
  emit();
};
const onAppInstalled = () => {
  deferredPrompt = null;
  installedNow = true;
  emit();
};

/** Starts listening once (main.tsx calls it before React renders; the hook calls it too). */
export function captureInstallPrompt(win: Window = window) {
  if (capturing) return;
  capturing = true;
  win.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
  win.addEventListener('appinstalled', onAppInstalled);
}

/** iPhone, iPod, iPad, and iPadOS that reports itself as a Mac but has a touch screen. */
export function detectPlatform(nav: Pick<Navigator, 'userAgent' | 'platform' | 'maxTouchPoints'> = navigator): InstallPlatform {
  const ua = nav.userAgent || '';
  if (/iPad|iPhone|iPod/i.test(ua) || (nav.platform === 'MacIntel' && (nav.maxTouchPoints || 0) > 1)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

/** Safari on iOS (Chrome, Firefox, Edge and in-app browsers there name themselves in the UA). */
export function isIosSafari(ua: string = navigator.userAgent): boolean {
  return /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\/|FBAN|FBAV|Instagram|Line\//i.test(ua);
}

/** Running as the installed app (no browser bar). */
export function isStandalone(win: Window = window): boolean {
  const standaloneMedia = typeof win.matchMedia === 'function' && win.matchMedia('(display-mode: standalone)').matches;
  return standaloneMedia || (win.navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export interface InstallApp {
  /** Show the menu item. */
  canInstall: boolean;
  isInstalled: boolean;
  platform: InstallPlatform;
  /** iOS only: Safari can add to the home screen; other iOS browsers are told to open Safari. */
  iosSafari: boolean;
  /** Opens the browser's install dialog, or (iOS) the instructions. */
  promptInstall: () => Promise<void>;
  instructionsOpen: boolean;
  closeInstructions: () => void;
}

export function useInstallApp(): InstallApp {
  const [, setVersion] = useState(0);
  const [standalone, setStandalone] = useState(() => isStandalone());
  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const platform = detectPlatform();

  useEffect(() => {
    captureInstallPrompt();
    const update = () => setVersion((v) => v + 1);
    listeners.add(update);
    const media = typeof window.matchMedia === 'function' ? window.matchMedia('(display-mode: standalone)') : null;
    const onMedia = () => setStandalone(isStandalone());
    media?.addEventListener?.('change', onMedia);
    return () => {
      listeners.delete(update);
      media?.removeEventListener?.('change', onMedia);
    };
  }, []);

  const isInstalled = standalone || installedNow;
  const canInstall = !isInstalled && (platform === 'ios' || deferredPrompt !== null);

  const promptInstall = useCallback(async () => {
    if (platform === 'ios') {
      setInstructionsOpen(true);
      return;
    }
    const event = deferredPrompt;
    if (!event) return;
    deferredPrompt = null; // the browser allows one prompt() per event
    emit();
    await event.prompt();
    await event.userChoice.catch(() => undefined);
  }, [platform]);
  const closeInstructions = useCallback(() => setInstructionsOpen(false), []);

  return {
    canInstall,
    isInstalled,
    platform,
    iosSafari: platform === 'ios' && isIosSafari(),
    promptInstall,
    instructionsOpen,
    closeInstructions,
  };
}

/** For tests. */
export const __test = {
  reset(win: Window = window) {
    win.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    win.removeEventListener('appinstalled', onAppInstalled);
    deferredPrompt = null;
    installedNow = false;
    capturing = false;
    listeners.clear();
  },
};
