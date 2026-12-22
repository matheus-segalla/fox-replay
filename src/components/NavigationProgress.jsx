'use client';

import React, { useEffect, useState, useRef, useCallback, Suspense } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

const MAX_SAFETY_TIMEOUT_MS = 10_000;

function BarraProgressoInterna() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [visivel, setVisivel] = useState(false);
  const [finalizando, setFinalizando] = useState(false);
  const [progresso, setProgresso] = useState(0);
  const timerRef = useRef(null);
  const hideTimerRef = useRef(null);
  const safetyTimerRef = useRef(null);
  const deferStartTimerRef = useRef(null);
  const rotaAtualRef = useRef('');

  const rotaAtual = `${pathname}?${searchParams?.toString() || ''}`;

  const limparTimers = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (safetyTimerRef.current) {
      clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
    if (deferStartTimerRef.current) {
      clearTimeout(deferStartTimerRef.current);
      deferStartTimerRef.current = null;
    }
  }, []);

  const iniciarProgresso = useCallback(() => {
    limparTimers();
    setFinalizando(false);
    setVisivel(true);
    setProgresso(18);

    timerRef.current = setInterval(() => {
      setProgresso((prev) => {
        if (prev >= 88) return prev;
        return prev + (prev < 55 ? 10 : 3);
      });
    }, 180);

    safetyTimerRef.current = setTimeout(() => {
      limparTimers();
      setVisivel(false);
      setFinalizando(false);
      setProgresso(0);
    }, MAX_SAFETY_TIMEOUT_MS);
  }, [limparTimers]);

  // Finaliza a barra quando a rota muda
  useEffect(() => {
    if (rotaAtualRef.current && rotaAtualRef.current !== rotaAtual) {
      limparTimers();
      const tStart = setTimeout(() => {
        setProgresso(100);
        setFinalizando(true);
        hideTimerRef.current = setTimeout(() => {
          setVisivel(false);
          setFinalizando(false);
          setProgresso(0);
        }, 280);
      }, 0);
      rotaAtualRef.current = rotaAtual;
      return () => clearTimeout(tStart);
    }
    rotaAtualRef.current = rotaAtual;
  }, [rotaAtual, limparTimers]);

  useEffect(() => {
    const onDocumentClick = (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }
      const anchor = e.target?.closest?.('a[href]');
      if (!anchor) return;
      if (anchor.target && anchor.target !== '_self') return;
      if (anchor.hasAttribute('download')) return;

      const href = anchor.getAttribute('href') || '';
      if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) {
        return;
      }

      try {
        const urlDestino = new URL(anchor.href, window.location.origin);
        if (urlDestino.origin !== window.location.origin) return;
        const destino = `${urlDestino.pathname}${urlDestino.search}`;
        const atual = `${window.location.pathname}${window.location.search}`;
        if (destino !== atual) {
          iniciarProgresso();
        }
      } catch {}
    };

    const originalPushState = window.history.pushState.bind(window.history);
    window.history.pushState = function (...args) {
      const urlArg = args[2];
      if (typeof urlArg === 'string' && urlArg.trim() !== '') {
        try {
          const urlDestino = new URL(urlArg, window.location.href);
          if (urlDestino.origin === window.location.origin) {
            const destinoSemHash = `${urlDestino.pathname}${urlDestino.search}`;
            const atualSemHash = `${window.location.pathname}${window.location.search}`;
            if (destinoSemHash !== atualSemHash) {
              if (deferStartTimerRef.current) {
                clearTimeout(deferStartTimerRef.current);
              }
              deferStartTimerRef.current = setTimeout(() => {
                deferStartTimerRef.current = null;
                iniciarProgresso();
              }, 0);
            }
          }
        } catch {}
      }
      return originalPushState(...args);
    };

    document.addEventListener('click', onDocumentClick, true);
    return () => {
      document.removeEventListener('click', onDocumentClick, true);
      window.history.pushState = originalPushState;
      limparTimers();
    };
  }, [iniciarProgresso, limparTimers]);

  if (!visivel) return null;

  return (
    <div
      aria-hidden="true"
      className={`fixed top-0 left-0 right-0 z-[9999] h-[3px] pointer-events-none bg-transparent transition-opacity duration-250 ease-out ${
        finalizando ? 'opacity-0' : 'opacity-100'
      }`}
    >
      <div
        className="h-full w-full bg-gradient-to-r from-[#D67403] via-[#F8A902] to-[#FCDC0B] shadow-[0_0_12px_rgba(248,169,2,0.75)] transition-transform duration-200 ease-out will-change-transform"
        style={{
          transform: `scaleX(${Math.max(0, Math.min(1, progresso / 100))})`,
          transformOrigin: 'left',
        }}
      />
    </div>
  );
}

export default function NavigationProgress() {
  return (
    <Suspense fallback={null}>
      <BarraProgressoInterna />
    </Suspense>
  );
}
