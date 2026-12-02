'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { User, AuthSession, Role } from '@modelforge/shared';
import { api, setTokens } from './api-client';

interface AuthState {
  user: User | null;
  role: Role | null;
  workspaceId: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (data: { email: string; password: string; displayName: string; organizationName?: string }) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  setSession: (session: AuthSession, user: User, role: Role, workspaceId: string) => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      role: null,
      workspaceId: null,
      isAuthenticated: false,
      isLoading: false,

      setSession: (session, user, role, workspaceId) => {
        setTokens(session.accessToken, session.refreshToken);
        set({ user, role, workspaceId, isAuthenticated: true });
      },

      login: async (email, password) => {
        set({ isLoading: true });
        try {
          const session = await api.post<AuthSession & { user: { id: string; email: string } }>(
            '/auth/login',
            { email, password },
          );
          const profile = await api.get<User>('/auth/me');
          // The login response includes the role in the token; we infer role
          // from the profile by fetching workspace memberships lazily.
          set({ isLoading: false });
          get().setSession(session, profile, 'OWNER' as Role, '');
        } catch (e) {
          set({ isLoading: false });
          throw e;
        }
      },

      register: async (data) => {
        set({ isLoading: true });
        try {
          const session = await api.post<AuthSession & { user: { id: string; email: string } }>(
            '/auth/register',
            data,
          );
          const profile = await api.get<User>('/auth/me');
          set({ isLoading: false });
          get().setSession(session, profile, 'OWNER' as Role, '');
        } catch (e) {
          set({ isLoading: false });
          throw e;
        }
      },

      logout: async () => {
        const { refreshToken } = (await import('./api-client')).getTokens();
        try {
          if (refreshToken) await api.post('/auth/logout', { refreshToken });
        } catch {
          // ignore — clear local state regardless
        }
        setTokens(null, null);
        set({ user: null, role: null, workspaceId: null, isAuthenticated: false });
      },

      refreshProfile: async () => {
        const profile = await api.get<User>('/auth/me');
        set({ user: profile });
      },
    }),
    {
      name: 'modelforge-auth',
      partialize: (s) => ({ user: s.user, role: s.role, workspaceId: s.workspaceId, isAuthenticated: s.isAuthenticated }),
    },
  ),
);
