import { useMemo, useEffect, useState } from 'react';
import { RouterProvider } from '@tanstack/react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { persistQueryClient } from '@tanstack/react-query-persist-client';
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister';
import { ThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import { CacheProvider } from '@emotion/react';
import createCache from '@emotion/cache';
import rtlPlugin from 'stylis-plugin-rtl';
import { prefixer } from 'stylis';
import { router } from './router';
import { createAppTheme } from './theme';
import { useLanguageStore, type Language } from './store/languageStore';
import { useAuthStore } from './store/authStore';
import { authApi } from './services/api';
import { InstallPrompt } from './components/PWA/InstallPrompt';
import { registerSW } from 'virtual:pwa-register';
import { useQuery } from '@tanstack/react-query';

const UPDATE_POLL_INTERVAL_MS = 30 * 60 * 1000;
const UPDATE_MIN_INTERVAL_MS = 60 * 1000;

// Export queryClient so it can be used for cache clearing on logout
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60 * 1000, // 1 minute
      retry: 1,
      gcTime: 1000 * 60 * 60 * 24, // 24 hours (cacheTime in v4)
    },
  },
});

// Create a persister for localStorage
const persister = createSyncStoragePersister({
  storage: window.localStorage,
  key: 'REACT_QUERY_CACHE',
});

// Persist the QueryClient cache to localStorage
persistQueryClient({
  queryClient,
  persister,
  maxAge: 1000 * 60 * 60 * 24, // 24 hours
});

// Create LTR cache (default)
const ltrCache = createCache({
  key: 'mui',
});

// Create RTL cache with stylis plugin
const rtlCache = createCache({
  key: 'muirtl',
  stylisPlugins: [prefixer, rtlPlugin],
});

// Poll for SW updates so long-lived sessions discover deploys; the lib handles the
// reload itself once a new SW activates (registerType: 'autoUpdate' in vite.config.ts).
registerSW({
  onOfflineReady() {
    console.log('[PWA] App ready to work offline');
  },
  onRegistered(registration) {
    console.log('[PWA] Service worker registered:', registration);
    if (!registration) return;

    let lastUpdateAt = 0;
    const triggerUpdate = () => {
      const now = Date.now();
      if (now - lastUpdateAt < UPDATE_MIN_INTERVAL_MS) return;
      lastUpdateAt = now;
      registration.update().catch(() => {});
    };

    setInterval(triggerUpdate, UPDATE_POLL_INTERVAL_MS);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') triggerUpdate();
    });
  },
  onRegisterError(error) {
    console.error('[PWA] Service worker registration failed:', error);
  },
});

// Inner component that uses react-query hooks - must be inside QueryClientProvider
function AppContent() {
  const { user, setUser, isAuthenticated } = useAuthStore();
  const [showInstallPrompt, setShowInstallPrompt] = useState(false);

  // Fetch fresh user info (includes the saved language preference)
  const { data: me } = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: authApi.getMe,
    enabled: isAuthenticated(),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  // Apply the DB-stored language preference (source of truth across devices)
  useEffect(() => {
    if (!me?.language || !['en', 'he', 'ru'].includes(me.language)) return;
    const { language, setLanguage } = useLanguageStore.getState();
    if (me.language !== language) {
      setLanguage(me.language as Language);
    }
    if (user && me.language !== user.language) {
      setUser({ ...user, language: me.language });
    }
  }, [me, user, setUser]);

  // Show install prompt after user logs in (with delay)
  useEffect(() => {
    if (isAuthenticated()) {
      // Check if user dismissed the prompt this session
      const dismissed = sessionStorage.getItem('pwa-install-dismissed');
      if (!dismissed) {
        // Show prompt after 5 seconds
        const timer = setTimeout(() => setShowInstallPrompt(true), 5000);
        return () => clearTimeout(timer);
      }
    } else {
      setShowInstallPrompt(false);
    }
  }, [isAuthenticated]);

  return (
    <>
      <RouterProvider router={router} />
      {/* PWA Install Prompt - shown to authenticated users */}
      {showInstallPrompt && (
        <InstallPrompt
          position="bottom"
          onDismiss={() => setShowInstallPrompt(false)}
        />
      )}
    </>
  );
}

function App() {
  const { direction, initializeFromI18n } = useLanguageStore();

  // Initialize language from i18n on first render
  useEffect(() => {
    initializeFromI18n();
  }, [initializeFromI18n]);

  // Memoize theme based on direction
  const theme = useMemo(() => createAppTheme(direction), [direction]);

  // Select appropriate cache for RTL/LTR
  const emotionCache = direction === 'rtl' ? rtlCache : ltrCache;

  return (
    <CacheProvider value={emotionCache}>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider theme={theme}>
          <CssBaseline />
          <AppContent />
        </ThemeProvider>
      </QueryClientProvider>
    </CacheProvider>
  );
}

export default App;
