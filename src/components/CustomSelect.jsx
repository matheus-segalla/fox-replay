'use client';

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';

/**
 * Seletor dropdown customizado padronizado para todo o site Fox Replay.
 * Utiliza React Portal (document.body) + position: fixed para NUNCA ser cortado por
 * overflow-hidden ou overflow-y-auto dentro de modais, sobrepondo qualquer camada.
 *
 * @param {Object} props
 * @param {string} props.value - Valor selecionado atualmente
 * @param {(valor: string) => void} props.onChange - Callback ao selecionar uma opção
 * @param {Array<{value: string, label: string}>} props.options - Lista de opções
 * @param {string} [props.placeholder='Selecione...'] - Texto quando nada está selecionado
 * @param {'light'|'dark'} [props.theme='light'] - Tema visual
 * @param {boolean} [props.disabled=false] - Desabilita interações
 * @param {string} [props.ariaLabel] - Rótulo de acessibilidade
 * @param {string} [props.className=''] - Classes extras no container raiz
 * @param {string} [props.buttonClassName=''] - Classes extras no botão gatilho
 */
export default function CustomSelect({
    value,
    onChange,
    options = [],
    placeholder = 'Selecione...',
    theme = 'dark',
    disabled = false,
    ariaLabel,
    className = '',
    buttonClassName = '',
}) {
    const [aberto, setAberto] = useState(false);
    const [coords, setCoords] = useState(null);
    const containerRef = useRef(null);
    const dropdownRef = useRef(null);
    const rafRef = useRef(null);

    const opcaoSelecionada = useMemo(
        () => options.find((opt) => String(opt.value) === String(value)) || null,
        [options, value]
    );

    const atualizarPosicao = useCallback(() => {
        if (!containerRef.current) return;
        const rect = containerRef.current.getBoundingClientRect();
        const espacoAbaixo = window.innerHeight - rect.bottom;
        const abrirParaCima = espacoAbaixo < 200 && rect.top > espacoAbaixo;

        setCoords({
            left: rect.left,
            width: rect.width,
            top: abrirParaCima ? undefined : rect.bottom + 6,
            bottom: abrirParaCima ? window.innerHeight - rect.top + 6 : undefined,
        });
    }, []);

    const alternarAberto = () => {
        if (disabled) return;
        if (!aberto) {
            atualizarPosicao();
            setAberto(true);
        } else {
            setAberto(false);
        }
    };

    useEffect(() => {
        if (!aberto) return;

        const onKeyDown = (e) => {
            if (e.key === 'Escape') setAberto(false);
        };

        const onPointerDown = (e) => {
            const clicouNoBotao = containerRef.current && containerRef.current.contains(e.target);
            const clicouNoMenu = dropdownRef.current && dropdownRef.current.contains(e.target);
            if (!clicouNoBotao && !clicouNoMenu) {
                setAberto(false);
            }
        };

        const onScrollOuResize = (e) => {
            // Não fecha se o scroll estiver acontecendo dentro do próprio menu
            if (dropdownRef.current && e?.target && dropdownRef.current.contains(e.target)) {
                return;
            }
            if (rafRef.current !== null) return;
            rafRef.current = window.requestAnimationFrame(() => {
                rafRef.current = null;
                atualizarPosicao();
            });
        };

        window.addEventListener('keydown', onKeyDown);
        document.addEventListener('mousedown', onPointerDown);
        document.addEventListener('touchstart', onPointerDown, { passive: true });
        window.addEventListener('scroll', onScrollOuResize, { capture: true, passive: true });
        window.addEventListener('resize', onScrollOuResize, { passive: true });

        return () => {
            if (rafRef.current !== null) {
                window.cancelAnimationFrame(rafRef.current);
                rafRef.current = null;
            }
            window.removeEventListener('keydown', onKeyDown);
            document.removeEventListener('mousedown', onPointerDown);
            document.removeEventListener('touchstart', onPointerDown);
            window.removeEventListener('scroll', onScrollOuResize, true);
            window.removeEventListener('resize', onScrollOuResize);
        };
    }, [aberto, atualizarPosicao]);

    const isDark = theme !== 'light';

    const estiloBotaoBase = isDark
        ? 'bg-[#0B0C0E] border-[#2D3139] text-[#ECF0F5] hover:border-[#8A93A2]'
        : 'bg-[#18191C] border-[#2D3139] text-[#ECF0F5] hover:border-[#8A93A2]';

    const estiloBotaoAberto = 'border-[#F8A902] ring-2 ring-[#F8A902]/20';

    const estiloDropdown =
        'bg-[#18191C]/95 backdrop-blur-md text-[#ECF0F5] border border-[#2D3139] shadow-2xl';

    const menuPortal =
        aberto && coords && typeof document !== 'undefined'
            ? createPortal(
                  <div
                      ref={dropdownRef}
                      role="listbox"
                      style={{
                          position: 'fixed',
                          left: `${coords.left}px`,
                          width: `${coords.width}px`,
                          top: coords.top !== undefined ? `${coords.top}px` : undefined,
                          bottom: coords.bottom !== undefined ? `${coords.bottom}px` : undefined,
                          zIndex: 9999,
                      }}
                      className={`rounded-2xl p-1.5 animate-dropdown-enter ${estiloDropdown}`}
                  >
                      <div className="flex flex-col gap-0.5 max-h-[220px] overflow-y-auto overscroll-contain scrollbar-none">
                          {options.length === 0 ? (
                              <div className="px-3 py-2.5 text-xs text-center text-[#8A93A2]">
                                  Nenhuma opção disponível
                              </div>
                          ) : (
                              options.map((opt) => {
                                  const selecionado = String(opt.value) === String(value);
                                  const itemClass = selecionado
                                      ? 'bg-[#F8A902] text-[#0B0C0E] font-bold'
                                      : 'text-[#C4CCD8] hover:bg-[#22242A] hover:text-[#ECF0F5]';

                                  return (
                                      <button
                                          key={String(opt.value)}
                                          type="button"
                                          role="option"
                                          aria-selected={selecionado}
                                          onClick={() => {
                                              onChange(opt.value);
                                              setAberto(false);
                                          }}
                                          className={`w-full px-3 py-2 rounded-lg text-xs font-semibold transition-colors flex items-center justify-between gap-2 text-left cursor-pointer ${itemClass}`}
                                      >
                                          <span className="truncate">{opt.label}</span>
                                          {selecionado && <span className="text-[11px] shrink-0">✓</span>}
                                      </button>
                                  );
                              })
                          )}
                      </div>
                  </div>,
                  document.body
              )
            : null;

    return (
        <div ref={containerRef} className={`relative w-full ${className}`}>
            <button
                type="button"
                disabled={disabled}
                aria-label={ariaLabel}
                aria-expanded={aberto}
                onClick={alternarAberto}
                className={`btn-fox-secondary w-full px-3.5 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 text-left min-h-[40px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${estiloBotaoBase} ${
                    aberto ? estiloBotaoAberto : ''
                } ${buttonClassName}`}
            >
                <span className={`truncate ${!opcaoSelecionada ? 'text-[#8A93A2]' : ''}`}>
                    {opcaoSelecionada ? opcaoSelecionada.label : placeholder}
                </span>
                <span className={`text-[10px] shrink-0 transition-transform duration-200 opacity-60 ${aberto ? 'rotate-180' : ''}`}>
                    ▾
                </span>
            </button>

            {menuPortal}
        </div>
    );
}
