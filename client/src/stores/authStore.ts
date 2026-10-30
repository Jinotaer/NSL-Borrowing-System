import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { AuthUser, UserPosition } from '../types';
import { authApi } from '../services/api/endpoints';
import { TOKEN_STORAGE_KEY } from '../services/api/client';

interface AuthState {
  token: string | null;
  user: AuthUser | null;
  login: (email: string, password: string) => Promise<void>;
  register: (input: { fullName: string; idNumber: string; email: string; password: string; position?: UserPosition }) => Promise<void>;
  setup: (input: { fullName: string; idNumber: string; email: string; password: string; position?: UserPosition }) => Promise<void>;
  setUser: (user: AuthUser) => void;
  logout: () => Promise<void>;
  clearSession: () => void;
  hydrate: () => Promise<void>;
}

// Session only: token persisted for desktop convenience, then validated against
// /auth/me on boot so an expired token cannot keep shadowing the login screen.
export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      token: null,
      user: null,
      login: async (email, password) => {
        const { token, user } = await authApi.login(email, password);
        localStorage.setItem(TOKEN_STORAGE_KEY, token);
        set({ token, user });
      },
      register: async (input) => {
        const { token, user } = await authApi.register(input);
        localStorage.setItem(TOKEN_STORAGE_KEY, token);
        set({ token, user });
      },
      setup: async (input) => {
        const { token, user } = await authApi.setup(input);
        localStorage.setItem(TOKEN_STORAGE_KEY, token);
        set({ token, user });
      },
      setUser: (user) => set({ user }),
      logout: async () => {
        try { await authApi.logout(); } catch { /* offline logout still clears local session */ }
        get().clearSession();
      },
      // Clears both copies: the axios interceptor reads the bare key, the guard
      // reads the persisted store. Dropping only one leaves the app half-logged-in.
      clearSession: () => {
        localStorage.removeItem(TOKEN_STORAGE_KEY);
        set({ token: null, user: null });
      },
      hydrate: async () => {
        if (!get().token) return;
        try {
          const { user } = await authApi.me();
          set({ user });
        } catch (err) {
          // 401/403 already cleared the session via the axios interceptor.
          // Anything else (API down, offline) must keep the persisted session:
          // this is an offline-first app, a dead backend is not a logout.
          const status = (err as { response?: { status?: number } })?.response?.status;
          if (status === 401 || status === 403) get().clearSession();
        }
      },
    }),
    {
      name: 'labtrack:auth',
      partialize: (s) => ({ token: s.token, user: s.user }) as AuthState,
      // A persisted store blob can outlive the bare token key (partial site-data
      // clears, another tab's logout). Re-mirror on boot so the interceptor
      // never sends an unauthenticated request while the guard thinks we're in.
      onRehydrateStorage: () => (state) => {
        if (state?.token) localStorage.setItem(TOKEN_STORAGE_KEY, state.token);
      },
    },
  ),
);
