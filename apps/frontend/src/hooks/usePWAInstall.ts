import { useState, useEffect, useCallback } from 'react';
import { useNotificationStore } from '../store/notificationStore';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/**
 * Hook for managing PWA installation
 */
export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const {
    installPromptAvailable,
    isInstalled,
    setInstallPromptAvailable,
    setIsInstalled,
  } = useNotificationStore();

  /**
   * Check if app is running as installed PWA
   */
  const checkIsInstalled = useCallback((): boolean => {
    // Check display-mode
    if (window.matchMedia('(display-mode: standalone)').matches) {
      return true;
    }

    // iOS Safari standalone mode
    if ((window.navigator as Navigator & { standalone?: boolean }).standalone === true) {
      return true;
    }

    // Android TWA (Trusted Web Activity)
    if (document.referrer.includes('android-app://')) {
      return true;
    }

    return false;
  }, []);

  useEffect(() => {
    // Check initial install status
    const installed = checkIsInstalled();
    setIsInstalled(installed);

    // Listen for beforeinstallprompt event
    const handleBeforeInstallPrompt = (e: Event) => {
      // Prevent the mini-infobar from appearing on mobile
      e.preventDefault();

      // Store the event so it can be triggered later
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setInstallPromptAvailable(true);

      console.log('[PWA] Install prompt available');
    };

    // Listen for app installed event
    const handleAppInstalled = () => {
      console.log('[PWA] App was installed');
      setDeferredPrompt(null);
      setInstallPromptAvailable(false);
      setIsInstalled(true);
    };

    // Listen for display mode changes
    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const handleDisplayModeChange = (e: MediaQueryListEvent) => {
      setIsInstalled(e.matches);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    mediaQuery.addEventListener('change', handleDisplayModeChange);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      mediaQuery.removeEventListener('change', handleDisplayModeChange);
    };
  }, [checkIsInstalled, setInstallPromptAvailable, setIsInstalled]);

  /**
   * Trigger the install prompt
   */
  const promptInstall = useCallback(async (): Promise<{
    outcome: 'accepted' | 'dismissed' | 'unavailable';
  }> => {
    if (!deferredPrompt) {
      console.log('[PWA] Install prompt not available');
      return { outcome: 'unavailable' };
    }

    // Show the prompt
    deferredPrompt.prompt();

    // Wait for the user to respond
    const { outcome } = await deferredPrompt.userChoice;

    console.log('[PWA] User response:', outcome);

    // Clear the deferred prompt
    setDeferredPrompt(null);
    setInstallPromptAvailable(false);

    if (outcome === 'accepted') {
      // App will be installed, appinstalled event will fire
    }

    return { outcome };
  }, [deferredPrompt, setInstallPromptAvailable]);

  /**
   * Get iOS installation instructions
   */
  const getIOSInstructions = useCallback((): string[] => {
    const isChrome = /CriOS/.test(navigator.userAgent);
    const isSafari = /Safari/.test(navigator.userAgent) && !/Chrome/.test(navigator.userAgent);

    if (isChrome) {
      return [
        'Tap the Share button in the address bar',
        'Select "Add to Home Screen"',
        'Tap "Add" to install',
      ];
    }

    if (isSafari) {
      return [
        'Tap the Share button at the bottom of the screen',
        'Scroll down and tap "Add to Home Screen"',
        'Tap "Add" in the top right corner',
      ];
    }

    return [
      'Open this page in Safari or Chrome',
      'Tap the Share button',
      'Select "Add to Home Screen"',
    ];
  }, []);

  /**
   * Check if running on iOS
   */
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);

  /**
   * Check if running on Android
   */
  const isAndroid = /Android/.test(navigator.userAgent);

  /**
   * Check if PWA features are supported
   */
  const isPWASupported = 'serviceWorker' in navigator;

  return {
    // State
    isInstalled,
    installPromptAvailable,
    isIOS,
    isAndroid,
    isPWASupported,

    // Actions
    promptInstall,
    getIOSInstructions,

    // Can show native install prompt (Android/Chrome)
    canShowNativePrompt: installPromptAvailable && !!deferredPrompt,
  };
}
