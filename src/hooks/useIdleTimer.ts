/**
 * Agina POS - Auto-Lock Inactivity Hook
 */

import { useEffect, useRef } from 'react';
import { useAppStore } from '@/store/useAppStore';

export function useIdleTimer() {
  const { currentUser, isLocked, idleTimeoutMinutes, setIsLocked } = useAppStore();
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!currentUser || isLocked) {
      if (timerRef.current) clearTimeout(timerRef.current);
      return;
    }

    const timeoutMs = (idleTimeoutMinutes || 10) * 60 * 1000;

    const resetTimer = () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        setIsLocked(true);
      }, timeoutMs);
    };

    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'];
    events.forEach((e) => window.addEventListener(e, resetTimer));

    resetTimer();

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      events.forEach((e) => window.removeEventListener(e, resetTimer));
    };
  }, [currentUser, isLocked, idleTimeoutMinutes, setIsLocked]);
}
