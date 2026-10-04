import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { AuthUser } from '../types';
import { authApi } from '../services/api/endpoints';

interface AuthState {
  token: string | null;
  user: AuthUser | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

// Session only: token persisted for desktop convenience, user hydrated from /me.
export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      token: null,
      user: null,
      login: async (email, password) => {
        const { token, user } = await authApi.login(email, password);
        localStorage.setItem('labtrack:token', token);
        set({ token, user });
      },
      logout: async () => {
        try { await authApi.logout(); } catch { /* offline logout still clears local session */ }
        localStorage.removeItem('labtrack:token');
        set({ token: null, user: null });
      },
    }),
    { name: 'labtrack:auth', partialize: (s) => ({ token: s.token, user: s.user }) as AuthState },
  ),
);
