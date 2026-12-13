import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface User {
  id: string;
  username: string;
  email?: string; // Made optional to match backend schema
  language?: string; // UI language preference from DB ('en' | 'he' | 'ru')
}

interface AuthState {
  user: User | null;
  setUser: (user: User) => void;
  clearAuth: () => void;
  isAuthenticated: () => boolean;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      setUser: (user) => set({ user }),
      clearAuth: () => set({ user: null }),
      isAuthenticated: () => !!get().user,
    }),
    {
      name: 'auth-storage',
      // Only persist user data, NOT token (token is in httpOnly cookie)
      partialize: (state) => ({
        user: state.user,
      }),
    }
  )
);

