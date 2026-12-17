'use client';

import React, { useState } from 'react';
import { IconX } from '@/components/icons';

export default function NocLgpdSection({
  aberto,
  onClose,
  lgpdReplayId,
  setLgpdReplayId,
  lgpdBuscando,
  lgpdResultado,
  lgpdExcluindo,
  onBuscar,
  onExcluir,
}) {
  const [urlComErro, setUrlComErro] = useState(null);
  const erroVideo = Boolean(
    lgpdResultado?.playbackUrl && urlComErro === lgpdResultado.playbackUrl
  );

  if (!aberto) return null;

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-fadeIn"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="bg-zinc-900 border border-zinc-800 rounded-3xl p-6 w-full max-w-2xl max-h-[85dvh] overflow-y-auto overscroll-contain space-y-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-center gap-3 border-b border-zinc-800 pb-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-red-500/10 border border-red-500/25 text-red-400 flex items-center justify-center shrink-0">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
                />
              </svg>
            </div>
            <div>
              <h3 className="text-xs font-black uppercase tracking-wider text-white">
                Central LGPD &bull; <span className="text-red-400">Moderação por UUID</span>
              </h3>
              <p className="text-[11px] text-zinc-400">
                Localize um replay específico pelo UUID e remova permanentemente do banco e do Storage.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar Central LGPD"
            className="text-zinc-400 hover:text-white w-9 h-9 rounded-xl bg-zinc-800 flex items-center justify-center cursor-pointer shrink-0"
          >
            <IconX className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={onBuscar} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <input
            type="text"
            value={lgpdReplayId}
            onChange={(e) => setLgpdReplayId(e.target.value)}
            placeholder="Cole o ID do replay (UUID)..."
            className="flex-1 px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs font-mono text-white placeholder-zinc-500 focus:outline-none focus:border-amber-500"
          />
          <button
            type="submit"
            disabled={lgpdBuscando}
            className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-xs font-black uppercase tracking-wider text-zinc-950 cursor-pointer disabled:opacity-50 shrink-0"
          >
            {lgpdBuscando ? 'Buscando...' : 'Localizar Replay'}
          </button>
        </form>

        {lgpdResultado && (
          <div className="p-4 rounded-2xl bg-zinc-950 border border-red-500/35 space-y-4 animate-fadeIn">
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 min-w-0">
              {lgpdResultado.playbackUrl && !erroVideo ? (
                <video
                  key={lgpdResultado.playbackUrl}
                  src={lgpdResultado.playbackUrl}
                  preload="metadata"
                  controls
                  muted
                  onError={() => setUrlComErro(lgpdResultado.playbackUrl)}
                  className="w-full sm:w-44 aspect-video rounded-xl bg-black border border-zinc-800 shrink-0"
                />
              ) : (
                <div className="w-full sm:w-44 aspect-video rounded-xl bg-zinc-900 border border-zinc-800 shrink-0 flex flex-col items-center justify-center p-2 text-center gap-1">
                  <span className="text-[10px] text-zinc-400 font-semibold">
                    Preview indisponível
                  </span>
                  <button
                    type="button"
                    onClick={onBuscar}
                    disabled={lgpdBuscando}
                    className="text-[10px] text-amber-400 hover:underline font-bold cursor-pointer"
                  >
                    Recarregar
                  </button>
                </div>
              )}

              <div className="space-y-1.5 min-w-0 flex-1">
                <span className="text-[10px] font-mono text-amber-400 uppercase font-bold block">
                  {lgpdResultado.quadras?.arenas?.nome || 'Arena'} &bull;{' '}
                  {lgpdResultado.quadras?.nome || 'Quadra'}
                </span>
                <p className="text-xs text-zinc-200 font-mono break-all">ID: {lgpdResultado.id}</p>
                <p className="text-[11px] text-zinc-400">
                  Gravado em: {new Date(lgpdResultado.criado_em).toLocaleString('pt-BR')} &bull;{' '}
                  {lgpdResultado.visualizacoes || 0} views &bull; {lgpdResultado.downloads || 0} downs
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={lgpdExcluindo}
              onClick={onExcluir}
              className="w-full py-3 rounded-xl bg-red-600 hover:bg-red-500 text-white font-black text-xs uppercase tracking-wider cursor-pointer disabled:opacity-50"
            >
              {lgpdExcluindo ? 'Excluindo...' : 'Excluir Permanentemente (Banco + Storage)'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
