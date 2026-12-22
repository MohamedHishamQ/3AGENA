/**
 * Agina POS - Global App State (Zustand)
 */

import { create } from 'zustand';
import { SafeUser, ShiftInfo } from '@/types/api';

interface AppState {
  currentUser: SafeUser | null;
  currentShift: ShiftInfo | null;
  isLocked: boolean;
  isSetupComplete: boolean;
  idleTimeoutMinutes: number;

  setCurrentUser: (user: SafeUser | null) => void;
  setCurrentShift: (shift: ShiftInfo | null) => void;
  setIsLocked: (locked: boolean) => void;
  setIsSetupComplete: (complete: boolean) => void;
  setIdleTimeoutMinutes: (minutes: number) => void;
  logout: () => void;
}

export const useAppStore = create<AppState>((set) => ({
  currentUser: null,
  currentShift: null,
  isLocked: false,
  isSetupComplete: true,
  idleTimeoutMinutes: 10,

  setCurrentUser: (user) => set({ currentUser: user }),
  setCurrentShift: (shift) => set({ currentShift: shift }),
  setIsLocked: (locked) => set({ isLocked: locked }),
  setIsSetupComplete: (complete) => set({ isSetupComplete: complete }),
  setIdleTimeoutMinutes: (minutes) => set({ idleTimeoutMinutes: minutes }),
  logout: () => {
    window.api?.auth?.logout().catch(() => {});
    set({ currentUser: null, isLocked: false });
  },
}));
