'use client';

import { useEffect, useState } from 'react';

/**
 * Detecta rolagem vertical com histerese para evitar tremor no limite.
 */
export function useScrolled({ enterAt = 36, exitAt = 16, disabled = false } = {}) {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    if (disabled || typeof window === 'undefined') {
      return undefined;
    }

    let frameId = null;

    const update = () => {
      const y = window.scrollY || window.pageYOffset || 0;
      setScrolled((prev) => {
        if (!prev && y > enterAt) return true;
        if (prev && y < exitAt) return false;
        return prev;
      });
    };

    frameId = window.requestAnimationFrame(update);
    window.addEventListener('scroll', update, { passive: true });

    return () => {
      if (frameId !== null) {
        window.cancelAnimationFrame(frameId);
      }
      window.removeEventListener('scroll', update);
    };
  }, [enterAt, exitAt, disabled]);

  return disabled ? false : scrolled;
}
