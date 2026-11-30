'use client';

import { create } from 'zustand';
import type { User } from '@lilia/types';

interface AuthState {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  setUser: (user: User | null) => void;
  setToken: (token: string | null) => void;
  setLoading: (loading: boolean) => void;
  signOut: () => void;
}

/**
 * En mémoire seulement (ADM-09, audit admin du 29/11/2026) : le profil n'est
 * plus persisté dans le navigateur. `AuthProvider` le relit sur `GET /users/me`
 * quand la session Firebase est restaurée — voir `lib/session-profile.ts`.
 */
export const useAuthStore = create<AuthState>()((set) => ({
  user: null,
  token: null,
  isLoading: true,
  setUser: (user) => set({ user }),
  setToken: (token) => set({ token }),
  setLoading: (isLoading) => set({ isLoading }),
  signOut: () => set({ user: null, token: null }),
}));
