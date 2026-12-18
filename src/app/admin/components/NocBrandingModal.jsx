'use client';

import React, { useEffect, useRef, useState } from 'react';
import { fetchComToken } from '@/lib/apiClient';

const DEFAULT_LOGO_FALLBACK = '/images/logo-fox-escudo.png?v=2026-shield-v3';
const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

export default function NocBrandingModal({
  aberto,
  onClose,
  onToast,
  onRequestConfirm,
}) {
  const inputRef = useRef(null);
  const [carregando, setCarregando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [restaurando, setRestaurando] = useState(false);
  const [erro, setErro] = useState('');

  const [logoAtivaUrl, setLogoAtivaUrl] = useState(DEFAULT_LOGO_FALLBACK);
  const [isCustom, setIsCustom] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(null);

  const [arquivoSelecionado, setArquivoSelecionado] = useState(null);
  const [previewLocalUrl, setPreviewLocalUrl] = useState(null);

  useEffect(() => {
    if (!aberto) return;

    let cancelado = false;

    async function carregarBranding() {
      try {
        const data = await fetchComToken('/api/admin/branding', { cache: 'no-store' });
        if (cancelado || !data) return;
        setLogoAtivaUrl(data.videoLogoUrl || DEFAULT_LOGO_FALLBACK);
        setIsCustom(Boolean(data.isCustom));
        setUpdatedAt(data.updatedAt || null);
        setErro('');
      } catch (err) {
        if (!cancelado) {
          setErro(err?.message || 'Não foi possível carregar a logo atual.');
        }
      } finally {
        if (!cancelado) setCarregando(false);
      }
    }

    carregarBranding();

    return () => {
      cancelado = true;
    };
  }, [aberto]);

  useEffect(() => {
    return () => {
      if (previewLocalUrl) {
        URL.revokeObjectURL(previewLocalUrl);
      }
    };
  }, [previewLocalUrl]);

  useEffect(() => {
    if (!aberto) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !salvando && !restaurando) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [aberto, salvando, restaurando, onClose]);

  if (!aberto) return null;

  const limparSelecaoLocal = () => {
    if (previewLocalUrl) {
      URL.revokeObjectURL(previewLocalUrl);
    }
    setPreviewLocalUrl(null);
    setArquivoSelecionado(null);
    if (inputRef.current) inputRef.current.value = '';
  };

  const handleSelecionarArquivo = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErro('');

    if (!ALLOWED_TYPES.includes(file.type)) {
      setErro('Formato inválido. Envie PNG, JPG ou WebP.');
      if (inputRef.current) inputRef.current.value = '';
      return;
    }

    if (file.size > MAX_BYTES) {
      setErro('Arquivo acima do limite de 5 MB.');
      if (inputRef.current) inputRef.current.value = '';
      return;
    }

    if (previewLocalUrl) {
      URL.revokeObjectURL(previewLocalUrl);
    }
    setArquivoSelecionado(file);
    setPreviewLocalUrl(URL.createObjectURL(file));
  };

  const handleSalvar = async () => {
    if (!arquivoSelecionado || salvando) return;
    setErro('');
    setSalvando(true);
    try {
      const formData = new FormData();
      formData.append('file', arquivoSelecionado);

      const res = await fetchComToken('/api/admin/branding', {
        method: 'POST',
        body: formData,
      });

      setLogoAtivaUrl(res.videoLogoUrl || DEFAULT_LOGO_FALLBACK);
      setIsCustom(Boolean(res.isCustom));
      setUpdatedAt(res.updatedAt || new Date().toISOString());
      limparSelecaoLocal();
      onToast?.('Logo dos vídeos atualizada globalmente!');
    } catch (err) {
      setErro(err?.message || 'Falha ao enviar a nova logo.');
    } finally {
      setSalvando(false);
    }
  };

  const executarRestaurarPadrao = async () => {
    setErro('');
    setRestaurando(true);
    try {
      const res = await fetchComToken('/api/admin/branding', {
        method: 'DELETE',
      });
      setLogoAtivaUrl(res.videoLogoUrl || DEFAULT_LOGO_FALLBACK);
      setIsCustom(false);
      setUpdatedAt(res.updatedAt || new Date().toISOString());
      limparSelecaoLocal();
      onToast?.('Logo padrão da Fox Replay restaurada!');
    } catch (err) {
      setErro(err?.message || 'Falha ao restaurar logo padrão.');
    } finally {
      setRestaurando(false);
    }
  };

  const handlePedirRestauracao = () => {
    if (restaurando || !isCustom) return;
    if (onRequestConfirm) {
      onRequestConfirm({
        titulo: 'Restaurar logo padrão Fox Replay?',
        mensagem:
          'A logo customizada atual será removida e todos os novos previews e downloads voltarão a usar o escudo padrão da Fox Replay.',
        textoConfirmar: 'Restaurar padrão',
        perigoso: false,
        onConfirm: executarRestaurarPadrao,
      });
    } else {
      executarRestaurarPadrao();
    }
  };

  const logoExibida = previewLocalUrl || logoAtivaUrl || DEFAULT_LOGO_FALLBACK;
  const atualizadoFormatado = updatedAt
    ? new Date(updatedAt).toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget && !salvando && !restaurando) onClose();
      }}
    >
      <div className="w-full max-w-2xl bg-zinc-900 border border-zinc-800 rounded-3xl shadow-2xl overflow-hidden my-auto">
        {/* HEADER */}
        <div className="px-6 py-4 border-b border-zinc-800 flex items-center justify-between gap-3">
          <div>
            <span className="text-[10px] font-black uppercase tracking-widest text-amber-400">
              Identidade Visual dos Vídeos
            </span>
            <h2 className="text-base font-black text-white uppercase tracking-tight">
              Logo Fox Replay (Preview &amp; Download)
            </h2>
          </div>
          <button
            type="button"
            disabled={salvando || restaurando}
            onClick={onClose}
            aria-label="Fechar modal"
            className="w-9 h-9 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-sm font-bold flex items-center justify-center cursor-pointer disabled:opacity-50"
          >
            ✕
          </button>
        </div>

        {/* CONTEÚDO */}
        <div className="p-6 space-y-5">
          <p className="text-xs text-zinc-400 leading-relaxed">
            Substitua a imagem exibida no canto superior esquerdo de todos os vídeos (player de
            preview e arquivo MP4 exportado para download). Recomendado: <strong className="text-zinc-200">PNG com fundo transparente</strong> (1024×1024px, até 5 MB).
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-stretch">
            {/* COLUNA ESQUERDA: LOGO ATUAL / UPLOAD */}
            <div className="sm:col-span-7 flex flex-col justify-between gap-4">
              <div className="rounded-2xl bg-zinc-950 border border-zinc-800 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                    {previewLocalUrl ? 'Prévia da nova imagem' : 'Logo ativa atualmente'}
                  </span>
                  <span
                    className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full border ${
                      previewLocalUrl
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                        : isCustom
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                        : 'bg-zinc-800 text-zinc-300 border-zinc-700'
                    }`}
                  >
                    {previewLocalUrl
                      ? 'Não salva'
                      : isCustom
                      ? 'Personalizada'
                      : 'Padrão Fox Replay'}
                  </span>
                </div>

                {/* QUADRO COM FUNDO XADREZ SUTIL PARA DESTACAR TRANSPARÊNCIA */}
                <div className="h-40 rounded-xl border border-zinc-800 bg-[radial-gradient(#27272a_1px,transparent_1px)] [background-size:12px_12px] bg-zinc-950 flex items-center justify-center p-4 relative overflow-hidden">
                  {carregando ? (
                    <span className="text-xs text-zinc-500 animate-pulse">Carregando...</span>
                  ) : (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={logoExibida}
                      alt="Logo Fox Replay nos vídeos"
                      className="max-h-full max-w-full object-contain drop-shadow-[0_4px_12px_rgba(0,0,0,0.85)]"
                    />
                  )}
                </div>

                {atualizadoFormatado && !previewLocalUrl && (
                  <p className="text-[11px] text-zinc-500">
                    Última atualização: <span className="text-zinc-300">{atualizadoFormatado}</span>
                  </p>
                )}

                {arquivoSelecionado && (
                  <div className="flex items-center justify-between gap-2 text-[11px] bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2">
                    <span className="text-zinc-300 truncate">{arquivoSelecionado.name}</span>
                    <button
                      type="button"
                      onClick={limparSelecaoLocal}
                      className="text-zinc-400 hover:text-white font-bold shrink-0 cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={inputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleSelecionarArquivo}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={salvando || restaurando}
                  onClick={() => inputRef.current?.click()}
                  className="flex-1 text-xs font-bold bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-white px-4 py-2.5 rounded-xl transition-all cursor-pointer disabled:opacity-50"
                >
                  {arquivoSelecionado ? 'Escolher outra imagem' : 'Selecionar nova imagem'}
                </button>

                {isCustom && (
                  <button
                    type="button"
                    disabled={salvando || restaurando}
                    onClick={handlePedirRestauracao}
                    className="text-xs font-bold bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 hover:text-amber-300 px-3.5 py-2.5 rounded-xl transition-all cursor-pointer disabled:opacity-50"
                  >
                    {restaurando ? 'Restaurando...' : 'Restaurar padrão'}
                  </button>
                )}
              </div>
            </div>

            {/* COLUNA DIREITA: MINI PRÉVIA 9:16 DO TOPO DO VÍDEO */}
            <div className="sm:col-span-5 flex flex-col items-center justify-center rounded-2xl bg-zinc-950/70 border border-zinc-800/80 p-4">
              <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 mb-2">
                Simulação no Vídeo (9:16)
              </span>
              <div className="w-[148px] aspect-[9/16] rounded-2xl bg-gradient-to-b from-zinc-800 via-zinc-900 to-zinc-950 border-2 border-zinc-700 relative overflow-hidden shadow-lg">
                {/* Faixa superior exatamente na proporção real (11.5% do topo) */}
                <div className="absolute inset-x-0 top-[11.5%] h-[10.6%] px-2 flex items-center justify-between pointer-events-none">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={logoExibida}
                    alt="Prévia topo esquerdo"
                    className="h-[69%] w-auto aspect-square object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.8)]"
                  />
                  <span className="text-[7px] font-black uppercase text-white/90 bg-black/60 border border-white/15 px-1.5 py-1 rounded">
                    ARENA
                  </span>
                </div>

                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="w-8 h-8 rounded-full bg-white/15 border border-white/30 flex items-center justify-center text-white text-[10px]">
                    ▶
                  </div>
                </div>
              </div>
            </div>
          </div>

          {erro && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/35 text-xs text-red-300 font-medium">
              {erro}
            </div>
          )}
        </div>

        {/* FOOTER */}
        <div className="px-6 py-4 border-t border-zinc-800 bg-zinc-950/60 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={salvando || restaurando}
            onClick={onClose}
            className="text-xs font-bold text-zinc-400 hover:text-white px-4 py-2.5 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
          >
            Fechar
          </button>
          <button
            type="button"
            disabled={!arquivoSelecionado || salvando || restaurando}
            onClick={handleSalvar}
            className="text-xs font-black uppercase tracking-wider bg-amber-500 hover:bg-amber-400 text-zinc-950 px-5 py-2.5 rounded-xl transition-all shadow-sm cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {salvando ? 'Salvando...' : 'Salvar nova logo'}
          </button>
        </div>
      </div>
    </div>
  );
}
